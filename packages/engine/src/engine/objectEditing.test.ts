// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocument, type SceneDocument } from '@delve/shared';
import {
  VttCanvasEngine,
  type CanvasContextMenuEvent,
  type CanvasToolMode,
  type SceneLayerId,
  type VttCanvasEngineOptions,
} from './vttCanvasEngine.js';

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

type Keys = Pick<KeyboardEventInit, 'shiftKey' | 'ctrlKey' | 'altKey'>;

/** An engine at scale 1 with the corner of the map in the corner of the screen, driven by real events. */
function table(
  layer: SceneLayerId,
  tool: CanvasToolMode,
  extra: Partial<SceneDocument> = {},
  options: Partial<VttCanvasEngineOptions> = {},
) {
  const container = document.createElement('div');
  container.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  const reasons: string[] = [];
  const engine = new VttCanvasEngine({
    container,
    isGm: true,
    viewerId: 'gm',
    onSceneMutated: (reason) => reasons.push(reason),
    ...options,
  });
  engines.push(engine);
  engine.loadScene(
    createDocument('Scene', { name: 'Hall', width: 1280, height: 720, padding: 0, ...extra }),
  );
  engine.setActiveLayer(layer);
  engine.setToolMode(tool);
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  (engine as unknown as { bindInputListeners(canvas: HTMLCanvasElement): void }).bindInputListeners(
    canvas,
  );

  const fire = (type: string, x: number, y: number, button = 0, keys: Keys = {}): void => {
    const at = engine.camera.worldToScreen(x, y);
    canvas.dispatchEvent(
      new PointerEvent(type, { clientX: at.x, clientY: at.y, button, bubbles: true, ...keys }),
    );
  };
  return {
    engine,
    canvas,
    reasons,
    fire,
    drag(from: [number, number], to: [number, number], keys: Keys = {}): void {
      fire('pointerdown', ...from, 0, keys);
      fire('pointermove', ...to, 0, keys);
      fire('pointerup', ...to, 0, keys);
    },
    click(x: number, y: number, keys: Keys = {}): void {
      fire('pointerdown', x, y, 0, keys);
      fire('pointerup', x, y, 0, keys);
    },
    rightClick(x: number, y: number, keys: Keys = {}): void {
      fire('pointerdown', x, y, 2, keys);
      fire('pointerup', x, y, 2, keys);
    },
    hover: (x: number, y: number) => fire('pointermove', x, y),
    key(code: string, keys: Keys = {}): void {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, ...keys }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code }));
    },
    wheel(deltaY: number, keys: Keys): void {
      // The wheel event of happy-dom knows nothing of the keys held with it
      const event = new MouseEvent('wheel', { clientX: 5, clientY: 5, cancelable: true, ...keys });
      canvas.dispatchEvent(Object.assign(event, { deltaX: 0, deltaY }));
    },
    selected: () => engine.getSelectedObjects().map(({ id }) => id),
  };
}

const tile = (id: string, x: number, y: number, extra: object = {}) =>
  createDocument('Tile', { x, y, width: 100, height: 100, ...extra }, { id });

describe('several objects of a layer', () => {
  const tiles = [tile('a', 100, 100), tile('b', 300, 100), tile('c', 500, 400)];

  it('selects with a frame, with Shift and with Ctrl+A', () => {
    const t = table('tiles', 'tileSelect', {
      tiles: [...tiles, tile('roof', 0, 0, { elevation: 20 })],
    });
    t.drag([50, 50], [350, 250]);
    expect(t.selected()).toEqual(['a', 'b']);
    t.click(550, 450, { shiftKey: true });
    expect(t.selected()).toEqual(['a', 'b', 'c']);
    t.click(150, 150, { shiftKey: true });
    expect(t.selected()).toEqual(['b', 'c']);
    t.click(350, 150);
    expect(t.selected()).toEqual(['b']);
    t.click(700, 600);
    expect(t.selected()).toEqual([]);
    // Roofs belong to the foreground mode
    t.key('KeyA', { ctrlKey: true });
    expect(t.selected()).toEqual(['a', 'b', 'c']);
    t.engine.setToolParams({ tileForeground: true });
    t.key('KeyA', { ctrlKey: true });
    expect(t.selected()).toEqual(['roof']);
    expect(t.reasons).toEqual([]);

    t.engine.setActiveLayer('walls');
    expect(t.selected()).toEqual([]);
  });

  it('moves the selection together as one step, without the locked ones', () => {
    const t = table('tiles', 'tileSelect', {
      tiles: [...tiles, tile('fixed', 700, 100, { locked: true })],
    });
    t.key('KeyA', { ctrlKey: true });
    t.drag([150, 150], [268, 150]);
    const places = Object.fromEntries(t.engine.getTiles().map(({ id, x, y }) => [id, [x, y]]));
    expect(places).toEqual({ a: [200, 100], b: [400, 100], c: [600, 400], fixed: [700, 100] });
    expect(t.reasons).toEqual(['move:tile']);
    expect(t.selected()).toHaveLength(4);

    // A press on a locked one moves nothing
    t.drag([750, 150], [850, 250]);
    expect(t.reasons).toEqual(['move:tile']);
    // Shift leaves the grid alone
    t.click(700, 600);
    t.drag([250, 150], [263, 157], { shiftKey: true });
    expect(t.engine.getTiles()[0]).toMatchObject({ x: 213, y: 107 });
  });

  it('copies, cuts and pastes at the pointer, and deletes', () => {
    const t = table('tiles', 'tileSelect', { tiles });
    t.drag([50, 50], [350, 250]);
    t.key('KeyC', { ctrlKey: true });
    t.hover(600, 500);
    t.key('KeyV', { ctrlKey: true, altKey: true });
    const pasted = t.engine.getTiles().slice(3);
    expect(pasted.map(({ x, y, hidden }) => [x, y, hidden])).toEqual([
      [600, 500, true],
      [800, 500, true],
    ]);
    expect(t.selected()).toEqual(pasted.map(({ id }) => id));

    t.key('KeyX', { ctrlKey: true });
    expect(t.engine.getTiles()).toHaveLength(3);
    t.hover(0, 0);
    t.key('KeyV', { ctrlKey: true });
    expect(t.engine.deleteSelectedObject()).toBe(true);
    expect(t.engine.getTiles().map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(t.reasons).toEqual(['paste:tile', 'delete:tile', 'paste:tile', 'delete:tile']);
    // Tiles are not pasted on the layer of the walls
    t.engine.setActiveLayer('walls');
    t.key('KeyV', { ctrlKey: true });
    expect(t.engine.getTiles()).toHaveLength(3);
  });

  it('nudges with the arrows, turns with the wheel and resizes by the corner', () => {
    const t = table('tiles', 'tileSelect', { tiles });
    t.click(150, 150);
    t.key('ArrowRight');
    expect(t.engine.getTiles()[0]).toMatchObject({ x: 200, y: 100 });
    t.wheel(100, { ctrlKey: true });
    t.wheel(100, { shiftKey: true });
    expect(t.engine.getTiles()[0]!.rotation).toBe(45);
    t.wheel(-100, { shiftKey: true });
    t.key('ArrowLeft', { shiftKey: true });
    expect(t.engine.getTiles()[0]!.rotation).toBe(90);
    t.key('ArrowDown', { shiftKey: true });
    expect(t.engine.getTiles()[0]!.rotation).toBe(0);

    t.drag([300, 200], [400, 250]);
    expect(t.engine.getTiles()[0]).toMatchObject({ x: 200, y: 100, width: 200, height: 150 });
    expect(t.reasons.at(-1)).toBe('resize:tile');

    // Nothing selected: the arrows move the view
    t.click(700, 600);
    const before = t.engine.getTiles();
    const fly = vi.spyOn(t.engine.camera, 'flyTo');
    t.key('ArrowRight');
    expect(fly).toHaveBeenCalledTimes(1);
    expect(t.engine.getTiles()).toEqual(before);
  });

  it('lets go of what an undo has taken off the scene', () => {
    const t = table('tiles', 'tileSelect', { tiles });
    const before = t.engine.exportSceneDocument()!;
    t.click(150, 150);
    t.key('KeyC', { ctrlKey: true });
    t.hover(600, 500);
    t.key('KeyV', { ctrlKey: true });
    expect(t.selected()).toHaveLength(1);
    t.engine.applySceneSnapshot(before);
    expect(t.selected()).toEqual([]);
  });

  it('changes the whole selection from the HUD', () => {
    const t = table('tiles', 'tileSelect', { tiles });
    t.drag([50, 50], [350, 250]);
    t.engine.toggleObjects({ kind: 'tile', id: 'a' }, 'hidden');
    expect(t.engine.getTiles().map(({ hidden }) => hidden)).toEqual([true, true, false]);
    t.engine.toggleObjects({ kind: 'tile', id: 'c' }, 'locked');
    expect(t.engine.getTiles().map(({ locked }) => locked)).toEqual([false, false, true]);
    t.engine.sortObjects({ kind: 'tile', id: 'b' }, true);
    expect(t.engine.getTiles().map(({ sort }) => sort)).toEqual([1, 2, 0]);
    expect(t.engine.getObjectHud({ kind: 'tile', id: 'a' })).toMatchObject({ hidden: true });
    expect(t.engine.getObjectHud({ kind: 'wall', id: 'a' })).toBeNull();
  });

  it('keeps several walls selected on a double click and moves them whole', () => {
    const walls = [
      createDocument('Wall', { c: [100, 100, 300, 100] }, { id: 'w1' }),
      createDocument('Wall', { c: [100, 300, 300, 300] }, { id: 'w2' }),
    ];
    const opened: string[] = [];
    const t = table(
      'walls',
      'wallSelect',
      { walls },
      {
        onObjectDoubleClick: ({ id }) => opened.push(id),
      },
    );
    t.drag([50, 50], [350, 350]);
    expect(t.selected()).toEqual(['w1', 'w2']);
    const at = t.engine.camera.worldToScreen(200, 100);
    t.click(200, 100);
    t.canvas.dispatchEvent(new MouseEvent('dblclick', { clientX: at.x, clientY: at.y }));
    expect(opened).toEqual(['w1']);
    expect(t.selected()).toEqual(['w1', 'w2']);
    t.drag([200, 100], [300, 200]);
    expect(t.engine.getWalls().map(({ c }) => c)).toEqual([
      [200, 200, 400, 200],
      [200, 400, 400, 400],
    ]);
  });
});

describe('drawing on the layers', () => {
  it('takes back the last corner of a polygon with a right click and closes it at the first one', () => {
    const t = table('drawings', 'drawPolygon');
    for (const [x, y] of [
      [100, 100],
      [300, 100],
      [300, 300],
      [500, 500],
    ] as const) {
      t.click(x, y);
    }
    t.rightClick(600, 600);
    t.click(100, 100);
    expect(t.engine.getDrawings()).toMatchObject([
      { x: 100, y: 100, shape: { type: 'polygon', points: [0, 0, 200, 0, 200, 200, 0, 0] } },
    ]);

    t.click(100, 100);
    t.rightClick(600, 600);
    // Nothing left to take back: the click reaches the map again
    const menus: CanvasContextMenuEvent[] = [];
    const other = table(
      'regions',
      'regionPolygon',
      {},
      {
        onObjectContextMenu: (ev) => menus.push(ev),
      },
    );
    other.click(100, 100);
    other.rightClick(600, 600);
    expect(menus).toHaveLength(0);
    other.rightClick(600, 600);
    expect(menus).toHaveLength(1);
  });

  it('makes no tile of a click, and puts a new one on the floor or in the foreground', () => {
    const t = table('tiles', 'tilePlace', { foregroundElevation: 30 });
    t.click(300, 300);
    expect(t.engine.getTiles()).toHaveLength(0);
    t.drag([100, 100], [300, 300]);
    t.engine.setToolMode('tilePlace');
    t.engine.setToolParams({ tileForeground: true });
    t.drag([500, 100], [700, 300]);
    expect(t.engine.getTiles()).toMatchObject([
      { elevation: 0, sort: 0, width: 200, occlusion: { mode: 'none' } },
      { elevation: 30, width: 200, occlusion: { mode: 'fade' } },
    ]);
    expect(t.reasons).toEqual(['add:tile', 'add:tile']);
  });

  it('keeps a video of a tile and the limits of a roof when only a part of them changes', () => {
    const { engine } = table('tiles', 'tileSelect');
    const { id } = engine.addTile({ x: 0, y: 0, width: 100, height: 100 });
    engine.updateTile(id, { restrictions: { light: true, weather: false } });
    engine.updateTile(id, { video: { loop: false } } as never);
    expect(engine.getTiles()[0]).toMatchObject({
      restrictions: { light: true, weather: false },
      video: { loop: false, autoplay: true, playback: null },
    });
  });

  it('asks for the text of a new frame, and for the one of a drawing that is there', () => {
    const written: [string, boolean][] = [];
    const t = table(
      'drawings',
      'drawText',
      {},
      {
        onWriteDrawing: (id, isNew) => written.push([id, isNew]),
      },
    );
    t.drag([100, 100], [300, 200]);
    const [frame] = t.engine.getDrawings();
    expect(frame).toMatchObject({ text: '', shape: { type: 'rect', width: 200 } });
    t.engine.updateDrawing(frame!.id, { text: 'Inn' });
    t.click(200, 150);
    expect(written).toEqual([
      [frame!.id, true],
      [frame!.id, false],
    ]);
    expect(t.engine.getDrawingText(frame!.id)).toMatchObject({
      center: t.engine.camera.worldToScreen(200, 150),
    });
    expect(t.engine.getDrawings()).toHaveLength(1);
  });

  it('adds a shape to the selected region and cuts holes', () => {
    const t = table('regions', 'regionRect');
    t.drag([100, 100], [500, 500]);
    t.engine.setToolParams({ regionHole: true });
    t.drag([200, 200], [300, 300]);
    expect(t.engine.getRegions()).toHaveLength(1);
    expect(t.engine.getRegions()[0]!.shapes.map(({ hole }) => hole)).toEqual([false, true]);
    t.engine.releaseObjects();
    t.engine.setToolParams({ regionHole: false });
    t.drag([600, 100], [700, 200]);
    expect(t.engine.getRegions()).toHaveLength(2);
  });

  it('draws a light from an empty place only with a drag, and takes hold of one that is there', () => {
    const t = table('lighting', 'lightPlace');
    t.click(400, 300);
    expect(t.engine.getLights()).toHaveLength(0);
    t.drag([400, 300], [600, 300]);
    expect(t.engine.getLights()).toMatchObject([
      { x: 400, y: 300, config: { bright: 5, dim: 10, color: null } },
    ]);
    t.drag([400, 300], [500, 400]);
    expect(t.engine.getLights()).toMatchObject([{ x: 500, y: 400 }]);
    expect(t.reasons).toEqual(['add:light', 'move:light']);

    // Without a selection the keys work with the light under the pointer
    t.engine.releaseObjects();
    t.hover(500, 400);
    expect(t.engine.deleteSelectedObject()).toBe(true);
    expect(t.engine.getLights()).toHaveLength(0);
  });

  it('snaps to the corners of squares while that is forced', () => {
    const t = table('drawings', 'drawRect');
    t.drag([110, 110], [240, 260]);
    expect(t.engine.getDrawings()[0]!.shape).toMatchObject({ width: 125, height: 150 });
    t.engine.setToolParams({ snapToVertices: true });
    t.drag([110, 110], [240, 260]);
    expect(t.engine.getDrawings()[1]).toMatchObject({
      x: 100,
      y: 100,
      shape: { width: 100, height: 200 },
    });
  });

  it('repeats the wall that was changed last', async () => {
    const t = table('walls', 'walls', {
      walls: [createDocument('Wall', { c: [0, 0, 100, 0] }, { id: 'w' })],
    });
    t.engine.updateWall('w', { sight: 'limited', move: 'none', doorSound: 'jail' });
    t.engine.setToolParams({ wallPreset: 'clone' });
    t.drag([100, 300], [300, 300]);
    await vi.waitFor(() => expect(t.reasons).toEqual(['add:wall']));
    const [, copy] = t.engine.getWalls();
    expect(copy).toMatchObject({
      c: [100, 300, 300, 300],
      sight: 'limited',
      move: 'none',
      doorSound: 'jail',
    });
    expect(copy!.id).not.toBe('w');
  });
});

describe('keys and right clicks', () => {
  it('tells a double right click from two single ones and leaves tokens of other layers alone', () => {
    const menus: (string | null)[] = [];
    const doubles: string[] = [];
    const t = table(
      'tiles',
      'tileSelect',
      {
        tiles: [tile('a', 100, 100)],
        tokens: [createDocument('Token', { name: 'Hero', x: 500, y: 400 }, { id: 'hero' })],
      },
      {
        onObjectContextMenu: ({ ref }) => menus.push(ref?.id ?? null),
        onObjectDoubleRightClick: ({ id }) => doubles.push(id),
      },
    );
    t.rightClick(150, 150);
    t.rightClick(150, 150);
    expect([menus, doubles]).toEqual([['a'], ['a']]);
    t.rightClick(550, 450);
    t.rightClick(550, 450, { shiftKey: true });
    expect(menus).toEqual(['a', null, 'hero']);
  });

  it('cancels what is in the works, then lets go of the selection', () => {
    const t = table('tiles', 'tileSelect', { tiles: [tile('a', 100, 100)] });
    const at = t.engine.camera.worldToScreen(150, 150);
    const press = (type: string, dx: number): void => {
      t.canvas.dispatchEvent(
        new PointerEvent(type, { clientX: at.x + dx, clientY: at.y, button: 0 }),
      );
    };
    press('pointerdown', 0);
    press('pointermove', 200);
    expect(t.engine.getTiles()[0]!.x).not.toBe(100);
    expect(t.engine.cancelWorkflow()).toBe(true);
    expect(t.engine.getTiles()[0]!.x).toBe(100);
    press('pointerup', 200);
    expect(t.reasons).toEqual([]);
    expect(t.engine.cancelWorkflow()).toBe(false);
    expect(t.engine.releaseObjects()).toBe(true);
    expect(t.engine.releaseObjects()).toBe(false);
  });

  it('leaves the keyboard to a dialog over the game', () => {
    let blocked = true;
    const t = table(
      'tokens',
      'select',
      {
        tokens: [createDocument('Token', { name: 'Hero', x: 200, y: 200 }, { id: 'hero' })],
      },
      { areKeysBlocked: () => blocked },
    );
    t.engine.tokens.selectToken('hero');
    const step = vi.spyOn(t.engine as unknown as { stepTokens(): Promise<void> }, 'stepTokens');
    t.key('ArrowRight');
    expect(step).not.toHaveBeenCalled();
    blocked = false;
    t.key('ArrowRight');
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('lets a player work with their own drawings only', () => {
    const drawing = (id: string, author: string, x: number) =>
      createDocument(
        'Drawing',
        { x, y: 100, author, shape: { type: 'rect', width: 100, height: 100, points: [] } },
        { id },
      );
    const t = table(
      'drawings',
      'drawSelect',
      { drawings: [drawing('mine', 'ann', 100), drawing('his', 'bob', 300)] },
      { isGm: false, viewerId: 'ann' },
    );
    t.key('KeyA', { ctrlKey: true });
    expect(t.selected()).toEqual(['mine']);
    t.click(350, 150);
    t.key('KeyC', { ctrlKey: true });
    t.key('KeyV', { ctrlKey: true });
    expect(t.engine.getDrawings()).toHaveLength(2);
    expect(t.engine.toggleObjects({ kind: 'drawing', id: 'his' }, 'hidden')).toBe(false);
    t.drag([350, 150], [450, 250]);
    expect(t.engine.getDrawings()[1]).toMatchObject({ x: 300, y: 100 });
  });
});

describe('regions and areas of effects', () => {
  const player = { isGm: false, viewerId: 'ann', viewerColor: '#3366ff' };
  const circle = { type: 'circle', x: 300, y: 300, radius: 100, hole: false } as const;
  const owned = { default: 0, users: { ann: 3 } };
  const region = (id: string, extra: object = {}) =>
    createDocument('Region', { shapes: [circle], ...extra }, { id });

  it('draws an area in the colour of the person, open to all, with a drag', () => {
    const t = table('regions', 'regionCone', {}, player);
    t.engine.setToolParams({ templateMode: true });
    t.click(300, 300);
    expect(t.engine.getRegions()).toEqual([]);
    t.drag([310, 290], [590, 320]);
    expect(t.engine.getRegions()).toMatchObject([
      {
        color: '#3366ff',
        visibility: 'always',
        highlightMode: 'coverage',
        displayMeasurements: true,
        restriction: { enabled: true, type: 'move' },
        ownership: owned,
        shapes: [{ type: 'cone', x: 300, y: 300, radius: 300, rotation: 0, angle: 90 }],
        flags: { delve: { areaShape: 'cone' } },
      },
    ]);
    // Another one is a region of its own even while the first is selected
    t.drag([700, 300], [700, 500]);
    expect(t.engine.getRegions()).toHaveLength(2);
    expect(t.reasons).toEqual(['add:region', 'add:region']);

    t.engine.setToolMode('regionCircle');
    const press = (type: string, x: number, y: number) =>
      t.canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0 }));
    press('pointerdown', 100, 100);
    press('pointermove', 300, 100);
    t.key('Escape');
    press('pointerup', 300, 100);
    expect(t.engine.getRegions()).toHaveLength(2);
  });

  it('draws an emanation around the token under the pointer', () => {
    const large = createDocument('Token', { x: 400, y: 400, width: 2, height: 2 }, { id: 'ogre' });
    const t = table('regions', 'regionEmanation', { tokens: [large] });
    t.engine.setToolParams({ templateMode: true });
    t.drag([450, 450], [700, 500]);
    expect(t.engine.getRegions()[0]!.shapes).toEqual([
      {
        type: 'emanation',
        base: { x: 400, y: 400, width: 200, height: 200 },
        radius: 100,
        hole: false,
      },
    ]);
  });

  it('puts the area of a spell down in two clicks, and a right click goes back', () => {
    const t = table('tokens', 'select', {}, player);
    const start = () =>
      t.engine.placeArea({ shape: 'cone', distance: 15 }, { name: 'Fire', messageId: 'card' });
    start();
    t.hover(410, 290);
    t.click(410, 290);
    expect(t.engine.isPlacingRegion).toBe(true);
    expect(t.engine.getRegions()).toEqual([]);
    t.hover(400, 600);
    t.click(400, 600);
    expect(t.engine.isPlacingRegion).toBe(false);
    expect(t.engine.getRegions()).toMatchObject([
      {
        name: 'Fire',
        ownership: owned,
        shapes: [{ type: 'cone', x: 400, y: 300, radius: 300, rotation: 90 }],
        flags: { delve: { areaShape: 'cone', messageId: 'card' } },
      },
    ]);
    start();
    t.click(410, 290);
    t.rightClick(410, 290);
    expect(t.engine.isPlacingRegion).toBe(true);
    t.rightClick(410, 290);
    expect(t.engine.isPlacingRegion).toBe(false);
    start();
    t.key('Escape');
    expect(t.engine.isPlacingRegion).toBe(false);
    start();
    t.wheel(100, {});
    t.click(700, 300, { shiftKey: true });
    expect(t.engine.getRegions()[1]!.shapes).toMatchObject([{ x: 700, y: 300, rotation: 45 }]);
    expect(t.reasons).toEqual(['add:region', 'add:region']);

    expect(t.engine.removeRegions(({ name }) => name === 'Fire')).toBe(2);
  });

  it('changes the shapes of the selected region by their handles', () => {
    const t = table('regions', 'regionSelect', {
      regions: [
        region('r', {
          shapes: [circle, { type: 'cone', x: 700, y: 300, radius: 200, angle: 90, rotation: 0 }],
        }),
      ],
    });
    const shapes = () => t.engine.getRegions()[0]!.shapes;
    t.click(330, 330);
    // The middle moves, the edge changes the size
    t.drag([300, 300], [400, 400]);
    expect(shapes()[0]).toMatchObject({ x: 400, y: 400, radius: 100 });
    t.drag([500, 400], [600, 400]);
    expect(shapes()[0]).toMatchObject({ x: 400, y: 400, radius: 200 });
    t.hover(700, 300);
    t.wheel(100, { ctrlKey: true });
    expect(shapes()[1]).toMatchObject({ rotation: 45 });
    expect(t.reasons).toEqual(['move:region', 'resize:region', 'rotate:region']);
    // Delete over a handle takes one shape, then the whole region
    t.hover(400, 400);
    t.key('Delete');
    expect(shapes()).toMatchObject([{ type: 'cone' }]);
    t.hover(50, 50);
    t.key('Delete');
    expect(t.engine.getRegions()).toEqual([]);
  });

  it('shows a region to those it is meant for, and lets a player change only their own', () => {
    const regions = [
      region('mine', { ownership: owned, visibility: 'always' }),
      region('theirs', { visibility: 'always', shapes: [{ ...circle, x: 700 }] }),
      region('gm', { visibility: 'gm', shapes: [{ ...circle, y: 600 }] }),
      region('own-on-layer', { ownership: owned, shapes: [{ ...circle, x: 1000 }] }),
      region('own-locked', {
        ownership: owned,
        locked: true,
        shapes: [{ ...circle, x: 1000, y: 600 }],
      }),
    ];
    const pick = (t: ReturnType<typeof table>, x: number, y: number) => {
      t.click(100, 700);
      t.click(x, y);
      return t.selected();
    };
    const t = table('regions', 'regionSelect', { regions }, player);
    expect(pick(t, 320, 320)).toEqual(['mine']);
    expect(pick(t, 720, 320)).toEqual([]);
    expect(pick(t, 320, 620)).toEqual([]);
    expect(pick(t, 1020, 320)).toEqual(['own-on-layer']);
    expect(pick(t, 1020, 620)).toEqual([]);
    expect(t.engine.clearableRegions().map(({ id }) => id)).toEqual(['mine', 'own-on-layer']);
    expect(t.engine.removeRegions()).toBe(3);
    expect(t.engine.getRegions().map(({ id }) => id)).toEqual(['theirs', 'gm']);

    const gm = table('regions', 'regionSelect', { regions });
    expect(pick(gm, 320, 620)).toEqual(['gm']);
    expect(gm.engine.clearableRegions()).toHaveLength(4);
  });

  it('carries attached regions with their token and finds who stands on the squares', () => {
    const tokens = [
      createDocument('Token', { x: 200, y: 200 }, { id: 'hero' }),
      createDocument('Token', { x: 500, y: 200 }, { id: 'rat' }),
    ];
    const aura = region('aura', {
      visibility: 'always',
      highlightMode: 'coverage',
      attachment: { token: 'hero' },
      shapes: [
        { type: 'emanation', base: { x: 200, y: 200, width: 100, height: 100 }, radius: 100 },
      ],
    });
    const t = table('tokens', 'select', { tokens, regions: [aura] });
    expect(t.engine.targetTokensInAreas()).toEqual(['hero']);
    t.drag([250, 250], [450, 250]);
    expect(t.engine.getRegions()[0]!.shapes[0]).toMatchObject({ base: { x: 400, y: 200 } });
    expect(t.engine.targetTokensInAreas().sort()).toEqual(['hero', 'rat']);
    // The host has carried them already when the scene comes from it
    const scene = t.engine.exportSceneDocument()!;
    t.engine.tokens.setTokens([{ ...scene.tokens[0]!, x: 100 }, scene.tokens[1]!]);
    expect(t.engine.getRegions()[0]!.shapes[0]).toMatchObject({ base: { x: 400, y: 200 } });
  });
});

describe('walls and doors', () => {
  const wall = (id: string, c: [number, number, number, number], extra: object = {}) =>
    createDocument('Wall', { c, ...extra }, { id });
  const coords = (t: ReturnType<typeof table>) => t.engine.getWalls().map(({ c }) => c);

  it('draws one wall by dragging and a chain with Ctrl', () => {
    const t = table('walls', 'walls');
    t.click(100, 100);
    expect(coords(t)).toEqual([]);
    t.drag([100, 100], [300, 100]);
    expect(coords(t)).toEqual([[100, 100, 300, 100]]);
    // Ctrl: from the end of the last wall, then on and on until the right button
    const ctrl = { ctrlKey: true };
    t.click(300, 300, ctrl);
    t.click(500, 300, ctrl);
    t.rightClick(600, 600);
    t.click(700, 700);
    expect(coords(t).slice(1)).toEqual([
      [300, 100, 300, 300],
      [300, 300, 500, 300],
    ]);
    // Ctrl over a wall goes on from the end that is closer
    t.drag([120, 100], [100, 300], ctrl);
    t.key('Escape');
    expect(coords(t)[3]).toEqual([100, 100, 100, 300]);
  });

  it('gives a window the threshold of two squares of the scene', () => {
    const t = table('walls', 'walls');
    t.engine.setGrid({ distance: 10 });
    t.engine.setWallPreset('window');
    t.drag([100, 100], [300, 100]);
    expect(t.engine.getWalls()[0]!.threshold).toMatchObject({ sight: 20, light: 20 });
  });

  it('drags the corner of a room and leaves the corners it passes alone', () => {
    const walls = [
      wall('a', [100, 100, 300, 100]),
      wall('b', [300, 100, 300, 300]),
      wall('c', [500, 100, 700, 100]),
    ];
    const t = table('walls', 'wallSelect', { walls });
    t.fire('pointerdown', 300, 100);
    t.fire('pointermove', 500, 100);
    t.fire('pointermove', 500, 200);
    t.fire('pointerup', 500, 200);
    expect(coords(t)).toEqual([
      [100, 100, 500, 200],
      [500, 200, 300, 300],
      [500, 100, 700, 100],
    ]);
    expect(t.reasons).toEqual(['move:wall']);

    t.fire('pointerdown', 500, 200);
    t.fire('pointermove', 600, 600);
    t.key('Escape');
    t.fire('pointerup', 600, 600);
    expect(coords(t)[0]).toEqual([100, 100, 500, 200]);
    expect(t.reasons).toEqual(['move:wall']);
  });

  it('selects the whole chain with Alt', () => {
    const t = table('walls', 'wallSelect', {
      walls: [
        wall('a', [100, 100, 300, 100]),
        wall('b', [300, 100, 300, 300]),
        wall('c', [500, 100, 700, 100]),
      ],
    });
    t.click(200, 100, { altKey: true });
    expect(t.selected().sort()).toEqual(['a', 'b']);
    t.click(600, 100);
    expect(t.selected()).toEqual(['c']);
  });

  it('opens and locks doors by their icons on every layer', async () => {
    const door = wall('door', [300, 100, 300, 300], { door: 'door', doorSound: 'jail' });
    const secret = wall('secret', [500, 100, 500, 300], { door: 'secret' });
    const t = table('lights', 'lightSelect', { walls: [door, secret] });
    const heard: string[] = [];
    t.engine.doors.on('door:sound', ({ wallId, kind }) => heard.push(`${wallId}:${kind}`));
    const states = () => t.engine.getWalls().map(({ ds }) => ds);
    t.click(300, 200);
    t.click(500, 200, { altKey: true });
    await vi.waitFor(() => expect(states()).toEqual(['open', 'open']));
    // An open door is not locked
    t.rightClick(300, 200);
    t.click(300, 200);
    await vi.waitFor(() => expect(states()[0]).toBe('closed'));
    t.rightClick(300, 200);
    await vi.waitFor(() => expect(states()[0]).toBe('locked'));
    t.click(300, 200);
    expect(states()[0]).toBe('locked');
    expect(heard).toEqual(['door:open', 'door:close', 'door:lock', 'door:test']);
    await vi.waitFor(() =>
      expect(t.reasons).toEqual(['door:toggle', 'door:toggle', 'door:toggle', 'door:lock']),
    );
  });

  it('shows a player only the doors their token sees, and asks before they are used', async () => {
    const doors = [
      wall('near', [300, 100, 300, 200], { door: 'door' }),
      wall('behind', [600, 100, 600, 200], { door: 'door' }),
      wall('secret', [100, 300, 200, 300], { door: 'secret' }),
    ];
    const hero = createDocument('Token', { name: 'Hero', x: 100, y: 100 }, { id: 'hero' });
    const asked: string[] = [];
    let mayUse = false;
    const t = table(
      'tokens',
      'select',
      {
        globalLight: { enabled: true },
        walls: [...doors, wall('side', [300, 0, 300, 100]), wall('low', [300, 200, 300, 720])],
        tokens: [hero],
      },
      {
        isGm: false,
        mayUseDoor: ({ id }) => {
          asked.push(`may:${id}`);
          return mayUse;
        },
      },
    );
    t.engine.setOwnerTokenIds(['hero']);
    t.engine.doors.on('door:requested', ({ wallId, state }) => asked.push(`${wallId}:${state}`));
    const shown = () =>
      (t.engine as unknown as { shownDoors(): { id: string }[] }).shownDoors().map(({ id }) => id);
    await vi.waitFor(() => expect(shown()).toEqual(['near']));
    t.click(600, 150);
    t.click(150, 300);
    t.click(300, 150);
    mayUse = true;
    t.click(300, 150);
    expect(asked).toEqual(['may:near', 'may:near', 'near:open']);
    expect(t.engine.getWalls()[0]!.ds).toBe('closed');

    // Through the open door the token sees the next one
    await t.engine.setDoorState('near', 'open');
    await vi.waitFor(() => expect(shown()).toEqual(['near', 'behind']));
  });
});
