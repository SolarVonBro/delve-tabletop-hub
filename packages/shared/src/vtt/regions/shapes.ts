import type { RegionShape } from '../../documents/index.js';

export interface ShapePoint {
  x: number;
  y: number;
}

export interface ShapeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a token takes up on the map, in pixels. */
export type ShapeBase = ShapeBounds;

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** An angle between 0 and 360. */
export const normalizeDegrees = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** The point turned about another one, clockwise on the screen. */
export function turnPoint(point: ShapePoint, center: ShapePoint, degrees: number): ShapePoint {
  if (degrees % 360 === 0) return { x: point.x, y: point.y };
  const [sin, cos] = [Math.sin(radians(degrees)), Math.cos(radians(degrees))];
  const [dx, dy] = [point.x - center.x, point.y - center.y];
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}

const rectCenter = ({ x, y, width, height }: ShapeBounds): ShapePoint => ({
  x: x + width / 2,
  y: y + height / 2,
});

const cornersOf = (points: readonly number[]): ShapePoint[] =>
  Array.from({ length: points.length >> 1 }, (_, i) => ({
    x: points[i * 2]!,
    y: points[i * 2 + 1]!,
  }));

/** Where the shape starts from: walls that limit it are looked for from here. */
export function shapeOrigin(shape: RegionShape): ShapePoint {
  if (shape.type === 'rectangle') return rectCenter(shape);
  if (shape.type === 'emanation') return rectCenter(shape.base);
  if (shape.type !== 'polygon') return { x: shape.x, y: shape.y };
  const corners = cornersOf(shape.points);
  const sum = corners.reduce((all, { x, y }) => ({ x: all.x + x, y: all.y + y }), { x: 0, y: 0 });
  return { x: sum.x / corners.length, y: sum.y / corners.length };
}

/** Distance from a point to a rectangle, 0 inside it. */
const distanceToRect = (point: ShapePoint, rect: ShapeBounds): number =>
  Math.hypot(
    Math.max(rect.x - point.x, 0, point.x - rect.x - rect.width),
    Math.max(rect.y - point.y, 0, point.y - rect.y - rect.height),
  );

function pointInPolygon({ x, y }: ShapePoint, points: readonly number[]): boolean {
  const corners = cornersOf(points);
  let inside = false;
  let previous = corners.at(-1)!;
  for (const corner of corners) {
    const crosses =
      corner.y > y !== previous.y > y &&
      x < ((previous.x - corner.x) * (y - corner.y)) / (previous.y - corner.y) + corner.x;
    if (crosses) inside = !inside;
    previous = corner;
  }
  return inside;
}

export function pointInShape(point: ShapePoint, shape: RegionShape): boolean {
  switch (shape.type) {
    case 'rectangle':
      return distanceToRect(turnPoint(point, rectCenter(shape), -shape.rotation), shape) === 0;
    case 'ellipse': {
      const { x, y } = turnPoint(point, shape, -shape.rotation);
      return ((x - shape.x) / shape.radiusX) ** 2 + ((y - shape.y) / shape.radiusY) ** 2 <= 1;
    }
    case 'circle':
      return Math.hypot(point.x - shape.x, point.y - shape.y) <= shape.radius;
    case 'ring': {
      const distance = Math.hypot(point.x - shape.x, point.y - shape.y);
      return (
        distance >= shape.radius - shape.innerWidth && distance <= shape.radius + shape.outerWidth
      );
    }
    case 'cone': {
      const { x, y } = turnPoint(point, shape, -shape.rotation);
      const [dx, dy] = [x - shape.x, y - shape.y];
      if (Math.hypot(dx, dy) > shape.radius) return false;
      return Math.abs(Math.atan2(dy, dx)) <= radians(shape.angle / 2) + 1e-9;
    }
    case 'line': {
      const { x, y } = turnPoint(point, shape, -shape.rotation);
      const along = x - shape.x;
      return along >= 0 && along <= shape.length && Math.abs(y - shape.y) <= shape.width / 2;
    }
    case 'emanation':
      return distanceToRect(point, shape.base) <= shape.radius;
    case 'polygon':
      return pointInPolygon(point, shape.points);
  }
}

/** Whether the point is in one of the shapes and in none of the holes. */
export const pointInShapes = (point: ShapePoint, shapes: readonly RegionShape[]): boolean =>
  shapes.some((shape) => !shape.hole && pointInShape(point, shape)) &&
  !shapes.some((shape) => shape.hole && pointInShape(point, shape));

const ARC_STEP = 7.5;

/** Points on an arc from one angle to another, both ends included. */
function arc(center: ShapePoint, radius: number, from: number, to: number): ShapePoint[] {
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / ARC_STEP));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = radians(from + ((to - from) * i) / steps);
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
  });
}

/** The outer border of the shape as a polygon; curves are made of short straight pieces. */
export function shapeOutline(shape: RegionShape): ShapePoint[] {
  switch (shape.type) {
    case 'rectangle': {
      const { x, y, width, height, rotation } = shape;
      const center = rectCenter(shape);
      return cornersOf([x, y, x + width, y, x + width, y + height, x, y + height]).map((corner) =>
        turnPoint(corner, center, rotation),
      );
    }
    case 'ellipse':
      return arc({ x: 0, y: 0 }, 1, 0, 360 - ARC_STEP).map((unit) =>
        turnPoint(
          { x: shape.x + unit.x * shape.radiusX, y: shape.y + unit.y * shape.radiusY },
          shape,
          shape.rotation,
        ),
      );
    case 'circle':
      return arc(shape, shape.radius, 0, 360 - ARC_STEP);
    case 'ring':
      return arc(shape, shape.radius + shape.outerWidth, 0, 360 - ARC_STEP);
    case 'cone': {
      const { x, y, radius, angle, rotation } = shape;
      const edge = arc(shape, radius, rotation - angle / 2, rotation + angle / 2);
      return angle >= 360 ? edge : [{ x, y }, ...edge];
    }
    case 'line': {
      const { x, y, length, width, rotation } = shape;
      const half = width / 2;
      return cornersOf([x, y - half, x + length, y - half, x + length, y + half, x, y + half]).map(
        (corner) => turnPoint(corner, shape, rotation),
      );
    }
    case 'emanation': {
      const { base, radius } = shape;
      const [right, bottom] = [base.x + base.width, base.y + base.height];
      return [
        ...arc({ x: right, y: base.y }, radius, -90, 0),
        ...arc({ x: right, y: bottom }, radius, 0, 90),
        ...arc({ x: base.x, y: bottom }, radius, 90, 180),
        ...arc({ x: base.x, y: base.y }, radius, 180, 270),
      ];
    }
    case 'polygon':
      return cornersOf(shape.points);
  }
}

export function shapeBounds(shape: RegionShape): ShapeBounds {
  const outline = shapeOutline(shape);
  const xs = outline.map((point) => point.x);
  const ys = outline.map((point) => point.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function shiftShape(shape: RegionShape, dx: number, dy: number): RegionShape {
  if (shape.type === 'polygon') {
    return { ...shape, points: shape.points.map((value, i) => value + (i % 2 === 0 ? dx : dy)) };
  }
  if (shape.type === 'emanation') {
    return { ...shape, base: { ...shape.base, x: shape.base.x + dx, y: shape.base.y + dy } };
  }
  return { ...shape, x: shape.x + dx, y: shape.y + dy };
}

/** The shape turned about a point: about its own origin, or together with what it is attached to. */
export function turnShape(
  shape: RegionShape,
  degrees: number,
  center: ShapePoint = shapeOrigin(shape),
): RegionShape {
  if (degrees % 360 === 0) return shape;
  if (shape.type === 'polygon') {
    const points = cornersOf(shape.points).flatMap((corner) => {
      const { x, y } = turnPoint(corner, center, degrees);
      return [x, y];
    });
    return { ...shape, points };
  }
  const origin = shapeOrigin(shape);
  const moved = turnPoint(origin, center, degrees);
  const shifted = shiftShape(shape, moved.x - origin.x, moved.y - origin.y);
  return 'rotation' in shifted
    ? { ...shifted, rotation: normalizeDegrees(shifted.rotation + degrees) }
    : shifted;
}

export type ShapeHandleKind = 'move' | 'resize' | 'rotate';

export interface ShapeHandle extends ShapePoint {
  kind: ShapeHandleKind;
}

/** What a person takes hold of to change the shape; `gap`: how far the rotation handle stands off. */
export function shapeHandles(shape: RegionShape, gap: number): ShapeHandle[] {
  const origin = shapeOrigin(shape);
  const move: ShapeHandle = { kind: 'move', ...origin };
  const at = (kind: ShapeHandleKind, dx: number, dy: number, degrees = 0): ShapeHandle => ({
    kind,
    ...turnPoint({ x: origin.x + dx, y: origin.y + dy }, origin, degrees),
  });
  switch (shape.type) {
    case 'rectangle': {
      const { width, height, rotation } = shape;
      return [
        move,
        at('resize', width / 2, height / 2, rotation),
        at('rotate', 0, -height / 2 - gap, rotation),
      ];
    }
    case 'ellipse': {
      const { radiusX, radiusY, rotation } = shape;
      return [
        move,
        at('resize', radiusX, radiusY, rotation),
        at('rotate', 0, -radiusY - gap, rotation),
      ];
    }
    case 'circle':
    case 'ring':
      return [move, at('resize', shape.radius, 0)];
    case 'cone':
      return [
        move,
        at('resize', shape.radius, 0, shape.rotation),
        at('rotate', shape.radius + gap, 0, shape.rotation),
      ];
    case 'line':
      return [
        move,
        at('resize', shape.length, 0, shape.rotation),
        at('rotate', shape.length + gap, 0, shape.rotation),
      ];
    case 'emanation':
      return [move, at('resize', shape.base.width / 2 + shape.radius, 0)];
    case 'polygon':
      return [move];
  }
}

/** The shape with its resize handle under the pointer; sizes are whole multiples of `step`. */
export function resizeShape(shape: RegionShape, pointer: ShapePoint, step = 1): RegionShape {
  const origin = shapeOrigin(shape);
  const rotation = 'rotation' in shape ? shape.rotation : 0;
  const local = turnPoint(pointer, origin, -rotation);
  const size = (value: number): number => Math.max(step, Math.round(value / step) * step);
  const distance = Math.hypot(pointer.x - origin.x, pointer.y - origin.y);
  switch (shape.type) {
    case 'circle':
    case 'ring':
    case 'cone':
      return { ...shape, radius: size(distance) };
    case 'line':
      return { ...shape, length: size(local.x - origin.x) };
    case 'emanation':
      return { ...shape, radius: size(distance - shape.base.width / 2) };
    case 'ellipse':
      return {
        ...shape,
        radiusX: size(Math.abs(local.x - origin.x)),
        radiusY: size(Math.abs(local.y - origin.y)),
      };
    case 'rectangle': {
      // The opposite corner stays where it is
      const fixed = turnPoint(shape, origin, rotation);
      const corner = turnPoint(pointer, fixed, -rotation);
      const [width, height] = [size(corner.x - fixed.x), size(corner.y - fixed.y)];
      const center = turnPoint(
        { x: fixed.x + width / 2, y: fixed.y + height / 2 },
        fixed,
        rotation,
      );
      return { ...shape, x: center.x - width / 2, y: center.y - height / 2, width, height };
    }
    case 'polygon':
      return shape;
  }
}
