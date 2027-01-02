import { Container, Graphics, Text } from 'pixi.js';
import {
  pointInShapes,
  shapeBounds,
  shapeHandles,
  shapeOutline,
  type RegionDocument,
  type RegionShape,
  type ShapeHandle,
} from '@delve/shared';
import { getCellPolygon, type GridCell, type GridConfig } from '../grid/index.js';
import { clamp, parseHexColor, type Point } from '../math/index.js';
import { coverRegion, type RegionCoverage, type WallTest } from './regionCoverage.js';

export interface RegionRenderOptions {
  grid: GridConfig;
  selectedIds: ReadonlySet<string>;
  /** Handles of its shapes are shown. */
  editedId: string | null;
  zoomIndependentScale: number;
  isBlocked: WallTest;
  /** What a wall leaves of a region that is limited by walls, as polygons around the origins of its shapes. */
  reachOf: (region: RegionDocument) => Float32Array[];
  /** Grows with every change of the walls. */
  wallsVersion: number;
  units: string;
}

const HANDLE_RADIUS = 7;
const HANDLE_REACH = 12;
const HANDLE_GAP = 26;

const scaleOf = (zoomIndependentScale: number): number => clamp(zoomIndependentScale, 0.5, 3);

/** Size of a shape as its label says it: a radius, a length, or two sides. */
export function shapeMeasure(shape: RegionShape, grid: GridConfig, units: string): string {
  const inUnits = (pixels: number): string =>
    String(Math.round((pixels / grid.size) * grid.distance * 10) / 10);
  const sides = (a: number, b: number): string => `${inUnits(a)} × ${inUnits(b)} ${units}`;
  switch (shape.type) {
    case 'rectangle':
      return sides(shape.width, shape.height);
    case 'ellipse':
      return sides(shape.radiusX * 2, shape.radiusY * 2);
    case 'line':
      return shape.width > grid.size
        ? sides(shape.length, shape.width)
        : `${inUnits(shape.length)} ${units}`;
    case 'polygon':
      return '';
    default:
      return `${inUnits(shape.radius)} ${units}`;
  }
}

function tracePath(g: Graphics, shape: RegionShape): void {
  if (shape.type === 'circle') g.circle(shape.x, shape.y, shape.radius);
  else {
    g.poly(
      shapeOutline(shape).flatMap(({ x, y }) => [x, y]),
      true,
    );
  }
  if (shape.type !== 'ring') return;
  const inner = shape.radius - shape.innerWidth;
  if (inner > 0) g.circle(shape.x, shape.y, inner);
}

/** The area of a region in plain white, without its holes and what walls cut off. */
export function paintRegionArea(
  region: RegionDocument,
  reachOf: RegionRenderOptions['reachOf'],
): Container {
  const node = new Container();
  const g = new Graphics();
  node.addChild(g);
  for (const shape of region.shapes) if (!shape.hole) tracePath(g, shape);
  g.fill(0xffffff);
  for (const shape of region.shapes) {
    if (!shape.hole) continue;
    tracePath(g, shape);
    g.cut();
  }
  if (region.restriction.enabled) {
    const mask = new Graphics();
    for (const polygon of reachOf(region)) {
      if (polygon.length >= 6) mask.poly([...polygon], true).fill(0xffffff);
    }
    node.addChild(mask);
    g.mask = mask;
  }
  return node;
}

/** Regions of the scene: the shapes themselves or the squares they cover, their sizes and handles. */
export class RegionLayerRenderer {
  public readonly view = new Container();
  public readonly handlesView = new Graphics();
  private readonly labels: Text[] = [];
  private readonly coverages = new WeakMap<
    RegionDocument,
    { key: string; value: RegionCoverage }
  >();
  private lastRegions: readonly RegionDocument[] = [];
  private lastKey = '';

  constructor() {
    this.view.label = 'delve-regions-layer';
    this.handlesView.label = 'delve-region-handles';
  }

  /** The topmost of these regions under the point. */
  hitTestRegion(regions: readonly RegionDocument[], point: Point): RegionDocument | null {
    return [...regions].reverse().find((region) => pointInShapes(point, region.shapes)) ?? null;
  }

  /** The handle under the pointer: which shape of the region it belongs to and what it does. */
  hitTestHandle(
    region: RegionDocument,
    point: Point,
    zoomIndependentScale: number,
  ): { index: number; handle: ShapeHandle } | null {
    const scale = scaleOf(zoomIndependentScale);
    for (const [index, shape] of region.shapes.entries()) {
      // The handle in the middle is under the others when the shape is small
      const handle = shapeHandles(shape, HANDLE_GAP * scale)
        .reverse()
        .find(({ x, y }) => Math.hypot(point.x - x, point.y - y) <= HANDLE_REACH * scale);
      if (handle) return { index, handle };
    }
    return null;
  }

  /** The squares of a region, counted once for every version of it. */
  coverageOf(
    region: RegionDocument,
    {
      grid,
      isBlocked,
      wallsVersion,
    }: Pick<RegionRenderOptions, 'grid' | 'isBlocked' | 'wallsVersion'>,
  ): RegionCoverage {
    const { type, size, distance, offsetX, offsetY, diagonals } = grid;
    const key = [type, size, distance, offsetX, offsetY, diagonals, wallsVersion].join();
    const known = this.coverages.get(region);
    if (known?.key === key) return known.value;
    const value = coverRegion(region, grid, isBlocked);
    this.coverages.set(region, { key, value });
    return value;
  }

  render(regions: readonly RegionDocument[], options: RegionRenderOptions): void {
    const { grid, selectedIds, editedId, wallsVersion } = options;
    // Lines follow the zoom in steps, so that panning and most of the zooming redraw nothing
    const scale = 2 ** (Math.round(Math.log2(scaleOf(options.zoomIndependentScale)) * 4) / 4);
    const key = [
      [...selectedIds].join(),
      editedId ?? '',
      scale,
      wallsVersion,
      JSON.stringify(grid),
    ].join('|');
    const same =
      key === this.lastKey &&
      regions.length === this.lastRegions.length &&
      regions.every((region, i) => region === this.lastRegions[i]);
    if (same) return;
    this.lastKey = key;
    this.lastRegions = [...regions];

    for (const child of this.view.removeChildren()) {
      if (!this.labels.includes(child as Text)) child.destroy({ children: true });
    }
    this.handlesView.clear();
    let labels = 0;
    for (const region of regions) {
      const selected = selectedIds.has(region.id);
      this.view.addChild(this.drawRegion(region, selected, scale, options));
      if (region.displayMeasurements) {
        for (const shape of region.shapes) {
          const text = shape.hole ? '' : shapeMeasure(shape, grid, options.units);
          if (text) this.view.addChild(this.placeLabel(labels++, text, shape, scale));
        }
      }
      if (region.id === editedId) {
        for (const shape of region.shapes) this.drawHandles(shape, scale);
      }
    }
    for (const unused of this.labels.splice(labels)) unused.destroy();
  }

  private drawRegion(
    region: RegionDocument,
    selected: boolean,
    scale: number,
    options: RegionRenderOptions,
  ): Container {
    const node = new Container();
    const g = new Graphics();
    node.addChild(g);
    const color = parseHexColor(region.color, 0xc9b07a);
    const bySquares = region.highlightMode === 'coverage' && options.grid.type !== 'gridless';
    const solids = region.shapes.filter((shape) => !shape.hole);

    if (bySquares) {
      const { covered, blocked } = this.coverageOf(region, options);
      const outlineOf = (cell: GridCell): number[] =>
        getCellPolygon(cell, options.grid).flatMap(({ x, y }) => [x, y]);
      for (const cell of covered) g.poly(outlineOf(cell), true);
      if (covered.length > 0) {
        g.fill({ color, alpha: selected ? 0.4 : 0.3 });
        for (const cell of covered) g.poly(outlineOf(cell), true);
        g.stroke({ color, width: scale, alpha: 0.35 });
      }
      for (const cell of blocked) {
        const [x1 = 0, y1 = 0, , , x2 = 0, y2 = 0] = outlineOf(cell);
        g.poly(outlineOf(cell), true).fill({ color: 0x000000, alpha: 0.5 });
        g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0x000000, width: scale, alpha: 0.5 });
      }
    } else {
      for (const shape of solids) tracePath(g, shape);
      if (solids.length > 0) g.fill({ color, alpha: selected ? 0.28 : 0.16 });
      for (const shape of region.shapes) {
        if (!shape.hole) continue;
        tracePath(g, shape);
        g.cut();
      }
    }

    for (const shape of region.shapes) {
      tracePath(g, shape);
      g.stroke({
        color: selected ? 0xffffff : color,
        width: (selected ? 2.8 : 2) * scale,
        alpha: selected ? 0.95 : 0.8,
      });
    }

    // Squares are cut off one by one, a shape along the walls
    if (region.restriction.enabled && !bySquares) {
      const mask = new Graphics();
      for (const polygon of options.reachOf(region)) {
        if (polygon.length >= 6) mask.poly([...polygon], true).fill(0xffffff);
      }
      node.addChild(mask);
      g.mask = mask;
    }
    return node;
  }

  private placeLabel(index: number, text: string, shape: RegionShape, scale: number): Text {
    const label =
      this.labels[index] ??
      new Text({
        text,
        style: {
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 14,
          fontWeight: '600',
          fill: 0xffffff,
          stroke: { color: 0x141416, width: 4 },
        },
      });
    this.labels[index] = label;
    const { x, y, width } = shapeBounds(shape);
    label.text = text;
    label.anchor.set(0.5, 1);
    label.scale.set(scale);
    label.position.set(x + width / 2, y - 4 * scale);
    return label;
  }

  private drawHandles(shape: RegionShape, scale: number): void {
    const g = this.handlesView;
    const r = HANDLE_RADIUS * scale;
    for (const { kind, x, y } of shapeHandles(shape, HANDLE_GAP * scale)) {
      if (kind === 'move') g.circle(x, y, r);
      else if (kind === 'resize') g.rect(x - r, y - r, r * 2, r * 2);
      else g.poly([x, y - r * 1.2, x + r * 1.1, y + r * 0.8, x - r * 1.1, y + r * 0.8], true);
      g.fill({ color: 0x1c1c1e, alpha: 0.95 }).stroke({ color: 0xc9b07a, width: 2 * scale });
    }
  }

  destroy(): void {
    for (const label of this.labels) if (!label.parent) label.destroy();
    this.view.destroy({ children: true });
    this.handlesView.destroy();
  }
}
