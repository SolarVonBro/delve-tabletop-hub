import type {
  ClientCommandAction,
  ClientStateEngine,
  HostStateEngine,
  WireDeltaOp,
} from '@delve/networking';
import {
  DiceEngine,
  cloneDefault,
  parseChatInput,
  resolveChatVoice,
  type ActorDocument,
  type ChatController,
  type ChatInputError,
  type ChatMessageDocument,
  type CombatTrackerEngine,
  type ItemDocument,
  type JournalController,
  type JournalEntryDocument,
  type ParsedChatCommand,
  type RollMode,
  type SettingDocument,
  type StructuredRollCard,
  type UserDocument,
  type WorldDocument,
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
  chat: Pick<
    ChatController,
    | 'appendMessage'
    | 'getAllMessages'
    | 'getMessage'
    | 'onMessage'
    | 'onRemove'
    | 'removeMessages'
    | 'replaceMessage'
  >;
  /**
   * People of the world. Whoever joins gets a User document on the host: without it the workspace would
   * not know whose actor it is, whom to whisper to, or that a blind roll came from a player.
   */
  users?: {
    get(): readonly UserDocument[];
    set(next: UserDocument[]): void;
  };
  /**
   * Called after the bridge changed actors or chat, so the screen can refresh once. `actorIds` are the
   * actors somebody else created, changed, shared or deleted: their tokens (bars, conditions, who
   * controls them) must be brought up to date.
   */
  onChanged(what: { actors: boolean; chat: boolean; actorIds: readonly string[] }): void;
  /**
   * The game's pause. Host: the state to start the session with; later toggles go through
   * `HostStateEngine.setPausedAsHost`. `applyRemote` receives changes made on another machine.
   */
  pause?: {
    isPaused(): boolean;
    applyRemote(paused: boolean): void;
  };
  /** The clock of the world: the host's value to start with, and what the players receive. */
  time?: {
    get(): number;
    applyRemote(seconds: number): void;
  };
  /**
   * World settings (phase 20). Host: the documents to seed the session with (later changes are
   * published as they happen). Player: receives the settings the host sent.
   */
  settings?: {
    worldDocuments(): SettingDocument[];
    applyRemote(docs: readonly SettingDocument[]): void;
  };
  /** Encounters of the world. Host: every change goes out. Player: what the host shows of them. */
  combats?: {
    tracker: Pick<CombatTrackerEngine, 'listAllCombats' | 'onChange' | 'applyRemote'>;
    /** After the encounters came from the host. */
    onRemote(): void;
  };
  /** Journal entries of the world. Host: every change goes out. Player: those that are shared with them. */
  journals?: {
    controller: Pick<
      JournalController,
      'listEntries' | 'onChange' | 'applyRemote' | 'loadEntry' | 'deleteEntry' | 'getEntry'
    >;
    /** After entries came from the other side. */
    onRemote(): void;
  };
  /** Items of the world. Host: every change goes out. Player: those that are shared with them. */
  items?: {
    get(): readonly ItemDocument[];
    set(next: ItemDocument[]): void;
    /** `listener` is called after the list has changed. */
    onChange(listener: () => void): () => void;
  };
}

const JOURNAL_PAUSE_MS = 300;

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
  if (sink.pause) host.setPausedAsHost(sink.pause.isPaused());
  if (sink.time) host.setWorldTimeAsHost(sink.time.get());
  for (const msg of sink.chat.getAllMessages()) {
    known.add(msg.id);
    host.upsertDocument('ChatMessage', msg, { broadcast: false });
  }
  for (const combat of sink.combats?.tracker.listAllCombats() ?? []) {
    host.upsertDocument('Combat', combat, { broadcast: false });
  }
  const offCombats = sink.combats?.tracker.onChange((id, combat) => {
    if (combat) host.upsertDocument('Combat', combat);
    else host.deleteDocument('Combat', id);
  });

  const { journals } = sink;
  for (const entry of journals?.controller.listEntries() ?? []) {
    host.upsertDocument('JournalEntry', entry, { broadcast: false });
  }
  /** Entries that have changed since they went out: a text being written does not go letter by letter. */
  const unsent = new Set<string>();
  let journalTimer: ReturnType<typeof setTimeout> | null = null;
  let receivingJournal = false;
  const sendJournals = (): void => {
    if (journalTimer) clearTimeout(journalTimer);
    journalTimer = null;
    for (const id of unsent) {
      const entry = journals?.controller.getEntry(id);
      if (entry) host.upsertDocument('JournalEntry', entry);
      else host.deleteDocument('JournalEntry', id);
    }
    unsent.clear();
  };
  const offJournals = journals?.controller.onChange((id) => {
    if (receivingJournal) return;
    unsent.add(id);
    journalTimer ??= setTimeout(sendJournals, JOURNAL_PAUSE_MS);
  });

  const { items } = sink;
  /** What the host has of the items: a changed item is another object. */
  const published = new Map<string, ItemDocument>();
  const publishItems = (broadcast: boolean): void => {
    const gone = new Set(published.keys());
    for (const item of items?.get() ?? []) {
      gone.delete(item.id);
      if (published.get(item.id) === item) continue;
      published.set(item.id, item);
      host.upsertDocument('Item', item, { broadcast });
    }
    for (const id of gone) {
      published.delete(id);
      host.deleteDocument('Item', id);
    }
  };
  publishItems(false);
  const offItems = items?.onChange(() => publishItems(true));

  const offLocal = sink.chat.onMessage((msg) => {
    if (known.has(msg.id)) return;
    known.add(msg.id);
    host.upsertDocument('ChatMessage', msg);
  });
  const offRemoved = sink.chat.onRemove((ids) => {
    for (const id of ids) {
      known.delete(id);
      host.deleteDocument('ChatMessage', id);
    }
  });

  const { users } = sink;
  /** The host has the newest version of everyone it knows. */
  const mergeUsers = (docs: readonly UserDocument[]): void => {
    if (!users) return;
    const byId = new Map([...users.get(), ...docs].map((user) => [user.id, user]));
    users.set([...byId.values()]);
  };
  mergeUsers(host.listDocuments('User'));

  const offMutation = host.onMutation((ev) => {
    if (ev.collection === 'User') {
      if (ev.doc) mergeUsers([cloneDefault(ev.doc as UserDocument)]);
      else users?.set(users.get().filter((user) => user.id !== ev.id));
      return;
    }
    if (ev.collection === 'ChatMessage') {
      const chatChanged = (): void => sink.onChanged({ actors: false, chat: true, actorIds: [] });
      if (!ev.doc) {
        if (known.has(ev.id) && sink.chat.removeMessages([ev.id]).length > 0) chatChanged();
        return;
      }
      const incoming = cloneDefault(ev.doc as ChatMessageDocument);
      if (known.has(ev.id)) {
        // The author of a message has shown it to everyone or taken it back
        const own = sink.chat.getMessage(ev.id);
        if (own && own.updatedAt < incoming.updatedAt && sink.chat.replaceMessage(incoming)) {
          chatChanged();
        }
        return;
      }
      known.add(ev.id);
      sink.chat.appendMessage(incoming);
      chatChanged();
      return;
    }
    if (ev.collection === 'World') {
      const paused = (ev.doc as WorldDocument | null)?.paused;
      if (sink.pause && paused !== undefined && paused !== sink.pause.isPaused()) {
        sink.pause.applyRemote(paused);
      }
      return;
    }
    if (ev.collection === 'JournalEntry') {
      const incoming = ev.doc as JournalEntryDocument | null;
      const own = journals?.controller.getEntry(ev.id);
      if (!journals || (own?.updatedAt ?? null) === (incoming?.updatedAt ?? null)) return;
      // What the GM is writing at this moment is newer than what comes back
      if (unsent.has(ev.id)) return;
      receivingJournal = true;
      if (incoming) journals.controller.loadEntry(incoming);
      else journals.controller.deleteEntry(ev.id);
      receivingJournal = false;
      journals.onRemote();
      return;
    }
    if (ev.collection === 'Item') {
      const incoming = ev.doc as ItemDocument | null;
      const own = published.get(ev.id);
      if (!items || own?.updatedAt === incoming?.updatedAt) return;
      const others = items.get().filter((it) => it.id !== ev.id);
      if (!incoming) {
        published.delete(ev.id);
        items.set(others);
        return;
      }
      const next = cloneDefault(incoming);
      published.set(ev.id, next);
      items.set(own ? items.get().map((it) => (it.id === ev.id ? next : it)) : [...others, next]);
      return;
    }
    if (ev.collection !== 'Actor') return;
    const actors = sink.getActors();
    const idx = actors.findIndex((a) => a.id === ev.id);
    if (!ev.doc) {
      if (idx < 0) return;
      sink.setActors(actors.filter((a) => a.id !== ev.id));
      sink.onChanged({ actors: true, chat: false, actorIds: [ev.id] });
      return;
    }
    const incoming = ev.doc as ActorDocument;
    // The GM's own edits come back here too: the local copy already has the same version.
    if (idx >= 0 && actors[idx]!.updatedAt === incoming.updatedAt) return;
    const next = [...actors];
    if (idx >= 0) next[idx] = cloneDefault(incoming);
    else next.push(cloneDefault(incoming));
    sink.setActors(next);
    sink.onChanged({ actors: true, chat: false, actorIds: [ev.id] });
  });

  return {
    dispose(): void {
      offLocal();
      offRemoved();
      offCombats?.();
      offJournals?.();
      if (journalTimer) clearTimeout(journalTimer);
      offItems?.();
      offMutation();
    },
  };
}

function deltaCollections(ops: readonly WireDeltaOp[]): Set<string> {
  const out = new Set<string>();
  for (const op of ops) out.add(op.collection);
  return out;
}

function changedActorIds(ops: readonly WireDeltaOp[]): string[] {
  const out = new Set<string>();
  for (const op of ops) {
    if (op.collection === 'Actor') out.add('parentId' in op ? op.parentId : op.id);
  }
  return [...out];
}

/**
 * Player side. Pulls actors and chat from the client engine on the first snapshot and on every delta
 * that touches them.
 */
export function bindClientDocuments(
  client: ClientStateEngine,
  sink: SessionDocumentSink,
): SessionDocumentBridge {
  const known = new Map(sink.chat.getAllMessages().map((m) => [m.id, m.updatedAt]));

  /** `actorIds`: the actors to refresh, or `'all'` for a whole new list. */
  const pull = (actorIds: readonly string[] | 'all', chat: boolean, history = false): void => {
    const actors = actorIds.length > 0;
    let changed: readonly string[] = [];
    if (actors) {
      const before = sink.getActors().map((a) => a.id);
      const next = client.listDocuments('Actor');
      changed = actorIds === 'all' ? [...new Set([...before, ...next.map((a) => a.id)])] : actorIds;
      sink.setActors(next);
    }
    let chatChanged = false;
    if (chat) {
      const all = client.listDocuments('ChatMessage');
      const present = new Set(all.map((m) => m.id));
      const gone = [...known.keys()].filter((id) => !present.has(id));
      if (gone.length > 0) {
        for (const id of gone) known.delete(id);
        chatChanged = sink.chat.removeMessages(gone).length > 0;
      }
      const incoming = all
        // New messages, and those the host changed since: the result of a check, an undone card
        .filter((m) => known.get(m.id) !== m.updatedAt)
        .sort((a, b) => a.timestamp - b.timestamp);
      for (const msg of incoming) {
        const seen = known.has(msg.id);
        known.set(msg.id, msg.updatedAt);
        if (!seen || !sink.chat.replaceMessage(msg)) sink.chat.appendMessage(msg, { history });
        chatChanged = true;
      }
    }
    if (actors || chatChanged) sink.onChanged({ actors, chat: chatChanged, actorIds: changed });
  };

  const pullSettings = (): void => {
    sink.settings?.applyRemote(client.listDocuments('Setting'));
  };

  const pullUsers = (): void => sink.users?.set(client.listDocuments('User'));

  const pullItems = (): void => sink.items?.set(client.listDocuments('Item'));

  const pullJournals = (): void => {
    sink.journals?.controller.applyRemote(client.listDocuments('JournalEntry'));
    sink.journals?.onRemote();
  };

  const pullCombats = (): void => {
    sink.combats?.tracker.applyRemote(client.listDocuments('Combat'));
    sink.combats?.onRemote();
  };

  const pullWorld = (): void => {
    const paused = client.isWorldPaused();
    if (sink.pause && sink.pause.isPaused() !== paused) sink.pause.applyRemote(paused);
    const time = client.getWorldTime();
    if (sink.time && sink.time.get() !== time) sink.time.applyRemote(time);
  };

  const offSnapshot = client.onSnapshot(() => {
    // Settings first: sheets prepared for the new actors already see the world's rules.
    pullSettings();
    pullUsers();
    pullWorld();
    pullItems();
    pullJournals();
    pull('all', true, true);
    pullCombats();
  });
  const offDelta = client.onDelta((ops) => {
    const touched = deltaCollections(ops);
    if (touched.has('Setting')) pullSettings();
    if (touched.has('User')) pullUsers();
    if (touched.has('World')) pullWorld();
    if (touched.has('Item')) pullItems();
    if (touched.has('JournalEntry')) pullJournals();
    const actorIds = changedActorIds(ops);
    const chat = touched.has('ChatMessage');
    if (actorIds.length > 0 || chat) pull(actorIds, chat);
    if (touched.has('Combat')) pullCombats();
  });
  pullSettings();
  pullUsers();
  pullWorld();
  pullItems();
  pullJournals();
  pull('all', true, true);
  pullCombats();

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
export function sheetUpdateCommand(
  collection: 'Actor' | 'Item',
  id: string,
  patch: Partial<ActorDocument | ItemDocument>,
): ClientCommandAction {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id' || key === 'ownership' || key === 'updatedAt' || value === undefined) continue;
    clean[key] = value;
  }
  return {
    type: 'doc.update',
    collection,
    id,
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

export type ChatInputOutcome =
  | { readonly action: ClientCommandAction }
  | { readonly error: ChatInputError }
  /** `/clear`, `/help` and `/macro` are carried out on this machine. */
  | { readonly local: ParsedChatCommand };

const formulaCheck = new DiceEngine();

/**
 * What the player typed in the chat box, as a host command: rolls become `chat.roll` (rolled on the
 * host), words and whispers become `chat.send`. A mistake is found here, before anything is sent.
 */
export function chatInputCommand(
  raw: string,
  defaultRollMode: RollMode,
  speaker: PlayerSpeaker,
  whisper: {
    resolve(names: readonly string[]): readonly string[];
    /** Who whispered to the player last. */
    replyTo(): readonly string[];
  },
): ChatInputOutcome {
  const parsed = parseChatInput(raw, defaultRollMode);
  const fail = (code: ChatInputError['code'], detail?: string): ChatInputOutcome => ({
    error: { code, ...(detail ? { detail } : {}) },
  });
  if (parsed.kind === 'invalid') return fail('unknownCommand', parsed.command);
  if (parsed.kind === 'roll') {
    const [first, ...more] = (parsed.rolls ?? []).map((roll) => roll.formula);
    const wrong = [first ?? '', ...more].find((formula) => !formulaCheck.validate(formula).valid);
    if (wrong !== undefined) return fail('badFormula', wrong);
    return {
      action: {
        type: 'chat.roll',
        formula: first!,
        ...(more.length > 0 ? { moreFormulas: more } : {}),
        flavor: parsed.flavor,
        rollMode: parsed.rollMode,
        speaker,
      },
    };
  }
  if (parsed.kind !== 'message' && parsed.kind !== 'whisper') return { local: parsed };
  if (!parsed.content.trim()) return fail('empty');

  let to: readonly string[] = [];
  if (parsed.kind === 'whisper') {
    const names = parsed.whisperTargetNames ?? [];
    to = parsed.reply ? whisper.replyTo() : whisper.resolve(names);
    if (to.length === 0) return fail('noRecipient', names.join(', '));
  }
  if (!resolveChatVoice(parsed, Boolean(speaker.tokenId ?? speaker.actorId))) {
    return fail('noSpeaker');
  }
  return {
    action: {
      type: 'chat.send',
      content: parsed.content,
      ...(parsed.explicitStyle ? { style: parsed.style as 'ic' | 'ooc' | 'emote' } : {}),
      rollMode: parsed.rollMode,
      whisper: [...to],
      speaker,
    },
  };
}
