import {
  WallBvh,
  findGridPath,
  getEffectiveWallRestriction,
  pointInRegion,
  type Point,
} from '@delve/engine';
import type { TokenMoveValidator } from '@delve/networking';
import { isGamemaster, type SceneDocument, type TokenDocument } from '@delve/shared';

/** How far from its destination a teleported token may land and still count as teleported. */
const TELEPORT_TOLERANCE_PX = 1;

function isTeleport(
  scene: SceneDocument,
  token: TokenDocument,
  center: Point,
  x: number,
  y: number,
): boolean {
  return scene.regions.some(
    (region) =>
      region.behaviors.some(
        (b) =>
          b.type === 'teleport' &&
          (b.destinationSceneId === null || b.destinationSceneId === scene.id) &&
          b.destinationX !== null &&
          b.destinationY !== null &&
          Math.abs(b.destinationX - x) <= TELEPORT_TOLERANCE_PX &&
          Math.abs(b.destinationY - y) <= TELEPORT_TOLERANCE_PX,
      ) && pointInRegion(center, token.elevation, region),
  );
}

/**
 * The host's own wall check for players' moves: the player's canvas checks too, but it can be skipped
 * there (a `blink` move ignores walls). Pass the result as `tokenMoveValidator` of the host session.
 *
 * - With `waypoints` every leg of the path must be free of walls that block movement.
 * - Without them the peer only said where the token ended up. A straight line through a wall is then
 *   accepted only if a walkable way around exists, so a drag around a corner is not refused, while a
 *   closed room stays closed.
 * - A region teleport is free to cross walls; game masters are not checked.
 */
export function createWallMoveValidator(): TokenMoveValidator {
  // Versions of a scene share an unchanged wall list, so the index is rebuilt only when walls change.
  const indexes = new WeakMap<SceneDocument['walls'], WallBvh>();
  const indexOf = (scene: SceneDocument): WallBvh => {
    let bvh = indexes.get(scene.walls);
    if (!bvh) {
      bvh = new WallBvh(scene.walls);
      indexes.set(scene.walls, bvh);
    }
    return bvh;
  };

  return ({ scene, token, x, y, waypoints, user }) => {
    if (isGamemaster(user) || (token.x === x && token.y === y)) return { allowed: true };
    const bvh = indexOf(scene);
    if (bvh.size === 0) return { allowed: true };

    const halfW = token.width * scene.grid.size * 0.5;
    const halfH = token.height * scene.grid.size * 0.5;
    const centerAt = (p: Point): Point => ({ x: p.x + halfW, y: p.y + halfH });
    const from = centerAt(token);
    const to = centerAt({ x, y });
    // Each leg is walked at the height of its start: the new one is reached at the destination.
    const isFree = (points: readonly (Point & { elevation?: number })[]): boolean =>
      points.every((point, i) => {
        const start = points[i - 1];
        const elevation = start?.elevation ?? token.elevation;
        return (
          !start ||
          !bvh.checkMovementCollision(
            start,
            point,
            (entry) => getEffectiveWallRestriction(entry.wall, 'move', start, elevation) !== 'none',
          ).blocked
        );
      });

    if (isFree([from, ...(waypoints ?? []).map((p) => ({ ...p, ...centerAt(p) })), to]))
      return { allowed: true };
    if (isTeleport(scene, token, from, x, y)) return { allowed: true };
    if (!waypoints) {
      const path = findGridPath(from, to, { grid: scene.grid, bvh, elevation: token.elevation });
      if (path.found && isFree([from, ...path.worldPoints, to])) return { allowed: true };
    }
    return { allowed: false, reason: 'A wall blocks this move.' };
  };
}
