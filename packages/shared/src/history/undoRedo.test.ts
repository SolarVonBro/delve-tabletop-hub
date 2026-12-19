import { describe, expect, it } from 'vitest';
import { EventBus } from '../events/index.js';
import {
  HistoryManager,
  documentHistoryScope,
  sceneHistoryScope,
  type HistoryEventMap,
} from './index.js';

describe('HistoryManager (Undo/Redo per-scene & document-level)', () => {
  it('maintains isolated undo/redo stacks per scene and per document', async () => {
    const bus = new EventBus<HistoryEventMap>();
    const events: string[] = [];
    bus.on('history:changed', (e) =>
      events.push(`${e.scope}:${e.action}:${e.undoCount}/${e.redoCount}`),
    );

    const history = new HistoryManager({ maxEntriesPerScope: 3, eventBus: bus });
    const sceneA = sceneHistoryScope('scene-a');
    const actorDoc = documentHistoryScope('Actor', 'actor-1');

    let tokenX = 0;
    let actorHp = 20;

    await history.execute(sceneA, {
      label: 'Переместить токен',
      redo: () => {
        tokenX = 100;
      },
      undo: () => {
        tokenX = 0;
      },
    });
    await history.execute(actorDoc, {
      label: 'Урон по актёру',
      redo: () => {
        actorHp = 12;
      },
      undo: () => {
        actorHp = 20;
      },
    });

    expect(tokenX).toBe(100);
    expect(actorHp).toBe(12);

    // Undoing sceneA does not affect actorDoc
    await history.undo(sceneA);
    expect(tokenX).toBe(0);
    expect(actorHp).toBe(12);
    expect(history.canRedo(sceneA)).toBe(true);
    expect(history.canUndo(actorDoc)).toBe(true);

    await history.redo(sceneA);
    expect(tokenX).toBe(100);
    expect(events.length).toBeGreaterThan(0);
  });

  it('batches commands in transactions and supports rollback and maxEntries cap', async () => {
    const history = new HistoryManager({ maxEntriesPerScope: 2 });
    const scope = sceneHistoryScope('scene-tx');
    const wallIds: string[] = [];

    history.beginTransaction(scope, 'Нарисовать стену (3 сегмента)');
    for (const id of ['w1', 'w2', 'w3']) {
      await history.execute(scope, {
        label: `Сегмент ${id}`,
        redo: () => {
          wallIds.push(id);
        },
        undo: () => {
          wallIds.pop();
        },
      });
    }
    const committed = history.commitTransaction(scope);
    expect(committed?.meta?.batchSize).toBe(3);
    expect(wallIds).toEqual(['w1', 'w2', 'w3']);
    expect(history.getUndoCount(scope)).toBe(1);

    // Single undo removes all 3 segments in reverse order
    await history.undo(scope);
    expect(wallIds).toEqual([]);
    await history.redo(scope);
    expect(wallIds).toEqual(['w1', 'w2', 'w3']);

    // Rollback reverses uncommitted staged commands without adding an entry
    history.beginTransaction(scope, 'Отменённое рисование');
    await history.execute(scope, {
      label: 'Временный сегмент',
      redo: () => {
        wallIds.push('temp');
      },
      undo: () => {
        wallIds.pop();
      },
    });
    expect(wallIds).toEqual(['w1', 'w2', 'w3', 'temp']);
    await history.rollbackTransaction(scope);
    expect(wallIds).toEqual(['w1', 'w2', 'w3']);
    expect(history.getUndoCount(scope)).toBe(1);

    // Max entries eviction
    history.record(scope, { label: 'op2', undo: () => {}, redo: () => {} });
    history.record(scope, { label: 'op3', undo: () => {}, redo: () => {} });
    expect(history.getUndoCount(scope)).toBe(2);
    expect(history.peekUndo(scope)?.label).toBe('op3');
  });
});
