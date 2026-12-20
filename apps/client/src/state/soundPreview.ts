import { shallowRef, type ShallowRef } from 'vue';

/**
 * Lightweight positional sound preview player for `SoundConfigWindow` and sound context menus.
 * Plays an HTMLAudioElement when `path` is a valid URL, or a gentle WebAudio acoustic chime
 * when no external file is attached yet, so the GM can verify volume immediately.
 */
export class SoundPreviewPlayer {
  public readonly playingId: ShallowRef<string | null> = shallowRef(null);
  private audio: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;

  play(soundId: string, path: string, volume: number): void {
    this.stop();
    this.playingId.value = soundId;
    const clampedVol = Math.max(0, Math.min(1, volume));

    if (path.trim() && typeof Audio !== 'undefined') {
      try {
        const el = new Audio(path.trim());
        el.volume = clampedVol;
        el.onended = () => {
          if (this.playingId.value === soundId) this.stop();
        };
        el.onerror = () => {
          this.playFallbackTone(soundId, clampedVol);
        };
        this.audio = el;
        void el.play().catch(() => {
          this.playFallbackTone(soundId, clampedVol);
        });
        return;
      } catch {
        // Fallback to synthesized preview
      }
    }

    this.playFallbackTone(soundId, clampedVol);
  }

  private playFallbackTone(soundId: string, volume: number): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      this.stopTimer = setTimeout(() => {
        if (this.playingId.value === soundId) this.stop();
      }, 900);
      return;
    }

    try {
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(330, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.45);
      gain.gain.setValueAtTime(Math.max(0.02, volume * 0.2), ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.85);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.ctx = ctx;
      this.osc = osc;
      this.stopTimer = setTimeout(() => {
        if (this.playingId.value === soundId) this.stop();
      }, 900);
    } catch {
      this.stop();
    }
  }

  stop(): void {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.audio) {
      try {
        this.audio.pause();
      } catch {
        // ignore
      }
      this.audio = null;
    }
    if (this.osc) {
      try {
        this.osc.stop();
      } catch {
        // ignore
      }
      this.osc = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.playingId.value = null;
  }
}

export const soundPreview = new SoundPreviewPlayer();
