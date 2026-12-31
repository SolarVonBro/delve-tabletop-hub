import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import {
  boxBounds,
  boxPatch,
  inDrawOrder,
  objectBox,
  objectInRect,
  pointInBox,
  resizeBox,
  shiftPatch,
  sortBeyond,
  topmost,
} from './objectGeometry.js';

const box = { x: 100, y: 100, width: 200, height: 100, rotation: 0 };

describe('boxes of tiles and drawings', () => {
  it('turns a box about its centre', () => {
    const upright = boxBounds({ ...box, rotation: 90 });
    expect(upright.x).toBeCloseTo(150);
    expect(upright.y).toBeCloseTo(50);
    expect(upright.width).toBeCloseTo(100);
    expect(upright.height).toBeCloseTo(200);
    // Inside the turned box, outside the one that lies flat, and the other way round
    expect(pointInBox({ x: 200, y: 60 }, { ...box, rotation: 90 })).toBe(true);
    expect(pointInBox({ x: 200, y: 60 }, box)).toBe(false);
    expect(pointInBox({ x: 110, y: 150 }, { ...box, rotation: 90 })).toBe(false);
    expect(pointInBox({ x: 95, y: 150 }, box, 6)).toBe(true);
  });

  it('resizes with the opposite corner in place, turned or not', () => {
    expect(resizeBox(box, { x: 400, y: 260 })).toEqual({ ...box, width: 300, height: 160 });
    expect(resizeBox(box, { x: 0, y: 0 })).toEqual({ ...box, width: 8, height: 8 });
    const even = resizeBox(box, { x: 500, y: 210 }, true);
    expect([even.width, even.height]).toEqual([400, 200]);

    // At 90° the first corner is on the top right, and the free one is dragged down and to the left
    const turned = resizeBox({ ...box, rotation: 90 }, { x: 100, y: 350 });
    expect(turned.width).toBeCloseTo(300);
    expect(turned.height).toBeCloseTo(150);
    const bounds = boxBounds(turned);
    expect(bounds.x + bounds.width).toBeCloseTo(250);
    expect(bounds.y).toBeCloseTo(50);
  });

  it('stretches the points of a drawing with its box', () => {
    const drawing = createDocument('Drawing', {
      x: 100,
      y: 100,
      shape: { type: 'polygon', width: 200, height: 100, points: [0, 0, 200, 0, 100, 100] },
    });
    const patch = boxPatch('drawing', drawing, { ...box, width: 400, height: 50 });
    expect(patch).toMatchObject({
      shape: { width: 400, height: 50, points: [0, 0, 400, 0, 200, 50] },
    });
    expect(objectBox('note', createDocument('Note', {}))).toBeNull();
  });
});

describe('objects of the layers', () => {
  const frame = { x: 0, y: 0, width: 100, height: 100 };

  it('takes hold of what the frame touches', () => {
    const wall = (c: [number, number, number, number]) => createDocument('Wall', { c });
    expect(objectInRect('wall', wall([-50, 50, 150, 50]), frame)).toBe(true);
    expect(objectInRect('wall', wall([20, 20, 40, 40]), frame)).toBe(true);
    expect(objectInRect('wall', wall([-50, 90, 40, 190]), frame)).toBe(false);
    expect(objectInRect('light', createDocument('AmbientLight', { x: 50, y: 50 }), frame)).toBe(
      true,
    );
    expect(objectInRect('light', createDocument('AmbientLight', { x: 150, y: 50 }), frame)).toBe(
      false,
    );
    const region = createDocument('Region', {
      shapes: [
        { type: 'ellipse', x: 150, y: 50, radiusX: 60, radiusY: 10, rotation: 0, hole: false },
      ],
    });
    expect(objectInRect('region', region, frame)).toBe(true);
    region.shapes[0]!.hole = true;
    expect(objectInRect('region', region, frame)).toBe(false);
  });

  it('moves walls and regions with all their points', () => {
    expect(shiftPatch('wall', createDocument('Wall', { c: [0, 10, 20, 30] }), 5, -5)).toEqual({
      c: [5, 5, 25, 25],
    });
    const region = createDocument('Region', {
      shapes: [{ type: 'polygon', points: [0, 0, 10, 0, 10, 10], hole: false }],
    });
    expect(shiftPatch('region', region, 1, 2)).toMatchObject({
      shapes: [{ points: [1, 2, 11, 2, 11, 12] }],
    });
  });

  it('orders by elevation, then by `sort`, then as they were made', () => {
    const docs = [
      { id: 'high', elevation: 10, sort: 0 },
      { id: 'late', elevation: 0, sort: 5 },
      { id: 'first', elevation: 0, sort: 0 },
      { id: 'second', elevation: 0, sort: 0 },
    ];
    expect(inDrawOrder(docs).map(({ id }) => id)).toEqual(['first', 'second', 'late', 'high']);
    expect(topmost(docs, ({ elevation }) => elevation === 0)?.id).toBe('late');
    expect(topmost(docs, () => false)).toBeNull();

    const front = sortBeyond(docs, new Set(['first', 'second']), true);
    expect([...front]).toEqual([
      ['first', 6],
      ['second', 7],
    ]);
    expect([...sortBeyond(docs, new Set(['late', 'second']), false)]).toEqual([
      ['second', -2],
      ['late', -1],
    ]);
  });
});
