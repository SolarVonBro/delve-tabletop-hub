import { createDocument, type WallDocument } from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { distance, type Point } from '../math/index.js';
import { createWallFromPreset, type WallPresetType } from './presets.js';

export interface WallSnapOptions {
  /** Magnetic vertex-welding radius in world pixels (prevents micro-gaps & light leaks). */
  vertexSnapRadiusPx?: number;
  /** Snap to grid intersections/half-grid when no existing vertex is within magnet radius. */
  snapToGrid?: boolean;
  grid?: GridConfig;
  /** Distance between the points the wall keeps to; the size of a square by default. */
  gridStep?: number;
}

export interface SnapVertexResult {
  point: Point;
  weldedToExisting: boolean;
  snappedToGrid: boolean;
}

/**
 * Magnetically snaps a world point to the closest existing wall vertex (auto-weld!),
 * falling back to grid intersections when enabled. Eliminates Foundry's infamous micro-gap light leaks.
 */
export function snapWallPoint(
  rawPoint: Point,
  existingWalls: readonly WallDocument[],
  options: WallSnapOptions = {},
): SnapVertexResult {
  const radius = options.vertexSnapRadiusPx ?? 14;
  let bestDist = radius;
  let bestVertex: Point | null = null;

  for (const wall of existingWalls) {
    const [x1, y1, x2, y2] = wall.c;
    const d1 = Math.hypot(rawPoint.x - x1, rawPoint.y - y1);
    if (d1 <= bestDist) {
      bestDist = d1;
      bestVertex = { x: x1, y: y1 };
    }
    const d2 = Math.hypot(rawPoint.x - x2, rawPoint.y - y2);
    if (d2 <= bestDist) {
      bestDist = d2;
      bestVertex = { x: x2, y: y2 };
    }
  }

  if (bestVertex) {
    return { point: bestVertex, weldedToExisting: true, snappedToGrid: false };
  }

  if (options.snapToGrid && options.grid && options.grid.type !== 'gridless') {
    const step = options.gridStep ?? options.grid.size;
    return {
      point: {
        x: options.grid.offsetX + Math.round((rawPoint.x - options.grid.offsetX) / step) * step,
        y: options.grid.offsetY + Math.round((rawPoint.y - options.grid.offsetY) / step) * step,
      },
      weldedToExisting: false,
      snappedToGrid: true,
    };
  }

  return { point: { ...rawPoint }, weldedToExisting: false, snappedToGrid: false };
}

/**
 * Creates a connected chain of walls from ordered vertices (optionally closing the loop).
 */
export function createWallChain(
  points: readonly Point[],
  preset: WallPresetType = 'normal',
  options: {
    closed?: boolean;
    overrides?: Partial<WallDocument>;
    /** Units of the scene in a square. */
    gridDistance?: number;
  } = {},
): WallDocument[] {
  if (points.length < 2) return [];
  const walls: WallDocument[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (distance(a, b) < 1) continue;
    walls.push(
      createWallFromPreset(preset, [a.x, a.y, b.x, b.y], options.overrides, options.gridDistance),
    );
  }
  if (options.closed && points.length >= 3) {
    const last = points[points.length - 1]!;
    const first = points[0]!;
    if (distance(last, first) >= 1) {
      walls.push(
        createWallFromPreset(
          preset,
          [last.x, last.y, first.x, first.y],
          options.overrides,
          options.gridDistance,
        ),
      );
    }
  }
  return walls;
}

/**
 * Creates a closed 4-wall rectangle from two opposite corners.
 */
export function createRectangleWalls(
  p1: Point,
  p2: Point,
  preset: WallPresetType = 'normal',
  overrides?: Partial<WallDocument>,
): WallDocument[] {
  const minX = Math.min(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxX = Math.max(p1.x, p2.x);
  const maxY = Math.max(p1.y, p2.y);
  if (maxX - minX < 2 || maxY - minY < 2) return [];
  return createWallChain(
    [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ],
    preset,
    { closed: true, overrides },
  );
}

/**
 * Creates a closed circular / regular N-gon ring of walls (great for towers & pillars).
 */
export function createCircleWalls(
  center: Point,
  radius: number,
  segments = 16,
  preset: WallPresetType = 'normal',
  overrides?: Partial<WallDocument>,
): WallDocument[] {
  const safeR = Math.max(2, radius);
  const count = Math.max(3, Math.min(64, Math.round(segments)));
  const points: Point[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    points.push({
      x: Math.round((center.x + Math.cos(angle) * safeR) * 100) / 100,
      y: Math.round((center.y + Math.sin(angle) * safeR) * 100) / 100,
    });
  }
  return createWallChain(points, preset, { closed: true, overrides });
}

/**
 * Splits a wall segment cleanly at the closest projection of `splitPoint` (preserving all flags/elevation).
 */
export function splitWallSegment(
  wall: WallDocument,
  splitPoint: Point,
): [WallDocument, WallDocument] | null {
  const [x1, y1, x2, y2] = wall.c;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 4) return null;

  const t = Math.max(
    0.05,
    Math.min(0.95, ((splitPoint.x - x1) * dx + (splitPoint.y - y1) * dy) / lenSq),
  );
  const mx = Math.round((x1 + dx * t) * 100) / 100;
  const my = Math.round((y1 + dy * t) * 100) / 100;

  const first = createDocument('Wall', {
    ...structuredClone(wall),
    id: wall.id,
    c: [x1, y1, mx, my],
  });
  const second = createDocument('Wall', {
    ...structuredClone(wall),
    id: undefined,
    c: [mx, my, x2, y2],
  });
  return [first, second];
}

/**
 * Drags a shared vertex across ALL walls meeting at `originVertex` simultaneously,
 * keeping connected rooms airtight with zero gaps!
 */
export function dragSharedVertex(
  walls: readonly WallDocument[],
  originVertex: Point,
  targetVertex: Point,
  tolerance = 2,
): { walls: WallDocument[]; movedCount: number } {
  let movedCount = 0;
  const updated = walls.map((wall) => {
    const [x1, y1, x2, y2] = wall.c;
    let changed = false;
    let nx1 = x1;
    let ny1 = y1;
    let nx2 = x2;
    let ny2 = y2;

    if (Math.hypot(x1 - originVertex.x, y1 - originVertex.y) <= tolerance) {
      nx1 = targetVertex.x;
      ny1 = targetVertex.y;
      changed = true;
    }
    if (Math.hypot(x2 - originVertex.x, y2 - originVertex.y) <= tolerance) {
      nx2 = targetVertex.x;
      ny2 = targetVertex.y;
      changed = true;
    }

    if (!changed) return wall;
    movedCount += 1;
    return {
      ...structuredClone(wall),
      c: [nx1, ny1, nx2, ny2] as [number, number, number, number],
    };
  });

  return { walls: updated, movedCount };
}

/** The wall and all those that hang together with it end to end ("Select Chained Segments"). */
export function linkedWalls(walls: readonly WallDocument[], wallId: string): string[] {
  const near = 1;
  const rest = new Set(walls.filter(({ id }) => id !== wallId));
  const found = walls.filter(({ id }) => id === wallId);
  for (const { c } of found) {
    for (const wall of rest) {
      const [x1, y1, x2, y2] = wall.c;
      const touches = [
        [x1, y1],
        [x2, y2],
      ].some(
        ([x, y]) =>
          Math.hypot(x! - c[0], y! - c[1]) <= near || Math.hypot(x! - c[2], y! - c[3]) <= near,
      );
      if (!touches) continue;
      rest.delete(wall);
      found.push(wall);
    }
  }
  return found.map(({ id }) => id);
}

/**
 * Welds all near-duplicate vertices within `tolerance` pixels across a set of walls
 * to eliminate micro-gaps before saving or after manual editing.
 */
export function weldWallVertices(walls: readonly WallDocument[], tolerance = 4): WallDocument[] {
  const canonical: Point[] = [];
  const snapToCanonical = (x: number, y: number): Point => {
    for (const pt of canonical) {
      if (Math.hypot(pt.x - x, pt.y - y) <= tolerance) {
        return pt;
      }
    }
    const created = { x, y };
    canonical.push(created);
    return created;
  };

  const out: WallDocument[] = [];
  for (const wall of walls) {
    const a = snapToCanonical(wall.c[0], wall.c[1]);
    const b = snapToCanonical(wall.c[2], wall.c[3]);
    if (distance(a, b) < 1) continue;
    out.push({
      ...structuredClone(wall),
      c: [a.x, a.y, b.x, b.y],
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Auto-Trace Walls from Universal VTT (.dd2vtt / .uvtt) & Black/White Masks
// ---------------------------------------------------------------------------
export interface UvttPoint {
  x: number;
  y: number;
}

export interface UvttPortal {
  position: UvttPoint;
  bounds: [UvttPoint, UvttPoint];
  rotation?: number;
  closed?: boolean;
  freestanding?: boolean;
}

export interface UvttWallImportInput {
  resolution?: {
    map_origin?: UvttPoint;
    pixels_per_grid?: number;
  };
  line_of_sight?: UvttPoint[][];
  objects_line_of_sight?: UvttPoint[][];
  portals?: UvttPortal[];
}

/**
 * Extracts welded WallDocuments (normal walls, terrain/object walls, and doors/windows)
 * directly from Universal VTT (.dd2vtt / .uvtt) JSON data.
 */
export function extractWallsFromUvtt(
  uvtt: UvttWallImportInput,
  gridSizeOverride?: number,
): WallDocument[] {
  const ppg = gridSizeOverride ?? uvtt.resolution?.pixels_per_grid ?? 100;
  const ox = (uvtt.resolution?.map_origin?.x ?? 0) * ppg;
  const oy = (uvtt.resolution?.map_origin?.y ?? 0) * ppg;
  const toWorld = (p: UvttPoint): Point => ({
    x: Math.round((p.x * ppg - ox) * 100) / 100,
    y: Math.round((p.y * ppg - oy) * 100) / 100,
  });

  const walls: WallDocument[] = [];

  for (const chain of uvtt.line_of_sight ?? []) {
    const pts = chain.map(toWorld);
    walls.push(...createWallChain(pts, 'normal'));
  }

  for (const chain of uvtt.objects_line_of_sight ?? []) {
    const pts = chain.map(toWorld);
    walls.push(...createWallChain(pts, 'terrain'));
  }

  for (const portal of uvtt.portals ?? []) {
    if (!portal.bounds || portal.bounds.length < 2) continue;
    const a = toWorld(portal.bounds[0]!);
    const b = toWorld(portal.bounds[1]!);
    walls.push(
      createWallFromPreset('door', [a.x, a.y, b.x, b.y], {
        ds: portal.closed === false ? 'open' : 'closed',
      }),
    );
  }

  return weldWallVertices(walls, 3);
}

function perpendicularDistance(pt: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return distance(pt, a);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + dx * t), pt.y - (a.y + dy * t));
}

/**
 * Douglas-Peucker polyline simplification for clean, minimal wall segment counts.
 */
export function simplifyPolyline(points: readonly Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));
  let maxDist = 0;
  let splitIndex = 0;
  const first = points[0]!;
  const last = points[points.length - 1]!;

  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i]!, first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIndex = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolyline(points.slice(0, splitIndex + 1), epsilon);
    const right = simplifyPolyline(points.slice(splitIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [{ ...first }, { ...last }];
}

export interface MaskTraceOptions {
  /** World pixels represented by each mask pixel (e.g., 10 if mask is downscaled 10x). */
  pixelScale?: number;
  /** Grayscale threshold (0..255). Values >= threshold are treated as solid wall (or < if invert=true). */
  threshold?: number;
  invert?: boolean;
  /** Simplification tolerance in mask pixels (default 1.0). */
  simplifyEpsilon?: number;
  preset?: WallPresetType;
}

/**
 * Automatically traces closed wall contours from a binary/grayscale mask (`width x height` Uint8Array)
 * using boundary edge extraction + chain stitching + Douglas-Peucker simplification!
 */
export function traceWallsFromMask(
  mask: Uint8Array,
  width: number,
  height: number,
  options: MaskTraceOptions = {},
): WallDocument[] {
  const pixelScale = options.pixelScale ?? 1;
  const threshold = options.threshold ?? 128;
  const invert = options.invert ?? false;
  const epsilon = options.simplifyEpsilon ?? 0.75;
  const preset = options.preset ?? 'normal';

  const isSolid = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const val = mask[y * width + x] ?? 0;
    return invert ? val < threshold : val >= threshold;
  };

  // Collect directed boundary edges around solid pixels (clockwise around solid regions)
  interface GridEdge {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    used: boolean;
  }

  const edges: GridEdge[] = [];
  const edgesByStart = new Map<string, GridEdge[]>();

  const addEdge = (ax: number, ay: number, bx: number, by: number) => {
    const edge: GridEdge = { ax, ay, bx, by, used: false };
    edges.push(edge);
    const key = `${ax},${ay}`;
    let list = edgesByStart.get(key);
    if (!list) {
      list = [];
      edgesByStart.set(key, list);
    }
    list.push(edge);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isSolid(x, y)) continue;
      if (!isSolid(x, y - 1)) addEdge(x, y, x + 1, y); // top
      if (!isSolid(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1); // right
      if (!isSolid(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1); // bottom
      if (!isSolid(x - 1, y)) addEdge(x, y + 1, x, y); // left
    }
  }

  // Stitch directed boundary edges into closed loops
  const walls: WallDocument[] = [];
  for (const startEdge of edges) {
    if (startEdge.used) continue;
    const loop: Point[] = [];
    let current: GridEdge | undefined = startEdge;

    while (current && !current.used) {
      current.used = true;
      loop.push({ x: current.ax, y: current.ay });
      const candidates = edgesByStart.get(`${current.bx},${current.by}`);
      current = candidates?.find((e) => !e.used);
    }

    if (loop.length < 3) continue;
    // Close loop for simplification, then scale into world space
    const closedLoop = [...loop, loop[0]!];
    const simplified = simplifyPolyline(closedLoop, epsilon);
    const worldPts = simplified.map((p) => ({
      x: p.x * pixelScale,
      y: p.y * pixelScale,
    }));
    walls.push(...createWallChain(worldPts, preset));
  }

  return weldWallVertices(walls, Math.max(1, pixelScale * 0.25));
}
