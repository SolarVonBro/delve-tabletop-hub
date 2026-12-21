import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@delve/shared';
import {
  TileStreamer,
  buildTilePyramidSpec,
  getVisibleTiles,
  needsTilePyramid,
  selectLodForZoom,
  sliceImageAssetToPyramid,
  sliceImageToTilePyramid,
  type DisposableTexture,
  type TileDescriptor,
  type TileEncoder,
} from './index.js';

interface MockTexture extends DisposableTexture {
  key: string;
  destroyed: boolean;
}

describe('Image Pyramid LOD Slicer & LRU TileStreamer', () => {
  it('plans multi-LOD 512px pyramids for 8K maps and clips edge tiles for non-power-of-two maps', () => {
    expect(needsTilePyramid(2048, 2048)).toBe(false);
    expect(needsTilePyramid(2049, 1024)).toBe(true);
    expect(needsTilePyramid(8192, 8192)).toBe(true);

    const spec8k = buildTilePyramidSpec(8192, 8192, 512, 'webp');
    expect(spec8k.maxLod).toBe(4);
    expect(spec8k.levels.map((l) => `${l.cols}x${l.rows}`)).toEqual([
      '16x16',
      '8x8',
      '4x4',
      '2x2',
      '1x1',
    ]);
    expect(spec8k.totalTiles).toBe(256 + 64 + 16 + 4 + 1);

    // Non-power-of-two map edge clipping
    const specRect = buildTilePyramidSpec(3000, 2200, 512);
    const vis = getVisibleTiles(specRect, { minX: 2500, minY: 2000, maxX: 3000, maxY: 2200 }, 0);
    const corner = vis.find((t) => t.col === 5 && t.row === 4);
    expect(corner).toBeDefined();
    expect(corner!.worldWidth).toBe(3000 - 2560); // 440px
    expect(corner!.worldHeight).toBe(2200 - 2048); // 152px

    // Optimal LOD selection across zoom levels & eco bias
    expect(selectLodForZoom(spec8k, 1.0, 1.0, 0)).toBe(0);
    expect(selectLodForZoom(spec8k, 0.5, 1.0, 0)).toBe(1);
    expect(selectLodForZoom(spec8k, 0.25, 1.0, 0)).toBe(2);
    expect(selectLodForZoom(spec8k, 0.06, 1.0, 0)).toBe(4);
    expect(selectLodForZoom(spec8k, 0.7, 1.0, 0.5)).toBeGreaterThanOrEqual(1);
  });

  it('slices an image into content-addressed WebP tiles persisted in StorageAdapter', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();

    const mockEncoder: TileEncoder = {
      async encodeRegion(_src, sx, sy, _sw, _sh, dw, dh) {
        // Unique deterministic bytes per tile region
        return new Uint8Array([
          sx & 0xff,
          (sx >> 8) & 0xff,
          sy & 0xff,
          (sy >> 8) & 0xff,
          dw & 0xff,
          dh & 0xff,
        ]);
      },
    };

    const progressSteps: number[] = [];
    const manifest = await sliceImageToTilePyramid({ width: 1024, height: 1024 }, storage, {
      baseHash: 'map-dungeon-1',
      tileSize: 512,
      format: 'webp',
      encoder: mockEncoder,
      onProgress: (done) => progressSteps.push(done),
    });

    // 1024x1024 -> LOD 0 (2x2 = 4 tiles) + LOD 1 (1x1 = 1 tile) = 5 tiles
    expect(manifest.spec.totalTiles).toBe(5);
    expect(Object.keys(manifest.tileHashes)).toHaveLength(5);
    expect(progressSteps).toEqual([1, 2, 3, 4, 5]);

    const rootHash = manifest.tileHashes['1/0/0']!;
    expect(await storage.hasAsset(rootHash)).toBe(true);
    await storage.close();
  });

  it('hands slicing to a native storage backend (desktop) without touching pixels in JS', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const calls: unknown[] = [];
    const native = Object.assign(storage, {
      async sliceTilePyramid(bytes: Uint8Array, options: unknown) {
        calls.push([bytes.byteLength, options]);
        return { width: 1300, height: 700, tileHashes: { '0/0/0': 'a'.repeat(64) } };
      },
    });
    const manifest = await sliceImageAssetToPyramid(new Uint8Array(8), 'image/png', native, {
      baseHash: 'base',
      profile: 'eco',
    });
    expect(calls).toEqual([
      [8, { baseHash: 'base', tileSize: 512, quality: 0.94, profile: 'eco' }],
    ]);
    expect(manifest.spec).toMatchObject({ width: 1300, height: 700, maxLod: 2, totalTiles: 9 });
    expect(manifest.tileHashes['0/0/0']).toBe('a'.repeat(64));
  });

  it('streams only visible tiles, provides parent-LOD fallback, cancels off-screen loads, and enforces LRU VRAM budget', async () => {
    const spec8k = buildTilePyramidSpec(8192, 8192, 512);
    const createdTextures: MockTexture[] = [];
    const abortedKeys: string[] = [];
    const resolvers = new Map<string, () => void>();

    const streamer = new TileStreamer<MockTexture>({
      spec: spec8k,
      // Tight 8 MB VRAM budget (fits at most 8 full 512x512 RGBA tiles = 1 MB each)
      vramBudgetBytes: 8 * 1024 * 1024,
      maxConcurrentLoads: 8,
      loader: (tile: TileDescriptor, signal: AbortSignal) =>
        new Promise<MockTexture>((resolve, reject) => {
          signal.addEventListener('abort', () => {
            abortedKeys.push(tile.key);
            reject(new Error('Aborted'));
          });
          resolvers.set(tile.key, () => {
            if (signal.aborted) return;
            const tex: MockTexture = {
              key: tile.key,
              destroyed: false,
              destroy() {
                this.destroyed = true;
              },
            };
            createdTextures.push(tex);
            resolve(tex);
          });
        }),
    });

    // Step 1: Load zoomed-out overview first (LOD 4 -> 1 root tile)
    streamer.updateViewport({ minX: 0, minY: 0, maxX: 8192, maxY: 8192 }, 0.06);
    resolvers.get('4/0/0')?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(streamer.hasCachedTile('4/0/0')).toBe(true);

    // Step 2: Zoom into top-left corner (LOD 0 -> 4 tiles: 0..1 x 0..1)
    // Before LOD 0 tiles finish loading, cached LOD 4 ancestor acts as instant fallback!
    const fallbackRender = streamer.updateViewport({ minX: 0, minY: 0, maxX: 900, maxY: 900 }, 1.0);
    expect(fallbackRender).toHaveLength(1);
    expect(fallbackRender[0]!.isFallback).toBe(true);
    expect(fallbackRender[0]!.descriptor.key).toBe('4/0/0');

    // Finish loading the 4 top-left LOD 0 tiles
    for (const key of ['0/0/0', '0/1/0', '0/0/1', '0/1/1']) {
      resolvers.get(key)?.();
    }
    await Promise.resolve();
    await Promise.resolve();
    expect(streamer.getStats().cachedTiles).toBe(5); // 4 visible + 1 root

    // Step 3: Pan to middle (4 tiles), then immediately pan to far corner before middle loads -> middle loads aborted!
    streamer.updateViewport({ minX: 3000, minY: 3000, maxX: 3900, maxY: 3900 }, 1.0);
    streamer.updateViewport({ minX: 7200, minY: 7200, maxX: 8100, maxY: 8100 }, 1.0);
    expect(abortedKeys.length).toBeGreaterThan(0);

    // Finish far-corner tiles (4 more tiles -> total would be 9 MB > 8 MB budget -> LRU eviction fires!)
    for (const [key, resolve] of Array.from(resolvers.entries())) {
      if (key.startsWith('0/14/') || key.startsWith('0/15/')) {
        resolve();
      }
    }
    await Promise.resolve();
    await Promise.resolve();

    const stats = streamer.getStats();
    expect(stats.vramBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
    expect(stats.evictions).toBeGreaterThan(0);
    expect(createdTextures.some((t) => t.destroyed)).toBe(true);

    // Destroy cleans up all remaining GPU textures
    streamer.destroy();
    expect(createdTextures.every((t) => t.destroyed)).toBe(true);
    expect(streamer.getStats().vramBytes).toBe(0);
  });
});
