import type { ClientCommandAction } from '@delve/networking';
import {
  addFogCells,
  encodeFogRleBase64,
  fogDocumentId,
  readFogCells,
  removeFogCells,
  type FogExplorationDocument,
  type FogGridSize,
  type SceneDocument,
} from '@delve/shared';

export interface FogCanvas {
  /** The grid of cells of the scene on the canvas. */
  getFogGrid(): ({ sceneId: string } & FogGridSize) | null;
  /** Shows what the viewer has explored; what they see now is explored anew when some of it is gone. */
  setExploredFog(cells: Uint8Array): void;
}

export interface FogClient {
  peekActiveScene(): Readonly<SceneDocument> | null;
  peekDocument(collection: 'FogExploration', id: string): Readonly<FogExplorationDocument> | null;
  sendCommand(action: ClientCommandAction): Promise<void>;
}

/** Exploration goes to the host this often at most. */
const SEND_EVERY_MS = 1000;

/**
 * A player's explored fog. The host keeps it: what everybody has explored or the GM has opened with the
 * brush (one document for all), and what this player has explored themselves. What they see for the first
 * time appears at once and goes to the host in portions; what the GM takes away disappears here as well.
 */
export class PlayerFog {
  /** What `stored` was made of: the scene, its size and the versions of the documents. */
  private source: readonly unknown[] = [];
  private place = '';
  /** Cells the host has; `null` = it has no fog for this player. */
  private stored: Uint8Array | null = null;
  /** Cells explored here that the host does not have yet. */
  private unsaved = new Uint8Array(0);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;
  private disposed = false;

  constructor(
    private readonly options: {
      client: FogClient;
      canvas: FogCanvas;
      getViewerId: () => string;
      sendEveryMs?: number;
    },
  ) {}

  private docId(scene: Readonly<SceneDocument>): string {
    return fogDocumentId(scene.id, scene.sharedFog ? null : this.options.getViewerId());
  }

  /** The scene on the canvas, if it is the one the host shows. */
  private look(): { scene: Readonly<SceneDocument>; size: FogGridSize } | null {
    const scene = this.options.client.peekActiveScene();
    const size = this.options.canvas.getFogGrid();
    return scene && size?.sceneId === scene.id ? { scene, size } : null;
  }

  /** The host's documents or the scene on the canvas may have changed. */
  follow(): void {
    const look = this.look();
    if (!look || this.disposed) return;
    const { scene, size } = look;
    const { client, canvas } = this.options;
    const place = `${scene.id}:${size.cols}x${size.rows}`;
    const docs = [
      client.peekDocument('FogExploration', fogDocumentId(scene.id, null)),
      scene.sharedFog ? null : client.peekDocument('FogExploration', this.docId(scene)),
    ];
    const source = [place, ...docs];
    if (source.every((part, index) => part === this.source[index])) return;
    if (place !== this.place) {
      this.stored = null;
      this.unsaved = new Uint8Array(size.cols * size.rows);
    }
    this.place = place;
    this.source = source;

    const before = this.stored;
    let next: Uint8Array | null = null;
    for (const doc of docs) {
      if (!doc) continue;
      const cells = readFogCells(doc, size);
      if (next) addFogCells(next, cells);
      else next = cells;
    }
    this.stored = next;
    if (next) {
      const has = next;
      // Taken away by the GM's brush, or arrived at the host
      this.unsaved = this.unsaved.map((cell, i) => (cell && !before?.[i] && !has[i] ? 1 : 0));
    } else if (before) {
      this.unsaved.fill(0);
    }
    const shown = this.unsaved.slice();
    if (next) addFogCells(shown, next);
    canvas.setExploredFog(shown);
  }

  /** The canvas loaded the scene anew and shows no fog of it yet. */
  reload(): void {
    this.source = [];
    this.place = '';
    this.follow();
  }

  /** The viewer has seen these cells for the first time. */
  explored(cells: Uint8Array): void {
    const look = this.look();
    if (!look || this.disposed || cells.length !== look.size.cols * look.size.rows) return;
    this.follow();
    const fresh = cells.slice();
    if (this.stored) removeFogCells(fresh, this.stored);
    if (addFogCells(this.unsaved, fresh)) this.schedule();
  }

  private schedule(): void {
    if (this.timer !== null || this.sending) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.options.sendEveryMs ?? SEND_EVERY_MS);
  }

  private async flush(): Promise<void> {
    const look = this.look();
    if (!look || this.disposed || !this.unsaved.includes(1)) return;
    const { scene, size } = look;
    const portion = this.unsaved.slice();
    this.sending = true;
    try {
      await this.options.client.sendCommand({
        type: 'fog.explore',
        sceneId: scene.id,
        cols: size.cols,
        rows: size.rows,
        cells: encodeFogRleBase64(portion),
        continues: this.options.client.peekDocument('FogExploration', this.docId(scene)) !== null,
      });
    } catch {
      // Offline or refused: it stays on this screen and goes with the next portion
    }
    this.sending = false;
    // Seen while the portion was on its way
    if (this.unsaved.some((cell, i) => cell === 1 && !portion[i])) this.schedule();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) clearTimeout(this.timer);
  }
}
