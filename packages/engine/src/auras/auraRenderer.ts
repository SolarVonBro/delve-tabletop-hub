import { Graphics } from 'pixi.js';
import type { PerformanceProfile } from '@delve/shared';
import { boundsIntersectsRect, parseHexColor, type Bounds } from '../math/index.js';
import type { EvaluatedAura } from './auraManager.js';

/**
 * PixiJS v8 Aura Layer Renderer (Layer 5 `auras`).
 * Renders translucent aura fills + styled borders (`solid`, `dashed`, `runes`, `pulse`)
 * with viewport culling and eco-profile optimization.
 */
export class AuraLayerRenderer {
  public readonly graphics: Graphics;

  constructor() {
    this.graphics = new Graphics();
    this.graphics.label = 'delve-auras-graphics';
  }

  sync(
    auras: readonly EvaluatedAura[],
    visibleBounds: Bounds,
    nowMs: number,
    profile: PerformanceProfile,
  ): void {
    const g = this.graphics;
    g.clear();

    for (const item of auras) {
      if (!item.visibleToViewer) continue;

      const r = item.radiusPx;
      const boundsRect = {
        x: item.centerX - r,
        y: item.centerY - r,
        width: r * 2,
        height: r * 2,
      };
      if (!boundsIntersectsRect(visibleBounds, boundsRect)) continue;

      const color = parseHexColor(item.aura.color, 0xc9b07a);
      const baseAlpha = item.aura.opacity;
      const isPulse = item.aura.borderStyle === 'pulse' && profile !== 'eco';
      const pulseFactor = isPulse ? 0.8 + 0.2 * Math.sin(nowMs * 0.004) : 1;

      // Translucent radial fill
      g.circle(item.centerX, item.centerY, r);
      g.fill({ color, alpha: baseAlpha * 0.65 * pulseFactor });

      if (item.aura.borderStyle === 'dashed') {
        const segments = Math.max(16, Math.min(48, Math.round(r / 8)));
        const step = (Math.PI * 2) / segments;
        for (let i = 0; i < segments; i++) {
          const a0 = i * step;
          const a1 = a0 + step * 0.58;
          g.moveTo(item.centerX + Math.cos(a0) * r, item.centerY + Math.sin(a0) * r);
          g.lineTo(item.centerX + Math.cos(a1) * r, item.centerY + Math.sin(a1) * r);
        }
        g.stroke({ color, width: 2.2, alpha: Math.min(1, baseAlpha + 0.55) });
      } else if (item.aura.borderStyle === 'runes') {
        g.circle(item.centerX, item.centerY, r);
        g.stroke({ color, width: 2, alpha: Math.min(1, baseAlpha + 0.5) });
        g.circle(item.centerX, item.centerY, r * 0.94);
        g.stroke({ color, width: 1, alpha: Math.min(1, baseAlpha + 0.3) });

        const glyphCount = profile === 'eco' ? 8 : 16;
        const rot = profile === 'eco' ? 0 : (nowMs * 0.00025) % (Math.PI * 2);
        for (let i = 0; i < glyphCount; i++) {
          const ang = rot + (i * Math.PI * 2) / glyphCount;
          const x1 = item.centerX + Math.cos(ang) * (r * 0.94);
          const y1 = item.centerY + Math.sin(ang) * (r * 0.94);
          const x2 = item.centerX + Math.cos(ang) * r;
          const y2 = item.centerY + Math.sin(ang) * r;
          g.moveTo(x1, y1);
          g.lineTo(x2, y2);
        }
        g.stroke({ color, width: 1.8, alpha: Math.min(1, baseAlpha + 0.6) });
      } else {
        // `solid` or `pulse`
        g.circle(item.centerX, item.centerY, r);
        g.stroke({
          color,
          width: isPulse ? 2.8 * pulseFactor : 2.2,
          alpha: Math.min(1, (baseAlpha + 0.55) * pulseFactor),
        });
      }
    }
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
