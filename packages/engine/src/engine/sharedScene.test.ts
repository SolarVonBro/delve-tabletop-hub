// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocument, type NoteDocument, type SceneDocument } from '@delve/shared';
import { edgeArrow } from '../annotations/index.js';
import type { SharedRuler } from '../ruler/index.js';
import { VttCanvasEngine, type VttCanvasEngineOptions } from './vttCanvasEngine.js';

interface EngineInternals {
  runVisibilityPipeline(): Promise<void>;
  bindInputListeners(canvas: HTMLCanvasElement): void;
  shareRuler(measured: unknown): void;
}

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

const hero = createDocument(
  'Token',
  { name: 'Hero', x: 200, y: 200, sight: { enabled: true, range: 10 } as never },
  { id: 'hero' },
);

function open(options: Partial<VttCanvasEngineOptions> = {}, extra: Partial<SceneDocument> = {}) {
  const container = document.createElement('div');
  container.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  const engine = new VttCanvasEngine({ container, isGm: false, viewerId: 'ann', ...options });
  engines.push(engine);
  const scene = createDocument('Scene', {
    name: 'Hall',
    width: 1600,
    height: 1200,
    padding: 0,
    tokens: [hero],
    ...extra,
  });
  engine.loadScene(scene);
  const internals = engine as unknown as EngineInternals;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await internals.runVisibilityPipeline();
  };
  return { engine, scene, internals, settle };
}

describe('following a scene somebody else edits', () => {
  it('applies the changes without touching the view, the selection or the explored fog', async () => {
    const explored: number[] = [];
    const { engine, scene, settle } = open({
      onFogExplored: (cells) => explored.push(cells.filter(Boolean).length),
    });
    await settle();
    expect(explored).toHaveLength(1);
    engine.camera.panByScreenDelta(40, 25);
    engine.tokens.selectToken('hero');
    const camera = engine.camera.getState();
    const far = new Uint8Array(50 * 38).fill(1, 1500);
    engine.setExploredFog(far);
    const loaded = vi.fn();
    engine.tokens.on('tokens:changed', ({ reason }) => reason === 'setTokens' && loaded());

    const next: SceneDocument = {
      ...scene,
      darkness: 0.7,
      weather: 'rain',
      grid: { ...scene.grid, color: '#ffffff' },
      lights: [createDocument('AmbientLight', { x: 10, y: 10 })],
      sounds: [createDocument('AmbientSound', { x: 10, y: 10 })],
      tiles: [createDocument('Tile', { x: 10, y: 10, width: 50, height: 50 })],
      regions: [createDocument('Region', { name: 'Trap' })],
      walls: [createDocument('Wall', { c: [0, 0, 100, 0] })],
      levels: [{ id: 'ground', name: 'Ground', bottom: 0, top: 10, visibleByDefault: true }],
    };
    engine.followScene(scene, next);
    engine.setWalls(next.walls);
    engine.setRegions(next.regions);
    const shown = engine.exportSceneDocument()!;
    for (const field of [
      'darkness',
      'weather',
      'grid',
      'lights',
      'sounds',
      'tiles',
      'regions',
      'walls',
      'levels',
    ] as const) {
      expect(shown[field], field).toEqual(next[field]);
    }
    expect(shown.tokens.map((token) => token.id)).toEqual(['hero']);
    expect(loaded).not.toHaveBeenCalled();
    expect(engine.tokens.getSelectedIds()).toEqual(['hero']);
    expect(engine.camera.getState()).toMatchObject({ x: camera.x, y: camera.y });
    const fog = (engine as unknown as { fogManager: { getGrid(id: string): Uint8Array } })
      .fogManager;
    expect(fog.getGrid('ann').subarray(1500)).toEqual(far.subarray(1500));
  });

  it('ignores another scene, and keeps what is explored in place when the size changes', () => {
    const { engine, scene } = open();
    engine.followScene(scene, { ...scene, id: 'other', darkness: 1 });
    expect(engine.exportSceneDocument()!.darkness).toBe(scene.darkness);

    const size = engine.getFogGrid()!;
    engine.setExploredFog(new Uint8Array(size.cols * size.rows).fill(1, size.cols, size.cols + 2));
    engine.followScene(scene, { ...scene, width: 3200 });
    const wide = engine.getFogGrid()!;
    expect(wide.cols).toBe(100);
    const fog = (engine as unknown as { fogManager: { getGrid(id: string): Uint8Array } })
      .fogManager;
    expect([...fog.getGrid('ann').subarray(wide.cols, wide.cols + 3)]).toEqual([1, 1, 0]);
  });
});

describe('what a person puts on a shared scene', () => {
  it('keeps a drawing that is being dragged and drops the selection of one that is gone', () => {
    const { engine } = open({ viewerId: 'ann' });
    const mine = engine.addDrawing({ x: 0, y: 0 });
    const others = { ...mine, id: 'others', author: 'bob', hidden: true };
    engine.setDrawings([mine, others]);
    engine.setActiveLayer('drawings');
    // Hidden by its author: nobody else can point at it
    expect(engine.hitTestSceneObject({ x: 20, y: 20 })?.id).toBe(mine.id);
    engine.setDrawings([{ ...mine, hidden: true }]);
    expect(engine.hitTestSceneObject({ x: 20, y: 20 })?.id).toBe(mine.id);

    engine.selectObject({ kind: 'drawing', id: mine.id });
    engine.setDrawings([]);
    expect(engine.getSelectedObject()).toBeNull();
  });

  it('lets a player delete their own drawings and the pins they have a right to', () => {
    const { engine } = open({ viewerId: 'ann' });
    const own = engine.addDrawing({ x: 0, y: 0 });
    const foreign = engine.addDrawing({ x: 0, y: 0, author: 'bob' });
    const pin = engine.addNote({ x: 5, y: 5 });
    const remove = (kind: 'drawing' | 'note', id: string): boolean => {
      engine.selectObject({ kind, id });
      return engine.deleteSelectedObject();
    };
    expect(remove('drawing', foreign.id)).toBe(false);
    expect(remove('drawing', own.id)).toBe(true);
    expect(remove('note', pin.id)).toBe(false);
    engine.setNoteRights((note: NoteDocument) => note.entryId === null);
    expect(remove('note', pin.id)).toBe(true);
  });

  it('commits a light once, with the radius it was dragged to', () => {
    const reasons: string[] = [];
    const { engine, internals } = open({
      isGm: true,
      onSceneMutated: (reason) => reasons.push(reason),
    });
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
    internals.bindInputListeners(canvas);
    const press = (type: string, x: number, y: number): void => {
      canvas.dispatchEvent(
        new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }),
      );
      if (type !== 'pointerdown') {
        window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0 }));
      }
    };
    engine.setActiveLayer('lighting');
    engine.setToolMode('lightPlace');
    press('pointerdown', 400, 300);
    expect(reasons).toEqual([]);
    press('pointermove', 700, 300);
    press('pointerup', 700, 300);
    expect(reasons).toEqual(['add:light']);
    const { scale } = engine.camera.getState();
    expect(engine.getLights()[0]!.config.dim).toBe(Math.round(300 / scale / 100) * 5);

    // Another tool ends the placing as well
    press('pointerdown', 100, 100);
    press('pointermove', 300, 100);
    engine.setToolMode('select');
    expect(reasons).toEqual(['add:light', 'add:light']);
  });
});

describe('fog of the GM', () => {
  it('explores only through selected tokens and paints with the brush for the players', async () => {
    const explored = vi.fn();
    const painted: [string, number][] = [];
    const { engine, internals, settle } = open({
      isGm: true,
      viewerId: 'gm',
      onFogExplored: explored,
      onFogPainted: (mode, cells) => painted.push([mode, cells.filter(Boolean).length]),
    });
    await settle();
    expect(explored).not.toHaveBeenCalled();
    engine.tokens.selectToken('hero');
    engine.setActiveLevel(null);
    await settle();
    expect(explored).toHaveBeenCalledTimes(1);

    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
    internals.bindInputListeners(canvas);
    engine.setActiveLayer('lighting');
    engine.setToolMode('fogReveal');
    const at = { clientX: 640, clientY: 360, button: 0, bubbles: true };
    canvas.dispatchEvent(new PointerEvent('pointerdown', at));
    canvas.dispatchEvent(new PointerEvent('pointerup', at));
    window.dispatchEvent(new PointerEvent('pointerup', at));
    expect(painted).toHaveLength(1);
    expect(painted[0]![0]).toBe('reveal');
    expect(painted[0]![1]).toBeGreaterThan(20);
  });
});

describe('what the others see of a person', () => {
  it('tells of the ruler when it changes, and of no hidden one', () => {
    const told: (SharedRuler | null)[] = [];
    const { engine, internals, scene } = open({ onRulerChange: (ruler) => told.push(ruler) });
    const share = () =>
      internals.shareRuler(
        engine.ruler.isActive ? engine.ruler.measure({ grid: scene.grid }) : null,
      );
    share();
    engine.ruler.start({ x: 50, y: 50 });
    engine.ruler.updateDestination({ x: 350, y: 50 });
    share();
    share();
    expect(told).toEqual([
      {
        waypoints: [
          { x: 50, y: 50 },
          { x: 350, y: 50 },
        ],
        label: '15 фт · 1A',
        tokenId: null,
      },
    ]);
    engine.ruler.clear();
    share();
    expect(told[1]).toBeNull();
  });

  it('points from the edge of the view to what is outside of it', () => {
    const view = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
    expect(edgeArrow({ x: 150, y: 50 }, view, 10)).toBeNull();
    expect(edgeArrow({ x: 1000, y: 50 }, view, 10)).toEqual({ x: 190, y: 50, angle: 0 });
    expect(edgeArrow({ x: 100, y: -500 }, view, 10)).toMatchObject({ x: 100, y: 10 });
  });

  it('a pull brings the view to the point as close as the GM looks at it', () => {
    const { engine } = open();
    const zoom = engine.camera.getState().scale * 1.5;
    engine.showPing({ x: 500, y: 400, style: 'pull', userId: 'gm', color: '#fff', zoom });
    engine.camera.update(10_000);
    const { x, y, scale } = engine.camera.getState();
    expect([Math.round(x), Math.round(y)]).toEqual([500, 400]);
    expect(scale).toBeCloseTo(zoom, 3);
  });
});
