import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { parseHexColor } from '../math/index.js';
import { loadImageTexture } from '../assets/textureLoader.js';
import type { EvaluatedTileVisual } from './levelManager.js';

interface TileDisplayItem {
  container: Container;
  fallbackRect: Graphics;
  sprite: Sprite | null;
  lastSrc: string;
}

/**
 * PixiJS v8 renderer for both Underfoot Tiles (Layer 1) and Overhead Roof Tiles (Layer 7).
 * Handles textured sprites as well as crisp procedural architectural placeholders when `texture.src` is empty.
 */
export class TileOverlayRenderer {
  public readonly underfootView: Container;
  public readonly overheadView: Container;
  private readonly nodes = new Map<string, TileDisplayItem>();

  /** `onTextureReady` asks for a redraw once a tile image finished loading. */
  constructor(private readonly onTextureReady: () => void = () => {}) {
    this.underfootView = new Container();
    this.underfootView.label = 'delve-tiles-underfoot';
    this.underfootView.sortableChildren = true;

    this.overheadView = new Container();
    this.overheadView.label = 'delve-tiles-overhead';
    this.overheadView.sortableChildren = true;
  }

  sync(
    evaluatedTiles: readonly EvaluatedTileVisual[],
    options?: { selectedTileId?: string | null },
  ): void {
    const activeIds = new Set<string>();
    const selectedTileId = options?.selectedTileId ?? null;

    for (let i = 0; i < evaluatedTiles.length; i++) {
      const item = evaluatedTiles[i]!;
      const tile = item.tile;
      activeIds.add(tile.id);

      let node = this.nodes.get(tile.id);
      const targetParent = item.layer === 'overhead' ? this.overheadView : this.underfootView;

      if (!node) {
        const container = new Container();
        container.label = `tile-doc-${tile.id}`;
        const fallbackRect = new Graphics();
        container.addChild(fallbackRect);
        node = { container, fallbackRect, sprite: null, lastSrc: '' };
        this.nodes.set(tile.id, node);
        targetParent.addChild(container);
      } else if (node.container.parent !== targetParent) {
        node.container.parent?.removeChild(node.container);
        targetParent.addChild(node.container);
      }

      node.container.visible = item.visible;
      if (!item.visible) continue;

      node.container.x = tile.x;
      node.container.y = tile.y;
      node.container.alpha = item.effectiveAlpha;
      node.container.angle = tile.rotation;
      node.container.zIndex = i;

      if (tile.texture.src !== node.lastSrc) {
        node.lastSrc = tile.texture.src;
        if (node.sprite) {
          node.container.removeChild(node.sprite);
          node.sprite.destroy({ texture: false });
          node.sprite = null;
        }
        if (tile.texture.src && typeof document !== 'undefined') {
          const sprite = new Sprite(Texture.EMPTY);
          sprite.visible = false;
          node.sprite = sprite;
          node.container.addChild(sprite);
          void loadImageTexture(tile.texture.src).then((tex) => {
            if (!tex || sprite.destroyed || node.sprite !== sprite) return;
            sprite.texture = tex;
            sprite.visible = true;
            this.onTextureReady();
          });
        }
      }

      if (node.sprite?.visible) {
        node.sprite.width = tile.width;
        node.sprite.height = tile.height;
        node.fallbackRect.clear();
      } else {
        // Stylized Delve architectural slab / slate roof rendering
        const g = node.fallbackRect;
        g.clear();
        const fillColor = parseHexColor(tile.texture.tint, tile.overhead ? 0x382c26 : 0x2a2a2e);
        g.rect(0, 0, tile.width, tile.height);
        g.fill({ color: fillColor, alpha: 0.92 });

        // Roof ridge lines for overhead roofs so players immediately read roofs intuitively
        if (tile.overhead) {
          g.moveTo(0, tile.height * 0.5).lineTo(tile.width, tile.height * 0.5);
          g.stroke({ color: 0xc9b07a, width: 3, alpha: 0.45 });
          for (let rx = 80; rx < tile.width; rx += 80) {
            g.moveTo(rx, 0).lineTo(rx, tile.height);
          }
          g.stroke({ color: 0x1c1c1e, width: 1.5, alpha: 0.35 });
        }

        g.rect(0, 0, tile.width, tile.height);
        const isSelected = tile.id === selectedTileId;
        g.stroke({
          color: isSelected ? 0xffffff : 0xc9b07a,
          width: isSelected ? 3.5 : 2,
          alpha: isSelected ? 0.95 : item.occluded ? 0.35 : 0.7,
        });
      }
    }

    for (const [id, node] of this.nodes.entries()) {
      if (!activeIds.has(id)) {
        node.container.parent?.removeChild(node.container);
        node.container.destroy({ children: true });
        this.nodes.delete(id);
      }
    }
  }

  destroy(): void {
    for (const node of this.nodes.values()) {
      node.container.parent?.removeChild(node.container);
      node.container.destroy({ children: true });
    }
    this.nodes.clear();
    this.underfootView.destroy({ children: true });
    this.overheadView.destroy({ children: true });
  }
}
