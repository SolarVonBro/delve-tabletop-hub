import { Graphics } from 'pixi.js';
import { parseHexColor, type Bounds } from '../math/index.js';
import { getCellPolygon, getVisibleGridCells, type GridConfig } from './gridMath.js';

/**
 * PixiJS v8 viewport-culled Grid Renderer.
 * Draws only lines/hexes intersecting the current camera bounds intersected with the scene rect,
 * maintaining 1 draw call and negligible geometry overhead even on 8K+ maps.
 */
export class GridRenderer {
  public readonly view: Graphics;
  private lastSignature = '';

  constructor() {
    this.view = new Graphics();
    this.view.label = 'delve-grid-graphics';
  }

  render(
    grid: GridConfig,
    sceneWidth: number,
    sceneHeight: number,
    visibleBounds: Bounds,
    cameraScale: number,
  ): void {
    if (grid.type === 'gridless' || grid.alpha <= 0) {
      if (this.lastSignature !== 'empty') {
        this.view.clear();
        this.lastSignature = 'empty';
      }
      return;
    }

    // Clamp drawing strictly to intersection of camera viewport and scene bounds
    const clamped: Bounds = {
      minX: Math.max(0, visibleBounds.minX),
      minY: Math.max(0, visibleBounds.minY),
      maxX: Math.min(sceneWidth, visibleBounds.maxX),
      maxY: Math.min(sceneHeight, visibleBounds.maxY),
    };

    if (clamped.maxX <= clamped.minX || clamped.maxY <= clamped.minY) {
      if (this.lastSignature !== 'empty') {
        this.view.clear();
        this.lastSignature = 'empty';
      }
      return;
    }

    // Avoid redundant geometry rebuilds when camera/grid hasn't shifted meaningfully
    const bucketMinX = Math.floor(clamped.minX / grid.size);
    const bucketMinY = Math.floor(clamped.minY / grid.size);
    const bucketMaxX = Math.ceil(clamped.maxX / grid.size);
    const bucketMaxY = Math.ceil(clamped.maxY / grid.size);
    const strokeWidth = Math.max(0.75, grid.thickness / Math.max(0.2, cameraScale));
    const sig = `${grid.type}:${grid.size}:${grid.offsetX}:${grid.offsetY}:${grid.color}:${grid.alpha}:${strokeWidth.toFixed(2)}:${bucketMinX},${bucketMinY},${bucketMaxX},${bucketMaxY}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const color = parseHexColor(grid.color, 0xc9b07a);
    this.view.clear();

    if (grid.type === 'square') {
      const startX =
        grid.offsetX + Math.floor((clamped.minX - grid.offsetX) / grid.size) * grid.size;
      const startY =
        grid.offsetY + Math.floor((clamped.minY - grid.offsetY) / grid.size) * grid.size;

      for (let x = startX; x <= clamped.maxX + 0.01; x += grid.size) {
        if (x < 0 || x > sceneWidth) continue;
        this.view.moveTo(x, clamped.minY);
        this.view.lineTo(x, clamped.maxY);
      }
      for (let y = startY; y <= clamped.maxY + 0.01; y += grid.size) {
        if (y < 0 || y > sceneHeight) continue;
        this.view.moveTo(clamped.minX, y);
        this.view.lineTo(clamped.maxX, y);
      }
      this.view.stroke({ color, alpha: grid.alpha, width: strokeWidth });
      return;
    }

    // Hexagonal grids (all 4 orientations)
    const cells = getVisibleGridCells(clamped, grid);
    for (const cell of cells) {
      const poly = getCellPolygon(cell, grid);
      const first = poly[0]!;
      this.view.moveTo(first.x, first.y);
      for (let i = 1; i < poly.length; i++) {
        this.view.lineTo(poly[i]!.x, poly[i]!.y);
      }
      this.view.closePath();
    }
    this.view.stroke({ color, alpha: grid.alpha, width: strokeWidth });
  }

  invalidate(): void {
    this.lastSignature = '';
  }

  destroy(): void {
    this.view.destroy();
  }
}
