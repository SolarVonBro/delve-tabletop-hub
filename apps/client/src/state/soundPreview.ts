import { shallowRef, type ShallowRef } from 'vue';
import type { SoundEffect } from '@delve/shared';
import { gameAudio, SoundVoice } from './gameAudio';

/** Lets the GM listen to the file of a sound once, from its window or its menu. */
export class SoundPreviewPlayer {
  readonly playingId: ShallowRef<string | null> = shallowRef(null);
  private voice: SoundVoice | null = null;

  play(
    sound: { id: string; path: string; volume: number; effects: { base: SoundEffect } },
    onFail: () => void,
  ): void {
    this.stop();
    this.playingId.value = sound.id;
    const voice = new SoundVoice(gameAudio, sound.path, {
      onEnd: () => this.forget(voice),
      onFail: () => {
        this.forget(voice);
        onFail();
      },
    });
    this.voice = voice;
    this.tune(sound);
  }

  /** The volume or the effect has been changed while it plays. */
  tune(sound: { id: string; volume: number; effects: { base: SoundEffect } }): void {
    if (this.playingId.value !== sound.id) return;
    this.voice?.setEffect(sound.effects.base);
    this.voice?.setVolume(sound.volume);
  }

  stop(): void {
    const { voice } = this;
    this.forget(voice);
    voice?.stop();
  }

  private forget(voice: SoundVoice | null): void {
    if (voice !== this.voice) return;
    this.voice = null;
    this.playingId.value = null;
  }
}

export const soundPreview = new SoundPreviewPlayer();
