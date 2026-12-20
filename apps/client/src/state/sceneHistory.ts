import { shallowRef, type ShallowRef } from 'vue';
import type { SceneDocument } from '@delve/shared';

export interface SceneHistoryEntry {
  label: string;
  before: SceneDocument;
  after: SceneDocument;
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

/**
 * Unified Scene Undo/Redo stack across all 9 layers and floating config windows.
 * Coalesces rapid live-edit updates (e.g. slider drags inside a config window)
 * sharing the same `coalesceKey` within `coalesceWindowMs` into a single Ctrl+Z step.
 */
export class SceneHistoryManager {
  private readonly maxEntries: number;
  private readonly coalesceWindowMs: number;
  private baseline: SceneDocument | null = null;
  private undoStack: SceneHistoryEntry[] = [];
  private redoStack: SceneHistoryEntry[] = [];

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

  reset(initialScene: SceneDocument | null): void {
    this.baseline = initialScene ? structuredClone(initialScene) : null;
    this.undoStack = [];
    this.redoStack = [];
    this.syncState();
  }

  getBaseline(): SceneDocument | null {
    return this.baseline ? structuredClone(this.baseline) : null;
  }

  /**
   * Captures the transition from the previous committed baseline to `nextScene`.
   * Returns true if a history entry was recorded or coalesced.
   */
  commit(
    nextScene: SceneDocument,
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

  undo(): { scene: SceneDocument; label: string } | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    this.baseline = structuredClone(entry.before);
    this.syncState();
    return { scene: structuredClone(entry.before), label: entry.label };
  }

  redo(): { scene: SceneDocument; label: string } | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    this.baseline = structuredClone(entry.after);
    this.syncState();
    return { scene: structuredClone(entry.after), label: entry.label };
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
