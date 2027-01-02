import {
  cellToWorldCenter,
  isHexGrid,
  measureGridDistance,
  worldToCell,
  type GridConfig,
} from '../grid/index.js';
import type { Point } from '../math/index.js';
import type { WallBvh } from '../walls/bvh.js';
import { findGridPath } from './pathfinder.js';

export type ActionBand = 'action1' | 'action2' | 'action3' | 'unreachable';

export interface ActionBandColors {
  action1: string;
  action2: string;
  action3: string;
  unreachable: string;
}

export const PF2E_ACTION_BAND_COLORS: Readonly<ActionBandColors> = {
  action1: '#5fb878', // 1 Action (<= 1x Speed)
  action2: '#c9b07a', // 2 Actions (<= 2x Speed)
  action3: '#e89149', // 3 Actions (<= 3x Speed)
  unreachable: '#d96b6b', // Beyond 3 Actions (> 3x Speed)
};

export interface RulerWaypoint {
  x: number;
  y: number;
  elevation: number;
}

/** A point on the way of a token since its turn began. */
export interface PassedWaypoint extends RulerWaypoint {
  /** Nothing was paid to get here from the point before. */
  free?: boolean;
}

export interface RulerSegmentMeasurement {
  from: RulerWaypoint;
  to: RulerWaypoint;
  segmentDistance: number;
  cumulativeDistance: number;
  terrainMultiplier: number;
  elevationDelta: number;
  actionBand: ActionBand;
  actionCount: number;
  color: string;
  /** Walked before this drag. */
  passed: boolean;
  free: boolean;
}

export interface MeasuredRulerPath {
  waypoints: RulerWaypoint[];
  segments: RulerSegmentMeasurement[];
  totalDistance: number;
  /** From the last point that was pinned or reached before. */
  legDistance: number;
  units: string;
  speed: number;
  actionsRequired: number;
  finalBand: ActionBand;
  usedPathfinding: boolean;
  hasDifficultTerrain: boolean;
}

/** A ruler as the others see it. */
export interface SharedRuler {
  waypoints: Point[];
  label: string;
  /** The token that is dragged along it. */
  tokenId: string | null;
}

export interface RemoteRuler extends SharedRuler {
  userId: string;
  color: string;
}

/** Distance, the part after the last waypoint and the actions it takes: the same in every language. */
export function rulerLabel(measured: MeasuredRulerPath): string {
  const { totalDistance, legDistance, units, actionsRequired, finalBand } = measured;
  // Nobody passes there
  if (totalDistance === Infinity) return '∞';
  // The part after the last waypoint, as on the ruler of Foundry v13
  const leg = legDistance > 0 && legDistance !== totalDistance ? ` (+${legDistance})` : '';
  const actions =
    actionsRequired === 0 ? '' : finalBand === 'unreachable' ? ' · >3A' : ` · ${actionsRequired}A`;
  return `${totalDistance} ${units}${leg}${actions}`;
}

/** Cost of a step by its length and the difficulty of the terrain (2 = difficult, 3 = greater). */
export type TerrainCost = (distance: number, difficulty: number) => number;

export interface RulerMeasureOptions {
  grid: GridConfig;
  /** Creature movement speed per Stride action in grid units (PF2e default: 25 ft). */
  speed?: number;
  /** Optional RegionEngine difficult terrain callback; `Infinity` = nobody passes. */
  getTerrainCostMultiplier?: (point: Point, elevation: number) => number;
  /** What a step of this length costs in terrain of this difficulty; multiplied when it is not given. */
  terrainCost?: TerrainCost;
  /** Colour of a ruler that only measures: without actions, whatever the distance is. */
  plainColor?: string;
  /** Optional WallBvh for A* pathfinding around walls/doors. */
  bvh?: WallBvh;
  /** Enable automatic A* wall-avoiding routing between waypoints. */
  usePathfinding?: boolean;
  bandColors?: ActionBandColors;
}

export function classifyActionBand(
  cumulativeDistance: number,
  speed: number,
): { band: ActionBand; actions: number } {
  if (cumulativeDistance <= 0) return { band: 'action1', actions: 0 };
  const safeSpeed = Math.max(1, speed);
  const actions = Math.ceil(cumulativeDistance / safeSpeed);
  if (actions <= 1) return { band: 'action1', actions: 1 };
  if (actions === 2) return { band: 'action2', actions: 2 };
  if (actions === 3) return { band: 'action3', actions: 3 };
  return { band: 'unreachable', actions };
}

/**
 * Steps cleanly cell-by-cell from `from` to `to`, accumulating exact PF2e 5-10-5 diagonal parity,
 * per-cell difficult terrain multipliers, and vertical elevation delta cost!
 */
function measureLegStepByStep(
  from: RulerWaypoint,
  to: RulerWaypoint,
  grid: GridConfig,
  runningDiagonals: number,
  { getTerrainCostMultiplier, terrainCost }: RulerMeasureOptions,
): {
  distance: number;
  nextDiagonals: number;
  maxTerrainMult: number;
  elevationDelta: number;
} {
  const elevDelta = Math.abs(to.elevation - from.elevation);
  const costOf: TerrainCost = (distance, difficulty) =>
    difficulty === 1
      ? distance
      : difficulty === Infinity
        ? Infinity
        : (terrainCost?.(distance, difficulty) ?? distance * difficulty);

  if (grid.type === 'gridless') {
    const horiz = measureGridDistance(from, to, grid);
    const mid = { x: (from.x + to.x) * 0.5, y: (from.y + to.y) * 0.5 };
    const mult = getTerrainCostMultiplier
      ? Math.max(1, getTerrainCostMultiplier(mid, to.elevation))
      : 1;
    const total = costOf(Math.hypot(horiz, elevDelta), mult);
    return {
      distance: Math.round(total * 100) / 100,
      nextDiagonals: runningDiagonals,
      maxTerrainMult: mult,
      elevationDelta: elevDelta,
    };
  }

  if (isHexGrid(grid.type)) {
    const baseDist = measureGridDistance(from, to, grid);
    const steps = Math.max(1, Math.round(baseDist / Math.max(0.1, grid.distance)));
    let total = 0;
    let maxMult = 1;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sample = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      const mult = getTerrainCostMultiplier
        ? Math.max(1, getTerrainCostMultiplier(sample, to.elevation))
        : 1;
      if (mult > maxMult) maxMult = mult;
      total += costOf(grid.distance, mult);
    }
    return {
      distance: baseDist === 0 ? elevDelta : total + elevDelta,
      nextDiagonals: runningDiagonals,
      maxTerrainMult: maxMult,
      elevationDelta: elevDelta,
    };
  }

  // Square grid: exact cell-by-cell stepping preserving cumulative PF2e 5-10-5 diagonal parity!
  const startCell = worldToCell(from, grid);
  const endCell = worldToCell(to, grid);
  let col = startCell.col;
  let row = startCell.row;
  let diagCount = runningDiagonals;
  let dist = 0;
  let maxMult = 1;

  while (col !== endCell.col || row !== endCell.row) {
    const stepC = Math.sign(endCell.col - col);
    const stepR = Math.sign(endCell.row - row);
    const isDiag = stepC !== 0 && stepR !== 0;

    if (isDiag && grid.diagonals === 'manhattan') {
      // Split diagonal into two orthogonal moves for Manhattan rule
      col += stepC;
      const c1 = cellToWorldCenter({ col, row }, grid);
      const m1 = getTerrainCostMultiplier
        ? Math.max(1, getTerrainCostMultiplier(c1, to.elevation))
        : 1;
      if (m1 > maxMult) maxMult = m1;
      dist += costOf(grid.distance, m1);
      continue;
    }

    col += stepC;
    row += stepR;
    const center = cellToWorldCenter({ col, row }, grid);
    const mult = getTerrainCostMultiplier
      ? Math.max(1, getTerrainCostMultiplier(center, to.elevation))
      : 1;
    if (mult > maxMult) maxMult = mult;

    let stepCost = grid.distance;
    if (isDiag) {
      diagCount += 1;
      if (grid.diagonals === '5-10-5') {
        stepCost = diagCount % 2 === 0 ? grid.distance * 2 : grid.distance;
      } else if (grid.diagonals === 'euclidean') {
        stepCost = grid.distance * Math.SQRT2;
      }
    }

    dist += costOf(stepCost, mult);
  }

  // Account for vertical ascent/descent (climbing / flying)
  if (elevDelta > 0) {
    if (grid.diagonals === '5-10-5') {
      // Climbing/flying up along a horizontal move behaves like 3D diagonal or direct vertical cost
      dist = Math.max(dist, elevDelta) + Math.min(dist, elevDelta) * 0.5;
      dist = Math.round(dist / grid.distance) * grid.distance;
    } else {
      dist += elevDelta;
    }
  }

  return {
    distance: Math.round(dist * 100) / 100,
    nextDiagonals: diagCount,
    maxTerrainMult: maxMult,
    elevationDelta: elevDelta,
  };
}

/**
 * Cost of a path, after what was `passed` already: PF2e action bands, difficult terrain, every second
 * diagonal. `pinned` = index in `path` that `legDistance` is counted from.
 */
export function measurePath(
  path: readonly RulerWaypoint[],
  options: RulerMeasureOptions,
  passed: readonly PassedWaypoint[] = [],
  pinned = 0,
): MeasuredRulerPath {
  const { grid, speed = 25, bandColors: colors = PF2E_ACTION_BAND_COLORS, plainColor } = options;
  const classify = (distance: number): ReturnType<typeof classifyActionBand> =>
    plainColor ? { band: 'action1', actions: 0 } : classifyActionBand(distance, speed);
  const points: (PassedWaypoint & { passed: boolean })[] = passed.map((p) => ({
    ...p,
    passed: true,
  }));
  const last = points.at(-1);
  const [origin, ...rest] = path;
  const isGap =
    origin &&
    last &&
    (last.x !== origin.x || last.y !== origin.y || last.elevation !== origin.elevation);
  if (origin && (!last || isGap)) points.push({ ...origin, free: true, passed: true });
  const first = points.length - 1;
  points.push(...rest.map((p) => ({ ...p, passed: false })));

  const segments: RulerSegmentMeasurement[] = [];
  let cumulative = 0;
  let beforeLeg = 0;
  let runningDiagonals = 0;
  let hasDifficultTerrain = false;
  for (let i = 0; i < points.length - 1; i++) {
    if (i <= first + pinned) beforeLeg = cumulative;
    const [from, to] = [points[i]!, points[i + 1]!];
    const leg = to.free
      ? { distance: 0, nextDiagonals: runningDiagonals, maxTerrainMult: 1, elevationDelta: 0 }
      : measureLegStepByStep(from, to, grid, runningDiagonals, options);
    runningDiagonals = leg.nextDiagonals;
    cumulative = Math.round((cumulative + leg.distance) * 100) / 100;
    if (leg.maxTerrainMult > 1) hasDifficultTerrain = true;
    const { band, actions } = classify(cumulative);
    segments.push({
      from,
      to,
      segmentDistance: leg.distance,
      cumulativeDistance: cumulative,
      terrainMultiplier: leg.maxTerrainMult,
      elevationDelta: leg.elevationDelta,
      actionBand: band,
      actionCount: actions,
      color: plainColor ?? colors[band],
      passed: to.passed,
      free: to.free === true,
    });
  }

  const { band, actions } = classify(cumulative);
  return {
    waypoints: path.map(({ x, y, elevation }) => ({ x, y, elevation })),
    segments,
    totalDistance: cumulative,
    legDistance: cumulative === Infinity ? 0 : Math.round((cumulative - beforeLeg) * 100) / 100,
    units: grid.units,
    speed,
    actionsRequired: actions,
    finalBand: band,
    usedPathfinding: false,
    hasDifficultTerrain,
  };
}

/**
 * Stateful Smart Ruler (Foundry V13 + Drag Ruler + PF2e 5-10-5 + Waypoints + A*) and the rulers of the
 * others at the table.
 */
export class SmartRuler {
  private waypoints: RulerWaypoint[] = [];
  private passed: readonly PassedWaypoint[] = [];
  private active = false;
  private tokenId: string | null = null;
  private readonly remoteRulers = new Map<string, RemoteRuler>();

  get isActive(): boolean {
    return this.active && this.waypoints.length >= 2;
  }

  getWaypoints(): RulerWaypoint[] {
    return this.waypoints.map((w) => ({ ...w }));
  }

  /** `passed`: where the token has been this turn; its movement goes on from there. */
  start(
    origin: Point,
    elevation = 0,
    tokenId: string | null = null,
    passed: readonly PassedWaypoint[] = [],
  ): void {
    this.active = true;
    this.passed = passed;
    this.tokenId = tokenId;
    this.waypoints = [
      { x: origin.x, y: origin.y, elevation },
      { x: origin.x, y: origin.y, elevation },
    ];
  }

  updateDestination(point: Point, elevation?: number): void {
    if (!this.active || this.waypoints.length === 0) return;
    const last = this.waypoints[this.waypoints.length - 1]!;
    last.x = point.x;
    last.y = point.y;
    if (elevation !== undefined) {
      last.elevation = elevation;
    }
  }

  /**
   * Pins the current endpoint as an intermediate waypoint (RMB / Space while dragging).
   */
  addWaypoint(point?: Point, elevation?: number): void {
    if (!this.active || this.waypoints.length === 0) return;
    const prev = this.waypoints[this.waypoints.length - 1]!;
    const pt = point ?? { x: prev.x, y: prev.y };
    const elev = elevation ?? prev.elevation;
    prev.x = pt.x;
    prev.y = pt.y;
    prev.elevation = elev;
    this.waypoints.push({ x: pt.x, y: pt.y, elevation: elev });
  }

  popWaypoint(): boolean {
    if (!this.active || this.waypoints.length <= 2) return false;
    this.waypoints.splice(this.waypoints.length - 2, 1);
    return true;
  }

  clear(): void {
    this.active = false;
    this.tokenId = null;
    this.waypoints = [];
    this.passed = [];
  }

  /**
   * Evaluates full path cost, PF2e action color bands, difficult terrain multipliers,
   * and optional A* wall avoidance across all waypoints.
   */
  measure(options: RulerMeasureOptions): MeasuredRulerPath {
    if (this.waypoints.length < 2) return measurePath([], options);
    const { routed, pinned, usedPathfinding } = this.route(options);
    return { ...measurePath(routed, options, this.passed, pinned), usedPathfinding };
  }

  /** The waypoints with the ways around walls between them; `pinned` = the last one set by hand. */
  private route({
    grid,
    bvh,
    usePathfinding,
    getTerrainCostMultiplier,
    terrainCost,
  }: RulerMeasureOptions): {
    routed: RulerWaypoint[];
    pinned: number;
    usedPathfinding: boolean;
  } {
    const routed: RulerWaypoint[] = [this.waypoints[0]!];
    let pinned = 0;
    let usedPathfinding = false;
    for (let i = 0; i < this.waypoints.length - 1; i++) {
      pinned = routed.length - 1;
      const a = this.waypoints[i]!;
      const b = this.waypoints[i + 1]!;
      const path =
        usePathfinding && bvh && bvh.size > 0
          ? findGridPath(a, b, {
              grid,
              bvh,
              elevation: a.elevation,
              getTerrainCostMultiplier,
              terrainCost,
            })
          : null;
      if (path?.found && path.worldPoints.length >= 2) {
        usedPathfinding = true;
        for (const wp of path.worldPoints.slice(1)) {
          routed.push({ x: wp.x, y: wp.y, elevation: a.elevation });
        }
        routed[routed.length - 1]!.elevation = b.elevation;
      } else {
        routed.push(b);
      }
    }
    return { routed, pinned, usedPathfinding };
  }

  /** What to show of this ruler to the others: the drag, not where the token came from before it. */
  share(measured: MeasuredRulerPath): SharedRuler {
    return {
      waypoints: measured.waypoints.map(({ x, y }) => ({ x, y })),
      label: rulerLabel(measured),
      tokenId: this.tokenId,
    };
  }

  /** The ruler of somebody else; `null` when they have put it away. */
  setRemoteRuler(userId: string, ruler: Omit<RemoteRuler, 'userId'> | null): boolean {
    if (!ruler) return this.remoteRulers.delete(userId);
    this.remoteRulers.set(userId, { ...ruler, userId });
    return true;
  }

  getRemoteRulers(): RemoteRuler[] {
    return Array.from(this.remoteRulers.values());
  }
}
