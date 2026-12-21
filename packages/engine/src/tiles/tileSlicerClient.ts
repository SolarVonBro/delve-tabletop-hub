import { isNativeTilePyramidSlicer, type StorageAdapter } from '@delve/shared';
import {
  buildTilePyramidSpec,
  sliceImageToTilePyramid,
  type TileImageFormat,
  type TilePyramidManifest,
} from './pyramid.js';
import type { TileSliceRequest, TileSliceResponse } from './tileSlicer.worker.js';

export interface SliceImageAssetOptions {
  /** SHA-256 of the source image (cache key of the pyramid). */
  baseHash: string;
  tileSize?: number;
  format?: TileImageFormat;
  quality?: number;
  /** Force slicing on the calling thread (Node / tests / no Worker). */
  forceInline?: boolean;
  /** `PerformanceProfile` of the device: the native slicer sizes its thread pool by it. */
  profile?: string;
  workerFactory?: () => Worker;
}

/**
 * Turns an uploaded / synced map image into a content-addressed tile pyramid in `storage`.
 * Decoding and WebP encoding run in a Web Worker; the UI thread only hashes and stores tiles.
 */
export async function sliceImageAssetToPyramid(
  bytes: Uint8Array,
  mimeType: string,
  storage: StorageAdapter,
  options: SliceImageAssetOptions,
): Promise<TilePyramidManifest> {
  const tileSize = options.tileSize ?? 512;
  const format = options.format ?? 'webp';
  const quality = options.quality ?? 0.94;
  // Desktop: the native backend decodes and encodes in Rust threads and stores tiles itself —
  // no pixels cross into the webview at all.
  if (!options.forceInline && format === 'webp' && isNativeTilePyramidSlicer(storage)) {
    const res = await storage.sliceTilePyramid(bytes, {
      baseHash: options.baseHash,
      tileSize,
      quality,
      profile: options.profile,
    });
    return {
      spec: buildTilePyramidSpec(res.width, res.height, tileSize, format),
      baseHash: options.baseHash,
      tileHashes: res.tileHashes,
    };
  }
  const canSpawn =
    !options.forceInline && typeof Worker !== 'undefined' && typeof window !== 'undefined';
  if (!canSpawn) {
    const bitmap = await createImageBitmap(
      new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeType }),
    );
    try {
      return await sliceImageToTilePyramid(bitmap, storage, {
        baseHash: options.baseHash,
        tileSize,
        format,
        quality,
      });
    } finally {
      bitmap.close();
    }
  }
  const worker = options.workerFactory
    ? options.workerFactory()
    : new Worker(new URL('./tileSlicer.worker.js', import.meta.url), { type: 'module' });
  try {
    const copy = bytes.slice().buffer as ArrayBuffer;
    const req: TileSliceRequest = { id: 1, bytes: copy, mimeType, tileSize, format, quality };
    const res = await new Promise<TileSliceResponse>((resolve, reject) => {
      worker.onmessage = (ev: MessageEvent<TileSliceResponse>) => resolve(ev.data);
      worker.onerror = (ev) => reject(new Error(`Tile slicer worker error: ${ev.message}`));
      worker.postMessage(req, [copy]);
    });
    if (res.type === 'error') throw new Error(res.message);
    const spec = buildTilePyramidSpec(res.width, res.height, tileSize, format);
    const tileHashes: Record<string, string> = {};
    for (const tile of res.tiles) {
      const meta = await storage.putAsset(new Uint8Array(tile.bytes), {
        mimeType: `image/${format}`,
        filename: `${options.baseHash}_${tile.key}.${format}`,
      });
      tileHashes[tile.key] = meta.hash;
    }
    return { spec, baseHash: options.baseHash, tileHashes };
  } finally {
    worker.terminate();
  }
}
