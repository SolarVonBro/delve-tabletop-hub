import { Graphics } from 'pixi.js';
import { SCENE_WEATHER, type PerformanceProfile, type SceneDocument } from '@delve/shared';
import type { EvaluatedTileVisual, TileCoverTest, TileHoles } from '../levels/index.js';
import { clamp, type Bounds, type Point } from '../math/index.js';
import { pointInBox } from '../objects/objectGeometry.js';
import { PERFORMANCE_PRESET_CONFIGS } from '../preferences/index.js';
import type { RegionEngine } from '../regions/index.js';
import { pointInVisibilityPolygon } from '../vision/index.js';

export type WeatherPreset = SceneDocument['weather'];

export const WEATHER_PRESETS: readonly WeatherPreset[] = SCENE_WEATHER;

/** In a storm every so many particles is a wisp of haze. */
const HAZE_EVERY = 14;
const isHaze = (preset: WeatherPreset, index: number): boolean =>
  preset === 'fog' ||
  ((preset === 'rainStorm' || preset === 'blizzard') && index % HAZE_EVERY === 0);

export interface WeatherParticle {
  /** Normalized viewport position in [0, 1) so particles stay dense in any viewport at O(N) cost. */
  u: number;
  v: number;
  /** Depth/scale factor in [0.55, 1.35] for parallax & size variation. */
  scale: number;
  /** Phase offset in radians for sway / flicker / tumble. */
  phase: number;
  /** Angular rotation speed (leaves) or horizontal drift factor. */
  spin: number;
  /** Color variant index in [0, 2]. */
  variant: number;
}

export interface WeatherRenderContext {
  visibleBounds: Bounds;
  profile: PerformanceProfile;
  /** Returns true when weather particles at world `(x, y)` should be hidden (under a roof or suppressWeather region). */
  isPointSuppressed?: (point: Point) => boolean;
}

const LEAF_COLORS = [0xd17a34, 0xb84a27, 0xdca43b] as const;
const EMBER_COLORS = [0xffa94d, 0xff6b2b, 0xffd166] as const;

function deterministicHash(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 0xffffffff;
}

const isInHole = (point: Point, { circles, outlines }: TileHoles): boolean =>
  circles.some(({ x, y, radius }) => Math.hypot(point.x - x, point.y - y) <= radius) ||
  outlines.some((outline) => pointInVisibilityPolygon(point, outline));

/**
 * Whether no rain falls at a point of the map: in a `suppressWeather` region, or under a roof that stands
 * open there. On a closed roof it rains as everywhere.
 */
export function isPointUnderWeatherCover(
  point: Point,
  activeElevation: number,
  tiles: readonly EvaluatedTileVisual[],
  regions: Pick<RegionEngine, 'isWeatherSuppressedAt'> | null,
  covers: TileCoverTest = (at, tile) => pointInBox(at, tile),
): boolean {
  if (regions?.isWeatherSuppressedAt(point, activeElevation)) return true;
  return tiles.some(
    ({ tile, occluded, holes }) =>
      tile.restrictions.weather &&
      !tile.hidden &&
      tile.elevation >= activeElevation &&
      (occluded || (holes !== null && isInHole(point, holes))) &&
      covers(point, tile),
  );
}

/**
 * Lightweight single-draw-call PixiJS v8 Weather Layer Renderer (Layer 12: `weather`).
 *
 * Performance invariants:
 * - Renders ALL active particles into ONE batched `Graphics` geometry (zero textures, zero shader passes).
 * - Automatically disabled in `eco` performance profile (`weatherEnabled === false`) — releases its
 *   `OnDemandRenderScheduler` lease so idle GPU/CPU drops to 0%.
 * - Respects open roofs and `suppressWeather` Scene Regions per particle.
 */
export class WeatherLayerRenderer {
  public readonly view: Graphics;
  private preset: WeatherPreset = 'none';
  private intensity = 0.6;
  private elapsedSec = 0;
  private particles: WeatherParticle[] = [];
  private lastPoolCapacity = 0;
  private lastDrawnCount = 0;
  private lastSuppressedCount = 0;

  constructor() {
    this.view = new Graphics();
    this.view.label = 'delve-weather-layer';
    this.view.visible = false;
  }

  getPreset(): WeatherPreset {
    return this.preset;
  }

  getIntensity(): number {
    return this.intensity;
  }

  getLastStats(): { activeCount: number; drawnCount: number; suppressedCount: number } {
    return {
      activeCount: this.particles.length,
      drawnCount: this.lastDrawnCount,
      suppressedCount: this.lastSuppressedCount,
    };
  }

  /**
   * Returns true only when a weather preset is enabled AND allowed by the active PerformanceProfile.
   * `eco` profile strictly forces `weatherEnabled = false` (0% GPU/CPU overhead).
   */
  isActive(profile: PerformanceProfile): boolean {
    if (this.preset === 'none') return false;
    return PERFORMANCE_PRESET_CONFIGS[profile].weatherEnabled;
  }

  setConfig(preset: WeatherPreset, intensity = this.intensity): void {
    const nextIntensity = clamp(Number.isFinite(intensity) ? intensity : 0.6, 0.1, 1);
    const presetChanged = preset !== this.preset;
    this.preset = preset;
    this.intensity = nextIntensity;

    if (preset === 'none') {
      this.view.clear();
      this.view.visible = false;
      this.particles = [];
      this.lastPoolCapacity = 0;
      this.lastDrawnCount = 0;
      this.lastSuppressedCount = 0;
      return;
    }

    if (presetChanged) {
      this.elapsedSec = 0;
      this.lastPoolCapacity = 0;
    }
  }

  /**
   * Advances weather particle positions in normalized viewport space.
   * Called from `VttCanvasEngine.stepAnimations(deltaMs)`.
   */
  step(deltaMs: number, profile: PerformanceProfile): boolean {
    if (!this.isActive(profile)) {
      if (this.view.visible) {
        this.view.clear();
        this.view.visible = false;
      }
      return false;
    }

    const dt = clamp(deltaMs, 0, 120) / 1000;
    this.elapsedSec += dt;
    this.ensurePool(profile);

    const speedFactor = 0.75 + this.intensity * 0.5;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]!;
      switch (isHaze(this.preset, i) ? 'fog' : this.preset) {
        case 'rainStorm': {
          p.u -= dt * 0.72 * p.scale * speedFactor;
          p.v += dt * 2.1 * p.scale * speedFactor;
          break;
        }
        case 'blizzard': {
          const gust = Math.sin(this.elapsedSec * 2.3 + p.phase) * 0.18;
          p.u += dt * (0.95 + gust) * p.scale * speedFactor;
          p.v += dt * 0.42 * p.scale * speedFactor;
          break;
        }
        case 'rain': {
          p.u -= dt * 0.24 * p.scale * speedFactor;
          p.v += dt * 1.45 * p.scale * speedFactor;
          break;
        }
        case 'snow': {
          const drift = Math.sin(this.elapsedSec * 1.4 + p.phase) * 0.06;
          p.u += dt * (0.04 + drift) * p.scale;
          p.v += dt * 0.16 * p.scale * speedFactor;
          break;
        }
        case 'fog': {
          p.u += dt * 0.028 * p.scale * speedFactor;
          p.v += Math.sin(this.elapsedSec * 0.35 + p.phase) * dt * 0.008;
          break;
        }
        case 'leaves': {
          const gust = Math.sin(this.elapsedSec * 1.7 + p.phase) * 0.11;
          p.u += dt * (0.12 + gust) * p.scale * speedFactor;
          p.v += dt * 0.22 * p.scale * speedFactor;
          p.phase += dt * p.spin;
          break;
        }
        case 'embers': {
          const swirl = Math.cos(this.elapsedSec * 2.2 + p.phase) * 0.07;
          p.u += dt * (0.03 + swirl) * p.scale;
          p.v -= dt * 0.28 * p.scale * speedFactor;
          break;
        }
        case 'none':
          break;
      }

      // Seamless torus wrap inside [0, 1)
      if (p.u < 0) p.u += 1;
      else if (p.u >= 1) p.u -= 1;
      if (p.v < 0) p.v += 1;
      else if (p.v >= 1) p.v -= 1;
    }

    return true;
  }

  /**
   * Renders all visible weather particles for the current camera viewport into `this.view`.
   */
  render(ctx: WeatherRenderContext): void {
    const g = this.view;
    g.clear();

    if (!this.isActive(ctx.profile)) {
      g.visible = false;
      this.lastDrawnCount = 0;
      this.lastSuppressedCount = 0;
      return;
    }

    this.ensurePool(ctx.profile);
    g.visible = true;

    const bounds = ctx.visibleBounds;
    const width = Math.max(1, bounds.maxX - bounds.minX);
    const height = Math.max(1, bounds.maxY - bounds.minY);
    const scaleRef = Math.max(0.5, Math.min(2.5, Math.sqrt((width * height) / (1280 * 720))));
    const isSuppressed = ctx.isPointSuppressed;

    let drawn = 0;
    let suppressed = 0;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]!;
      const wx = bounds.minX + p.u * width;
      const wy = bounds.minY + p.v * height;

      if (isSuppressed && isSuppressed({ x: wx, y: wy })) {
        suppressed += 1;
        continue;
      }

      drawn += 1;
      const s = p.scale * scaleRef;

      switch (isHaze(this.preset, i) ? 'fog' : this.preset) {
        case 'rainStorm': {
          const len = (30 + 18 * this.intensity) * s;
          g.moveTo(wx, wy).lineTo(wx - len * 0.34, wy + len);
          g.stroke({
            color: p.variant === 0 ? 0xdbeaff : 0x8fb4e0,
            width: Math.max(1, 1.5 * s),
            alpha: clamp(0.3 + 0.36 * this.intensity, 0.2, 0.7),
          });
          break;
        }
        case 'blizzard': {
          const radius = (1.9 + 1.7 * this.intensity) * s;
          // Driven by the wind, a flake leaves a trace
          g.moveTo(wx, wy).lineTo(wx - radius * 5, wy - radius * 2.2);
          g.stroke({ color: 0xf0f6ff, width: radius, alpha: 0.22, cap: 'round' });
          g.circle(wx, wy, radius);
          g.fill({
            color: 0xf0f6ff,
            alpha: clamp(0.4 + 0.45 * p.scale * this.intensity, 0.25, 0.9),
          });
          break;
        }
        case 'rain': {
          const len = (18 + 14 * this.intensity) * s;
          const dx = -len * 0.22;
          const dy = len;
          g.moveTo(wx, wy).lineTo(wx + dx, wy + dy);
          g.stroke({
            color: p.variant === 0 ? 0xcfe4ff : 0x9ec5f0,
            width: Math.max(1, 1.3 * s),
            alpha: clamp(0.24 + 0.34 * this.intensity, 0.15, 0.65),
          });
          break;
        }
        case 'snow': {
          const radius = (2.1 + 1.8 * this.intensity) * s;
          g.circle(wx, wy, radius);
          g.fill({
            color: 0xf0f6ff,
            alpha: clamp(0.35 + 0.45 * p.scale * this.intensity, 0.2, 0.85),
          });
          break;
        }
        case 'fog': {
          const rx = (130 + 95 * this.intensity) * s;
          const ry = rx * 0.48;
          const pulse = 0.8 + 0.2 * Math.sin(this.elapsedSec * 0.6 + p.phase);
          g.ellipse(wx, wy, rx, ry);
          g.fill({
            color: p.variant === 0 ? 0xd4dde8 : 0xb8c5d6,
            alpha: clamp(0.05 + 0.08 * this.intensity * pulse, 0.03, 0.16),
          });
          break;
        }
        case 'leaves': {
          const size = (5.5 + 3.5 * this.intensity) * s;
          const cos = Math.cos(p.phase);
          const sin = Math.sin(p.phase);
          const halfL = size;
          const halfW = size * 0.48;
          g.poly([
            wx + halfL * cos,
            wy + halfL * sin,
            wx - halfW * sin,
            wy + halfW * cos,
            wx - halfL * cos,
            wy - halfL * sin,
            wx + halfW * sin,
            wy - halfW * cos,
          ]);
          g.fill({
            color: LEAF_COLORS[p.variant % LEAF_COLORS.length]!,
            alpha: clamp(0.55 + 0.3 * this.intensity, 0.35, 0.88),
          });
          break;
        }
        case 'embers': {
          const radius = (1.8 + 1.6 * this.intensity) * s;
          const flicker = 0.55 + 0.45 * Math.sin(this.elapsedSec * 6.5 + p.phase);
          // Outer soft glow halo
          g.circle(wx, wy, radius * 2.4);
          g.fill({
            color: 0xff6b2b,
            alpha: clamp(0.14 * flicker * this.intensity, 0.04, 0.24),
          });
          // Bright ember core
          g.circle(wx, wy, radius);
          g.fill({
            color: EMBER_COLORS[p.variant % EMBER_COLORS.length]!,
            alpha: clamp(0.55 + 0.4 * flicker, 0.4, 0.96),
          });
          break;
        }
        case 'none':
          break;
      }
    }

    this.lastDrawnCount = drawn;
    this.lastSuppressedCount = suppressed;
  }

  destroy(): void {
    this.particles = [];
    this.view.destroy();
  }

  private ensurePool(profile: PerformanceProfile): void {
    const desired = this.computeParticleCount(profile);
    if (desired === this.lastPoolCapacity && this.particles.length === desired) return;

    this.lastPoolCapacity = desired;
    const next: WeatherParticle[] = [];
    const presetSeedOffset = WEATHER_PRESETS.indexOf(this.preset) * 1009;

    for (let i = 0; i < desired; i++) {
      if (i < this.particles.length) {
        next.push(this.particles[i]!);
      } else {
        const base = presetSeedOffset + i * 37;
        next.push({
          u: deterministicHash(base + 1),
          v: deterministicHash(base + 2),
          scale: 0.6 + deterministicHash(base + 3) * 0.75,
          phase: deterministicHash(base + 4) * Math.PI * 2,
          spin: (deterministicHash(base + 5) - 0.5) * 4.2,
          variant: Math.floor(deterministicHash(base + 6) * 3) % 3,
        });
      }
    }
    this.particles = next;
  }

  private computeParticleCount(profile: PerformanceProfile): number {
    if (!this.isActive(profile)) return 0;
    const qualityScale = profile === 'ultra' ? 1.45 : 1.0;
    let base: number;
    switch (this.preset) {
      case 'rain':
        base = 110;
        break;
      case 'rainStorm':
        base = 210;
        break;
      case 'snow':
        base = 85;
        break;
      case 'blizzard':
        base = 190;
        break;
      case 'fog':
        base = 22;
        break;
      case 'leaves':
        base = 46;
        break;
      case 'embers':
        base = 64;
        break;
      default:
        return 0;
    }
    return Math.max(8, Math.round(base * (0.3 + 0.7 * this.intensity) * qualityScale));
  }
}
