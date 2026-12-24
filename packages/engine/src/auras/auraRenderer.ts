import { Container, Graphics, Text } from 'pixi.js';
import type { PerformanceProfile } from '@delve/shared';
import { boundsIntersectsRect, clamp, parseHexColor, type Bounds } from '../math/index.js';
import type { EvaluatedAura } from './auraManager.js';

/**
 * PixiJS v8 Aura Layer Renderer (Layer 5 `auras`, matching `foundryvtt/pf2e` `AuraRenderer`):
 * - PF2e square-grid emanation highlights (`EffectAreaSquare`) clipped by 5-point line-of-effect
 * - Crisp circle border (`solid`, `dashed`, `runes`, `pulse` — static in `eco`)
 * - Top perimeter marker dot + numeric radius label (`15 фт`)
 * - Viewport culling & pooled Text nodes (zero idle allocations / zero idle GPU cost)
 */
export class AuraLayerRenderer {
  public readonly graphics: Container;
  private readonly gfx: Graphics;
  private readonly labelPool: Text[] = [];

  constructor() {
    this.graphics = new Container();
    this.graphics.label = 'delve-auras-container';
    this.gfx = new Graphics();
    this.gfx.label = 'delve-auras-graphics';
    this.graphics.addChild(this.gfx);
  }

  sync(
    auras: readonly EvaluatedAura[],
    visibleBounds: Bounds,
    nowMs: number,
    profile: PerformanceProfile,
    zoomIndependentScale = 1,
  ): void {
    const g = this.gfx;
    g.clear();
    let usedLabels = 0;
    const uiScale = clamp(zoomIndependentScale, 0.55, 2.0);

    for (const item of auras) {
      if (!item.visibleToViewer) continue;

      const r = item.radiusPx;
      const boundsRect = {
        x: item.centerX - r - 64,
        y: item.centerY - r - 64,
        width: r * 2 + 128,
        height: r * 2 + 128,
      };
      if (!boundsIntersectsRect(visibleBounds, boundsRect)) continue;

      const color = parseHexColor(item.aura.color, 0xc9b07a);
      const baseAlpha = item.aura.opacity;
      const isPulse = item.aura.borderStyle === 'pulse' && profile !== 'eco';
      const pulseFactor = isPulse ? 0.8 + 0.2 * Math.sin(nowMs * 0.004) : 1;

      // 1. PF2e square-grid emanation highlights (when on square grid) OR smooth radial fill
      if (item.squares.length > 0) {
        for (const sq of item.squares) {
          g.rect(sq.x + 1, sq.y + 1, sq.size - 2, sq.size - 2);
        }
        g.fill({ color, alpha: clamp(baseAlpha * 0.55 * pulseFactor, 0.06, 0.35) });
        for (const sq of item.squares) {
          g.rect(sq.x + 1, sq.y + 1, sq.size - 2, sq.size - 2);
        }
        g.stroke({ color, width: 1, alpha: clamp(baseAlpha * 0.85, 0.14, 0.45) });
      } else {
        g.circle(item.centerX, item.centerY, r);
        g.fill({ color, alpha: baseAlpha * 0.65 * pulseFactor });
      }

      // 2. Circle perimeter border
      if (item.aura.borderStyle === 'dashed') {
        const segments = Math.max(16, Math.min(48, Math.round(r / 8)));
        const step = (Math.PI * 2) / segments;
        for (let i = 0; i < segments; i++) {
          const a0 = i * step;
          const a1 = a0 + step * 0.58;
          g.moveTo(item.centerX + Math.cos(a0) * r, item.centerY + Math.sin(a0) * r);
          g.lineTo(item.centerX + Math.cos(a1) * r, item.centerY + Math.sin(a1) * r);
        }
        g.stroke({ color, width: 2.5, alpha: Math.min(1, baseAlpha + 0.55) });
      } else if (item.aura.borderStyle === 'runes') {
        g.circle(item.centerX, item.centerY, r);
        g.stroke({ color, width: 2.2, alpha: Math.min(1, baseAlpha + 0.5) });
        g.circle(item.centerX, item.centerY, r * 0.94);
        g.stroke({ color, width: 1, alpha: Math.min(1, baseAlpha + 0.3) });

        const glyphCount = profile === 'eco' ? 8 : 16;
        for (let i = 0; i < glyphCount; i++) {
          const ang = (i * Math.PI * 2) / glyphCount;
          const x1 = item.centerX + Math.cos(ang) * (r * 0.94);
          const y1 = item.centerY + Math.sin(ang) * (r * 0.94);
          const x2 = item.centerX + Math.cos(ang) * r;
          const y2 = item.centerY + Math.sin(ang) * r;
          g.moveTo(x1, y1);
          g.lineTo(x2, y2);
        }
        g.stroke({ color, width: 1.8, alpha: Math.min(1, baseAlpha + 0.6) });
      } else {
        g.circle(item.centerX, item.centerY, r);
        g.stroke({
          color,
          width: isPulse ? 3 * pulseFactor : 2.5,
          alpha: Math.min(1, (baseAlpha + 0.55) * pulseFactor),
        });
      }

      // 3. PF2e top perimeter marker dot + numeric radius label (`15 фт`)
      const markerX = item.centerX;
      const markerY = item.centerY - r;
      g.circle(markerX, markerY, 5 * uiScale);
      g.fill({ color: 0x0e0f12, alpha: 0.72 });
      g.stroke({ color, width: 2 * uiScale, alpha: 0.95 });

      let labelObj = this.labelPool[usedLabels];
      if (!labelObj) {
        labelObj = new Text({
          text: '',
          resolution: 2,
          style: {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 13,
            fontWeight: '700',
            fill: 0xf4eee0,
            stroke: { color: 0x0b0b0e, width: 3.5, join: 'round' },
          },
        });
        labelObj.anchor.set(0, 1);
        this.labelPool.push(labelObj);
        this.graphics.addChild(labelObj);
      }
      labelObj.text = item.radiusLabel;
      labelObj.x = markerX + 8 * uiScale;
      labelObj.y = markerY - 4 * uiScale;
      labelObj.scale.set(uiScale);
      labelObj.visible = true;
      usedLabels += 1;
    }

    for (let i = usedLabels; i < this.labelPool.length; i++) {
      this.labelPool[i]!.visible = false;
    }
  }

  destroy(): void {
    this.graphics.destroy({ children: true });
  }
}
