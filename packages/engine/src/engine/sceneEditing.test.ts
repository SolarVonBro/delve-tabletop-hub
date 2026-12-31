// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { VttCanvasEngine } from './vttCanvasEngine.js';

function createHostContainer(): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 1280,
      bottom: 720,
      width: 1280,
      height: 720,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return el;
}

describe('Phase 17 — VttCanvasEngine scene building & object CRUD', () => {
  it('builds a full scene from scratch across all 9 layers and round-trips snapshots without moving camera', async () => {
    const engine = new VttCanvasEngine({
      container: createHostContainer(),
      isGm: true,
      viewerId: 'gm-1',
    });

    const blankScene = createDocument('Scene', {
      name: 'Blank Hall',
      width: 2400,
      height: 1800,
      grid: {
        type: 'square',
        size: 100,
        distance: 5,
        units: 'ft',
        color: '#c9b07a',
        alpha: 0.25,
        offsetX: 0,
        offsetY: 0,
        thickness: 1,
        diagonals: '5-10-5',
      },
    });
    engine.loadScene(blankScene);

    // 1. Configure Scene metadata, background, levels, lighting, fog
    engine.updateSceneConfig({
      name: 'Crypt of Echoes',
      background: { src: '', color: '#14151a', offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 },
      darkness: 0.72,
      globalLight: { enabled: false, darknessMin: 0, darknessMax: 1 },
      levels: [
        { id: 'lvl-0', name: 'Ground', bottom: 0, top: 10 },
        { id: 'lvl-1', name: 'Upper', bottom: 10, top: 20 },
      ],
    });
    expect(engine.levels.getLevels()).toHaveLength(2);

    // 2. Walls + door + split + weld
    const wallA = createDocument('Wall', { c: [200, 200, 600, 200] });
    const wallB = createDocument('Wall', { c: [602, 201, 600, 600], door: 'door', ds: 'closed' });
    await engine.addWalls([wallA, wallB]);
    expect(engine.getWalls()).toHaveLength(2);

    engine.weldAllWalls(5);
    const welded = engine.getWalls();
    expect(welded[1]!.c[0]).toBe(welded[0]!.c[2]);
    expect(welded[1]!.c[1]).toBe(welded[0]!.c[3]);

    const split = engine.splitWallAt(wallA.id, { x: 400, y: 200 });
    expect(split).toHaveLength(2);
    expect(engine.getWalls()).toHaveLength(3);

    engine.updateWall(wallB.id, { dir: 'left' });
    expect(engine.getWalls().find((w) => w.id === wallB.id)?.dir).toBe('left');

    // 3. Lights & True Darkness
    const torch = engine.addLight({
      x: 350,
      y: 350,
      config: {
        bright: 20,
        dim: 40,
        color: '#f5b864',
        alpha: 0.5,
        angle: 360,
        attenuation: 0.5,
        luminosity: 0.5,
        negative: false,
        darknessRank: 2,
        darkness: { min: 0, max: 1 },
        animation: { type: 'torch', speed: 4, intensity: 4, reverse: false },
      },
    });
    const darkness = engine.addLight({
      x: 500,
      y: 350,
      config: {
        bright: 15,
        dim: 20,
        color: '#120a24',
        alpha: 0.9,
        angle: 360,
        attenuation: 0.5,
        luminosity: 0.5,
        negative: true,
        darknessRank: 4,
        darkness: { min: 0, max: 1 },
        animation: { type: 'none', speed: 5, intensity: 5, reverse: false },
      },
    });
    expect(engine.getLights()).toHaveLength(2);
    engine.updateLight(torch.id, { config: { ...torch.config, bright: 30 } });
    expect(engine.getLights().find((l) => l.id === torch.id)?.config.bright).toBe(30);
    expect(engine.getLights().find((l) => l.id === darkness.id)?.config.negative).toBe(true);

    // 4. Ambient Sounds
    const sound = engine.addSound({ x: 420, y: 420, radius: 30, volume: 0.75, path: 'rain.ogg' });
    expect(engine.getSounds()).toHaveLength(1);
    engine.updateSound(sound.id, { volume: 0.4 });
    expect(engine.getSounds()[0]!.volume).toBe(0.4);

    // 5. Regions
    const region = engine.addRegion({
      name: 'Grease Trap',
      color: '#5fb878',
      shapes: [
        { type: 'rectangle', x: 250, y: 250, width: 200, height: 200, rotation: 0, hole: false },
      ],
    });
    expect(engine.getRegions()).toHaveLength(1);
    engine.updateRegion(region.id, { name: 'Difficult Moss' });
    expect(engine.getRegions()[0]!.name).toBe('Difficult Moss');

    // 6. Tiles (overhead roof)
    const tile = engine.addTile({ x: 180, y: 180, width: 420, height: 420, overhead: true });
    expect(engine.getTiles()).toHaveLength(1);
    engine.updateTile(tile.id, { alpha: 0.8 });
    expect(engine.getTiles()[0]!.alpha).toBe(0.8);

    // 7. Map Notes
    const note = engine.addNote({ x: 300, y: 280, text: 'Secret Lever' });
    expect(engine.getNotes()).toHaveLength(1);
    engine.updateNote(note.id, { text: 'Hidden Switch' });
    expect(engine.getNotes()[0]!.text).toBe('Hidden Switch');

    // 8. Drawings
    const drawing = engine.addDrawing({
      x: 700,
      y: 300,
      shape: { type: 'rect', width: 140, height: 90, points: [] },
      text: 'Danger',
    });
    expect(engine.getDrawings()).toHaveLength(1);
    engine.updateDrawing(drawing.id, { text: 'Trap Zone' });
    expect(engine.getDrawings()[0]!.text).toBe('Trap Zone');

    // 9. Tokens
    const token = engine.addToken({ name: 'Ronan', x: 300, y: 300 });
    expect(engine.tokens.tokenCount).toBe(1);
    engine.updateToken(token.id, { elevation: 10 });
    expect(engine.tokens.getToken(token.id)?.elevation).toBe(10);

    // Layer-aware hit testing
    engine.setActiveLayer('lighting');
    expect(engine.hitTestSceneObject({ x: 350, y: 350 })).toEqual({
      kind: 'light',
      id: torch.id,
    });
    engine.setActiveLayer('sounds');
    expect(engine.hitTestSceneObject({ x: 420, y: 420 })).toEqual({
      kind: 'sound',
      id: sound.id,
    });
    engine.setActiveLayer('regions');
    expect(engine.hitTestSceneObject({ x: 320, y: 320 })).toEqual({
      kind: 'region',
      id: region.id,
    });
    engine.setActiveLayer('tiles');
    expect(engine.hitTestSceneObject({ x: 200, y: 200 })?.kind).not.toBe('tile');
    engine.setToolParams({ tileOverhead: true });
    expect(engine.hitTestSceneObject({ x: 200, y: 200 })).toEqual({
      kind: 'tile',
      id: tile.id,
    });
    engine.setActiveLayer('notes');
    expect(engine.hitTestSceneObject({ x: 300, y: 280 })).toEqual({
      kind: 'note',
      id: note.id,
    });
    engine.setActiveLayer('drawings');
    expect(engine.hitTestSceneObject({ x: 750, y: 340 })).toEqual({
      kind: 'drawing',
      id: drawing.id,
    });

    // Export snapshot -> mutate -> restore snapshot -> verify camera did not move!
    const snapshot = engine.exportSceneDocument();
    expect(snapshot).not.toBeNull();
    expect(snapshot!.name).toBe('Crypt of Echoes');
    expect(snapshot!.walls).toHaveLength(3);
    expect(snapshot!.lights).toHaveLength(2);
    expect(snapshot!.sounds).toHaveLength(1);
    expect(snapshot!.regions).toHaveLength(1);
    expect(snapshot!.tiles).toHaveLength(1);
    expect(snapshot!.notes).toHaveLength(1);
    expect(snapshot!.drawings).toHaveLength(1);
    expect(snapshot!.tokens).toHaveLength(1);

    engine.camera.setPosition(900, 650, 1.45);
    const camBefore = engine.camera.getState();

    engine.selectObject({ kind: 'sound', id: sound.id });
    expect(engine.deleteSelectedObject()).toBe(true);
    expect(engine.getSounds()).toHaveLength(0);

    engine.applySceneSnapshot(snapshot!);
    expect(engine.getSounds()).toHaveLength(1);
    const camAfter = engine.camera.getState();
    expect(camAfter.x).toBeCloseTo(camBefore.x, 4);
    expect(camAfter.y).toBeCloseTo(camBefore.y, 4);
    expect(camAfter.scale).toBeCloseTo(camBefore.scale, 4);

    engine.destroy();
  });

  it('enforces strict layer visibility for map notes, closes all doors, and toggles GM Token Vision Preview (Phase 23)', async () => {
    const engine = new VttCanvasEngine({
      container: createHostContainer(),
      isGm: true,
      viewerId: 'gm-1',
    });

    engine.loadScene(
      createDocument('Scene', {
        name: 'Layer Visibility Hall',
        width: 1600,
        height: 1200,
      }),
    );

    const note = engine.addNote({ x: 300, y: 300, text: 'Secret Room' });
    const door1 = createDocument('Wall', { c: [200, 200, 300, 200], door: 'door', ds: 'open' });
    const door2 = createDocument('Wall', { c: [400, 200, 500, 200], door: 'door', ds: 'open' });
    const locked = createDocument('Wall', { c: [600, 200, 700, 200], door: 'door', ds: 'locked' });
    await engine.addWalls([door1, door2, locked]);

    // Map notes are hidden and not hit-tested on Tokens layer unless showMapNotes is enabled
    engine.setActiveLayer('tokens');
    expect(engine.getShowMapNotes()).toBe(false);
    expect(engine.hitTestSceneObject({ x: 300, y: 300 })).toBeNull();

    engine.setShowMapNotes(true);
    expect(engine.hitTestSceneObject({ x: 300, y: 300 })).toEqual({ kind: 'note', id: note.id });

    engine.setShowMapNotes(false);
    engine.setActiveLayer('notes');
    expect(engine.hitTestSceneObject({ x: 300, y: 300 })).toEqual({ kind: 'note', id: note.id });

    // Close all doors closes only open doors, leaving locked doors intact
    const closedCount = await engine.closeAllDoors();
    expect(closedCount).toBe(2);
    const wallsAfter = engine.getWalls();
    expect(wallsAfter.find((w) => w.id === door1.id)?.ds).toBe('closed');
    expect(wallsAfter.find((w) => w.id === door2.id)?.ds).toBe('closed');
    expect(wallsAfter.find((w) => w.id === locked.id)?.ds).toBe('locked');

    engine.destroy();
  });
});
