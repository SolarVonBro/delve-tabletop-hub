import {
  cellToWorldCenter,
  cubeToOffset,
  isHexGrid,
  offsetToCube,
  worldToCell,
  type GridCell,
  type GridConfig,
} from '../grid/index.js';
import type { Point } from '../math/index.js';
import type { WallBvh } from '../walls/bvh.js';
import { getEffectiveWallRestriction } from '../walls/presets.js';

export interface PathfinderOptions {
  grid: GridConfig;
  bvh?: WallBvh;
  elevation?: number;
  /** Optional difficult terrain multiplier callback (e.g., RegionEngine.getMovementDifficultyAt); `Infinity` = no way. */
  getTerrainCostMultiplier?: (point: Point, elevation: number) => number;
  /** What a step costs there; multiplied when it is not given. */
  terrainCost?: (distance: number, difficulty: number) => number;
  /** Hard node expansion budget to guarantee bounded frame time (< 2 ms). */
  maxExpandedNodes?: number;
  /** Optional scene pixel boundaries to prevent escaping outside the map. */
  sceneWidth?: number;
  sceneHeight?: number;
}

export interface PathfinderResult {
  found: boolean;
  cells: GridCell[];
  worldPoints: Point[];
  totalDistance: number;
  expandedNodes: number;
}

interface AStarNode {
  col: number;
  row: number;
  g: number;
  f: number;
  diagonals: number;
  parentKey: string | null;
}

class MinHeap {
  private items: AStarNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: AStarNode): void {
    this.items.push(node);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): AStarNode | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0]!;
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.items[idx]!.f >= this.items[parent]!.f) break;
      const tmp = this.items[parent]!;
      this.items[parent] = this.items[idx]!;
      this.items[idx] = tmp;
      idx = parent;
    }
  }

  private sinkDown(idx: number): void {
    const n = this.items.length;
    while (true) {
      const left = idx * 2 + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < n && this.items[left]!.f < this.items[smallest]!.f) smallest = left;
      if (right < n && this.items[right]!.f < this.items[smallest]!.f) smallest = right;
      if (smallest === idx) break;
      const tmp = this.items[idx]!;
      this.items[idx] = this.items[smallest]!;
      this.items[smallest] = tmp;
      idx = smallest;
    }
  }
}

const HEX_CUBE_DIRS = [
  { q: 1, r: 0, s: -1 },
  { q: 1, r: -1, s: 0 },
  { q: 0, r: -1, s: 1 },
  { q: -1, r: 0, s: 1 },
  { q: -1, r: 1, s: 0 },
  { q: 0, r: 1, s: -1 },
] as const;

const SQUARE_DIRS = [
  { dc: 1, dr: 0, diag: false },
  { dc: -1, dr: 0, diag: false },
  { dc: 0, dr: 1, diag: false },
  { dc: 0, dr: -1, diag: false },
  { dc: 1, dr: 1, diag: true },
  { dc: 1, dr: -1, diag: true },
  { dc: -1, dr: 1, diag: true },
  { dc: -1, dr: -1, diag: true },
] as const;

function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

function heuristicCost(a: GridCell, b: GridCell, grid: GridConfig): number {
  if (isHexGrid(grid.type)) {
    const ca = offsetToCube(a, grid.type);
    const cb = offsetToCube(b, grid.type);
    return (
      Math.max(Math.abs(ca.q - cb.q), Math.abs(ca.r - cb.r), Math.abs(ca.s - cb.s)) * grid.distance
    );
  }
  const dx = Math.abs(b.col - a.col);
  const dy = Math.abs(b.row - a.row);
  if (grid.diagonals === '5-10-5') {
    const diag = Math.min(dx, dy);
    return (Math.abs(dx - dy) + diag + Math.floor(diag / 2)) * grid.distance;
  }
  if (grid.diagonals === 'manhattan') {
    return (dx + dy) * grid.distance;
  }
  return Math.max(dx, dy) * grid.distance;
}

function isMoveBlockedByWalls(from: Point, to: Point, elevation: number, bvh?: WallBvh): boolean {
  if (!bvh || bvh.size === 0) return false;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return false;
  const hit = bvh.raycastClosest(
    from,
    { x: dx / dist, y: dy / dist },
    dist,
    (entry) => getEffectiveWallRestriction(entry.wall, 'move', from, elevation) !== 'none',
  );
  return hit !== null;
}

/**
 * Fast grid A* pathfinder avoiding solid walls & closed/locked doors (via BVH)
 * while respecting PF2e 5-10-5 alternating diagonals and difficult terrain Regions!
 */
export function findGridPath(
  startWorld: Point,
  goalWorld: Point,
  options: PathfinderOptions,
): PathfinderResult {
  const { grid, bvh, getTerrainCostMultiplier, terrainCost } = options;
  const elevation = options.elevation ?? 0;
  const maxExpanded = options.maxExpandedNodes ?? 2500;

  if (grid.type === 'gridless') {
    const blocked = isMoveBlockedByWalls(startWorld, goalWorld, elevation, bvh);
    return {
      found: !blocked,
      cells: [],
      worldPoints: blocked ? [startWorld] : [startWorld, goalWorld],
      totalDistance: blocked
        ? 0
        : (Math.hypot(goalWorld.x - startWorld.x, goalWorld.y - startWorld.y) / grid.size) *
          grid.distance,
      expandedNodes: 1,
    };
  }

  const startCell = worldToCell(startWorld, grid);
  const goalCell = worldToCell(goalWorld, grid);
  const startKey = cellKey(startCell.col, startCell.row);
  const goalKey = cellKey(goalCell.col, goalCell.row);

  if (startKey === goalKey) {
    const center = cellToWorldCenter(startCell, grid);
    return {
      found: true,
      cells: [startCell],
      worldPoints: [center],
      totalDistance: 0,
      expandedNodes: 1,
    };
  }

  const open = new MinHeap();
  const bestG = new Map<string, number>();
  const cameFrom = new Map<string, AStarNode>();
  const closed = new Set<string>();

  const root: AStarNode = {
    col: startCell.col,
    row: startCell.row,
    g: 0,
    f: heuristicCost(startCell, goalCell, grid),
    diagonals: 0,
    parentKey: null,
  };
  open.push(root);
  bestG.set(startKey, 0);
  cameFrom.set(startKey, root);

  let expandedNodes = 0;

  while (open.size > 0 && expandedNodes < maxExpanded) {
    const curr = open.pop()!;
    const currKey = cellKey(curr.col, curr.row);
    if (closed.has(currKey)) continue;
    closed.add(currKey);
    expandedNodes += 1;

    if (currKey === goalKey) {
      const cells: GridCell[] = [];
      let cursor: AStarNode | undefined = curr;
      while (cursor) {
        cells.push({ col: cursor.col, row: cursor.row });
        cursor = cursor.parentKey ? cameFrom.get(cursor.parentKey) : undefined;
      }
      cells.reverse();
      return {
        found: true,
        cells,
        worldPoints: cells.map((c) => cellToWorldCenter(c, grid)),
        totalDistance: curr.g,
        expandedNodes,
      };
    }

    const currCenter = cellToWorldCenter(curr, grid);

    // Gather neighbor cells
    const neighbors: Array<{ col: number; row: number; diag: boolean }> = [];
    if (isHexGrid(grid.type)) {
      const cube = offsetToCube(curr, grid.type);
      for (const dir of HEX_CUBE_DIRS) {
        const off = cubeToOffset(
          { q: cube.q + dir.q, r: cube.r + dir.r, s: cube.s + dir.s },
          grid.type,
        );
        neighbors.push({ col: off.col, row: off.row, diag: false });
      }
    } else {
      for (const dir of SQUARE_DIRS) {
        if (dir.diag && grid.diagonals === 'manhattan') continue;
        neighbors.push({ col: curr.col + dir.dc, row: curr.row + dir.dr, diag: dir.diag });
      }
    }

    for (const next of neighbors) {
      const nextKey = cellKey(next.col, next.row);
      if (closed.has(nextKey)) continue;

      const nextCenter = cellToWorldCenter(next, grid);
      if (
        options.sceneWidth !== undefined &&
        (nextCenter.x < 0 || nextCenter.x > options.sceneWidth)
      ) {
        continue;
      }
      if (
        options.sceneHeight !== undefined &&
        (nextCenter.y < 0 || nextCenter.y > options.sceneHeight)
      ) {
        continue;
      }

      // Check direct wall collision AND prevent diagonal corner-cutting on square grids
      if (isMoveBlockedByWalls(currCenter, nextCenter, elevation, bvh)) {
        continue;
      }
      if (next.diag && bvh && bvh.size > 0) {
        const adjA = cellToWorldCenter({ col: next.col, row: curr.row }, grid);
        const adjB = cellToWorldCenter({ col: curr.col, row: next.row }, grid);
        if (
          isMoveBlockedByWalls(currCenter, adjA, elevation, bvh) &&
          isMoveBlockedByWalls(currCenter, adjB, elevation, bvh)
        ) {
          continue;
        }
      }

      const nextDiagonals = next.diag ? curr.diagonals + 1 : curr.diagonals;
      let baseStep = grid.distance;
      if (next.diag) {
        if (grid.diagonals === '5-10-5') {
          baseStep = nextDiagonals % 2 === 0 ? grid.distance * 2 : grid.distance;
        } else if (grid.diagonals === 'euclidean') {
          baseStep = grid.distance * Math.SQRT2;
        }
      }

      const terrainMult = getTerrainCostMultiplier
        ? Math.max(1, getTerrainCostMultiplier(nextCenter, elevation))
        : 1;
      if (terrainMult === Infinity) continue;
      const stepCost =
        terrainMult === 1
          ? baseStep
          : (terrainCost?.(baseStep, terrainMult) ?? baseStep * terrainMult);
      const tentativeG = curr.g + stepCost;

      const prevBest = bestG.get(nextKey);
      if (prevBest !== undefined && tentativeG >= prevBest) continue;

      bestG.set(nextKey, tentativeG);
      const nextNode: AStarNode = {
        col: next.col,
        row: next.row,
        g: tentativeG,
        f: tentativeG + heuristicCost(next, goalCell, grid),
        diagonals: nextDiagonals,
        parentKey: currKey,
      };
      cameFrom.set(nextKey, nextNode);
      open.push(nextNode);
    }
  }

  return {
    found: false,
    cells: [],
    worldPoints: [startWorld],
    totalDistance: Infinity,
    expandedNodes,
  };
}
