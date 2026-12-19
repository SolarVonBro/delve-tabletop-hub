import { Graphics } from 'pixi.js';
import type { RegionDocument, RegionShape } from '@delve/shared';
import { clamp, parseHexColor } from '../math/index.js';

/**
 * PixiJS v8 Region Renderer supporting rectangles, ellipses, polygons, and boolean hole cutouts.
 */
export class RegionLayerRenderer {
  public readonly view: Graphics;

  constructor() {
    this.view = new Graphics();
    this.view.label = 'delve-regions-layer';
  }

  render(
    regions: readonly RegionDocument[],
    options: {
      isGm: boolean;
      showLayerRegions: boolean;
      activeElevation?: number | null;
      zoomIndependentScale: number;
    },
  ): void {
    this.view.clear();
    const strokeW = clamp(2 * options.zoomIndependentScale, 1.5, 4);

    for (const region of regions) {
      if (region.visibility === 'gm' && !options.isGm) continue;
      if (region.visibility === 'layer' && !options.showLayerRegions && !options.isGm) continue;

      if (options.activeElevation !== undefined && options.activeElevation !== null) {
        const { bottom, top } = region.elevation;
        if (bottom !== null && options.activeElevation < bottom) continue;
        if (top !== null && options.activeElevation >= top) continue;
      }

      const color = parseHexColor(region.color, 0xc9b07a);
      const solids = region.shapes.filter((s) => !s.hole);
      const holes = region.shapes.filter((s) => s.hole);
      if (solids.length === 0) continue;

      for (const shape of solids) {
        this.drawShapePath(shape);
      }
      this.view.fill({ color, alpha: 0.16 });

      for (const hole of holes) {
        this.drawShapePath(hole);
        this.view.cut();
      }

      for (const shape of solids) {
        this.drawShapePath(shape);
      }
      this.view.stroke({ color, width: strokeW, alpha: 0.72 });
    }
  }

  private drawShapePath(shape: RegionShape): void {
    switch (shape.type) {
      case 'rectangle':
        this.view.rect(shape.x, shape.y, shape.width, shape.height);
        break;
      case 'ellipse':
        this.view.ellipse(shape.x, shape.y, shape.radiusX, shape.radiusY);
        break;
      case 'polygon':
        if (shape.points.length >= 6) {
          this.view.poly(shape.points, true);
        }
        break;
    }
  }

  destroy(): void {
    this.view.destroy();
  }
}
