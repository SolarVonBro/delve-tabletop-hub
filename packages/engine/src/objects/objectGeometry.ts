import {
  shapeBounds,
  shapeOrigin,
  shiftShape,
  type AmbientLightDocument,
  type AmbientSoundDocument,
  type DrawingDocument,
  type NoteDocument,
  type RegionDocument,
  type RegionShape,
  type TileDocument,
  type WallDocument,
} from '@delve/shared';
import type { Point, Rect } from '../math/index.js';

/** Documents of the scene that are selected and moved on a layer of their own (tokens have their manager). */
export interface PlaceableDocs {
  wall: WallDocument;
  light: AmbientLightDocument;
  sound: AmbientSoundDocument;
  region: RegionDocument;
  tile: TileDocument;
  note: NoteDocument;
  drawing: DrawingDocument;
}
export type PlaceableKind = keyof PlaceableDocs;
export type PlaceableDoc = PlaceableDocs[PlaceableKind];

/** A rectangle turned about its centre, clockwise in degrees: what a tile or a drawing takes up. */
export interface PlacedBox extends Rect {
  rotation: number;
}

/** The smallest side of a box that is resized by hand. */
const MIN_BOX_SIDE = 8;

function rotatePoint(point: Point, center: Point, degrees: number): Point {
  if (degrees % 360 === 0) return { ...point };
  const angle = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}

const centerOf = ({ x, y, width, height }: Rect): Point => ({
  x: x + width * 0.5,
  y: y + height * 0.5,
});

/** Corners of the box on the map: top left, top right, bottom right, bottom left. */
export function boxCorners(box: PlacedBox): [Point, Point, Point, Point] {
  const { x, y, width, height, rotation } = box;
  const center = centerOf(box);
  const corner = (px: number, py: number): Point => rotatePoint({ x: px, y: py }, center, rotation);
  return [corner(x, y), corner(x + width, y), corner(x + width, y + height), corner(x, y + height)];
}

/** The upright rectangle around the turned box. */
export function boxBounds(box: PlacedBox): Rect {
  const corners = boxCorners(box);
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Where a point lies in the box, from 0 to 1 along its sides. */
export function boxShare(point: Point, box: PlacedBox): { u: number; v: number } {
  const { x, y } = rotatePoint(point, centerOf(box), -box.rotation);
  return { u: (x - box.x) / box.width, v: (y - box.y) / box.height };
}

export function pointInBox(point: Point, box: PlacedBox, margin = 0): boolean {
  const { x, y } = rotatePoint(point, centerOf(box), -box.rotation);
  return (
    x >= box.x - margin &&
    x <= box.x + box.width + margin &&
    y >= box.y - margin &&
    y <= box.y + box.height + margin
  );
}

/** The box with its bottom right corner under the pointer; the opposite corner stays where it is. */
export function resizeBox(box: PlacedBox, pointer: Point, keepRatio = false): PlacedBox {
  const fixed = boxCorners(box)[0];
  const local = rotatePoint(pointer, fixed, -box.rotation);
  let width = Math.max(MIN_BOX_SIDE, local.x - fixed.x);
  let height = Math.max(MIN_BOX_SIDE, local.y - fixed.y);
  if (keepRatio) {
    const scale = Math.max(width / box.width, height / box.height);
    width = box.width * scale;
    height = box.height * scale;
  }
  const center = rotatePoint(
    { x: fixed.x + width * 0.5, y: fixed.y + height * 0.5 },
    fixed,
    box.rotation,
  );
  return {
    x: center.x - width * 0.5,
    y: center.y - height * 0.5,
    width,
    height,
    rotation: box.rotation,
  };
}

/** What a tile or a drawing takes up; `null` for the kinds that have no size of their own. */
export function objectBox(kind: PlaceableKind, doc: PlaceableDoc): PlacedBox | null {
  if (kind === 'tile') {
    const { x, y, width, height, rotation } = doc as TileDocument;
    return { x, y, width, height, rotation };
  }
  if (kind === 'drawing') {
    const { x, y, shape, rotation } = doc as DrawingDocument;
    return {
      x,
      y,
      width: Math.max(1, shape.width),
      height: Math.max(1, shape.height),
      rotation,
    };
  }
  return null;
}

/** Changes that give a tile or a drawing this box; the points of a drawing are stretched with it. */
export function boxPatch(
  kind: 'drawing',
  doc: DrawingDocument,
  box: PlacedBox,
): Partial<DrawingDocument>;
export function boxPatch(
  kind: 'tile' | 'drawing',
  doc: TileDocument | DrawingDocument,
  box: PlacedBox,
): Partial<TileDocument> | Partial<DrawingDocument>;
export function boxPatch(
  kind: 'tile' | 'drawing',
  doc: TileDocument | DrawingDocument,
  box: PlacedBox,
): Partial<TileDocument> | Partial<DrawingDocument> {
  const { x, y, width, height } = box;
  if (kind === 'tile') return { x, y, width, height };
  const { shape } = doc as DrawingDocument;
  const scaleX = width / Math.max(1, shape.width);
  const scaleY = height / Math.max(1, shape.height);
  const points = shape.points.map((value, i) => value * (i % 2 === 0 ? scaleX : scaleY));
  return { x, y, shape: { ...shape, width, height, points } };
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

/** Liang–Barsky: whether any part of the segment lies in the rectangle. */
function segmentInRect([x1, y1, x2, y2]: WallDocument['c'], rect: Rect): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let from = 0;
  let to = 1;
  for (const [delta, room] of [
    [-dx, x1 - rect.x],
    [dx, rect.x + rect.width - x1],
    [-dy, y1 - rect.y],
    [dy, rect.y + rect.height - y1],
  ] as const) {
    if (delta === 0) {
      if (room < 0) return false;
      continue;
    }
    const at = room / delta;
    if (delta < 0) from = Math.max(from, at);
    else to = Math.min(to, at);
    if (from > to) return false;
  }
  return true;
}

/** Whether a selection frame takes hold of the object. */
export function objectInRect(kind: PlaceableKind, doc: PlaceableDoc, rect: Rect): boolean {
  if (kind === 'wall') return segmentInRect((doc as WallDocument).c, rect);
  if (kind === 'region') {
    return (doc as RegionDocument).shapes.some(
      (shape) => !shape.hole && overlaps(rect, shapeBounds(shape)),
    );
  }
  const box = objectBox(kind, doc);
  if (box) return overlaps(rect, boxBounds(box));
  const { x, y } = doc as NoteDocument;
  return overlaps(rect, { x, y, width: 0, height: 0 });
}

/** Corners go to the corners of the grid, the middles of round shapes to where these may stand. */
export function regionAnchor(shape: RegionShape): Point {
  if (shape.type === 'polygon') return { x: shape.points[0]!, y: shape.points[1]! };
  if (shape.type === 'rectangle') return { x: shape.x, y: shape.y };
  return shapeOrigin(shape);
}

/** The point of an object that is put on the grid when the object is moved. */
export function objectOrigin(kind: PlaceableKind, doc: PlaceableDoc): Point {
  if (kind === 'wall') {
    const [x, y] = (doc as WallDocument).c;
    return { x, y };
  }
  if (kind === 'region') {
    const [first] = (doc as RegionDocument).shapes;
    return first ? regionAnchor(first) : { x: 0, y: 0 };
  }
  const { x, y } = doc as NoteDocument;
  return { x, y };
}

/** Changes that move the object by this much. */
export function shiftPatch(
  kind: PlaceableKind,
  doc: PlaceableDoc,
  dx: number,
  dy: number,
): Partial<PlaceableDoc> {
  if (kind === 'wall') {
    const [x1, y1, x2, y2] = (doc as WallDocument).c;
    return { c: [x1 + dx, y1 + dy, x2 + dx, y2 + dy] };
  }
  if (kind === 'region') {
    return { shapes: (doc as RegionDocument).shapes.map((shape) => shiftShape(shape, dx, dy)) };
  }
  const { x, y } = doc as NoteDocument;
  return { x: x + dx, y: y + dy };
}

interface Sorted {
  elevation: number;
  sort: number;
}

/** The order things of one layer are drawn in, the topmost last. */
export function inDrawOrder<T extends Sorted>(docs: readonly T[]): T[] {
  return docs
    .map((doc, at) => ({ doc, at }))
    .sort((a, b) => a.doc.elevation - b.doc.elevation || a.doc.sort - b.doc.sort || a.at - b.at)
    .map(({ doc }) => doc);
}

/** The thing on top among those that pass the test. */
export function topmost<T extends Sorted>(docs: readonly T[], test: (doc: T) => boolean): T | null {
  return inDrawOrder(docs.filter(test)).at(-1) ?? null;
}

/**
 * New `sort` values that bring the chosen things in front of all others or send them behind; their order
 * among themselves stays.
 */
export function sortBeyond(
  docs: readonly { id: string; sort: number }[],
  chosen: ReadonlySet<string>,
  toFront: boolean,
): Map<string, number> {
  const others = docs.filter((doc) => !chosen.has(doc.id)).map((doc) => doc.sort);
  const moved = docs.filter((doc) => chosen.has(doc.id)).sort((a, b) => a.sort - b.sort);
  const edge = others.length === 0 ? 0 : toFront ? Math.max(...others) : Math.min(...others);
  return new Map(
    moved.map((doc, i) => [doc.id, toFront ? edge + 1 + i : edge - moved.length + i] as const),
  );
}
