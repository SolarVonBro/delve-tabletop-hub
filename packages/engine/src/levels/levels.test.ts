import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { createWallFromPreset } from '../walls/index.js';
import { LevelManager, stackAmongTokens } from './index.js';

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

  describe('tiles above tokens', () => {
    const roofTile = (occlusion: object, extra: object = {}) =>
      createDocument('Tile', {
        x: 100,
        y: 100,
        width: 400,
        height: 400,
        elevation: 20,
        occlusion,
        ...extra,
      });
    const token = (x: number, y: number, extra: object = {}) => ({
      rect: { x, y, width: 100, height: 100 },
      elevation: 0,
      radiusPx: 50,
      ...extra,
    });
    const look = (
      tile: ReturnType<typeof roofTile>,
      tokens: ReturnType<typeof token>[],
      { level = null as string | null, isGm = false } = {},
    ) => {
      const mgr = new LevelManager(levels);
      const activeLevel = mgr.setActiveLevel(level);
      return mgr.evaluateTiles([tile], { tokens, activeLevel, isGm })[0]!;
    };
    const roof = { restrictions: { light: true, weather: true } };

    it('fades as a whole once a token is under it', () => {
      const tile = roofTile({ mode: 'fade', alpha: 0.25 });
      expect(look(tile, [token(200, 200)])).toMatchObject({ occluded: true, effectiveAlpha: 0.25 });
      // The middle of the token is outside
      expect(look(tile, [token(40, 200)])).toMatchObject({ occluded: false, effectiveAlpha: 1 });
      expect(look(tile, [token(200, 200, { elevation: 20 })]).occluded).toBe(false);
      expect(look(roofTile({ mode: 'none', alpha: 0 }), [token(200, 200)]).occluded).toBe(false);
      // A roof opens already when a corner of the token is under it
      expect(look(roofTile({ mode: 'fade', alpha: 0 }, roof), [token(40, 200)])).toMatchObject({
        occluded: true,
        visible: false,
      });
    });

    it('does not count the clear parts of a picture', () => {
      const mgr = new LevelManager(levels, () => false);
      const [seen] = mgr.evaluateTiles([roofTile({ mode: 'fade', alpha: 0 })], {
        tokens: [token(200, 200)],
        activeLevel: null,
        isGm: false,
      });
      expect(seen!.occluded).toBe(false);
    });

    it('opens around the tokens, or where they see', () => {
      const sight = new Float32Array([0, 0, 900, 0, 900, 900]);
      const radial = look(roofTile({ mode: 'radial', alpha: 0 }), [token(200, 200, { sight })]);
      expect(radial).toMatchObject({
        occluded: false,
        effectiveAlpha: 1,
        holes: { circles: [{ x: 250, y: 250, radius: 50 }], outlines: [] },
      });
      const tile = roofTile({ mode: 'vision', alpha: 0 });
      expect(look(tile, [token(900, 900, { sight })]).holes).toEqual({
        circles: [],
        outlines: [sight],
      });
      expect(look(tile, [token(200, 200)]).holes?.circles).toHaveLength(1);
    });

    it('hides what stands on the floors above, but not the roofs', () => {
      const plain = { mode: 'none', alpha: 0 };
      expect(look(roofTile(plain), [], { level: 'f1' }).visible).toBe(false);
      expect(look(roofTile(plain, roof), [], { level: 'f1' }).visible).toBe(true);
      expect(look(roofTile(plain, { elevation: 10 }), [], { level: 'f1' }).visible).toBe(false);
      const ceiling = roofTile({ mode: 'fade', alpha: 0 }, { elevation: 10 });
      expect(look(ceiling, [], { level: 'f1' }).visible).toBe(true);
      expect(look(roofTile(plain, { elevation: 10 }), [], { level: 'f2' }).visible).toBe(true);
    });

    it('shows a hidden tile to the GM only', () => {
      const tile = roofTile({ mode: 'none', alpha: 0 }, { hidden: true });
      expect(look(tile, []).visible).toBe(false);
      expect(look(tile, [], { isGm: true })).toMatchObject({ visible: true, effectiveAlpha: 0.45 });
    });
  });
});

describe('tiles and drawings among the tokens', () => {
  const thing = (id: string, kind: 'tile' | 'drawing', elevation: number, sort = 0) => ({
    id,
    kind,
    elevation,
    sort,
  });

  it('leaves on the ground what covers nobody and lifts the rest by elevation', () => {
    const { places, lowestRaised } = stackAmongTokens(
      [
        thing('roof', 'tile', 20),
        thing('note', 'drawing', 0),
        thing('rug', 'tile', 0, 5),
        thing('bridge', 'tile', 10),
        thing('chalk', 'drawing', 10),
      ],
      [0, 0, 10],
    );
    expect(places.get('tile:rug')).toMatchObject({ raised: false });
    expect(places.get('drawing:note')!.zIndex).toBeGreaterThan(places.get('tile:rug')!.zIndex);
    // Above the tokens 0 and 1 on the ground, below the token 2 that stands on it
    const bridge = places.get('tile:bridge')!;
    expect(bridge).toEqual({ raised: true, zIndex: lowestRaised });
    expect(bridge.zIndex).toBeGreaterThan(1);
    const chalk = places.get('drawing:chalk')!.zIndex;
    expect(chalk).toBeGreaterThan(bridge.zIndex);
    expect(chalk).toBeLessThan(2);
    expect(places.get('tile:roof')!.zIndex).toBeGreaterThan(2);
  });

  it('puts the floor above those who are in the basement', () => {
    const { places } = stackAmongTokens([thing('floor', 'tile', 0)], [-10, 0]);
    expect(places.get('tile:floor')!).toMatchObject({ raised: true });
    expect(places.get('tile:floor')!.zIndex).toBeGreaterThan(0);
    expect(places.get('tile:floor')!.zIndex).toBeLessThan(1);
  });
});
