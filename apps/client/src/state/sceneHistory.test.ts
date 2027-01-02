import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { phase17MessagesEn, phase17MessagesRu } from '../i18n/phase17Messages';
import { SceneHistoryManager, sceneStepLabel } from './sceneHistory';

describe('SceneHistoryManager (Phase 17 unified Scene Undo/Redo)', () => {
  it('takes back the own step only, not what players have done', () => {
    const history = new SceneHistoryManager();
    const token = (id: string, x: number) => createDocument('Token', { x }, { id });
    const start = createDocument('Scene', { tokens: [token('orc', 0), token('hero', 0)] });
    history.reset(start);
    const place = (scene: typeof start) => scene.tokens.map((t) => [t.id, t.x]);
    const move = (scene: typeof start, id: string, x: number) => ({
      ...scene,
      tokens: scene.tokens.map((t) => (t.id === id ? { ...t, x } : t)),
    });

    // A player moves, the GM moves, a player moves again and brings a pet
    let scene = move(start, 'hero', 1);
    history.absorb(scene, start);
    scene = move(scene, 'orc', 5);
    history.commit(scene, 'move');
    const later = {
      ...move(scene, 'hero', 2),
      tokens: [...move(scene, 'hero', 2).tokens, token('pet', 9)],
    };
    history.absorb(later, scene);

    const undone = history.undo(later)!.scene;
    expect(place(undone)).toEqual([
      ['orc', 0],
      ['hero', 2],
      ['pet', 9],
    ]);
    expect(place(history.redo(undone)!.scene)).toEqual([
      ['orc', 5],
      ['hero', 2],
      ['pet', 9],
    ]);
    // The next step does not hold the players' moves either
    history.commit({ ...later, tokens: later.tokens.slice(1) }, 'delete');
    expect(place(history.undo({ ...later, tokens: later.tokens.slice(1) })!.scene)).toEqual(
      place(later),
    );
  });

  it('tracks undo/redo across multiple scene mutations and clears redo on new edit', () => {
    const history = new SceneHistoryManager();
    const s0 = createDocument('Scene', { name: 'Room A', darkness: 0 });
    history.reset(s0);

    expect(history.state.value.canUndo).toBe(false);
    expect(history.state.value.canRedo).toBe(false);

    const s1 = { ...structuredClone(s0), name: 'Room B' };
    expect(history.commit(s1, 'rename')).toBe(true);
    expect(history.state.value.undoCount).toBe(1);

    const s2 = { ...structuredClone(s1), darkness: 0.75 };
    expect(history.commit(s2, 'darkness')).toBe(true);
    expect(history.state.value.undoCount).toBe(2);

    // Undo darkness
    const u1 = history.undo();
    expect(u1?.label).toBe('darkness');
    expect(u1?.scene.darkness).toBe(0);
    expect(history.state.value.canRedo).toBe(true);

    // Redo darkness
    const r1 = history.redo();
    expect(r1?.label).toBe('darkness');
    expect(r1?.scene.darkness).toBe(0.75);

    // Undo twice back to s0, then branch
    history.undo();
    const u2 = history.undo();
    expect(u2?.scene.name).toBe('Room A');
    expect(history.state.value.canUndo).toBe(false);

    const sBranch = { ...structuredClone(s0), name: 'Room C' };
    history.commit(sBranch, 'branch');
    expect(history.state.value.canRedo).toBe(false);
    expect(history.state.value.undoCount).toBe(1);
  });

  it('coalesces rapid live slider edits with the same coalesceKey into a single undo entry', () => {
    const history = new SceneHistoryManager({ coalesceWindowMs: 500 });
    const s0 = createDocument('Scene', { name: 'Hall', darkness: 0.1 });
    history.reset(s0);

    history.commit({ ...structuredClone(s0), darkness: 0.3 }, 'darkness', {
      coalesceKey: 'scene:darkness',
      now: 1000,
    });
    history.commit({ ...structuredClone(s0), darkness: 0.6 }, 'darkness', {
      coalesceKey: 'scene:darkness',
      now: 1200,
    });
    history.commit({ ...structuredClone(s0), darkness: 0.9 }, 'darkness', {
      coalesceKey: 'scene:darkness',
      now: 1400,
    });

    expect(history.state.value.undoCount).toBe(1);
    const undone = history.undo();
    expect(undone?.scene.darkness).toBeCloseTo(0.1, 4);
  });
});

describe('names of undo steps', () => {
  const textIn =
    (locale: 'ru' | 'en') =>
    (key: string, values: Record<string, unknown> = {}) => {
      const found = key
        .split('.')
        .reduce<unknown>(
          (at, part) => (at as Record<string, unknown>)?.[part],
          { ru: phase17MessagesRu, en: phase17MessagesEn }[locale],
        );
      return String(found ?? `missing ${key}`).replace(/\{(\w+)\}/g, (_, name) =>
        String(values[name]),
      );
    };

  it('says in words what the canvas did', () => {
    const ru = textIn('ru');
    expect(sceneStepLabel('move:wall', ru)).toBe('перемещение: стена');
    expect(sceneStepLabel('toggle:tokenHidden', ru)).toBe('видимость: токен');
    expect(sceneStepLabel('resize:light:dim', ru)).toBe('изменение размера: источник света');
    expect(sceneStepLabel('door:lock', textIn('en'))).toBe('door: lock');
    expect(sceneStepLabel('grid:calibrate', ru)).toBe('действие на карте');
    expect(sceneStepLabel('редактирование объекта', ru)).toBe('редактирование объекта');
  });

  it('forgets a new sound that got no file, and nothing else', () => {
    const history = new SceneHistoryManager();
    const scene = createDocument('Scene', { name: 'Inn' });
    const sound = createDocument('AmbientSound', { x: 10, y: 10 });
    history.reset(scene);
    const dark = { ...scene, darkness: 0.5 };
    history.commit(dark, 'update:darkness');
    history.commit({ ...dark, sounds: [sound] }, 'add:sound');
    history.commit({ ...dark, sounds: [{ ...sound, radius: 5 }] }, 'update:sound');
    history.commit(dark, 'delete:sound');
    history.forgetObject('sounds', sound.id);
    expect(history.state.value.undoCount).toBe(1);
    expect(history.undo(dark)?.scene).toMatchObject({ darkness: scene.darkness, sounds: [] });
  });
});
