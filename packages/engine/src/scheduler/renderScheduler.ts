import type { PerformanceProfile } from '@delve/shared';

export interface FrameClock {
  now(): number;
  requestFrame(cb: (timestamp: number) => void): number;
  cancelFrame(handle: number): void;
}

const defaultBrowserClock: FrameClock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  requestFrame: (cb) => {
    if (typeof requestAnimationFrame === 'function') {
      return requestAnimationFrame(cb);
    }
    return setTimeout(() => cb(Date.now()), 16) as unknown as number;
  },
  cancelFrame: (handle) => {
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(handle);
    } else {
      clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
    }
  },
};

export interface RenderDiagnostics {
  fps: number;
  isIdle: boolean;
  rendersPerSecond: number;
  totalRenders: number;
  lastFrameDurationMs: number;
  activeLeases: number;
  rendererType: 'webgpu' | 'webgl' | 'headless';
  profile: PerformanceProfile;
  resolution: number;
  vramBytes: number;
  vramBudgetBytes: number;
  visibleTiles: number;
  cachedTiles: number;
  drawCalls: number;
  tokenCount: number;
  selectedTokenCount: number;
  targetedTokenCount: number;
  wallCount: number;
  lightCount: number;
  visibilityComputeMs: number;
  fogExploredPct: number;
}

export type DiagnosticsSource = Partial<
  Pick<
    RenderDiagnostics,
    | 'rendererType'
    | 'profile'
    | 'resolution'
    | 'vramBytes'
    | 'vramBudgetBytes'
    | 'visibleTiles'
    | 'cachedTiles'
    | 'drawCalls'
    | 'tokenCount'
    | 'selectedTokenCount'
    | 'targetedTokenCount'
    | 'wallCount'
    | 'lightCount'
    | 'visibilityComputeMs'
    | 'fogExploredPct'
  >
>;

export type FrameUpdateCallback = (deltaMs: number, nowMs: number) => boolean | void;

export interface OnDemandRenderSchedulerOptions {
  clock?: FrameClock;
  /** Render callback invoked ONLY when canvas is dirty or an active animation lease requests a frame. */
  onRender: () => void;
  /** Optional update step executed before render (e.g. camera flyTo, token tweens). Return true to stay active. */
  onUpdate?: FrameUpdateCallback;
  /** Optional max FPS cap for continuous animation leases (0 = uncapped rAF). */
  maxContinuousFps?: number;
  /** Optional provider of external diagnostics metrics (VRAM, tiles, draw calls). */
  getExternalStats?: () => DiagnosticsSource;
  /** Optional diagnostics callback throttled to ~4 Hz when active and once on idle transition. */
  onDiagnostics?: (stats: RenderDiagnostics) => void;
}

/**
 * Core performance invariant scheduler:
 * - ZERO rAF ticks and ZERO GPU renders when idle (< 2% CPU/GPU).
 * - Renders strictly when `markDirty()` is called or while an explicit animation lease is held
 *   (active camera flyTo, token movement tween, drag interaction, or enabled video playback).
 */
export class OnDemandRenderScheduler {
  private readonly clock: FrameClock;
  private readonly onRender: () => void;
  private readonly onUpdate?: FrameUpdateCallback;
  private readonly getExternalStats?: () => DiagnosticsSource;
  private readonly onDiagnostics?: (stats: RenderDiagnostics) => void;

  private maxContinuousFps: number;
  private dirty = false;
  private rafHandle: number | null = null;
  private lastTickMs: number | null = null;
  private lastContinuousRenderMs = 0;
  private destroyed = false;
  private frameWasDirty = true;

  private readonly leases = new Set<string>();
  private renderTimestamps: number[] = [];
  private totalRenders = 0;
  private lastFrameDurationMs = 0;
  private lastDiagnosticsEmitMs = 0;

  constructor(options: OnDemandRenderSchedulerOptions) {
    this.clock = options.clock ?? defaultBrowserClock;
    this.onRender = options.onRender;
    this.onUpdate = options.onUpdate;
    this.maxContinuousFps = options.maxContinuousFps ?? 0;
    this.getExternalStats = options.getExternalStats;
    this.onDiagnostics = options.onDiagnostics;
  }

  get isIdle(): boolean {
    return !this.dirty && this.leases.size === 0 && this.rafHandle === null;
  }

  /**
   * During `onRender`: whether something asked for this frame with `markDirty`. False when the frame exists
   * only because a lease or `onUpdate` keeps an animation running.
   */
  get isDirtyFrame(): boolean {
    return this.frameWasDirty;
  }

  get activeLeaseCount(): number {
    return this.leases.size;
  }

  get renderCount(): number {
    return this.totalRenders;
  }

  setMaxContinuousFps(fps: number): void {
    this.maxContinuousFps = Math.max(0, fps);
  }

  /**
   * Requests a single on-demand render on the next animation frame.
   * Multiple calls in the same frame coalesce into exactly 1 render.
   */
  markDirty(): void {
    if (this.destroyed) return;
    this.dirty = true;
    this.ensureScheduled();
  }

  /**
   * Acquires a named animation lease (e.g., 'camera-fly', 'token-tween', 'video-tokens').
   * While at least one lease is active, the scheduler ticks frames; releasing the last lease
   * immediately stops rAF after the final dirty render so idle GPU usage returns to 0%.
   */
  acquireLease(leaseId: string): () => void {
    if (this.destroyed) return () => {};
    this.leases.add(leaseId);
    this.dirty = true;
    this.ensureScheduled();
    return () => {
      this.releaseLease(leaseId);
    };
  }

  releaseLease(leaseId: string): void {
    if (!this.leases.delete(leaseId)) return;
    if (this.leases.size === 0 && !this.dirty) {
      this.cancelScheduled();
      this.emitDiagnostics(this.clock.now(), true);
    }
  }

  hasLease(leaseId: string): boolean {
    return this.leases.has(leaseId);
  }

  getDiagnostics(nowMs: number = this.clock.now()): RenderDiagnostics {
    this.pruneTimestamps(nowMs);
    const rendersPerSecond = this.renderTimestamps.length;
    const ext = this.getExternalStats?.() ?? {};
    return {
      fps: this.isIdle ? 0 : rendersPerSecond,
      isIdle: this.isIdle,
      rendersPerSecond,
      totalRenders: this.totalRenders,
      lastFrameDurationMs: this.lastFrameDurationMs,
      activeLeases: this.leases.size,
      rendererType: ext.rendererType ?? 'headless',
      profile: ext.profile ?? 'balanced',
      resolution: ext.resolution ?? 1,
      vramBytes: ext.vramBytes ?? 0,
      vramBudgetBytes: ext.vramBudgetBytes ?? 0,
      visibleTiles: ext.visibleTiles ?? 0,
      cachedTiles: ext.cachedTiles ?? 0,
      drawCalls: ext.drawCalls ?? 0,
      tokenCount: ext.tokenCount ?? 0,
      selectedTokenCount: ext.selectedTokenCount ?? 0,
      targetedTokenCount: ext.targetedTokenCount ?? 0,
      wallCount: ext.wallCount ?? 0,
      lightCount: ext.lightCount ?? 0,
      visibilityComputeMs: ext.visibilityComputeMs ?? 0,
      fogExploredPct: ext.fogExploredPct ?? 0,
    };
  }

  /**
   * Executes one immediate synchronous render if dirty (useful for headless tests or screenshot capture).
   */
  flushNow(): boolean {
    if (this.destroyed) return false;
    this.cancelScheduled();
    if (!this.dirty && this.leases.size === 0) return false;
    this.executeFrame(this.clock.now());
    return true;
  }

  destroy(): void {
    this.destroyed = true;
    this.leases.clear();
    this.dirty = false;
    this.cancelScheduled();
  }

  private ensureScheduled(): void {
    if (this.rafHandle !== null || this.destroyed) return;
    this.rafHandle = this.clock.requestFrame((ts) => {
      this.rafHandle = null;
      if (this.destroyed) return;
      this.executeFrame(ts);
    });
  }

  private cancelScheduled(): void {
    if (this.rafHandle !== null) {
      this.clock.cancelFrame(this.rafHandle);
      this.rafHandle = null;
    }
    this.lastTickMs = null;
  }

  private executeFrame(nowMs: number): void {
    const deltaMs =
      this.lastTickMs === null ? 16.67 : Math.max(0, Math.min(250, nowMs - this.lastTickMs));
    this.lastTickMs = nowMs;

    let updateRequestedMore = false;
    if (this.onUpdate) {
      updateRequestedMore = this.onUpdate(deltaMs, nowMs) === true;
    }

    const minIntervalMs = this.maxContinuousFps > 0 ? 1000 / this.maxContinuousFps : 0;
    const canContinuousRender =
      this.leases.size > 0 &&
      (minIntervalMs === 0 || nowMs - this.lastContinuousRenderMs >= minIntervalMs - 0.5);

    const shouldRender = this.dirty || updateRequestedMore || canContinuousRender;

    if (shouldRender) {
      const start = this.clock.now();
      this.frameWasDirty = this.dirty;
      this.dirty = false;
      this.onRender();
      const end = this.clock.now();
      this.lastFrameDurationMs = Math.max(0, end - start);
      this.totalRenders += 1;
      this.lastContinuousRenderMs = nowMs;
      this.renderTimestamps.push(nowMs);
      this.pruneTimestamps(nowMs);
    }

    const keepRunning = this.dirty || updateRequestedMore || this.leases.size > 0;
    if (keepRunning) {
      this.ensureScheduled();
      this.emitDiagnostics(nowMs, false);
    } else {
      // Transition cleanly to idle — zero rAF loop!
      this.lastTickMs = null;
      this.emitDiagnostics(nowMs, true);
    }
  }

  private pruneTimestamps(nowMs: number): void {
    const cutoff = nowMs - 1000;
    while (this.renderTimestamps.length > 0 && this.renderTimestamps[0]! < cutoff) {
      this.renderTimestamps.shift();
    }
  }

  private emitDiagnostics(nowMs: number, force: boolean): void {
    if (!this.onDiagnostics) return;
    if (!force && nowMs - this.lastDiagnosticsEmitMs < 250) return;
    this.lastDiagnosticsEmitMs = nowMs;
    this.onDiagnostics(this.getDiagnostics(nowMs));
  }
}
