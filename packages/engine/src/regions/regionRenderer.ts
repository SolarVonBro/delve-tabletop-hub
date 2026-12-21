import { Graphics } from 'pixi.js';
import type { RegionDocument, RegionShape } from '@delve/shared';
import { clamp, parseHexColor, type Point } from '../math/index.js';

/**
 * PixiJS v8 Region Renderer supporting rectangles, ellipses, polygons, and boolean hole cutouts.
 */
export class RegionLayerRenderer {
  public readonly view: Graphics;

  constructor() {
    this.view = new Graphics();
    this.view.label = 'delve-regions-layer';
  }

  hitTestRegion(
    regions: readonly RegionDocument[],
    worldPoint: Point,
    options: { isGm: boolean; activeElevation?: number | null },
  ): RegionDocument | null {
    for (let i = regions.length - 1; i >= 0; i--) {
      const region = regions[i]!;
      if (region.visibility === 'gm' && !options.isGm) continue;
      if (options.activeElevation !== undefined && options.activeElevation !== null) {
        const { bottom, top } = region.elevation;
        if (bottom !== null && options.activeElevation < bottom) continue;
        if (top !== null && options.activeElevation >= top) continue;
      }
      if (this.pointInRegion(worldPoint, region)) return region;
    }
    return null;
  }

  private pointInRegion(pt: Point, region: RegionDocument): boolean {
    const inSolid = region.shapes.some((s) => !s.hole && this.pointInShape(pt, s));
    if (!inSolid) return false;
    const inHole = region.shapes.some((s) => s.hole && this.pointInShape(pt, s));
    return !inHole;
  }

  private pointInShape(pt: Point, shape: RegionShape): boolean {
    switch (shape.type) {
      case 'rectangle':
        return (
          pt.x >= shape.x &&
          pt.x <= shape.x + shape.width &&
          pt.y >= shape.y &&
          pt.y <= shape.y + shape.height
        );
      case 'ellipse': {
        const rx = Math.max(1, shape.radiusX);
        const ry = Math.max(1, shape.radiusY);
        const dx = (pt.x - shape.x) / rx;
        const dy = (pt.y - shape.y) / ry;
        return dx * dx + dy * dy <= 1;
      }
      case 'polygon': {
        const pts = shape.points;
        if (pts.length < 6) return false;
        let inside = false;
        const n = pts.length / 2;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = pts[i * 2]!;
          const yi = pts[i * 2 + 1]!;
          const xj = pts[j * 2]!;
          const yj = pts[j * 2 + 1]!;
          if (yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) {
            inside = !inside;
          }
        }
        return inside;
      }
    }
  }

  render(
    regions: readonly RegionDocument[],
    options: {
      isGm: boolean;
      showLayerRegions: boolean;
      selectedRegionId?: string | null;
      activeElevation?: number | null;
      zoomIndependentScale: number;
    },
  ): void {
    this.view.clear();
    const strokeW = clamp(2 * options.zoomIndependentScale, 1.5, 4);

    for (const region of regions) {
      if (region.visibility === 'gm' && (!options.isGm || !options.showLayerRegions)) continue;
      if (region.visibility === 'layer' && !options.showLayerRegions) continue;

      if (options.activeElevation !== undefined && options.activeElevation !== null) {
        const { bottom, top } = region.elevation;
        if (bottom !== null && options.activeElevation < bottom) continue;
        if (top !== null && options.activeElevation >= top) continue;
      }

      const selected = region.id === options.selectedRegionId;
      const color = parseHexColor(region.color, 0xc9b07a);
      const solids = region.shapes.filter((s) => !s.hole);
      const holes = region.shapes.filter((s) => s.hole);
      if (solids.length === 0) continue;

      for (const shape of solids) {
        this.drawShapePath(shape);
      }
      this.view.fill({ color, alpha: selected ? 0.28 : 0.16 });

      for (const hole of holes) {
        this.drawShapePath(hole);
        this.view.cut();
      }

      for (const shape of solids) {
        this.drawShapePath(shape);
      }
      this.view.stroke({
        color: selected ? 0xffffff : color,
        width: selected ? strokeW * 1.4 : strokeW,
        alpha: selected ? 0.95 : 0.72,
      });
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
