import { Graphics } from 'pixi.js';
import { EventBus, generateId, type Unsubscribe } from '@delve/shared';
import { clamp, easeOutCubic, parseHexColor, type Point } from '../math/index.js';

export type PingStyle = 'pulse' | 'alert' | 'pull';

export interface ActivePing {
  id: string;
  style: PingStyle;
  x: number;
  y: number;
  color: string;
  userId: string;
  elapsedMs: number;
  durationMs: number;
}

export interface PingEventMap {
  'ping:created': ActivePing;
  'ping:cameraPull': { x: number; y: number; scale?: number; userId: string };
  [key: string]: unknown;
}

/**
 * Manages animated canvas Pings (pulse, alert, GM Camera Pull) with automatic expiration
 * so OnDemandRenderScheduler cleanly returns to 0% idle GPU once ripples finish.
 */
export class PingSystem {
  private readonly pings: ActivePing[] = [];
  private readonly bus = new EventBus<PingEventMap>();

  on<K extends keyof PingEventMap & string>(
    event: K,
    handler: (payload: PingEventMap[K]) => void,
  ): Unsubscribe {
    return this.bus.on(event, handler);
  }

  get hasActivePings(): boolean {
    return this.pings.length > 0;
  }

  getActivePings(): readonly ActivePing[] {
    return this.pings;
  }

  triggerPing(options: {
    x: number;
    y: number;
    style?: PingStyle;
    color?: string;
    userId: string;
    isGm?: boolean;
    durationMs?: number;
    pullScale?: number;
  }): ActivePing {
    const requestedStyle = options.style ?? 'pulse';
    // Only GM may broadcast camera pulls; non-GM pull downgrades cleanly to normal pulse
    const style: PingStyle = requestedStyle === 'pull' && !options.isGm ? 'pulse' : requestedStyle;

    const ping: ActivePing = {
      id: generateId(),
      style,
      x: options.x,
      y: options.y,
      color:
        options.color ?? (style === 'alert' ? '#d96b6b' : style === 'pull' ? '#dfc58e' : '#c9b07a'),
      userId: options.userId,
      elapsedMs: 0,
      durationMs: options.durationMs ?? (style === 'alert' ? 1800 : 1400),
    };

    this.pings.push(ping);
    this.bus.emit('ping:created', ping);

    if (style === 'pull') {
      this.bus.emit('ping:cameraPull', {
        x: ping.x,
        y: ping.y,
        scale: options.pullScale,
        userId: ping.userId,
      });
    }

    return ping;
  }

  /**
   * Advances ping ripple animations and prunes completed pings.
   * Returns true while any ping remains visible.
   */
  update(deltaMs: number): boolean {
    const dt = Math.max(0, deltaMs);
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i]!;
      p.elapsedMs += dt;
      if (p.elapsedMs >= p.durationMs) {
        this.pings.splice(i, 1);
      }
    }
    return this.pings.length > 0;
  }

  clear(): void {
    this.pings.length = 0;
  }
}

/**
 * PixiJS v8 Ping Beacon Renderer on Layer 14 (`interface`).
 */
export class PingLayerRenderer {
  public readonly view: Graphics;

  constructor() {
    this.view = new Graphics();
    this.view.label = 'delve-pings-layer';
  }

  render(pings: readonly ActivePing[], zoomIndependentScale: number): void {
    this.view.clear();
    if (pings.length === 0) return;

    const uiScale = clamp(zoomIndependentScale, 0.5, 2.5);

    for (const ping of pings) {
      const t = clamp(ping.elapsedMs / ping.durationMs, 0, 1);
      const eased = easeOutCubic(t);
      const fade = 1 - t;
      const color = parseHexColor(ping.color, 0xc9b07a);
      const maxR = (ping.style === 'alert' ? 95 : 75) * uiScale;
      const r1 = Math.max(4, maxR * eased);

      // Outer expanding ring
      this.view.circle(ping.x, ping.y, r1);
      this.view.stroke({ color, width: 3.5 * uiScale, alpha: fade * 0.95 });

      // Secondary trailing ring
      if (t > 0.18) {
        const t2 = clamp((t - 0.18) / 0.82, 0, 1);
        const r2 = Math.max(3, maxR * 0.72 * easeOutCubic(t2));
        this.view.circle(ping.x, ping.y, r2);
        this.view.stroke({ color, width: 2 * uiScale, alpha: (1 - t2) * 0.7 });
      }

      // Alert diamond or GM Pull crosshair
      if (ping.style === 'alert') {
        const d = 16 * uiScale * (1 - t * 0.35);
        this.view.poly(
          [ping.x, ping.y - d, ping.x + d, ping.y, ping.x, ping.y + d, ping.x - d, ping.y],
          true,
        );
        this.view.stroke({ color, width: 2.5 * uiScale, alpha: fade });
      } else if (ping.style === 'pull') {
        const arm = 22 * uiScale;
        this.view
          .moveTo(ping.x - arm, ping.y)
          .lineTo(ping.x + arm, ping.y)
          .moveTo(ping.x, ping.y - arm)
          .lineTo(ping.x, ping.y + arm);
        this.view.stroke({ color, width: 2.5 * uiScale, alpha: fade });
      }
    }
  }

  destroy(): void {
    this.view.destroy();
  }
}

export type PingPosition = Point;
