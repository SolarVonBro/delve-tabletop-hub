import { shallowRef, type ShallowRef } from 'vue';
import type { SceneDocument } from '@delve/shared';

export interface SceneHistoryEntry<T = SceneDocument> {
  label: string;
  before: T;
  after: T;
  coalesceKey?: string;
  timestamp: number;
}

export interface SceneHistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undoLabel: string | null;
  redoLabel: string | null;
}

const same = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

type Entry = { readonly id: string };
const isList = (value: unknown): value is Entry[] =>
  Array.isArray(value) && value.every((v) => typeof (v as Entry | null)?.id === 'string');

/** `current` with everything that differs between `from` and `to`; the rest of it stays as it is. */
export function applyChange<T extends object>(from: T, to: T, current: T): T {
  const out = { ...current } as Record<string, unknown>;
  const a = from as Record<string, unknown>;
  const b = to as Record<string, unknown>;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [was, becomes, now] = [a[key], b[key], out[key]];
    if (same(was, becomes)) continue;
    out[key] =
      isList(was) && isList(becomes) && isList(now) ? applyToList(was, becomes, now) : becomes;
  }
  return out as T;
}

function applyToList(from: Entry[], to: Entry[], current: Entry[]): Entry[] {
  const before = new Map(from.map((entry) => [entry.id, entry]));
  const after = new Map(to.map((entry) => [entry.id, entry]));
  const kept = current
    .filter(({ id }) => after.has(id) || !before.has(id))
    .map((entry) => {
      const [was, becomes] = [before.get(entry.id), after.get(entry.id)];
      return was && becomes && !same(was, becomes) ? applyChange(was, becomes, entry) : entry;
    });
  const present = new Set(kept.map(({ id }) => id));
  const place = new Map(to.map(({ id }, i) => [id, i]));
  return [...kept, ...to.filter(({ id }) => !before.has(id) && !present.has(id))].sort(
    (x, y) => (place.get(x.id) ?? to.length) - (place.get(y.id) ?? to.length),
  );
}

/**
 * Unified Scene Undo/Redo stack across all 9 layers and floating config windows.
 * Coalesces rapid live-edit updates (e.g. slider drags inside a config window)
 * sharing the same `coalesceKey` within `coalesceWindowMs` into a single Ctrl+Z step.
 */
export class SceneHistoryManager<T extends object = SceneDocument> {
  private readonly maxEntries: number;
  private readonly coalesceWindowMs: number;
  private baseline: T | null = null;
  private undoStack: SceneHistoryEntry<T>[] = [];
  private redoStack: SceneHistoryEntry<T>[] = [];

  public readonly state: ShallowRef<SceneHistoryState> = shallowRef({
    canUndo: false,
    canRedo: false,
    undoCount: 0,
    redoCount: 0,
    undoLabel: null,
    redoLabel: null,
  });

  constructor(options: { maxEntries?: number; coalesceWindowMs?: number } = {}) {
    this.maxEntries = options.maxEntries ?? 60;
    this.coalesceWindowMs = options.coalesceWindowMs ?? 600;
  }

  reset(initialScene: T | null): void {
    this.baseline = initialScene ? structuredClone(initialScene) : null;
    this.undoStack = [];
    this.redoStack = [];
    this.syncState();
  }

  getBaseline(): T | null {
    return this.baseline ? structuredClone(this.baseline) : null;
  }

  /**
   * Captures the transition from the previous committed baseline to `nextScene`.
   * Returns true if a history entry was recorded or coalesced.
   */
  commit(
    nextScene: T,
    label: string,
    options: { coalesceKey?: string; now?: number } = {},
  ): boolean {
    const after = structuredClone(nextScene);
    const now = options.now ?? Date.now();

    if (!this.baseline) {
      this.baseline = after;
      this.syncState();
      return false;
    }

    if (JSON.stringify(this.baseline) === JSON.stringify(after)) {
      return false;
    }

    const last = this.undoStack[this.undoStack.length - 1];
    if (
      options.coalesceKey &&
      last &&
      last.coalesceKey === options.coalesceKey &&
      now - last.timestamp <= this.coalesceWindowMs
    ) {
      last.after = after;
      last.label = label;
      last.timestamp = now;
      this.baseline = structuredClone(after);
      this.redoStack = [];
      this.syncState();
      return true;
    }

    this.undoStack.push({
      label,
      before: structuredClone(this.baseline),
      after: structuredClone(after),
      coalesceKey: options.coalesceKey,
      timestamp: now,
    });
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.baseline = after;
    this.syncState();
    return true;
  }

  /** The scene has changed from `before` to `after` by itself (a player's move): that is no step to undo. */
  absorb(after: T, before: T | null = this.baseline): void {
    if (this.baseline && before) this.baseline = applyChange(before, after, this.baseline);
  }

  /** Forgets the steps about nothing but this object: it was given up before it was anything. */
  forgetObject(list: keyof T, id: string): void {
    const rest = (scene: T): string =>
      JSON.stringify({
        ...scene,
        updatedAt: 0,
        [list]: (scene[list] as readonly Entry[]).filter((it) => it.id !== id),
      });
    this.undoStack = this.undoStack.filter(({ before, after }) => rest(before) !== rest(after));
    this.syncState();
  }

  /** Takes back what the last step changed in `current`; what others have done since stays. */
  undo(current?: T | null): { scene: T; label: string } | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    return this.step(entry.after, entry.before, current, entry.label);
  }

  redo(current?: T | null): { scene: T; label: string } | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    return this.step(entry.before, entry.after, current, entry.label);
  }

  private step(
    from: T,
    to: T,
    current: T | null | undefined,
    label: string,
  ): { scene: T; label: string } {
    const scene = structuredClone(applyChange(from, to, current ?? from));
    this.baseline = structuredClone(scene);
    this.syncState();
    return { scene, label };
  }

  private syncState(): void {
    const topUndo = this.undoStack[this.undoStack.length - 1];
    const topRedo = this.redoStack[this.redoStack.length - 1];
    this.state.value = {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      undoLabel: topUndo?.label ?? null,
      redoLabel: topRedo?.label ?? null,
    };
  }
}

const STEP_ACTIONS = [
  'add',
  'delete',
  'move',
  'rotate',
  'resize',
  'paste',
  'sort',
  'split',
  'toggle',
  'update',
  'door',
];
const STEP_OBJECTS = [
  'token',
  'tile',
  'drawing',
  'wall',
  'light',
  'darkness',
  'sound',
  'region',
  'note',
  'toggle',
  'lock',
];

/** What the canvas did (`move:wall`) in words; a label that is already text stays as it is. */
export function sceneStepLabel(
  reason: string,
  t: (key: string, values?: Record<string, string>) => string,
): string {
  const [, action = '', object = ''] =
    /^([a-z]+):([a-z]+?)(?:Hidden)?(?::.*)?$/i.exec(reason) ?? [];
  if (!action) return reason;
  if (!STEP_ACTIONS.includes(action) || !STEP_OBJECTS.includes(object))
    return t('game.history.canvasEdit');
  return t('game.history.step', {
    action: t(`game.history.action.${action}`),
    object: t(`game.history.object.${object}`),
  });
}
