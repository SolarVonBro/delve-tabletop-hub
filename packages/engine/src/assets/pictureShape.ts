import { ImageSource, Texture } from 'pixi.js';
import { releaseTexture } from './releaseTexture.js';
import { isAssetSrc, resolveEngineAssetUrl } from './textureLoader.js';

/** Enough to tell a roof from the yard around it. */
const MAX_SIDE = 512;

export const isVideoFile = (src: string): boolean =>
  /\.(?:webm|mp4|ogv|m4v)(?:\?.*)?$/i.test(src.trim());

const mediaKinds = new Map<string, Promise<'image' | 'video'>>();

/** What a file is: by its name, and a file of the world's library by its type. */
export function pictureKind(src: string): Promise<'image' | 'video'> {
  if (!isAssetSrc(src)) return Promise.resolve(isVideoFile(src) ? 'video' : 'image');
  let kind = mediaKinds.get(src);
  if (!kind) {
    kind = resolveEngineAssetUrl(src).then(async (url) => {
      // The file is not there yet: it is asked for again the next time
      if (!url) {
        mediaKinds.delete(src);
        return 'image';
      }
      const answer = await fetch(url);
      void answer.body?.cancel();
      return answer.headers.get('content-type')?.startsWith('video/') ? 'video' : 'image';
    });
    mediaKinds.set(src, kind);
  }
  return kind;
}

/** Which parts of a picture are solid: a token under a clear corner of a roof is not under the roof. */
export class PictureShape {
  private readonly silhouettes = new Map<number, Texture>();

  constructor(
    readonly width: number,
    readonly height: number,
    private readonly alpha: Uint8Array,
  ) {}

  /** `u` and `v` go from 0 to 1 over the picture. */
  isSolidAt(u: number, v: number, threshold: number): boolean {
    if (u < 0 || v < 0 || u > 1 || v > 1) return false;
    const x = Math.min(this.width - 1, Math.floor(u * this.width));
    const y = Math.min(this.height - 1, Math.floor(v * this.height));
    return this.alpha[y * this.width + x]! >= threshold * 255;
  }

  /** The solid parts in white. */
  silhouette(threshold: number): Texture {
    const known = this.silhouettes.get(threshold);
    if (known) return known;
    const solid = (value: number): boolean => value >= threshold * 255;
    let texture: Texture = Texture.WHITE;
    if (!this.alpha.every(solid)) {
      const canvas = document.createElement('canvas');
      canvas.width = this.width;
      canvas.height = this.height;
      const context = canvas.getContext('2d')!;
      const image = context.createImageData(this.width, this.height);
      image.data.fill(255);
      this.alpha.forEach((value, i) => {
        image.data[i * 4 + 3] = solid(value) ? 255 : 0;
      });
      context.putImageData(image, 0, 0);
      texture = new Texture({ source: new ImageSource({ resource: canvas }) });
    }
    this.silhouettes.set(threshold, texture);
    return texture;
  }

  destroy(): void {
    for (const texture of this.silhouettes.values()) {
      if (texture !== Texture.WHITE) releaseTexture(texture);
    }
    this.silhouettes.clear();
  }
}

/** Reads the shape of a loaded picture; `null` where the browser does not let it be read. */
export function readPictureShape(
  picture: CanvasImageSource,
  width: number,
  height: number,
): PictureShape | null {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  try {
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const alpha = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
    return new PictureShape(canvas.width, canvas.height, alpha);
  } catch {
    return null;
  }
}
