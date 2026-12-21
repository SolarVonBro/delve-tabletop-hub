import { Container, Graphics } from 'pixi.js';
import type { MeasuredTemplateDocument } from '@delve/shared';
import { getCellPolygon, type GridConfig } from '../grid/index.js';
import { clamp, parseHexColor } from '../math/index.js';
import { headingDegToMathRad } from '../vision/index.js';
import type { WallBvh } from '../walls/bvh.js';
import { evaluateTemplateArea } from './templateGeometry.js';

/**
 * PixiJS v8 Measured Template Renderer on Layer 4 (`templates`).
 * Highlights exact PF2e affected grid squares/hexes + crisp geometric outline.
 */
export class TemplateLayerRenderer {
  public readonly view: Container;
  private readonly graphics: Graphics;

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-templates-layer';
    this.graphics = new Graphics();
    this.view.addChild(this.graphics);
  }

  render(
    templates: readonly MeasuredTemplateDocument[],
    grid: GridConfig,
    options: {
      isGm: boolean;
      showControls?: boolean;
      zoomIndependentScale: number;
      bvh?: WallBvh;
    },
  ): void {
    this.graphics.clear();
    const strokeW = clamp(2.2 * options.zoomIndependentScale, 1.5, 4.5);

    for (const tpl of templates) {
      if (tpl.hidden && !options.isGm) continue;
      const fillColor = parseHexColor(tpl.fillColor, 0xc9b07a);
      const borderColor = parseHexColor(tpl.borderColor, 0xe89149);
      const area = evaluateTemplateArea(tpl, grid, { bvh: options.bvh });

      // 1. Highlight affected grid squares/hexes
      for (const cell of area.affectedCells) {
        const poly = getCellPolygon(cell, grid);
        const flat: number[] = [];
        for (const pt of poly) {
          flat.push(pt.x, pt.y);
        }
        this.graphics.poly(flat, true);
      }
      if (area.affectedCells.length > 0) {
        this.graphics.fill({ color: fillColor, alpha: 0.26 });
      }

      // 2. Crisp template geometric contour
      const r = area.radiusPx;
      switch (tpl.t) {
        case 'circle': {
          this.graphics.circle(tpl.x, tpl.y, r);
          this.graphics.stroke({ color: borderColor, width: strokeW, alpha: 0.9 });
          break;
        }
        case 'cone': {
          const centerRad = headingDegToMathRad(tpl.direction);
          const halfRad = (tpl.angle * 0.5 * Math.PI) / 180;
          const start = centerRad - halfRad;
          const end = centerRad + halfRad;
          this.graphics.moveTo(tpl.x, tpl.y);
          this.graphics.arc(tpl.x, tpl.y, r, start, end);
          this.graphics.lineTo(tpl.x, tpl.y);
          this.graphics.stroke({ color: borderColor, width: strokeW, alpha: 0.9 });
          break;
        }
        case 'ray': {
          const rad = headingDegToMathRad(tpl.direction);
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const halfW =
            Math.max(grid.size * 0.5, ((tpl.width || grid.distance) / grid.distance) * grid.size) *
            0.5;
          const nx = -sin * halfW;
          const ny = cos * halfW;
          const ex = tpl.x + cos * r;
          const ey = tpl.y + sin * r;
          this.graphics.poly(
            [tpl.x + nx, tpl.y + ny, ex + nx, ey + ny, ex - nx, ey - ny, tpl.x - nx, tpl.y - ny],
            true,
          );
          this.graphics.stroke({ color: borderColor, width: strokeW, alpha: 0.9 });
          break;
        }
        case 'rect': {
          this.graphics.rect(tpl.x, tpl.y, r, r);
          this.graphics.stroke({ color: borderColor, width: strokeW, alpha: 0.9 });
          break;
        }
      }

      // Origin anchor pin (only on templates/measure layer)
      if (options.showControls !== false) {
        this.graphics.circle(tpl.x, tpl.y, 5 * clamp(options.zoomIndependentScale, 0.5, 2.5));
        this.graphics.fill({ color: borderColor, alpha: 0.95 });
      }
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
