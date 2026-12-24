import { Container, Text } from 'pixi.js';
import type { PerformanceProfile } from '@delve/shared';
import { clamp, easeOutCubic, type Point } from '../math/index.js';

export interface FloatyTextOptions {
  color?: number;
  fontSize?: number;
  direction?: 'up' | 'down';
  durationMs?: number;
  jitter?: number;
}

interface ActiveFloatyItem {
  text: Text;
  startX: number;
  startY: number;
  travelY: number;
  elapsedMs: number;
  durationMs: number;
}

/**
 * On-demand PixiJS v8 Scrolling Combat / Status Text Layer (Foundry Core + `TokenPF2e.showFloatyText`).
 * Zero idle GPU cost: advances only while an item is live, then releases the scheduler lease cleanly.
 */
export class FloatyTextLayer {
  public readonly view: Container;
  private readonly items: ActiveFloatyItem[] = [];

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-floaty-text';
  }

  get hasActive(): boolean {
    return this.items.length > 0;
  }

  emit(origin: Point, content: string, opts: FloatyTextOptions = {}, profile: PerformanceProfile = 'balanced'): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    const jitterPx = (opts.jitter ?? 0.25) * 40;
    const jx = (Math.random() - 0.5) * jitterPx;
    const jy = (Math.random() - 0.5) * (jitterPx * 0.4);
    const fontSize = clamp(Math.round(opts.fontSize ?? 22), 14, 48);
    const dir = opts.direction === 'down' ? 1 : -1;
    const durationMs =
      profile === 'eco'
        ? Math.min(850, opts.durationMs ?? 1200)
        : Math.max(400, opts.durationMs ?? 1600);

    const text = new Text({
      text: trimmed,
      resolution: 2,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize,
        fontWeight: '800',
        fill: opts.color ?? 0xe6e4e0,
        stroke: { color: 0x0b0b0e, width: 4, join: 'round' },
      },
    });
    text.anchor.set(0.5, 0.5);
    text.x = origin.x + jx;
    text.y = origin.y + jy;
    this.view.addChild(text);

    this.items.push({
      text,
      startX: text.x,
      startY: text.y,
      travelY: dir * (profile === 'eco' ? 38 : 62),
      elapsedMs: 0,
      durationMs,
    });
  }

  update(deltaMs: number, zoomIndependentScale = 1): boolean {
    if (this.items.length === 0) return false;
    const dt = Math.max(0, deltaMs);
    const uiScale = clamp(zoomIndependentScale, 0.55, 1.8);

    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!;
      item.elapsedMs += dt;
      const t = clamp(item.elapsedMs / item.durationMs, 0, 1);
      const eased = easeOutCubic(t);
      item.text.y = item.startY + item.travelY * eased;
      item.text.scale.set(uiScale * (t < 0.14 ? 0.85 + (t / 0.14) * 0.25 : 1.0));
      item.text.alpha = t < 0.72 ? 1 : clamp(1 - (t - 0.72) / 0.28, 0, 1);

      if (t >= 1) {
        this.view.removeChild(item.text);
        item.text.destroy();
        this.items.splice(i, 1);
      }
    }

    return this.items.length > 0;
  }

  clear(): void {
    for (const item of this.items) {
      this.view.removeChild(item.text);
      item.text.destroy();
    }
    this.items.length = 0;
  }

  destroy(): void {
    this.clear();
    this.view.destroy({ children: true });
  }
}
