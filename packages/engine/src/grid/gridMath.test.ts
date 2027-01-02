import { describe, expect, it } from 'vitest';
import { GRID_TYPES, type GridType } from '@delve/shared';
import {
  calibrateGridFromTwoPoints,
  cellToWorldCenter,
  fitGridToImage,
  getCellPolygon,
  getHexRadius,
  getTokenFootprint,
  getVisibleGridCells,
  measureGridDistance,
  snapTokenPosition,
  worldToCell,
  type GridConfig,
} from './index.js';

function makeGrid(type: GridType, overrides: Partial<GridConfig> = {}): GridConfig {
  return {
    type,
    size: 100,
    distance: 5,
    units: 'фт',
    color: '#c9b07a',
    alpha: 0.25,
    offsetX: 0,
    offsetY: 0,
    thickness: 1,
    style: 'solidLines',
    diagonals: '5-10-5',
    ...overrides,
  };
}

describe('Grid Math (All 6 Foundry Grids, PF2e 5-10-5 Distance, 2-Point Calibrator)', () => {
  it('round-trips cellToWorldCenter <-> worldToCell across all 6 grid types including offsets and negative coords', () => {
    for (const type of GRID_TYPES) {
      const grid = makeGrid(type, { size: 100, offsetX: 17, offsetY: 23 });
      for (const col of [-2, -1, 0, 1, 2, 5]) {
        for (const row of [-2, -1, 0, 1, 2, 5]) {
          const center = cellToWorldCenter({ col, row }, grid);
          const resolved = worldToCell(center, grid);
          expect(resolved).toEqual({ col, row });
        }
      }
    }
  });

  it('produces exact 4-vertex squares and 6-vertex equidistant hex polygons', () => {
    const sqPoly = getCellPolygon({ col: 2, row: 3 }, makeGrid('square', { size: 100 }));
    expect(sqPoly).toHaveLength(4);
    expect(sqPoly[0]).toEqual({ x: 200, y: 300 });
    expect(sqPoly[2]).toEqual({ x: 300, y: 400 });

    const hexTypes: GridType[] = ['hex-odd-r', 'hex-even-r', 'hex-odd-q', 'hex-even-q'];
    for (const type of hexTypes) {
      const grid = makeGrid(type, { size: 100 });
      const center = cellToWorldCenter({ col: 3, row: 4 }, grid);
      const poly = getCellPolygon({ col: 3, row: 4 }, grid);
      expect(poly).toHaveLength(6);
      const R = getHexRadius(100);
      for (const v of poly) {
        expect(Math.hypot(v.x - center.x, v.y - center.y)).toBeCloseTo(R, 4);
      }
    }
  });

  it('calculates exact PF2e 5-10-5 alternating diagonals, 5-5-5, Euclidean, Manhattan, and Hex distances', () => {
    const sq5105 = makeGrid('square', { size: 100, distance: 5, diagonals: '5-10-5' });
    const origin = { x: 50, y: 50 };

    // 1 diagonal = 5ft, 2 diagonals = 15ft, 3 diagonals = 20ft, 4 diagonals = 30ft
    expect(measureGridDistance(origin, { x: 150, y: 150 }, sq5105)).toBe(5);
    expect(measureGridDistance(origin, { x: 250, y: 250 }, sq5105)).toBe(15);
    expect(measureGridDistance(origin, { x: 350, y: 350 }, sq5105)).toBe(20);
    expect(measureGridDistance(origin, { x: 450, y: 450 }, sq5105)).toBe(30);
    // 4 right + 2 down => 2 straight + 2 diag = 2 + 2 + 1 = 5 squares = 25ft
    expect(measureGridDistance(origin, { x: 450, y: 250 }, sq5105)).toBe(25);

    expect(
      measureGridDistance(origin, { x: 250, y: 250 }, makeGrid('square', { diagonals: '5-5-5' })),
    ).toBe(10);
    expect(
      measureGridDistance(
        origin,
        { x: 250, y: 250 },
        makeGrid('square', { diagonals: 'manhattan' }),
      ),
    ).toBe(20);
    expect(
      measureGridDistance(
        origin,
        { x: 350, y: 450 },
        makeGrid('square', { diagonals: 'euclidean' }),
      ),
    ).toBeCloseTo(25, 4);

    // Hex grid neighbor distance = 5ft, 2 steps = 10ft
    const hex = makeGrid('hex-odd-r', { size: 100, distance: 5 });
    const c0 = cellToWorldCenter({ col: 2, row: 2 }, hex);
    const c1 = cellToWorldCenter({ col: 3, row: 2 }, hex);
    const c2 = cellToWorldCenter({ col: 4, row: 2 }, hex);
    expect(measureGridDistance(c0, c1, hex)).toBe(5);
    expect(measureGridDistance(c0, c2, hex)).toBe(10);
  });

  it('snaps Tiny (half-grid), Medium, Large, Gargantuan, hex tokens, and Shift free-move accurately', () => {
    const sq = makeGrid('square', { size: 100 });

    // Tiny 0.5x0.5 snaps to 50px half-grid
    expect(snapTokenPosition(138, 162, 0.5, 0.5, sq)).toEqual({ x: 150, y: 150 });
    // Medium 1x1 snaps to 100px cell corner
    expect(snapTokenPosition(138, 162, 1, 1, sq)).toEqual({ x: 100, y: 200 });
    // Shift freeMove disables snapping
    expect(snapTokenPosition(138, 162, 1, 1, sq, true)).toEqual({ x: 138, y: 162 });

    // Footprints
    expect(getTokenFootprint(0, 0, 0.5, 0.5, sq).occupiedCells).toHaveLength(1);
    expect(getTokenFootprint(0, 0, 2, 2, sq).occupiedCells).toHaveLength(4);
    expect(getTokenFootprint(0, 0, 4, 4, sq).occupiedCells).toHaveLength(16);

    // Hex 3x3 Huge footprint covers center + 6 surrounding hexes = 7 hexes
    const hexFootprint = getTokenFootprint(200, 200, 3, 3, makeGrid('hex-odd-r', { size: 100 }));
    expect(hexFootprint.occupiedCells).toHaveLength(7);
  });

  it('calibrates square and hex grids accurately from 2 points and image dimensions', () => {
    // 1x1 cell calibration with offset (24, 18) and cell size 70px
    const calSq = calibrateGridFromTwoPoints({ x: 24, y: 18 }, { x: 94, y: 88 }, 'square');
    expect(calSq).toEqual({ size: 70, offsetX: 24, offsetY: 18 });

    // 5x5 multi-cell calibration for high precision on scanned battlemaps
    const cal5 = calibrateGridFromTwoPoints({ x: 150, y: 220 }, { x: 525, y: 595 }, 'square', 5, 5);
    expect(cal5.size).toBe(75);
    expect(cal5.offsetX).toBe(0);
    expect(cal5.offsetY).toBe(70);

    // Fit directly to 4000x3000 image with 40x30 squares
    expect(fitGridToImage(4000, 3000, 40, 30, 'square')).toEqual({
      size: 100,
      offsetX: 0,
      offsetY: 0,
    });

    // Viewport culling returns only cells intersecting camera bounds
    const visible = getVisibleGridCells(
      { minX: 1000, minY: 1000, maxX: 1500, maxY: 1400 },
      makeGrid('square', { size: 100 }),
    );
    expect(visible.length).toBeLessThanOrEqual(40);
  });
});
