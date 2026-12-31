import type { RegionDocument, RegionShape, TokenDocument } from '../../documents/index.js';
import { shiftShape, turnShape, type ShapeBase, type ShapePoint } from './shapes.js';

/** Forms of the areas of spells and other effects. */
export const EFFECT_AREA_SHAPES = [
  'burst',
  'cone',
  'cube',
  'cylinder',
  'emanation',
  'line',
  'ring',
  'square',
] as const;
export type EffectAreaShape = (typeof EFFECT_AREA_SHAPES)[number];

export interface EffectArea {
  shape: EffectAreaShape;
  /** In units of the scene. */
  distance: number;
  /** Of a line; one square by default. */
  width?: number;
}

export const isEffectAreaShape = (value: unknown): value is EffectAreaShape =>
  EFFECT_AREA_SHAPES.some((shape) => shape === value);

interface AreaGrid {
  size: number;
  distance: number;
}

/** The area as a shape of a region (PF2e `shapeDataFromEffectArea`); an emanation goes around `base`. */
export function shapeOfArea(
  { shape, distance, width }: EffectArea,
  grid: AreaGrid,
  { x, y }: ShapePoint,
  base: ShapeBase = {
    x: x - grid.size / 2,
    y: y - grid.size / 2,
    width: grid.size,
    height: grid.size,
  },
): RegionShape {
  const pixels = (units: number): number => (units / Math.max(0.1, grid.distance)) * grid.size;
  const radius = pixels(distance);
  const hole = false;
  switch (shape) {
    case 'burst':
    case 'cylinder':
      return { type: 'circle', x, y, radius, hole };
    case 'cone':
      return { type: 'cone', x, y, radius, angle: 90, rotation: 0, hole };
    case 'cube':
    case 'square':
      return { type: 'rectangle', x, y, width: radius, height: radius, rotation: 0, hole };
    case 'emanation':
      return { type: 'emanation', base, radius, hole };
    case 'line':
      return {
        type: 'line',
        x,
        y,
        length: radius,
        width: width ? pixels(width) : grid.size,
        rotation: 0,
        hole,
      };
    case 'ring': {
      const half = Math.floor(grid.size / 2);
      return { type: 'ring', x, y, radius, innerWidth: half, outerWidth: half, hole };
    }
  }
}

/** Namespace of the flags in which a region remembers what it was made from. */
const AREA_FLAGS = 'delve';

export interface AreaOrigin {
  shape: EffectAreaShape | null;
  /** Message whose button has placed the area. */
  messageId: string | null;
}

export const areaFlags = ({ shape, messageId }: Partial<AreaOrigin>): RegionDocument['flags'] => ({
  [AREA_FLAGS]: { ...(shape ? { areaShape: shape } : {}), ...(messageId ? { messageId } : {}) },
});

/** What the area was made from; `shape` is `null` for a plain region. */
export function areaOrigin({ flags }: Pick<RegionDocument, 'flags'>): AreaOrigin {
  const { areaShape, messageId } = flags[AREA_FLAGS] ?? {};
  return {
    shape: isEffectAreaShape(areaShape) ? areaShape : null,
    messageId: typeof messageId === 'string' ? messageId : null,
  };
}

type TokenPlace = Pick<TokenDocument, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'elevation'>;

/** The region as it is after its token has moved, turned, grown or gone up; the same one if it has not. */
function carryRegion(
  region: RegionDocument,
  before: TokenPlace,
  after: TokenPlace,
  gridSize: number,
): RegionDocument {
  const centerOf = ({ x, y, width, height }: TokenPlace): ShapePoint => ({
    x: x + (width * gridSize) / 2,
    y: y + (height * gridSize) / 2,
  });
  const [from, to] = [centerOf(before), centerOf(after)];
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const turn = after.rotation - before.rotation;
  const rise = after.elevation - before.elevation;
  if (dx === 0 && dy === 0 && turn % 360 === 0 && rise === 0) return region;
  const { bottom, top } = region.elevation;
  return {
    ...region,
    shapes: region.shapes.map((shape) => turnShape(shiftShape(shape, dx, dy), turn, to)),
    elevation: {
      bottom: bottom === null ? null : bottom + rise,
      top: top === null ? null : top + rise,
    },
  };
}

/**
 * Regions follow the tokens they are attached to. A region that has changed otherwise at the same time stays
 * as it is; the same list comes back when nothing had to move.
 */
export function carryAttachedRegions(
  regions: readonly RegionDocument[],
  before: ReadonlyMap<string, TokenPlace>,
  after: ReadonlyMap<string, TokenPlace>,
  gridSize: number,
  changed: (region: RegionDocument) => boolean = () => false,
): readonly RegionDocument[] {
  let moved = false;
  const carried = regions.map((region) => {
    const { token } = region.attachment;
    const [from, to] = token ? [before.get(token), after.get(token)] : [];
    if (!from || !to || from === to || changed(region)) return region;
    const next = carryRegion(region, from, to, gridSize);
    if (next !== region) moved = true;
    return next;
  });
  return moved ? carried : regions;
}
