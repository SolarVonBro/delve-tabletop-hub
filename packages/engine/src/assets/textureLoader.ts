import { ImageSource, Texture } from 'pixi.js';

/**
 * Turns an `asset:<sha256>` reference (a file of the world's asset library) into a loadable URL,
 * e.g. an object URL from local storage or, for players, a file fetched from the host.
 */
export type AssetUrlResolver = (src: string) => Promise<string | null> | string | null;

let assetResolver: AssetUrlResolver | null = null;
const textureCache = new Map<string, Promise<Texture | null>>();
const MAX_CACHED = 256;

export const ASSET_SRC_PREFIX = 'asset:';

export function isAssetSrc(src: string): boolean {
  return src.startsWith(ASSET_SRC_PREFIX);
}

/** Installed by the app shell; the engine itself never touches storage for images. */
export function setEngineAssetResolver(resolver: AssetUrlResolver | null): void {
  assetResolver = resolver;
  textureCache.clear();
}

export async function resolveEngineAssetUrl(src: string): Promise<string | null> {
  if (!src) return null;
  if (!isAssetSrc(src)) return src;
  return assetResolver ? await assetResolver(src) : null;
}

/** Pixi takes no image elements; a vector image without a size of its own has no bitmap either. */
async function drawable(img: HTMLImageElement): Promise<ImageBitmap | HTMLCanvasElement> {
  try {
    return await createImageBitmap(img);
  } catch {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 512;
    canvas.height = img.naturalHeight || 512;
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
}

/**
 * Decodes an image into a high-clarity GPU Texture with automatic mipmaps and anisotropic
 * filtering enabled — prevents shimmering and downscale blur on tokens, portraits, tiles, and icons.
 */
async function decodeImage(url: string): Promise<Texture | null> {
  if (typeof Image === 'undefined') return null;
  const img = new Image();
  if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const source = new ImageSource({
    resource: await drawable(img),
    autoGenerateMipmaps: true,
    scaleMode: 'linear',
    maxAnisotropy: 4,
  });
  return new Texture({ source });
}

/**
 * Loads an image texture (http(s), blob:, data: or `asset:` reference) once and caches it.
 * Pixi v8 `Texture.from(url)` only reads its cache, so tokens and tiles load through here.
 */
export function loadImageTexture(src: string): Promise<Texture | null> {
  const cached = textureCache.get(src);
  if (cached) return cached;
  const promise = resolveEngineAssetUrl(src).then((url) => (url ? decodeImage(url) : null));
  textureCache.set(src, promise);
  if (textureCache.size > MAX_CACHED) {
    const oldest = textureCache.keys().next().value;
    if (oldest !== undefined) textureCache.delete(oldest);
  }
  return promise;
}
