import type { CoreDocumentTypeMap, StorageAdapter } from '@delve/shared';

type LiveCollection = 'ChatMessage' | 'Combat';

/** Where the documents live while the world is open. */
export interface LiveDocuments<T> {
  all(): readonly T[];
  load(docs: readonly T[]): void;
}

/**
 * Keeps what changes all the time during a game (the chat log, the encounters) in the storage of the world:
 * new and changed documents are written, deleted ones removed.
 */
export class LiveDocumentStore<K extends LiveCollection> {
  private readonly saved = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> = Promise.resolve();

  constructor(
    private readonly storage: StorageAdapter,
    private readonly worldId: string,
    private readonly collection: K,
    private readonly live: LiveDocuments<CoreDocumentTypeMap[K]>,
    /** What is on the screen belongs to this world, not to a game somebody else hosts. */
    private readonly isOwn: () => boolean,
  ) {}

  async load(): Promise<void> {
    const docs = await this.storage.listDocuments(this.worldId, this.collection);
    this.saved.clear();
    for (const doc of docs) this.saved.set(doc.id, doc.updatedAt);
    this.live.load(docs);
  }

  /** Writes a moment later, so that a burst of changes is one write. */
  queue(): void {
    if (this.timer !== null || !this.isOwn()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch((err: unknown) =>
        console.warn(`Delve: ${this.collection} was not saved`, err),
      );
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
    if (!this.isOwn()) return;
    const all = this.live.all();
    const present = new Set(all.map((doc) => doc.id));
    const changed = all.filter((doc) => this.saved.get(doc.id) !== doc.updatedAt);
    if (changed.length > 0) {
      await this.storage.putDocumentsBatch(this.worldId, this.collection, [...changed]);
      for (const doc of changed) this.saved.set(doc.id, doc.updatedAt);
    }
    for (const id of [...this.saved.keys()].filter((known) => !present.has(known))) {
      await this.storage.deleteDocument(this.worldId, this.collection, id);
      this.saved.delete(id);
    }
  }
}
