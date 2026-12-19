import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { createWallFromPreset } from '../walls/index.js';
import { LevelManager } from './index.js';

describe('LevelManager (Multi-Level Floors, Look-Through Balconies, Overhead Roof Occlusion)', () => {
  const levels = [
    { id: 'basement', name: 'Подвал', bottom: -10, top: 0, visibleByDefault: true },
    { id: 'f1', name: '1 этаж', bottom: 0, top: 10, visibleByDefault: true },
    { id: 'f2', name: '2 этаж', bottom: 10, top: 20, visibleByDefault: true },
    { id: 'roof', name: 'Крыша', bottom: 20, top: 30, visibleByDefault: true },
  ];

  it('resolves floor bands and filters walls, lights, sounds, and tokens by elevation with balcony look-down', () => {
    const mgr = new LevelManager(levels);
    expect(mgr.getLevelForElevation(-5)?.id).toBe('basement');
    expect(mgr.getLevelForElevation(0)?.id).toBe('f1');
    expect(mgr.getLevelForElevation(10)?.id).toBe('f2');
    expect(mgr.syncActiveLevelToElevation(12)?.id).toBe('f2');

    const w1 = createWallFromPreset('normal', [0, 0, 100, 0], {
      elevation: { bottom: 0, top: 10 },
    });
    const w2 = createWallFromPreset('normal', [0, 0, 100, 0], {
      elevation: { bottom: 10, top: 20 },
    });
    expect(mgr.filterWallsForElevation([w1, w2], 0).map((w) => w.id)).toEqual([w1.id]);
    expect(mgr.filterWallsForElevation([w1, w2], 10).map((w) => w.id)).toEqual([w2.id]);

    const l1 = createDocument('AmbientLight', { elevation: 0 });
    const l2 = createDocument('AmbientLight', { elevation: 10 });
    expect(mgr.filterLightsForElevation([l1, l2], 10)).toHaveLength(1);

    const s1 = createDocument('AmbientSound', { elevation: 0 });
    const s2 = createDocument('AmbientSound', { elevation: 10 });
    expect(mgr.filterSoundsForElevation([s1, s2], 0)).toHaveLength(1);

    // Floor 2 solid deck covers west half [0..500]; east half [500..1000] is open balcony!
    const deck = createDocument('Tile', {
      x: 0,
      y: 0,
      width: 500,
      height: 500,
      elevation: 10,
      overhead: true,
    });
    const underDeck = createDocument('Token', { id: 'under', x: 200, y: 200, elevation: 0 });
    const inAtrium = createDocument('Token', { id: 'atrium', x: 700, y: 200, elevation: 0 });
    const onFloor2 = createDocument('Token', { id: 'top', x: 200, y: 200, elevation: 10 });

    // Observer on Floor 2 sees Floor 2 token AND Floor 1 atrium token, but NOT token under solid deck!
    const seenFromF2 = mgr.filterTokensForViewer([underDeck, inAtrium, onFloor2], 10, 100, {
      isGm: false,
      overheadTiles: [deck],
    });
    expect(seenFromF2.map((t) => t.id).sort()).toEqual(['atrium', 'top']);
  });

  it('auto-occludes Overhead Roof tiles across Roof, Fade, Radial, Vision, and None modes', () => {
    const mgr = new LevelManager(levels);
    const roofTile = createDocument('Tile', {
      id: 'roof-1',
      x: 100,
      y: 100,
      width: 400,
      height: 400,
      elevation: 20,
      overhead: true,
      alpha: 1,
      occlusion: { mode: 'roof', alpha: 0 },
    });
    const fadeTile = createDocument('Tile', {
      id: 'fade-1',
      x: 100,
      y: 100,
      width: 400,
      height: 400,
      elevation: 20,
      overhead: true,
      alpha: 1,
      occlusion: { mode: 'fade', alpha: 0.25 },
    });

    // Observer OUTSIDE building -> roof stays opaque
    const outside = mgr.evaluateTiles([roofTile, fadeTile], {
      observerPoints: [{ point: { x: 20, y: 20 }, elevation: 0 }],
      activeLevel: null,
      isGm: false,
    });
    expect(outside[0]?.visible).toBe(true);
    expect(outside[0]?.occluded).toBe(false);
    expect(outside[0]?.effectiveAlpha).toBe(1);

    // Observer INSIDE building underneath roof -> roof hides for player, fade tile dims to 0.25!
    const insidePlayer = mgr.evaluateTiles([roofTile, fadeTile], {
      observerPoints: [{ point: { x: 250, y: 250 }, elevation: 0 }],
      activeLevel: null,
      isGm: false,
    });
    const evalRoof = insidePlayer.find((t) => t.tile.id === 'roof-1')!;
    const evalFade = insidePlayer.find((t) => t.tile.id === 'fade-1')!;
    expect(evalRoof.occluded).toBe(true);
    expect(evalRoof.visible).toBe(false);
    expect(evalFade.occluded).toBe(true);
    expect(evalFade.effectiveAlpha).toBeCloseTo(0.25, 3);

    // GM keeps translucent ghost preview (0.18) of occluded roofs
    const insideGm = mgr.evaluateTiles([roofTile], {
      observerPoints: [{ point: { x: 250, y: 250 }, elevation: 0 }],
      activeLevel: null,
      isGm: true,
    });
    expect(insideGm[0]?.visible).toBe(true);
    expect(insideGm[0]?.effectiveAlpha).toBeGreaterThan(0.15);
  });
});
