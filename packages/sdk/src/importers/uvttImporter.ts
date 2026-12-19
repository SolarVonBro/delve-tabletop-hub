import {
  createDocument,
  sha256Hex,
  type AmbientLightDocument,
  type SceneDocument,
  type StorageAdapter,
  type WallDocument,
} from '@delve/shared';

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

export interface UvttLight {
  position: UvttPoint;
  range: number;
  intensity?: number;
  color?: string;
  shadows?: boolean;
}

export interface UvttPayload {
  format?: number;
  resolution: {
    map_origin: UvttPoint;
    map_size: UvttPoint;
    pixels_per_grid: number;
  };
  line_of_sight?: UvttPoint[][];
  objects_line_of_sight?: UvttPoint[][];
  portals?: UvttPortal[];
  lights?: UvttLight[];
  environment?: {
    baked_lighting?: boolean;
    ambient_light?: string;
  };
  image?: string;
}

export interface UvttImportOptions {
  /** Scene display name (defaults to `'Импортированная карта (UVTT)'`). */
  name?: string;
  /** World distance units per grid square (defaults to `5`). */
  gridDistance?: number;
  /** Distance unit label (defaults to `'фт'`). */
  gridUnits?: string;
  /** Optional StorageAdapter into which the decoded map image asset will be persisted. */
  storage?: StorageAdapter;
  /** Whether to apply a subtle torch flicker animation to imported lights (default: `false`). */
  animateLights?: boolean;
  /** Optional custom filename for stored asset metadata. */
  imageFilename?: string;
}

export interface UvttImportedImageAsset {
  bytes: Uint8Array;
  hash: string;
  mimeType: string;
  size: number;
}

export interface UvttImportStats {
  wallCount: number;
  objectWallCount: number;
  portalCount: number;
  lightCount: number;
  durationMs: number;
}

export interface UvttImportResult {
  scene: SceneDocument;
  imageAsset: UvttImportedImageAsset | null;
  stats: UvttImportStats;
  warnings: string[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Normalizes Dungeondraft / Universal VTT color strings (`AARRGGBB`, `RRGGBBAA`, `RRGGBB`, `#RRGGBB`)
 * into standard `#RRGGBB` hex.
 */
export function normalizeUvttColor(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toLowerCase()}`;
    if (/^[0-9a-fA-F]{8}$/.test(hex)) return `#${hex.slice(0, 6).toLowerCase()}`;
    if (/^[0-9a-fA-F]{3}$/.test(hex)) {
      const expanded = hex
        .split('')
        .map((c) => c + c)
        .join('');
      return `#${expanded.toLowerCase()}`;
    }
    return null;
  }

  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toLowerCase()}`;
  }

  if (/^[0-9a-fA-F]{8}$/.test(trimmed)) {
    const firstByte = trimmed.slice(0, 2).toLowerCase();
    const lastByte = trimmed.slice(6, 8).toLowerCase();
    // Dungeondraft encodes colors as AARRGGBB (most commonly starting with 'ff').
    // Some third-party tools use RRGGBBAA (ending with 'ff' when first byte is not 'ff').
    if (lastByte === 'ff' && firstByte !== 'ff') {
      return `#${trimmed.slice(0, 6).toLowerCase()}`;
    }
    return `#${trimmed.slice(2, 8).toLowerCase()}`;
  }

  return null;
}

function computeDarknessFromAmbientColor(hex: string | null): number {
  if (!hex || hex.length !== 7) return 0;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return Math.round(clamp(1 - luminance, 0, 1) * 100) / 100;
}

function decodeBase64ToBytes(input: string): Uint8Array {
  const commaIdx = input.indexOf(',');
  const clean = (commaIdx >= 0 ? input.slice(commaIdx + 1) : input).replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);

  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  // Fallback RFC 4648 decoder for environments without `atob`
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(128).fill(255);
  for (let i = 0; i < alphabet.length; i++) lookup[alphabet.charCodeAt(i)] = i;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array(((clean.length * 3) >> 2) - padding);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = lookup[clean.charCodeAt(i)] ?? 0;
    const b = lookup[clean.charCodeAt(i + 1)] ?? 0;
    const c = lookup[clean.charCodeAt(i + 2)] ?? 0;
    const d = lookup[clean.charCodeAt(i + 3)] ?? 0;
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (o < out.length) out[o++] = (triple >> 16) & 0xff;
    if (o < out.length) out[o++] = (triple >> 8) & 0xff;
    if (o < out.length) out[o++] = triple & 0xff;
  }
  return out;
}

function detectImageMimeType(bytes: Uint8Array, rawString?: string): string {
  if (rawString?.startsWith('data:')) {
    const match = /^data:([^;,]+)/.exec(rawString);
    if (match?.[1]) return match[1];
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  return 'image/png';
}

function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 1-click Universal VTT (`.dd2vtt` / `.uvtt`) importer supporting Dungeondraft, Dungeon Alchemist,
 * Arkenforge, and ChronoForge maps: imports background image (stored as SHA-256 asset if `storage`
 * is provided), grid resolution, walls (`line_of_sight`), terrain walls (`objects_line_of_sight`),
 * doors/portals (`portals`), dynamic lights (`lights`), and ambient darkness.
 */
export async function importUvttScene(
  input: string | UvttPayload,
  options: UvttImportOptions = {},
): Promise<UvttImportResult> {
  const startedAt = performance.now();
  const warnings: string[] = [];

  const payload: UvttPayload =
    typeof input === 'string' ? (JSON.parse(input) as UvttPayload) : input;

  if (!payload || typeof payload !== 'object' || !payload.resolution) {
    throw new Error('Invalid Universal VTT (.dd2vtt/.uvtt) file: missing resolution block.');
  }

  const rawPpg = Number(payload.resolution.pixels_per_grid ?? 70);
  const ppg = clamp(Math.round(Number.isFinite(rawPpg) ? rawPpg : 70), 16, 1024);
  if (rawPpg !== ppg) {
    warnings.push(`pixels_per_grid (${rawPpg}) скорректирован до допустимого значения ${ppg}.`);
  }

  const originX = Number(payload.resolution.map_origin?.x ?? 0);
  const originY = Number(payload.resolution.map_origin?.y ?? 0);
  const mapW = Number(payload.resolution.map_size?.x ?? 20);
  const mapH = Number(payload.resolution.map_size?.y ?? 15);

  const width = Math.max(100, Math.round(mapW * ppg));
  const height = Math.max(100, Math.round(mapH * ppg));
  const gridDistance = options.gridDistance ?? 5;
  const gridUnits = options.gridUnits ?? 'фт';

  const toPx = (pt: UvttPoint): [number, number] => [
    roundCoord((pt.x - originX) * ppg),
    roundCoord((pt.y - originY) * ppg),
  ];

  const walls: WallDocument[] = [];
  let wallCount = 0;
  let objectWallCount = 0;
  let portalCount = 0;

  // 1. Standard structural walls (`line_of_sight`)
  if (Array.isArray(payload.line_of_sight)) {
    for (const polyline of payload.line_of_sight) {
      if (!Array.isArray(polyline) || polyline.length < 2) continue;
      for (let i = 0; i < polyline.length - 1; i++) {
        const [x1, y1] = toPx(polyline[i]!);
        const [x2, y2] = toPx(polyline[i + 1]!);
        if (Math.hypot(x2 - x1, y2 - y1) < 1) continue;
        walls.push(
          createDocument('Wall', {
            c: [x1, y1, x2, y2],
            move: 'normal',
            sight: 'normal',
            light: 'normal',
            sound: 'normal',
            door: 'none',
          }),
        );
        wallCount++;
      }
    }
  }

  // 2. Terrain / object line-of-sight walls (`objects_line_of_sight`)
  if (Array.isArray(payload.objects_line_of_sight)) {
    for (const polyline of payload.objects_line_of_sight) {
      if (!Array.isArray(polyline) || polyline.length < 2) continue;
      for (let i = 0; i < polyline.length - 1; i++) {
        const [x1, y1] = toPx(polyline[i]!);
        const [x2, y2] = toPx(polyline[i + 1]!);
        if (Math.hypot(x2 - x1, y2 - y1) < 1) continue;
        walls.push(
          createDocument('Wall', {
            c: [x1, y1, x2, y2],
            move: 'normal',
            sight: 'limited',
            light: 'limited',
            sound: 'none',
            door: 'none',
          }),
        );
        objectWallCount++;
      }
    }
  }

  // 3. Portals -> Interactive doors (`portals`)
  if (Array.isArray(payload.portals)) {
    for (const portal of payload.portals) {
      if (!portal?.bounds || portal.bounds.length < 2) continue;
      const [x1, y1] = toPx(portal.bounds[0]);
      const [x2, y2] = toPx(portal.bounds[1]);
      if (Math.hypot(x2 - x1, y2 - y1) < 1) continue;
      walls.push(
        createDocument('Wall', {
          c: [x1, y1, x2, y2],
          move: 'normal',
          sight: 'normal',
          light: 'normal',
          sound: 'normal',
          door: 'door',
          ds: portal.closed === false ? 'open' : 'closed',
          flags: {
            uvtt: {
              freestanding: Boolean(portal.freestanding),
              rotation: portal.rotation ?? 0,
            },
          },
        }),
      );
      portalCount++;
    }
  }

  // 4. Dynamic Lights (`lights`)
  const lights: AmbientLightDocument[] = [];
  if (Array.isArray(payload.lights)) {
    for (const light of payload.lights) {
      if (!light?.position) continue;
      const [x, y] = toPx(light.position);
      const dim = Math.max(0, roundCoord((Number(light.range) || 0) * gridDistance));
      const bright = roundCoord(dim * 0.5);
      const rawIntensity = Number(light.intensity ?? 1);
      const alpha = roundCoord(
        clamp((Number.isFinite(rawIntensity) ? rawIntensity : 1) * 0.45, 0.1, 1),
      );
      const color = normalizeUvttColor(light.color);

      lights.push(
        createDocument('AmbientLight', {
          x,
          y,
          walls: light.shadows !== false,
          config: {
            dim,
            bright,
            alpha,
            color,
            animation: options.animateLights
              ? { type: 'torch', speed: 4, intensity: 3, reverse: false }
              : { type: 'none', speed: 5, intensity: 5, reverse: false },
          },
        }),
      );
    }
  }

  // 5. Decode embedded base64 map texture & persist to StorageAdapter if provided
  let imageAsset: UvttImportedImageAsset | null = null;
  let backgroundSrc = '';
  let backgroundHash: string | null = null;

  if (typeof payload.image === 'string' && payload.image.trim().length > 0) {
    const bytes = decodeBase64ToBytes(payload.image);
    if (bytes.byteLength > 0) {
      const mimeType = detectImageMimeType(bytes, payload.image);
      const hash = await sha256Hex(bytes);
      imageAsset = { bytes, hash, mimeType, size: bytes.byteLength };
      backgroundHash = hash;
      backgroundSrc = `asset://${hash}`;

      if (options.storage) {
        const ext = mimeType.split('/')[1] ?? 'png';
        await options.storage.putAsset(bytes, {
          hash,
          mimeType,
          filename: options.imageFilename ?? `${options.name ?? 'uvtt-map'}.${ext}`,
        });
      }
    }
  }

  const ambientHex = normalizeUvttColor(payload.environment?.ambient_light);
  const darkness = payload.environment?.ambient_light
    ? computeDarknessFromAmbientColor(ambientHex)
    : 0;

  const scene = createDocument('Scene', {
    name: options.name?.trim() || 'Импортированная карта (UVTT)',
    width,
    height,
    padding: 0.1,
    darkness,
    tokenVision: true,
    fogExploration: true,
    background: {
      src: backgroundSrc,
      assetHash: backgroundHash,
      color: '#1c1c1e',
    },
    grid: {
      type: 'square',
      size: ppg,
      distance: gridDistance,
      units: gridUnits,
    },
    walls,
    lights,
    flags: {
      uvtt: {
        format: payload.format ?? 0.3,
        bakedLighting: Boolean(payload.environment?.baked_lighting),
        ambientLight: ambientHex,
      },
    },
  });

  const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
  return {
    scene,
    imageAsset,
    stats: {
      wallCount,
      objectWallCount,
      portalCount,
      lightCount: lights.length,
      durationMs,
    },
    warnings,
  };
}

// Minimal valid 1x1 dark slate PNG (68 bytes) for deterministic demo & unit tests
const SAMPLE_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/**
 * Generates a realistic Universal VTT (`.dd2vtt`) dungeon payload with perimeter & room walls,
 * terrain pillars, interactive doors, warm/arcane light sources, ambient darkness, and an embedded PNG.
 */
export function createSampleUvttPayload(): UvttPayload {
  return {
    format: 0.3,
    resolution: {
      map_origin: { x: 0, y: 0 },
      map_size: { x: 20, y: 14 },
      pixels_per_grid: 70,
    },
    line_of_sight: [
      // Outer dungeon perimeter
      [
        { x: 1, y: 1 },
        { x: 19, y: 1 },
        { x: 19, y: 13 },
        { x: 1, y: 13 },
        { x: 1, y: 1 },
      ],
      // Left crypt dividing wall (with gap for door at y=6..7)
      [
        { x: 8, y: 1 },
        { x: 8, y: 6 },
      ],
      [
        { x: 8, y: 7 },
        { x: 8, y: 13 },
      ],
      // North sanctuary wall (with gap for archway at x=13..14)
      [
        { x: 8, y: 7 },
        { x: 13, y: 7 },
      ],
      [
        { x: 14, y: 7 },
        { x: 19, y: 7 },
      ],
    ],
    objects_line_of_sight: [
      // Stone pillars in the central hall
      [
        { x: 4, y: 4 },
        { x: 5, y: 4 },
        { x: 5, y: 5 },
        { x: 4, y: 5 },
        { x: 4, y: 4 },
      ],
      [
        { x: 12, y: 10 },
        { x: 13, y: 10 },
        { x: 13, y: 11 },
        { x: 12, y: 11 },
        { x: 12, y: 10 },
      ],
    ],
    portals: [
      {
        position: { x: 8, y: 6.5 },
        bounds: [
          { x: 8, y: 6 },
          { x: 8, y: 7 },
        ],
        rotation: 1.5708,
        closed: true,
        freestanding: false,
      },
      {
        position: { x: 13.5, y: 7 },
        bounds: [
          { x: 13, y: 7 },
          { x: 14, y: 7 },
        ],
        rotation: 0,
        closed: false,
        freestanding: false,
      },
    ],
    lights: [
      {
        position: { x: 3.5, y: 3.5 },
        range: 5,
        intensity: 1.2,
        color: 'ffffb050',
        shadows: true,
      },
      {
        position: { x: 11, y: 3.5 },
        range: 6,
        intensity: 1.4,
        color: 'ff6ab4ff',
        shadows: true,
      },
      {
        position: { x: 16, y: 10.5 },
        range: 5.5,
        intensity: 1.1,
        color: 'ffff9640',
        shadows: true,
      },
    ],
    environment: {
      baked_lighting: false,
      ambient_light: 'ff262634',
    },
    image: SAMPLE_1X1_PNG_BASE64,
  };
}
