import {
  USER_ROLES,
  type ActorDocument,
  type ChatController,
  type ChatMessageDocument,
  type RerollRecord,
  type StorageAdapter,
  type UserDocument,
} from '@delve/shared';

/** Keeps the chat log of the world in its storage: new and changed messages are written, deleted ones removed. */
export class ChatLogStore {
  private readonly saved = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> = Promise.resolve();

  constructor(
    private readonly storage: StorageAdapter,
    private readonly worldId: string,
    private readonly chat: Pick<ChatController, 'getAllMessages' | 'loadMessages'>,
    /** The log on screen is the one of this world, not of a game somebody else hosts. */
    private readonly isOwnLog: () => boolean,
  ) {}

  async load(): Promise<void> {
    const docs = await this.storage.listDocuments(this.worldId, 'ChatMessage');
    this.saved.clear();
    for (const doc of docs) this.saved.set(doc.id, doc.updatedAt);
    this.chat.loadMessages(docs);
  }

  /** Writes a moment later, so that a burst of rolls is one write. */
  queue(): void {
    if (this.timer !== null || !this.isOwnLog()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch((err: unknown) => console.warn('Delve: chat was not saved', err));
    }, 1500);
  }

  flush(): Promise<void> {
    this.running = this.running.catch(() => undefined).then(() => this.write());
    return this.running;
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private async write(): Promise<void> {
    if (!this.isOwnLog()) return;
    const all = this.chat.getAllMessages();
    const present = new Set(all.map((msg) => msg.id));
    const changed = all.filter((msg) => this.saved.get(msg.id) !== msg.updatedAt);
    if (changed.length > 0) {
      await this.storage.putDocumentsBatch(this.worldId, 'ChatMessage', changed);
      for (const msg of changed) this.saved.set(msg.id, msg.updatedAt);
    }
    for (const id of [...this.saved.keys()].filter((known) => !present.has(known))) {
      await this.storage.deleteDocument(this.worldId, 'ChatMessage', id);
      this.saved.delete(id);
    }
  }
}

/**
 * User ids behind the names of a whisper, as in Foundry: `gm` and `players` are groups, then come the
 * names of the users, then the names of their characters.
 */
export function resolveWhisperNames(
  names: readonly string[],
  users: readonly Pick<UserDocument, 'id' | 'name' | 'role' | 'characterId'>[],
  actors: readonly Pick<ActorDocument, 'id' | 'name'>[],
  gmNames: readonly string[] = [],
): string[] {
  const gmWords = new Set(['gm', 'dm', ...gmNames.map((name) => name.toLowerCase())]);
  const found = names.flatMap((raw) => {
    const name = raw.trim().toLowerCase();
    if (gmWords.has(name)) return users.filter((user) => user.role >= USER_ROLES.ASSISTANT);
    if (name === 'players') return users.filter((user) => user.role < USER_ROLES.ASSISTANT);
    const byName = users.filter((user) => user.name.toLowerCase() === name);
    if (byName.length > 0) return byName;
    const characters = new Set(
      actors.filter((actor) => actor.name.toLowerCase() === name).map((actor) => actor.id),
    );
    return users.filter((user) => user.characterId && characters.has(user.characterId));
  });
  return [...new Set(found.map((user) => user.id))];
}

const DICE = new Set([4, 6, 8, 10, 12, 20, 100]);
const MAX_DICE = 12;

/** Dice of a message with what they really came up with. */
export function diceOfMessage(
  msg: Pick<ChatMessageDocument, 'rolls'>,
): { readonly faces: number; readonly value: number }[] {
  return msg.rolls
    .map((roll) => {
      // Of a reroll only the new dice fall, even when the old result counts
      const reroll = roll['reroll'] as RerollRecord | undefined;
      return reroll?.kept === 'old' ? reroll.other : roll;
    })
    .flatMap((roll) => (Array.isArray(roll['terms']) ? (roll['terms'] as unknown[]) : []))
    .flatMap((raw) => {
      const term = raw as { faces?: number; results?: { value: number }[] };
      const faces = Number(term.faces);
      if (!DICE.has(faces) || !Array.isArray(term.results)) return [];
      return term.results.map((result) => ({ faces, value: Number(result.value) }));
    })
    .slice(0, MAX_DICE);
}
