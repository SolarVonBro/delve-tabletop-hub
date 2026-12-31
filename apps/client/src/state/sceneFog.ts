import type { HostStateEngine } from '@delve/networking';
import {
  addFogCells,
  createDocument,
  encodeFogRleBase64,
  fogDocumentId,
  readFogCells,
  removeFogCells,
  type FogExplorationDocument,
  type FogGridSize,
  type SceneDocument,
  type StorageAdapter,
} from '@delve/shared';

type FogHost = Pick<HostStateEngine, 'upsertDocument' | 'deleteDocument' | 'onMutation'>;

/**
 * Explored fog of the world on the GM's machine: in the storage, and in the session while one is open, where
 * players add to it.
 */
export class FogArchive {
  private readonly docs = new Map<string, FogExplorationDocument>();
  private host: FogHost | null = null;
  private offHost: (() => void) | null = null;

  constructor(
    private readonly options: {
      storage: Pick<StorageAdapter, 'listDocuments' | 'putDocument' | 'deleteDocument'>;
      worldId: string;
      /** The fog of this scene is another one now. */
      onChanged: (sceneId: string) => void;
    },
  ) {}

  async load(): Promise<void> {
    const { storage, worldId } = this.options;
    const docs = await storage.listDocuments(worldId, 'FogExploration');
    this.docs.clear();
    for (const doc of docs) this.docs.set(doc.id, doc);
  }

  /** A session is open (or, with `null`, over): the host keeps the fog and tells what players explore. */
  attach(host: FogHost | null): void {
    this.offHost?.();
    this.offHost = null;
    this.host = host;
    if (!host) return;
    for (const doc of this.docs.values()) {
      host.upsertDocument('FogExploration', doc, { broadcast: false });
    }
    this.offHost = host.onMutation(({ collection, id, doc }) => {
      if (collection !== 'FogExploration') return;
      const sceneId = (doc as FogExplorationDocument | null)?.sceneId ?? this.docs.get(id)?.sceneId;
      if (doc) this.docs.set(id, doc as FogExplorationDocument);
      else this.docs.delete(id);
      if (sceneId) this.options.onChanged(sceneId);
    });
  }

  list(sceneId: string): FogExplorationDocument[] {
    return [...this.docs.values()].filter((doc) => doc.sceneId === sceneId);
  }

  put(doc: FogExplorationDocument): void {
    if (this.host) {
      this.host.upsertDocument('FogExploration', doc);
      return;
    }
    this.docs.set(doc.id, doc);
    void this.options.storage.putDocument(this.options.worldId, 'FogExploration', doc);
  }

  remove(id: string): void {
    if (this.host) {
      this.host.deleteDocument('FogExploration', id);
      return;
    }
    this.docs.delete(id);
    void this.options.storage.deleteDocument(this.options.worldId, 'FogExploration', id);
  }
}

export interface GmFogCanvas {
  getFogGrid(): ({ sceneId: string } & FogGridSize) | null;
  setExploredFog(cells: Uint8Array): void;
  setPartyFog(cells: Uint8Array): void;
}

const SAVE_OWN_MS = 1000;

/**
 * The GM's side of explored fog. Every player has their own document per scene; one more belongs to
 * everybody: it holds what the GM opens with the brush and, on a scene with shared fog, all that anybody
 * has explored. The GM sees all of it together while no token is selected, and with a token selected what
 * they have explored themselves with tokens, which nobody else gets.
 */
export class SceneFog {
  /** Explored by the GM and not saved yet. */
  private unsaved: { sceneId: string; cells: Uint8Array } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;

  constructor(
    private readonly options: {
      archive: Pick<FogArchive, 'list' | 'put' | 'remove'>;
      getCanvas: () => GmFogCanvas | null;
      /** The scene on the canvas. */
      getScene: () => Pick<SceneDocument, 'id' | 'sharedFog'> | null;
      getGmId: () => string;
    },
  ) {}

  private look() {
    const canvas = this.options.getCanvas();
    const scene = this.options.getScene();
    const size = canvas?.getFogGrid();
    return canvas && scene && size?.sceneId === scene.id ? { canvas, scene, size } : null;
  }

  private write(
    sceneId: string,
    userId: string | null,
    cells: Uint8Array,
    size: FogGridSize,
  ): void {
    const { archive } = this.options;
    const id = fogDocumentId(sceneId, userId);
    const old = archive.list(sceneId).find((doc) => doc.id === id);
    archive.put(
      createDocument('FogExploration', {
        ...old,
        id,
        sceneId,
        userId,
        shared: userId === null,
        explored: encodeFogRleBase64(cells),
        cols: size.cols,
        rows: size.rows,
        timestamp: Date.now(),
      }),
    );
  }

  /** The scene was loaded, its settings or its fog have changed. */
  show(): void {
    const look = this.look();
    // The steps of one change of ours are not worth showing
    if (!look || this.busy) return;
    const { canvas, scene, size } = look;
    if (scene.sharedFog) this.share(scene.id, size);
    const own = fogDocumentId(scene.id, this.options.getGmId());
    const party = new Uint8Array(size.cols * size.rows);
    const explored = new Uint8Array(party.length);
    for (const doc of this.options.archive.list(scene.id)) {
      addFogCells(doc.id === own ? explored : party, readFogCells(doc, size));
    }
    if (this.unsaved?.sceneId === scene.id && this.unsaved.cells.length === explored.length) {
      addFogCells(explored, this.unsaved.cells);
    }
    canvas.setPartyFog(party);
    canvas.setExploredFog(explored);
  }

  /** Shared fog has just been switched on: what each player has explored belongs to all of them. */
  private share(sceneId: string, size: FogGridSize): void {
    const { archive, getGmId } = this.options;
    const common = fogDocumentId(sceneId, null);
    const own = fogDocumentId(sceneId, getGmId());
    const docs = archive.list(sceneId);
    const personal = docs.filter((doc) => doc.id !== common && doc.id !== own);
    if (personal.length === 0) return;
    const cells = new Uint8Array(size.cols * size.rows);
    for (const doc of docs) if (doc.id !== own) addFogCells(cells, readFogCells(doc, size));
    this.asOne(() => {
      this.write(sceneId, null, cells, size);
      for (const doc of personal) archive.remove(doc.id);
    });
  }

  private asOne(change: () => void): void {
    this.busy = true;
    try {
      change();
    } finally {
      this.busy = false;
    }
  }

  /** The GM has seen these cells with a selected token. */
  explored(cells: Uint8Array): void {
    const look = this.look();
    if (!look) return;
    const { id } = look.scene;
    if (this.unsaved?.sceneId !== id || this.unsaved.cells.length !== cells.length) {
      this.flush();
      this.unsaved = { sceneId: id, cells: new Uint8Array(cells.length) };
    }
    addFogCells(this.unsaved.cells, cells);
    this.timer ??= setTimeout(() => this.flush(), SAVE_OWN_MS);
  }

  /** Saves what the GM has explored. */
  flush(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const { unsaved } = this;
    this.unsaved = null;
    const look = this.look();
    if (!unsaved || unsaved.sceneId !== look?.scene.id) return;
    const { size } = look;
    if (unsaved.cells.length !== size.cols * size.rows) return;
    const gmId = this.options.getGmId();
    const id = fogDocumentId(unsaved.sceneId, gmId);
    const old = this.options.archive.list(unsaved.sceneId).find((doc) => doc.id === id);
    const cells = old ? readFogCells(old, size) : new Uint8Array(unsaved.cells.length);
    if (addFogCells(cells, unsaved.cells)) this.write(unsaved.sceneId, gmId, cells, size);
  }

  /** The GM opened or closed a part of the map with the brush, for everybody at once. */
  paint(mode: 'reveal' | 'hide', cells: Uint8Array): void {
    const look = this.look();
    if (!look) return;
    const { scene, size } = look;
    const { archive, getGmId } = this.options;
    const common = fogDocumentId(scene.id, null);
    const own = fogDocumentId(scene.id, getGmId());
    this.asOne(() => {
      const docs = archive.list(scene.id);
      if (mode === 'reveal') {
        const old = docs.find((doc) => doc.id === common);
        const next = old ? readFogCells(old, size) : new Uint8Array(size.cols * size.rows);
        if (addFogCells(next, cells)) this.write(scene.id, null, next, size);
        return;
      }
      for (const doc of docs) {
        if (doc.id === own) continue;
        const next = readFogCells(doc, size);
        if (removeFogCells(next, cells)) this.write(scene.id, doc.userId, next, size);
      }
    });
    this.show();
  }

  /** Forgets what everybody has explored on a scene, whether or not they are at the table. */
  reset(sceneId: string): void {
    if (this.unsaved?.sceneId === sceneId) this.unsaved = null;
    this.asOne(() => {
      for (const doc of this.options.archive.list(sceneId)) this.options.archive.remove(doc.id);
    });
    this.show();
  }
}
