import { describe, expect, it } from 'vitest';
import {
  areaFlags,
  createDocument,
  shapeOfArea,
  type EffectAreaShape,
  type RegionDocument,
  type RegionShape,
} from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { createWallFromPreset, WallBvh } from '../walls/index.js';
import {
  coverRegion,
  drawnShape,
  pointInRegion,
  RegionPlacement,
  shapeMeasure,
  snapArea,
  tokensInRegion,
  wallTest,
  type WallTest,
} from './index.js';

const GRID: GridConfig = {
  type: 'square',
  size: 100,
  distance: 5,
  units: 'фт',
  color: '#c9b07a',
  alpha: 0.2,
  offsetX: 0,
  offsetY: 0,
  thickness: 1,
  style: 'solidLines',
  diagonals: '5-10-5',
};
const open: WallTest = () => false;

const area = (
  shape: EffectAreaShape,
  distance: number,
  at = { x: 2000, y: 2000 },
  patch: Partial<RegionShape> = {},
): RegionDocument =>
  createDocument('Region', {
    shapes: [{ ...shapeOfArea({ shape, distance }, GRID, at), ...patch } as RegionShape],
    flags: areaFlags({ shape }),
  });
const count = (region: RegionDocument, grid = GRID): number =>
  coverRegion(region, grid, open).covered.length;

describe('squares of effect areas (PF2e `coverage.ts`)', () => {
  it('counts bursts by the 5-10-5 rule', () => {
    expect([5, 10, 15, 20, 30].map((feet) => count(area('burst', feet)))).toEqual([
      4, 12, 24, 44, 96,
    ]);
    const cylinder = area('cylinder', 10);
    expect(count(cylinder)).toBe(12);
    // Another rule of the grid, another count
    expect(count(area('burst', 15), { ...GRID, diagonals: '5-5-5' })).toBe(36);
  });

  it('counts cones along the lines and the diagonals of the grid', () => {
    const cone = (feet: number, rotation: number, at = { x: 2000, y: 2000 }): number =>
      count(area('cone', feet, at, { rotation }));
    expect([15, 30, 60].map((feet) => cone(feet, 0))).toEqual([
      cone(15, 90),
      cone(30, 180),
      cone(60, 270),
    ]);
    expect([cone(15, 0), cone(15, 45)]).toEqual([8, 6]);
    expect([cone(30, 0), cone(30, 45)]).toEqual([28, 24]);
    expect([cone(60, 0), cone(60, 45)]).toEqual([104, 96]);
    // From the side of a square instead of its corner
    expect(cone(15, 0, { x: 2000, y: 2050 })).toBe(7);
    expect(cone(30, 0, { x: 2000, y: 2050 })).toBe(26);
  });

  it('counts lines and emanations', () => {
    const line = (feet: number, rotation = 0) =>
      count(area('line', feet, { x: 2000, y: 2050 }, { rotation }));
    expect([line(30), line(60)]).toEqual([6, 12]);
    expect(count(area('emanation', 5, { x: 2050, y: 2050 }))).toBe(9);
    expect(count(area('emanation', 10, { x: 2050, y: 2050 }))).toBe(21);
    // Around a Large creature
    const base = { x: 2000, y: 2000, width: 200, height: 200 };
    const large = createDocument('Region', {
      shapes: [shapeOfArea({ shape: 'emanation', distance: 5 }, GRID, { x: 0, y: 0 }, base)],
    });
    expect(count(large)).toBe(16);
  });

  it('cuts off what lies behind a wall, but not behind one the origin stands on', () => {
    const wall = createWallFromPreset('normal', [2100, 1500, 2100, 2500]);
    const blocked = wallTest(new WallBvh([wall]));
    const { covered, blocked: behind } = coverRegion(area('burst', 15), GRID, blocked);
    expect([covered.length, behind.length]).toEqual([18, 6]);
    expect(behind.every(({ col }) => col >= 21)).toBe(true);

    // Only walls that stop a movement count; a plain region ignores them until it is told otherwise
    const seen = wallTest(new WallBvh([{ ...wall, move: 'none' }]));
    expect(coverRegion(area('burst', 15), GRID, seen).blocked).toEqual([]);
    const square = createDocument('Region', {
      shapes: [{ type: 'rectangle', x: 1900, y: 1900, width: 400, height: 200 }],
    });
    expect(coverRegion(square, GRID, blocked).blocked).toEqual([]);
    square.restriction = { enabled: true, type: 'move', priority: 0 };
    expect(coverRegion(square, GRID, blocked).covered).toHaveLength(4 + 4);
    const aside = createDocument('Region', {
      restriction: square.restriction,
      shapes: [{ type: 'rectangle', x: 1700, y: 1900, width: 600, height: 200 }],
    });
    expect(coverRegion(aside, GRID, blocked).covered).toHaveLength(8);
    expect(coverRegion(aside, GRID, blocked).blocked).toHaveLength(4);
    expect(pointInRegion({ x: 2050, y: 1950 }, 0, aside, blocked)).toBe(true);
    expect(pointInRegion({ x: 2150, y: 1950 }, 0, aside, blocked)).toBe(false);
    expect(pointInRegion({ x: 2150, y: 1950 }, 0, aside)).toBe(true);
  });

  it('finds the tokens on the squares', () => {
    const token = (id: string, x: number, y: number, extra: object = {}) =>
      createDocument('Token', { x, y, ...extra }, { id });
    const region = { ...area('burst', 10), elevation: { bottom: 0, top: 10 } };
    const hit = tokensInRegion(
      region,
      [
        token('near', 2000, 2000),
        token('edge', 2100, 2100),
        token('large', 2200, 1900, { width: 2, height: 2 }),
        token('touching', 1600, 1700, { width: 3, height: 3 }),
        token('above', 2000, 2000, { elevation: 40 }),
      ],
      GRID,
      open,
    );
    expect(hit.map(({ id }) => id)).toEqual(['near', 'touching']);
  });
});

describe('placing and drawing regions', () => {
  it('lets each area stand where its rules allow', () => {
    const at = (shape: EffectAreaShape) => {
      const { x, y } = snapArea(
        { x: 2060, y: 2010 },
        shapeOfArea({ shape, distance: 10 }, GRID, { x: 0, y: 0 }),
        GRID,
      );
      return [x, y];
    };
    expect(at('burst')).toEqual([2100, 2000]);
    expect(at('cone')).toEqual([2050, 2000]);
    expect(at('line')).toEqual([2050, 2000]);
    expect(at('emanation')).toEqual([2050, 2050]);
  });

  it('puts a cone down in two steps and everything else in one', () => {
    const keys = { free: false, freeTurn: false };
    const cone = new RegionPlacement(area('cone', 30));
    cone.move({ x: 1010, y: 990 }, GRID, keys);
    expect(cone.region.shapes[0]).toMatchObject({ x: 1000, y: 1000, rotation: 0 });
    expect(cone.confirm(false)).toBe(false);
    cone.move({ x: 1020, y: 1500 }, GRID, keys);
    expect(cone.region.shapes[0]).toMatchObject({ x: 1000, y: 1000, rotation: 90 });
    cone.move({ x: 1300, y: 1200 }, GRID, { free: false, freeTurn: true });
    expect((cone.region.shapes[0] as { rotation: number }).rotation).toBeCloseTo(33.69, 1);
    // A right click goes back to moving the origin, the next one gives up
    expect(cone.stepBack()).toBe(true);
    expect(cone.stepBack()).toBe(false);
    cone.turn(1, false);
    expect(cone.region.shapes[0]).toMatchObject({ rotation: 90 });
    expect(cone.confirm(true)).toBe(true);

    const burst = new RegionPlacement(area('burst', 20));
    burst.move({ x: 1040, y: 960 }, GRID, { free: true, freeTurn: false });
    expect(burst.region.shapes[0]).toMatchObject({ x: 1040, y: 960 });
    expect(burst.confirm(false)).toBe(true);
  });

  it('draws shapes in whole squares, and any size with Shift', () => {
    const options = { grid: GRID, hole: false, base: null, free: false, even: false, aimed: true };
    const from = { x: 1000, y: 1000 };
    expect(drawnShape('cone', from, { x: 1290, y: 1010 }, options)).toMatchObject({
      radius: 300,
      rotation: 0,
    });
    expect(drawnShape('line', from, { x: 700, y: 1000 }, options)).toMatchObject({
      length: 300,
      width: 100,
      rotation: 180,
    });
    expect(
      drawnShape('circle', from, { x: 1290, y: 1000 }, { ...options, free: true }),
    ).toMatchObject({ radius: 290 });
    expect(
      drawnShape('rectangle', from, { x: 1300, y: 900 }, { ...options, even: true }),
    ).toMatchObject({ x: 1000, y: 700, width: 300, height: 300 });
    const base = { x: 900, y: 900, width: 200, height: 200 };
    expect(drawnShape('emanation', from, { x: 1310, y: 1000 }, { ...options, base })).toMatchObject(
      {
        base,
        radius: 200,
      },
    );
    expect(drawnShape('polygon', from, from, options)).toBeNull();
  });

  it('says the size of a shape', () => {
    const size = (shape: EffectAreaShape, distance: number, width?: number) =>
      shapeMeasure(shapeOfArea({ shape, distance, width }, GRID, { x: 0, y: 0 }), GRID, 'фт');
    expect(size('burst', 20)).toBe('20 фт');
    expect(size('line', 60)).toBe('60 фт');
    expect(size('line', 60, 10)).toBe('60 × 10 фт');
    expect(size('square', 15)).toBe('15 × 15 фт');
  });
});
