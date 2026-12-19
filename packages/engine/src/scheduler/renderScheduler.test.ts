import { describe, expect, it, vi } from 'vitest';
import { OnDemandRenderScheduler, type FrameClock } from './index.js';

function createManualClock() {
  let now = 1000;
  let nextHandle = 1;
  const scheduled = new Map<number, (ts: number) => void>();

  const clock: FrameClock = {
    now: () => now,
    requestFrame: (cb) => {
      const id = nextHandle++;
      scheduled.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      scheduled.delete(id);
    },
  };

  return {
    clock,
    pendingCount: () => scheduled.size,
    advance: (ms: number) => {
      now += ms;
      const batch = Array.from(scheduled.entries());
      scheduled.clear();
      for (const [, cb] of batch) {
        cb(now);
      }
    },
  };
}

describe('OnDemandRenderScheduler (Zero Idle GPU Loop)', () => {
  it('executes zero renders when idle and coalesces multiple dirty marks into 1 render', () => {
    const manual = createManualClock();
    const onRender = vi.fn();

    const scheduler = new OnDemandRenderScheduler({
      clock: manual.clock,
      onRender,
    });

    expect(scheduler.isIdle).toBe(true);
    expect(manual.pendingCount()).toBe(0);
    manual.advance(1000);
    expect(onRender).toHaveBeenCalledTimes(0);

    // 25 dirty marks in the same frame coalesce to 1 render
    for (let i = 0; i < 25; i++) {
      scheduler.markDirty();
    }
    expect(manual.pendingCount()).toBe(1);
    manual.advance(16);
    expect(onRender).toHaveBeenCalledTimes(1);

    // Immediately returns to idle with 0 scheduled rAFs
    expect(scheduler.isIdle).toBe(true);
    expect(manual.pendingCount()).toBe(0);

    // Advancing 5 full seconds while idle performs 0 additional renders
    for (let i = 0; i < 300; i++) {
      manual.advance(16);
    }
    expect(onRender).toHaveBeenCalledTimes(1);
    expect(scheduler.getDiagnostics().fps).toBe(0);
    expect(scheduler.getDiagnostics().isIdle).toBe(true);
  });

  it('ticks continuously only while animation leases are held and respects FPS cap', () => {
    const manual = createManualClock();
    const onRender = vi.fn();
    const diagEvents: boolean[] = [];

    const scheduler = new OnDemandRenderScheduler({
      clock: manual.clock,
      onRender,
      maxContinuousFps: 30, // ~33.3ms between frames
      onDiagnostics: (d) => diagEvents.push(d.isIdle),
      getExternalStats: () => ({
        rendererType: 'webgpu',
        profile: 'balanced',
        vramBytes: 12 * 1024 * 1024,
        vramBudgetBytes: 64 * 1024 * 1024,
        visibleTiles: 12,
        cachedTiles: 20,
        drawCalls: 25,
        tokenCount: 50,
      }),
    });

    const release = scheduler.acquireLease('token-tweens');
    expect(scheduler.isIdle).toBe(false);

    // Simulate 10 ticks at 16.67ms (166ms total) -> capped at 30fps (~5 renders, not 10)
    for (let i = 0; i < 10; i++) {
      manual.advance(16.67);
    }
    expect(onRender.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(onRender.mock.calls.length).toBeLessThanOrEqual(6);

    const activeDiag = scheduler.getDiagnostics();
    expect(activeDiag.isIdle).toBe(false);
    expect(activeDiag.rendererType).toBe('webgpu');
    expect(activeDiag.tokenCount).toBe(50);

    // Release lease -> stops loop cleanly
    release();
    expect(scheduler.isIdle).toBe(true);
    expect(manual.pendingCount()).toBe(0);
    const rendersAtRelease = onRender.mock.calls.length;
    manual.advance(500);
    expect(onRender.mock.calls.length).toBe(rendersAtRelease);
    expect(diagEvents[diagEvents.length - 1]).toBe(true);

    scheduler.destroy();
  });
});
