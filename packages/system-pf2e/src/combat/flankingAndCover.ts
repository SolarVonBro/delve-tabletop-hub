import type { Pf2eModifierInput } from '../rules/modifiers/index.js';

/**
 * PF2e Remaster Map Flanking & Cover Automation:
 * - Automatic Flanking geometry on the grid: checks attacker & ally melee reach AND verifies
 *   whether the line between occupied squares passes through opposite sides or opposite corners
 *   of the target's footprint -> auto-applies `target:flanked` & `Off-Guard` (-2 circumstance AC).
 * - Cover toggles (`none`, `lesser +1`, `standard +2`, `greater +4`) + `Take Cover` upgrade.
 */

export interface MapTokenGeometry {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Footprint width in grid squares (e.g. 1 for Medium, 2 for Large, 0.5 for Tiny). */
  readonly widthSquares: number;
  readonly heightSquares: number;
  readonly elevation?: number;
  /** Height in grid squares (default 1). */
  readonly depthSquares?: number;
  /** Melee reach in feet (default 5 ft; 10 ft for reach weapons or Large creatures). */
  readonly reachFt?: number;
  readonly disposition: 'friendly' | 'neutral' | 'hostile' | 'secret';
  /** False if unconscious, paralyzed, or otherwise unable to act/threaten. */
  readonly canThreaten?: boolean;
  /** False for a creature that nobody can flank: All-Around Vision, a troop. */
  readonly flankable?: boolean;
  /** Whether flanking makes it off-guard; a number = only for attackers above this level (Deny Advantage). */
  readonly offGuardable?: boolean | number;
  readonly level?: number;
  /**
   * When positions do not matter (`flanking.canGangUp`): `true` = any other flanker is enough, a number = so
   * many of them, a kind = a companion of this kind next to the target.
   */
  readonly gangUp?: readonly (boolean | number | string)[];
  readonly companion?: 'animal-companion' | 'eidolon' | null;
}

export interface FlankingEvaluationResult {
  readonly isFlanked: boolean;
  /** The flanked creature is off-guard. */
  readonly offGuard: boolean;
  readonly attackerInReach: boolean;
  readonly flankingAllyIds: readonly string[];
  readonly rollOptions: readonly string[];
  readonly acModifier: Pf2eModifierInput | null;
}

/**
 * PF2e `mechanicalBounds`: Tiny tokens (< 1 square) expand to their full occupied 1×1 grid square
 * for distance, aura emanation, and flanking calculations (matching `TokenDocumentPF2e.mechanicalBounds`).
 */
function getTokenBounds(token: MapTokenGeometry, gridSize: number) {
  const isTinyW = token.widthSquares < 1;
  const isTinyH = token.heightSquares < 1;
  const minX = isTinyW ? Math.floor(token.x / gridSize) * gridSize : token.x;
  const minY = isTinyH ? Math.floor(token.y / gridSize) * gridSize : token.y;
  const effW = Math.max(1, token.widthSquares) * gridSize;
  const effH = Math.max(1, token.heightSquares) * gridSize;
  const maxX = minX + effW;
  const maxY = minY + effH;
  return {
    minX,
    minY,
    maxX,
    maxY,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
  };
}

/**
 * Squares between two intervals given in squares: 0 when they overlap, 1 when they touch. Edges off the grid
 * are snapped towards the other interval, like `measureDistanceCuboid`.
 */
function axisSquares(a0: number, a1: number, b0: number, b1: number): number {
  const snap = (v: number, up: boolean): number => (up ? Math.ceil(v - 1e-4) : Math.floor(v + 1e-4));
  const aStart = snap(a0, a0 < b0);
  const bStart = snap(b0, b0 < a0);
  const aEnd = aStart + Math.ceil(a1 - a0 - 1e-4);
  const bEnd = bStart + Math.ceil(b1 - b0 - 1e-4);
  const gap = Math.max(aStart - bEnd, bStart - aEnd);
  return gap >= 0 ? gap + 1 : 0;
}

/**
 * Distance between two token spaces by PF2e counting (`measureDistanceCuboid`), in feet: 5 for adjacent
 * tokens, 0 for overlapping ones, 5-10-5 diagonals in 3D. With `reachFt` the result is meant to be compared
 * with that reach: a 10-foot reach covers 2 squares diagonally.
 */
export function computeTokenDistanceFt(
  a: MapTokenGeometry,
  b: MapTokenGeometry,
  gridSize = 100,
  gridDistance = 5,
  reachFt?: number,
): number {
  const ba = getTokenBounds(a, gridSize);
  const bb = getTokenBounds(b, gridSize);
  const gs = gridSize;

  const overlaps =
    bb.maxX > ba.minX && bb.minX < ba.maxX && bb.maxY > ba.minY && bb.minY < ba.maxY;
  const nx = overlaps ? 0 : axisSquares(ba.minX / gs, ba.maxX / gs, bb.minX / gs, bb.maxX / gs);
  const ny = overlaps ? 0 : axisSquares(ba.minY / gs, ba.maxY / gs, bb.minY / gs, bb.maxY / gs);
  const za = (a.elevation ?? 0) / gridDistance;
  const zb = (b.elevation ?? 0) / gridDistance;
  const nz =
    za === zb ? 0 : axisSquares(za, za + (a.depthSquares ?? 1), zb, zb + (b.depthSquares ?? 1));

  const [low, mid, high] = [nx, ny, nz].sort((u, v) => u - v) as [number, number, number];
  const reduction = mid > 1 && reachFt === 10 ? 1 : 0;
  return (Math.floor(low * 1.75 + (mid - low) * 1.5 + (high - mid)) - reduction) * gridDistance;
}

function segmentIntersectsSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const eps = 1e-6;
  const cross = (ux: number, uy: number, vx: number, vy: number) => ux * vy - uy * vx;

  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = cross(rX, rY, sX, sY);
  const qpx = cx - ax;
  const qpy = cy - ay;

  if (Math.abs(denom) < eps) {
    // Collinear check
    if (Math.abs(cross(qpx, qpy, rX, rY)) > eps) return false;
    const dotRR = rX * rX + rY * rY;
    if (dotRR < eps) return false;
    const t0 = (qpx * rX + qpy * rY) / dotRR;
    const t1 = ((dx - ax) * rX + (dy - ay) * rY) / dotRR;
    return Math.max(0, Math.min(t0, t1)) <= Math.min(1, Math.max(t0, t1)) + eps;
  }

  const t = cross(qpx, qpy, sX, sY) / denom;
  const u = cross(qpx, qpy, rX, rY) / denom;
  return t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps;
}

/**
 * Checks whether a line between points A and B passes through opposite sides
 * (Left & Right OR Top & Bottom) OR opposite corners of the target rectangle.
 */
function linePassesOppositeSidesOrCorners(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rect: { minX: number; minY: number; maxX: number; maxY: number },
): boolean {
  const hitsLeft = segmentIntersectsSegment(
    ax,
    ay,
    bx,
    by,
    rect.minX,
    rect.minY,
    rect.minX,
    rect.maxY,
  );
  const hitsRight = segmentIntersectsSegment(
    ax,
    ay,
    bx,
    by,
    rect.maxX,
    rect.minY,
    rect.maxX,
    rect.maxY,
  );
  if (hitsLeft && hitsRight) return true;

  const hitsTop = segmentIntersectsSegment(
    ax,
    ay,
    bx,
    by,
    rect.minX,
    rect.minY,
    rect.maxX,
    rect.minY,
  );
  const hitsBottom = segmentIntersectsSegment(
    ax,
    ay,
    bx,
    by,
    rect.minX,
    rect.maxY,
    rect.maxX,
    rect.maxY,
  );
  if (hitsTop && hitsBottom) return true;

  return false;
}

const NOT_FLANKED: FlankingEvaluationResult = {
  isFlanked: false,
  offGuard: false,
  attackerInReach: false,
  flankingAllyIds: [],
  rollOptions: [],
  acModifier: null,
};

/** Whether the attacker flanks the target (`TokenPF2e#isFlanking`). */
export function evaluateFlanking(
  attacker: MapTokenGeometry,
  target: MapTokenGeometry,
  otherTokens: readonly MapTokenGeometry[],
  options: { gridSize?: number; gridDistance?: number } = {},
): FlankingEvaluationResult {
  const gridSize = options.gridSize ?? 100;
  const gridDistance = options.gridDistance ?? 5;
  const threatens = (token: MapTokenGeometry): boolean => {
    if (token.canThreaten === false || token.disposition === target.disposition) return false;
    const reach = token.reachFt ?? 5;
    return computeTokenDistanceFt(token, target, gridSize, gridDistance, reach) <= reach;
  };
  if (target.flankable === false || !threatens(attacker)) return NOT_FLANKED;

  const buddies = otherTokens.filter(
    (token) =>
      token.id !== attacker.id &&
      token.id !== target.id &&
      token.disposition === attacker.disposition &&
      threatens(token),
  );
  const isAdjacent = (token: MapTokenGeometry): boolean =>
    computeTokenDistanceFt(token, target, gridSize, gridDistance) <= gridDistance;
  const own = attacker.gangUp ?? [];
  const allCount = own.some((g) => g === true || (typeof g === 'number' && g <= buddies.length));

  const { cx, cy } = getTokenBounds(attacker, gridSize);
  const bounds = getTokenBounds(target, gridSize);
  const flankingAllyIds = buddies
    .filter((buddy) => {
      if (allCount || buddy.gangUp?.includes(true)) return true;
      if (buddy.companion && own.includes(buddy.companion)) {
        if (isAdjacent(attacker) && isAdjacent(buddy)) return true;
      }
      const center = getTokenBounds(buddy, gridSize);
      return linePassesOppositeSidesOrCorners(cx, cy, center.cx, center.cy, bounds);
    })
    .map((buddy) => buddy.id);
  if (flankingAllyIds.length === 0) return { ...NOT_FLANKED, attackerInReach: true };

  const { offGuardable = true } = target;
  const offGuard =
    typeof offGuardable === 'number' ? (attacker.level ?? 0) > offGuardable : offGuardable;
  return {
    isFlanked: true,
    offGuard,
    attackerInReach: true,
    flankingAllyIds,
    rollOptions: ['target:flanked', ...(offGuard ? ['target:condition:off-guard'] : [])],
    acModifier: offGuard
      ? {
          slug: 'flanked-off-guard',
          label: 'Фланкирование (Застигнут врасплох)',
          labelRu: 'Фланкирование (Застигнут врасплох)',
          labelEn: 'Flanked (Off-Guard)',
          selector: 'ac',
          type: 'circumstance',
          modifier: -2,
          source: 'flanking',
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// Cover Automation (Lesser +1, Standard +2, Greater +4 + Take Cover)
// ---------------------------------------------------------------------------
export const COVER_LEVELS = ['none', 'lesser', 'standard', 'greater'] as const;
export type CoverLevel = (typeof COVER_LEVELS)[number];

export function upgradeCoverWithTakeCover(current: CoverLevel): CoverLevel {
  if (current === 'none' || current === 'lesser') return 'standard';
  return 'greater';
}

export function getCoverModifiers(cover: CoverLevel): Pf2eModifierInput[] {
  if (cover === 'none') return [];
  if (cover === 'lesser') {
    return [
      {
        slug: 'cover-lesser-ac',
        label: 'Малое укрытие',
        labelRu: 'Малое укрытие',
        labelEn: 'Lesser Cover',
        selector: 'ac',
        type: 'circumstance',
        modifier: 1,
        source: 'cover',
      },
    ];
  }

  const bonus = cover === 'standard' ? 2 : 4;
  const labelRu = cover === 'standard' ? 'Обычное укрытие' : 'Большое укрытие';
  const labelEn = cover === 'standard' ? 'Standard Cover' : 'Greater Cover';

  return [
    {
      slug: `cover-${cover}-ac`,
      label: labelRu,
      labelRu,
      labelEn,
      selector: 'ac',
      type: 'circumstance',
      modifier: bonus,
      source: 'cover',
    },
    {
      slug: `cover-${cover}-reflex`,
      label: labelRu,
      labelRu,
      labelEn,
      selector: 'reflex',
      type: 'circumstance',
      modifier: bonus,
      source: 'cover',
    },
    {
      slug: `cover-${cover}-stealth`,
      label: labelRu,
      labelRu,
      labelEn,
      selector: 'stealth',
      type: 'circumstance',
      modifier: bonus,
      source: 'cover',
    },
  ];
}
