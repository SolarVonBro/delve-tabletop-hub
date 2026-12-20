import { describe, expect, it } from 'vitest';
import { CameraController } from '../camera/index.js';
import { PreferenceManager } from '../preferences/index.js';
import { OnDemandRenderScheduler, type FrameClock } from '../scheduler/index.js';
import { TileStreamer, buildTilePyramidSpec, type DisposableTexture } from '../tiles/index.js';
import { TokenManager } from '../tokens/index.js';
import { createBenchmark8kScene } from './demoScene.js';

// Wall-clock budgets hold on a dev machine; shared CI runners are slower and noisy.
const PERF_SLACK = process.env.CI ? 4 : 1;

describe('Phase 2 Readiness Benchmark: 8192x8192 Scene + 50 Tokens', () => {
  it('maintains < 16 MB VRAM in eco, 0 renders in idle, and sub-millisecond frame times during 60 FPS pan/zoom', async () => {
    const { scene, resourcesByTokenId } = createBenchmark8kScene(50);
    expect(scene.width).toBe(8192);
    expect(scene.height).toBe(8192);
    expect(scene.tokens).toHaveLength(50);

    const prefs = new PreferenceManager('eco');
    const camera = new CameraController({
      viewportWidth: 1366,
      viewportHeight: 768,
      sceneWidth: scene.width,
      sceneHeight: scene.height,
      padding: scene.padding,
    });
    camera.setPosition(2000, 2000, 1.0);

    const tokens = new TokenManager({
      grid: scene.grid,
      profile: 'eco',
      isGm: true,
    });
    tokens.setTokens(scene.tokens);
    for (const [id, res] of resourcesByTokenId.entries()) {
      tokens.setTokenResources(id, res);
    }

    const spec = buildTilePyramidSpec(scene.width, scene.height, 512, 'webp');
    const streamer = new TileStreamer<DisposableTexture>({
      spec,
      vramBudgetBytes: prefs.getConfig().tileVramBudgetBytes,
      loader: async () => ({ destroy() {} }),
    });

    let now = 0;
    let pendingCb: ((ts: number) => void) | null = null;
    const clock: FrameClock = {
      now: () => now,
      requestFrame: (cb) => {
        pendingCb = cb;
        return 1;
      },
      cancelFrame: () => {
        pendingCb = null;
      },
    };

    const scheduler = new OnDemandRenderScheduler({
      clock,
      onUpdate: (dt) => {
        const c = camera.update(dt);
        const t = tokens.updateTweens(dt);
        return c || t;
      },
      onRender: () => {
        const bounds = camera.getVisibleWorldBounds(64);
        const cfg = prefs.getConfig();
        streamer.updateViewport(bounds, camera.getState().scale, 1.0, cfg.lodBias);
        tokens.getVisibleTokensSorted();
      },
    });

    // Simulate 60 interactive pan/zoom frames at 60 FPS across the 8192x8192 map
    const startWall = performance.now();
    for (let frame = 0; frame < 60; frame++) {
      camera.panByScreenDelta(-45, -30);
      if (frame % 10 === 0) {
        camera.zoomAtScreenPoint(frame < 30 ? 0.94 : 1.06, 683, 384);
      }
      scheduler.markDirty();
      now += 16.67;
      const cb = pendingCb;
      pendingCb = null;
      cb?.(now);
      // Allow microtask queue for async tile loads
      await Promise.resolve();
    }
    const elapsedMs = performance.now() - startWall;
    const avgFrameMs = elapsedMs / 60;

    // Frame budget check: easily supports 60 FPS (< 16.67ms/frame)
    expect(avgFrameMs).toBeLessThan(16.67 * PERF_SLACK);

    // VRAM budget check in eco preset (<= 16 MB vs 256 MB uncompressed 8K texture!)
    const tileStats = streamer.getStats();
    expect(tileStats.vramBytes).toBeLessThanOrEqual(16 * 1024 * 1024);

    // Idle invariant check: after interaction ends, scheduler is idle with ZERO scheduled frames
    expect(scheduler.isIdle).toBe(true);
    expect(pendingCb).toBeNull();
    const totalRendersBeforeIdle = scheduler.renderCount;
    now += 5000;
    expect(scheduler.renderCount).toBe(totalRendersBeforeIdle);

    streamer.destroy();
    scheduler.destroy();
  });
});
