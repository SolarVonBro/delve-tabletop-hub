import type { EvaluatedAmbientSound } from '@delve/shared';

interface PlayingSound {
  src: string;
  audio: HTMLAudioElement;
}

/** Plays the sounds of the scene as they are heard at one point (Foundry "Preview Ambient Sounds"). */
export class AmbientPreview {
  private readonly playing = new Map<string, PlayingSound>();

  constructor(
    private readonly options: {
      resolveSrc: (path: string) => string;
      /** What the mixer leaves of this volume. */
      volume: (volume: number) => number;
    },
  ) {}

  hear(sounds: readonly EvaluatedAmbientSound[]): void {
    const heard = new Set<string>();
    for (const { soundId, path, audible, effectiveVolume } of sounds) {
      const src = audible ? this.options.resolveSrc(path) : '';
      if (!src) continue;
      heard.add(soundId);
      const sound = this.playing.get(soundId);
      const audio = sound?.src === src ? sound.audio : this.start(soundId, src);
      audio.volume = Math.min(1, Math.max(0, this.options.volume(effectiveVolume)));
    }
    for (const id of [...this.playing.keys()]) {
      if (!heard.has(id)) this.silence(id);
    }
  }

  stop(): void {
    for (const id of [...this.playing.keys()]) this.silence(id);
  }

  private start(id: string, src: string): HTMLAudioElement {
    this.silence(id);
    const audio = new Audio(src);
    audio.loop = true;
    this.playing.set(id, { src, audio });
    // A file that cannot be played stays silent
    void audio.play().catch(() => undefined);
    return audio;
  }

  private silence(id: string): void {
    this.playing.get(id)?.audio.pause();
    this.playing.delete(id);
  }
}
