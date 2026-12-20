import type {
  ClientCommandAction,
  ClientStateEngine,
  HostStateEngine,
  WireDeltaOp,
} from '@delve/networking';
import {
  cloneDefault,
  parseChatInput,
  type ActorDocument,
  type ChatController,
  type ChatMessageDocument,
  type RollMode,
  type SettingDocument,
  type StructuredRollCard,
} from '@delve/shared';

/**
 * Keeps the workspace's actors and chat in step with a network session (phase 19):
 *
 * - **Host:** a player's sheet edit (`doc.update`) or roll (`chat.roll`) is applied by the host engine
 *   with ACL checks; the bridge copies the result into the GM's actor list and chat. Messages the GM
 *   posts locally are published into the session, where the host's ACL filter decides who sees them
 *   (whispers, blind and GM rolls never reach other players).
 * - **Player:** the actors and chat the host sends (already filtered for this user) replace the local
 *   copies; edits and rolls go to the host as commands, the host rolls the dice.
 */

/** The workspace state the bridge reads and writes. */
export interface SessionDocumentSink {
  getActors(): readonly ActorDocument[];
  setActors(next: ActorDocument[]): void;
  chat: Pick<ChatController, 'appendMessage' | 'getAllMessages' | 'onMessage'>;
  /** Called after the bridge changed actors or chat, so the screen can refresh once. */
  onChanged(what: { actors: boolean; chat: boolean }): void;
  /**
   * World settings (phase 20). Host: the documents to seed the session with (later changes are
   * published as they happen). Player: receives the settings the host sent.
   */
  settings?: {
    worldDocuments(): SettingDocument[];
    applyRemote(docs: readonly SettingDocument[]): void;
  };
}

export interface SessionDocumentBridge {
  dispose(): void;
}

/**
 * Host side. Seeds the session with the existing chat log (no broadcast: players receive it in their
 * snapshot), then mirrors player-made changes into the workspace and publishes the GM's new messages.
 */
export function bindHostDocuments(
  host: HostStateEngine,
  sink: SessionDocumentSink,
): SessionDocumentBridge {
  const known = new Set<string>();
  for (const doc of sink.settings?.worldDocuments() ?? []) {
    host.upsertDocument('Setting', doc, { broadcast: false });
  }
  for (const msg of sink.chat.getAllMessages()) {
    known.add(msg.id);
    host.upsertDocument('ChatMessage', msg, { broadcast: false });
  }

  const offLocal = sink.chat.onMessage((msg) => {
    if (known.has(msg.id)) return;
    known.add(msg.id);
    host.upsertDocument('ChatMessage', msg);
  });

  const offMutation = host.onMutation((ev) => {
    if (ev.collection === 'ChatMessage') {
      if (!ev.doc || known.has(ev.id)) return;
      known.add(ev.id);
      sink.chat.appendMessage(cloneDefault(ev.doc as ChatMessageDocument));
      sink.onChanged({ actors: false, chat: true });
      return;
    }
    if (ev.collection !== 'Actor') return;
    const actors = sink.getActors();
    const idx = actors.findIndex((a) => a.id === ev.id);
    if (!ev.doc) {
      if (idx < 0) return;
      sink.setActors(actors.filter((a) => a.id !== ev.id));
      sink.onChanged({ actors: true, chat: false });
      return;
    }
    const incoming = ev.doc as ActorDocument;
    // The GM's own edits come back here too: the local copy already has the same version.
    if (idx >= 0 && actors[idx]!.updatedAt === incoming.updatedAt) return;
    const next = [...actors];
    if (idx >= 0) next[idx] = cloneDefault(incoming);
    else next.push(cloneDefault(incoming));
    sink.setActors(next);
    sink.onChanged({ actors: true, chat: false });
  });

  return {
    dispose(): void {
      offLocal();
      offMutation();
    },
  };
}

function deltaCollections(ops: readonly WireDeltaOp[]): Set<string> {
  const out = new Set<string>();
  for (const op of ops) out.add(op.collection);
  return out;
}

/**
 * Player side. Pulls actors and chat from the client engine on the first snapshot and on every delta
 * that touches them.
 */
export function bindClientDocuments(
  client: ClientStateEngine,
  sink: SessionDocumentSink,
): SessionDocumentBridge {
  const known = new Set(sink.chat.getAllMessages().map((m) => m.id));

  const pull = (actors: boolean, chat: boolean): void => {
    if (actors) sink.setActors(client.listDocuments('Actor'));
    let chatChanged = false;
    if (chat) {
      const incoming = client
        .listDocuments('ChatMessage')
        .filter((m) => !known.has(m.id))
        .sort((a, b) => a.timestamp - b.timestamp);
      for (const msg of incoming) {
        known.add(msg.id);
        sink.chat.appendMessage(msg);
        chatChanged = true;
      }
    }
    if (actors || chatChanged) sink.onChanged({ actors, chat: chatChanged });
  };

  const pullSettings = (): void => {
    sink.settings?.applyRemote(client.listDocuments('Setting'));
  };

  const offSnapshot = client.onSnapshot(() => {
    // Settings first: sheets prepared for the new actors already see the world's rules.
    pullSettings();
    pull(true, true);
  });
  const offDelta = client.onDelta((ops) => {
    const touched = deltaCollections(ops);
    if (touched.has('Setting')) pullSettings();
    const actors = touched.has('Actor');
    const chat = touched.has('ChatMessage');
    if (actors || chat) pull(actors, chat);
  });
  pullSettings();
  pull(true, true);

  return {
    dispose(): void {
      offSnapshot();
      offDelta();
    },
  };
}

// ---------------------------------------------------------------------------
// Player commands
// ---------------------------------------------------------------------------

export interface PlayerSpeaker {
  sceneId?: string | null;
  actorId?: string | null;
  tokenId?: string | null;
  alias?: string | null;
}

/** A sheet edit: top-level fields in the patch replace the host's copy (removed keys go away). */
export function actorUpdateCommand(
  actorId: string,
  patch: Partial<ActorDocument> & { system?: Record<string, unknown> },
): ClientCommandAction {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id' || key === 'ownership' || key === 'updatedAt' || value === undefined) continue;
    clean[key] = value;
  }
  return {
    type: 'doc.update',
    collection: 'Actor',
    id: actorId,
    patch: clean,
    replace: Object.keys(clean),
  };
}

/** A sheet roll: the host evaluates the formula and attaches the card (modifiers, traits, DC). */
export function sheetRollCommand(params: {
  formula: string;
  flavor: string;
  content?: string;
  rollMode: RollMode;
  card: StructuredRollCard;
  speaker: PlayerSpeaker;
}): ClientCommandAction {
  return {
    type: 'chat.roll',
    formula: params.formula,
    flavor: params.flavor,
    content: params.content,
    rollMode: params.rollMode,
    card: params.card,
    speaker: params.speaker,
  };
}

/**
 * What the player typed in the chat box, as a host command: `/r`, `/gmroll`, `/blindroll`, `/selfroll`
 * become `chat.roll` (rolled on the host); messages, emotes and whispers become `chat.send`.
 * Local-only commands (`/clear`, `/help`, `/macro`) return `null`.
 */
export function chatInputCommand(
  raw: string,
  defaultRollMode: RollMode,
  speaker: PlayerSpeaker,
  resolveWhisper: (names: readonly string[]) => string[],
): ClientCommandAction | null {
  const parsed = parseChatInput(raw, defaultRollMode);
  if (parsed.kind === 'roll' && parsed.formula) {
    return {
      type: 'chat.roll',
      formula: parsed.formula,
      flavor: parsed.flavor,
      rollMode: parsed.rollMode,
      speaker,
    };
  }
  if (parsed.kind === 'message' || parsed.kind === 'whisper') {
    if (!parsed.content.trim()) return null;
    return {
      type: 'chat.send',
      content: parsed.content,
      flavor: parsed.flavor,
      rollMode: parsed.rollMode,
      whisper: parsed.kind === 'whisper' ? resolveWhisper(parsed.whisperTargetNames ?? []) : [],
      speaker,
    };
  }
  return null;
}
