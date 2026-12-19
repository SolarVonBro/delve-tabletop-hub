import { createDocument, type FogExplorationDocument } from '@delve/shared';
import { clamp, type Point } from '../math/index.js';
import { pointInVisibilityPolygon } from '../vision/index.js';

export type FogBrushMode = 'reveal' | 'hide';
export type FogBrushShape = 'circle' | 'square';

export interface FogGridConfig {
  sceneId: string;
  sceneWidth: number;
  sceneHeight: number;
  /** World pixels per fog cell (32px => 256x256 = 64 KB for an 8192x8192 map!). */
  cellSize?: number;
  sharedFog?: boolean;
}

const SHARED_FOG_KEY = '__shared__';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    for (let j = 0; j < sub.length; j++) {
      binary += String.fromCharCode(sub[j]!);
    }
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  if (!encoded) return new Uint8Array(0);
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Compact Run-Length Encoding for binary fog grids (0 = unexplored, 1 = explored).
 * Encodes `[valueBit (7th bit) | runLength (1..127)]` per byte -> typically 96-99% compression!
 */
export function encodeFogRleBase64(cells: Uint8Array): string {
  if (cells.length === 0) return '';
  const chunks: number[] = [];
  let i = 0;
  while (i < cells.length) {
    const bit = cells[i]! ? 1 : 0;
    let run = 1;
    while (i + run < cells.length && run < 127 && (cells[i + run]! ? 1 : 0) === bit) {
      run += 1;
    }
    chunks.push((bit << 7) | run);
    i += run;
  }
  return bytesToBase64(new Uint8Array(chunks));
}

export function decodeFogRleBase64(encoded: string, expectedLength: number): Uint8Array {
  const out = new Uint8Array(expectedLength);
  if (!encoded) return out;
  const rle = base64ToBytes(encoded);
  let writeIdx = 0;
  for (let i = 0; i < rle.length && writeIdx < expectedLength; i++) {
    const token = rle[i]!;
    const bit = (token & 0x80) !== 0 ? 1 : 0;
    const run = token & 0x7f;
    const end = Math.min(expectedLength, writeIdx + run);
    for (let k = writeIdx; k < end; k++) {
      out[k] = bit;
    }
    writeIdx = end;
  }
  return out;
}

/**
 * Persistent Fog of War engine supporting:
 * - Independent per-user fog OR optional shared party fog (`sharedFog: true`)
 * - Fast polygon scanline reveal from Vision Polygons
 * - GM manual reveal / hide brush (circle or square)
 * - Reset fog button (per user or entire scene)
 * - Temporary masking by True Darkness sources (covers explored fog without erasing persistence)
 * - Compact RLE+Base64 persistence compatible with `FogExplorationDocument`
 */
export class FogOfWarManager {
  public readonly sceneId: string;
  public readonly sceneWidth: number;
  public readonly sceneHeight: number;
  public readonly cellSize: number;
  public readonly cols: number;
  public readonly rows: number;

  private sharedFog: boolean;
  private readonly grids = new Map<string, Uint8Array>();
  private revision = 0;

  constructor(config: FogGridConfig) {
    this.sceneId = config.sceneId;
    this.sceneWidth = Math.max(100, config.sceneWidth);
    this.sceneHeight = Math.max(100, config.sceneHeight);
    this.cellSize = Math.max(8, config.cellSize ?? 32);
    this.cols = Math.ceil(this.sceneWidth / this.cellSize);
    this.rows = Math.ceil(this.sceneHeight / this.cellSize);
    this.sharedFog = config.sharedFog ?? false;
  }

  get isSharedFog(): boolean {
    return this.sharedFog;
  }

  get currentRevision(): number {
    return this.revision;
  }

  setSharedFog(shared: boolean): void {
    this.sharedFog = shared;
    this.revision += 1;
  }

  private resolveKey(userId: string): string {
    return this.sharedFog ? SHARED_FOG_KEY : userId;
  }

  private getOrCreateGrid(userId: string): Uint8Array {
    const key = this.resolveKey(userId);
    let grid = this.grids.get(key);
    if (!grid) {
      grid = new Uint8Array(this.cols * this.rows);
      this.grids.set(key, grid);
    }
    return grid;
  }

  getGrid(userId: string): Uint8Array {
    return this.getOrCreateGrid(userId);
  }

  /**
   * Returns true if world point `(x, y)` has been explored by `userId` (or the party if shared),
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

    const grid = this.grids.get(this.resolveKey(userId));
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
   * Reveals all fog cells whose centers fall inside a visibility polygon (`Float32Array`).
   * Uses fast AABB-bounded scanline intersection rasterization. Returns number of newly revealed cells.
   */
  revealPolygon(userId: string, polygon: Float32Array): number {
    const vertexCount = polygon.length >>> 1;
    if (vertexCount < 3) return 0;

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
    if (maxX < 0 || minX > this.sceneWidth) return 0;

    const grid = this.getOrCreateGrid(userId);
    const intersections: number[] = [];
    let changed = 0;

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
        for (let col = startCol; col <= endCol; col++) {
          const idx = rowOffset + col;
          if (grid[idx] === 0) {
            grid[idx] = 1;
            changed += 1;
          }
        }
      }
    }

    if (changed > 0) {
      this.revision += 1;
    }
    return changed;
  }

  /**
   * GM manual fog brush: reveals or hides fog cells within `radiusPx` of `center`.
   */
  paintBrush(
    userId: string,
    center: Point,
    radiusPx: number,
    mode: FogBrushMode,
    shape: FogBrushShape = 'circle',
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

  /**
   * Resets fog of war to completely unexplored for a specific user (or all users when omitted).
   */
  resetFog(userId?: string): void {
    if (userId !== undefined) {
      const key = this.resolveKey(userId);
      const grid = this.grids.get(key);
      if (grid) {
        grid.fill(0);
      }
    } else {
      for (const grid of this.grids.values()) {
        grid.fill(0);
      }
    }
    this.revision += 1;
  }

  getExploredRatio(userId: string): number {
    const grid = this.grids.get(this.resolveKey(userId));
    if (!grid || grid.length === 0) return 0;
    let count = 0;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === 1) count += 1;
    }
    return count / grid.length;
  }

  /**
   * Exports persistent fog state as a valid `FogExplorationDocument` with RLE+Base64 payload.
   */
  toDocument(userId: string): FogExplorationDocument {
    const grid = this.getOrCreateGrid(userId);
    return createDocument('FogExploration', {
      sceneId: this.sceneId,
      userId: this.sharedFog ? null : userId,
      shared: this.sharedFog,
      encoding: 'rle-base64',
      explored: encodeFogRleBase64(grid),
      timestamp: Date.now(),
    });
  }

  /**
   * Restores persistent fog state from a saved `FogExplorationDocument`.
   */
  loadFromDocument(doc: FogExplorationDocument): void {
    const key = doc.shared ? SHARED_FOG_KEY : (doc.userId ?? SHARED_FOG_KEY);
    const decoded = decodeFogRleBase64(doc.explored, this.cols * this.rows);
    this.grids.set(key, decoded);
    this.revision += 1;
  }
}
