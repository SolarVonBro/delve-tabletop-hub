// @vitest-environment happy-dom
import { createDocument, type SceneDocument } from '@delve/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { VttCanvasEngine } from './vttCanvasEngine.js';

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

function table(scene: Partial<SceneDocument> = {}, view?: { x: number; y: number; scale: number }) {
  const container = document.createElement('div');
  container.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  const engine = new VttCanvasEngine({ container, isGm: true, viewerId: 'gm' });
  engines.push(engine);
  engine.camera.setViewport(1280, 720);
  const doc = createDocument('Scene', { name: 'Зал', width: 2000, height: 1000, ...scene });
  engine.loadScene(doc, { view });
  return { engine, doc };
}

describe('the settings of a scene', () => {
  it('are kept with the scene, and a snapshot brings them back', () => {
    const { engine } = table();
    const patch = {
      tokenVision: false,
      initialView: { x: 100, y: 200, scale: 0.5 },
      journalId: 'guide',
      journalPageId: 'page',
      playlistId: 'inn',
      playlistSoundId: 'lute',
      foregroundElevation: 30,
      navOrder: 20,
      ownership: { default: 2, users: {} },
    } as const;
    engine.updateSceneConfig(patch);
    const saved = engine.exportSceneDocument()!;
    expect(saved).toMatchObject(patch);
    engine.updateSceneConfig({ tokenVision: true, journalId: null });
    engine.applySceneSnapshot(saved);
    expect(engine.exportSceneDocument()).toMatchObject(patch);
  });

  it('open the scene at the wanted place, or show all of it', () => {
    const { engine } = table({}, { x: 600, y: 400, scale: 1.5 });
    expect(engine.camera.getState()).toMatchObject({ x: 600, y: 400, scale: 1.5 });
    expect(table().engine.camera.getState()).toMatchObject({ x: 1000, y: 500 });
  });
});
