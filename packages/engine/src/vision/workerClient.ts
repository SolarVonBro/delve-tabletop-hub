import type { WallDocument } from '@delve/shared';
import type { Point } from '../math/index.js';
import {
  VisibilityEngine,
  type ComputedLightPolygon,
  type LightSourceInput,
  type VisibilityPolygonRequest,
  type VisibilityPolygonResult,
} from './visibilityPolygon.js';
import type { VisibilityWorkerRequest, VisibilityWorkerResponse } from './workerProtocol.js';

export interface VisibilityWorkerClientOptions {
  /** Force in-process execution (for Node/Vitest or environments without Web Worker). */
  forceInline?: boolean;
  /** Optional custom Worker factory (defaults to Vite-compatible module Worker). */
  workerFactory?: () => Worker;
}

interface PendingCall {
  resolve: (res: VisibilityWorkerResponse) => void;
  reject: (err: Error) => void;
}

/**
 * Off-main-thread Web Worker client for BVH spatial indexing, Sweep-Line Visibility Polygons,
 * static light caching, and wall collision checks.
 * Automatically falls back to synchronous/microtask inline VisibilityEngine in Node/Vitest.
 */
export class VisibilityWorkerClient {
  private worker: Worker | null = null;
  private inlineEngine: VisibilityEngine | null = null;
  private nextRequestId = 1;
  private readonly pending = new Map<number, PendingCall>();
  private lastComputeMs = 0;

  constructor(options: VisibilityWorkerClientOptions = {}) {
    const canSpawnWorker =
      !options.forceInline && typeof Worker !== 'undefined' && typeof window !== 'undefined';

    if (canSpawnWorker) {
      try {
        this.worker = options.workerFactory
          ? options.workerFactory()
          : new Worker(new URL('./visibility.worker.js', import.meta.url), {
              type: 'module',
            });
        this.worker.onmessage = (ev: MessageEvent<VisibilityWorkerResponse>) => {
          const msg = ev.data;
          const call = this.pending.get(msg.id);
          if (!call) return;
          this.pending.delete(msg.id);
          if (msg.type === 'error') {
            call.reject(new Error(msg.message));
          } else {
            call.resolve(msg);
          }
        };
        this.worker.onerror = (ev) => {
          // Gracefully fall back to inline engine if worker fails to load
          this.worker?.terminate();
          this.worker = null;
          this.inlineEngine = new VisibilityEngine();
          for (const call of this.pending.values()) {
            call.reject(new Error(`Visibility worker error: ${ev.message}`));
          }
          this.pending.clear();
        };
      } catch {
        this.inlineEngine = new VisibilityEngine();
      }
    } else {
      this.inlineEngine = new VisibilityEngine();
    }
  }

  get isUsingWorker(): boolean {
    return this.worker !== null;
  }

  get lastComputeTimeMs(): number {
    return this.lastComputeMs;
  }

  async syncWalls(walls: readonly WallDocument[], unitPx = 1): Promise<number> {
    if (this.inlineEngine) {
      this.inlineEngine.syncWalls(walls, unitPx);
      return this.inlineEngine.wallCount;
    }
    const res = await this.send({
      id: this.nextRequestId++,
      type: 'syncWalls',
      walls: walls.map((w) => structuredClone(w)),
      unitPx,
    });
    return res.type === 'syncWalls:ok' ? res.wallCount : 0;
  }

  async patchWalls(
    upserts: readonly WallDocument[],
    removedIds: readonly string[] = [],
  ): Promise<string[]> {
    if (this.inlineEngine) {
      return this.inlineEngine.patchWalls(upserts, removedIds).invalidatedLightIds;
    }
    const res = await this.send({
      id: this.nextRequestId++,
      type: 'patchWalls',
      upserts: upserts.map((w) => structuredClone(w)),
      removedIds: [...removedIds],
    });
    return res.type === 'patchWalls:ok' ? res.invalidatedLightIds : [];
  }

  async computeLights(
    lights: readonly LightSourceInput[],
  ): Promise<{ polygons: ComputedLightPolygon[]; computeTimeMs: number }> {
    if (this.inlineEngine) {
      const res = this.inlineEngine.computeLightPolygons(lights);
      this.lastComputeMs = res.computeTimeMs;
      return res;
    }
    const res = await this.send({
      id: this.nextRequestId++,
      type: 'computeLights',
      lights: [...lights],
    });
    if (res.type === 'computeLights:ok') {
      this.lastComputeMs = res.computeTimeMs;
      return { polygons: res.polygons, computeTimeMs: res.computeTimeMs };
    }
    return { polygons: [], computeTimeMs: 0 };
  }

  async computeVisionBatch(
    requests: ReadonlyArray<{ tokenId: string; request: VisibilityPolygonRequest }>,
  ): Promise<{
    results: Array<{ tokenId: string; result: VisibilityPolygonResult }>;
    computeTimeMs: number;
  }> {
    if (this.inlineEngine) {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const results = requests.map((item) => ({
        tokenId: item.tokenId,
        result: this.inlineEngine!.computeVision(item.request, item.tokenId),
      }));
      const computeTimeMs =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      this.lastComputeMs = computeTimeMs;
      return { results, computeTimeMs };
    }
    const res = await this.send({
      id: this.nextRequestId++,
      type: 'computeVisionBatch',
      requests: [...requests],
    });
    if (res.type === 'computeVisionBatch:ok') {
      this.lastComputeMs = res.computeTimeMs;
      return { results: res.results, computeTimeMs: res.computeTimeMs };
    }
    return { results: [], computeTimeMs: 0 };
  }

  async checkMovement(
    from: Point,
    to: Point,
    elevation = 0,
  ): Promise<{ blocked: boolean; resolvedPoint: Point; hitWallId: string | null }> {
    if (this.inlineEngine) {
      return this.inlineEngine.checkMovement(from, to, elevation);
    }
    const res = await this.send({
      id: this.nextRequestId++,
      type: 'checkMovement',
      from,
      to,
      elevation,
    });
    if (res.type === 'checkMovement:ok') {
      return {
        blocked: res.blocked,
        resolvedPoint: res.resolvedPoint,
        hitWallId: res.hitWallId,
      };
    }
    return { blocked: false, resolvedPoint: to, hitWallId: null };
  }

  destroy(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    // The canvas is gone: nobody waits for the answers, so the calls are dropped, not failed
    this.pending.clear();
    this.inlineEngine = null;
  }

  private send(req: VisibilityWorkerRequest): Promise<VisibilityWorkerResponse> {
    return new Promise((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Worker is not available'));
        return;
      }
      this.pending.set(req.id, { resolve, reject });
      this.worker.postMessage(req);
    });
  }
}
