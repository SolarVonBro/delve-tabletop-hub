// @vitest-environment happy-dom
import { createDocument, type PerformanceProfile, type TokenDocument } from '@delve/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildNotePreview } from '../annotations/index.js';
import { DICE_3D_THEMES } from '../dice3d/index.js';
import { TOKEN_LIGHT_PRESETS } from '../lighting/index.js';
import { RING_STYLE_PRESETS } from '../rings/index.js';
import { DEFAULT_CANVAS_LABELS } from './canvasLabels.js';
import { VttCanvasEngine } from './vttCanvasEngine.js';

interface EngineInternals {
  runVisibilityPipeline(): Promise<void>;
  resolvePlayerSightTokens(tokens: TokenDocument[], selected: ReadonlySet<string>): TokenDocument[];
  scheduler: { hasLease(name: string): boolean; renderCount: number; isIdle: boolean };
}

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
  vi.unstubAllGlobals();
});

/** Frames come only from `advance`, at the 60 Hz of an ordinary screen. */
function stubFrames() {
  let now = 1000;
  let next = 1;
  const queue = new Map<number, (ts: number) => void>();
  vi.stubGlobal('requestAnimationFrame', (cb: (ts: number) => void) => {
    queue.set(next, cb);
    return next++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id));
  return (frames: number) => {
    for (let i = 0; i < frames; i++) {
      now += 1000 / 60;
      const batch = [...queue.values()];
      queue.clear();
      for (const cb of batch) cb(now);
    }
  };
}

function createEngine(profile: PerformanceProfile, animated = true) {
  const container = document.createElement('div');
  container.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
  const engine = new VttCanvasEngine({
    container,
    isGm: true,
    viewerId: 'viewer',
    initialProfile: profile,
  });
  engines.push(engine);
  engine.loadScene(
    createDocument('Scene', {
      width: 1000,
      height: 700,
      padding: 0,
      lights: [
        createDocument('AmbientLight', {
          x: 500,
          y: 350,
          config: {
            bright: 10,
            dim: 20,
            animation: { type: animated ? 'torch' : 'none', speed: 5, intensity: 5 },
          },
        }),
      ],
    }),
  );
  return { engine, internals: engine as unknown as EngineInternals };
}

async function framesPerSecond(profile: PerformanceProfile, animated = true, rain = false) {
  const advance = stubFrames();
  const { engine, internals } = createEngine(profile, animated);
  if (rain) engine.setWeather('rain');
  // The visibility pipeline that loading started finishes on its own time
  await new Promise((resolve) => setTimeout(resolve, 20));
  await internals.runVisibilityPipeline();
  advance(60); // loading, camera
  const before = internals.scheduler.renderCount;
  advance(60);
  return { internals, renders: internals.scheduler.renderCount - before };
}

describe('Weather keeps to the frame rate of the profile', () => {
  it('balanced draws it at 30 FPS, ultra at 60, eco not at all', async () => {
    const balanced = await framesPerSecond('balanced', false, true);
    expect(balanced.internals.scheduler.hasLease('weather')).toBe(true);
    expect(balanced.renders).toBeGreaterThanOrEqual(28);
    expect(balanced.renders).toBeLessThanOrEqual(31);
    expect((await framesPerSecond('ultra', false, true)).renders).toBeGreaterThanOrEqual(58);
    expect((await framesPerSecond('eco', false, true)).renders).toBe(0);
  });
});

describe('Animated lights keep to the frame rate of the profile', () => {
  it('balanced draws them at 30 FPS, ultra at 60', async () => {
    const balanced = await framesPerSecond('balanced');
    expect(balanced.internals.scheduler.hasLease('animated-lights')).toBe(true);
    expect(balanced.renders).toBeGreaterThanOrEqual(28);
    expect(balanced.renders).toBeLessThanOrEqual(31);
    const ultra = await framesPerSecond('ultra');
    expect(ultra.renders).toBeGreaterThanOrEqual(58);
  });

  it('eco and scenes with still lights draw nothing at rest', async () => {
    for (const [profile, animated] of [
      ['eco', true],
      ['ultra', false],
    ] as const) {
      const { internals, renders } = await framesPerSecond(profile, animated);
      expect(internals.scheduler.hasLease('animated-lights')).toBe(false);
      expect(renders).toBe(0);
      expect(internals.scheduler.isIdle).toBe(true);
    }
  });

  it('a rate of 0 switches the animation off instead of removing the limit', () => {
    stubFrames();
    const { engine, internals } = createEngine('balanced');
    engine.preferences.setOverrides({ animatedLightFps: 0 });
    expect(internals.scheduler.hasLease('animated-lights')).toBe(false);
  });
});

describe('Texts of the engine', () => {
  it('name every built-in preset in both languages', () => {
    for (const labels of Object.values(DEFAULT_CANVAS_LABELS)) {
      expect(Object.keys(labels.diceThemes).sort()).toEqual([...DICE_3D_THEMES].sort());
      expect(Object.keys(labels.ringStyles)).toEqual(Object.keys(RING_STYLE_PRESETS));
      expect(Object.keys(labels.lightPresets)).toEqual(Object.keys(TOKEN_LIGHT_PRESETS));
    }
    expect(JSON.stringify(DEFAULT_CANVAS_LABELS.en)).not.toMatch(/[\u0400-\u04FF]/);
  });

  it('follow the language of the app, which may replace them', () => {
    stubFrames();
    const { engine } = createEngine('eco');
    expect(engine.getCanvasLabels()).toMatchObject({ distanceUnit: 'фт', untitledNote: 'Заметка' });
    engine.setTokenDisplayPolicy({ locale: 'en' } as Parameters<
      VttCanvasEngine['setTokenDisplayPolicy']
    >[0]);
    expect(engine.getCanvasLabels()).toMatchObject({ distanceUnit: 'ft', untitledNote: 'Note' });
    engine.setCanvasLabels({ untitledNote: 'Pin' });
    const note = createDocument('Note', { x: 0, y: 0 });
    expect(buildNotePreview(note, undefined, engine.getCanvasLabels().untitledNote).title).toBe(
      'Pin',
    );
  });
});

describe('Party Vision', () => {
  it("sees through a party member's token by the mark of the host, not by the actor", () => {
    stubFrames();
    const { engine, internals } = createEngine('eco');
    const sight = { enabled: true, range: 30 };
    const mine = createDocument('Token', { sight }, { id: 'mine' });
    const ally = createDocument(
      'Token',
      { sight, flags: { core: { playerOwned: true } } },
      { id: 'ally' },
    );
    const npc = createDocument('Token', { sight, disposition: 'friendly' }, { id: 'npc' });
    engine.setOwnerTokenIds(['mine']);
    // What the app knows on a player's side: only the actors it received
    engine.setVisionAccess({ observerTokenIds: [], playerOwnedTokenIds: ['mine'] });
    const seeing = () =>
      internals.resolvePlayerSightTokens([mine, ally, npc], new Set()).map((t) => t.id);
    expect(seeing()).toEqual(['mine']);
    engine.setPartyVisionEnabled(true);
    expect(seeing()).toEqual(['mine', 'ally']);
  });
});
