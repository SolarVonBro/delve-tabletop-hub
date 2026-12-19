import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { WallBvh, createWallFromPreset } from '../walls/index.js';
import {
  evaluateTemplateArea,
  getTokensAffectedByTemplate,
  snapTemplatePlacement,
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
  diagonals: '5-10-5',
};

describe('Measured Templates (PF2e Bursts, Emanations, Cones, Rays, Wall LOE, Auto-Target)', () => {
  it('snaps origins to grid intersections and cones to 45° PF2e axes', () => {
    expect(snapTemplatePlacement({ x: 242, y: 368 }, 'circle', 13, GRID)).toEqual({
      x: 200,
      y: 400,
      direction: 13,
    });
    expect(snapTemplatePlacement({ x: 242, y: 368 }, 'cone', 62, GRID)).toEqual({
      x: 200,
      y: 400,
      direction: 45,
    });
  });

  it('produces exact official PF2e Burst square counts (5ft=4, 10ft=12, 15ft=32, 20ft=52)', () => {
    const burst = (ft: number) =>
      evaluateTemplateArea(
        createDocument('MeasuredTemplate', { t: 'circle', x: 1000, y: 1000, distance: ft }),
        GRID,
      ).affectedCells.length;

    expect(burst(5)).toBe(4);
    expect(burst(10)).toBe(12);
    expect(burst(15)).toBe(32);
    expect(burst(20)).toBe(52);
  });

  it('supports Emanations around Large tokens, Cones, Rays, Wall LOE blocking, and Auto-Target token detection', () => {
    // 5-ft Emanation around a 2x2 Large token excluding caster covers the 12 surrounding ring squares
    const emanation = evaluateTemplateArea(
      createDocument('MeasuredTemplate', { t: 'circle', x: 500, y: 500, distance: 5 }),
      GRID,
      {
        emanationOriginRect: { x: 400, y: 400, width: 200, height: 200 },
        excludeOriginRect: true,
      },
    );
    expect(emanation.affectedCells).toHaveLength(12);

    // 15-ft 90° Cone facing East (direction = 90)
    const cone = createDocument('MeasuredTemplate', {
      t: 'cone',
      x: 500,
      y: 500,
      distance: 15,
      direction: 90,
      angle: 90,
    });
    const coneArea = evaluateTemplateArea(cone, GRID);
    expect(coneArea.affectedCells.length).toBeGreaterThanOrEqual(6);

    // 30-ft Ray/Line facing East (width 5ft)
    const ray = createDocument('MeasuredTemplate', {
      t: 'ray',
      x: 500,
      y: 550,
      distance: 30,
      direction: 90,
      width: 5,
    });
    expect(evaluateTemplateArea(ray, GRID).affectedCells).toHaveLength(6);

    // Wall Line of Effect shields goblin behind solid wall from Fireball!
    const wall = createWallFromPreset('normal', [700, 300, 700, 700]);
    const bvh = new WallBvh([wall]);
    const fireball = createDocument('MeasuredTemplate', {
      t: 'circle',
      x: 600,
      y: 500,
      distance: 20,
    });

    const exposedGoblin = createDocument('Token', { id: 'gob-open', x: 500, y: 400 });
    const shieldedGoblin = createDocument('Token', { id: 'gob-safe', x: 700, y: 400 });
    const hiddenGoblin = createDocument('Token', { id: 'gob-hid', x: 500, y: 500, hidden: true });

    const hitsPlayer = getTokensAffectedByTemplate(
      fireball,
      [exposedGoblin, shieldedGoblin, hiddenGoblin],
      GRID,
      { bvh, isGm: false },
    );
    expect(hitsPlayer.map((t) => t.id)).toEqual(['gob-open']);

    const hitsGm = getTokensAffectedByTemplate(
      fireball,
      [exposedGoblin, shieldedGoblin, hiddenGoblin],
      GRID,
      { bvh, isGm: true },
    );
    expect(hitsGm.map((t) => t.id).sort()).toEqual(['gob-hid', 'gob-open']);
  });
});
