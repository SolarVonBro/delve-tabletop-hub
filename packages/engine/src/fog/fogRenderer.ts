import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Point } from '../math/index.js';
import type { FogBrushMode, FogOfWarManager } from './fogOfWar.js';

export interface FogRenderInput {
  fogManager: FogOfWarManager;
  userId: string;
  isGm: boolean;
  fogEnabled: boolean;
  /** When true, GM is previewing a selected token's field of view with player-like contrast. */
  previewTokenVision?: boolean;
  liveVisionPolygons: readonly Float32Array[];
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

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-fog-of-war';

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
      liveVisionPolygons,
      activeDarknessPolygons,
    } = input;

    // Fast signature check to skip redundant texture uploads when nothing changed
    const sig = `${fogManager.currentRevision}:${userId}:${isGm ? 1 : 0}:${previewTokenVision ? 1 : 0}:${liveVisionPolygons.length}:${activeDarknessPolygons.length}:${liveVisionPolygons.map((p) => `${p.length}:${p[0]?.toFixed(0) ?? 0}`).join(',')}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    if (
      !this.canvas ||
      this.canvas.width !== fogManager.cols ||
      this.canvas.height !== fogManager.rows
    ) {
      this.resetTexture(fogManager);
    }

    const ctx = this.ctx;
    if (!ctx || !this.canvas || !this.texture) return;

    const cols = fogManager.cols;
    const rows = fogManager.rows;
    const scaleX = cols / fogManager.sceneWidth;
    const scaleY = rows / fogManager.sceneHeight;
    const grid = fogManager.getGrid(userId);

    // 1. Fill base fog pixels (unexplored vs explored memory, or GM Token Vision Preview)
    const imgData = ctx.createImageData(cols, rows);
    const data = imgData.data;
    const unexpAlpha = previewTokenVision ? 224 : isGm ? 115 : 246;
    const expAlpha = previewTokenVision ? 148 : isGm ? 34 : 138;

    for (let i = 0; i < grid.length; i++) {
      const offset = i * 4;
      if (grid[i] === 1) {
        data[offset] = 16;
        data[offset + 1] = 16;
        data[offset + 2] = 22;
        data[offset + 3] = expAlpha;
      } else {
        data[offset] = 8;
        data[offset + 1] = 8;
        data[offset + 2] = 11;
        data[offset + 3] = unexpAlpha;
      }
    }
    ctx.putImageData(imgData, 0, 0);

    // 2. Cut out live token vision polygons so currently seen areas are 100% clear
    if (liveVisionPolygons.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#ffffff';
      for (const poly of liveVisionPolygons) {
        if (poly.length < 6) continue;
        ctx.beginPath();
        ctx.moveTo(poly[0]! * scaleX, poly[1]! * scaleY);
        for (let i = 2; i < poly.length; i += 2) {
          ctx.lineTo(poly[i]! * scaleX, poly[i + 1]! * scaleY);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Re-cover areas inside active True Darkness sources (hides explored fog temporarily!)
    if (activeDarknessPolygons.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = isGm ? 'rgba(6, 5, 12, 0.72)' : 'rgba(4, 4, 9, 0.98)';
      for (const poly of activeDarknessPolygons) {
        if (poly.length < 6) continue;
        ctx.beginPath();
        ctx.moveTo(poly[0]! * scaleX, poly[1]! * scaleY);
        for (let i = 2; i < poly.length; i += 2) {
          ctx.lineTo(poly[i]! * scaleX, poly[i + 1]! * scaleY);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    this.texture.source.update();
  }

  invalidate(): void {
    this.lastSignature = '';
  }

  private resetTexture(fogManager: FogOfWarManager): void {
    if (this.sprite) {
      this.view.removeChild(this.sprite);
      this.sprite.destroy({ texture: false });
      this.sprite = null;
    }
    if (this.texture) {
      this.texture.destroy(true);
      this.texture = null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = fogManager.cols;
    canvas.height = fogManager.rows;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.texture = Texture.from(canvas);
    this.sprite = new Sprite(this.texture);
    this.sprite.width = fogManager.sceneWidth;
    this.sprite.height = fogManager.sceneHeight;
    this.view.addChild(this.sprite);
  }

  destroy(): void {
    if (this.sprite) {
      this.view.removeChild(this.sprite);
      this.sprite.destroy({ texture: false });
      this.sprite = null;
    }
    if (this.texture) {
      this.texture.destroy(true);
      this.texture = null;
    }
    this.canvas = null;
    this.ctx = null;
    this.view.destroy({ children: true });
    this.brushOverlay.destroy();
  }
}
