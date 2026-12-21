import { Container, Graphics } from 'pixi.js';
import type { AmbientLightDocument, PerformanceProfile } from '@delve/shared';
import { clamp, parseHexColor, type Bounds, type Point } from '../math/index.js';
import type { ComputedLightPolygon } from '../vision/index.js';
import {
  evaluateLightAnimation,
  type DayNightState,
  type ResolvedLightSource,
} from './lightingSystem.js';

export interface LightingRenderInput {
  sceneWidth: number;
  sceneHeight: number;
  visibleBounds: Bounds;
  globalDarkness: number;
  globalLightEnabled: boolean;
  dayNight?: DayNightState;
  sources: readonly ResolvedLightSource[];
  ambientLights?: readonly AmbientLightDocument[];
  selectedLightId?: string | null;
  showLightControls?: boolean;
  zoomIndependentScale?: number;
  polygonsById: ReadonlyMap<string, ComputedLightPolygon>;
  profile: PerformanceProfile;
  timeMs: number;
  isGm: boolean;
}

/**
 * PixiJS v8 Dynamic Lighting & True Darkness Layer Renderer.
 * Strictly honors PerformanceProfile:
 * - 'ultra' / 'balanced': layered soft bright/dim polygons + subtle animated flicker + atmospheric day/night tint.
 * - 'eco': crisp single-pass flat light/darkness polygons, zero blur passes, static intensity!
 */
export class LightingLayerRenderer {
  public readonly view: Container;
  private readonly ambientOverlay: Graphics;
  private readonly lightsGraphics: Graphics;
  private readonly darknessGraphics: Graphics;
  private readonly lightIconsGraphics: Graphics;

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-lighting-layer';

    this.ambientOverlay = new Graphics();
    this.lightsGraphics = new Graphics();
    this.darknessGraphics = new Graphics();
    this.lightIconsGraphics = new Graphics();

    this.view.addChild(
      this.ambientOverlay,
      this.lightsGraphics,
      this.darknessGraphics,
      this.lightIconsGraphics,
    );
  }

  hitTestLight(
    lights: readonly AmbientLightDocument[],
    worldPoint: Point,
    options: { isGm: boolean; zoomIndependentScale: number },
  ): AmbientLightDocument | null {
    if (!options.isGm) return null;
    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    const radius = 16 * scale;
    for (let i = lights.length - 1; i >= 0; i--) {
      const light = lights[i]!;
      if (Math.hypot(worldPoint.x - light.x, worldPoint.y - light.y) <= radius) {
        return light;
      }
    }
    return null;
  }

  render(input: LightingRenderInput): void {
    this.ambientOverlay.clear();
    this.lightsGraphics.clear();
    this.darknessGraphics.clear();
    this.lightIconsGraphics.clear();

    const effectiveDarkness = input.globalLightEnabled
      ? clamp(input.globalDarkness * 0.45, 0, 0.75)
      : clamp(input.globalDarkness, 0, 0.92);

    // 1. Global Darkness / Day-Night atmosphere overlay across visible scene area
    const minX = Math.max(0, input.visibleBounds.minX);
    const minY = Math.max(0, input.visibleBounds.minY);
    const maxX = Math.min(input.sceneWidth, input.visibleBounds.maxX);
    const maxY = Math.min(input.sceneHeight, input.visibleBounds.maxY);

    if (effectiveDarkness > 0.01 && maxX > minX && maxY > minY) {
      const tint =
        input.profile !== 'eco' && input.dayNight
          ? parseHexColor(input.dayNight.ambientTintHex, 0x101322)
          : 0x0b0c12;
      const overlayAlpha = input.isGm ? effectiveDarkness * 0.55 : effectiveDarkness * 0.78;
      this.ambientOverlay.rect(minX, minY, maxX - minX, maxY - minY);
      this.ambientOverlay.fill({ color: tint, alpha: overlayAlpha });
    }

    // 2. Render dynamic light polygons and True Darkness polygons in priority order
    const isEco = input.profile === 'eco';
    const useMultiPassSoft = input.profile === 'ultra';

    for (const src of input.sources) {
      const computed = input.polygonsById.get(src.id);
      if (!computed || computed.polygon.length < 6) continue;

      // Viewport culling for lights outside camera view
      if (
        computed.bounds.maxX < input.visibleBounds.minX ||
        computed.bounds.minX > input.visibleBounds.maxX ||
        computed.bounds.maxY < input.visibleBounds.minY ||
        computed.bounds.minY > input.visibleBounds.maxY
      ) {
        continue;
      }

      const anim = evaluateLightAnimation(src.animation, input.timeMs, input.profile);
      const pts = Array.from(computed.polygon);

      if (src.negative) {
        // True Darkness Source: mechanically covers lights & terrain with deep magical darkness
        const darkAlpha = clamp(
          (input.isGm ? 0.76 : 0.96) * src.alpha * anim.alphaMultiplier,
          0.35,
          0.98,
        );
        this.darknessGraphics.poly(pts, true);
        this.darknessGraphics.fill({ color: parseHexColor(src.color, 0x05040a), alpha: darkAlpha });
        if (!isEco) {
          this.darknessGraphics.poly(pts, true);
          this.darknessGraphics.stroke({ color: 0x5d3fd3, width: 2, alpha: 0.35 });
        }
      } else {
        const color = parseHexColor(src.color, 0xffcf86);
        const baseAlpha = clamp(src.alpha * anim.alphaMultiplier * 0.45, 0.08, 0.7);

        if (isEco) {
          // Crisp single polygon pass in Eco mode (no blur, minimal fillrate)
          this.lightsGraphics.poly(pts, true);
          this.lightsGraphics.fill({ color, alpha: baseAlpha });
        } else {
          // Dim outer illumination polygon
          this.lightsGraphics.poly(pts, true);
          this.lightsGraphics.fill({ color, alpha: baseAlpha * 0.55 });

          // Bright inner core clipped inside light radius
          if (src.brightPx > 0) {
            const brightRatio = clamp(
              (src.brightPx / Math.max(1, src.radius)) * anim.radiusMultiplier,
              0.1,
              1,
            );
            const scaledBright = scalePolygonAroundOrigin(
              computed.polygon,
              src.x,
              src.y,
              brightRatio,
            );
            this.lightsGraphics.poly(scaledBright, true);
            this.lightsGraphics.fill({ color, alpha: baseAlpha * 0.75 });
          }

          if (useMultiPassSoft) {
            // Subtle warm inner halo for Ultra profile
            const corePoly = scalePolygonAroundOrigin(computed.polygon, src.x, src.y, 0.35);
            this.lightsGraphics.poly(corePoly, true);
            this.lightsGraphics.fill({ color: 0xfff5dc, alpha: baseAlpha * 0.35 });
          }
        }
      }

      // Subtle GM bulb indicator for ambient lights strictly when editing the lighting layer
      if (
        input.isGm &&
        input.showLightControls &&
        src.sourceKind === 'ambient' &&
        !input.ambientLights
      ) {
        this.lightIconsGraphics.circle(src.x, src.y, 7);
        this.lightIconsGraphics.fill({
          color: src.negative ? 0x5d3fd3 : parseHexColor(src.color, 0xc9b07a),
          alpha: 0.85,
        });
        this.lightIconsGraphics.stroke({ color: 0x1c1c1e, width: 2, alpha: 0.9 });
      }
    }

    // 3. Interactive GM light & darkness control pins — rendered STRICTLY on the Lighting layer
    if (
      input.isGm &&
      input.showLightControls &&
      input.ambientLights &&
      input.ambientLights.length > 0
    ) {
      const scale = clamp(input.zoomIndependentScale ?? 1, 0.5, 2.5);
      for (const light of input.ambientLights) {
        const selected = light.id === input.selectedLightId;
        const r = (selected ? 12 : 10) * scale;
        const color = light.config.negative
          ? 0x7c5ce6
          : parseHexColor(light.config.color, 0xc9b07a);
        const computed = input.polygonsById.get(light.id);
        if (selected && computed) {
          const dimR = Math.max(0, computed.radius);
          if (dimR > 0) {
            this.lightIconsGraphics.circle(light.x, light.y, dimR);
            this.lightIconsGraphics.stroke({ color, width: 1.5 * scale, alpha: 0.55 });
          }
        }
        this.lightIconsGraphics.circle(light.x, light.y, r);
        this.lightIconsGraphics.fill({
          color: 0x1c1c1e,
          alpha: light.hidden ? 0.45 : 0.92,
        });
        this.lightIconsGraphics.stroke({
          color: selected ? 0xffffff : color,
          width: (selected ? 3 : 2) * scale,
          alpha: light.hidden ? 0.55 : 0.95,
        });
        this.lightIconsGraphics.circle(light.x, light.y, r * 0.46);
        this.lightIconsGraphics.fill({ color, alpha: light.hidden ? 0.5 : 0.95 });
      }
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}

function scalePolygonAroundOrigin(
  poly: Float32Array,
  ox: number,
  oy: number,
  factor: number,
): number[] {
  const out = new Array<number>(poly.length);
  for (let i = 0; i < poly.length; i += 2) {
    out[i] = ox + (poly[i]! - ox) * factor;
    out[i + 1] = oy + (poly[i + 1]! - oy) * factor;
  }
  return out;
}
