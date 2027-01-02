import { FOG_CELL_SIZE, fogGridSize } from '@delve/shared';
import { clamp, type Point } from '../math/index.js';
import { pointInVisibilityPolygon } from '../vision/index.js';

export type FogBrushMode = 'reveal' | 'hide';
export type FogBrushShape = 'circle' | 'square';

export interface FogGridConfig {
  sceneId: string;
  sceneWidth: number;
  sceneHeight: number;
  /** World pixels per fog cell. */
  cellSize?: number;
}

/** What is seen at the moment. */
export interface SeenAreas {
  /** Seen in any light. */
  open: readonly Float32Array[];
  /** Lit places, seen where a line of sight reaches them. */
  lit: ReadonlyArray<{ areas: readonly Float32Array[]; sight: readonly Float32Array[] }>;
}

/** Whose fog the GM sees when no token is selected: everything the players have explored. */
export const PARTY_FOG = '__party__';

/**
 * Explored cells of the scene on the canvas, one grid per viewer:
 * - fast polygon scanline reveal from vision polygons
 * - GM reveal / hide brush (circle or square)
 * - temporary masking by True Darkness sources (covers explored fog without erasing it)
 *
 * Who keeps the cells, and whether players share them, is up to the session (`FogExploration` documents).
 */
export class FogOfWarManager {
  public readonly sceneId: string;
  public readonly sceneWidth: number;
  public readonly sceneHeight: number;
  public readonly cellSize: number;
  public readonly cols: number;
  public readonly rows: number;

  private readonly grids = new Map<string, Uint8Array>();
  private revision = 0;

  constructor(config: FogGridConfig) {
    this.sceneId = config.sceneId;
    this.sceneWidth = Math.max(100, config.sceneWidth);
    this.sceneHeight = Math.max(100, config.sceneHeight);
    this.cellSize = Math.max(8, config.cellSize ?? FOG_CELL_SIZE);
    const { cols, rows } = fogGridSize(this.sceneWidth, this.sceneHeight, this.cellSize);
    this.cols = cols;
    this.rows = rows;
  }

  get currentRevision(): number {
    return this.revision;
  }

  private getOrCreateGrid(userId: string): Uint8Array {
    let grid = this.grids.get(userId);
    if (!grid) {
      grid = new Uint8Array(this.cols * this.rows);
      this.grids.set(userId, grid);
    }
    return grid;
  }

  getGrid(userId: string): Uint8Array {
    return this.getOrCreateGrid(userId);
  }

  /** Takes over the explored cells of a viewer; `true` when some that were explored are not any more. */
  setGrid(userId: string, cells: Uint8Array): boolean {
    const grid = this.getOrCreateGrid(userId);
    const lost = grid.some((cell, index) => cell === 1 && !cells[index]);
    grid.set(cells.subarray(0, grid.length));
    this.revision += 1;
    return lost;
  }

  /**
   * Returns true if world point `(x, y)` has been explored by `userId`,
   * optionally suppressed if currently covered by a True Darkness polygon!
   */
  isExploredAt(
    userId: string,
    point: Point,
    activeDarknessPolygons?: readonly Float32Array[],
  ): boolean {
    const col = Math.floor(point.x / this.cellSize);
    const row = Math.floor(point.y / this.cellSize);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;

    const grid = this.grids.get(userId);
    if (!grid || grid[row * this.cols + col] !== 1) return false;

    if (activeDarknessPolygons && activeDarknessPolygons.length > 0) {
      for (const poly of activeDarknessPolygons) {
        if (pointInVisibilityPolygon(point, poly)) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * Marks what is seen now as explored. Returns the number of newly revealed cells, which are also marked
   * in `found`.
   */
  revealSeen(userId: string, seen: SeenAreas, found?: Uint8Array): number {
    let changed = 0;
    for (const polygon of seen.open) changed += this.revealPolygon(userId, polygon, found);
    for (const { areas, sight } of seen.lit) {
      if (areas.length === 0 || sight.length === 0) continue;
      const inSight = new Uint8Array(this.cols * this.rows);
      for (const polygon of sight) this.scan(polygon, (cell) => (inSight[cell] = 1));
      for (const polygon of areas) changed += this.revealPolygon(userId, polygon, found, inSight);
    }
    return changed;
  }

  /**
   * Reveals all fog cells whose centers fall inside a visibility polygon, of those in `within`.
   * Returns the number of newly revealed cells, which are also marked in `found`.
   */
  revealPolygon(
    userId: string,
    polygon: Float32Array,
    found?: Uint8Array,
    within?: Uint8Array,
  ): number {
    const grid = this.getOrCreateGrid(userId);
    let changed = 0;
    this.scan(polygon, (cell) => {
      if (grid[cell] !== 0 || (within && !within[cell])) return;
      grid[cell] = 1;
      if (found) found[cell] = 1;
      changed += 1;
    });
    if (changed > 0) this.revision += 1;
    return changed;
  }

  /** Visits the cells whose centers fall inside the polygon: a fast AABB-bounded scanline. */
  private scan(polygon: Float32Array, visit: (cell: number) => void): void {
    const vertexCount = polygon.length >>> 1;
    if (vertexCount < 3) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < polygon.length; i += 2) {
      const x = polygon[i]!;
      const y = polygon[i + 1]!;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }

    const minRow = clamp(Math.floor(minY / this.cellSize), 0, this.rows - 1);
    const maxRow = clamp(Math.floor(maxY / this.cellSize), 0, this.rows - 1);
    if (maxX < 0 || minX > this.sceneWidth) return;

    const intersections: number[] = [];
    for (let row = minRow; row <= maxRow; row++) {
      const cy = (row + 0.5) * this.cellSize;
      intersections.length = 0;

      for (let i = 0, j = vertexCount - 1; i < vertexCount; j = i++) {
        const xi = polygon[i * 2]!;
        const yi = polygon[i * 2 + 1]!;
        const xj = polygon[j * 2]!;
        const yj = polygon[j * 2 + 1]!;

        if ((yi <= cy && yj > cy) || (yj <= cy && yi > cy)) {
          const xCross = xi + ((cy - yi) / (yj - yi)) * (xj - xi);
          intersections.push(xCross);
        }
      }

      if (intersections.length < 2) continue;
      intersections.sort((a, b) => a - b);

      const rowOffset = row * this.cols;
      for (let k = 0; k + 1 < intersections.length; k += 2) {
        const startCol = clamp(Math.floor(intersections[k]! / this.cellSize), 0, this.cols - 1);
        const endCol = clamp(Math.floor(intersections[k + 1]! / this.cellSize), 0, this.cols - 1);
        for (let col = startCol; col <= endCol; col++) visit(rowOffset + col);
      }
    }
  }

  /**
   * GM manual fog brush: reveals or hides fog cells within `radiusPx` of `center`. Every cell under the
   * brush is marked in `touched`, whether or not it was hidden before.
   */
  paintBrush(
    userId: string,
    center: Point,
    radiusPx: number,
    mode: FogBrushMode,
    { shape = 'circle', touched }: { shape?: FogBrushShape; touched?: Uint8Array } = {},
  ): number {
    const r = Math.max(1, radiusPx);
    const rSq = r * r;
    const minCol = clamp(Math.floor((center.x - r) / this.cellSize), 0, this.cols - 1);
    const maxCol = clamp(Math.floor((center.x + r) / this.cellSize), 0, this.cols - 1);
    const minRow = clamp(Math.floor((center.y - r) / this.cellSize), 0, this.rows - 1);
    const maxRow = clamp(Math.floor((center.y + r) / this.cellSize), 0, this.rows - 1);

    const grid = this.getOrCreateGrid(userId);
    const targetVal = mode === 'reveal' ? 1 : 0;
    let changed = 0;

    for (let row = minRow; row <= maxRow; row++) {
      const cy = (row + 0.5) * this.cellSize;
      const dy = cy - center.y;
      const rowOffset = row * this.cols;

      for (let col = minCol; col <= maxCol; col++) {
        if (shape === 'circle') {
          const cx = (col + 0.5) * this.cellSize;
          const dx = cx - center.x;
          if (dx * dx + dy * dy > rSq) continue;
        }
        const idx = rowOffset + col;
        if (touched) touched[idx] = 1;
        if (grid[idx] !== targetVal) {
          grid[idx] = targetVal;
          changed += 1;
        }
      }
    }

    if (changed > 0) {
      this.revision += 1;
    }
    return changed;
  }

  getExploredRatio(userId: string): number {
    const grid = this.grids.get(userId);
    if (!grid || grid.length === 0) return 0;
    let count = 0;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === 1) count += 1;
    }
    return count / grid.length;
  }
}
