import type { GridConfig } from './gridMath.js';

/** Token space in scene pixels; elevation in scene units, depth (height) in grid squares. */
export interface CuboidBounds {
  x: number;
  y: number;
  w: number;
  h: number;
  elevation?: number;
  depth?: number;
}

/**
 * PF2e `mechanicalBounds`: a tiny token (< 1 square) takes the whole square it stands in for distance,
 * auras and flanking.
 */
export function mechanicalTokenBounds(
  x: number,
  y: number,
  width: number,
  height: number,
  grid: GridConfig,
): CuboidBounds {
  const gs = Math.max(1, grid.size);
  if (width >= 1 && height >= 1) return { x, y, w: width * gs, h: height * gs };
  const col = Math.floor((x + width * gs * 0.5 - grid.offsetX) / gs);
  const row = Math.floor((y + height * gs * 0.5 - grid.offsetY) / gs);
  return {
    x: grid.offsetX + col * gs,
    y: grid.offsetY + row * gs,
    w: Math.max(gs, width * gs),
    h: Math.max(gs, height * gs),
  };
}

const EPS = 1e-4;

/**
 * Squares between two intervals: 0 when they overlap, 1 when they touch. Edges are snapped to the grid
 * towards the other interval, like `measureDistanceCuboid`.
 */
function axisSquares(a0: number, aLen: number, b0: number, bLen: number, gs: number): number {
  const snap = (v: number, up: boolean): number =>
    up ? Math.ceil(v / gs - EPS) : Math.floor(v / gs + EPS);
  const aStart = snap(a0, a0 < b0);
  const bStart = snap(b0, b0 < a0);
  const aEnd = aStart + Math.ceil(aLen / gs - EPS);
  const bEnd = bStart + Math.ceil(bLen / gs - EPS);
  const gap = Math.max(aStart - bEnd, bStart - aEnd);
  return gap >= 0 ? gap + 1 : 0;
}

/**
 * Shortest distance between two token spaces in scene units (`foundryvtt/pf2e` `measureDistanceCuboid`):
 * adjacent spaces are one square apart, overlapping ones are at distance 0.
 */
export function measureCuboidDistance(
  a: CuboidBounds,
  b: CuboidBounds,
  grid: GridConfig,
  /** Reach the distance is compared with: a 10-foot reach covers 2 squares diagonally. */
  reach?: number,
): number {
  const gs = Math.max(1, grid.size);
  const unit = Math.max(0.01, grid.distance);

  const overlaps =
    b.x + b.w > a.x + EPS &&
    b.x < a.x + a.w - EPS &&
    b.y + b.h > a.y + EPS &&
    b.y < a.y + a.h - EPS;
  const ax = a.x - grid.offsetX;
  const ay = a.y - grid.offsetY;
  const bx = b.x - grid.offsetX;
  const by = b.y - grid.offsetY;
  const nx = overlaps ? 0 : axisSquares(ax, a.w, bx, b.w, gs);
  const ny = overlaps ? 0 : axisSquares(ay, a.h, by, b.h, gs);

  const za = (a.elevation ?? 0) / unit;
  const zb = (b.elevation ?? 0) / unit;
  let nz = 0;
  if (za !== zb) {
    const topA = za + (a.depth ?? 1);
    const topB = zb + (b.depth ?? 1);
    if (!(topB > za + EPS && zb < topA - EPS)) {
      nz = axisSquares(za, a.depth ?? 1, zb, b.depth ?? 1, 1);
    }
  }

  if (grid.diagonals === 'manhattan') return (nx + ny + nz) * grid.distance;
  if (grid.diagonals === 'euclidean') {
    return Math.round(Math.hypot(nx, ny, nz) * grid.distance * 10) / 10;
  }
  if (grid.diagonals === '5-10-5') {
    const [low, mid, high] = [nx, ny, nz].sort((u, v) => u - v) as [number, number, number];
    const reduction = mid > 1 && reach !== undefined && reach === unit * 2 ? 1 : 0;
    return (Math.floor(low * 1.75 + (mid - low) * 1.5 + (high - mid)) - reduction) * grid.distance;
  }
  return Math.max(nx, ny, nz) * grid.distance;
}
