import { describe, expect, it } from 'vitest';
import { createDocument, type RegionShape } from '../../documents/index.js';
import {
  areaFlags,
  areaOrigin,
  carryAttachedRegions,
  pointInShape,
  pointInShapes,
  resizeShape,
  shapeBounds,
  shapeHandles,
  shapeOfArea,
  shapeOrigin,
  turnShape,
} from './index.js';

const hole = false;
const near = (value: number, wanted: number) => expect(value).toBeCloseTo(wanted, 5);

describe('shapes of regions', () => {
  it('knows what lies in each of them', () => {
    const inside = (shape: RegionShape, x: number, y: number) => pointInShape({ x, y }, shape);
    const cone: RegionShape = {
      type: 'cone',
      x: 0,
      y: 0,
      radius: 100,
      angle: 90,
      rotation: 90,
      hole,
    };
    expect([inside(cone, 0, 90), inside(cone, 60, 61), inside(cone, 61, 60)]).toEqual([
      true,
      true,
      false,
    ]);
    expect(inside(cone, 0, 101)).toBe(false);
    const line: RegionShape = {
      type: 'line',
      x: 0,
      y: 0,
      length: 100,
      width: 20,
      rotation: 180,
      hole,
    };
    expect([inside(line, -99, 9), inside(line, 1, 0), inside(line, -50, 11)]).toEqual([
      true,
      false,
      false,
    ]);
    const ring: RegionShape = {
      type: 'ring',
      x: 0,
      y: 0,
      radius: 100,
      innerWidth: 10,
      outerWidth: 20,
      hole,
    };
    expect([89, 91, 119, 121].map((x) => inside(ring, x, 0))).toEqual([false, true, true, false]);
    const base = { x: 0, y: 0, width: 100, height: 100 };
    const emanation: RegionShape = { type: 'emanation', base, radius: 50, hole };
    expect([inside(emanation, 50, 149), inside(emanation, 140, 140)]).toEqual([true, false]);
    const turned: RegionShape = { type: 'rectangle', ...base, height: 20, rotation: 90, hole };
    expect([inside(turned, 50, 55), inside(turned, 5, 5)]).toEqual([true, false]);

    const whole: RegionShape = { type: 'circle', x: 0, y: 0, radius: 100, hole };
    const cut: RegionShape = { ...whole, radius: 50, hole: true };
    expect(pointInShapes({ x: 70, y: 0 }, [whole, cut])).toBe(true);
    expect(pointInShapes({ x: 10, y: 0 }, [whole, cut])).toBe(false);
  });

  it('turns shapes about themselves or about something else', () => {
    const cone: RegionShape = {
      type: 'cone',
      x: 100,
      y: 0,
      radius: 50,
      angle: 90,
      rotation: 350,
      hole,
    };
    expect(turnShape(cone, 20)).toMatchObject({ x: 100, y: 0, rotation: 10 });
    const around = turnShape(cone, 90, { x: 0, y: 0 }) as typeof cone & { type: 'cone' };
    near(around.x, 0);
    near(around.y, 100);
    expect(around.rotation).toBe(80);
    const triangle: RegionShape = { type: 'polygon', points: [0, 0, 10, 0, 10, 10], hole };
    expect(turnShape(triangle, 360)).toBe(triangle);
    const bounds = shapeBounds(
      turnShape({ type: 'rectangle', x: 0, y: 0, width: 100, height: 20, rotation: 0, hole }, 90),
    );
    near(bounds.width, 20);
    near(bounds.x, 40);
  });

  it('gives handles and resizes by them', () => {
    const line: RegionShape = {
      type: 'line',
      x: 0,
      y: 0,
      length: 100,
      width: 20,
      rotation: 90,
      hole,
    };
    const [move, resize, rotate] = shapeHandles(line, 30);
    expect(move).toMatchObject({ kind: 'move', x: 0, y: 0 });
    near(resize!.y, 100);
    near(rotate!.y, 130);
    expect(resizeShape(line, { x: 3, y: 160 }, 50)).toMatchObject({ length: 150 });
    const rect: RegionShape = {
      type: 'rectangle',
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      rotation: 0,
      hole,
    };
    expect(resizeShape(rect, { x: 210, y: 95 }, 10)).toMatchObject({
      x: 0,
      y: 0,
      width: 210,
      height: 100,
    });
    const base = { x: 0, y: 0, width: 100, height: 100 };
    expect(
      resizeShape({ type: 'emanation', base, radius: 50, hole }, { x: 300, y: 50 }, 50),
    ).toMatchObject({ radius: 200 });
    expect(shapeHandles({ type: 'polygon', points: [0, 0, 9, 0, 9, 9], hole }, 9)).toHaveLength(1);
  });
});

describe('areas of effects', () => {
  const grid = { size: 100, distance: 5 };

  it('become shapes, and remember what they were made from', () => {
    const at = { x: 500, y: 500 };
    expect(shapeOfArea({ shape: 'burst', distance: 20 }, grid, at)).toMatchObject({
      type: 'circle',
      radius: 400,
    });
    expect(shapeOfArea({ shape: 'line', distance: 60 }, grid, at)).toMatchObject({
      length: 1200,
      width: 100,
    });
    expect(shapeOfArea({ shape: 'line', distance: 60, width: 10 }, grid, at)).toMatchObject({
      width: 200,
    });
    expect(shapeOfArea({ shape: 'emanation', distance: 5 }, grid, at)).toMatchObject({
      base: { x: 450, y: 450, width: 100, height: 100 },
    });
    expect(shapeOfArea({ shape: 'ring', distance: 10 }, grid, at)).toMatchObject({
      innerWidth: 50,
      outerWidth: 50,
    });
    expect(areaOrigin({ flags: areaFlags({ shape: 'cone', messageId: 'm' }) })).toEqual({
      shape: 'cone',
      messageId: 'm',
    });
    expect(areaOrigin({ flags: { delve: { areaShape: 'blob' } } })).toEqual({
      shape: null,
      messageId: null,
    });
  });

  it('go, turn and rise with the token they are attached to', () => {
    const token = (patch: object = {}) =>
      createDocument('Token', { x: 0, y: 0, ...patch }, { id: 't' });
    const region = createDocument('Region', {
      attachment: { token: 't' },
      elevation: { bottom: 0, top: 10 },
      shapes: [{ type: 'cone', x: 50, y: 50, radius: 300, angle: 90, rotation: 0 }],
    });
    const free = createDocument('Region', { shapes: region.shapes });
    const carry = (to: object, changed?: () => boolean) =>
      carryAttachedRegions(
        [region, free],
        new Map([['t', token()]]),
        new Map([['t', token(to)]]),
        100,
        changed,
      );
    const [moved, other] = carry({ x: 200, y: 100, rotation: 90, elevation: 20 });
    expect(moved).toMatchObject({
      elevation: { bottom: 20, top: 30 },
      shapes: [{ x: 250, y: 150, rotation: 90 }],
    });
    expect(other).toBe(free);
    // Nothing to do, or already done by somebody else
    expect(carry({})[0]).toBe(region);
    expect(carry({ x: 300 }, () => true)[0]).toBe(region);
    expect(shapeOrigin(moved!.shapes[0]!)).toEqual({ x: 250, y: 150 });
  });
});
