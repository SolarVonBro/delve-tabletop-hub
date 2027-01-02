// @vitest-environment happy-dom
import { createDocument, type SceneDocument, type TokenDocument } from '@delve/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SeenAreas } from '../fog/index.js';
import type { GridConfig } from '../grid/index.js';
import { stopAtWall, type TokenCommittedMove, type TokenVisualState } from '../tokens/index.js';
import type { WallBvh } from '../walls/index.js';
import { resolveDarkvisionUniforms } from '../lighting/index.js';
import { VttCanvasEngine } from './vttCanvasEngine.js';

/** Internals the pointer handlers and the render loop use; there is no canvas in the test environment. */
interface EngineInternals {
  readonly localWallBvh: WallBvh;
  readonly currentGrid: GridConfig;
  runVisibilityPipeline(): Promise<void>;
  bindInputListeners(canvas: HTMLCanvasElement): void;
  isTokenShown(state: TokenVisualState): boolean;
  syncAnimationLeases(): void;
  scheduler: { hasLease(name: string): boolean };
  seenAreas: SeenAreas;
}

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

function createEngine(
  tokens: Record<string, Partial<TokenDocument>>,
  options: {
    isGm?: boolean;
    scene?: Partial<SceneDocument>;
    engine?: Partial<ConstructorParameters<typeof VttCanvasEngine>[0]>;
  } = {},
): { engine: VttCanvasEngine; internals: EngineInternals } {
  const container = document.createElement('div');
  container.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  const engine = new VttCanvasEngine({
    container,
    isGm: options.isGm ?? true,
    viewerId: 'viewer',
    ...options.engine,
  });
  engines.push(engine);
  engine.loadScene(
    createDocument('Scene', {
      name: 'Зал',
      width: 2000,
      height: 1000,
      padding: 0,
      // Everything in sight is seen; what only light shows has tests of its own
      globalLight: { enabled: true },
      ...options.scene,
      tokens: Object.entries(tokens).map(([id, t]) => createDocument('Token', t, { id })),
    }),
  );
  return { engine, internals: engine as unknown as EngineInternals };
}

const settle = async (internals: EngineInternals): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await internals.runVisibilityPipeline();
};
const wall = createDocument('Wall', { c: [500, 0, 500, 1000] }, { id: 'wall' });

describe('Group drag', () => {
  it('keeps height differences and has them in place when `tokens:moved` fires', () => {
    const { engine } = createEngine({
      a: { x: 100, y: 100, elevation: 0 },
      b: { x: 200, y: 100, elevation: 20 },
    });
    engine.tokens.selectToken('a');
    engine.tokens.selectToken('b', true);
    engine.tokens.beginDrag('a', { x: 150, y: 150 }, true);
    engine.tokens.updateDrag({ x: 150, y: 350 }, false);

    const seen: number[][] = [];
    const reasons: string[] = [];
    engine.tokens.on('tokens:moved', ({ moves }) => {
      seen.push(moves.map((m) => engine.tokens.getToken(m.id)!.elevation));
    });
    engine.tokens.on('tokens:changed', ({ reason }) => reasons.push(reason));
    engine.tokens.commitDrag(false, { elevationDelta: 10, movementAction: 'fly' });

    expect(seen).toEqual([[10, 30]]);
    expect(reasons).toContain('elevation');
    expect(engine.tokens.getToken('b')!.movementAction).toBe('fly');
  });

  it('gives every token the drag path with its own offset in space and height', () => {
    const { engine } = createEngine({
      a: { x: 100, y: 100, elevation: 0 },
      b: { x: 200, y: 100, elevation: 20 },
    });
    const drag = (
      path: Array<{ x: number; y: number; elevation: number }>,
    ): TokenCommittedMove[] => {
      engine.tokens.selectToken('a');
      engine.tokens.selectToken('b', true);
      engine.tokens.beginDrag('a', { x: 150, y: 150 }, true);
      engine.tokens.updateDrag({ x: 350, y: 350 }, false);
      return engine.tokens.commitDrag(false, { elevationDelta: 10, path });
    };
    const moves = drag([
      { x: 150, y: 150, elevation: 0 },
      { x: 150, y: 350, elevation: 5 },
      { x: 350, y: 350, elevation: 10 },
    ]);
    expect(moves.find((m) => m.id === 'a')!.waypoints).toEqual([{ x: 100, y: 300, elevation: 5 }]);
    expect(moves.find((m) => m.id === 'b')!.waypoints).toEqual([{ x: 200, y: 300, elevation: 25 }]);
  });

  it('sends an empty path for a straight drag and none when it is unknown', () => {
    const { engine } = createEngine({ a: { x: 100, y: 100 } });
    const drag = (
      path?: Array<{ x: number; y: number; elevation: number }>,
    ): TokenCommittedMove => {
      engine.tokens.beginDrag('a', { x: 150, y: 150 }, false);
      engine.tokens.updateDrag({ x: 350, y: 150 }, false);
      const [move] = engine.tokens.commitDrag(false, { path });
      engine.tokens.moveToken('a', 100, 100, { animate: false, snap: false });
      return move!;
    };
    const straight = [
      { x: 150, y: 150, elevation: 0 },
      { x: 350, y: 150, elevation: 0 },
    ];
    expect(drag(straight).waypoints).toEqual([]);
    expect(drag().waypoints).toBeUndefined();
  });

  it('stops at the last free space before a wall, at the height of the leg that was reached', () => {
    const { engine, internals } = createEngine(
      { a: { x: 100, y: 100 } },
      { scene: { walls: [wall] } },
    );
    const at = (x: number, y: number, elevation = 0) => ({ x, y, elevation });
    const drop = (freeMove: boolean, corner?: { x: number; y: number; elevation: number }) => {
      engine.tokens.moveToken('a', 100, 100, { animate: false, snap: false });
      engine.tokens.setTokenElevation('a', 0);
      engine.tokens.beginDrag('a', { x: 150, y: 150 }, freeMove);
      engine.tokens.updateDrag({ x: 650, y: 150 }, freeMove);
      const path = [at(150, 150), ...(corner ? [corner] : []), at(650, 150, 10)];
      const moves = engine.tokens.commitDrag(false, {
        elevationDelta: 10,
        path,
        stopAt: (token, to, free) =>
          stopAtWall(token, to, {
            bvh: internals.localWallBvh,
            grid: internals.currentGrid,
            path,
            freeMove: free,
          }),
      });
      const { x, y, elevation } = engine.tokens.getToken('a')!;
      return { place: [x, y, elevation], waypoints: moves[0]?.waypoints };
    };
    expect(drop(false)).toEqual({ place: [400, 100, 0], waypoints: [] });
    // With Shift it goes right up to the wall
    expect(drop(true)).toEqual({ place: [448, 100, 0], waypoints: [] });
    expect(drop(false, at(150, 350, 5))).toEqual({
      place: [400, 200, 5],
      waypoints: [at(100, 300, 5)],
    });
  });

  it('shows a player nothing behind the wall a token is held over', async () => {
    const { engine, internals } = createEngine(
      { hero: { x: 100, y: 100 }, orc: { x: 700, y: 100 } },
      { isGm: false, scene: { walls: [wall] } },
    );
    engine.setOwnerTokenIds(['hero']);
    engine.tokens.beginDrag('hero', { x: 150, y: 150 });
    engine.tokens.updateDrag({ x: 650, y: 150 });
    await settle(internals);
    const xs = internals.seenAreas.open.flatMap((p) => [...p].filter((_, i) => i % 2 === 0));
    // The wall itself is seen, the room behind it is not
    expect(Math.max(...xs)).toBeLessThan(550);
    expect(engine.tokens.hitTestToken({ x: 750, y: 150 })?.id).toBeUndefined();
  });
});

describe('What players see and can click', () => {
  // Sight is on by default
  const tokens = {
    hero: { x: 100, y: 100 },
    ally: { x: 800, y: 100 },
    orc: { x: 700, y: 100 },
  };
  const hit = (engine: VttCanvasEngine, x: number): string | undefined =>
    engine.tokens.hitTestToken({ x, y: 150 })?.id;

  it('neither shows nor hits a token behind a wall', async () => {
    const { engine, internals } = createEngine(tokens, { isGm: false, scene: { walls: [wall] } });
    engine.setOwnerTokenIds(['hero']);
    await settle(internals);
    expect(hit(engine, 150)).toBe('hero');
    expect(hit(engine, 750)).toBeUndefined();
  });

  it('shows no foreign token to a player without any vision source', async () => {
    const { engine, internals } = createEngine(tokens, { isGm: false });
    engine.setOwnerTokenIds([]);
    await settle(internals);
    expect(hit(engine, 750)).toBeUndefined();
  });

  it('shows everything on a scene without token vision', async () => {
    const { engine, internals } = createEngine(tokens, {
      isGm: false,
      scene: { walls: [wall], tokenVision: false },
    });
    engine.setOwnerTokenIds(['hero']);
    await settle(internals);
    expect(hit(engine, 750)).toBe('orc');
  });

  it('sees through observed tokens until an own one is controlled', async () => {
    const { engine, internals } = createEngine(tokens, { isGm: false, scene: { walls: [wall] } });
    engine.setOwnerTokenIds(['hero']);
    engine.setVisionAccess({ observerTokenIds: ['ally'] });
    await settle(internals);
    expect(hit(engine, 750)).toBe('orc');

    engine.selectObject({ kind: 'token', id: 'hero' });
    await settle(internals);
    expect(hit(engine, 750)).toBeUndefined();
  });

  it('adds the party to the controlled token with Party Vision', async () => {
    const { engine, internals } = createEngine(tokens, { isGm: false, scene: { walls: [wall] } });
    engine.setOwnerTokenIds(['hero']);
    engine.setVisionAccess({ playerOwnedTokenIds: ['hero', 'ally'] });
    engine.setPartyVisionEnabled(true);
    engine.selectObject({ kind: 'token', id: 'hero' });
    await settle(internals);
    expect(hit(engine, 750)).toBe('orc');
  });

  it('shows the area and the tokens in a light that provides vision', async () => {
    const { engine, internals } = createEngine(tokens, {
      isGm: false,
      scene: {
        walls: [wall],
        lights: [
          createDocument('AmbientLight', {
            x: 750,
            y: 150,
            vision: true,
            config: { bright: 20, dim: 40 },
          }),
        ],
      },
    });
    engine.setOwnerTokenIds(['hero']);
    await settle(internals);
    // Its own space, what it sees from there, and the light
    expect(internals.seenAreas.open).toHaveLength(3);
    expect(hit(engine, 750)).toBe('orc');
  });

  it('gives a blinded token no view beyond its own space', async () => {
    const { engine, internals } = createEngine(
      { hero: { x: 100, y: 100, statusEffects: ['blinded'] }, orc: { x: 300, y: 100 } },
      { isGm: false },
    );
    engine.setOwnerTokenIds(['hero']);
    await settle(internals);
    expect(hit(engine, 350)).toBeUndefined();
    const xs = internals.seenAreas.open.flatMap((p) => [...p]).filter((_, i) => i % 2 === 0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(201);
  });
});

describe('GM Token Vision Preview', () => {
  it('hides what the selected token cannot see although the GM owns every token', async () => {
    const { engine, internals } = createEngine(
      {
        hero: { x: 100, y: 100 },
        orc: { x: 700, y: 100 },
        spy: { x: 300, y: 100, hidden: true },
      },
      { scene: { walls: [wall] } },
    );
    engine.setOwnerTokenIds(['hero', 'orc', 'spy']);
    engine.setActiveLayer('tokens');
    const shown = (id: string): boolean =>
      internals.isTokenShown(engine.tokens.getVisualState(id)!);
    await settle(internals);
    expect(shown('orc')).toBe(true);

    engine.selectObject({ kind: 'token', id: 'hero' });
    await settle(internals);
    expect(shown('hero')).toBe(true);
    expect(shown('orc')).toBe(false);
    // A GM-hidden token in plain sight stays visible to the GM
    expect(shown('spy')).toBe(true);

    engine.selectObject(null);
    engine.tokens.clearSelection();
    await settle(internals);
    expect(shown('orc')).toBe(true);
  });
});

describe('Token stacks', () => {
  it('cycles same-height tokens and reports whether the order may be saved', () => {
    const stack = {
      low: { x: 100, y: 100, sort: 0 },
      top: { x: 100, y: 100, sort: 1 },
      high: { x: 100, y: 100, sort: 0, elevation: -5 },
    };
    const gm = createEngine(stack).engine;
    expect(gm.tokens.cycleStackAt({ x: 150, y: 150 })).toMatchObject({
      top: { id: 'low' },
      shared: true,
    });
    expect(gm.tokens.getToken('high')!.sort).toBe(0);

    const player = createEngine(stack, { isGm: false }).engine;
    player.setOwnerTokenIds(['low']);
    vi.spyOn(player as unknown as EngineInternals, 'isTokenShown').mockReturnValue(true);
    expect(player.tokens.cycleStackAt({ x: 150, y: 150 })?.shared).toBe(false);
  });
});

describe('Animation leases', () => {
  it('spins the turn marker only on screen and never in eco', () => {
    const { engine, internals } = createEngine({ a: { x: 100, y: 100 } });
    const spinning = (): boolean => {
      internals.syncAnimationLeases();
      return internals.scheduler.hasLease('turn-marker');
    };
    engine.setActiveTurnToken('a');
    expect(spinning()).toBe(true);
    engine.tokens.moveToken('a', 90000, 90000, { animate: false, snap: false });
    expect(spinning()).toBe(false);
    engine.tokens.moveToken('a', 100, 100, { animate: false, snap: false });
    engine.setProfile('eco');
    expect(spinning()).toBe(false);
  });
});

describe('Drag with the mouse and the keyboard', () => {
  /** Binds the real handlers to a detached canvas and returns helpers working in scene coordinates. */
  function withInput(engine: VttCanvasEngine, internals: EngineInternals) {
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
    internals.bindInputListeners(canvas);
    const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): void => {
      const p = engine.camera.worldToScreen(x, y);
      canvas.dispatchEvent(
        new PointerEvent(type, { clientX: p.x, clientY: p.y, button: 0, pointerId: 1, ...init }),
      );
    };
    const key = (code: string): KeyboardEvent => {
      const ev = new KeyboardEvent('keydown', { code, key: code, cancelable: true, bubbles: true });
      window.dispatchEvent(ev);
      return ev;
    };
    return { pointer, key };
  }

  it('commits height, waypoints and the dragged group in one move', async () => {
    const { engine, internals } = createEngine({
      a: { x: 100, y: 100 },
      b: { x: 200, y: 100, elevation: 20 },
    });
    await settle(internals);
    const { pointer, key } = withInput(engine, internals);
    engine.tokens.selectToken('a');
    engine.tokens.selectToken('b', true);
    const moved: TokenCommittedMove[] = [];
    engine.tokens.on('tokens:moved', ({ moves }) => moved.push(...moves));

    pointer('pointerdown', 150, 150);
    pointer('pointermove', 150, 350);
    key('KeyE');
    expect(key('Space').defaultPrevented).toBe(true);
    pointer('pointermove', 350, 350);
    pointer('pointerup', 350, 350);
    await settle(internals);

    expect(engine.tokens.getToken('a')!.elevation).toBe(5);
    expect(engine.tokens.getToken('b')!.elevation).toBe(25);
    const path = moved.find((m) => m.id === 'b')!.waypoints!;
    expect(path).toHaveLength(1);
    expect(path[0]).toMatchObject({ elevation: 25 });
    expect(path[0]!.x).toBeCloseTo(200);
    expect(path[0]!.y).toBeCloseTo(300);
  });

  it('lets the GM blink through walls but not a player', async () => {
    const endX = async (isGm: boolean): Promise<number> => {
      const { engine, internals } = createEngine(
        { a: { x: 300, y: 100, movementAction: 'blink' } },
        { isGm, scene: { walls: [wall] } },
      );
      engine.setOwnerTokenIds(['a']);
      await settle(internals);
      const { pointer } = withInput(engine, internals);
      pointer('pointerdown', 350, 150);
      pointer('pointermove', 750, 150);
      pointer('pointerup', 750, 150);
      await settle(internals);
      return engine.tokens.getToken('a')!.x;
    };
    expect(await endX(true)).toBe(700);
    expect(await endX(false)).toBeLessThan(500);
  });

  it('releases the selection on a click where the viewed token sees nothing, and marquees only on a drag', async () => {
    const onTokenClick = vi.fn();
    const { engine, internals } = createEngine(
      { hero: { x: 100, y: 100 }, orc: { x: 700, y: 100 } },
      { scene: { walls: [wall] }, engine: { onTokenClick } },
    );
    engine.setActiveLayer('tokens');
    await settle(internals);
    const { pointer } = withInput(engine, internals);
    engine.selectObject({ kind: 'token', id: 'hero' });
    await settle(internals);

    pointer('pointerdown', 750, 150);
    // The preview is over at once, before the next visibility result
    expect(internals.isTokenShown(engine.tokens.getVisualState('orc')!)).toBe(true);
    await settle(internals);
    pointer('pointerup', 750, 150);
    expect(engine.tokens.getSelectedIds()).toEqual([]);
    expect(onTokenClick).not.toHaveBeenCalled();

    pointer('pointerdown', 750, 150);
    pointer('pointerup', 750, 150);
    expect(engine.tokens.getSelectedIds()).toEqual(['orc']);
    expect(onTokenClick).toHaveBeenCalledWith('orc');

    pointer('pointerdown', 20, 20);
    pointer('pointermove', 300, 300);
    pointer('pointerup', 300, 300);
    expect(engine.tokens.getSelectedIds()).toEqual(['hero']);
  });

  it('leaves Space to the app when the app handles hotkeys', () => {
    for (const appHotkeys of [true, false]) {
      const onTogglePause = vi.fn();
      const { engine, internals } = createEngine({}, { engine: { appHotkeys, onTogglePause } });
      const ev = withInput(engine, internals).key('Space');
      expect(onTogglePause).toHaveBeenCalledTimes(appHotkeys ? 0 : 1);
      expect(ev.defaultPrevented).toBe(!appHotkeys);
      engine.destroy();
    }
  });
});

describe('Vision appearance', () => {
  it('keeps the standard darkvision look for untouched settings and applies a chosen colour', () => {
    const standard = {
      attenuation: 0.5,
      luminosity: 0.35,
      saturation: -1,
      contrast: 0,
    };
    expect(resolveDarkvisionUniforms()).toMatchObject(standard);
    const red = resolveDarkvisionUniforms({
      color: '#ff0000',
      attenuation: 0.1,
      brightness: 0,
      saturation: -1,
      contrast: 0.2,
    });
    expect(red).toMatchObject({ rgb: [1, 0, 0], saturation: 0, contrast: 0.2 });
  });
});
