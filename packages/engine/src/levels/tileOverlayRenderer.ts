import { Container, Graphics, GraphicsContext, Sprite, Texture } from 'pixi.js';
import type { PerformanceProfile, TileDocument } from '@delve/shared';
import type { LightCover } from '../lighting/index.js';
import { boundsIntersectsRect, parseHexColor, type Bounds, type Point } from '../math/index.js';
import { boxBounds, boxShare, pointInBox } from '../objects/objectGeometry.js';
import type { EvaluatedTileVisual, TileHoles } from './levelManager.js';
import type { StackPlace } from './stacking.js';
import { TilePicture } from './tilePicture.js';

interface TileNode {
  /** In the coordinates of the map, as the holes are. */
  root: Container;
  /** The tile itself, and the same again where it opens, fainter. */
  solid: TileFace;
  ghost: TileFace | null;
  /** Its shape among the roofs over the light. */
  roof: TileFace | null;
  holes: GraphicsContext;
  holesKey: TileHoles | null;
  picture: TilePicture | null;
}

interface TileFace {
  body: Container;
  slab: Graphics;
  sprite: Sprite;
  /** Where the faces meet; `null` while the tile has no holes. */
  mask: Graphics | null;
  slabOf: TileDocument | null;
}

export interface TileRenderOptions {
  /** Where each tile stands among the tokens, by `tile:<id>`. */
  places: ReadonlyMap<string, StackPlace>;
  visibleBounds: Bounds;
  profile: PerformanceProfile;
  /** Volume of the surroundings at this screen, from 0 to 1. */
  volume: number;
}

const clearColor = (tint: string | null): string | null => (tint === '#ffffff' ? null : tint);

/** Draws the tiles: pictures, videos and, without a picture, a plain slab or roof. */
export class TileOverlayRenderer {
  private readonly nodes = new Map<string, TileNode>();
  private videoInView = false;
  private readonly roofStage = new Container({
    label: 'delve-roofs-over-light',
    sortableChildren: true,
  });
  private roofs: number[] = [];

  constructor(
    private readonly ground: Container,
    private readonly amongTokens: Container,
    /** Asks for a redraw: a picture has loaded, a video has started or stopped. */
    private readonly onChange: () => void = () => {},
  ) {}

  /** A video plays on the screen and needs frames. */
  get hasPlayingVideo(): boolean {
    return this.videoInView;
  }

  /** The roofs in the view that stand closed over the light below them. */
  get lightCover(): LightCover | null {
    return this.roofs.length > 0 ? { stage: this.roofStage, elevations: this.roofs } : null;
  }

  /** Whether the video of a tile is meant to run; `null` for a still picture. */
  isVideoOn({ id, video }: TileDocument): boolean | null {
    const picture = this.nodes.get(id)?.picture;
    if (!picture?.isVideo) return null;
    return (video.playback?.playing ?? video.autoplay) && !picture.hasEnded;
  }

  /** Whether the tile is solid there; the clear parts of its picture are not. */
  readonly covers = (point: Point, tile: TileDocument): boolean => {
    const shape = this.nodes.get(tile.id)?.picture?.shape;
    if (!shape) return pointInBox(point, tile);
    const { scaleX, scaleY, alphaThreshold } = tile.texture;
    const { u, v } = boxShare(point, tile);
    return shape.isSolidAt(
      (u - 0.5) / (scaleX || 1) + 0.5,
      (v - 0.5) / (scaleY || 1) + 0.5,
      alphaThreshold,
    );
  };

  sync(tiles: readonly EvaluatedTileVisual[], options: TileRenderOptions): void {
    const known = new Set<string>();
    this.videoInView = false;
    this.roofs = [];
    for (const item of tiles) {
      known.add(item.tile.id);
      this.draw(this.nodeOf(item.tile), item, options);
    }
    for (const [id, node] of this.nodes) {
      if (known.has(id)) continue;
      this.remove(node);
      this.nodes.delete(id);
    }
  }

  private draw(node: TileNode, item: EvaluatedTileVisual, options: TileRenderOptions): void {
    const { tile, visible, occluded, holes } = item;
    const { scaleX, scaleY } = tile.texture;
    const inView = boundsIntersectsRect(
      options.visibleBounds,
      boxBounds({
        x: tile.x + (tile.width * (1 - Math.abs(scaleX))) / 2,
        y: tile.y + (tile.height * (1 - Math.abs(scaleY))) / 2,
        width: tile.width * Math.abs(scaleX),
        height: tile.height * Math.abs(scaleY),
        rotation: tile.rotation,
      }),
    );
    const { picture, root } = node;
    picture?.follow(tile, {
      // One that is heard goes on out of sight
      mayPlay:
        options.profile !== 'eco' &&
        (visible || occluded) &&
        (inView || tile.video.volume * options.volume > 0),
      volume: options.volume,
    });

    root.visible = visible && inView;
    this.coverLight(node, item);
    if (!root.visible) return;
    if (picture?.isPlaying) this.videoInView = true;

    const place = options.places.get(`tile:${tile.id}`);
    const parent = place?.raised ? this.amongTokens : this.ground;
    if (root.parent !== parent) parent.addChild(root);
    root.zIndex = place?.zIndex ?? 0;

    this.cutHoles(node, holes);
    const open = isOpen(holes);
    this.drawFace(node.solid, node, tile, item.effectiveAlpha);
    this.maskFace(node.solid, node, open, true);

    const showGhost = open && tile.occlusion.alpha > 0.01;
    if (showGhost && !node.ghost) {
      node.ghost = this.createFace();
      root.addChild(node.ghost.body);
    }
    if (!node.ghost) return;
    node.ghost.body.visible = showGhost;
    if (!showGhost) return;
    this.drawFace(node.ghost, node, tile, tile.occlusion.alpha);
    this.maskFace(node.ghost, node, true, false);
  }

  /** A roof in the colour of its number, for the light to tell which roofs are above it. */
  private coverLight(node: TileNode, { tile, occluded, holes }: EvaluatedTileVisual): void {
    const covers = node.root.visible && !occluded && tile.restrictions.light && !tile.hidden;
    if (covers) {
      if (!node.roof) {
        node.roof = this.createFace();
        this.roofStage.addChild(node.roof.body);
      }
      if (this.roofs.at(-1) !== tile.elevation) this.roofs.push(tile.elevation);
      const { body, sprite } = node.roof;
      body.zIndex = this.roofs.length;
      this.poseFace(node.roof, tile);
      this.fitSprite(
        sprite,
        node.picture?.shape?.silhouette(tile.texture.alphaThreshold) ?? Texture.WHITE,
        tile,
      );
      sprite.tint = Math.min(255, this.roofs.length) << 16;
      this.cutHoles(node, holes);
      this.maskFace(node.roof, node, isOpen(holes), true);
    }
    if (node.roof) node.roof.body.visible = covers;
  }

  private cutHoles(node: TileNode, holes: TileHoles | null): void {
    if (node.holesKey === holes) return;
    node.holesKey = holes;
    drawHoles(node.holes, holes);
  }

  private maskFace(face: TileFace, node: TileNode, masked: boolean, inverse: boolean): void {
    if (masked === (face.mask !== null)) return;
    if (masked) {
      face.mask = new Graphics(node.holes);
      face.body.parent!.addChild(face.mask);
      face.body.setMask({ mask: face.mask, inverse });
      return;
    }
    face.body.mask = null;
    face.mask!.removeFromParent();
    face.mask!.destroy();
    face.mask = null;
  }

  private drawFace(face: TileFace, { picture }: TileNode, tile: TileDocument, alpha: number): void {
    const { body, sprite, slab } = face;
    this.poseFace(face, tile);
    body.alpha = alpha;

    const image = picture?.texture ?? null;
    sprite.visible = image !== null;
    slab.visible = picture === null || picture.hasFailed;
    if (image) {
      this.fitSprite(sprite, image, tile);
      sprite.tint = parseHexColor(tile.texture.tint, 0xffffff);
      return;
    }
    if (!slab.visible || face.slabOf === tile) return;
    face.slabOf = tile;
    drawSlab(slab, tile);
  }

  /** Turned about the centre. */
  private poseFace({ body }: TileFace, { x, y, width, height, rotation }: TileDocument): void {
    body.position.set(x + width / 2, y + height / 2);
    body.angle = rotation;
  }

  private fitSprite(
    sprite: Sprite,
    image: Texture,
    { width, height, texture }: TileDocument,
  ): void {
    sprite.visible = true;
    if (sprite.texture !== image) sprite.texture = image;
    sprite.scale.set(
      (width / Math.max(1, image.width)) * texture.scaleX,
      (height / Math.max(1, image.height)) * texture.scaleY,
    );
  }

  private nodeOf(tile: TileDocument): TileNode {
    const { src } = tile.texture;
    let node = this.nodes.get(tile.id);
    if (!node) {
      const root = new Container({ label: `tile-${tile.id}` });
      const solid = this.createFace();
      root.addChild(solid.body);
      node = {
        root,
        solid,
        ghost: null,
        roof: null,
        holes: new GraphicsContext(),
        holesKey: null,
        picture: null,
      };
      this.nodes.set(tile.id, node);
    }
    if ((node.picture?.src ?? '') !== src) {
      const old = node.picture;
      for (const face of [node.solid, node.ghost]) {
        if (face) face.sprite.visible = false;
      }
      node.picture =
        src && typeof document !== 'undefined' ? new TilePicture(src, this.onChange) : null;
      node.solid.slabOf = null;
      if (node.ghost) node.ghost.slabOf = null;
      old?.destroy();
    }
    return node;
  }

  private createFace(): TileFace {
    const body = new Container();
    const slab = new Graphics();
    const sprite = new Sprite({ anchor: 0.5, visible: false });
    body.addChild(slab, sprite);
    return { body, slab, sprite, mask: null, slabOf: null };
  }

  private remove(node: TileNode): void {
    node.root.removeFromParent();
    for (const face of [node.solid, node.ghost, node.roof]) {
      if (face) this.maskFace(face, node, false, false);
    }
    node.roof?.body.destroy({ children: true });
    node.root.destroy({ children: true });
    node.holes.destroy();
    node.picture?.destroy();
  }

  destroy(): void {
    for (const node of this.nodes.values()) this.remove(node);
    this.nodes.clear();
    this.roofStage.destroy();
  }
}

const isOpen = (holes: TileHoles | null): boolean =>
  holes !== null && holes.circles.length + holes.outlines.length > 0;

/** The holes of a tile as white areas in the coordinates of the map. */
function drawHoles(context: GraphicsContext, holes: TileHoles | null): void {
  context.clear();
  for (const { x, y, radius } of holes?.circles ?? []) {
    context.circle(x, y, radius).fill(0xffffff);
  }
  for (const outline of holes?.outlines ?? []) {
    if (outline.length >= 6) context.poly(Array.from(outline)).fill(0xffffff);
  }
}

/** A tile without a picture: a slab on the ground, a roof with its ridge above it. */
function drawSlab(g: Graphics, { width, height, elevation, texture }: TileDocument): void {
  const isRoof = elevation > 0;
  const [left, top] = [-width / 2, -height / 2];
  g.clear();
  g.rect(left, top, width, height);
  g.fill({
    color: parseHexColor(clearColor(texture.tint), isRoof ? 0x382c26 : 0x2a2a2e),
    alpha: 0.92,
  });
  if (isRoof) {
    g.moveTo(left, 0).lineTo(-left, 0);
    g.stroke({ color: 0xc9b07a, width: 3, alpha: 0.45 });
    for (let x = left + 80; x < -left; x += 80) g.moveTo(x, top).lineTo(x, -top);
    g.stroke({ color: 0x1c1c1e, width: 1.5, alpha: 0.35 });
  }
  g.rect(left, top, width, height);
  g.stroke({ color: 0xc9b07a, width: 2, alpha: 0.7 });
}
