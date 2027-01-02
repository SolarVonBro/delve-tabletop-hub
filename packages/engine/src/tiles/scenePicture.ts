import { Container, Graphics, type Texture } from 'pixi.js';
import type { SceneDocument } from '@delve/shared';
import type { Bounds } from '../math/index.js';
import type { TilePyramidSpec } from './pyramid.js';
import { TilePyramidRenderer } from './tileRenderer.js';
import { TileStreamer, type TileLoader, type TileStreamerStats } from './tileStreamer.js';

/** Where a picture of the scene lies: its centre, its size against its own pixels, and its turn. */
export interface PicturePlace {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  /** In radians. */
  rotation: number;
  /** It covers the scene exactly and needs no cutting. */
  fits: boolean;
}

type PictureFrame = Pick<SceneDocument, 'width' | 'height' | 'background'>;

/** A picture is stretched over the scene, then moved, resized and turned as the scene asks for it. */
export function placeOfPicture(
  { width, height, background }: PictureFrame,
  picture: { readonly width: number; readonly height: number },
): PicturePlace {
  const { offsetX, offsetY, scaleX, scaleY, rotation } = background;
  return {
    x: width / 2 + offsetX,
    y: height / 2 + offsetY,
    scaleX: (width / Math.max(1, picture.width)) * (scaleX || 1),
    scaleY: (height / Math.max(1, picture.height)) * (scaleY || 1),
    rotation: (rotation * Math.PI) / 180,
    fits:
      offsetX === 0 &&
      offsetY === 0 &&
      (scaleX || 1) === 1 &&
      (scaleY || 1) === 1 &&
      rotation % 360 === 0,
  };
}

/** A part of the map in the pixels of the picture: all four corners are within it. */
export function boundsInPicture(
  bounds: Bounds,
  place: PicturePlace,
  picture: { readonly width: number; readonly height: number },
): Bounds {
  const [cos, sin] = [Math.cos(-place.rotation), Math.sin(-place.rotation)];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const y of [bounds.minY, bounds.maxY]) {
      const [dx, dy] = [x - place.x, y - place.y];
      xs.push((dx * cos - dy * sin) / place.scaleX + picture.width / 2);
      ys.push((dx * sin + dy * cos) / place.scaleY + picture.height / 2);
    }
  }
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/** The map of a scene, or what hangs over it: cut into tiles, of which only those in view are loaded. */
export class ScenePicture {
  readonly view: Container;
  private readonly tiles = new TilePyramidRenderer();
  private readonly clip = new Graphics();
  private streamer: TileStreamer<Texture> | null = null;
  private clipOf = '';

  constructor(
    label: string,
    private readonly onChange: () => void,
  ) {
    this.view = new Container({ label });
    this.view.addChild(this.tiles.view);
  }

  get isShown(): boolean {
    return this.streamer !== null;
  }

  get spriteCount(): number {
    return this.tiles.activeSpriteCount;
  }

  show(spec: TilePyramidSpec, loader: TileLoader<Texture>, vramBudgetBytes: number): void {
    this.clear();
    this.streamer = new TileStreamer<Texture>({
      spec,
      loader,
      vramBudgetBytes,
      onTileReady: this.onChange,
    });
  }

  clear(): void {
    this.streamer?.destroy();
    this.streamer = null;
    this.tiles.clear();
  }

  setVramBudget(bytes: number): void {
    this.streamer?.setVramBudget(bytes);
  }

  getStats(): TileStreamerStats | null {
    return this.streamer?.getStats() ?? null;
  }

  render(
    frame: PictureFrame,
    visibleBounds: Bounds,
    cameraScale: number,
    resolution: number,
    lodBias: number,
  ): void {
    if (!this.streamer) return;
    const { spec } = this.streamer;
    const place = placeOfPicture(frame, spec);
    const { view } = this.tiles;
    view.pivot.set(spec.width / 2, spec.height / 2);
    view.position.set(place.x, place.y);
    view.scale.set(place.scaleX, place.scaleY);
    view.rotation = place.rotation;
    this.cut(place.fits ? null : frame);
    this.tiles.sync(
      this.streamer.updateViewport(
        boundsInPicture(visibleBounds, place, spec),
        cameraScale * Math.max(Math.abs(place.scaleX), Math.abs(place.scaleY)),
        resolution,
        lodBias,
      ),
    );
  }

  /** What reaches over the edge of the scene is not shown: no fog lies there. */
  private cut(frame: PictureFrame | null): void {
    const key = frame ? `${frame.width}x${frame.height}` : '';
    if (key === this.clipOf) return;
    this.clipOf = key;
    this.clip.clear();
    if (!frame) {
      this.view.mask = null;
      this.clip.removeFromParent();
      return;
    }
    this.clip.rect(0, 0, frame.width, frame.height).fill(0xffffff);
    this.view.addChild(this.clip);
    this.view.mask = this.clip;
  }

  destroy(): void {
    this.view.mask = null;
    this.streamer?.destroy();
    this.streamer = null;
    this.tiles.destroy();
    this.clip.destroy();
    this.view.destroy();
  }
}
