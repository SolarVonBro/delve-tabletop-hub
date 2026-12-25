import type { TokenDocument } from '@delve/shared';
import { snapTokenPosition, type GridConfig } from '../grid/index.js';
import type { Point } from '../math/index.js';
import { getEffectiveWallRestriction, type WallBvh } from '../walls/index.js';

export interface DragPoint extends Point {
  elevation: number;
}

/** Where a wall ends a drag. Places are the top left corner of the token. */
export interface DragStop extends DragPoint {
  /** Corners of the path that were reached. */
  waypoints: DragPoint[];
}

/**
 * How far a token gets on the way to where it is dragged; `null` when no wall is in the way. It stops at the
 * last grid space before the wall, or right at it without snapping.
 */
export function stopAtWall(
  token: Pick<TokenDocument, 'x' | 'y' | 'width' | 'height' | 'elevation'>,
  to: Point,
  options: {
    bvh: WallBvh;
    grid: GridConfig;
    /** Drag ruler points of the token under the pointer; the others keep their offset in space and height. */
    path?: readonly DragPoint[];
    freeMove?: boolean;
  },
): DragStop | null {
  const { bvh, grid, path = [], freeMove = false } = options;
  if (bvh.size === 0) return null;
  const halfW = token.width * grid.size * 0.5;
  const halfH = token.height * grid.size * 0.5;
  const center = ({ x, y }: Point): Point => ({ x: x + halfW, y: y + halfH });
  const corner = ({ x, y }: Point): Point => ({ x: x - halfW, y: y - halfH });

  const start = { ...center(token), elevation: token.elevation };
  const first = path[0] ?? start;
  const points: DragPoint[] = [
    start,
    ...path.slice(1, -1).map((p) => ({
      x: p.x + start.x - first.x,
      y: p.y + start.y - first.y,
      elevation: p.elevation + start.elevation - first.elevation,
    })),
    { ...center(to), elevation: start.elevation },
  ];

  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!;
    const target = points[i]!;
    // Every leg is walked at the height of its start
    const check = (end: Point) =>
      bvh.checkMovementCollision(
        from,
        end,
        ({ wall }) => getEffectiveWallRestriction(wall, 'move', from, from.elevation) !== 'none',
      );
    const { blocked, hit } = check(target);
    if (!blocked) continue;

    const length = Math.hypot(target.x - from.x, target.y - from.y);
    // Two pixels short of the wall
    const reach = Math.max(0, (hit?.t ?? 0) - 2);
    const along = (distance: number): Point => ({
      x: from.x + ((target.x - from.x) * distance) / length,
      y: from.y + ((target.y - from.y) * distance) / length,
    });
    let place = corner(freeMove ? along(reach) : from);
    for (let distance = reach; !freeMove && distance > 0; distance -= grid.size * 0.25) {
      const { x, y } = corner(along(distance));
      const space = snapTokenPosition(x, y, token.width, token.height, grid, false);
      if (check(center(space)).blocked) continue;
      place = { x: space.x, y: space.y };
      break;
    }
    return {
      ...place,
      elevation: from.elevation,
      waypoints: points.slice(1, i).map((p) => ({ ...corner(p), elevation: p.elevation })),
    };
  }
  return null;
}
