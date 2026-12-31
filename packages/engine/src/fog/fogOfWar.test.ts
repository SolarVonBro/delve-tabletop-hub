import { describe, expect, it } from 'vitest';
import { FogOfWarManager } from './index.js';

const scene = (id: string) => ({ sceneId: id, sceneWidth: 1024, sceneHeight: 1024, cellSize: 32 });

describe('FogOfWarManager (cells per viewer, brush, darkness masking)', () => {
  it('reveals visibility polygons for one viewer and tells which cells are new', () => {
    const fog = new FogOfWarManager(scene('scene-1'));
    // Square vision polygon covering [100..400, 100..400]
    const visionPoly = new Float32Array([100, 100, 400, 100, 400, 400, 100, 400]);
    const found = new Uint8Array(fog.cols * fog.rows);
    const revealed = fog.revealPolygon('alice', visionPoly, found);
    expect(revealed).toBeGreaterThan(50);
    expect(found).toEqual(fog.getGrid('alice'));
    expect(fog.isExploredAt('alice', { x: 250, y: 250 })).toBe(true);
    expect(fog.isExploredAt('alice', { x: 800, y: 800 })).toBe(false);
    expect(fog.isExploredAt('bob', { x: 250, y: 250 })).toBe(false);

    const again = new Uint8Array(found.length);
    expect(fog.revealPolygon('alice', visionPoly, again)).toBe(0);
    expect(again.some(Boolean)).toBe(false);
  });

  it('takes over the cells of a viewer and says when something explored was taken away', () => {
    const fog = new FogOfWarManager(scene('scene-1'));
    const cells = new Uint8Array(fog.cols * fog.rows).fill(1, 0, 10);
    expect(fog.setGrid('alice', cells)).toBe(false);
    expect(fog.isExploredAt('alice', { x: 16, y: 16 })).toBe(true);
    expect(fog.setGrid('alice', new Uint8Array(cells.length))).toBe(true);
    expect(fog.getExploredRatio('alice')).toBe(0);
  });

  it('has a reveal / hide brush for the GM and masks explored cells with darkness', () => {
    const fog = new FogOfWarManager(scene('scene-2'));
    const touched = new Uint8Array(fog.cols * fog.rows);
    fog.paintBrush('party', { x: 500, y: 500 }, 160, 'reveal', { touched });
    expect(touched).toEqual(fog.getGrid('party'));
    expect(fog.isExploredAt('party', { x: 500, y: 500 })).toBe(true);
    expect(fog.isExploredAt('party', { x: 800, y: 800 })).toBe(false);

    // True Darkness polygon temporarily hides explored fog without erasing it
    const darknessPoly = new Float32Array([420, 420, 580, 420, 580, 580, 420, 580]);
    expect(fog.isExploredAt('party', { x: 500, y: 500 }, [darknessPoly])).toBe(false);
    expect(fog.isExploredAt('party', { x: 500, y: 500 }, [])).toBe(true);

    fog.paintBrush('party', { x: 500, y: 500 }, 64, 'hide', { shape: 'square' });
    expect(fog.isExploredAt('party', { x: 500, y: 500 })).toBe(false);
    expect(fog.isExploredAt('party', { x: 600, y: 500 })).toBe(true);
    // Hidden or not, the whole stroke counts: others may have explored these cells
    const stroke = new Uint8Array(touched.length);
    expect(fog.paintBrush('party', { x: 500, y: 500 }, 64, 'hide', { touched: stroke })).toBe(0);
    expect(stroke.some(Boolean)).toBe(true);
  });
});
