import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { WallDocument } from '@delve/shared';
import { loadImageTexture } from '../assets/textureLoader.js';
import type { DoorController } from './doorController.js';
import { doorLeaves, hasDoorPicture, type DoorLeaf } from './doorPose.js';
import { sameItems } from './wallRenderer.js';

interface DoorPicture {
  /** What the sprites are made of; another key means new sprites. */
  key: string;
  sprites: Sprite[];
  /** Halves of the picture that belong to this door alone. */
  halves: Texture[];
}

/** Colour of a door that lies in the floor. */
const SUNKEN_TINT = 0x777777;

const half = (texture: Texture, part: DoorLeaf['part']): Texture => {
  const width = texture.width / 2;
  const x = part === 'right' ? width : 0;
  return new Texture({
    source: texture.source,
    frame: new Rectangle(x, 0, width, texture.height),
  });
};

/** Draws the doors that have a picture: closed, open and on their way between the two. */
export class DoorPictureRenderer {
  /** Doors stand above the tokens; one that went down into the floor lies under them. */
  readonly view = new Container({ label: 'delve-doors' });
  readonly sunkenView = new Container({ label: 'delve-doors-sunken' });

  private readonly pictures = new Map<string, DoorPicture>();
  private lastWalls: readonly WallDocument[] | null = null;
  private lastMoving = false;

  constructor(private readonly onLoaded: () => void) {}

  render(walls: readonly WallDocument[], doors: DoorController, isGm: boolean): void {
    const moving = doors.hasActiveAnimations;
    const known = this.lastWalls !== null && sameItems(walls, this.lastWalls);
    if (known && !moving && !this.lastMoving) return;
    this.lastWalls = walls.slice();
    this.lastMoving = moving;

    const shown = new Set<string>();
    for (const wall of walls) {
      // For the GM a wall that is no door any more keeps its settings, but has no picture
      if (!hasDoorPicture(wall) || (isGm && wall.door === 'none')) continue;
      shown.add(wall.id);
      this.pose(this.pictureOf(wall), wall, doors.getDoorProgress(wall));
    }
    for (const id of [...this.pictures.keys()]) if (!shown.has(id)) this.remove(id);
  }

  destroy(): void {
    for (const id of [...this.pictures.keys()]) this.remove(id);
    this.view.destroy({ children: true });
    this.sunkenView.destroy({ children: true });
  }

  private pictureOf(wall: WallDocument): DoorPicture {
    const { texture: src, double } = wall.animation;
    const key = `${src}|${double}`;
    const known = this.pictures.get(wall.id);
    if (known?.key === key) return known;
    this.remove(wall.id);
    const picture: DoorPicture = { key, sprites: [], halves: [] };
    this.pictures.set(wall.id, picture);
    void loadImageTexture(src!).then((texture) => {
      if (!texture || this.pictures.get(wall.id) !== picture) return;
      picture.sprites = doorLeaves(wall, 0).map(({ part }) => {
        const own = part === 'whole' ? texture : half(texture, part);
        if (own !== texture) picture.halves.push(own);
        return new Sprite({ texture: own, anchor: 0.5 });
      });
      this.lastWalls = null;
      this.onLoaded();
    });
    return picture;
  }

  private pose({ sprites }: DoorPicture, wall: WallDocument, progress: number): void {
    if (sprites.length === 0) return;
    const { type, flip } = wall.animation;
    const sunken = type === 'descend' && progress >= 1;
    const layer = sunken ? this.sunkenView : this.view;
    doorLeaves(wall, progress).forEach((leaf, i) => {
      const sprite = sprites[i]!;
      if (sprite.parent !== layer) layer.addChild(sprite);
      const scale = (leaf.width / Math.max(1, sprite.texture.width)) * leaf.scale;
      sprite.position.set(leaf.x, leaf.y);
      sprite.rotation = leaf.rotation;
      sprite.scale.set(scale, flip ? -scale : scale);
      sprite.tint = sunken ? SUNKEN_TINT : 0xffffff;
    });
  }

  private remove(id: string): void {
    const picture = this.pictures.get(id);
    if (!picture) return;
    for (const sprite of picture.sprites) sprite.destroy();
    for (const texture of picture.halves) texture.destroy(false);
    this.pictures.delete(id);
  }
}
