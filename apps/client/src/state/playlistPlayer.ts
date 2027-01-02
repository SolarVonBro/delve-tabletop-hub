import type { PlayingTrack } from '@delve/shared';
import { SoundVoice, type GameAudio } from './gameAudio';

/** World setting: the tracks everybody hears now. Playlists themselves stay with those who may see them. */
export const NOW_PLAYING = 'nowPlaying';

export function parseNowPlaying(value: unknown): PlayingTrack[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (it: Partial<PlayingTrack> | null): it is PlayingTrack =>
      typeof it?.id === 'string' && typeof it.path === 'string' && it.path !== '',
  );
}

export interface PlaylistPlayerOptions {
  /** What the mixer of this listener leaves of a track, 0..1. */
  volumeOf: (track: PlayingTrack) => number;
  /** The clock `startedAt` was written by. */
  now: () => number;
  /** A track has played to its end. */
  onEnd?: (track: PlayingTrack) => void;
  /** Its file is gone or cannot be played. */
  onFail?: (track: PlayingTrack) => void;
}

/** Plays the tracks of the playlists: everybody at the table hears the same place of them. */
export class PlaylistPlayer {
  private readonly voices = new Map<
    string,
    { voice: SoundVoice; track: PlayingTrack; volume: number | null }
  >();

  constructor(
    private readonly audio: GameAudio,
    private readonly options: PlaylistPlayerOptions,
  ) {}

  play(tracks: readonly PlayingTrack[]): void {
    const wanted = new Map(tracks.map((track) => [keyOf(track), track]));
    for (const [key, { voice, track }] of this.voices) {
      if (wanted.has(key)) continue;
      voice.stop(track.fadeMs);
      this.voices.delete(key);
    }
    for (const [key, track] of wanted) {
      const known = this.voices.get(key);
      if (known) known.track = track;
      else this.voices.set(key, { voice: this.start(key, track), track, volume: null });
    }
    this.mix();
  }

  /** The mixer or a volume has changed. */
  mix(): void {
    for (const entry of this.voices.values()) {
      const volume = this.options.volumeOf(entry.track);
      // Said again, it would break off the fading in
      if (volume !== entry.volume) entry.voice.setVolume(volume);
      entry.volume = volume;
    }
  }

  stop(): void {
    for (const { voice } of this.voices.values()) voice.stop();
    this.voices.clear();
  }

  private start(key: string, track: PlayingTrack): SoundVoice {
    const { now, onEnd, onFail } = this.options;
    return new SoundVoice(this.audio, track.path, {
      loop: track.repeat,
      fadeInMs: track.fadeMs,
      passedMs: () => now() - track.startedAt,
      onEnd: () => {
        this.voices.delete(key);
        onEnd?.(track);
      },
      onFail: () => onFail?.(track),
    });
  }
}

/** Begun anew, a track is another voice. */
const keyOf = ({ id, path, repeat, startedAt }: PlayingTrack): string =>
  JSON.stringify([id, path, repeat, startedAt]);
