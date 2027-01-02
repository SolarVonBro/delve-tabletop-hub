// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocument, type HeardSound, type SceneDocument } from '@delve/shared';
import { buildNotePreview } from '../annotations/index.js';
import { hasAnyAnimatedLight, stepSoundPulse } from '../lighting/index.js';
import type { ResolvedLightSource } from '../lighting/index.js';
import { VttCanvasEngine, type VttCanvasEngineOptions } from './vttCanvasEngine.js';

interface EngineInternals {
  runVisibilityPipeline(): Promise<void>;
  bindInputListeners(canvas: HTMLCanvasElement): void;
}

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

// The middle of the hero is at 250, 250; a foot is 20 px
const sight = { enabled: true, range: 20 } as never;
const hero = createDocument('Token', { name: 'Hero', x: 200, y: 200, sight }, { id: 'hero' });
const ally = createDocument('Token', { name: 'Ally', x: 1200, y: 200, sight }, { id: 'ally' });
const fire = createDocument('AmbientSound', { path: 'fire.ogg', x: 350, y: 250, radius: 20 });
const wall = createDocument('Wall', { c: [300, 0, 300, 600] });

function open(options: Partial<VttCanvasEngineOptions> = {}, extra: Partial<SceneDocument> = {}) {
  const container = document.createElement('div');
  container.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  const engine = new VttCanvasEngine({ container, isGm: false, viewerId: 'ann', ...options });
  engines.push(engine);
  engine.loadScene(
    createDocument('Scene', {
      width: 1600,
      height: 1200,
      padding: 0,
      tokens: [hero, ally],
      sounds: [fire],
      ...extra,
    }),
  );
  engine.setOwnerTokenIds(['hero']);
  engine.setVisionAccess({ observerTokenIds: ['ally'] });
  const internals = engine as unknown as EngineInternals;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await internals.runVisibilityPipeline();
  };
  return { engine, internals, settle };
}

describe('who hears the sounds of the scene', () => {
  it('a player hears with their own tokens, or with the selected ones', () => {
    const { engine } = open();
    expect(engine.getSoundscape()).toHaveLength(1);
    engine.updateSound(fire.id, { x: 1250 });
    expect(engine.getSoundscape()).toEqual([]);
    engine.updateSound(fire.id, { x: 250 });
    expect(engine.getSoundscape()[0]?.volume).toBe(fire.volume);
  });

  it('the GM hears with the selected tokens, else only where the pointer listens', () => {
    const { engine, internals } = open({ isGm: true });
    expect(engine.getSoundscape()).toEqual([]);
    engine.tokens.selectToken('hero');
    expect(engine.getSoundscape()).toHaveLength(1);
    engine.tokens.clearSelection();

    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
    internals.bindInputListeners(canvas);
    engine.setSoundPreview(true);
    const pointAt = (x: number, y: number): void => {
      const { x: clientX, y: clientY } = engine.camera.worldToScreen(x, y);
      canvas.dispatchEvent(new PointerEvent('pointermove', { clientX, clientY }));
    };
    pointAt(350, 250);
    expect(engine.getSoundscape()).toHaveLength(1);
    pointAt(1300, 1000);
    expect(engine.getSoundscape()).toEqual([]);
    engine.setSoundPreview(false);
    pointAt(350, 250);
    expect(engine.getSoundscape()).toEqual([]);
  });

  it('a wall stops a sound, or muffles the one that goes through walls', () => {
    const { engine } = open({}, { walls: [wall] });
    expect(engine.getSoundscape()).toEqual([]);
    engine.updateSound(fire.id, {
      walls: false,
      effects: { base: fire.effects.base, muffled: { type: 'lowpass', intensity: 6 } },
    });
    expect(engine.getSoundscape()[0]).toMatchObject({ muffled: true, effect: { intensity: 6 } });
  });

  it('tells of a change once, and of silence when the sounds are gone', async () => {
    const heard: (readonly HeardSound[])[] = [];
    const { engine, settle } = open({ onHearing: (sounds) => heard.push(sounds) });
    const pause = () => new Promise((resolve) => setTimeout(resolve, 130));
    await settle();
    await pause();
    expect(heard).toHaveLength(1);
    await settle();
    await pause();
    expect(heard).toHaveLength(1);
    engine.deleteSound(fire.id);
    await pause();
    expect(heard.at(-1)).toEqual([]);
  });
});

describe('map pins in sight', () => {
  const near = createDocument('Note', { x: 260, y: 400, text: 'Near' }, { id: 'near' });
  const behind = createDocument('Note', { x: 350, y: 250, text: 'Behind' }, { id: 'behind' });
  const known = createDocument('Note', { x: 1500, y: 1100, global: true }, { id: 'known' });
  const extra = {
    walls: [wall],
    notes: [near, behind, known],
    environment: { globalLight: { enabled: true } } as never,
  };
  const hits = (engine: VttCanvasEngine) =>
    [near, behind, known].filter((note) => engine.hitTestSceneObject(note)?.id === note.id);

  it('a player gets those the tokens see and those open to everybody', async () => {
    const { engine, settle } = open({}, extra);
    await settle();
    expect(hits(engine)).toEqual([near, known]);
    expect(engine.panToNote('behind')).toBe(false);
    expect(engine.panToNote('near')).toBe(true);
    // Moved into sight
    engine.updateNote('behind', { x: 200 });
    expect(engine.panToNote('behind')).toBe(true);
  });

  it('without token vision everybody gets all of them, and the GM always does', async () => {
    const plain = open({}, { ...extra, tokenVision: false });
    await plain.settle();
    expect(hits(plain.engine)).toHaveLength(3);
    const gm = open({ isGm: true }, extra);
    await gm.settle();
    expect(hits(gm.engine)).toHaveLength(3);
  });

  it('says when the first one comes into sight and when the last one goes', async () => {
    const onPinsInView = vi.fn();
    const { engine, settle } = open({ onPinsInView }, { ...extra, notes: [behind] });
    await settle();
    expect(onPinsInView).toHaveBeenLastCalledWith(false);
    engine.addNote({ x: 250, y: 300 });
    expect(onPinsInView).toHaveBeenLastCalledWith(true);
    engine.clearNotes();
    expect(onPinsInView).toHaveBeenLastCalledWith(false);
  });

  it('the card of a pin shows the text of its page without tags', () => {
    const page = createDocument('JournalPage', {
      type: 'text',
      name: 'Bar',
      content: '<p>The <strong>inn</strong>, <a href="#x">by the bridge</a>.</p><p>Closed.</p>',
    });
    const entry = createDocument('JournalEntry', { name: 'Inn', pages: [page] });
    const note = createDocument('Note', { entryId: entry.id });
    const { excerpt } = buildNotePreview(note, new Map([[entry.id, entry]]));
    expect(excerpt).toBe('The inn, by the bridge. Closed.');
  });
});

describe('lights that beat with the sound', () => {
  const animation = { type: 'reactivepulse', speed: 5, intensity: 0, reverse: false } as const;
  const levels = { low: 0.9, mid: 0.5, high: 0.1 };

  it('listen to the bass, the middle or the treble', () => {
    const settled = (extra: Partial<Omit<typeof animation, 'type'>> | object): number =>
      stepSoundPulse(0, levels, { ...animation, ...extra }, 60);
    expect(settled({})).toBeCloseTo(0.9);
    expect(settled({ intensity: 5 })).toBeCloseTo(0.5);
    expect(settled({ intensity: 7.5 })).toBeCloseTo(0.3);
    expect(settled({ intensity: 10, reverse: true })).toBeCloseTo(0.9);
  });

  it('follow sooner with a greater speed', () => {
    const after = (speed: number) => stepSoundPulse(0, levels, { ...animation, speed }, 0.05);
    expect(after(10)).toBeGreaterThan(after(1));
    expect(after(10)).toBeLessThan(0.9);
  });

  it('draw frames only while something plays, and never in eco', () => {
    const light = { animation, x: 0, y: 0, radius: 10 } as unknown as ResolvedLightSource;
    expect(hasAnyAnimatedLight([light], 'ultra')).toBe(false);
    expect(hasAnyAnimatedLight([light], 'ultra', undefined, true)).toBe(true);
    expect(hasAnyAnimatedLight([light], 'eco', undefined, true)).toBe(false);
  });
});
