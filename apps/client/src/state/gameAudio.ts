import { resolveEngineAssetUrl, type SoundLevels } from '@delve/engine';
import type { HeardSound, SoundEffect } from '@delve/shared';

/** A file up to this size is decoded whole: it repeats without a gap. Longer ones play as they load. */
const MAX_DECODED_BYTES = 1024 * 1024;
/** With nothing to play the audio device is let go after this time. */
const IDLE_MS = 2000;
const REVERB_SECONDS = 2;
const NO_EFFECT: SoundEffect = { type: 'none', intensity: 5 };

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** The sound of a hall: noise that dies away. */
function hallResponse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.round(ctx.sampleRate * REVERB_SECONDS);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
  }
  return buffer;
}

/** The device the game sounds through, and what lights listen to. */
export class GameAudio {
  private context: AudioContext | null = null;
  private sceneBus: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private bins = new Uint8Array(0);
  private hall: AudioBuffer | null = null;
  private starting: Promise<AudioContext | null> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly voices = new Set<SoundVoice>();
  private readonly decoded = new Map<string, WeakRef<AudioBuffer>>();
  private sceneLevel = 1;

  /** What the mixer leaves of the sounds of the scene. */
  get sceneVolume(): number {
    return this.sceneLevel;
  }

  setSceneVolume(volume: number): void {
    this.sceneLevel = clamp01(volume);
    if (this.sceneBus) this.sceneBus.gain.value = this.sceneLevel;
    for (const voice of this.voices) voice.applyVolume(0);
  }

  /** Waits for the first click or key: browsers allow no sound before it. `null`: no such device. */
  ready(): Promise<AudioContext | null> {
    if (this.context?.state === 'running') return Promise.resolve(this.context);
    this.starting ??= this.start().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  enter(voice: SoundVoice): void {
    this.voices.add(voice);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  leave(voice: SoundVoice): void {
    this.voices.delete(voice);
    if (this.voices.size > 0 || this.idleTimer) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.voices.size === 0) void this.context?.suspend();
    }, IDLE_MS);
  }

  /** How loud the bass, the middle and the treble of the scene are now, whatever the mixer says. */
  levels = (): SoundLevels => {
    const { analyser, bins, context } = this;
    if (!analyser || !context) return { low: 0, mid: 0, high: 0 };
    analyser.getByteFrequencyData(bins);
    const hertz = context.sampleRate / analyser.fftSize;
    const band = (from: number, to: number): number => {
      const first = Math.max(1, Math.round(from / hertz));
      const last = Math.min(bins.length - 1, Math.round(to / hertz));
      let loudest = 0;
      for (let i = first; i <= last; i++) loudest = Math.max(loudest, bins[i]!);
      return loudest / 255;
    };
    return { low: band(40, 250), mid: band(250, 2000), high: band(2000, 9000) };
  };

  /** Where a voice goes: the scene through the mixer, anything else right to the device. */
  outputOf(context: AudioContext, scene: boolean): AudioNode {
    return scene && this.analyser ? this.analyser : context.destination;
  }

  hallOf(context: AudioContext): AudioBuffer {
    return (this.hall ??= hallResponse(context));
  }

  /** The decoded file; `null`: it is too long for that, or not open to us. */
  async decode(context: AudioContext, url: string): Promise<AudioBuffer | null> {
    const known = this.decoded.get(url)?.deref();
    if (known) return known;
    const response = await fetch(url);
    const size = Number(response.headers.get('content-length') ?? Infinity);
    if (!response.ok || size > MAX_DECODED_BYTES) {
      void response.body?.cancel();
      return null;
    }
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    this.decoded.set(url, new WeakRef(buffer));
    return buffer;
  }

  private async start(): Promise<AudioContext | null> {
    if (typeof AudioContext === 'undefined') return null;
    if (navigator.userActivation?.hasBeenActive === false) await firstGesture();
    this.context ??= this.build();
    await this.context.resume();
    return this.context;
  }

  private build(): AudioContext {
    const context = new AudioContext();
    this.sceneBus = context.createGain();
    this.sceneBus.gain.value = this.sceneLevel;
    this.sceneBus.connect(context.destination);
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.3;
    this.analyser.connect(this.sceneBus);
    this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    return context;
  }
}

function firstGesture(): Promise<void> {
  return new Promise((resolve) => {
    const types = ['pointerdown', 'keydown'] as const;
    const go = (): void => {
      // A press of Escape or a touch that scrolls is no gesture for the browser
      if (navigator.userActivation?.hasBeenActive === false) return;
      for (const type of types) window.removeEventListener(type, go, true);
      resolve();
    };
    for (const type of types) window.addEventListener(type, go, true);
  });
}

export interface VoiceOptions {
  loop?: boolean;
  /** A sound of the scene: the mixer applies to it, and lights may beat with it. */
  scene?: boolean;
  /** How long ago the sound has begun for the others: it goes on from there. */
  passedMs?: () => number;
  fadeInMs?: number;
  onStart?: () => void;
  onEnd?: () => void;
  /** The file is gone or cannot be played. */
  onFail?: () => void;
}

/** One file that plays, with its volume and its effect. */
export class SoundVoice {
  private volume = 0;
  private effect: SoundEffect = NO_EFFECT;
  private closed = false;
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioNode | null = null;
  private buffer: AudioBufferSourceNode | null = null;
  private element: HTMLAudioElement | null = null;
  private effectNodes: AudioNode[] = [];

  constructor(
    private readonly audio: GameAudio,
    private readonly src: string,
    private readonly options: VoiceOptions = {},
  ) {
    audio.enter(this);
    void this.open().catch(() => this.fail());
  }

  /** Goes to this volume (0..1) in `fadeMs`. */
  setVolume(volume: number, fadeMs = 0): void {
    this.volume = clamp01(volume);
    this.applyVolume(fadeMs);
  }

  setEffect(effect: SoundEffect): void {
    if (effect.type === this.effect.type && effect.intensity === this.effect.intensity) return;
    this.effect = effect;
    this.connect();
  }

  stop(fadeMs = 0): void {
    if (this.closed) return;
    this.closed = true;
    if (!this.gain || fadeMs <= 0) {
      this.release();
      return;
    }
    this.volume = 0;
    this.applyVolume(fadeMs);
    setTimeout(() => this.release(), fadeMs);
  }

  applyVolume(fadeMs: number): void {
    const { context, gain, element, volume } = this;
    if (context && gain) {
      const now = context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(volume, now + Math.max(0.01, fadeMs / 1000));
    } else if (element) {
      element.volume = volume * (this.options.scene ? this.audio.sceneVolume : 1);
    }
  }

  private async open(): Promise<void> {
    const url = await resolveEngineAssetUrl(this.src);
    if (!url) {
      this.fail();
      return;
    }
    const context = await this.audio.ready();
    if (this.closed) return;
    // A site may not let its files be read, only played
    const buffer = context && (await this.audio.decode(context, url).catch(() => null));
    if (this.closed) return;
    if (context && buffer) {
      this.attach(context, this.sourceOf(context, buffer));
    } else if (!(context && (await this.openStream(context, url)))) {
      await this.playElement(new Audio(url));
    }
    if (this.closed) return;
    this.options.onStart?.();
  }

  private sourceOf(context: AudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = this.options.loop ?? false;
    source.onended = () => this.ended();
    source.start(0, this.offsetIn(buffer.duration));
    this.buffer = source;
    return source;
  }

  /** Plays a long file as it loads, with effects; fails when its site does not allow that. */
  private async openStream(context: AudioContext, url: string): Promise<boolean> {
    const element = new Audio();
    element.crossOrigin = 'anonymous';
    element.src = url;
    const source = context.createMediaElementSource(element);
    try {
      this.attach(context, source);
      await this.playElement(element);
      return true;
    } catch {
      this.disconnect();
      return false;
    }
  }

  private async playElement(element: HTMLAudioElement): Promise<void> {
    element.loop = this.options.loop ?? false;
    element.onended = () => this.ended();
    element.onloadedmetadata = () => {
      const offset = this.offsetIn(element.duration);
      if (offset > 0) element.currentTime = offset;
    };
    this.element = element;
    this.applyVolume(0);
    await element.play();
    if (this.closed) element.pause();
  }

  /** What repeats goes by the clock: everybody at the table hears the same place of it. */
  private offsetIn(duration: number): number {
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    const { loop, passedMs } = this.options;
    const passed = Math.max(0, passedMs ? passedMs() : Date.now()) / 1000;
    if (loop) return passed % duration;
    return passedMs && passed > JUST_BEGUN_SEC ? Math.min(passed, duration) : 0;
  }

  private attach(context: AudioContext, source: AudioNode): void {
    this.context = context;
    this.source = source;
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(this.audio.outputOf(context, this.options.scene ?? false));
    this.connect();
    this.applyVolume(this.options.fadeInMs ?? FADE_IN_MS);
  }

  /** Leads the source through its effect to the volume (the sound effects of Foundry). */
  private connect(): void {
    const { context, source, gain } = this;
    if (!context || !source || !gain) return;
    source.disconnect();
    for (const node of this.effectNodes) node.disconnect();
    const { type, intensity } = this.effect;
    if (type === 'none') {
      this.effectNodes = [];
      source.connect(gain);
    } else if (type === 'reverb') {
      const hall = context.createConvolver();
      hall.buffer = this.audio.hallOf(context);
      const wet = context.createGain();
      wet.gain.value = 0.2 + Math.sqrt(intensity / 10);
      const dry = context.createGain();
      dry.gain.value = Math.sqrt((11 - intensity) / 10);
      source.connect(hall).connect(wet).connect(gain);
      source.connect(dry).connect(gain);
      this.effectNodes = [hall, wet, dry];
    } else {
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = type === 'lowpass' ? 1100 - 100 * intensity : 100 * intensity;
      source.connect(filter).connect(gain);
      this.effectNodes = [filter];
    }
  }

  private ended(): void {
    if (this.closed) return;
    this.closed = true;
    this.release();
    this.options.onEnd?.();
  }

  private fail(): void {
    if (this.closed) return;
    this.closed = true;
    this.release();
    this.options.onFail?.();
  }

  private disconnect(): void {
    this.source?.disconnect();
    for (const node of this.effectNodes) node.disconnect();
    this.gain?.disconnect();
    this.effectNodes = [];
    this.source = null;
    this.gain = null;
  }

  private release(): void {
    if (this.buffer) {
      this.buffer.onended = null;
      this.buffer.stop();
    }
    if (this.element) {
      this.element.onended = null;
      this.element.pause();
    }
    this.buffer = null;
    this.element = null;
    this.disconnect();
    this.audio.leave(this);
  }
}

const FADE_IN_MS = 250;
/** The time a file takes to load: its first notes are not skipped for that. */
const JUST_BEGUN_SEC = 2;

/** Plays what the viewer hears of the scene (`SoundsLayer` of Foundry): every file once, over and over. */
export class AmbientPlayer {
  private readonly playing = new Map<string, SoundVoice>();

  constructor(
    private readonly audio: GameAudio,
    /** Something has begun to play, or the last sound is gone. */
    private readonly onActive: (active: boolean) => void = () => undefined,
  ) {}

  hear(sounds: readonly HeardSound[], fadeMs: number): void {
    const heard = new Set(sounds.map(({ path }) => path));
    for (const [path, voice] of this.playing)
      if (!heard.has(path)) this.silence(path, voice, fadeMs);
    for (const { path, volume, effect } of sounds) {
      let voice = this.playing.get(path);
      if (!voice) {
        voice = new SoundVoice(this.audio, path, { loop: true, scene: true });
        this.playing.set(path, voice);
        if (this.playing.size === 1) this.onActive(true);
      }
      voice.setEffect(effect);
      voice.setVolume(volume, fadeMs);
    }
  }

  stop(): void {
    for (const [path, voice] of this.playing) this.silence(path, voice, 0);
  }

  private silence(path: string, voice: SoundVoice, fadeMs: number): void {
    voice.stop(fadeMs);
    this.playing.delete(path);
    if (this.playing.size === 0) this.onActive(false);
  }
}

export const gameAudio = new GameAudio();
