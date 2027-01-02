import {
  areaOrigin,
  pointInShapes,
  shapeBounds,
  shapeOrigin,
  type RegionDocument,
  type RegionShape,
  type TokenDocument,
} from '@delve/shared';
import {
  cellToWorldCenter,
  getTokenFootprint,
  getVisibleGridCells,
  type GridCell,
  type GridConfig,
} from '../grid/index.js';
import type { Point } from '../math/index.js';
import { hasLineOfSense } from '../vision/index.js';
import type { WallBvh } from '../walls/index.js';

/** Whether a wall of this kind stands between two points. */
export type WallTest = (
  from: Point,
  to: Point,
  kind: RegionDocument['restriction']['type'],
) => boolean;

/** Looks for walls on a floor. One that goes through the origin itself cuts nothing off, as in Foundry. */
export const wallTest =
  (bvh: WallBvh, elevation = 0): WallTest =>
  (from, to, kind) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length <= 1) return false;
    const start = { x: from.x + (to.x - from.x) / length, y: from.y + (to.y - from.y) / length };
    return !hasLineOfSense(bvh, start, to, kind, elevation);
  };

export interface RegionCoverage {
  covered: GridCell[];
  /** Squares in range that a wall cuts off. */
  blocked: GridCell[];
}

export const cellKey = ({ col, row }: GridCell): string => `${col},${row}`;

/** Distance by the rule of the grid, where a part of a square counts as a whole one (PF2e `measureDistance`). */
function countDistance(from: Point, to: Point, { size, distance, diagonals }: GridConfig): number {
  const squares = (pixels: number): number => Math.ceil(Math.abs(pixels) / size - 1e-9);
  const [nx, ny] = [squares(to.x - from.x), squares(to.y - from.y)];
  const [less, more] = [Math.min(nx, ny), Math.max(nx, ny)];
  if (diagonals === '5-10-5') return (more + Math.floor(less / 2)) * distance;
  if (diagonals === '5-5-5') return more * distance;
  if (diagonals === 'manhattan') return (nx + ny) * distance;
  return Math.hypot(nx, ny) * distance;
}

interface CountedArea {
  /** The line of effect starts here. */
  origin: Point;
  contains: (center: Point) => boolean;
}

/**
 * Areas whose squares are counted instead of cut out by the shape: `coverage.ts` of `foundryvtt/pf2e`, and
 * the emanation, which is measured from every square of its token.
 */
function countedArea(shape: RegionShape, grid: GridConfig): CountedArea | null {
  const { size } = grid;
  const units = (pixels: number): number => (pixels / size) * grid.distance + 1e-6;
  // A point that stands in the middle of a square is moved to its side in the direction of the area
  const onLine = (value: number, offset: number): boolean => {
    const rest = Math.abs(value - offset) % size;
    return rest < 1e-6 || size - rest < 1e-6;
  };
  const toSide = ({ x, y }: Point, degrees: number): Point => {
    const angle = (degrees * Math.PI) / 180;
    const step = (part: number): number => (Math.sign(Math.round(part * 100)) * size) / 2;
    return {
      x: onLine(x, grid.offsetX) ? x : x + step(Math.cos(angle)),
      y: onLine(y, grid.offsetY) ? y : y + step(Math.sin(angle)),
    };
  };

  if (shape.type === 'circle') {
    const origin = { x: shape.x, y: shape.y };
    const radius = units(shape.radius);
    return { origin, contains: (center) => countDistance(origin, center, grid) <= radius };
  }

  if (shape.type === 'cone') {
    const origin = toSide(shape, shape.rotation);
    const radius = units(shape.radius);
    const half = shape.angle / 2 + 1e-6;
    return {
      origin,
      contains: (center) => {
        if (countDistance(origin, center, grid) > radius) return false;
        const angle = (Math.atan2(center.y - origin.y, center.x - origin.x) * 180) / Math.PI;
        const off = (((angle - shape.rotation) % 360) + 540) % 360;
        return Math.abs(off - 180) <= half;
      },
    };
  }

  if (shape.type === 'line') {
    const angle = (shape.rotation * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    // Unlike a cone a line steps back to the corner it is fired from
    const back = toSide(shape, shape.rotation + 180);
    const half = shape.width / 2;
    return {
      origin: back,
      contains: (center) => {
        const [dx, dy] = [center.x - back.x, center.y - back.y];
        const along = dx * cos + dy * sin;
        // Squares on the very edge count on one side only
        const across = dy * cos - dx * sin + 0.001;
        return along >= 0 && along <= shape.length && across > -half && across <= half;
      },
    };
  }

  if (shape.type === 'emanation') {
    const { base } = shape;
    const radius = units(shape.radius);
    // The nearest square of the token: the middle of the base if it is smaller than a square
    const nearest = (value: number, from: number, length: number): number =>
      length <= size
        ? from + length / 2
        : Math.min(Math.max(value, from + size / 2), from + length - size / 2);
    return {
      origin: shapeOrigin(shape),
      contains: (center) =>
        countDistance(
          { x: nearest(center.x, base.x, base.width), y: nearest(center.y, base.y, base.height) },
          center,
          grid,
        ) <= radius,
    };
  }
  return null;
}

/** The squares a region covers, and those a wall takes from it. */
export function coverRegion(
  region: Pick<RegionDocument, 'shapes' | 'restriction'>,
  grid: GridConfig,
  isBlocked: WallTest,
): RegionCoverage {
  const coverage: RegionCoverage = { covered: [], blocked: [] };
  if (grid.type === 'gridless' || region.shapes.length === 0) return coverage;
  const [first] = region.shapes;
  const single = region.shapes.length === 1 && first && !first.hole;
  const counted = single && grid.type === 'square' ? countedArea(first, grid) : null;
  const { enabled, type } = region.restriction;
  const walls = enabled ? type : counted ? 'move' : null;
  const origins = region.shapes.filter((shape) => !shape.hole).map((shape) => shapeOrigin(shape));

  const seen = new Set<string>();
  for (const shape of region.shapes) {
    if (shape.hole) continue;
    const { x, y, width, height } = shapeBounds(shape);
    const bounds = {
      minX: x - grid.size,
      minY: y - grid.size,
      maxX: x + width + grid.size,
      maxY: y + height + grid.size,
    };
    for (const cell of getVisibleGridCells(bounds, grid)) {
      const key = cellKey(cell);
      if (seen.has(key)) continue;
      seen.add(key);
      const center = cellToWorldCenter(cell, grid);
      if (center.x < 0 || center.y < 0) continue;
      const inside = counted ? counted.contains(center) : pointInShapes(center, region.shapes);
      if (!inside) continue;
      const reached =
        !walls ||
        (counted ? [counted.origin] : origins).some((origin) => !isBlocked(origin, center, walls));
      (reached ? coverage.covered : coverage.blocked).push(cell);
    }
  }
  return coverage;
}

/** Whether the region reaches this height: its top belongs to the floor above, unless it is flat. */
export function isAtHeight(
  { elevation: { bottom, top } }: RegionDocument,
  elevation: number,
): boolean {
  if (bottom !== null && elevation < bottom) return false;
  return top === null || elevation < top || (elevation === top && bottom === top);
}

/** Tokens that stand on the covered squares, or in the shape itself where there are no squares. */
export function tokensInRegion(
  region: RegionDocument,
  tokens: readonly TokenDocument[],
  grid: GridConfig,
  isBlocked: WallTest,
): TokenDocument[] {
  const cells = new Set(coverRegion(region, grid, isBlocked).covered.map(cellKey));
  return tokens.filter(({ x, y, width, height, elevation }) => {
    if (!isAtHeight(region, elevation)) return false;
    const { occupiedCells, boundingRect } = getTokenFootprint(x, y, width, height, grid);
    if (grid.type !== 'gridless') return occupiedCells.some((cell) => cells.has(cellKey(cell)));
    const center = {
      x: boundingRect.x + boundingRect.width / 2,
      y: boundingRect.y + boundingRect.height / 2,
    };
    return pointInShapes(center, region.shapes);
  });
}

/** Cones look along the lines and diagonals of the grid, everything else is aimed finer. */
export const aimStep = (shape: RegionShape): number => (shape.type === 'cone' ? 45 : 5);
export const isAimed = ({ type }: RegionShape): boolean => type === 'cone' || type === 'line';

/** Where the shape of a new region, or of an area that is moved, may stand (`RegionPF2e#snappingMode`). */
export function snapArea(point: Point, shape: RegionShape, grid: GridConfig): Point {
  const { size, offsetX, offsetY, type } = grid;
  if (type === 'gridless') return { ...point };
  const at = (value: number, offset: number, shift: number): number =>
    offset + (Math.round((value - offset) / size - shift) + shift) * size;
  const candidate = (shiftX: number, shiftY: number): Point => ({
    x: at(point.x, offsetX, shiftX),
    y: at(point.y, offsetY, shiftY),
  });
  const corner = candidate(0, 0);
  const middle = candidate(0.5, 0.5);
  const sides = [candidate(0.5, 0), candidate(0, 0.5)];
  // The token of an emanation stands on whole squares
  const isEven = (length: number): boolean => Math.round(length / size) % 2 === 0;
  const allowed =
    shape.type === 'circle'
      ? [corner]
      : shape.type === 'cone'
        ? [corner, middle, ...sides]
        : shape.type === 'line'
          ? [corner, ...sides]
          : shape.type === 'emanation'
            ? [candidate(isEven(shape.base.width) ? 0 : 0.5, isEven(shape.base.height) ? 0 : 0.5)]
            : [corner, middle];
  const distance = ({ x, y }: Point): number => Math.hypot(x - point.x, y - point.y);
  return allowed.reduce((best, next) => (distance(next) < distance(best) ? next : best));
}

/** Whether the region is an area of an effect and not a plain region of the GM. */
export const isEffectArea = (region: Pick<RegionDocument, 'flags' | 'shapes'>): boolean =>
  region.shapes.length === 1 && areaOrigin(region).shape !== null;
