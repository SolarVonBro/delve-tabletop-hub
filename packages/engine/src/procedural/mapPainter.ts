/**
 * Procedural battle-map painter: original textures (grass, dirt, water, wood planks, flagstones,
 * stone walls, foliage) generated from value noise — no third-party images.
 *
 * Pure TypeScript over an RGBA buffer, so it runs in a Web Worker (see `mapBake.worker.ts`) and in
 * unit tests. Shapes are rasterised into a material buffer first, then every pixel is shaded once.
 */

export type MapMaterial =
  | 'grass'
  | 'dirt'
  | 'water'
  | 'wood-floor'
  | 'bridge'
  | 'flagstone'
  | 'wall'
  | 'hearth'
  | 'table'
  | 'crate'
  | 'barrel'
  | 'canopy'
  | 'rock'
  | 'rug';

export type MapShape =
  | { kind: 'rect'; material: MapMaterial; x: number; y: number; w: number; h: number }
  | { kind: 'circle'; material: MapMaterial; x: number; y: number; r: number }
  | { kind: 'path'; material: MapMaterial; points: readonly [number, number][]; width: number }
  | { kind: 'polygon'; material: MapMaterial; points: readonly [number, number][] };

export interface MapPlan {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly base: MapMaterial;
  /** Painted in order: later shapes cover earlier ones. */
  readonly shapes: readonly MapShape[];
  /** Shapes that cast a soft shadow to the south-east (furniture, trees, walls). */
  readonly shadowCasters?: readonly MapMaterial[];
}

const MATERIAL_IDS: readonly MapMaterial[] = [
  'grass',
  'dirt',
  'water',
  'wood-floor',
  'bridge',
  'flagstone',
  'wall',
  'hearth',
  'table',
  'crate',
  'barrel',
  'canopy',
  'rock',
  'rug',
];

const DEFAULT_SHADOW_CASTERS: readonly MapMaterial[] = [
  'wall',
  'table',
  'crate',
  'barrel',
  'canopy',
  'rock',
];

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Rasterisation
// ---------------------------------------------------------------------------

function distToSegmentSq(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  const cx = ax + t * dx - px;
  const cy = ay + t * dy - py;
  return cx * cx + cy * cy;
}

function pointInPolygon(px: number, py: number, pts: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function shapeBounds(shape: MapShape, width: number, height: number): Bounds {
  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  if (shape.kind === 'rect') {
    x0 = shape.x;
    y0 = shape.y;
    x1 = shape.x + shape.w;
    y1 = shape.y + shape.h;
  } else if (shape.kind === 'circle') {
    x0 = shape.x - shape.r;
    y0 = shape.y - shape.r;
    x1 = shape.x + shape.r;
    y1 = shape.y + shape.r;
  } else {
    const pad = shape.kind === 'path' ? shape.width / 2 + 2 : 0;
    x0 = Math.min(...shape.points.map((p) => p[0])) - pad;
    y0 = Math.min(...shape.points.map((p) => p[1])) - pad;
    x1 = Math.max(...shape.points.map((p) => p[0])) + pad;
    y1 = Math.max(...shape.points.map((p) => p[1])) + pad;
  }
  return {
    x0: Math.max(0, Math.floor(x0)),
    y0: Math.max(0, Math.floor(y0)),
    x1: Math.min(width, Math.ceil(x1)),
    y1: Math.min(height, Math.ceil(y1)),
  };
}

function covers(shape: MapShape, px: number, py: number, seed: number): boolean {
  switch (shape.kind) {
    case 'rect':
      return px >= shape.x && px < shape.x + shape.w && py >= shape.y && py < shape.y + shape.h;
    case 'circle': {
      const dx = px - shape.x;
      const dy = py - shape.y;
      // Organic edge for foliage and rocks
      const wobble =
        shape.material === 'canopy' || shape.material === 'rock'
          ? (fbm(px / 18, py / 18, seed + 7, 2) - 0.5) * shape.r * 0.35
          : 0;
      const r = shape.r + wobble;
      return dx * dx + dy * dy <= r * r;
    }
    case 'path': {
      const half = shape.width / 2 + (fbm(px / 40, py / 40, seed + 3, 2) - 0.5) * shape.width * 0.3;
      const pts = shape.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i]!;
        const [bx, by] = pts[i + 1]!;
        if (distToSegmentSq(px, py, ax, ay, bx, by) <= half * half) return true;
      }
      return false;
    }
    case 'polygon':
      return pointInPolygon(px, py, shape.points);
  }
}

// ---------------------------------------------------------------------------
// Shading
// ---------------------------------------------------------------------------

type Rgb = [number, number, number];

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function scale(c: Rgb, k: number): Rgb {
  return [c[0] * k, c[1] * k, c[2] * k];
}

function planks(
  along: number,
  across: number,
  plankWidth: number,
  plankLength: number,
  seed: number,
): { tone: number; seam: boolean; grain: number } {
  const row = Math.floor(across / plankWidth);
  const offset = hash2(row, 0, seed) * plankLength;
  const col = Math.floor((along + offset) / plankLength);
  const inAcross = across - row * plankWidth;
  const inAlong = along + offset - col * plankLength;
  const seam = inAcross < 1.6 || inAlong < 1.6;
  const tone = 0.82 + hash2(row, col, seed + 5) * 0.32;
  const grain = fbm(along / 60, across / 2.2, seed + row * 13, 3);
  return { tone, seam, grain };
}

function shade(material: MapMaterial, x: number, y: number, seed: number): Rgb {
  switch (material) {
    case 'grass': {
      const patch = fbm(x / 220, y / 220, seed, 4);
      const blades = valueNoise(x / 2.5, y / 2.5, seed + 11);
      const base = mix([58, 82, 40], [92, 112, 52], patch);
      return scale(base, 0.86 + blades * 0.24);
    }
    case 'dirt': {
      const n = fbm(x / 70, y / 70, seed + 21, 4);
      const pebble = valueNoise(x / 3, y / 3, seed + 22) > 0.86 ? 1.18 : 1;
      return scale(
        mix([92, 72, 50], [132, 106, 74], n),
        (0.9 + valueNoise(x, y, seed) * 0.12) * pebble,
      );
    }
    case 'water': {
      const depth = fbm(x / 160, y / 160, seed + 31, 3);
      const ripple = Math.sin((y + fbm(x / 50, y / 50, seed + 32, 2) * 60) / 7) * 0.5 + 0.5;
      const base = mix([28, 62, 80], [54, 104, 120], depth);
      const glint = ripple > 0.93 ? 1.25 : 1;
      return scale(base, (0.92 + ripple * 0.1) * glint);
    }
    case 'wood-floor':
    case 'table': {
      const isTable = material === 'table';
      const p = planks(x, y, isTable ? 14 : 25, isTable ? 400 : 230, seed + (isTable ? 41 : 42));
      const base = isTable
        ? mix([62, 36, 22], [104, 64, 38], p.grain)
        : mix([96, 64, 38], [150, 108, 66], p.grain);
      const c = scale(base, p.tone);
      return p.seam ? scale(c, 0.55) : c;
    }
    case 'bridge': {
      const p = planks(y, x, 22, 1000, seed + 43);
      const base = mix([84, 60, 40], [130, 96, 62], p.grain);
      const c = scale(base, p.tone * 0.95);
      return p.seam ? scale(c, 0.5) : c;
    }
    case 'flagstone': {
      const size = 50;
      const row = Math.floor(y / size);
      const shift = (row % 2) * size * 0.5;
      const col = Math.floor((x + shift) / size);
      const lx = x + shift - col * size;
      const ly = y - row * size;
      const mortar = lx < 2.5 || ly < 2.5;
      const tone = 0.8 + hash2(col, row, seed + 51) * 0.3;
      const n = fbm(x / 18, y / 18, seed + 52, 3);
      const c = scale(mix([92, 90, 86], [128, 124, 116], n), tone);
      return mortar ? scale(c, 0.5) : c;
    }
    case 'wall': {
      const bw = 40;
      const bh = 20;
      const row = Math.floor(y / bh);
      const shift = (row % 2) * bw * 0.5;
      const col = Math.floor((x + shift) / bw);
      const mortar = x + shift - col * bw < 2 || y - row * bh < 2;
      const tone = 0.75 + hash2(col, row, seed + 61) * 0.3;
      const c = scale(mix([58, 56, 56], [88, 84, 80], fbm(x / 12, y / 12, seed + 62, 2)), tone);
      return mortar ? scale(c, 0.45) : c;
    }
    case 'hearth': {
      const ember = fbm(x / 7, y / 7, seed + 71, 3);
      const soot: Rgb = scale(shade('flagstone', x * 1.7, y * 1.7, seed + 70), 0.45);
      return ember > 0.5 ? mix(soot, [246, 132, 44], Math.min(1, (ember - 0.5) * 4)) : soot;
    }
    case 'crate': {
      const p = planks(x, y, 12, 120, seed + 81);
      const c = scale(mix([110, 78, 46], [156, 116, 70], p.grain), p.tone);
      return p.seam ? scale(c, 0.6) : c;
    }
    case 'barrel': {
      const ring = Math.abs(Math.sin(Math.hypot(x % 60, y % 60) / 3.2));
      const c = mix([100, 68, 40], [140, 100, 60], fbm(x / 5, y / 30, seed + 91, 2));
      return ring > 0.96 ? scale([70, 70, 74], 1) : c;
    }
    case 'canopy': {
      const leaves = fbm(x / 9, y / 9, seed + 101, 4);
      const clump = fbm(x / 45, y / 45, seed + 102, 2);
      return scale(mix([28, 52, 26], [70, 98, 44], leaves), 0.8 + clump * 0.35);
    }
    case 'rock': {
      const n = fbm(x / 10, y / 10, seed + 111, 4);
      return mix([82, 80, 78], [140, 136, 128], n);
    }
    case 'rug': {
      const border = (Math.floor(x / 6) + Math.floor(y / 6)) % 2 === 0;
      const n = fbm(x / 8, y / 8, seed + 121, 2);
      return scale(border ? [120, 42, 38] : [98, 34, 32], 0.85 + n * 0.25);
    }
  }
}

/**
 * Paints the plan into an RGBA buffer (`width * height * 4`), one pixel per scene unit.
 */
export function paintMap(plan: MapPlan): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, seed } = plan;
  const mat = new Uint8Array(width * height).fill(MATERIAL_IDS.indexOf(plan.base));
  for (const shape of plan.shapes) {
    const id = MATERIAL_IDS.indexOf(shape.material);
    const b = shapeBounds(shape, width, height);
    for (let y = b.y0; y < b.y1; y++) {
      const row = y * width;
      for (let x = b.x0; x < b.x1; x++) {
        if (covers(shape, x + 0.5, y + 0.5, seed)) mat[row + x] = id;
      }
    }
  }

  // Soft drop shadow: pixels whose north-west neighbour (8–16 px away) is a caster darken.
  const casters = new Set(
    (plan.shadowCasters ?? DEFAULT_SHADOW_CASTERS).map((m) => MATERIAL_IDS.indexOf(m)),
  );
  const out = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const m = mat[i]!;
      let c = shade(MATERIAL_IDS[m]!, x, y, seed);
      if (!casters.has(m)) {
        let shadow = 0;
        for (const d of [6, 11, 16]) {
          const sx = x - d;
          const sy = y - d;
          if (sx >= 0 && sy >= 0 && casters.has(mat[sy * width + sx]!)) shadow += 1;
        }
        if (shadow > 0) c = scale(c, 1 - shadow * 0.11);
      }
      // Wall faces get a bevel: lighter top-left edge, darker bottom-right edge.
      if (MATERIAL_IDS[m] === 'wall') {
        const above = y > 0 ? mat[i - width] : m;
        const below = y < height - 1 ? mat[i + width] : m;
        if (above !== m) c = scale(c, 1.25);
        if (below !== m) c = scale(c, 0.7);
      }
      const o = i * 4;
      out[o] = c[0];
      out[o + 1] = c[1];
      out[o + 2] = c[2];
      out[o + 3] = 255;
    }
  }
  return out;
}
