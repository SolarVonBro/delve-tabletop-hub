import { mechanicalTokenBounds, measureCuboidDistance, type GridConfig } from '@delve/engine';
import type { TokenSyncProvider } from '@delve/sdk';
import type { ActorDocument, TokenDocument, WallDocument } from '@delve/shared';

/** From a token to the square of the grid with this point in it, in units of the scene. */
function distanceToPoint(
  token: TokenDocument,
  point: { x: number; y: number },
  grid: GridConfig,
): number {
  const { size, distance, offsetX, offsetY } = grid;
  const space = mechanicalTokenBounds(token.x, token.y, token.width, token.height, grid);
  if (grid.type !== 'square') {
    const [x, y] = [space.x + space.w / 2, space.y + space.h / 2];
    return Math.round((Math.hypot(x - point.x, y - point.y) / size) * distance);
  }
  const x = offsetX + Math.floor((point.x - offsetX) / size) * size;
  const y = offsetY + Math.floor((point.y - offsetY) / size) * size;
  return measureCuboidDistance(space, { x, y, w: size, h: size }, grid);
}

/**
 * Whether one of the tokens is close enough to open the door (`reachEnforcement` of PF2e): to one of
 * its ends or to its middle. A system that does not ask for it lets everybody open it.
 */
export function reachesDoor(options: {
  door: WallDocument;
  grid: GridConfig;
  tokens: readonly TokenDocument[];
  actorOf: (token: TokenDocument) => ActorDocument | null;
  rule: TokenSyncProvider['doorReach'];
}): boolean {
  const { door, grid, tokens, actorOf, rule } = options;
  if (!rule?.isChecked()) return true;
  const [x1, y1, x2, y2] = door.c;
  const points = [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
    { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
  ];
  return tokens.some((token) => {
    const actor = actorOf(token);
    const reach = actor && rule.of(actor, token);
    return reach !== null && points.some((point) => distanceToPoint(token, point, grid) <= reach);
  });
}
