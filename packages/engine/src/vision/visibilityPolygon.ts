import type { WallDocument } from '@delve/shared';
import type { Bounds, Point } from '../math/index.js';
import { WallBvh, segmentIntersectSegment } from '../walls/bvh.js';
import {
  getEffectiveWallRestriction,
  proximityWallBlocksAtDistance,
  type SenseChannel,
} from '../walls/presets.js';

export interface VisibilityPolygonRequest {
  origin: Point;
  /** Maximum reach of the raycast in world pixels. */
  radius: number;
  channel: SenseChannel;
  /** Cone opening angle in degrees (360 = full circle). */
  angle?: number;
  /** Facing heading in degrees following Foundry VTT standard (0° = South/+Y, 90° = West/-X, 180° = North/-Y, 270° = East/+X). */
  rotation?: number;
  elevation?: number;
  /** Optional scene bounds clip when radius is huge. */
  sceneBounds?: Bounds;
  /** Number of circle approximation steps for 360° (default 36 = every 10°). */
  arcSteps?: number;
  /** Set false if walls should be ignored (e.g. AmbientLight with walls=false or tremorsense). */
  respectWalls?: boolean;
}

export interface VisibilityPolygonResult {
  /** Flat interleaved [x0, y0, x1, y1, ...] world coordinates (zero-copy Worker transferable). */
  points: Float32Array;
  origin: Point;
  radius: number;
  bounds: Bounds;
  isCone: boolean;
  computeTimeMs: number;
}

const TWO_PI = Math.PI * 2;
const ANGLE_EPS = 1e-4;
const EPS = 1e-9;

// Reusable scratch buffers for zero-allocation hot-path ray sweeps
let scratchX1 = new Float64Array(256);
let scratchY1 = new Float64Array(256);
let scratchSx = new Float64Array(256);
let scratchSy = new Float64Array(256);
let scratchMinX = new Float64Array(256);
let scratchMinY = new Float64Array(256);
let scratchMaxX = new Float64Array(256);
let scratchMaxY = new Float64Array(256);
let scratchRestr = new Uint8Array(256); // 1 = normal, 2 = limited, 3 = proximity
let scratchAngles = new Float64Array(2048);

function ensureWallScratch(count: number): void {
  if (count <= scratchX1.length) return;
  const next = Math.max(count, scratchX1.length * 2);
  scratchX1 = new Float64Array(next);
  scratchY1 = new Float64Array(next);
  scratchSx = new Float64Array(next);
  scratchSy = new Float64Array(next);
  scratchMinX = new Float64Array(next);
  scratchMinY = new Float64Array(next);
  scratchMaxX = new Float64Array(next);
  scratchMaxY = new Float64Array(next);
  scratchRestr = new Uint8Array(next);
}

function ensureAngleScratch(count: number): void {
  if (count <= scratchAngles.length) return;
  const next = Math.max(count, scratchAngles.length * 2);
  const grown = new Float64Array(next);
  grown.set(scratchAngles);
  scratchAngles = grown;
}

function normalizeAngleRad(angle: number): number {
  let a = angle % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a;
}

/**
 * Converts Foundry VTT heading degrees (0° = South/+Y, 90° = West/-X, 180° = North/-Y, 270° = East/+X)
 * into standard canvas math radians (`atan2(dy, dx)` where +X is right and +Y is down).
 */
export function headingDegToMathRad(headingDeg: number): number {
  return normalizeAngleRad(((headingDeg + 90) * Math.PI) / 180);
}

function angleInCone(angle: number, coneCenter: number, halfCone: number): boolean {
  let diff = normalizeAngleRad(angle - coneCenter);
  if (diff > Math.PI) diff -= TWO_PI;
  return Math.abs(diff) <= halfCone + 1e-6;
}

/**
 * Point-in-polygon test against a flat Float32Array `[x0, y0, x1, y1, ...]`.
 */
export function pointInVisibilityPolygon(point: Point, poly: Float32Array): boolean {
  const n = poly.length >>> 1;
  if (n < 3) return false;
  let inside = false;
  const px = point.x;
  const py = point.y;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2]!;
    const yi = poly[i * 2 + 1]!;
    const xj = poly[j * 2]!;
    const yj = poly[j * 2 + 1]!;

    const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Computes an exact 2D Visibility Polygon from `origin` up to `radius` using the 2D Wall BVH
 * with zero-allocation flat-array ray sweeping.
 * Supports:
 * - Normal walls & closed/locked doors
 * - One-way directional walls (`left` / `right`)
 * - Terrain walls (`limited`: sees past 1st wall, blocks 2nd!)
 * - Window / proximity walls (`proximity`: blocks beyond threshold distance!)
 * - Wall elevation heights (`bottom..top`)
 * - Directional vision / light cones (`angle < 360`)
 */
export function computeVisibilityPolygon(
  bvh: WallBvh,
  req: VisibilityPolygonRequest,
): VisibilityPolygonResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { origin, channel } = req;
  const ox = origin.x;
  const oy = origin.y;
  const radius = Math.max(1, req.radius);
  const elevation = req.elevation ?? 0;
  const angleDeg = req.angle ?? 360;
  const isCone = angleDeg > 0 && angleDeg < 359.9;
  const halfConeRad = isCone ? (angleDeg * 0.5 * Math.PI) / 180 : Math.PI;
  const coneCenterRad = headingDegToMathRad(req.rotation ?? 0);
  const arcSteps = Math.max(12, req.arcSteps ?? 36);
  const respectWalls = req.respectWalls ?? true;

  const queryBox: Bounds = {
    minX: ox - radius,
    minY: oy - radius,
    maxX: ox + radius,
    maxY: oy + radius,
  };

  // Step 1: Gather ONLY walls intersecting the source radius via O(log N) BVH query into flat typed arrays
  let wallCount = 0;
  let hasLimitedOrProximity = false;
  let activeWallDocs: WallDocument[] | null = null;

  if (respectWalls && bvh.size > 0) {
    const candidates = bvh.queryBounds(queryBox);
    ensureWallScratch(candidates.length);
    for (let i = 0; i < candidates.length; i++) {
      const entry = candidates[i]!;
      const restriction = getEffectiveWallRestriction(entry.wall, channel, origin, elevation);
      if (restriction === 'none') continue;
      scratchX1[wallCount] = entry.x1;
      scratchY1[wallCount] = entry.y1;
      scratchSx[wallCount] = entry.x2 - entry.x1;
      scratchSy[wallCount] = entry.y2 - entry.y1;
      scratchMinX[wallCount] = entry.minX;
      scratchMinY[wallCount] = entry.minY;
      scratchMaxX[wallCount] = entry.maxX;
      scratchMaxY[wallCount] = entry.maxY;
      if (restriction === 'normal') {
        scratchRestr[wallCount] = 1;
      } else {
        scratchRestr[wallCount] = restriction === 'limited' ? 2 : 3;
        hasLimitedOrProximity = true;
      }
      if (hasLimitedOrProximity) {
        if (!activeWallDocs) {
          activeWallDocs = new Array<WallDocument>(candidates.length);
        }
        activeWallDocs[wallCount] = entry.wall;
      }
      wallCount += 1;
    }
  }

  // Fast path: no blocking walls inside radius -> direct circle or cone sector polygon!
  if (wallCount === 0) {
    const out: number[] = [];
    if (isCone) {
      out.push(ox, oy);
      const steps = Math.max(6, Math.ceil((angleDeg / 360) * arcSteps));
      const startAngle = coneCenterRad - halfConeRad;
      for (let i = 0; i <= steps; i++) {
        const a = startAngle + (i / steps) * (halfConeRad * 2);
        out.push(ox + Math.cos(a) * radius, oy + Math.sin(a) * radius);
      }
    } else {
      for (let i = 0; i < arcSteps; i++) {
        const a = (i / arcSteps) * TWO_PI;
        out.push(ox + Math.cos(a) * radius, oy + Math.sin(a) * radius);
      }
    }
    const pts = new Float32Array(out);
    return {
      points: pts,
      origin: { x: ox, y: oy },
      radius,
      bounds: computePolygonBounds(pts, origin),
      isCone,
      computeTimeMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart,
    };
  }

  // Step 2: Collect unique sweep angles (deduplicating shared vertices first!)
  let angleCount = 0;
  const pushAngle = (rad: number) => {
    const norm = normalizeAngleRad(rad);
    if (!isCone || angleInCone(norm, coneCenterRad, halfConeRad)) {
      ensureAngleScratch(angleCount + 1);
      scratchAngles[angleCount++] = norm;
    }
  };

  if (isCone) {
    const startAngle = coneCenterRad - halfConeRad;
    const endAngle = coneCenterRad + halfConeRad;
    const steps = Math.max(6, Math.ceil((angleDeg / 360) * arcSteps));
    for (let i = 0; i <= steps; i++) {
      ensureAngleScratch(angleCount + 1);
      scratchAngles[angleCount++] = normalizeAngleRad(
        startAngle + (i / steps) * (endAngle - startAngle),
      );
    }
  } else {
    ensureAngleScratch(arcSteps);
    for (let i = 0; i < arcSteps; i++) {
      scratchAngles[angleCount++] = (i / arcSteps) * TWO_PI;
    }
  }

  // Deduplicate shared dungeon vertices using integer quantized keys to avoid redundant +-EPS rays
  const seenVertices = new Set<number>();
  const addVertexAngles = (vx: number, vy: number) => {
    const key = (Math.round(vx * 2) + 1048576) * 2097152 + (Math.round(vy * 2) + 1048576);
    if (seenVertices.has(key)) return;
    seenVertices.add(key);
    const a = Math.atan2(vy - oy, vx - ox);
    pushAngle(a - ANGLE_EPS);
    pushAngle(a);
    pushAngle(a + ANGLE_EPS);
  };

  for (let i = 0; i < wallCount; i++) {
    const x1 = scratchX1[i]!;
    const y1 = scratchY1[i]!;
    addVertexAngles(x1, y1);
    addVertexAngles(x1 + scratchSx[i]!, y1 + scratchSy[i]!);
  }

  // Only check pairwise wall crossings when AABBs overlap and walls don't share endpoints
  if (wallCount <= 64) {
    for (let i = 0; i < wallCount; i++) {
      const aMinX = scratchMinX[i]!;
      const aMinY = scratchMinY[i]!;
      const aMaxX = scratchMaxX[i]!;
      const aMaxY = scratchMaxY[i]!;
      const ax1 = scratchX1[i]!;
      const ay1 = scratchY1[i]!;
      const ax2 = ax1 + scratchSx[i]!;
      const ay2 = ay1 + scratchSy[i]!;

      for (let j = i + 1; j < wallCount; j++) {
        if (
          aMaxX < scratchMinX[j]! ||
          aMinX > scratchMaxX[j]! ||
          aMaxY < scratchMinY[j]! ||
          aMinY > scratchMaxY[j]!
        ) {
          continue;
        }
        const bx1 = scratchX1[j]!;
        const by1 = scratchY1[j]!;
        const bx2 = bx1 + scratchSx[j]!;
        const by2 = by1 + scratchSy[j]!;
        // Skip segments already sharing an endpoint
        if (
          (Math.abs(ax1 - bx1) < 0.5 && Math.abs(ay1 - by1) < 0.5) ||
          (Math.abs(ax1 - bx2) < 0.5 && Math.abs(ay1 - by2) < 0.5) ||
          (Math.abs(ax2 - bx1) < 0.5 && Math.abs(ay2 - by1) < 0.5) ||
          (Math.abs(ax2 - bx2) < 0.5 && Math.abs(ay2 - by2) < 0.5)
        ) {
          continue;
        }
        const cross = segmentIntersectSegment(
          { x: ax1, y: ay1 },
          { x: ax2, y: ay2 },
          bx1,
          by1,
          bx2,
          by2,
        );
        if (
          cross &&
          cross.t > 1e-4 &&
          cross.t < 1 - 1e-4 &&
          cross.point.x >= queryBox.minX &&
          cross.point.x <= queryBox.maxX &&
          cross.point.y >= queryBox.minY &&
          cross.point.y <= queryBox.maxY
        ) {
          const ang = Math.atan2(cross.point.y - oy, cross.point.x - ox);
          pushAngle(ang - ANGLE_EPS);
          pushAngle(ang);
          pushAngle(ang + ANGLE_EPS);
        }
      }
    }
  }

  // Sort angles in-place on typed subarray (native numeric sort is 5x faster than Array.sort)
  const angleSlice = scratchAngles.subarray(0, angleCount);
  if (isCone) {
    const startAngle = normalizeAngleRad(coneCenterRad - halfConeRad);
    for (let i = 0; i < angleCount; i++) {
      angleSlice[i] = normalizeAngleRad(angleSlice[i]! - startAngle);
    }
    angleSlice.sort();
    for (let i = 0; i < angleCount; i++) {
      angleSlice[i] = normalizeAngleRad(angleSlice[i]! + startAngle);
    }
  } else {
    angleSlice.sort();
  }

  // Step 3: Zero-allocation hot ray sweep
  const rawPoints = new Float32Array((angleCount + 2) * 2);
  let outLen = 0;
  if (isCone) {
    rawPoints[outLen++] = ox;
    rawPoints[outLen++] = oy;
  }

  const rayHits: Array<{ t: number; restr: number; wallIdx: number }> = [];
  let prevTheta = -999;

  for (let i = 0; i < angleCount; i++) {
    const theta = angleSlice[i]!;
    if (Math.abs(theta - prevTheta) <= 1e-6) continue;
    prevTheta = theta;

    const dx = Math.cos(theta);
    const dy = Math.sin(theta);
    let bestT = radius;

    if (!hasLimitedOrProximity) {
      // Zero-allocation scalar inner loop
      for (let j = 0; j < wallCount; j++) {
        const sx = scratchSx[j]!;
        const sy = scratchSy[j]!;
        const denom = dx * sy - dy * sx;
        if (denom > -EPS && denom < EPS) continue;

        const qpx = scratchX1[j]! - ox;
        const qpy = scratchY1[j]! - oy;
        const u = (qpx * dy - qpy * dx) / denom;
        if (u < -1e-7 || u > 1 + 1e-7) continue;

        const t = (qpx * sy - qpy * sx) / denom;
        if (t >= -1e-7 && t < bestT) {
          bestT = t > 0 ? t : 0;
        }
      }
    } else {
      rayHits.length = 0;
      for (let j = 0; j < wallCount; j++) {
        const sx = scratchSx[j]!;
        const sy = scratchSy[j]!;
        const denom = dx * sy - dy * sx;
        if (denom > -EPS && denom < EPS) continue;

        const qpx = scratchX1[j]! - ox;
        const qpy = scratchY1[j]! - oy;
        const u = (qpx * dy - qpy * dx) / denom;
        if (u < -1e-7 || u > 1 + 1e-7) continue;

        const t = (qpx * sy - qpy * sx) / denom;
        if (t >= -1e-7 && t < radius) {
          rayHits.push({ t: t > 0 ? t : 0, restr: scratchRestr[j]!, wallIdx: j });
        }
      }
      if (rayHits.length > 0) {
        if (rayHits.length > 1) {
          rayHits.sort((a, b) => a.t - b.t);
        }
        let limitedSeen = 0;
        for (let h = 0; h < rayHits.length; h++) {
          const hit = rayHits[h]!;
          if (hit.restr === 1) {
            bestT = hit.t;
            break;
          }
          if (hit.restr === 3) {
            const wallDoc = activeWallDocs?.[hit.wallIdx];
            if (!wallDoc || proximityWallBlocksAtDistance(wallDoc, channel, hit.t)) {
              bestT = hit.t;
              break;
            }
            continue;
          }
          if (hit.restr === 2) {
            limitedSeen += 1;
            if (limitedSeen >= 2) {
              bestT = hit.t;
              break;
            }
          }
        }
      }
    }

    const px = ox + dx * bestT;
    const py = oy + dy * bestT;
    if (outLen >= 2) {
      const ddx = px - rawPoints[outLen - 2]!;
      const ddy = py - rawPoints[outLen - 1]!;
      if (ddx * ddx + ddy * ddy < 0.0625) continue;
    }
    rawPoints[outLen++] = px;
    rawPoints[outLen++] = py;
  }

  const pts = rawPoints.slice(0, outLen);
  return {
    points: pts,
    origin: { x: ox, y: oy },
    radius,
    bounds: computePolygonBounds(pts, origin),
    isCone,
    computeTimeMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart,
  };
}

function computePolygonBounds(pts: Float32Array, fallback: Point): Bounds {
  if (pts.length < 2) {
    return { minX: fallback.x, minY: fallback.y, maxX: fallback.x, maxY: fallback.y };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i]!;
    const y = pts[i + 1]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

// ---------------------------------------------------------------------------
// Incremental Visibility Engine with Static Light & Stationary Token Vision Caches
// ---------------------------------------------------------------------------
export interface LightSourceInput {
  id: string;
  x: number;
  y: number;
  elevation: number;
  radius: number;
  brightRadius: number;
  angle: number;
  rotation: number;
  walls: boolean;
  negative: boolean;
  darknessRank: number;
  hidden: boolean;
  /** True for scene AmbientLights; false for moving token-attached lights. */
  isStatic: boolean;
}

export interface ComputedLightPolygon {
  id: string;
  polygon: Float32Array;
  bounds: Bounds;
  origin: Point;
  radius: number;
  fromCache: boolean;
}

interface CachedLightEntry {
  signature: string;
  origin: Point;
  radius: number;
  polygon: Float32Array;
  bounds: Bounds;
}

interface CachedVisionEntry {
  signature: string;
  origin: Point;
  radius: number;
  result: VisibilityPolygonResult;
}

function lightSignature(l: LightSourceInput): string {
  return `${l.x.toFixed(1)}:${l.y.toFixed(1)}:${l.elevation}:${l.radius.toFixed(1)}:${l.angle}:${l.rotation.toFixed(1)}:${l.walls ? 1 : 0}`;
}

function visionSignature(r: VisibilityPolygonRequest): string {
  return `${r.origin.x.toFixed(1)}:${r.origin.y.toFixed(1)}:${r.elevation ?? 0}:${r.radius.toFixed(1)}:${r.angle ?? 360}:${(r.rotation ?? 0).toFixed(1)}:${r.channel}`;
}

function wallBounds(wall: WallDocument): Bounds {
  const [x1, y1, x2, y2] = wall.c;
  return {
    minX: Math.min(x1, x2),
    minY: Math.min(y1, y2),
    maxX: Math.max(x1, x2),
    maxY: Math.max(y1, y2),
  };
}

function circleIntersectsBounds(center: Point, radius: number, b: Bounds): boolean {
  const cx = Math.max(b.minX, Math.min(center.x, b.maxX));
  const cy = Math.max(b.minY, Math.min(center.y, b.maxY));
  return Math.hypot(center.x - cx, center.y - cy) <= radius + 1;
}

/**
 * Stateful Visibility & Light Polygon engine designed to run inside a Web Worker
 * (or inline in headless Node tests). Maintains a 2D Wall BVH and incremental dirty-region caches
 * for both static lights AND stationary tokens!
 */
export class VisibilityEngine {
  private walls = new Map<string, WallDocument>();
  private bvh = new WallBvh();
  private lightCache = new Map<string, CachedLightEntry>();
  private visionCache = new Map<string, CachedVisionEntry>();
  private cacheHits = 0;
  private cacheMisses = 0;

  get wallCount(): number {
    return this.walls.size;
  }

  getWallBvh(): WallBvh {
    return this.bvh;
  }

  getWalls(): WallDocument[] {
    return Array.from(this.walls.values());
  }

  getCacheStats(): { cachedLights: number; cacheHits: number; cacheMisses: number } {
    return {
      cachedLights: this.lightCache.size,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
    };
  }

  syncWalls(walls: readonly WallDocument[]): void {
    this.walls.clear();
    for (const w of walls) {
      this.walls.set(w.id, structuredClone(w));
    }
    this.bvh.rebuild(Array.from(this.walls.values()));
    this.lightCache.clear();
    this.visionCache.clear();
  }

  /**
   * Incrementally applies wall additions/updates/removals (e.g., toggling a single door)
   * and invalidates ONLY static light & token vision caches whose radius overlaps changed wall AABBs!
   */
  patchWalls(
    upserts: readonly WallDocument[],
    removedIds: readonly string[] = [],
  ): { invalidatedLightIds: string[] } {
    const dirtyBoxes: Bounds[] = [];

    for (const id of removedIds) {
      const prev = this.walls.get(id);
      if (prev) {
        dirtyBoxes.push(wallBounds(prev));
        this.walls.delete(id);
      }
    }

    for (const wall of upserts) {
      const prev = this.walls.get(wall.id);
      if (prev) {
        dirtyBoxes.push(wallBounds(prev));
      }
      dirtyBoxes.push(wallBounds(wall));
      this.walls.set(wall.id, structuredClone(wall));
    }

    this.bvh.rebuild(Array.from(this.walls.values()));

    const invalidatedLightIds: string[] = [];
    for (const [lightId, entry] of Array.from(this.lightCache.entries())) {
      const affected = dirtyBoxes.some((box) =>
        circleIntersectsBounds(entry.origin, entry.radius, box),
      );
      if (affected) {
        this.lightCache.delete(lightId);
        invalidatedLightIds.push(lightId);
      }
    }

    for (const [tokenId, entry] of Array.from(this.visionCache.entries())) {
      const affected = dirtyBoxes.some((box) =>
        circleIntersectsBounds(entry.origin, entry.radius, box),
      );
      if (affected) {
        this.visionCache.delete(tokenId);
      }
    }

    return { invalidatedLightIds };
  }

  computeLightPolygons(lights: readonly LightSourceInput[]): {
    polygons: ComputedLightPolygon[];
    computeTimeMs: number;
  } {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const polygons: ComputedLightPolygon[] = [];
    const seenStaticIds = new Set<string>();

    for (const light of lights) {
      if (light.hidden || light.radius <= 0) continue;

      const sig = lightSignature(light);
      if (light.isStatic) {
        seenStaticIds.add(light.id);
        const cached = this.lightCache.get(light.id);
        if (cached && cached.signature === sig) {
          this.cacheHits += 1;
          polygons.push({
            id: light.id,
            polygon: cached.polygon,
            bounds: cached.bounds,
            origin: cached.origin,
            radius: cached.radius,
            fromCache: true,
          });
          continue;
        }
      }

      this.cacheMisses += 1;
      const result = computeVisibilityPolygon(this.bvh, {
        origin: { x: light.x, y: light.y },
        radius: light.radius,
        channel: 'light',
        angle: light.angle,
        rotation: light.rotation,
        elevation: light.elevation,
        respectWalls: light.walls,
      });

      if (light.isStatic) {
        this.lightCache.set(light.id, {
          signature: sig,
          origin: result.origin,
          radius: result.radius,
          polygon: result.points,
          bounds: result.bounds,
        });
      }

      polygons.push({
        id: light.id,
        polygon: result.points,
        bounds: result.bounds,
        origin: result.origin,
        radius: result.radius,
        fromCache: false,
      });
    }

    for (const key of Array.from(this.lightCache.keys())) {
      if (!seenStaticIds.has(key)) {
        this.lightCache.delete(key);
      }
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return { polygons, computeTimeMs: t1 - t0 };
  }

  computeVision(req: VisibilityPolygonRequest, tokenId?: string): VisibilityPolygonResult {
    if (tokenId) {
      const sig = visionSignature(req);
      const cached = this.visionCache.get(tokenId);
      if (cached && cached.signature === sig) {
        return cached.result;
      }
      const computed = computeVisibilityPolygon(this.bvh, req);
      this.visionCache.set(tokenId, {
        signature: sig,
        origin: computed.origin,
        radius: computed.radius,
        result: computed,
      });
      return computed;
    }
    return computeVisibilityPolygon(this.bvh, req);
  }

  checkMovement(
    from: Point,
    to: Point,
    elevation = 0,
  ): { blocked: boolean; resolvedPoint: Point; hitWallId: string | null } {
    const res = this.bvh.checkMovementCollision(
      from,
      to,
      (entry) => getEffectiveWallRestriction(entry.wall, 'move', from, elevation) !== 'none',
    );
    return {
      blocked: res.blocked,
      resolvedPoint: res.resolvedPoint,
      hitWallId: res.hit?.entry.id ?? null,
    };
  }
}
