import type {
  AmbientLightDocument,
  LightConfig,
  PerformanceProfile,
  TokenDocument,
} from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { clamp, type Bounds, type Point } from '../math/index.js';
import { shinesAt } from './ambience.js';
import {
  compareStrength,
  overpowers,
  pointInVisibilityPolygon,
  tokenRadius,
  type ComputedLightPolygon,
  type IlluminatedPointState,
  type LightSourceInput,
} from '../vision/index.js';

export interface ResolvedLightSource extends LightSourceInput {
  sourceKind: 'ambient' | 'token';
  tokenId?: string;
  dimPx: number;
  brightPx: number;
  color: string;
  alpha: number;
  attenuation: number;
  luminosity: number;
  saturation: number;
  contrast: number;
  shadows: number;
  /** Foundry coloration technique, 0..10. */
  coloration: number;
  /** Light "provides vision": everybody sees the area it lights. */
  vision: boolean;
  animation: LightConfig['animation'];
}

export interface TokenLightPreset {
  /** Its name is `CanvasLabels.lightPresets[id]`. */
  id: string;
  config: Partial<LightConfig>;
}

export const TOKEN_LIGHT_PRESETS: Readonly<Record<string, TokenLightPreset>> = {
  none: {
    id: 'none',
    config: { bright: 0, dim: 0, negative: false, darknessRank: 0 },
  },
  torch: {
    id: 'torch',
    config: {
      bright: 20,
      dim: 40,
      angle: 360,
      color: '#ff9d47',
      alpha: 0.55,
      negative: false,
      darknessRank: 0,
      animation: { type: 'flame', speed: 5, intensity: 5, reverse: false },
    },
  },
  spellLight: {
    id: 'spellLight',
    config: {
      bright: 20,
      dim: 40,
      angle: 360,
      color: '#e8f1ff',
      alpha: 0.5,
      negative: false,
      darknessRank: 1,
      animation: { type: 'pulse', speed: 3, intensity: 3, reverse: false },
    },
  },
  lanternBullseye: {
    id: 'lanternBullseye',
    config: {
      bright: 60,
      dim: 120,
      angle: 60,
      color: '#ffd580',
      alpha: 0.6,
      negative: false,
      darknessRank: 0,
      animation: { type: 'flame', speed: 3, intensity: 2, reverse: false },
    },
  },
  darknessRank2: {
    id: 'darknessRank2',
    config: {
      bright: 20,
      dim: 20,
      angle: 360,
      color: '#08060f',
      alpha: 0.95,
      negative: true,
      darknessRank: 2,
      animation: { type: 'roiling', speed: 4, intensity: 4, reverse: false },
    },
  },
  darknessRank4: {
    id: 'darknessRank4',
    config: {
      bright: 20,
      dim: 20,
      angle: 360,
      color: '#05040a',
      alpha: 1,
      negative: true,
      darknessRank: 4,
      animation: { type: 'hole', speed: 4, intensity: 5, reverse: false },
    },
  },
};

function unitsToPx(units: number, grid: GridConfig): number {
  if (units <= 0) return 0;
  return (units / Math.max(0.1, grid.distance)) * grid.size;
}

/**
 * Collects all active scene AmbientLights AND token-attached lights active at the current
 * global darkness level, converting game units (ft/m) to pixel radii.
 */
export function collectActiveLightSources(
  sceneLights: readonly AmbientLightDocument[],
  tokens: readonly TokenDocument[],
  grid: GridConfig,
  /** Darkness of the scene at a place: regions make it lighter or darker. */
  darknessAt: (point: Point, elevation: number) => number,
  isGm = true,
): ResolvedLightSource[] {
  const out: ResolvedLightSource[] = [];

  for (const light of sceneLights) {
    if (light.hidden) continue;
    if (!shinesAt(light.config.darkness, darknessAt(light, light.elevation))) continue;
    const dimPx = unitsToPx(light.config.dim, grid);
    const brightPx = unitsToPx(light.config.bright, grid);
    const radius = Math.max(dimPx, brightPx);
    if (radius <= 0) continue;

    out.push({
      id: light.id,
      sourceKind: 'ambient',
      x: light.x,
      y: light.y,
      elevation: light.elevation,
      radius,
      brightRadius: brightPx,
      dimPx,
      brightPx,
      angle: light.config.angle,
      rotation: light.rotation,
      walls: light.walls,
      negative: light.config.negative,
      darknessRank: light.config.darknessRank,
      hidden: light.hidden,
      isStatic: true,
      color: light.config.color ?? (light.config.negative ? '#05040a' : '#ffcf86'),
      alpha: light.config.alpha,
      attenuation: light.config.attenuation,
      luminosity: light.config.luminosity,
      saturation: light.config.saturation,
      contrast: light.config.contrast,
      shadows: light.config.shadows,
      coloration: light.config.coloration,
      priority: light.config.priority,
      vision: light.vision || light.config.vision,
      animation: light.config.animation,
    });
  }

  for (const token of tokens) {
    if (!isGm && token.hidden) continue;
    const cfg = token.light;
    const dimPx = unitsToPx(cfg.dim, grid);
    const brightPx = unitsToPx(cfg.bright, grid);
    const radius = Math.max(dimPx, brightPx);
    if (radius <= 0) continue;

    const cx = token.x + token.width * grid.size * 0.5;
    const cy = token.y + token.height * grid.size * 0.5;
    if (!shinesAt(cfg.darkness, darknessAt({ x: cx, y: cy }, token.elevation))) continue;

    out.push({
      id: `token-light:${token.id}`,
      sourceKind: 'token',
      tokenId: token.id,
      externalRadius: tokenRadius(token, grid.size),
      x: cx,
      y: cy,
      elevation: token.elevation,
      radius,
      brightRadius: brightPx,
      dimPx,
      brightPx,
      angle: cfg.angle,
      rotation: token.rotation,
      walls: cfg.walls,
      negative: cfg.negative,
      darknessRank: cfg.darknessRank,
      hidden: false,
      isStatic: false,
      color: cfg.color ?? (cfg.negative ? '#05040a' : '#ffcf86'),
      alpha: cfg.alpha,
      attenuation: cfg.attenuation,
      luminosity: cfg.luminosity,
      saturation: cfg.saturation,
      contrast: cfg.contrast,
      shadows: cfg.shadows,
      coloration: cfg.coloration,
      priority: cfg.priority,
      vision: cfg.vision,
      animation: cfg.animation,
    });
  }

  // The stronger ones are drawn on top; of equals darkness
  return out.sort((a, b) => compareStrength(a, b) || Number(a.negative) - Number(b.negative));
}

/** How loud the bass, the middle and the treble of what plays now are (0..1). */
export interface SoundLevels {
  readonly low: number;
  readonly mid: number;
  readonly high: number;
}

/**
 * The next step of a light that beats with the sound (`animateSoundPulse` of Foundry v13). Its intensity
 * says what it listens to, from the bass (0) through the middle (5) to the treble (10), and its speed how
 * soon it follows.
 */
export function stepSoundPulse(
  previous: number,
  { low, mid, high }: SoundLevels,
  { speed, intensity, reverse }: ResolvedLightSource['animation'],
  deltaSec: number,
): number {
  const at = clamp(intensity, 0, 10) / 5;
  const heard = at <= 1 ? low + (mid - low) * at : mid + (high - mid) * (at - 1);
  const target = reverse ? 1 - heard : heard;
  return previous + (target - previous) * (1 - Math.exp(-deltaSec * (2 + speed * 2.5)));
}

export function hasAnyAnimatedLight(
  sources: readonly ResolvedLightSource[],
  profile: PerformanceProfile,
  visibleBounds?: Bounds,
  /** Something plays that lights can beat with. */
  sounding = false,
): boolean {
  if (profile === 'eco') return false;
  return sources.some((s) => {
    if (s.animation.type === 'reactivepulse') {
      if (!sounding) return false;
    } else if (
      s.animation.type === 'none' ||
      s.animation.speed <= 0 ||
      s.animation.intensity <= 0
    ) {
      return false;
    }
    if (!visibleBounds) return true;
    return !(
      s.x + s.radius < visibleBounds.minX ||
      s.x - s.radius > visibleBounds.maxX ||
      s.y + s.radius < visibleBounds.minY ||
      s.y - s.radius > visibleBounds.maxY
    );
  });
}

/** The light at a point of the scene, and the darkness that covers it. */
export function evaluatePointIllumination(
  point: Point,
  elevation: number,
  sources: readonly ResolvedLightSource[],
  polygonsById: ReadonlyMap<string, ComputedLightPolygon>,
  /** Light everywhere in the scene (`ambientLightLevel`). */
  ambientLevel: number,
): IlluminatedPointState {
  const covers = (src: ResolvedLightSource): boolean => {
    if (Math.abs(src.elevation - elevation) > 15) return false;
    const poly = polygonsById.get(src.id);
    if (!poly) return false;
    const { minX, minY, maxX, maxY } = poly.bounds;
    if (point.x < minX || point.x > maxX || point.y < minY || point.y > maxY) return false;
    return (
      Math.hypot(point.x - src.x, point.y - src.y) <= src.radius + 1 &&
      pointInVisibilityPolygon(point, poly.polygon)
    );
  };
  const covering = sources.filter(covers);
  // They come sorted by strength
  const darkness = covering.filter((src) => src.negative).at(-1);
  const levels = covering
    .filter((src) => !src.negative && (!darkness || overpowers(src, darkness)))
    .map((src) => (Math.hypot(point.x - src.x, point.y - src.y) <= src.brightPx ? 1 : 0.5));
  if (darkness && levels.length === 0) {
    return { lightLevel: 0, darknessRank: darkness.darknessRank, inDarknessSource: true };
  }
  return {
    lightLevel: Math.max(darkness ? 0 : ambientLevel, ...levels),
    darknessRank: 0,
    inDarknessSource: false,
  };
}
