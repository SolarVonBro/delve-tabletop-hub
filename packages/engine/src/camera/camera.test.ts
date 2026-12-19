import { describe, expect, it } from 'vitest';
import { CameraController } from './index.js';

describe('CameraController', () => {
  it('round-trips screen <-> world coordinates and zooms anchored strictly on cursor', () => {
    const camera = new CameraController({
      viewportWidth: 1280,
      viewportHeight: 720,
      sceneWidth: 8192,
      sceneHeight: 8192,
      padding: 0.25,
    });
    camera.setPosition(2000, 1500, 1.0);

    const cursorScreen = { x: 910, y: 240 };
    const worldBefore = camera.screenToWorld(cursorScreen.x, cursorScreen.y);
    const roundTrip = camera.worldToScreen(worldBefore.x, worldBefore.y);
    expect(roundTrip.x).toBeCloseTo(cursorScreen.x, 5);
    expect(roundTrip.y).toBeCloseTo(cursorScreen.y, 5);

    // Zooming in 2x keeps the world coordinate beneath the cursor stationary
    camera.zoomAtScreenPoint(2.0, cursorScreen.x, cursorScreen.y);
    expect(camera.getState().scale).toBeCloseTo(2.0, 5);
    const worldAfter = camera.screenToWorld(cursorScreen.x, cursorScreen.y);
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 5);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 5);
  });

  it('pans with scene-padding bounds clamping and computes zoom-independent UI scale', () => {
    const camera = new CameraController({
      viewportWidth: 1000,
      viewportHeight: 800,
      sceneWidth: 2000,
      sceneHeight: 2000,
      padding: 0.25, // allowed range [-500, 2500]
    });
    camera.setPosition(0, 0, 1.0);
    camera.panByScreenDelta(2000, 2000); // moves toward negative world coords
    expect(camera.getState().x).toBe(-500);
    expect(camera.getState().y).toBe(-500);

    camera.setPosition(1000, 1000, 0.5);
    expect(camera.getZoomIndependentScale()).toBeCloseTo(2.0, 5);
    camera.setPosition(1000, 1000, 2.0);
    expect(camera.getZoomIndependentScale()).toBeCloseTo(0.5, 5);
  });

  it('smoothly animates flyTo and stops cleanly upon arrival', () => {
    const camera = new CameraController({
      viewportWidth: 1280,
      viewportHeight: 720,
      sceneWidth: 8192,
      sceneHeight: 8192,
    });
    camera.setPosition(500, 500, 0.5);
    camera.flyTo({ x: 4000, y: 3000, scale: 1.5, durationMs: 400 });

    expect(camera.isAnimating).toBe(true);
    expect(camera.update(200)).toBe(true);
    const mid = camera.getState();
    expect(mid.x).toBeGreaterThan(1500);
    expect(mid.x).toBeLessThan(3500);
    expect(mid.scale).toBeCloseTo(1.0, 2);

    expect(camera.update(200)).toBe(false);
    expect(camera.isAnimating).toBe(false);
    expect(camera.getState().x).toBeCloseTo(4000, 4);
    expect(camera.getState().y).toBeCloseTo(3000, 4);
    expect(camera.getState().scale).toBeCloseTo(1.5, 4);
  });

  it('fits an 8192x8192 scene cleanly inside viewport and reports accurate visible bounds', () => {
    const camera = new CameraController({
      viewportWidth: 1920,
      viewportHeight: 1080,
      sceneWidth: 8192,
      sceneHeight: 8192,
    });
    camera.fitToScene(40);
    const state = camera.getState();
    expect(state.x).toBe(4096);
    expect(state.y).toBe(4096);
    expect(state.scale).toBeCloseTo((1080 - 80) / 8192, 4);

    const bounds = camera.getVisibleWorldBounds();
    expect(bounds.minX).toBeLessThan(0);
    expect(bounds.maxX).toBeGreaterThan(8192);
  });
});
