import {
  RegionWatch,
  WallBvh,
  findGridPath,
  getEffectiveWallRestriction,
  type PathPoint,
  type Point,
} from '@delve/engine';
import type { TokenMoveValidator } from '@delve/networking';
import { isGamemaster, type SceneDocument } from '@delve/shared';

/**
 * The host's own wall check for players' moves: the player's canvas checks too, but it can be skipped
 * there (a `blink` move ignores walls). Pass the result as `tokenMoveValidator` of the host session.
 *
 * - With `waypoints` every leg of the path must be free of walls that block movement.
 * - Without them the peer only said where the token ended up. A straight line through a wall is then
 *   accepted only if a walkable way around exists, so a drag around a corner is not refused, while a
 *   closed room stays closed.
 * - A region that does something with the token keeps it on its way: the move ends there, and the region
 *   works from there. Players do not know such regions, so their canvas cannot do it.
 *
 * Game masters are not checked.
 */
export function createWallMoveValidator(): TokenMoveValidator {
  // Versions of a scene share an unchanged wall list, so the index is rebuilt only when walls change.
  const indexes = new WeakMap<SceneDocument['walls'], WallBvh>();
  const regions = new RegionWatch();
  const indexOf = (scene: SceneDocument): WallBvh => {
    let bvh = indexes.get(scene.walls);
    if (!bvh) {
      bvh = new WallBvh(scene.walls);
      indexes.set(scene.walls, bvh);
    }
    return bvh;
  };

  return ({ scene, token, x, y, elevation, movementAction, waypoints, user }) => {
    const height = elevation ?? token.elevation;
    if (isGamemaster(user)) return { allowed: true };
    if (token.x === x && token.y === y && height === token.elevation) return { allowed: true };
    const bvh = indexOf(scene);

    const halfW = token.width * scene.grid.size * 0.5;
    const halfH = token.height * scene.grid.size * 0.5;
    const centerAt = (p: Point): Point => ({ x: p.x + halfW, y: p.y + halfH });
    const from = centerAt(token);
    const to = centerAt({ x, y });
    // Each leg is walked at the height of its start: the new one is reached at the destination.
    const isFree = (points: readonly (Point & { elevation?: number })[]): boolean =>
      points.every((point, i) => {
        const start = points[i - 1];
        const at = start?.elevation ?? token.elevation;
        return (
          !start ||
          !bvh.checkMovementCollision(
            start,
            point,
            (entry) => getEffectiveWallRestriction(entry.wall, 'move', start, at) !== 'none',
          ).blocked
        );
      });
    /** The corners of the way around the walls, when the peer did not tell the path. */
    let around: readonly Point[] = [];
    const isReachable = (): boolean => {
      if (bvh.size === 0) return true;
      if (isFree([from, ...(waypoints ?? []).map((p) => ({ ...p, ...centerAt(p) })), to])) {
        return true;
      }
      if (waypoints) return false;
      const path = findGridPath(from, to, { grid: scene.grid, bvh, elevation: token.elevation });
      if (!path.found || !isFree([from, ...path.worldPoints, to])) return false;
      around = path.worldPoints.slice(1, -1).map((p) => ({ x: p.x - halfW, y: p.y - halfH }));
      return true;
    };
    if (!isReachable()) return { allowed: false, reason: 'A wall blocks this move.' };

    let last = token.elevation;
    const corners = (waypoints ?? around).map((p: Point & { elevation?: number }): PathPoint => {
      last = p.elevation ?? last;
      return { x: p.x, y: p.y, elevation: last };
    });
    const start = { x: token.x, y: token.y, elevation: token.elevation };
    const stop = regions.stopOnTheWay(
      scene,
      token,
      [start, ...corners, { x, y, elevation: height }],
      { action: movementAction ?? token.movementAction, isGm: false },
    );
    if (stop) {
      const { x, y, elevation, waypoints } = stop;
      return { allowed: true, x, y, elevation, waypoints };
    }
    return corners.length > 0 ? { allowed: true, waypoints: corners } : { allowed: true };
  };
}
