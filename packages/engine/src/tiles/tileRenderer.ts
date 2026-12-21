import { Container, ImageSource, Sprite, Texture } from 'pixi.js';
import type { StorageAdapter } from '@delve/shared';
import type { TileDescriptor, TilePyramidManifest } from './pyramid.js';
import type { RenderableTile, TileLoader } from './tileStreamer.js';

/**
 * PixiJS v8 Tile Pyramid Layer.
 * Reuses a pool of Sprites to render only the currently visible tiles (plus any parent LOD fallback)
 * without allocating textures for off-screen regions of 8K+ maps.
 */
export class TilePyramidRenderer {
  public readonly view: Container;
  private readonly sprites = new Map<string, Sprite>();
  private drawCount = 0;

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-tile-pyramid';
  }

  get activeSpriteCount(): number {
    return this.drawCount;
  }

  sync(renderableTiles: readonly RenderableTile<Texture>[]): void {
    const keepKeys = new Set<string>();
    let zIndex = 0;

    for (const item of renderableTiles) {
      const key = item.descriptor.key;
      keepKeys.add(key);

      let sprite = this.sprites.get(key);
      if (!sprite) {
        sprite = new Sprite(item.texture);
        sprite.label = `tile-${key}`;
        this.sprites.set(key, sprite);
        this.view.addChild(sprite);
      } else if (sprite.texture !== item.texture) {
        sprite.texture = item.texture;
      }

      sprite.x = item.descriptor.worldX;
      sprite.y = item.descriptor.worldY;
      sprite.width = item.descriptor.worldWidth;
      sprite.height = item.descriptor.worldHeight;
      sprite.zIndex = item.isFallback ? zIndex : 1000 + zIndex;
      zIndex += 1;
    }

    for (const [key, sprite] of this.sprites.entries()) {
      if (!keepKeys.has(key)) {
        this.view.removeChild(sprite);
        sprite.destroy({ texture: false });
        this.sprites.delete(key);
      }
    }

    this.view.sortableChildren = true;
    this.drawCount = this.sprites.size;
  }

  clear(): void {
    for (const sprite of this.sprites.values()) {
      this.view.removeChild(sprite);
      sprite.destroy({ texture: false });
    }
    this.sprites.clear();
    this.drawCount = 0;
  }

  destroy(): void {
    this.clear();
    this.view.destroy();
  }
}

/**
 * Creates a PixiJS Texture TileLoader backed by StorageAdapter (OPFS / IndexedDB).
 */
export function createStorageTileLoader(
  storage: StorageAdapter,
  manifest: TilePyramidManifest,
): TileLoader<Texture> {
  return async (tile: TileDescriptor, signal: AbortSignal): Promise<Texture> => {
    const hash = manifest.tileHashes[tile.key];
    if (!hash) {
      throw new Error(`Missing tile hash for ${tile.key}`);
    }
    const stored = await storage.getAsset(hash);
    if (!stored) {
      throw new Error(`Tile asset ${hash} not found in storage`);
    }
    if (signal.aborted) {
      throw new Error('Tile load aborted');
    }
    const buffer = stored.data.buffer.slice(
      stored.data.byteOffset,
      stored.data.byteOffset + stored.data.byteLength,
    ) as ArrayBuffer;
    const blob = new Blob([buffer], { type: stored.meta.mimeType });
    const bitmap = await createImageBitmap(blob);
    if (signal.aborted) {
      bitmap.close();
      throw new Error('Tile load aborted');
    }
    const source = new ImageSource({
      resource: bitmap,
      autoGenerateMipmaps: true,
      scaleMode: 'linear',
      maxAnisotropy: 4,
    });
    return new Texture({ source });
  };
}

/** Plain scene-colour tiles, shown while a background image is still being prepared. */
export function createSolidColorTileLoader(color: string): TileLoader<Texture> {
  return async (tile: TileDescriptor, signal: AbortSignal): Promise<Texture> => {
    if (signal.aborted) throw new Error('Aborted');
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.min(64, tile.pixelWidth));
    canvas.height = Math.max(1, Math.min(64, tile.pixelHeight));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(color) ? color : '#1c1c1e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    return Texture.from(canvas);
  };
}

/**
 * Creates a fast procedural Canvas tile loader for 8K+ demo/benchmark battlemaps
 * with subtle Delve graphite stonework, rooms, corridors, and crisp LOD detail.
 */
export function createProceduralBattlemapTileLoader(
  sceneWidth: number,
  sceneHeight: number,
): TileLoader<Texture> {
  return async (tile: TileDescriptor, signal: AbortSignal): Promise<Texture> => {
    if (signal.aborted) throw new Error('Aborted');

    const canvas = document.createElement('canvas');
    canvas.width = tile.pixelWidth;
    canvas.height = tile.pixelHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for procedural tile');
    }

    // Matte Delve stone slate base with subtle deterministic variation per tile
    const hash = ((tile.col * 73856093) ^ (tile.row * 19349663) ^ (tile.lod * 83492791)) >>> 0;
    const shade = 28 + (hash % 8);
    ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade + 3})`;
    ctx.fillRect(0, 0, tile.pixelWidth, tile.pixelHeight);

    const scale = tile.pixelWidth / tile.worldWidth;

    // Subtle stone slabs pattern
    const slabWorld = 200;
    const startSlabX = Math.floor(tile.worldX / slabWorld) * slabWorld;
    const startSlabY = Math.floor(tile.worldY / slabWorld) * slabWorld;
    ctx.strokeStyle = 'rgba(201, 176, 122, 0.06)';
    ctx.lineWidth = 1;
    for (let wx = startSlabX; wx < tile.worldX + tile.worldWidth; wx += slabWorld) {
      const lx = (wx - tile.worldX) * scale;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, tile.pixelHeight);
      ctx.stroke();
    }
    for (let wy = startSlabY; wy < tile.worldY + tile.worldHeight; wy += slabWorld) {
      const ly = (wy - tile.worldY) * scale;
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(tile.pixelWidth, ly);
      ctx.stroke();
    }

    // Draw architectural chambers/corridors in world coordinates for realistic spatial landmarks
    const chambers = [
      { x: 600, y: 600, w: 1800, h: 1400, fill: 'rgba(46, 44, 42, 0.72)' },
      { x: 2800, y: 1200, w: 2600, h: 2000, fill: 'rgba(50, 46, 40, 0.75)' },
      { x: 5800, y: 900, w: 1700, h: 1600, fill: 'rgba(42, 44, 48, 0.72)' },
      { x: 1400, y: 3800, w: 2200, h: 2200, fill: 'rgba(46, 42, 40, 0.75)' },
      { x: 4400, y: 4200, w: 2800, h: 2600, fill: 'rgba(48, 45, 42, 0.78)' },
      // Connecting halls
      { x: 2400, y: 1500, w: 400, h: 400, fill: 'rgba(44, 42, 40, 0.65)' },
      { x: 5400, y: 1700, w: 400, h: 400, fill: 'rgba(44, 42, 40, 0.65)' },
      { x: 3600, y: 3200, w: 500, h: 1200, fill: 'rgba(44, 42, 40, 0.65)' },
      { x: 3600, y: 4900, w: 800, h: 450, fill: 'rgba(44, 42, 40, 0.65)' },
    ];

    for (const room of chambers) {
      if (
        room.x + room.w < tile.worldX ||
        room.x > tile.worldX + tile.worldWidth ||
        room.y + room.h < tile.worldY ||
        room.y > tile.worldY + tile.worldHeight
      ) {
        continue;
      }
      const rx = (room.x - tile.worldX) * scale;
      const ry = (room.y - tile.worldY) * scale;
      const rw = room.w * scale;
      const rh = room.h * scale;
      ctx.fillStyle = room.fill;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = 'rgba(201, 176, 122, 0.35)';
      ctx.lineWidth = Math.max(1.5, 6 * scale);
      ctx.strokeRect(rx, ry, rw, rh);
    }

    // Scene outer border accent
    ctx.strokeStyle = 'rgba(201, 176, 122, 0.45)';
    ctx.lineWidth = Math.max(1, 4 * scale);
    if (tile.worldX === 0) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, tile.pixelHeight);
      ctx.stroke();
    }
    if (tile.worldY === 0) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tile.pixelWidth, 0);
      ctx.stroke();
    }
    if (tile.worldX + tile.worldWidth >= sceneWidth) {
      ctx.beginPath();
      ctx.moveTo(tile.pixelWidth, 0);
      ctx.lineTo(tile.pixelWidth, tile.pixelHeight);
      ctx.stroke();
    }
    if (tile.worldY + tile.worldHeight >= sceneHeight) {
      ctx.beginPath();
      ctx.moveTo(0, tile.pixelHeight);
      ctx.lineTo(tile.pixelWidth, tile.pixelHeight);
      ctx.stroke();
    }

    return Texture.from(canvas);
  };
}
