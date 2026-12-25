import type { TokenDocument } from '../../documents/index.js';

export type MovementPoint = TokenDocument['movementHistory'][number];

interface Place {
  readonly x: number;
  readonly y: number;
  readonly elevation: number;
}

export interface MovementStep extends Place {
  /** Corners of the path; without them it is a straight line. */
  readonly waypoints?: readonly Place[];
  /** Put there by a region or by hand: it cost no movement. */
  readonly displaced?: boolean;
}

const samePlace = (a: Place, b: Place): boolean =>
  a.x === b.x && a.y === b.y && a.elevation === b.elevation;

/** `b` lies on the straight way from `a` on to `c`. */
function isOnTheWay(a: MovementPoint, b: MovementPoint, c: MovementPoint): boolean {
  if (b.free || c.free || b.action !== c.action) return false;
  if (a.elevation !== b.elevation || b.elevation !== c.elevation) return false;
  const [abx, aby, bcx, bcy] = [b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y];
  return abx * bcy === aby * bcx && abx * bcx + aby * bcy > 0;
}

/**
 * What a token has walked since its turn began, with one more move (`TokenDocument#movementHistory`):
 * its top left corners in order. Steps in one direction are one leg.
 */
export function recordMovement(
  token: Place & Pick<TokenDocument, 'movementHistory'>,
  to: MovementStep,
  action: TokenDocument['movementAction'],
): MovementPoint[] {
  const history = [...token.movementHistory];
  const { x, y, elevation } = token;
  const last = history.at(-1);
  // The first point, or a gap: it was moved while nobody wrote it down
  if (!last || !samePlace(last, token)) history.push({ x, y, elevation, action, free: true });
  for (const place of [...(to.waypoints ?? []), to]) {
    const previous = history.at(-1)!;
    if (samePlace(previous, place)) continue;
    const point = {
      x: place.x,
      y: place.y,
      elevation: place.elevation,
      action,
      free: to.displaced === true,
    };
    const earlier = history.at(-2);
    if (earlier && isOnTheWay(earlier, previous, point)) history.pop();
    history.push(point);
  }
  return history.length > 1 ? history : [];
}

/** Whose movement is written down: tokens in an encounter that has started. */
export function fightingTokens(
  combats: Iterable<{
    readonly started: boolean;
    readonly combatants: readonly { readonly tokenId: string | null }[];
  }>,
): Set<string> {
  const ids = new Set<string>();
  for (const { started, combatants } of combats) {
    if (started) for (const { tokenId } of combatants) if (tokenId) ids.add(tokenId);
  }
  return ids;
}
