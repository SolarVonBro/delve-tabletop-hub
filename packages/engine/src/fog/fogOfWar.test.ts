import { describe, expect, it } from 'vitest';
import { FogOfWarManager, decodeFogRleBase64, encodeFogRleBase64 } from './index.js';

describe('FogOfWarManager (Per-User & Shared Fog, Brush, Darkness Masking, RLE Persistence)', () => {
  it('reveals visibility polygons, isolates per-user fog, and supports shared party fog', () => {
    const fog = new FogOfWarManager({
      sceneId: 'scene-1',
      sceneWidth: 1024,
      sceneHeight: 1024,
      cellSize: 32,
      sharedFog: false,
    });

    // Square vision polygon covering [100..400, 100..400]
    const visionPoly = new Float32Array([100, 100, 400, 100, 400, 400, 100, 400]);
    const revealed = fog.revealPolygon('alice', visionPoly);
    expect(revealed).toBeGreaterThan(50);

    expect(fog.isExploredAt('alice', { x: 250, y: 250 })).toBe(true);
    expect(fog.isExploredAt('alice', { x: 800, y: 800 })).toBe(false);
    // Bob has independent unexplored fog
    expect(fog.isExploredAt('bob', { x: 250, y: 250 })).toBe(false);

    // Switching to shared party fog shares exploration across all players
    fog.setSharedFog(true);
    fog.revealPolygon('alice', visionPoly);
    expect(fog.isExploredAt('bob', { x: 250, y: 250 })).toBe(true);
  });

  it('supports GM manual reveal/hide brush, fog reset, and non-destructive True Darkness masking', () => {
    const fog = new FogOfWarManager({
      sceneId: 'scene-2',
      sceneWidth: 1024,
      sceneHeight: 1024,
      cellSize: 32,
      sharedFog: true,
    });

    fog.paintBrush('gm', { x: 500, y: 500 }, 160, 'reveal', 'circle');
    expect(fog.isExploredAt('alice', { x: 500, y: 500 })).toBe(true);
    expect(fog.isExploredAt('alice', { x: 800, y: 800 })).toBe(false);

    // True Darkness polygon temporarily hides explored fog without erasing persistence
    const darknessPoly = new Float32Array([420, 420, 580, 420, 580, 580, 420, 580]);
    expect(fog.isExploredAt('alice', { x: 500, y: 500 }, [darknessPoly])).toBe(false);
    expect(fog.isExploredAt('alice', { x: 500, y: 500 }, [])).toBe(true);

    // GM hide brush conceals center again
    fog.paintBrush('gm', { x: 500, y: 500 }, 64, 'hide', 'square');
    expect(fog.isExploredAt('alice', { x: 500, y: 500 })).toBe(false);
    expect(fog.isExploredAt('alice', { x: 600, y: 500 })).toBe(true);

    // Reset clears everything
    fog.resetFog();
    expect(fog.getExploredRatio('alice')).toBe(0);
  });

  it('compresses and round-trips an 8192x8192 fog grid bit-exactly via compact RLE+Base64', () => {
    const fog8k = new FogOfWarManager({
      sceneId: 'scene-8k',
      sceneWidth: 8192,
      sceneHeight: 8192,
      cellSize: 32, // 256 x 256 = 65,536 cells
      sharedFog: true,
    });

    fog8k.paintBrush('gm', { x: 2048, y: 2048 }, 600, 'reveal', 'circle');
    const doc = fog8k.toDocument('gm');
    expect(doc.encoding).toBe('rle-base64');
    // Massive compression vs 65,536 raw bytes (typically ~1.5 KB!)
    expect(doc.explored.length).toBeLessThan(4096);

    const restored = new FogOfWarManager({
      sceneId: 'scene-8k',
      sceneWidth: 8192,
      sceneHeight: 8192,
      cellSize: 32,
      sharedFog: true,
    });
    restored.loadFromDocument(doc);
    expect(Array.from(restored.getGrid('gm'))).toEqual(Array.from(fog8k.getGrid('gm')));

    // Direct RLE round-trip test
    const sample = new Uint8Array([0, 0, 0, 1, 1, 1, 1, 0, 1, 0, 0]);
    expect(Array.from(decodeFogRleBase64(encodeFogRleBase64(sample), sample.length))).toEqual(
      Array.from(sample),
    );
  });
});
