/**
 * Explored fog as a grid of cells (1 = explored). The host keeps one grid per player and scene (or one
 * for the whole party) in a `FogExploration` document; the canvas works with the same cells.
 */

/** World pixels per fog cell: 32 px make a 256 x 256 grid (64 KB) of an 8192 x 8192 map. */
export const FOG_CELL_SIZE = 32;

export interface FogGridSize {
  cols: number;
  rows: number;
}

export function fogGridSize(
  sceneWidth: number,
  sceneHeight: number,
  cellSize = FOG_CELL_SIZE,
): FogGridSize {
  return {
    cols: Math.ceil(Math.max(100, sceneWidth) / cellSize),
    rows: Math.ceil(Math.max(100, sceneHeight) / cellSize),
  };
}

/** The one document that holds what a user (`null`: the whole party) explored on a scene. */
export function fogDocumentId(sceneId: string, userId: string | null): string {
  return userId === null ? `fog.${sceneId}` : `fog.${sceneId}.${userId}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * Run-length encoding of a fog grid: every byte is `[value (bit 7) | run length (1..127)]`, which
 * usually takes 96-99% less than the cells themselves.
 */
export function encodeFogRleBase64(cells: Uint8Array): string {
  if (cells.length === 0) return '';
  const chunks: number[] = [];
  let i = 0;
  while (i < cells.length) {
    const bit = cells[i]! ? 1 : 0;
    let run = 1;
    while (i + run < cells.length && run < 127 && (cells[i + run]! ? 1 : 0) === bit) run += 1;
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
    const end = Math.min(expectedLength, writeIdx + (token & 0x7f));
    if (token & 0x80) out.fill(1, writeIdx, end);
    writeIdx = end;
  }
  return out;
}

/** Adds cells to a grid in place; `false` when it had all of them. */
export function addFogCells(target: Uint8Array, added: Uint8Array): boolean {
  let changed = false;
  for (let i = 0; i < target.length; i++) {
    if (!target[i] && added[i]) {
      target[i] = 1;
      changed = true;
    }
  }
  return changed;
}

/** Takes cells out of a grid in place; `false` when it had none of them. */
export function removeFogCells(target: Uint8Array, removed: Uint8Array): boolean {
  let changed = false;
  for (let i = 0; i < target.length; i++) {
    if (target[i] && removed[i]) {
      target[i] = 0;
      changed = true;
    }
  }
  return changed;
}

/** Fits cells to a scene that has got another size since: the top left corner stays where it was. */
export function fitFogCells(cells: Uint8Array, from: FogGridSize, to: FogGridSize): Uint8Array {
  if (from.cols === to.cols && from.rows === to.rows) return cells;
  const out = new Uint8Array(to.cols * to.rows);
  const cols = Math.min(from.cols, to.cols);
  for (let row = 0; row < Math.min(from.rows, to.rows); row++) {
    const start = row * from.cols;
    out.set(cells.subarray(start, start + cols), row * to.cols);
  }
  return out;
}

/** The cells of a stored document on the grid of its scene. */
export function readFogCells(
  doc: { explored: string; cols: number; rows: number },
  size: FogGridSize,
): Uint8Array {
  const from = doc.cols > 0 && doc.rows > 0 ? { cols: doc.cols, rows: doc.rows } : size;
  return fitFogCells(decodeFogRleBase64(doc.explored, from.cols * from.rows), from, size);
}
