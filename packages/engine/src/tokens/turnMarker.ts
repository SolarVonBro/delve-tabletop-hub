import { Sprite, Texture } from 'pixi.js';
import type { TokenDocument } from '@delve/shared';
import { loadImageTexture, resolveEngineAssetUrl } from '../assets/textureLoader.js';
import { isVideoTokenSource } from './tokenManager.js';

/** How the token whose turn it is is marked: Foundry's `TokenTurnMarker`. */
export type TurnMarkerStyle = Omit<TokenDocument['turnMarker'], 'mode'>;

/** What the world uses for every token that has no marker of its own. */
export interface TurnMarkerSettings extends TurnMarkerStyle {
  readonly enabled: boolean;
}

export const DEFAULT_TURN_MARKER: TurnMarkerSettings = {
  enabled: true,
  animation: 'spin',
  src: null,
  disposition: false,
};

/** `null` = the token gets no marker. */
export function resolveTurnMarker(
  own: TokenDocument['turnMarker'],
  world: TurnMarkerSettings,
): TurnMarkerStyle | null {
  if (!world.enabled || own.mode === 'disabled') return null;
  return own.mode === 'custom' ? { ...own, src: own.src || world.src } : world;
}

/** The picture or video of a marker, under the token; it is one and a half times as large. */
export class TurnMarkerArt {
  readonly sprite = new Sprite(Texture.EMPTY);
  private video: HTMLVideoElement | null = null;

  constructor(
    readonly src: string,
    onReady: () => void,
  ) {
    this.sprite.label = 'turn-marker-art';
    this.sprite.anchor.set(0.5);
    void this.load().then((texture) => {
      if (!texture || this.sprite.destroyed) return;
      this.sprite.texture = texture;
      onReady();
    });
  }

  private async load(): Promise<Texture | null> {
    if (!isVideoTokenSource(this.src)) return loadImageTexture(this.src);
    const url = await resolveEngineAssetUrl(this.src);
    if (!url || this.sprite.destroyed) return null;
    const video = document.createElement('video');
    Object.assign(video, { src: url, loop: true, muted: true, playsInline: true });
    video.crossOrigin = 'anonymous';
    this.video = video;
    return Texture.from(video);
  }

  update(at: { x: number; y: number; size: number; angle: number; tint: number }, plays: boolean): void {
    const { sprite, video } = this;
    if (video && plays === video.paused) {
      if (plays) void video.play().catch(() => undefined);
      else video.pause();
    }
    sprite.visible = sprite.texture !== Texture.EMPTY;
    const longest = Math.max(1, sprite.texture.width, sprite.texture.height);
    sprite.position.set(at.x, at.y);
    sprite.scale.set(at.size / longest);
    sprite.rotation = at.angle;
    sprite.tint = at.tint;
  }

  destroy(): void {
    this.video?.pause();
    this.video?.removeAttribute('src');
    this.video = null;
    this.sprite.destroy({ texture: false });
  }
}
