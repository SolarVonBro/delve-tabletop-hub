import {
  shapeOrigin,
  shiftShape,
  turnShape,
  type EffectAreaShape,
  type RegionDocument,
  type RegionShape,
  type ShapeBase,
} from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { normalizeRect, type Point } from '../math/index.js';
import { regionAnchor } from '../objects/objectGeometry.js';
import { aimStep, isAimed, snapArea } from './regionCoverage.js';

const degreesTo = (from: Point, to: Point): number =>
  (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;

const nearest = (value: number, step: number): number => Math.round(value / step) * step;

/** The area an effect of this shape would have: it decides where the shape may stand. */
export const AREA_OF_SHAPE: Readonly<Partial<Record<RegionShape['type'], EffectAreaShape>>> = {
  circle: 'burst',
  cone: 'cone',
  emanation: 'emanation',
  line: 'line',
  rectangle: 'square',
  ring: 'ring',
};

/**
 * A region that follows the pointer until it is put down: `RegionLayer#placeRegion` with the two steps of
 * PF2e, where a click puts down the origin of a cone or a line and the next one aims it.
 */
export class RegionPlacement {
  private aiming = false;

  constructor(private current: RegionDocument) {}

  get region(): RegionDocument {
    return this.current;
  }

  private get shape(): RegionShape {
    return this.current.shapes[0]!;
  }

  private set shape(shape: RegionShape) {
    this.current = { ...this.current, shapes: [shape] };
  }

  /** `free` leaves the grid alone, `freeTurn` the directions of the shape. */
  move(pointer: Point, grid: GridConfig, options: { free: boolean; freeTurn: boolean }): void {
    const { shape } = this;
    if (this.aiming && 'rotation' in shape) {
      const angle = degreesTo(shape, pointer);
      const rotation = options.freeTurn ? angle : nearest(angle, aimStep(shape));
      this.shape = turnShape(shape, rotation - shape.rotation);
      return;
    }
    const target = options.free ? pointer : snapArea(pointer, shape, grid);
    // A square hangs on its corner, an emanation on the middle of its token
    const from = shape.type === 'emanation' ? shapeOrigin(shape) : regionAnchor(shape);
    this.shape = shiftShape(shape, target.x - from.x, target.y - from.y);
  }

  turn(direction: number, freeTurn: boolean): void {
    const { shape } = this;
    if (!('rotation' in shape)) return;
    const step = freeTurn ? 5 : isAimed(shape) ? aimStep(shape) : 15;
    const next = shape.rotation + direction * step;
    const rotation = freeTurn ? next : nearest(next, step);
    this.shape = turnShape(shape, rotation - shape.rotation);
  }

  /** A left click: `true` when the region stays where it is now. `direct` skips the aiming. */
  confirm(direct: boolean): boolean {
    if (this.aiming || direct || !isAimed(this.shape)) return true;
    this.aiming = true;
    return false;
  }

  /** A right click: `true` when it only took the shape back from aiming to moving. */
  stepBack(): boolean {
    const wasAiming = this.aiming;
    this.aiming = false;
    return wasAiming;
  }
}

export interface DrawnShapeOptions {
  grid: GridConfig;
  hole: boolean;
  /** The token under the pointer when the button went down: an emanation goes around it. */
  base: ShapeBase | null;
  /** Any size instead of whole squares. */
  free: boolean;
  /** Equal sides. */
  even: boolean;
  /** Directions of measured areas instead of any. */
  aimed: boolean;
}

/** The shape a drag from one point to another draws; `null` for shapes that are not drawn with a drag. */
export function drawnShape(
  type: RegionShape['type'],
  from: Point,
  to: Point,
  { grid, hole, base, free, even, aimed }: DrawnShapeOptions,
): RegionShape | null {
  const { size } = grid;
  const sized = (pixels: number): number =>
    free ? Math.max(1, Math.round(pixels)) : Math.max(size, nearest(pixels, size));
  const reach = Math.hypot(to.x - from.x, to.y - from.y);
  const { x, y } = from;

  if (type === 'rectangle' || type === 'ellipse') {
    const side = Math.max(Math.abs(to.x - x), Math.abs(to.y - y));
    const corner = even
      ? { x: x + (to.x < x ? -side : side), y: y + (to.y < y ? -side : side) }
      : to;
    const rect = normalizeRect(from, corner);
    const [width, height] = [Math.max(1, rect.width), Math.max(1, rect.height)];
    if (type === 'rectangle') {
      return { type, x: rect.x, y: rect.y, width, height, rotation: 0, hole };
    }
    const [radiusX, radiusY] = [Math.max(1, width / 2), Math.max(1, height / 2)];
    return { type, x: rect.x + radiusX, y: rect.y + radiusY, radiusX, radiusY, rotation: 0, hole };
  }
  if (type === 'circle') return { type, x, y, radius: sized(reach), hole };
  if (type === 'ring') {
    const half = Math.floor(size / 2);
    return { type, x, y, radius: sized(reach), innerWidth: half, outerWidth: half, hole };
  }
  if (type === 'emanation') {
    const around = base ?? { x: x - size / 2, y: y - size / 2, width: size, height: size };
    return { type, base: around, radius: sized(reach - around.width / 2), hole };
  }
  if (type === 'cone' || type === 'line') {
    const rotation =
      (nearest(degreesTo(from, to), aimed ? aimStep({ type } as RegionShape) : 1) + 360) % 360;
    return type === 'cone'
      ? { type, x, y, radius: sized(reach), angle: 90, rotation, hole }
      : { type, x, y, length: sized(reach), width: size, rotation, hole };
  }
  return null;
}
