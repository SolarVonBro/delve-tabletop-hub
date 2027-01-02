// @vitest-environment happy-dom
import {
  createDocument,
  type AmbientLightDocument,
  type SceneDocument,
  type TokenDocument,
} from '@delve/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { pointInVisibilityPolygon } from '../vision/index.js';
import type { FogOfWarManager, SeenAreas } from '../fog/index.js';
import { VttCanvasEngine } from './vttCanvasEngine.js';

interface EngineInternals {
  runVisibilityPipeline(): Promise<void>;
  stepDarkness(deltaMs: number): boolean;
  seenAreas: SeenAreas;
  globalDarkness: number;
  fogManager: FogOfWarManager;
}

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

function table(
  scene: Partial<SceneDocument>,
  tokens: Record<string, Partial<TokenDocument>> = {},
  onDarknessShown?: (level: number) => void,
) {
  const container = document.createElement('div');
  container.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  const engine = new VttCanvasEngine({
    container,
    isGm: false,
    viewerId: 'viewer',
    onDarknessShown,
  });
  engines.push(engine);
  engine.loadScene(
    createDocument('Scene', {
      name: 'Зал',
      width: 2000,
      height: 1000,
      padding: 0,
      ...scene,
      tokens: Object.entries(tokens).map(([id, t]) => createDocument('Token', t, { id })),
    }),
  );
  engine.setOwnerTokenIds(['hero']);
  const internals = engine as unknown as EngineInternals;
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await internals.runVisibilityPipeline();
  };
  const isIn = (areas: readonly Float32Array[], x: number, y: number): boolean =>
    areas.some((area) => pointInVisibilityPolygon({ x, y }, area));
  return {
    engine,
    internals,
    settle,
    /** Whether the map at this point is clear for the player. */
    sees: (x: number, y: number): boolean =>
      isIn(internals.seenAreas.open, x, y) ||
      internals.seenAreas.lit.some(({ areas, sight }) => isIn(areas, x, y) && isIn(sight, x, y)),
    /** Whether the player sees somebody there. */
    meets: (x: number): string | undefined => engine.tokens.hitTestToken({ x, y: 150 })?.id,
  };
}

const lamp = (
  x: number,
  config: Partial<AmbientLightDocument['config']> = {},
): AmbientLightDocument =>
  createDocument('AmbientLight', { x, y: 150, config: { bright: 5, dim: 10, ...config } });

/** The token of the player; its middle is at (150, 150). */
const hero = (sight: Partial<TokenDocument['sight']> = {}, extra: Partial<TokenDocument> = {}) => ({
  hero: { x: 100, y: 100, sight: { enabled: true, range: 0, ...sight }, ...extra },
  orc: { x: 700, y: 100 },
});

describe('What a token sees by the light', () => {
  it('sees only its own space and lit places without any range', async () => {
    const t = table({ darkness: 1, lights: [lamp(750)] }, hero());
    await t.settle();
    expect([t.sees(150, 150), t.sees(400, 150), t.sees(750, 150)]).toEqual([true, false, true]);
    expect(t.meets(750)).toBe('orc');
    // Only what was seen is explored
    const { fogManager } = t.internals;
    const cell = (x: number): number =>
      fogManager.getGrid('viewer')[
        Math.floor(150 / fogManager.cellSize) * fogManager.cols +
          Math.floor(x / fogManager.cellSize)
      ]!;
    expect([cell(150), cell(400), cell(750)]).toEqual([1, 0, 1]);
  });

  it('sees a lit place at the other end of a big scene', async () => {
    const t = table({ darkness: 1, width: 9000, lights: [lamp(8500)] }, hero());
    await t.settle();
    expect([t.sees(4000, 150), t.sees(8500, 150)]).toEqual([false, true]);
  });

  it('sees no lit place behind a wall', async () => {
    const wall = createDocument('Wall', { c: [500, 0, 500, 1000] });
    const t = table({ darkness: 1, lights: [lamp(750)], walls: [wall] }, hero());
    await t.settle();
    expect(t.sees(750, 150)).toBe(false);
    expect(t.meets(750)).toBeUndefined();
  });

  it('sees as far as its range in the dark, and without limit with none', async () => {
    const near = table({ darkness: 1 }, hero({ range: 15 }));
    const far = table({ darkness: 1 }, hero({ range: null }));
    await Promise.all([near.settle(), far.settle()]);
    expect([near.sees(400, 150), near.sees(750, 150)]).toEqual([true, false]);
    expect(near.meets(750)).toBeUndefined();
    expect(far.sees(750, 150)).toBe(true);
    expect(far.meets(750)).toBe('orc');
  });

  it('sees everything in sight while the global light shines', async () => {
    const globalLight = { enabled: true, darknessMax: 0.5 } as SceneDocument['globalLight'];
    const t = table({ darkness: 0.4, globalLight }, hero());
    await t.settle();
    expect(t.sees(750, 150)).toBe(true);
    t.engine.setGlobalDarkness(0.6);
    await t.settle();
    expect(t.sees(750, 150)).toBe(false);
    // A rule of the game system decides instead of the scene
    t.engine.setManagedGlobalLight({ darknessMax: 0.749 });
    await t.settle();
    expect(t.sees(750, 150)).toBe(true);
  });

  it('is stopped by darkness, and by none its sight pierces', async () => {
    const globalLight = { enabled: true } as SceneDocument['globalLight'];
    const darkness = (rank: number) => lamp(450, { negative: true, darknessRank: rank });
    const blind = table({ globalLight, lights: [darkness(0)] }, hero());
    const dwarf = hero({ range: null, visionMode: 'darkvision' });
    const plain = table({ globalLight, lights: [darkness(0)] }, dwarf);
    const magic = table({ globalLight, lights: [darkness(2)] }, dwarf);
    await Promise.all([blind.settle(), plain.settle(), magic.settle()]);
    expect([blind.sees(200, 150), blind.sees(450, 150), blind.sees(750, 150)]).toEqual([
      true,
      false,
      false,
    ]);
    expect([blind.meets(750), plain.meets(750), magic.meets(750)]).toEqual([
      undefined,
      'orc',
      undefined,
    ]);
    expect([plain.sees(750, 150), magic.sees(750, 150)]).toEqual([true, false]);
  });

  it('sees nothing but its own space inside a darkness', async () => {
    const globalLight = { enabled: true } as SceneDocument['globalLight'];
    const t = table({ globalLight, lights: [lamp(150, { negative: true })] }, hero());
    await t.settle();
    expect([t.sees(150, 150), t.sees(280, 150), t.sees(750, 150)]).toEqual([true, false, false]);
  });

  it('lets the light of a higher priority shine in a darkness', async () => {
    const both = (priority: number) => [
      lamp(750, { negative: true, darknessRank: 2 }),
      lamp(750, { priority }),
    ];
    const lit = table({ darkness: 1, lights: both(1) }, hero());
    const dark = table({ darkness: 1, lights: both(0) }, hero());
    await Promise.all([lit.settle(), dark.settle()]);
    const shines = ({ internals }: typeof lit): boolean =>
      (internals as unknown as { lightPolygonsById: Map<string, unknown> }).lightPolygonsById
        .size === 1;
    // The light has put out the darkness around itself, or the darkness has put out the light
    expect([shines(lit), shines(dark)]).toEqual([true, true]);
    expect([lit.sees(750, 150), dark.sees(750, 150)]).toEqual([true, false]);
  });

  it('ends a darkness at the edge of a stronger light', async () => {
    const globalLight = { ...createDocument('Scene', { name: 'Зал' }).globalLight, enabled: true };
    const lights = [
      lamp(750, { negative: true, bright: 20, dim: 20 }),
      lamp(450, { priority: 1, bright: 10, dim: 10 }),
    ];
    const t = table({ globalLight, lights }, hero());
    await t.settle();
    expect([t.sees(450, 150), t.sees(640, 150), t.sees(700, 150)]).toEqual([true, true, false]);
    expect(t.meets(750)).toBeUndefined();
  });
});

describe('The darkness of the scene', () => {
  it('goes to its new level within the time given', () => {
    const shown: number[] = [];
    const t = table({ darkness: 0 }, {}, (level) => shown.push(level));
    shown.length = 0;
    expect(t.engine.setGlobalDarkness(1, 10_000)).toBe(true);
    // The document has it at once, together with the time for the others at the table
    expect(t.engine.exportSceneDocument()).toMatchObject({ darkness: 1, darknessFadeMs: 10_000 });
    expect(t.internals.globalDarkness).toBe(0);
    expect(t.internals.stepDarkness(2_500)).toBe(true);
    expect(t.internals.globalDarkness).toBeCloseTo(0.25);
    expect(t.internals.stepDarkness(8_000)).toBe(false);
    expect(shown).toEqual([0.25, 1]);
  });

  it('is followed by the others at the same pace', () => {
    const t = table({ darkness: 0.2 });
    const before = t.engine.exportSceneDocument()!;
    t.engine.followScene(before, { ...before, darkness: 0.6, darknessFadeMs: 1_000 });
    expect(t.internals.globalDarkness).toBeCloseTo(0.2);
    t.internals.stepDarkness(500);
    expect(t.internals.globalDarkness).toBeCloseTo(0.4);
  });

  it('is tried out without changing the scene', () => {
    const t = table({ darkness: 0.2 });
    t.engine.previewDarkness(0.9);
    expect(t.internals.globalDarkness).toBe(0.9);
    expect(t.engine.exportSceneDocument()!.darkness).toBe(0.2);
    t.engine.previewDarkness(null);
    expect(t.internals.globalDarkness).toBe(0.2);
  });

  it('does not change while it is locked', () => {
    const t = table({ darkness: 0.2, darknessLock: true });
    expect(t.engine.setGlobalDarkness(1)).toBe(false);
    expect(t.engine.updateSceneConfig({ darkness: 1, name: 'Двор' })).toMatchObject({
      darkness: 0.2,
      name: 'Двор',
    });
    expect(t.engine.updateSceneConfig({ darkness: 1, darknessLock: false })!.darkness).toBe(1);
  });
});
