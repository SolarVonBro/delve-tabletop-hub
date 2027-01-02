import { Texture, VideoSource } from 'pixi.js';
import type { TileDocument } from '@delve/shared';
import { pictureKind, readPictureShape, type PictureShape } from '../assets/pictureShape.js';
import { releaseTexture } from '../assets/releaseTexture.js';
import { loadImageTexture, resolveEngineAssetUrl } from '../assets/textureLoader.js';

/** Shapes of the pictures of tiles; one picture often lies on many of them. */
const shapes = new WeakMap<Texture, PictureShape | null>();

function shapeOf(texture: Texture): PictureShape | null {
  let shape = shapes.get(texture);
  if (shape === undefined) {
    const { resource } = texture.source as { resource: CanvasImageSource };
    shape = readPictureShape(resource, texture.width, texture.height);
    shapes.set(texture, shape);
  }
  return shape;
}

export interface VideoOrders {
  /** The profile and the view let it run. */
  mayPlay: boolean;
  /** Volume of the surroundings at this screen, from 0 to 1. */
  volume: number;
}

/** The picture of one tile. A video belongs to the tile alone: each has a playback of its own. */
export class TilePicture {
  texture: Texture | null = null;
  shape: PictureShape | null = null;
  /** There is no such picture, or it cannot be read. */
  hasFailed = false;
  private video: HTMLVideoElement | null = null;
  private destroyed = false;
  /** What the video was told last; the same order twice changes nothing. */
  private order = '';
  /** The browser lets no sound out before the person has touched the page. */
  private silenced = false;

  constructor(
    readonly src: string,
    private readonly onChange: () => void,
  ) {
    void this.load();
  }

  get isVideo(): boolean {
    return this.video !== null;
  }

  get isPlaying(): boolean {
    return this.video !== null && !this.video.paused && !this.video.ended;
  }

  /** It has played to its end and waits to be started anew. */
  get hasEnded(): boolean {
    return this.video?.ended ?? false;
  }

  private async load(): Promise<void> {
    try {
      if ((await pictureKind(this.src)) === 'video') await this.loadVideo();
      else {
        this.texture = await loadImageTexture(this.src);
        this.shape = this.texture && shapeOf(this.texture);
      }
    } catch {
      // Said by `hasFailed`
    }
    this.hasFailed = this.texture === null;
    if (!this.destroyed) this.onChange();
  }

  private async loadVideo(): Promise<void> {
    const url = await resolveEngineAssetUrl(this.src);
    if (!url || this.destroyed) return;
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.addEventListener('loadeddata', () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error(`No video: ${this.src}`)), {
        once: true,
      });
    });
    if (this.destroyed) return;
    this.texture = new Texture({
      source: new VideoSource({ resource: video, autoPlay: false, autoLoad: true }),
    });
    this.shape = readPictureShape(video, video.videoWidth, video.videoHeight);
    for (const event of ['play', 'pause', 'ended', 'seeked'] as const) {
      video.addEventListener(event, this.onChange);
    }
    this.video = video;
  }

  /** Runs or stops the video as the tile says; a pause by the view itself loses no place in it. */
  follow({ video: wanted }: TileDocument, { mayPlay, volume }: VideoOrders): void {
    const { video } = this;
    if (!video) return;
    const { loop, autoplay, playback } = wanted;
    const loudness = wanted.volume * volume;
    const plays = mayPlay && (playback?.playing ?? autoplay);
    const hasTouched = navigator.userActivation?.hasBeenActive ?? true;
    const order = [plays, loop, loudness, playback?.changedAt ?? 0, hasTouched].join();
    if (order === this.order) return;
    const isRestart = playback !== null && !this.order.includes(`,${playback.changedAt},`);
    this.order = order;

    video.loop = loop;
    video.volume = loudness;
    if (hasTouched) this.silenced = false;
    video.muted = loudness === 0 || this.silenced;
    if (!plays) {
      video.pause();
      return;
    }
    // One that has come to its end stays there until somebody starts it anew
    if (video.ended && !isRestart && !loop) return;
    if (!video.paused) return;
    video.play().catch((error: unknown) => {
      if (this.destroyed || video.muted || (error as Error).name !== 'NotAllowedError') return;
      this.silenced = true;
      video.muted = true;
      void video.play().catch(() => undefined);
    });
  }

  destroy(): void {
    this.destroyed = true;
    const { video, texture } = this;
    if (!video) return;
    for (const event of ['play', 'pause', 'ended', 'seeked'] as const) {
      video.removeEventListener(event, this.onChange);
    }
    video.pause();
    this.video = null;
    this.shape?.destroy();
    if (texture) releaseTexture(texture);
    video.removeAttribute('src');
  }
}
