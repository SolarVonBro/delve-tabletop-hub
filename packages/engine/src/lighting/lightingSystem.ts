import type {
  AmbientLightDocument,
  LightConfig,
  PerformanceProfile,
  TokenDocument,
} from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { clamp, type Bounds, type Point } from '../math/index.js';
import {
  pointInVisibilityPolygon,
  type ComputedLightPolygon,
  type IlluminatedPointState,
  type LightSourceInput,
} from '../vision/index.js';

export type DayNightPhase = 'night' | 'dawn' | 'day' | 'dusk';

export interface DayNightState {
  hourOfDay: number;
  /** 0 = bright noon daylight, 1 = pitch black midnight. */
  darknessLevel: number;
  ambientTintHex: string;
  phase: DayNightPhase;
}

export interface EvaluatedLightAnimation {
  alphaMultiplier: number;
  radiusMultiplier: number;
  hueShiftDeg: number;
  isAnimated: boolean;
}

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
  priority: number;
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
      animation: { type: 'torch', speed: 5, intensity: 5, reverse: false },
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
      animation: { type: 'torch', speed: 3, intensity: 2, reverse: false },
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

const SECONDS_PER_DAY = 86400;

/**
 * Smooth Day/Night cycle mapping in-game calendar seconds (`WorldDocument.worldTime`)
 * to global scene darkness [0..1] and atmospheric ambient tint.
 */
export function computeDayNightState(
  worldTimeSeconds: number,
  options: { maxNightDarkness?: number } = {},
): DayNightState {
  const maxNight = clamp(options.maxNightDarkness ?? 0.92, 0.2, 1);
  const modSec = ((worldTimeSeconds % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  const hour = modSec / 3600;

  // 05:00 -> 07:30 Dawn transition
  if (hour >= 5 && hour < 7.5) {
    const t = (hour - 5) / 2.5;
    const smooth = t * t * (3 - 2 * t);
    return {
      hourOfDay: hour,
      darknessLevel: clamp(maxNight * (1 - smooth), 0, 1),
      ambientTintHex: '#d99666',
      phase: 'dawn',
    };
  }
  // 07:30 -> 18:30 Full Day
  if (hour >= 7.5 && hour < 18.5) {
    return {
      hourOfDay: hour,
      darknessLevel: 0,
      ambientTintHex: '#ffffff',
      phase: 'day',
    };
  }
  // 18:30 -> 21:00 Dusk transition
  if (hour >= 18.5 && hour < 21) {
    const t = (hour - 18.5) / 2.5;
    const smooth = t * t * (3 - 2 * t);
    return {
      hourOfDay: hour,
      darknessLevel: clamp(maxNight * smooth, 0, 1),
      ambientTintHex: '#b8745c',
      phase: 'dusk',
    };
  }
  // 21:00 -> 05:00 Night
  return {
    hourOfDay: hour,
    darknessLevel: maxNight,
    ambientTintHex: '#2c3558',
    phase: 'night',
  };
}

/**
 * Evaluates all 23 Foundry-compatible procedural light animations at `timeMs`.
 * Strictly enforces `eco` invariant: returns static multipliers with `isAnimated: false` in eco!
 */
export function evaluateLightAnimation(
  animation: LightConfig['animation'],
  timeMs: number,
  profile: PerformanceProfile,
): EvaluatedLightAnimation {
  if (
    profile === 'eco' ||
    animation.type === 'none' ||
    animation.speed <= 0 ||
    animation.intensity <= 0
  ) {
    return { alphaMultiplier: 1, radiusMultiplier: 1, hueShiftDeg: 0, isAnimated: false };
  }

  const dir = animation.reverse ? -1 : 1;
  const t = (timeMs / 1000) * (animation.speed * 0.65) * dir;
  const amp = clamp(animation.intensity / 10, 0.05, 1);

  switch (animation.type) {
    case 'torch': {
      const flicker = Math.sin(t * 7.3) * 0.5 + Math.sin(t * 17.1) * 0.3 + Math.cos(t * 11.7) * 0.2;
      return {
        alphaMultiplier: clamp(1 + flicker * 0.14 * amp, 0.65, 1.25),
        radiusMultiplier: clamp(1 + flicker * 0.045 * amp, 0.9, 1.1),
        hueShiftDeg: flicker * 6 * amp,
        isAnimated: true,
      };
    }
    case 'pulse':
    case 'emanation':
    case 'dome': {
      const wave = Math.sin(t * 2.2);
      return {
        alphaMultiplier: clamp(1 + wave * 0.22 * amp, 0.55, 1.25),
        radiusMultiplier: clamp(1 + wave * 0.06 * amp, 0.88, 1.12),
        hueShiftDeg: 0,
        isAnimated: true,
      };
    }
    case 'chroma':
    case 'rainbowswirl':
    case 'radialrainbow': {
      return {
        alphaMultiplier: 1,
        radiusMultiplier: 1,
        hueShiftDeg: (((t * 45) % 360) + 360) % 360,
        isAnimated: true,
      };
    }
    case 'wave':
    case 'witchwave':
    case 'fog':
    case 'smokepatch':
    case 'roiling': {
      const w = Math.sin(t * 1.8) * 0.65 + Math.cos(t * 3.1) * 0.35;
      return {
        alphaMultiplier: clamp(1 + w * 0.18 * amp, 0.6, 1.2),
        radiusMultiplier: clamp(1 + w * 0.05 * amp, 0.9, 1.1),
        hueShiftDeg: 0,
        isAnimated: true,
      };
    }
    case 'energy':
    case 'siren':
    case 'revolving': {
      const sharp = Math.sin(t * 6.0);
      return {
        alphaMultiplier: clamp(1 + sharp * 0.3 * amp, 0.45, 1.35),
        radiusMultiplier: clamp(1 + Math.abs(sharp) * 0.05 * amp, 0.95, 1.12),
        hueShiftDeg: animation.type === 'siren' ? (sharp > 0 ? 180 : 0) : 0,
        isAnimated: true,
      };
    }
    case 'ghost':
    case 'fairy':
    case 'starlight':
    case 'sunburst':
    case 'hexa':
    case 'grid':
    case 'hole':
    case 'vortex': {
      const shimmer = Math.sin(t * 3.4) * Math.cos(t * 2.1);
      return {
        alphaMultiplier: clamp(1 + shimmer * 0.2 * amp, 0.6, 1.2),
        radiusMultiplier: clamp(1 + shimmer * 0.03 * amp, 0.92, 1.08),
        hueShiftDeg: animation.type === 'fairy' ? shimmer * 20 * amp : 0,
        isAnimated: true,
      };
    }
  }
}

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
  globalDarkness: number,
  isGm = true,
): ResolvedLightSource[] {
  const out: ResolvedLightSource[] = [];

  for (const light of sceneLights) {
    if (light.hidden) continue;
    if (globalDarkness < light.config.darkness.min || globalDarkness > light.config.darkness.max) {
      continue;
    }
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
    if (globalDarkness < cfg.darkness.min || globalDarkness > cfg.darkness.max) {
      continue;
    }
    const dimPx = unitsToPx(cfg.dim, grid);
    const brightPx = unitsToPx(cfg.bright, grid);
    const radius = Math.max(dimPx, brightPx);
    if (radius <= 0) continue;

    const cx = token.x + token.width * grid.size * 0.5;
    const cy = token.y + token.height * grid.size * 0.5;

    out.push({
      id: `token-light:${token.id}`,
      sourceKind: 'token',
      tokenId: token.id,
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

  // Sort by priority ascending (higher priority draws on top), darkness sources ordered by rank
  out.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.darknessRank - b.darknessRank;
  });

  return out;
}

export function hasAnyAnimatedLight(
  sources: readonly ResolvedLightSource[],
  profile: PerformanceProfile,
  visibleBounds?: Bounds,
): boolean {
  if (profile === 'eco') return false;
  return sources.some((s) => {
    if (s.animation.type === 'none' || s.animation.speed <= 0 || s.animation.intensity <= 0) {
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

/**
 * Evaluates illumination and True Darkness rank at any world point against computed light polygons.
 * Enforces PF2e / Foundry V12/V13 darkness rank hierarchy:
 * - A True Darkness source of rank R suppresses all regular light of rank <= R (when priority >=).
 * - Higher-rank magical light (rank > R) pierces lower-rank True Darkness!
 */
export function evaluatePointIllumination(
  point: Point,
  elevation: number,
  sources: readonly ResolvedLightSource[],
  polygonsById: ReadonlyMap<string, ComputedLightPolygon>,
  globalDarkness: number,
  globalLightEnabled: boolean,
): IlluminatedPointState {
  let highestDarknessRank = -1;
  let highestDarknessPriority = -Infinity;
  let inDarknessSource = false;

  let bestLightLevel = globalLightEnabled
    ? clamp(1 - globalDarkness, 0, 1)
    : clamp(1 - globalDarkness * 1.4, 0, 1);
  let highestLightRank = -1;
  let highestLightPriority = -Infinity;

  for (const src of sources) {
    if (Math.abs(src.elevation - elevation) > 15) continue;
    const poly = polygonsById.get(src.id);
    if (!poly) continue;

    // Fast AABB + radius reject before point-in-polygon
    if (
      point.x < poly.bounds.minX ||
      point.x > poly.bounds.maxX ||
      point.y < poly.bounds.minY ||
      point.y > poly.bounds.maxY
    ) {
      continue;
    }
    const dist = Math.hypot(point.x - src.x, point.y - src.y);
    if (dist > src.radius + 1) continue;
    if (!pointInVisibilityPolygon(point, poly.polygon)) continue;

    if (src.negative) {
      inDarknessSource = true;
      if (
        src.darknessRank > highestDarknessRank ||
        (src.darknessRank === highestDarknessRank && src.priority >= highestDarknessPriority)
      ) {
        highestDarknessRank = src.darknessRank;
        highestDarknessPriority = src.priority;
      }
    } else {
      const level = dist <= src.brightPx ? 1.0 : 0.5;
      if (
        src.darknessRank > highestLightRank ||
        (src.darknessRank === highestLightRank && src.priority > highestLightPriority) ||
        (src.darknessRank === highestLightRank && level > bestLightLevel)
      ) {
        bestLightLevel = Math.max(bestLightLevel, level);
        highestLightRank = src.darknessRank;
        highestLightPriority = src.priority;
      }
    }
  }

  if (inDarknessSource) {
    const lightOverpowersDarkness =
      highestLightRank > highestDarknessRank ||
      (highestLightRank === highestDarknessRank && highestLightPriority > highestDarknessPriority);
    if (!lightOverpowersDarkness) {
      return {
        lightLevel: 0,
        darknessRank: Math.max(0, highestDarknessRank),
        inDarknessSource: true,
      };
    }
  }

  return {
    lightLevel: bestLightLevel,
    darknessRank: 0,
    inDarknessSource: false,
  };
}
