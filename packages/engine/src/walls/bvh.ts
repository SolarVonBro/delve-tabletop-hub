import type { WallDocument } from '@delve/shared';
import type { Bounds, Point } from '../math/index.js';

export interface WallSegmentEntry {
  index: number;
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  wall: WallDocument;
}

export interface RaycastHit {
  entry: WallSegmentEntry;
  /** Ray parameter t along `origin + dir * t` (equals distance when `dir` is unit-length). */
  t: number;
  /** Segment parameter u in [0, 1]. */
  u: number;
  point: Point;
}

interface BvhNode {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Index of left child if internal node (`count === 0`), or start index in `ordered` if leaf. */
  leftOrStart: number;
  /** Index of right child if internal node (`count === 0`). */
  right: number;
  /** Number of entries if leaf (`> 0`), `0` if internal node. */
  count: number;
}

const MAX_LEAF_SIZE = 4;
const EPS = 1e-9;

function boundsOverlap(
  aMinX: number,
  aMinY: number,
  aMaxX: number,
  aMaxY: number,
  b: Bounds,
): boolean {
  return aMinX <= b.maxX && aMaxX >= b.minX && aMinY <= b.maxY && aMaxY >= b.minY;
}

function rayIntersectsAabb(
  ox: number,
  oy: number,
  invDx: number,
  invDy: number,
  maxT: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  const tx1 = (minX - ox) * invDx;
  const tx2 = (maxX - ox) * invDx;
  let tmin = Math.min(tx1, tx2);
  let tmax = Math.max(tx1, tx2);

  const ty1 = (minY - oy) * invDy;
  const ty2 = (maxY - oy) * invDy;
  tmin = Math.max(tmin, Math.min(ty1, ty2));
  tmax = Math.min(tmax, Math.max(ty1, ty2));

  return tmax >= Math.max(0, tmin) && tmin <= maxT;
}

/**
 * Exact 2D ray vs line segment intersection.
 * Ray: P(t) = origin + dir * t (t >= 0).
 * Segment: Q(u) = A + (B - A) * u (u in [0, 1]).
 */
export function rayIntersectSegment(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { t: number; u: number } | null {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < EPS) return null;

  const qpx = x1 - ox;
  const qpy = y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;

  if (t >= -1e-7 && u >= -1e-7 && u <= 1 + 1e-7) {
    return { t: Math.max(0, t), u: Math.max(0, Math.min(1, u)) };
  }
  return null;
}

/**
 * Fast 2D segment-vs-segment intersection returning intersection point and parameter `t` along AB.
 */
export function segmentIntersectSegment(
  a: Point,
  b: Point,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { t: number; u: number; point: Point } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const hit = rayIntersectSegment(a.x, a.y, dx, dy, x1, y1, x2, y2);
  if (!hit || hit.t > 1 + 1e-7) return null;
  const t = Math.min(1, hit.t);
  return {
    t,
    u: hit.u,
    point: { x: a.x + dx * t, y: a.y + dy * t },
  };
}

/**
 * Flat-array 2D Bounding Volume Hierarchy (BVH) spatial index for VTT wall segments.
 * Enables O(log N) AABB queries, closest-hit raycasts, multi-hit raycasts (for terrain walls),
 * and collision checks across hundreds of walls in microseconds.
 */
let nextWallBvhRevision = 1;

export class WallBvh {
  private revisionId = 0;
  private nodes: BvhNode[] = [];
  private ordered: WallSegmentEntry[] = [];
  private readonly stackBuf = new Int32Array(128);

  private builds = 0;

  constructor(
    walls: readonly WallDocument[] = [],
    /** Pixels in a unit of the scene: thresholds of walls are kept in units. */
    private pixelsPerUnit = 1,
  ) {
    if (walls.length > 0) {
      this.rebuild(walls);
    }
  }

  get size(): number {
    return this.ordered.length;
  }

  /** Changes with every rebuild (walls edited, a door opened): the key for results cached per wall state. */
  get revision(): number {
    return this.revisionId;
  }

  get unitPx(): number {
    return this.pixelsPerUnit;
  }

  getAllEntries(): readonly WallSegmentEntry[] {
    return this.ordered;
  }

  /** Grows with every rebuild: what was computed from the walls is out of date then. */
  get version(): number {
    return this.builds;
  }

  rebuild(walls: readonly WallDocument[], unitPx = this.pixelsPerUnit): void {
    this.pixelsPerUnit = unitPx;
    this.builds += 1;
    this.revisionId = nextWallBvhRevision++;
    this.nodes = [];
    const entries: WallSegmentEntry[] = [];

    for (let i = 0; i < walls.length; i++) {
      const wall = walls[i]!;
      const [x1, y1, x2, y2] = wall.c;
      if (Math.abs(x2 - x1) < 1e-6 && Math.abs(y2 - y1) < 1e-6) continue;
      entries.push({
        index: entries.length,
        id: wall.id,
        x1,
        y1,
        x2,
        y2,
        minX: Math.min(x1, x2),
        minY: Math.min(y1, y2),
        maxX: Math.max(x1, x2),
        maxY: Math.max(y1, y2),
        cx: (x1 + x2) * 0.5,
        cy: (y1 + y2) * 0.5,
        wall,
      });
    }

    this.ordered = entries;
    if (entries.length === 0) return;
    this.buildNode(0, entries.length);
  }

  private buildNode(start: number, end: number): number {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = start; i < end; i++) {
      const e = this.ordered[i]!;
      if (e.minX < minX) minX = e.minX;
      if (e.minY < minY) minY = e.minY;
      if (e.maxX > maxX) maxX = e.maxX;
      if (e.maxY > maxY) maxY = e.maxY;
    }

    const nodeIndex = this.nodes.length;
    const count = end - start;
    this.nodes.push({
      minX,
      minY,
      maxX,
      maxY,
      leftOrStart: start,
      right: -1,
      count,
    });

    if (count <= MAX_LEAF_SIZE) {
      return nodeIndex;
    }

    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const slice = this.ordered.slice(start, end);
    if (spanX >= spanY) {
      slice.sort((a, b) => a.cx - b.cx);
    } else {
      slice.sort((a, b) => a.cy - b.cy);
    }
    for (let i = 0; i < slice.length; i++) {
      this.ordered[start + i] = slice[i]!;
    }

    const mid = start + (count >> 1);
    const leftIdx = this.buildNode(start, mid);
    const rightIdx = this.buildNode(mid, end);

    const node = this.nodes[nodeIndex]!;
    node.leftOrStart = leftIdx;
    node.right = rightIdx;
    node.count = 0;
    return nodeIndex;
  }

  /**
   * Returns all wall entries whose AABB intersects `bounds`.
   */
  queryBounds(bounds: Bounds): WallSegmentEntry[] {
    if (this.nodes.length === 0) return [];
    const results: WallSegmentEntry[] = [];
    let sp = 0;
    this.stackBuf[sp++] = 0;

    while (sp > 0) {
      const node = this.nodes[this.stackBuf[--sp]!]!;
      if (!boundsOverlap(node.minX, node.minY, node.maxX, node.maxY, bounds)) {
        continue;
      }
      if (node.count > 0) {
        const end = node.leftOrStart + node.count;
        for (let i = node.leftOrStart; i < end; i++) {
          const entry = this.ordered[i]!;
          if (boundsOverlap(entry.minX, entry.minY, entry.maxX, entry.maxY, bounds)) {
            results.push(entry);
          }
        }
      } else {
        this.stackBuf[sp++] = node.leftOrStart;
        this.stackBuf[sp++] = node.right;
      }
    }

    return results;
  }

  /**
   * Casts a ray `origin + dir * t` (up to `maxT`) and returns the closest hit passing `filter`.
   */
  raycastClosest(
    origin: Point,
    dir: Point,
    maxT: number,
    filter?: (entry: WallSegmentEntry, hitT: number) => boolean,
  ): RaycastHit | null {
    if (this.nodes.length === 0) return null;
    const ox = origin.x;
    const oy = origin.y;
    const dx = dir.x;
    const dy = dir.y;
    const invDx = Math.abs(dx) > EPS ? 1 / dx : Math.sign(dx || 1) * 1e15;
    const invDy = Math.abs(dy) > EPS ? 1 / dy : Math.sign(dy || 1) * 1e15;

    let bestT = maxT;
    let bestHit: RaycastHit | null = null;
    let sp = 0;
    this.stackBuf[sp++] = 0;

    while (sp > 0) {
      const node = this.nodes[this.stackBuf[--sp]!]!;
      if (
        !rayIntersectsAabb(ox, oy, invDx, invDy, bestT, node.minX, node.minY, node.maxX, node.maxY)
      ) {
        continue;
      }
      if (node.count > 0) {
        const end = node.leftOrStart + node.count;
        for (let i = node.leftOrStart; i < end; i++) {
          const entry = this.ordered[i]!;
          const hit = rayIntersectSegment(ox, oy, dx, dy, entry.x1, entry.y1, entry.x2, entry.y2);
          if (!hit || hit.t > bestT) continue;
          if (filter && !filter(entry, hit.t)) continue;
          bestT = hit.t;
          bestHit = {
            entry,
            t: hit.t,
            u: hit.u,
            point: { x: ox + dx * hit.t, y: oy + dy * hit.t },
          };
        }
      } else {
        this.stackBuf[sp++] = node.leftOrStart;
        this.stackBuf[sp++] = node.right;
      }
    }

    return bestHit;
  }

  /**
   * Returns ALL ray hits sorted by ascending `t` up to `maxT` (needed for terrain walls
   * where the 1st limited wall is transparent and the 2nd blocks).
   */
  raycastAll(
    origin: Point,
    dir: Point,
    maxT: number,
    filter?: (entry: WallSegmentEntry, hitT: number) => boolean,
  ): RaycastHit[] {
    if (this.nodes.length === 0) return [];
    const ox = origin.x;
    const oy = origin.y;
    const dx = dir.x;
    const dy = dir.y;
    const invDx = Math.abs(dx) > EPS ? 1 / dx : Math.sign(dx || 1) * 1e15;
    const invDy = Math.abs(dy) > EPS ? 1 / dy : Math.sign(dy || 1) * 1e15;

    const hits: RaycastHit[] = [];
    let sp = 0;
    this.stackBuf[sp++] = 0;

    while (sp > 0) {
      const node = this.nodes[this.stackBuf[--sp]!]!;
      if (
        !rayIntersectsAabb(ox, oy, invDx, invDy, maxT, node.minX, node.minY, node.maxX, node.maxY)
      ) {
        continue;
      }
      if (node.count > 0) {
        const end = node.leftOrStart + node.count;
        for (let i = node.leftOrStart; i < end; i++) {
          const entry = this.ordered[i]!;
          const hit = rayIntersectSegment(ox, oy, dx, dy, entry.x1, entry.y1, entry.x2, entry.y2);
          if (!hit || hit.t > maxT) continue;
          if (filter && !filter(entry, hit.t)) continue;
          hits.push({
            entry,
            t: hit.t,
            u: hit.u,
            point: { x: ox + dx * hit.t, y: oy + dy * hit.t },
          });
        }
      } else {
        this.stackBuf[sp++] = node.leftOrStart;
        this.stackBuf[sp++] = node.right;
      }
    }

    hits.sort((a, b) => a.t - b.t);
    return hits;
  }

  /**
   * Checks movement collision from `from` to `to`, optionally computing a smooth
   * slide-along-wall fallback position so tokens never snag awkwardly on wall corners.
   */
  checkMovementCollision(
    from: Point,
    to: Point,
    filter?: (entry: WallSegmentEntry) => boolean,
  ): { blocked: boolean; hit: RaycastHit | null; resolvedPoint: Point } {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) {
      return { blocked: false, hit: null, resolvedPoint: { ...to } };
    }

    const dir = { x: dx / dist, y: dy / dist };
    const hit = this.raycastClosest(from, dir, dist, (entry) => (filter ? filter(entry) : true));
    if (!hit) {
      return { blocked: false, hit: null, resolvedPoint: { ...to } };
    }

    // Back off slightly from wall surface (2px) and try projecting remaining movement along wall tangent
    const backoff = Math.max(0, hit.t - 2);
    const contact: Point = { x: from.x + dir.x * backoff, y: from.y + dir.y * backoff };

    const wx = hit.entry.x2 - hit.entry.x1;
    const wy = hit.entry.y2 - hit.entry.y1;
    const wLen = Math.hypot(wx, wy);
    if (wLen < 1e-6) {
      return { blocked: true, hit, resolvedPoint: contact };
    }

    const tx = wx / wLen;
    const ty = wy / wLen;
    const remX = to.x - contact.x;
    const remY = to.y - contact.y;
    const proj = remX * tx + remY * ty;
    const slideTarget: Point = { x: contact.x + tx * proj, y: contact.y + ty * proj };

    // Verify slide path doesn't cross another wall
    const slideDx = slideTarget.x - contact.x;
    const slideDy = slideTarget.y - contact.y;
    const slideDist = Math.hypot(slideDx, slideDy);
    if (slideDist < 1) {
      return { blocked: true, hit, resolvedPoint: contact };
    }

    const secondHit = this.raycastClosest(
      contact,
      { x: slideDx / slideDist, y: slideDy / slideDist },
      slideDist,
      (entry) => entry.id !== hit.entry.id && (filter ? filter(entry) : true),
    );
    if (secondHit) {
      const safeDist = Math.max(0, secondHit.t - 2);
      return {
        blocked: true,
        hit,
        resolvedPoint: {
          x: contact.x + (slideDx / slideDist) * safeDist,
          y: contact.y + (slideDy / slideDist) * safeDist,
        },
      };
    }

    return { blocked: true, hit, resolvedPoint: slideTarget };
  }
}
