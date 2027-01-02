import type { SceneDocument, StorageAdapter } from '@delve/shared';
import {
  ASSET_SRC_PREFIX,
  buildTilePyramidSpec,
  createStorageTileLoader,
  isAssetSrc,
  needsTilePyramid,
  sliceImageAssetToPyramid,
  type TilePyramidManifest,
} from '@delve/engine';
import { ASSET_PRIORITIES, type ClientAssetManager } from '@delve/networking';

/** Fetches an asset the local storage lacks (players: from the host over the session). */
export type RemoteAssetFetcher = (hash: string) => Promise<Uint8Array | null>;

export interface AssetBytes {
  data: Uint8Array;
  mimeType: string;
}

/** Detects common image / media types from magic bytes (assets received from a host). */
export function sniffMediaMime(bytes: Uint8Array): string {
  const b = bytes;
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...b.subarray(start, Math.min(b.length, start + len)));
  if (b[0] === 0x89 && ascii(1, 3) === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return 'audio/wav';
  if (ascii(0, 3) === 'GIF') return 'image/gif';
  if (ascii(4, 4) === 'ftyp') return ascii(8, 4).startsWith('avi') ? 'image/avif' : 'video/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(0, 3) === 'ID3' || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0))
    return 'audio/mpeg';
  const head = ascii(0, 256).trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg')))
    return 'image/svg+xml';
  return 'application/octet-stream';
}

/**
 * Asks the host for an asset through the session's chunked SHA-256 transfer and waits for it.
 */
export async function requestAssetFromHost(
  assets: Pick<ClientAssetManager, 'processManifest' | 'waitForAsset'>,
  hash: string,
  timeoutMs = 60_000,
): Promise<Uint8Array | null> {
  const wait = assets.waitForAsset(hash, timeoutMs);
  await assets.processManifest([
    {
      hash,
      size: 0,
      mimeType: 'application/octet-stream',
      priority: ASSET_PRIORITIES.CRITICAL,
    },
  ]);
  try {
    return await wait;
  } catch {
    return null;
  }
}

/** Hash of a picture: an `asset:<hash>` source or a resolved Delve image. */
export function pictureHash(
  src: string | null,
  resolveExternal?: (src: string) => string | null,
): string | null {
  if (!src) return null;
  if (isAssetSrc(src)) return src.slice(ASSET_SRC_PREFIX.length) || null;
  return resolveExternal?.(src) ?? null;
}

/** Hash of a scene background: `assetHash`, an `asset:<hash>` source or a resolved Delve image. */
export function sceneBackgroundHash(
  scene: Pick<SceneDocument, 'background'>,
  resolveExternal?: (src: string) => string | null,
): string | null {
  return scene.background.assetHash || pictureHash(scene.background.src, resolveExternal);
}

export interface SceneAssetCacheOptions {
  storage: StorageAdapter;
  remote?: () => RemoteAssetFetcher | null;
  profile?: () => string;
  slice?: typeof sliceImageAssetToPyramid;
}

/**
 * World asset access for the game screen: bytes (local or from the host), object URLs for
 * `asset:` images and tile pyramids of scene backgrounds (sliced once in a worker, cached).
 */
export class SceneAssetCache {
  private readonly pyramids = new Map<string, TilePyramidManifest>();
  private readonly pyramidJobs = new Map<string, Promise<TilePyramidManifest | null>>();
  private readonly urls = new Map<string, Promise<string | null>>();
  private disposed = false;

  constructor(private readonly options: SceneAssetCacheOptions) {}

  async getBytes(hash: string): Promise<AssetBytes | null> {
    const local = await this.options.storage.getAsset(hash);
    if (local) return { data: local.data, mimeType: local.meta.mimeType };
    const remote = this.options.remote?.();
    if (!remote) return null;
    const data = await remote(hash);
    if (!data) return null;
    const mimeType = sniffMediaMime(data);
    // Keep a local copy so pyramids and later loads do not ask the host again.
    await this.options.storage.putAsset(data, { hash, mimeType }).catch(() => undefined);
    return { data, mimeType };
  }

  /** Object URL of an asset (cached per hash until `dispose`). */
  objectUrl(hash: string): Promise<string | null> {
    let url = this.urls.get(hash);
    if (!url) {
      url = this.getBytes(hash).then(
        (asset) =>
          asset && !this.disposed && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(
                new Blob([asset.data as Uint8Array<ArrayBuffer>], { type: asset.mimeType }),
              )
            : null,
        () => null,
      );
      this.urls.set(hash, url);
    }
    return url;
  }

  cachedPyramid(hash: string): TilePyramidManifest | null {
    return this.pyramids.get(hash) ?? null;
  }

  pyramid(hash: string): Promise<TilePyramidManifest | null> {
    const cached = this.pyramids.get(hash);
    if (cached) return Promise.resolve(cached);
    let job = this.pyramidJobs.get(hash);
    if (!job) {
      job = (async () => {
        const asset = await this.getBytes(hash);
        if (!asset || !asset.mimeType.startsWith('image/')) return null;

        // Avoid unnecessary lossy WebP re-encoding for maps that fit directly within GPU texture budget (<= 2048px)
        if (!this.options.slice && typeof createImageBitmap === 'function') {
          try {
            const blob = new Blob([asset.data as Uint8Array<ArrayBuffer>], {
              type: asset.mimeType,
            });
            const bmp = await createImageBitmap(blob);
            const w = bmp.width;
            const h = bmp.height;
            bmp.close();
            if (w > 0 && h > 0 && !needsTilePyramid(w, h)) {
              const directManifest: TilePyramidManifest = {
                spec: buildTilePyramidSpec(w, h, Math.max(w, h), 'png'),
                baseHash: hash,
                tileHashes: { '0/0/0': hash },
              };
              this.pyramids.set(hash, directManifest);
              return directManifest;
            }
          } catch {
            // Fall through to full slicer if bitmap inspection fails
          }
        }

        const slice = this.options.slice ?? sliceImageAssetToPyramid;
        const manifest = await slice(asset.data, asset.mimeType, this.options.storage, {
          baseHash: hash,
          quality: 0.94,
          profile: this.options.profile?.(),
        });
        this.pyramids.set(hash, manifest);
        return manifest;
      })()
        .catch(() => null)
        .finally(() => this.pyramidJobs.delete(hash));
      this.pyramidJobs.set(hash, job);
    }
    return job;
  }

  backgroundOptions(manifest: TilePyramidManifest) {
    return {
      tileManifest: manifest,
      tileLoader: createStorageTileLoader(this.options.storage, manifest),
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const url of this.urls.values()) {
      void url.then((u) => {
        if (u) URL.revokeObjectURL(u);
      });
    }
    this.urls.clear();
    this.pyramids.clear();
  }
}
