import { generateId } from '../ids/index.js';
import type { EventBus } from '../events/index.js';

export interface HistoryCommand {
  id?: string;
  label: string;
  undo: () => void | Promise<void>;
  redo: () => void | Promise<void>;
  meta?: Record<string, unknown>;
}

export interface RecordedHistoryEntry {
  id: string;
  scope: string;
  label: string;
  timestamp: number;
  undo: () => void | Promise<void>;
  redo: () => void | Promise<void>;
  meta?: Record<string, unknown>;
}

export interface HistoryChangedEvent {
  scope: string;
  action: 'push' | 'undo' | 'redo' | 'clear' | 'commit' | 'rollback';
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  entryLabel?: string;
}

export type HistoryEventMap = {
  'history:changed': HistoryChangedEvent;
};

interface ScopeStack {
  undoStack: RecordedHistoryEntry[];
  redoStack: RecordedHistoryEntry[];
  activeTransaction: {
    label: string;
    commands: RecordedHistoryEntry[];
  } | null;
}

export interface HistoryManagerOptions {
  maxEntriesPerScope?: number;
  eventBus?: EventBus<HistoryEventMap>;
}

export function sceneHistoryScope(sceneId: string): string {
  return `scene:${sceneId}`;
}

export function documentHistoryScope(documentType: string, documentId: string): string {
  return `doc:${documentType}:${documentId}`;
}

/**
 * Multi-scope Undo/Redo manager supporting independent per-scene and document-level stacks,
 * atomic transactions (e.g., multi-token drag or wall chain draw = 1 undo step),
 * and bounded memory per scope.
 */
export class HistoryManager {
  private readonly stacks = new Map<string, ScopeStack>();
  private readonly maxEntriesPerScope: number;
  private readonly eventBus?: EventBus<HistoryEventMap>;

  constructor(options: HistoryManagerOptions = {}) {
    this.maxEntriesPerScope = options.maxEntriesPerScope ?? 100;
    this.eventBus = options.eventBus;
  }

  private getOrCreateStack(scope: string): ScopeStack {
    let stack = this.stacks.get(scope);
    if (!stack) {
      stack = { undoStack: [], redoStack: [], activeTransaction: null };
      this.stacks.set(scope, stack);
    }
    return stack;
  }

  /**
   * Executes a command's `redo` action and records it on the scope's undo stack.
   */
  async execute(scope: string, command: HistoryCommand): Promise<RecordedHistoryEntry> {
    await command.redo();
    return this.record(scope, command);
  }

  /**
   * Records an already-applied action on the scope's undo stack (or into an active transaction).
   */
  record(scope: string, command: HistoryCommand): RecordedHistoryEntry {
    const stack = this.getOrCreateStack(scope);
    const entry: RecordedHistoryEntry = {
      id: command.id ?? generateId(),
      scope,
      label: command.label,
      timestamp: Date.now(),
      undo: command.undo,
      redo: command.redo,
      meta: command.meta,
    };

    if (stack.activeTransaction) {
      stack.activeTransaction.commands.push(entry);
      return entry;
    }

    this.pushToUndoStack(stack, entry);
    this.emitChange(scope, 'push', entry.label);
    return entry;
  }

  beginTransaction(scope: string, label: string): void {
    const stack = this.getOrCreateStack(scope);
    if (stack.activeTransaction) {
      throw new Error(`A history transaction is already active for scope "${scope}"`);
    }
    stack.activeTransaction = { label, commands: [] };
  }

  commitTransaction(scope: string): RecordedHistoryEntry | null {
    const stack = this.stacks.get(scope);
    if (!stack?.activeTransaction) {
      throw new Error(`No active history transaction for scope "${scope}"`);
    }
    const tx = stack.activeTransaction;
    stack.activeTransaction = null;

    if (tx.commands.length === 0) {
      return null;
    }

    const batched: RecordedHistoryEntry = {
      id: generateId(),
      scope,
      label: tx.label,
      timestamp: Date.now(),
      undo: async () => {
        for (let i = tx.commands.length - 1; i >= 0; i--) {
          await tx.commands[i]!.undo();
        }
      },
      redo: async () => {
        for (let i = 0; i < tx.commands.length; i++) {
          await tx.commands[i]!.redo();
        }
      },
      meta: { batchSize: tx.commands.length },
    };

    this.pushToUndoStack(stack, batched);
    this.emitChange(scope, 'commit', batched.label);
    return batched;
  }

  async rollbackTransaction(scope: string): Promise<void> {
    const stack = this.stacks.get(scope);
    if (!stack?.activeTransaction) {
      throw new Error(`No active history transaction for scope "${scope}"`);
    }
    const tx = stack.activeTransaction;
    stack.activeTransaction = null;

    for (let i = tx.commands.length - 1; i >= 0; i--) {
      await tx.commands[i]!.undo();
    }
    this.emitChange(scope, 'rollback', tx.label);
  }

  async undo(scope: string): Promise<RecordedHistoryEntry | null> {
    const stack = this.stacks.get(scope);
    if (!stack || stack.undoStack.length === 0) return null;
    if (stack.activeTransaction) {
      throw new Error(`Cannot undo while a transaction is active for scope "${scope}"`);
    }

    const entry = stack.undoStack.pop()!;
    await entry.undo();
    stack.redoStack.push(entry);
    this.emitChange(scope, 'undo', entry.label);
    return entry;
  }

  async redo(scope: string): Promise<RecordedHistoryEntry | null> {
    const stack = this.stacks.get(scope);
    if (!stack || stack.redoStack.length === 0) return null;
    if (stack.activeTransaction) {
      throw new Error(`Cannot redo while a transaction is active for scope "${scope}"`);
    }

    const entry = stack.redoStack.pop()!;
    await entry.redo();
    stack.undoStack.push(entry);
    this.emitChange(scope, 'redo', entry.label);
    return entry;
  }

  canUndo(scope: string): boolean {
    return (this.stacks.get(scope)?.undoStack.length ?? 0) > 0;
  }

  canRedo(scope: string): boolean {
    return (this.stacks.get(scope)?.redoStack.length ?? 0) > 0;
  }

  peekUndo(scope: string): RecordedHistoryEntry | null {
    const list = this.stacks.get(scope)?.undoStack;
    return list && list.length > 0 ? list[list.length - 1]! : null;
  }

  peekRedo(scope: string): RecordedHistoryEntry | null {
    const list = this.stacks.get(scope)?.redoStack;
    return list && list.length > 0 ? list[list.length - 1]! : null;
  }

  getUndoCount(scope: string): number {
    return this.stacks.get(scope)?.undoStack.length ?? 0;
  }

  getRedoCount(scope: string): number {
    return this.stacks.get(scope)?.redoStack.length ?? 0;
  }

  clear(scope?: string): void {
    if (scope !== undefined) {
      this.stacks.delete(scope);
      this.emitChange(scope, 'clear');
      return;
    }
    const scopes = Array.from(this.stacks.keys());
    this.stacks.clear();
    for (const sc of scopes) {
      this.emitChange(sc, 'clear');
    }
  }

  private pushToUndoStack(stack: ScopeStack, entry: RecordedHistoryEntry): void {
    stack.undoStack.push(entry);
    stack.redoStack.length = 0;
    while (stack.undoStack.length > this.maxEntriesPerScope) {
      stack.undoStack.shift();
    }
  }

  private emitChange(
    scope: string,
    action: HistoryChangedEvent['action'],
    entryLabel?: string,
  ): void {
    if (!this.eventBus) return;
    const stack = this.stacks.get(scope);
    const undoCount = stack?.undoStack.length ?? 0;
    const redoCount = stack?.redoStack.length ?? 0;
    this.eventBus.emit('history:changed', {
      scope,
      action,
      canUndo: undoCount > 0,
      canRedo: redoCount > 0,
      undoCount,
      redoCount,
      entryLabel,
    });
  }
}
