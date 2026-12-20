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
  /** Melee reach in feet (default 5 ft; 10 ft for reach weapons or Large creatures). */
  readonly reachFt?: number;
  readonly disposition: 'friendly' | 'neutral' | 'hostile' | 'secret';
  /** False if unconscious, paralyzed, or otherwise unable to act/threaten. */
  readonly canThreaten?: boolean;
}

export interface FlankingEvaluationResult {
  readonly isFlanked: boolean;
  readonly attackerInReach: boolean;
  readonly flankingAllyIds: readonly string[];
  readonly rollOptions: readonly string[];
  readonly acModifier: Pf2eModifierInput | null;
}

function getTokenBounds(token: MapTokenGeometry, gridSize: number) {
  const minX = token.x;
  const minY = token.y;
  const maxX = token.x + token.widthSquares * gridSize;
  const maxY = token.y + token.heightSquares * gridSize;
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
 * Edge-to-edge PF2e grid distance (in feet) between two tokens, respecting 3D elevation.
 */
export function computeTokenEdgeDistanceFt(
  a: MapTokenGeometry,
  b: MapTokenGeometry,
  gridSize = 100,
  gridDistance = 5,
): number {
  const ba = getTokenBounds(a, gridSize);
  const bb = getTokenBounds(b, gridSize);

  const dxPx = Math.max(0, bb.minX - ba.maxX, ba.minX - bb.maxX);
  const dyPx = Math.max(0, bb.minY - ba.maxY, ba.minY - bb.maxY);

  const dxSq = Math.round(dxPx / gridSize);
  const dySq = Math.round(dyPx / gridSize);
  const dzSq = Math.round(Math.abs((a.elevation ?? 0) - (b.elevation ?? 0)) / gridDistance);

  // PF2e reach/adjacency: 5-10-5 diagonals or 5 ft adjacent
  const maxHorizontal = Math.max(dxSq, dySq);
  const minHorizontal = Math.min(dxSq, dySq);
  // First diagonal costs 5 ft, every 2nd diagonal adds +5 ft (5-10-5 rule!)
  const horizSquares = maxHorizontal + Math.floor(minHorizontal / 2);
  const totalSquares = Math.max(horizSquares, dzSq);
  return totalSquares * gridDistance;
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

function getOccupiedSquareCenters(
  token: MapTokenGeometry,
  gridSize: number,
): Array<{ x: number; y: number }> {
  const cols = Math.max(1, Math.ceil(token.widthSquares));
  const rows = Math.max(1, Math.ceil(token.heightSquares));
  if (cols === 1 && rows === 1) {
    const b = getTokenBounds(token, gridSize);
    return [{ x: b.cx, y: b.cy }];
  }
  const pts: Array<{ x: number; y: number }> = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      pts.push({
        x: token.x + (c + 0.5) * gridSize,
        y: token.y + (r + 0.5) * gridSize,
      });
    }
  }
  return pts;
}

/**
 * Automatically evaluates PF2e Remaster Flanking on the battlemap!
 */
export function evaluateFlanking(
  attacker: MapTokenGeometry,
  target: MapTokenGeometry,
  otherTokens: readonly MapTokenGeometry[],
  options: { gridSize?: number; gridDistance?: number } = {},
): FlankingEvaluationResult {
  const gridSize = options.gridSize ?? 100;
  const gridDistance = options.gridDistance ?? 5;

  const attackerReach = attacker.reachFt ?? 5;
  const atkDist = computeTokenEdgeDistanceFt(attacker, target, gridSize, gridDistance);
  // Adjacent tokens have edge-to-edge distance 0 ft (5 ft reach covers edge distance <= reach - 5 ft)
  const attackerInReach =
    attacker.canThreaten !== false && atkDist <= Math.max(0, attackerReach - gridDistance);

  if (!attackerInReach) {
    return {
      isFlanked: false,
      attackerInReach: false,
      flankingAllyIds: [],
      rollOptions: [],
      acModifier: null,
    };
  }

  const targetBounds = getTokenBounds(target, gridSize);
  const attackerCenters = getOccupiedSquareCenters(attacker, gridSize);
  const flankingAllyIds: string[] = [];

  for (const ally of otherTokens) {
    if (ally.id === attacker.id || ally.id === target.id) continue;
    if (ally.disposition !== attacker.disposition) continue;
    if (ally.canThreaten === false) continue;

    const allyReach = ally.reachFt ?? 5;
    const allyDist = computeTokenEdgeDistanceFt(ally, target, gridSize, gridDistance);
    if (allyDist > Math.max(0, allyReach - gridDistance)) continue;

    const allyCenters = getOccupiedSquareCenters(ally, gridSize);
    let flanks = false;
    for (const pA of attackerCenters) {
      for (const pB of allyCenters) {
        if (linePassesOppositeSidesOrCorners(pA.x, pA.y, pB.x, pB.y, targetBounds)) {
          flanks = true;
          break;
        }
      }
      if (flanks) break;
    }

    if (flanks) {
      flankingAllyIds.push(ally.id);
    }
  }

  const isFlanked = flankingAllyIds.length > 0;
  return {
    isFlanked,
    attackerInReach: true,
    flankingAllyIds,
    rollOptions: isFlanked ? ['target:flanked', 'target:condition:off-guard'] : [],
    acModifier: isFlanked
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
