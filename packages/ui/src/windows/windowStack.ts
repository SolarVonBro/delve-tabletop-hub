import type { Rect } from '../overlay/position';

export interface WindowSpec {
  id: string;
  title: string;
  icon?: string;
  /**
   * Windows of one kind share a remembered size and position ("sheet:character", "journal").
   * Defaults to the id.
   */
  memoryKey?: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  minWidth?: number;
  minHeight?: number;
  resizable?: boolean;
  /** As high as its content; `height` is only a guess for placing it. Such a window is not resized. */
  autoHeight?: boolean;
  /**
   * Expensive content (sheets, journals with images): only the `heavyLimit` most recently focused heavy
   * windows keep their content mounted; others show a light placeholder until focused.
   */
  heavy?: boolean;
}

export interface WindowState extends Rect {
  id: string;
  title: string;
  icon?: string;
  memoryKey: string;
  minWidth: number;
  minHeight: number;
  resizable: boolean;
  autoHeight: boolean;
  heavy: boolean;
  /** Collapsed to its title bar. */
  minimized: boolean;
  maximized: boolean;
  /** Bounds before maximizing. */
  restore: Rect | null;
  z: number;
  /** Content unmounted because of the heavy-window limit. */
  suspended: boolean;
}

export type WindowMemory = Record<string, Rect>;

export const TITLE_BAR_HEIGHT = 40;
/** Part of a window that always stays on screen so it can be grabbed back. */
export const MIN_VISIBLE = 96;
export const DEFAULT_SIZE = { width: 560, height: 480 };
export const CASCADE_STEP = 28;
export const Z_BASE = 100;

/** Minimum size of a window (clampRect takes sizes, not the window's current bounds). */
function minSize(win: WindowState): { width: number; height: number } {
  return { width: win.minWidth, height: win.minHeight };
}

/** A window opens in full sight, even if it was left half behind the edge or the screen is smaller now. */
function wholeInside(rect: Rect, area: Rect): Rect {
  const within = (at: number, size: number, from: number, length: number): number =>
    Math.max(from, Math.min(at, from + length - size));
  return {
    ...rect,
    x: within(rect.x, rect.width, area.x, area.width),
    y: within(rect.y, rect.height, area.y, area.height),
  };
}

export function clampRect(rect: Rect, area: Rect, min: { width: number; height: number }): Rect {
  const width = Math.round(Math.min(Math.max(rect.width, min.width), area.width));
  const height = Math.round(Math.min(Math.max(rect.height, min.height), area.height));
  const minX = area.x - width + MIN_VISIBLE;
  const maxX = area.x + area.width - MIN_VISIBLE;
  const minY = area.y;
  const maxY = area.y + area.height - TITLE_BAR_HEIGHT;
  return {
    x: Math.round(Math.min(Math.max(rect.x, minX), maxX)),
    y: Math.round(Math.min(Math.max(rect.y, minY), maxY)),
    width,
    height,
  };
}

function overlaps(a0: number, a1: number, b0: number, b1: number, slack: number): boolean {
  return a0 < b1 + slack && b0 < a1 + slack;
}

function nearest(value: number, candidates: number[], threshold: number): number | null {
  let best: number | null = null;
  let dist = threshold + 1;
  for (const c of candidates) {
    const d = Math.abs(value - c);
    if (d <= threshold && d < dist) {
      best = c;
      dist = d;
    }
  }
  return best;
}

/**
 * Snaps a moving window to the work-area edges and to edges of neighbouring windows: side by side
 * (my left to their right) and aligned (left to left). Only neighbours that overlap on the other axis
 * count, so far-away windows do not pull.
 */
export function snapPosition(
  rect: Rect,
  area: Rect,
  others: Rect[],
  threshold: number,
): { x: number; y: number } {
  const xs: number[] = [area.x, area.x + area.width - rect.width];
  const ys: number[] = [area.y, area.y + area.height - rect.height];
  for (const o of others) {
    if (overlaps(rect.y, rect.y + rect.height, o.y, o.y + o.height, threshold)) {
      xs.push(o.x + o.width, o.x - rect.width, o.x, o.x + o.width - rect.width);
    }
    if (overlaps(rect.x, rect.x + rect.width, o.x, o.x + o.width, threshold)) {
      ys.push(o.y + o.height, o.y - rect.height, o.y, o.y + o.height - rect.height);
    }
  }
  return {
    x: nearest(rect.x, xs, threshold) ?? rect.x,
    y: nearest(rect.y, ys, threshold) ?? rect.y,
  };
}

/** Snaps the moving edges of a window being resized (right/bottom edge, or left/top). */
export function snapEdges(
  rect: Rect,
  edges: { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean },
  area: Rect,
  others: Rect[],
  threshold: number,
): Rect {
  const vx = [area.x, area.x + area.width, ...others.flatMap((o) => [o.x, o.x + o.width])];
  const vy = [area.y, area.y + area.height, ...others.flatMap((o) => [o.y, o.y + o.height])];
  let { x, y, width, height } = rect;
  if (edges.right) {
    const r = nearest(x + width, vx, threshold);
    if (r !== null) width = r - x;
  }
  if (edges.left) {
    const l = nearest(x, vx, threshold);
    if (l !== null) {
      width += x - l;
      x = l;
    }
  }
  if (edges.bottom) {
    const b = nearest(y + height, vy, threshold);
    if (b !== null) height = b - y;
  }
  if (edges.top) {
    const t = nearest(y, vy, threshold);
    if (t !== null) {
      height += y - t;
      y = t;
    }
  }
  return { x, y, width, height };
}

/**
 * Framework-free state of floating windows: z-order, geometry, collapse/maximize, remembered bounds and
 * the heavy-window limit. The Vue layer (windows.ts) renders it.
 */
export class WindowStack {
  private readonly windows = new Map<string, WindowState>();
  /** Window ids from bottom to top. */
  private order: string[] = [];
  /** Heavy windows by recency of focus, most recent last. */
  private heavyRecency: string[] = [];
  private memory: WindowMemory;
  /** Where a window has opened, and the place it was shifted from to leave its siblings in sight. */
  private readonly opened = new Map<string, Rect & { from: { x: number; y: number } }>();
  private area: Rect;
  private heavyLimit: number;
  private readonly snapThreshold: number;
  private readonly listeners = new Set<() => void>();

  constructor(options: {
    workArea: Rect;
    heavyLimit?: number;
    snapThreshold?: number;
    memory?: WindowMemory;
  }) {
    this.area = { ...options.workArea };
    this.heavyLimit = Math.max(1, options.heavyLimit ?? 4);
    this.snapThreshold = options.snapThreshold ?? 10;
    this.memory = { ...(options.memory ?? {}) };
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get workArea(): Rect {
    return { ...this.area };
  }

  open(spec: WindowSpec): WindowState {
    const existing = this.windows.get(spec.id);
    if (existing) {
      existing.title = spec.title;
      if (spec.icon !== undefined) existing.icon = spec.icon;
      existing.minimized = false;
      this.raise(existing.id);
      this.emit();
      return existing;
    }
    const memoryKey = spec.memoryKey ?? spec.id;
    const min = { width: spec.minWidth ?? 280, height: spec.minHeight ?? 160 };
    const remembered = this.memory[memoryKey];
    const siblings = [...this.windows.values()].filter((w) => w.memoryKey === memoryKey).length;
    const shift = (siblings % 8) * CASCADE_STEP;
    let rect: Rect;
    if (remembered) {
      rect = {
        ...remembered,
        x: remembered.x + shift,
        y: remembered.y + shift,
      };
    } else {
      const width = spec.width ?? DEFAULT_SIZE.width;
      const height = spec.height ?? DEFAULT_SIZE.height;
      const cascade = (this.windows.size % 8) * CASCADE_STEP;
      rect = {
        x:
          spec.x ??
          this.area.x + Math.round((this.area.width - width) / 2) + cascade - 3 * CASCADE_STEP,
        y: spec.y ?? this.area.y + Math.round((this.area.height - height) / 3) + cascade,
        width,
        height,
      };
    }
    const state: WindowState = {
      ...wholeInside(clampRect(rect, this.area, min), this.area),
      id: spec.id,
      title: spec.title,
      icon: spec.icon,
      memoryKey,
      minWidth: min.width,
      minHeight: min.height,
      resizable: !spec.autoHeight && (spec.resizable ?? true),
      autoHeight: spec.autoHeight ?? false,
      heavy: spec.heavy ?? false,
      minimized: false,
      maximized: false,
      restore: null,
      z: 0,
      suspended: false,
    };
    this.windows.set(state.id, state);
    const { x, y, width, height } = state;
    this.opened.set(state.id, { x, y, width, height, from: remembered ?? { x, y } });
    this.raise(state.id);
    this.emit();
    return state;
  }

  close(id: string): boolean {
    const win = this.windows.get(id);
    if (!win) return false;
    this.remember(win);
    this.windows.delete(id);
    this.opened.delete(id);
    this.order = this.order.filter((x) => x !== id);
    this.heavyRecency = this.heavyRecency.filter((x) => x !== id);
    this.applyOrder();
    this.emit();
    return true;
  }

  focus(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    const wasTop = this.order[this.order.length - 1] === id;
    const wasSuspended = win.suspended;
    this.raise(id);
    if (!wasTop || wasSuspended) this.emit();
  }

  setTitle(id: string, title: string): void {
    const win = this.windows.get(id);
    if (!win || win.title === title) return;
    win.title = title;
    this.emit();
  }

  /** Moves the top-left corner. Snapping is skipped with `snap: false` (Alt while dragging). */
  move(id: string, x: number, y: number, options: { snap?: boolean } = {}): void {
    const win = this.windows.get(id);
    if (!win || win.maximized) return;
    let next = { x, y };
    if (options.snap !== false) {
      next = snapPosition(
        { ...win, x, y, height: win.minimized ? TITLE_BAR_HEIGHT : win.height },
        this.area,
        this.neighbours(id),
        this.snapThreshold,
      );
    }
    const r = clampRect({ ...win, ...next }, this.area, minSize(win));
    if (r.x === win.x && r.y === win.y) return;
    win.x = r.x;
    win.y = r.y;
    this.emit();
  }

  /** Sets new bounds while dragging a resize handle; `edges` says which edges move (for snapping). */
  resize(
    id: string,
    rect: Rect,
    edges: { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean } = {
      right: true,
      bottom: true,
    },
    options: { snap?: boolean } = {},
  ): void {
    const win = this.windows.get(id);
    if (!win || !win.resizable || win.maximized || win.minimized) return;
    let next = rect;
    if (options.snap !== false)
      next = snapEdges(rect, edges, this.area, this.neighbours(id), this.snapThreshold);
    // Keep the opposite edge fixed when the min size stops a left/top drag.
    if (edges.left && next.width < win.minWidth)
      next = { ...next, x: next.x + next.width - win.minWidth, width: win.minWidth };
    if (edges.top && next.height < win.minHeight)
      next = { ...next, y: next.y + next.height - win.minHeight, height: win.minHeight };
    const r = clampRect(next, this.area, minSize(win));
    if (r.x === win.x && r.y === win.y && r.width === win.width && r.height === win.height) return;
    Object.assign(win, r);
    this.emit();
  }

  /** End of a drag or resize: the bounds become the remembered ones for this kind of window. */
  commit(id: string): void {
    const win = this.windows.get(id);
    if (win) this.remember(win);
  }

  toggleMinimize(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.minimized = !win.minimized;
    if (!win.minimized) this.raise(id);
    else this.updateSuspension();
    this.emit();
  }

  toggleMaximize(id: string): void {
    const win = this.windows.get(id);
    if (!win || !win.resizable) return;
    if (win.maximized) {
      const r = clampRect(win.restore ?? win, this.area, minSize(win));
      Object.assign(win, r);
      win.restore = null;
      win.maximized = false;
    } else {
      win.restore = { x: win.x, y: win.y, width: win.width, height: win.height };
      Object.assign(win, this.area);
      win.maximized = true;
      win.minimized = false;
    }
    this.raise(id);
    this.emit();
  }

  /** The app's free area changed (window resize, sidebar collapsed): keep every window reachable. */
  setWorkArea(area: Rect): void {
    this.area = { ...area };
    for (const win of this.windows.values()) {
      if (win.maximized) Object.assign(win, this.area);
      else Object.assign(win, clampRect(win, this.area, minSize(win)));
    }
    this.emit();
  }

  setHeavyLimit(limit: number): void {
    this.heavyLimit = Math.max(1, Math.round(limit));
    this.updateSuspension();
    this.emit();
  }

  get(id: string): WindowState | undefined {
    return this.windows.get(id);
  }

  has(id: string): boolean {
    return this.windows.has(id);
  }

  /** Windows from bottom to top. */
  list(): WindowState[] {
    return this.order.map((id) => this.windows.get(id)!);
  }

  /** The window that has focus (topmost). */
  top(): WindowState | null {
    const id = this.order[this.order.length - 1];
    return id ? this.windows.get(id)! : null;
  }

  exportMemory(): WindowMemory {
    for (const win of this.windows.values()) this.remember(win);
    return structuredClone(this.memory);
  }

  /** Forgets every remembered position and size (open windows keep theirs until closed). */
  forgetLayouts(): void {
    this.memory = {};
    this.emit();
  }

  getHeavyLimit(): number {
    return this.heavyLimit;
  }

  private neighbours(id: string): Rect[] {
    const out: Rect[] = [];
    for (const w of this.windows.values()) {
      if (w.id === id || w.maximized) continue;
      out.push({
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.minimized ? TITLE_BAR_HEIGHT : w.height,
      });
    }
    return out;
  }

  private remember(win: WindowState): void {
    const r = win.maximized && win.restore ? win.restore : win;
    const at = this.opened.get(win.id);
    const isInPlace = at?.x === r.x && at.y === r.y;
    const isSameSize = at?.width === r.width && at.height === r.height;
    // Only what the user has done to a window is remembered: the shift from its siblings would add up
    if (isInPlace && isSameSize && this.memory[win.memoryKey]) return;
    const { x, y } = isInPlace ? at.from : r;
    this.memory[win.memoryKey] = { x, y, width: r.width, height: r.height };
  }

  private raise(id: string): void {
    this.order = [...this.order.filter((x) => x !== id), id];
    const win = this.windows.get(id);
    if (win?.heavy) this.heavyRecency = [...this.heavyRecency.filter((x) => x !== id), id];
    this.applyOrder();
    this.updateSuspension();
  }

  private applyOrder(): void {
    this.order.forEach((id, i) => {
      this.windows.get(id)!.z = Z_BASE + i;
    });
  }

  private updateSuspension(): void {
    const live = this.heavyRecency.filter((id) => !this.windows.get(id)?.minimized);
    const keep = new Set(live.slice(-this.heavyLimit));
    for (const id of this.heavyRecency) {
      const win = this.windows.get(id);
      if (win) win.suspended = !keep.has(id);
    }
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}
