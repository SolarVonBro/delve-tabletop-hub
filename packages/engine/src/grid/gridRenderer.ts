import { Graphics } from 'pixi.js';
import { parseHexColor, type Bounds } from '../math/index.js';
import { getCellPolygon, getVisibleGridCells, type GridConfig } from './gridMath.js';

type Side = readonly [x1: number, y1: number, x2: number, y2: number];

/** Closer together on the screen than this, pieces of a line are not told apart. */
const DASH_SCREEN_PX = 12;
const DOT_SCREEN_PX = 8;
/** Cells smaller than this on the screen are drawn with plain lines: pieces would only cost time. */
const MIN_STYLED_CELL_PX = 24;
/** How much wider than a line a point is: a point of a pixel would not be seen. */
const POINT_WIDTHS = 4;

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
    const sig = `${grid.type}:${grid.size}:${grid.offsetX}:${grid.offsetY}:${grid.color}:${grid.alpha}:${grid.style}:${strokeWidth.toFixed(2)}:${bucketMinX},${bucketMinY},${bucketMaxX},${bucketMaxY}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const color = parseHexColor(grid.color, 0xc9b07a);
    this.view.clear();

    if (grid.style !== 'solidLines' && grid.size * cameraScale >= MIN_STYLED_CELL_PX) {
      const sides = sidesInView(grid, clamped, sceneWidth, sceneHeight);
      if (grid.style === 'dashedLines' || grid.style === 'dottedLines') {
        this.drawPieces(sides, grid.style === 'dottedLines', strokeWidth, cameraScale);
      } else {
        this.drawPoints(sides, grid.style, strokeWidth * POINT_WIDTHS);
      }
      this.view.fill({ color, alpha: grid.alpha });
      return;
    }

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

  /** Lines of dashes or of dots; the corners of the cells are always drawn. */
  private drawPieces(sides: readonly Side[], dots: boolean, width: number, scale: number): void {
    for (const [x1, y1, x2, y2] of sides) {
      const length = Math.hypot(x2 - x1, y2 - y1);
      const most = Math.floor((length * scale) / (dots ? DOT_SCREEN_PX : DASH_SCREEN_PX));
      const count = Math.max(2, Math.min(dots ? 16 : 6, most));
      const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
      const half = dots ? width / 2 : (length / count) * 0.3;
      const [nx, ny] = [(-uy * width) / 2, (ux * width) / 2];
      for (let i = 0; i <= count; i++) {
        const at = (length / count) * i;
        const from = Math.max(0, at - half);
        const to = Math.min(length, at + half);
        this.view.poly([
          x1 + ux * from + nx,
          y1 + uy * from + ny,
          x1 + ux * to + nx,
          y1 + uy * to + ny,
          x1 + ux * to - nx,
          y1 + uy * to - ny,
          x1 + ux * from - nx,
          y1 + uy * from - ny,
        ]);
      }
    }
  }

  /** Only the corners of the cells. */
  private drawPoints(sides: readonly Side[], style: GridConfig['style'], width: number): void {
    const half = width / 2;
    const drawn = new Set<string>();
    for (const [x1, y1, x2, y2] of sides) {
      for (const [x, y] of [
        [x1, y1],
        [x2, y2],
      ] as const) {
        const key = `${Math.round(x)}:${Math.round(y)}`;
        if (drawn.has(key)) continue;
        drawn.add(key);
        if (style === 'roundPoints') this.view.circle(x, y, half);
        else if (style === 'squarePoints') this.view.rect(x - half, y - half, width, width);
        else this.view.poly([x, y - half, x + half, y, x, y + half, x - half, y]);
      }
    }
  }

  invalidate(): void {
    this.lastSignature = '';
  }

  destroy(): void {
    this.view.destroy();
  }
}

/** Every side of the cells in view, once. */
function sidesInView(
  grid: GridConfig,
  view: Bounds,
  sceneWidth: number,
  sceneHeight: number,
): Side[] {
  const sides = new Map<string, Side>();
  for (const cell of getVisibleGridCells(view, grid)) {
    const corners = getCellPolygon(cell, grid);
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % corners.length]!;
      const [x, y] = [(from.x + to.x) / 2, (from.y + to.y) / 2];
      if (x < 0 || y < 0 || x > sceneWidth || y > sceneHeight) return;
      const key = `${Math.round(x)}:${Math.round(y)}`;
      // The two cells at a side name its corners in opposite order
      if (!sides.has(key)) sides.set(key, [from.x, from.y, to.x, to.y]);
    });
  }
  return [...sides.values()];
}
