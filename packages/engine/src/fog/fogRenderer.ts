import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { SceneDocument } from '@delve/shared';
import { loadImageTexture } from '../assets/index.js';
import { releaseTexture } from '../assets/releaseTexture.js';
import { parseHexColor, type Point } from '../math/index.js';
import type { FogBrushMode, FogOfWarManager, SeenAreas } from './fogOfWar.js';

const UNEXPLORED_COLOR = 0x08080b;
const EXPLORED_COLOR = 0x101016;

export interface FogRenderInput {
  fogManager: FogOfWarManager;
  userId: string;
  isGm: boolean;
  fogEnabled: boolean;
  /** When true, GM is previewing a selected token's field of view with player-like contrast. */
  previewTokenVision?: boolean;
  colors: SceneDocument['fogColors'];
  /** Picture in place of what is not explored. */
  overlay: string | null;
  seen: SeenAreas;
  /** Darkness that hides even what is explored. */
  activeDarknessPolygons: readonly Float32Array[];
  brushPreview?: {
    center: Point;
    radiusPx: number;
    mode: FogBrushMode;
  } | null;
}

/**
 * Ultra-lightweight PixiJS v8 Fog of War Layer Renderer.
 * Renders unexplored fog, explored dimmed memory shroud, live vision cutouts,
 * and True Darkness fog masking on a compact grid-resolution canvas (~256 KB VRAM for 8K maps!).
 */
export class FogLayerRenderer {
  public readonly view: Container;
  public readonly brushOverlay: Graphics;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private sprite: Sprite | null = null;
  private texture: Texture | null = null;
  private lastSignature = '';
  private lastSeen: SeenAreas | null = null;

  /** The picture of the unexplored, and where it shows. */
  private readonly overlay = { sprite: new Sprite(), mask: new Sprite(), src: '' };
  private overlayMask: { ctx: CanvasRenderingContext2D; texture: Texture } | null = null;

  /** `onLoaded`: the picture of the unexplored has come, a new frame is due. */
  constructor(private readonly onLoaded: () => void = () => {}) {
    this.view = new Container();
    this.view.label = 'delve-fog-of-war';
    this.overlay.sprite.label = 'delve-fog-overlay';
    this.overlay.sprite.visible = false;
    this.overlay.sprite.mask = this.overlay.mask;

    this.brushOverlay = new Graphics();
    this.brushOverlay.label = 'delve-fog-brush-preview';
  }

  render(input: FogRenderInput): void {
    this.brushOverlay.clear();

    if (input.brushPreview) {
      const { center, radiusPx, mode } = input.brushPreview;
      const color = mode === 'reveal' ? 0x79b882 : 0xd96b6b;
      this.brushOverlay.circle(center.x, center.y, radiusPx);
      this.brushOverlay.fill({ color, alpha: 0.14 });
      this.brushOverlay.stroke({ color, width: 2.5, alpha: 0.9 });
    }

    if (!input.fogEnabled) {
      this.view.visible = false;
      return;
    }
    this.view.visible = true;

    if (typeof document === 'undefined') return;

    const {
      fogManager,
      userId,
      isGm,
      previewTokenVision = false,
      colors,
      seen,
      activeDarknessPolygons,
    } = input;
    this.showOverlay(input.overlay);

    // Skip redundant texture uploads when nothing changed
    const sig = [
      fogManager.currentRevision,
      userId,
      isGm,
      previewTokenVision,
      colors.unexplored,
      colors.explored,
      this.overlay.sprite.visible,
      activeDarknessPolygons.length,
    ].join(':');
    if (sig === this.lastSignature && seen === this.lastSeen) return;
    this.lastSignature = sig;
    this.lastSeen = seen;

    if (
      !this.canvas ||
      this.canvas.width !== fogManager.cols ||
      this.canvas.height !== fogManager.rows
    ) {
      this.resetTexture(fogManager);
    }

    const ctx = this.ctx;
    if (!ctx || !this.canvas || !this.texture || !this.sprite) return;
    this.sprite.setSize(fogManager.sceneWidth, fogManager.sceneHeight);

    const cols = fogManager.cols;
    const rows = fogManager.rows;
    const grid = fogManager.getGrid(userId);
    const scale = { x: cols / fogManager.sceneWidth, y: rows / fogManager.sceneHeight };

    // 1. Unexplored and explored cells
    const unexploredAlpha = previewTokenVision ? 224 : isGm ? 115 : 255;
    const withOverlay = this.overlay.sprite.visible;
    paintCells(ctx, grid, {
      // Under a picture the GM sees the map through, one veil is enough
      unexplored: [
        parseHexColor(colors.unexplored, UNEXPLORED_COLOR),
        withOverlay && isGm ? 0 : unexploredAlpha,
      ],
      explored: [
        parseHexColor(colors.explored, EXPLORED_COLOR),
        previewTokenVision ? 148 : isGm ? 34 : 138,
      ],
    });

    // 2. True Darkness hides what is explored for as long as it lasts
    if (activeDarknessPolygons.length > 0) {
      ctx.save();
      ctx.fillStyle = isGm ? 'rgba(6, 5, 12, 0.72)' : 'rgba(4, 4, 9, 0.98)';
      for (const polygon of activeDarknessPolygons) {
        ctx.beginPath();
        tracePolygon(ctx, polygon, scale);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. What is seen now is clear
    cutOut(ctx, seen, scale);
    this.texture.source.update();

    if (!withOverlay) return;
    const mask = this.resetOverlayMask(fogManager);
    if (!mask) return;
    this.overlay.sprite.alpha = unexploredAlpha / 255;
    this.overlay.sprite.setSize(fogManager.sceneWidth, fogManager.sceneHeight);
    this.overlay.mask.setSize(fogManager.sceneWidth, fogManager.sceneHeight);
    paintCells(mask.ctx, grid, { unexplored: [0xffffff, 255], explored: [0, 0] });
    cutOut(mask.ctx, seen, scale);
    mask.texture.source.update();
  }

  /** Loads the picture of the unexplored once and shows it from then on. */
  private showOverlay(src: string | null): void {
    const { overlay } = this;
    if ((src ?? '') === overlay.src) return;
    overlay.src = src ?? '';
    overlay.sprite.visible = false;
    if (!src) return;
    void loadImageTexture(src).then((texture) => {
      if (!texture || overlay.src !== src || overlay.sprite.destroyed) return;
      overlay.sprite.texture = texture;
      overlay.sprite.visible = true;
      this.onLoaded();
    });
  }

  private resetOverlayMask({ cols, rows }: FogOfWarManager): typeof this.overlayMask {
    if (!this.overlayMask) {
      const canvas = document.createElement('canvas');
      canvas.width = cols;
      canvas.height = rows;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const texture = Texture.from(canvas);
      this.overlayMask = { ctx, texture };
      this.overlay.mask.texture = texture;
      this.view.addChild(this.overlay.sprite, this.overlay.mask);
    } else if (
      this.overlayMask.ctx.canvas.width !== cols ||
      this.overlayMask.ctx.canvas.height !== rows
    ) {
      this.overlayMask.texture.source.resize(cols, rows);
    }
    return this.overlayMask;
  }

  invalidate(): void {
    this.lastSignature = '';
  }

  private resetTexture(fogManager: FogOfWarManager): void {
    if (this.texture && this.sprite) {
      // Resized, not replaced: Pixi's batches still hold the texture of the last frame
      this.texture.source.resize(fogManager.cols, fogManager.rows);
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = fogManager.cols;
      canvas.height = fogManager.rows;
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.texture = Texture.from(canvas);
      this.sprite = new Sprite(this.texture);
      this.view.addChild(this.sprite);
    }
  }

  destroy(): void {
    if (this.sprite) {
      this.view.removeChild(this.sprite);
      this.sprite.destroy({ texture: false });
      this.sprite = null;
    }
    if (this.texture) {
      releaseTexture(this.texture);
      this.texture = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.overlay.sprite.mask = null;
    this.overlay.sprite.destroy();
    this.overlay.mask.destroy();
    if (this.overlayMask) releaseTexture(this.overlayMask.texture);
    this.overlayMask = null;
    this.view.destroy({ children: true });
    this.brushOverlay.destroy();
  }
}

type CellPaint = readonly [color: number, alpha: number];

function paintCells(
  ctx: CanvasRenderingContext2D,
  grid: Uint8Array,
  paint: { unexplored: CellPaint; explored: CellPaint },
): void {
  const image = ctx.createImageData(ctx.canvas.width, ctx.canvas.height);
  const { data } = image;
  for (let i = 0; i < grid.length; i++) {
    const [color, alpha] = grid[i] === 1 ? paint.explored : paint.unexplored;
    const offset = i * 4;
    data[offset] = (color >> 16) & 0xff;
    data[offset + 1] = (color >> 8) & 0xff;
    data[offset + 2] = color & 0xff;
    data[offset + 3] = alpha;
  }
  ctx.putImageData(image, 0, 0);
}

function tracePolygon(ctx: CanvasRenderingContext2D, polygon: Float32Array, scale: Point): void {
  if (polygon.length < 6) return;
  ctx.moveTo(polygon[0]! * scale.x, polygon[1]! * scale.y);
  for (let i = 2; i < polygon.length; i += 2) {
    ctx.lineTo(polygon[i]! * scale.x, polygon[i + 1]! * scale.y);
  }
  ctx.closePath();
}

function cutOut(ctx: CanvasRenderingContext2D, seen: SeenAreas, scale: Point): void {
  const cut = (polygons: readonly Float32Array[]): void => {
    for (const polygon of polygons) {
      ctx.beginPath();
      tracePolygon(ctx, polygon, scale);
      ctx.fill();
    }
  };
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#ffffff';
  cut(seen.open);
  for (const { areas, sight } of seen.lit) {
    if (areas.length === 0 || sight.length === 0) continue;
    ctx.save();
    ctx.beginPath();
    for (const polygon of sight) tracePolygon(ctx, polygon, scale);
    ctx.clip();
    cut(areas);
    ctx.restore();
  }
  ctx.restore();
}
