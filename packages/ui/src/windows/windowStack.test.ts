import { describe, expect, it } from 'vitest';
import {
  CASCADE_STEP,
  MIN_VISIBLE,
  TITLE_BAR_HEIGHT,
  WindowStack,
  clampRect,
  snapEdges,
  snapPosition,
} from './windowStack';

const AREA = { x: 0, y: 0, width: 1600, height: 900 };

function stack(extra: Partial<ConstructorParameters<typeof WindowStack>[0]> = {}) {
  return new WindowStack({ workArea: AREA, ...extra });
}

describe('WindowStack', () => {
  it('opens windows on top, cascades new ones and focuses an already open one', () => {
    const s = stack();
    const a = s.open({ id: 'a', title: 'A', width: 400, height: 300 });
    const b = s.open({ id: 'b', title: 'B', width: 400, height: 300 });
    expect(b.z).toBeGreaterThan(a.z);
    expect(b.x - a.x).toBe(CASCADE_STEP);
    expect(s.top()?.id).toBe('b');
    s.open({ id: 'a', title: 'A again' });
    expect(s.top()?.id).toBe('a');
    expect(s.get('a')?.title).toBe('A again');
    s.setTitle('b', 'B renamed');
    expect(s.get('b')?.title).toBe('B renamed');
    expect(s.top()?.id).toBe('a');
    expect(s.list().map((w) => w.id)).toEqual(['b', 'a']);
  });

  it('keeps z-indices compact however often windows are focused', () => {
    const s = stack();
    s.open({ id: 'a', title: 'A' });
    s.open({ id: 'b', title: 'B' });
    for (let i = 0; i < 1000; i++) s.focus(i % 2 ? 'a' : 'b');
    expect(Math.max(...s.list().map((w) => w.z))).toBe(101);
  });

  it('remembers bounds per kind of window and cascades siblings of the same kind', () => {
    const s = stack();
    s.open({ id: 'sheet:1', memoryKey: 'sheet', title: 'Hero' });
    s.move('sheet:1', 300, 120, { snap: false });
    s.resize('sheet:1', { x: 300, y: 120, width: 700, height: 640 }, undefined, { snap: false });
    s.commit('sheet:1');
    s.close('sheet:1');
    const again = s.open({ id: 'sheet:2', memoryKey: 'sheet', title: 'Villain' });
    expect([again.x, again.y, again.width, again.height]).toEqual([300, 120, 700, 640]);
    const third = s.open({ id: 'sheet:3', memoryKey: 'sheet', title: 'Third' });
    expect([third.x, third.y]).toEqual([300 + CASCADE_STEP, 120 + CASCADE_STEP]);
    const restored = new WindowStack({ workArea: AREA, memory: s.exportMemory() });
    expect(restored.open({ id: 'x', memoryKey: 'sheet', title: 'X' }).width).toBe(700);
  });

  it('does not drift away as siblings open and close', () => {
    const s = stack();
    const open = (n: number) => s.open({ id: `sheet:${n}`, memoryKey: 'sheet', title: 'Hero' });
    const first = open(0);
    s.exportMemory();
    const shifts = [1, 2, 3].map((n) => {
      const { x } = open(n);
      s.exportMemory();
      return x - first.x;
    });
    expect(shifts).toEqual([CASCADE_STEP, 2 * CASCADE_STEP, 3 * CASCADE_STEP]);
    for (const n of [0, 1, 2, 3]) s.close(`sheet:${n}`);
    expect(open(4)).toMatchObject({ x: first.x, y: first.y });

    // Left half behind the edge
    s.move('sheet:4', AREA.width - MIN_VISIBLE, 850, { snap: false });
    s.commit('sheet:4');
    s.close('sheet:4');
    const { x, y, width, height } = open(5);
    expect([x + width, y + height]).toEqual([AREA.width, AREA.height]);
  });

  it('does not resize a window that is as high as its content', () => {
    const s = stack();
    s.open({ id: 'attack', title: 'A', width: 520, height: 180, autoHeight: true });
    s.resize('attack', { x: 0, y: 0, width: 900, height: 600 });
    expect(s.get('attack')).toMatchObject({ autoHeight: true, resizable: false, width: 520 });
  });

  it('never lets a window leave the screen: the title bar stays reachable', () => {
    const s = stack();
    s.open({ id: 'a', title: 'A', width: 500, height: 400 });
    s.move('a', -5000, -5000, { snap: false });
    let w = s.get('a')!;
    expect(w.x).toBe(-500 + MIN_VISIBLE);
    expect(w.y).toBe(0);
    s.move('a', 99999, 99999, { snap: false });
    w = s.get('a')!;
    expect(w.x).toBe(AREA.width - MIN_VISIBLE);
    expect(w.y).toBe(AREA.height - TITLE_BAR_HEIGHT);
  });

  it('respects minimum sizes and keeps the opposite edge when shrinking from the left', () => {
    const s = stack();
    s.open({ id: 'a', title: 'A', x: 400, y: 100, width: 500, height: 400, minWidth: 300 });
    s.resize('a', { x: 700, y: 100, width: 200, height: 400 }, { left: true }, { snap: false });
    const w = s.get('a')!;
    expect(w.width).toBe(300);
    expect(w.x + w.width).toBe(900);
  });

  it('snaps to screen edges and neighbours, unless snapping is off', () => {
    const s = stack();
    s.open({ id: 'left', title: 'L', x: 100, y: 100, width: 400, height: 400 });
    s.open({ id: 'right', title: 'R', x: 900, y: 100, width: 400, height: 400 });
    s.move('right', 506, 104);
    expect(s.get('right')).toMatchObject({ x: 500, y: 100 });
    s.move('right', 506, 300, { snap: false });
    expect(s.get('right')).toMatchObject({ x: 506, y: 300 });
    s.move('right', 1600 - 400 - 7, 300);
    expect(s.get('right')!.x).toBe(1200);
  });

  it('collapses to the title bar and maximizes to the work area with restore', () => {
    const s = stack();
    s.open({ id: 'a', title: 'A', x: 50, y: 60, width: 500, height: 400 });
    s.toggleMinimize('a');
    expect(s.get('a')!.minimized).toBe(true);
    s.toggleMinimize('a');
    s.toggleMaximize('a');
    expect(s.get('a')).toMatchObject({ ...AREA, maximized: true });
    s.move('a', 10, 10);
    expect(s.get('a')!.x).toBe(0);
    s.toggleMaximize('a');
    expect(s.get('a')).toMatchObject({ x: 50, y: 60, width: 500, height: 400, maximized: false });
  });

  it('suspends the least recently focused heavy windows beyond the limit', () => {
    const s = stack({ heavyLimit: 2 });
    s.open({ id: 'h1', title: '1', heavy: true });
    s.open({ id: 'h2', title: '2', heavy: true });
    s.open({ id: 'light', title: 'L' });
    s.open({ id: 'h3', title: '3', heavy: true });
    expect(
      s
        .list()
        .filter((w) => w.suspended)
        .map((w) => w.id),
    ).toEqual(['h1']);
    s.focus('h1');
    expect(s.get('h2')!.suspended).toBe(true);
    expect(s.get('h1')!.suspended).toBe(false);
    s.toggleMinimize('h3');
    expect(s.get('h2')!.suspended).toBe(false);
    s.setHeavyLimit(1);
    expect(
      s
        .list()
        .filter((w) => w.heavy && !w.suspended)
        .map((w) => w.id),
    ).toEqual(['h1']);
  });

  it('re-clamps windows when the work area shrinks', () => {
    const s = stack();
    s.open({ id: 'a', title: 'A', x: 1400, y: 700, width: 500, height: 400 });
    s.setWorkArea({ x: 0, y: 48, width: 1000, height: 600 });
    const w = s.get('a')!;
    expect(w.x).toBeLessThanOrEqual(1000 - MIN_VISIBLE);
    expect(w.y).toBeLessThanOrEqual(48 + 600 - TITLE_BAR_HEIGHT);
    expect(w.height).toBeLessThanOrEqual(600);
  });

  it('notifies listeners and stays quiet when nothing changes', () => {
    const s = stack();
    let calls = 0;
    s.onChange(() => calls++);
    s.open({ id: 'a', title: 'A', x: 100, y: 100 });
    const before = calls;
    s.focus('a');
    s.move('a', 100, 100, { snap: false });
    expect(calls).toBe(before);
    s.close('a');
    expect(calls).toBe(before + 1);
    expect(s.close('a')).toBe(false);
  });
});

describe('geometry helpers', () => {
  it('clampRect limits size to the area', () => {
    expect(
      clampRect({ x: 0, y: 0, width: 5000, height: 5000 }, AREA, { width: 10, height: 10 }),
    ).toMatchObject({
      width: 1600,
      height: 900,
    });
  });

  it('snapPosition ignores far neighbours on the other axis', () => {
    const far = { x: 500, y: 700, width: 200, height: 100 };
    expect(snapPosition({ x: 705, y: 100, width: 200, height: 100 }, AREA, [far], 10).x).toBe(705);
  });

  it('snapEdges pulls the dragged edge onto a neighbour edge', () => {
    const r = snapEdges(
      { x: 100, y: 100, width: 395, height: 300 },
      { right: true },
      AREA,
      [{ x: 500, y: 0, width: 10, height: 10 }],
      10,
    );
    expect(r.width).toBe(400);
  });
});
