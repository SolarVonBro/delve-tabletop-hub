import type { WallDocument } from '@delve/shared';
import type { Bounds, Point } from '../math/index.js';
import { WallBvh, segmentIntersectSegment } from '../walls/bvh.js';
import {
  getEffectiveWallRestriction,
  thresholdReach,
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
  /** Radius of the token that looks or shines: thresholds of walls count from its edge. */
  externalRadius?: number;
  /** Set false if walls should be ignored (e.g. AmbientLight with walls=false or tremorsense). */
  respectWalls?: boolean;
  /** Outlines of the darkness that stops it like a wall. */
  darkness?: readonly Float32Array[];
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
let scratchRestr = new Uint8Array(256); // 1 = normal, 2 = limited, 3 = lets through up to `scratchReach`
let scratchReach = new Float64Array(256);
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
  scratchReach = new Float64Array(next);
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
 * - Threshold walls (`proximity`: a window, seen through from near; `distance`: the other way round)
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
  let hasPassable = false;
  const candidates = respectWalls && bvh.size > 0 ? bvh.queryBounds(queryBox) : [];
  const outlines = req.darkness ?? [];
  ensureWallScratch(
    candidates.length + outlines.reduce((sum, outline) => sum + (outline.length >>> 1), 0),
  );
  const gather = (x1: number, y1: number, x2: number, y2: number): void => {
    scratchX1[wallCount] = x1;
    scratchY1[wallCount] = y1;
    scratchSx[wallCount] = x2 - x1;
    scratchSy[wallCount] = y2 - y1;
    scratchMinX[wallCount] = Math.min(x1, x2);
    scratchMinY[wallCount] = Math.min(y1, y2);
    scratchMaxX[wallCount] = Math.max(x1, x2);
    scratchMaxY[wallCount] = Math.max(y1, y2);
    scratchReach[wallCount] = 0;
    scratchRestr[wallCount] = 1;
  };

  for (const entry of candidates) {
    const restriction = getEffectiveWallRestriction(entry.wall, channel, origin, elevation);
    if (restriction === 'none') continue;
    const reach =
      restriction === 'proximity' || restriction === 'distance'
        ? thresholdReach(entry.wall, channel, origin, bvh.unitPx, req.externalRadius)
        : 0;
    if (reach >= radius) continue;
    gather(entry.x1, entry.y1, entry.x2, entry.y2);
    scratchReach[wallCount] = reach;
    scratchRestr[wallCount] = restriction === 'limited' ? 2 : reach > 0 ? 3 : 1;
    if (scratchRestr[wallCount] !== 1) hasPassable = true;
    wallCount += 1;
  }
  for (const outline of outlines) {
    for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
      gather(outline[j]!, outline[j + 1]!, outline[i]!, outline[i + 1]!);
      if (
        scratchMaxX[wallCount]! >= queryBox.minX &&
        scratchMinX[wallCount]! <= queryBox.maxX &&
        scratchMaxY[wallCount]! >= queryBox.minY &&
        scratchMinY[wallCount]! <= queryBox.maxY
      ) {
        wallCount += 1;
      }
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

  const { starts, walls: inSector } = sortIntoSectors(wallCount, ox, oy);
  const sectors = starts.length - 1;
  const rayHits: Array<{ t: number; restr: number; wallIdx: number }> = [];
  let prevTheta = -999;

  for (let i = 0; i < angleCount; i++) {
    const theta = angleSlice[i]!;
    if (Math.abs(theta - prevTheta) <= 1e-6) continue;
    prevTheta = theta;

    const dx = Math.cos(theta);
    const dy = Math.sin(theta);
    let bestT = radius;
    const sector = Math.min(sectors - 1, Math.floor((theta / TWO_PI) * sectors));
    const from = starts[sector]!;
    const to = starts[sector + 1]!;

    if (!hasPassable) {
      // Zero-allocation scalar inner loop
      for (let k = from; k < to; k++) {
        const j = inSector[k]!;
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
      for (let k = from; k < to; k++) {
        const j = inSector[k]!;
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
          if (hit.t >= bestT) break;
          if (hit.restr === 1) {
            bestT = hit.t;
            break;
          }
          if (hit.restr === 3) {
            bestT = Math.min(bestT, Math.max(hit.t, scratchReach[hit.wallIdx]!));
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
  priority: number;
  darknessRank: number;
  hidden: boolean;
  /** True for scene AmbientLights; false for moving token-attached lights. */
  isStatic: boolean;
  /** Radius of the token that carries the light. */
  externalRadius?: number;
}

type SourceStrength = Pick<LightSourceInput, 'priority' | 'darknessRank'>;

/** Between a light and a darkness the higher priority wins, then the higher rank of the magic. */
export const compareStrength = (a: SourceStrength, b: SourceStrength): number =>
  a.priority - b.priority || a.darknessRank - b.darknessRank;

/** Whether the light shines inside this darkness: of equals darkness wins. */
export const overpowers = (light: SourceStrength, darkness: SourceStrength): boolean =>
  compareStrength(light, darkness) > 0;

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

/** What is kept of a source that a stronger one has put out. */
const unlit = ({ x, y, radius }: LightSourceInput, signature: string): CachedLightEntry => ({
  signature,
  origin: { x, y },
  radius,
  polygon: new Float32Array(0),
  bounds: { minX: x, minY: y, maxX: x, maxY: y },
});

interface CachedVisionEntry {
  signature: string;
  origin: Point;
  radius: number;
  result: VisibilityPolygonResult;
}

/** Tells apart the outlines that stop a ray. */
const outlinesKey = (outlines: readonly Float32Array[] = []): string =>
  outlines.map((points) => points.reduce((sum, value) => sum + value, points.length)).join(',');

function lightSignature(l: LightSourceInput): string {
  return `${l.x.toFixed(1)}:${l.y.toFixed(1)}:${l.elevation}:${l.radius.toFixed(1)}:${l.angle}:${l.rotation.toFixed(1)}:${l.walls ? 1 : 0}`;
}

function visionSignature(r: VisibilityPolygonRequest): string {
  return `${r.origin.x.toFixed(1)}:${r.origin.y.toFixed(1)}:${r.elevation ?? 0}:${r.radius.toFixed(1)}:${r.angle ?? 360}:${(r.rotation ?? 0).toFixed(1)}:${r.channel}:${r.externalRadius ?? 0}:${outlinesKey(r.darkness)}`;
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

const SECTORS = 512;
/** With so few walls looking at all of them for each ray is faster than sorting them. */
const FEW_WALLS = 24;

/**
 * The gathered walls by the directions they are seen in, so that a ray meets only those of its sector:
 * those of sector `s` are `walls[starts[s]]` up to `walls[starts[s + 1]]`, in the order they were gathered.
 */
function sortIntoSectors(
  wallCount: number,
  ox: number,
  oy: number,
): { starts: Int32Array; walls: Int32Array } {
  const sectors = wallCount > FEW_WALLS ? SECTORS : 1;
  const first = new Int32Array(wallCount);
  const spans = new Int32Array(wallCount).fill(1);
  const starts = new Int32Array(sectors + 1);
  const perRadian = sectors / TWO_PI;
  for (let i = 0; i < wallCount; i++) {
    if (sectors > 1) {
      const x = scratchX1[i]! - ox;
      const y = scratchY1[i]! - oy;
      const endX = x + scratchSx[i]!;
      const endY = y + scratchSy[i]!;
      const a = Math.atan2(y, x);
      const b = Math.atan2(endY, endX);
      // A wall takes less than half a turn; one that touches the origin is met in every direction
      const touches = Math.min(x * x + y * y, endX * endX + endY * endY) < 1e-4;
      const turn = normalizeAngleRad(b - a);
      const width = Math.min(turn, TWO_PI - turn);
      if (touches || width > Math.PI - 0.01) {
        spans[i] = sectors;
      } else {
        // One more sector on each side for rays that just touch the end of the wall
        first[i] = Math.floor(normalizeAngleRad(turn <= Math.PI ? a : b) * perRadian) - 1;
        spans[i] = Math.min(sectors, Math.ceil(width * perRadian) + 3);
      }
    }
    for (let k = 0; k < spans[i]!; k++) {
      starts[((first[i]! + k + sectors) % sectors) + 1]! += 1;
    }
  }
  for (let s = 0; s < sectors; s++) starts[s + 1]! += starts[s]!;
  const walls = new Int32Array(starts[sectors]!);
  const next = starts.slice(0, sectors);
  for (let i = 0; i < wallCount; i++) {
    for (let k = 0; k < spans[i]!; k++) {
      const sector = (first[i]! + k + sectors) % sectors;
      walls[next[sector]!] = i;
      next[sector]! += 1;
    }
  }
  return { starts, walls };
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

  syncWalls(walls: readonly WallDocument[], unitPx = 1): void {
    this.walls.clear();
    for (const w of walls) {
      this.walls.set(w.id, structuredClone(w));
    }
    this.bvh.rebuild(Array.from(this.walls.values()), unitPx);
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
    const shining = lights
      .filter((light) => !light.hidden && light.radius > 0)
      .sort((a, b) => compareStrength(b, a) || Number(b.negative) - Number(a.negative));
    const done: Array<{ source: LightSourceInput; key: string; outline: Float32Array }> = [];
    const hasBoth = new Set(shining.map((light) => light.negative)).size > 1;

    // From the strongest on: a light ends at the edge of a stronger darkness, and a darkness at that of a light
    for (const light of shining) {
      const stopping = !hasBoth
        ? []
        : done.filter(
            ({ source }) =>
              source.negative !== light.negative &&
              Math.hypot(source.x - light.x, source.y - light.y) < source.radius + light.radius,
          );
      const sig = `${lightSignature(light)}:${stopping.map(({ key }) => key).join(',')}`;
      if (light.isStatic) {
        seenStaticIds.add(light.id);
        const cached = this.lightCache.get(light.id);
        if (cached && cached.signature === sig) {
          this.cacheHits += 1;
          if (cached.polygon.length === 0) continue;
          polygons.push({
            id: light.id,
            polygon: cached.polygon,
            bounds: cached.bounds,
            origin: cached.origin,
            radius: cached.radius,
            fromCache: true,
          });
          done.push({ source: light, key: sig, outline: cached.polygon });
          continue;
        }
      }

      this.cacheMisses += 1;
      const outlines = stopping.map(({ outline }) => outline);
      // A light inside a stronger darkness does not shine at all; nor is there a darkness inside a stronger light
      if (outlines.some((outline) => pointInVisibilityPolygon(light, outline))) {
        if (light.isStatic) this.lightCache.set(light.id, unlit(light, sig));
        continue;
      }
      const result = computeVisibilityPolygon(this.bvh, {
        origin: { x: light.x, y: light.y },
        radius: light.radius,
        channel: 'light',
        angle: light.angle,
        rotation: light.rotation,
        elevation: light.elevation,
        respectWalls: light.walls,
        externalRadius: light.externalRadius,
        darkness: outlines,
      });
      done.push({ source: light, key: sig, outline: result.points });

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
