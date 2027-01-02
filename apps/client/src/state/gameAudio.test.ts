// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeardSound, PlayingTrack, SoundEffect } from '@delve/shared';
import { AmbientPlayer, GameAudio, SoundVoice } from './gameAudio';
import { parseNowPlaying, PlaylistPlayer } from './playlistPlayer';

const NONE: SoundEffect = { type: 'none', intensity: 5 };
const heard = (path: string, volume: number, effect = NONE): HeardSound => ({
  path,
  volume,
  effect,
  soundId: path,
  muffled: false,
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Audio nodes that remember where they lead and what their volume is to become. */
class FakeNode {
  readonly to: FakeNode[] = [];
  type = '';
  buffer: unknown = null;
  loop = false;
  offset = 0;
  playing = false;
  onended: (() => void) | null = null;
  readonly frequency = { value: 0 };
  readonly gain = {
    value: 1,
    cancelScheduledValues: () => undefined,
    setValueAtTime: () => undefined,
    linearRampToValueAtTime: (value: number) => {
      this.gain.value = value;
    },
  };
  fftSize = 0;
  frequencyBinCount = 256;
  constructor(readonly kind: string) {}
  connect(node: FakeNode): FakeNode {
    this.to.push(node);
    return node;
  }
  disconnect(): void {
    this.to.length = 0;
  }
  start(_at: number, offset: number): void {
    this.offset = offset;
    this.playing = true;
  }
  stop(): void {
    this.playing = false;
  }
}

const made: FakeNode[] = [];
const node = (kind: string) => (): FakeNode => {
  const it = new FakeNode(kind);
  made.push(it);
  return it;
};

class FakeContext {
  state = 'suspended';
  currentTime = 0;
  sampleRate = 48000;
  destination = new FakeNode('device');
  createGain = node('gain');
  createAnalyser = node('analyser');
  createBufferSource = node('source');
  createBiquadFilter = node('filter');
  createConvolver = node('convolver');
  createBuffer = (_channels: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  });
  decodeAudioData = () => Promise.resolve({ duration: 7 });
  resume = () => {
    this.state = 'running';
    return Promise.resolve();
  };
  suspend = () => {
    this.state = 'suspended';
    return Promise.resolve();
  };
}

const sources = (): FakeNode[] => made.filter(({ kind }) => kind === 'source');
/** The nodes from a source to the end, where there is one way. */
const wayOf = (from: FakeNode): string[] => {
  const way: string[] = [];
  for (let at: FakeNode | undefined = from.to[0]; at; at = at.to[0]) way.push(at.type || at.kind);
  return way;
};

beforeEach(() => {
  made.length = 0;
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('fetch', () =>
    Promise.resolve(new Response(new Uint8Array(8), { headers: { 'content-length': '8' } })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('AmbientPlayer', () => {
  it('plays every file over and over, and goes silent', async () => {
    const active: boolean[] = [];
    const player = new AmbientPlayer(new GameAudio(), (on) => active.push(on));
    player.hear([heard('fire.ogg', 0.8), heard('rain.ogg', 0.3)], 250);
    await settle();
    const volumeOf = (source: FakeNode) => source.to[0]!.gain.value;
    const [rain, fire] = sources().sort((a, b) => volumeOf(a) - volumeOf(b));
    expect([fire!.loop, fire!.playing, rain!.playing]).toEqual([true, true, true]);
    expect(fire!.to[0]!.gain.value).toBe(0.8);
    // By the clock: another device is at the same place of the file
    expect(Math.abs(fire!.offset - ((Date.now() / 1000) % 7))).toBeLessThan(0.5);

    player.hear([heard('fire.ogg', 0.2)], 0);
    expect(sources()).toHaveLength(2);
    expect(fire!.to[0]!.gain.value).toBe(0.2);
    expect([fire!.playing, rain!.playing]).toEqual([true, false]);
    player.hear([], 0);
    expect(fire!.playing).toBe(false);
    expect(active).toEqual([true, false]);
  });

  it('a sound that is gone before its file has loaded never starts', async () => {
    const player = new AmbientPlayer(new GameAudio());
    player.hear([heard('fire.ogg', 1)], 250);
    player.stop();
    await settle();
    expect(sources()).toEqual([]);
  });

  it('puts effects between the file and its volume, and the mixer behind what lights listen to', async () => {
    const audio = new GameAudio();
    audio.setSceneVolume(0.5);
    const player = new AmbientPlayer(audio);
    player.hear([heard('fire.ogg', 1)], 0);
    await settle();
    const [fire] = sources();
    expect(wayOf(fire!)).toEqual(['gain', 'analyser', 'gain', 'device']);
    player.hear([heard('fire.ogg', 1, { type: 'lowpass', intensity: 7 })], 0);
    expect(wayOf(fire!)).toEqual(['lowpass', 'gain', 'analyser', 'gain', 'device']);
    expect(fire!.to[0]!.frequency.value).toBe(400);
    player.hear([heard('fire.ogg', 1, { type: 'highpass', intensity: 7 })], 0);
    expect(fire!.to[0]!.frequency.value).toBe(700);
    player.hear([heard('fire.ogg', 1, { type: 'reverb', intensity: 10 })], 0);
    expect(fire!.to.map(({ kind }) => kind)).toEqual(['convolver', 'gain']);
    const bus = made.find(({ kind, to }) => kind === 'gain' && to[0]?.kind === 'device');
    expect(bus?.gain.value).toBe(0.5);
  });
});

describe('SoundVoice', () => {
  it('waits for the first click', async () => {
    const activation = { hasBeenActive: false };
    vi.stubGlobal('navigator', { userActivation: activation });
    new SoundVoice(new GameAudio(), 'fire.ogg').setVolume(1);
    await settle();
    expect(sources()).toEqual([]);
    activation.hasBeenActive = true;
    window.dispatchEvent(new Event('pointerdown'));
    await settle();
    expect(sources()[0]?.playing).toBe(true);
  });

  it('tells when the file has ended, and when it cannot be played', async () => {
    const onEnd = vi.fn();
    const onFail = vi.fn();
    new SoundVoice(new GameAudio(), 'fire.ogg', { onEnd });
    await settle();
    sources()[0]!.onended?.();
    expect(onEnd).toHaveBeenCalledOnce();

    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no such file')));
    vi.stubGlobal(
      'Audio',
      class {
        play = () => Promise.reject(new DOMException('gone', 'NotSupportedError'));
        pause = () => undefined;
      },
    );
    new SoundVoice(new GameAudio(), 'gone.ogg', { onFail });
    await settle();
    expect(onFail).toHaveBeenCalledOnce();
  });
});

describe('PlaylistPlayer', () => {
  const track = (id: string, patch: Partial<PlayingTrack> = {}): PlayingTrack => ({
    id,
    playlistId: 'inn',
    path: `${id}.ogg`,
    volume: 0.5,
    channel: 'music',
    repeat: false,
    fadeMs: 0,
    startedAt: 0,
    ...patch,
  });
  const volumeOf = ({ volume }: PlayingTrack): number => volume;

  it('goes on from where the others are, by the clock of the host', async () => {
    const player = new PlaylistPlayer(new GameAudio(), { volumeOf, now: () => 100_000 });
    player.play([
      track('late', { startedAt: 96_000 }),
      track('fresh', { startedAt: 99_500 }),
      track('round', { startedAt: 80_000, repeat: true }),
    ]);
    await settle();
    // Seven seconds long: the third one is in its third round
    const offsets = sources().map(({ offset }) => offset);
    expect(offsets.sort()).toEqual([0, 4, 6]);
  });

  it('tells when a track has ended, and leaves alone what plays on', async () => {
    const ended: string[] = [];
    const player = new PlaylistPlayer(new GameAudio(), {
      volumeOf,
      now: () => 0,
      onEnd: ({ id }) => ended.push(id),
    });
    player.play([track('lute'), track('drum', { volume: 0.9 })]);
    await settle();
    const volumeNow = (source: FakeNode) => source.to[0]!.gain.value;
    const [lute, drum] = sources().sort((a, b) => volumeNow(a) - volumeNow(b));
    player.play([track('lute', { volume: 0.2 })]);
    expect([lute!.playing, drum!.playing, lute!.to[0]!.gain.value]).toEqual([true, false, 0.2]);
    lute!.onended!();
    expect(ended).toEqual(['lute']);
    // Begun anew, it is heard again
    player.play([track('lute', { startedAt: 5 })]);
    await settle();
    expect(sources()).toHaveLength(3);
  });

  it('takes only tracks from the setting of the world', () => {
    expect(parseNowPlaying(null)).toEqual([]);
    expect(parseNowPlaying([null, { id: 'a' }, { id: 'a', path: '' }])).toEqual([]);
    expect(parseNowPlaying([track('lute')])).toHaveLength(1);
  });
});
