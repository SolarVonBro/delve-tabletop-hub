import {
  pointInShapes,
  shapeBounds,
  type RegionDocument,
  type TELEPORT_PLACEMENTS,
  type TokenDocument,
} from '@delve/shared';
import {
  cellToWorldCenter,
  getTokenFootprint,
  snapTokenPosition,
  worldToCell,
} from '../grid/index.js';
import type { Point } from '../math/index.js';
import { WallBvh } from '../walls/index.js';
import { cellKey, coverRegion, isAtHeight, wallTest } from './regionCoverage.js';
import type { PathPoint, RegionGround } from './regionEvents.js';

/** The middle of everything a region covers. */
function middleOf(region: RegionDocument): Point {
  const boxes = region.shapes.filter((shape) => !shape.hole).map((shape) => shapeBounds(shape));
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

export interface LandingOptions {
  /** In the middle, as it stood in the region it leaves, or anywhere. */
  placement: (typeof TELEPORT_PLACEMENTS)[number];
  snap: boolean;
  /** The region it leaves. */
  from: RegionDocument;
  /** 0 to 1, for `random`. */
  random?: () => number;
}

/**
 * Where a token arrives in a region, as its `x`, `y` and `elevation`: on free spaces if there are any.
 * `null` when the region covers nothing.
 */
export function landingPlace(
  region: RegionDocument,
  ground: RegionGround & { tokens: readonly TokenDocument[] },
  token: TokenDocument,
  { placement, snap, from, random = Math.random }: LandingOptions,
): PathPoint | null {
  if (!region.shapes.some((shape) => !shape.hole)) return null;
  const { grid } = ground;
  const { bottom, top } = region.elevation;
  const elevation = isAtHeight(region, token.elevation) ? token.elevation : (bottom ?? top ?? 0);
  const half = { x: (token.width * grid.size) / 2, y: (token.height * grid.size) / 2 };
  const middle = middleOf(region);
  const old = middleOf(from);
  const wanted: Point =
    placement === 'relative'
      ? {
          x: middle.x + token.x + half.x - old.x,
          y: middle.y + token.y + half.y - old.y,
        }
      : middle;

  const taken = new Set(
    ground.tokens
      .filter((other) => other.id !== token.id && other.elevation === elevation)
      .flatMap((other) =>
        getTokenFootprint(other.x, other.y, other.width, other.height, grid).occupiedCells.map(
          cellKey,
        ),
      ),
  );
  const isFree = ({ x, y }: Point): boolean =>
    getTokenFootprint(x, y, token.width, token.height, grid).occupiedCells.every(
      (cell) => !taken.has(cellKey(cell)),
    );
  const corner = ({ x, y }: Point): Point => ({ x: x - half.x, y: y - half.y });
  const at = ({ x, y }: Point): PathPoint => ({ x, y, elevation });

  if (!snap || grid.type === 'gridless') {
    if (placement !== 'random' && pointInShapes(wanted, region.shapes)) return at(corner(wanted));
    const boxes = region.shapes.filter((shape) => !shape.hole).map((shape) => shapeBounds(shape));
    let last: Point | null = null;
    for (let i = 0; i < 200; i++) {
      const box = boxes[Math.floor(random() * boxes.length)]!;
      const point = { x: box.x + random() * box.width, y: box.y + random() * box.height };
      if (!pointInShapes(point, region.shapes)) continue;
      last = corner(point);
      if (isFree(last)) return at(last);
    }
    return at(last ?? corner(wanted));
  }

  const { covered } = coverRegion(
    region,
    grid,
    wallTest(new WallBvh([...ground.walls]), bottom ?? 0),
  );
  const cells = new Set(covered.map(cellKey));
  const places = new Map<string, { place: Point; whole: boolean }>();
  for (const cell of covered) {
    const { x, y } = cellToWorldCenter(cell, grid);
    const place = snapTokenPosition(
      x - grid.size / 2,
      y - grid.size / 2,
      token.width,
      token.height,
      grid,
      false,
    );
    const { occupiedCells } = getTokenFootprint(place.x, place.y, token.width, token.height, grid);
    places.set(`${place.x},${place.y}`, {
      place,
      // A big token stands inside if there is room for it
      whole: occupiedCells.every((it) => cells.has(cellKey(it))),
    });
  }
  const all = [...places.values()];
  const best = [
    all.filter(({ place, whole }) => whole && isFree(place)),
    all.filter(({ place }) => isFree(place)),
    all,
  ].find((list) => list.length > 0);
  if (!best) {
    // Smaller than a grid space
    const { x, y } = cellToWorldCenter(worldToCell(middle, grid), grid);
    return at(corner({ x, y }));
  }
  if (placement === 'random') return at(best[Math.floor(random() * best.length)]!.place);
  const target = corner(wanted);
  const far = ({ place }: { place: Point }): number =>
    Math.hypot(place.x - target.x, place.y - target.y);
  return at(best.reduce((a, b) => (far(b) < far(a) ? b : a)).place);
}
