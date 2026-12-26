import type { PerformanceProfile, TokenDocument } from '@delve/shared';
import { clamp, parseHexColor } from '../math/index.js';

export const RING_EFFECT_FLAGS = {
  ENABLED: 1 << 0,
  RING_PULSE: 1 << 1,
  RING_GRADIENT: 1 << 2,
  BACKGROUND_WAVE: 1 << 3,
  INVISIBILITY: 1 << 4,
  POP_OUT: 1 << 5,
} as const;

export type RingStylePreset = 'brass' | 'obsidian' | 'runic' | 'double' | 'ornate';

export type RingFlashType = 'damage' | 'heal' | 'turn' | 'target' | 'hover' | 'status';

export interface RingPresetConfig {
  /** Its name is `CanvasLabels.ringStyles[id]`. */
  id: RingStylePreset;
  ringColor: string;
  backgroundColor: string;
  effects: number;
  subjectScale: number;
}

export const RING_STYLE_PRESETS: Record<RingStylePreset, RingPresetConfig> = {
  brass: {
    id: 'brass',
    ringColor: '#c9b07a',
    backgroundColor: '#1c1c1e',
    effects:
      RING_EFFECT_FLAGS.ENABLED | RING_EFFECT_FLAGS.RING_GRADIENT | RING_EFFECT_FLAGS.POP_OUT,
    subjectScale: 1.15,
  },
  obsidian: {
    id: 'obsidian',
    ringColor: '#5c5f6e',
    backgroundColor: '#121216',
    effects: RING_EFFECT_FLAGS.ENABLED | RING_EFFECT_FLAGS.POP_OUT,
    subjectScale: 1.1,
  },
  runic: {
    id: 'runic',
    ringColor: '#7fb3ff',
    backgroundColor: '#151b26',
    effects:
      RING_EFFECT_FLAGS.ENABLED |
      RING_EFFECT_FLAGS.RING_GRADIENT |
      RING_EFFECT_FLAGS.BACKGROUND_WAVE |
      RING_EFFECT_FLAGS.POP_OUT,
    subjectScale: 1.18,
  },
  double: {
    id: 'double',
    ringColor: '#d9a057',
    backgroundColor: '#242427',
    effects: RING_EFFECT_FLAGS.ENABLED | RING_EFFECT_FLAGS.RING_GRADIENT,
    subjectScale: 1.0,
  },
  ornate: {
    id: 'ornate',
    ringColor: '#e0c27d',
    backgroundColor: '#241e19',
    effects:
      RING_EFFECT_FLAGS.ENABLED |
      RING_EFFECT_FLAGS.RING_PULSE |
      RING_EFFECT_FLAGS.RING_GRADIENT |
      RING_EFFECT_FLAGS.POP_OUT,
    subjectScale: 1.24,
  },
};

export interface ActiveRingFlash {
  tokenId: string;
  type: RingFlashType;
  color: number;
  startedAt: number;
  durationMs: number;
  intensity: number;
}

export interface EvaluatedTokenRing {
  enabled: boolean;
  style: RingStylePreset;
  ringColor: number;
  backgroundColor: number;
  subjectSrc: string | null;
  subjectScale: number;
  popOut: boolean;
  hasGradient: boolean;
  hasBackgroundWave: boolean;
  isActiveTurn: boolean;
  turnPulseAlpha: number;
  flashColor: number | null;
  flashAlpha: number;
  scaleBoost: number;
}

const FLASH_DEFAULT_COLORS: Record<RingFlashType, number> = {
  damage: 0xe05252,
  heal: 0x52c77a,
  turn: 0xe6c16a,
  target: 0xf0a84b,
  hover: 0xc9b07a,
  status: 0x9c7ae6,
};

/**
 * Infers the ring visual style from `TokenDocument.ring` + flags.
 */
export function resolveRingStyle(token: TokenDocument): RingStylePreset {
  const custom = token.flags?.['delve']?.['ringStyle'];
  if (
    custom === 'brass' ||
    custom === 'obsidian' ||
    custom === 'runic' ||
    custom === 'double' ||
    custom === 'ornate'
  ) {
    return custom;
  }
  const fx = token.ring.effects;
  if (fx & RING_EFFECT_FLAGS.BACKGROUND_WAVE) return 'runic';
  if (fx & RING_EFFECT_FLAGS.RING_PULSE) return 'ornate';
  if (fx & RING_EFFECT_FLAGS.RING_GRADIENT) return 'brass';
  return 'double';
}

/**
 * Generates a self-contained SVG data URI preview for the built-in Token Ring Editor / Generator
 * (reusing Delve Token Maker layered composition: background -> subject -> styled ring).
 */
export function generateRingPreviewSvg(options: {
  style: RingStylePreset;
  ringColor: string;
  backgroundColor: string;
  initials: string;
  popOut?: boolean;
}): string {
  const safeInitials = options.initials
    .slice(0, 2)
    .toUpperCase()
    .replace(/[<>&"]/g, '');
  const runicTicks =
    options.style === 'runic' || options.style === 'ornate'
      ? Array.from({ length: 12 }, (_, i) => {
          const angle = (i * 30 * Math.PI) / 180;
          const x1 = 64 + Math.cos(angle) * 48;
          const y1 = 64 + Math.sin(angle) * 48;
          const x2 = 64 + Math.cos(angle) * 56;
          const y2 = 64 + Math.sin(angle) * 56;
          return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${options.ringColor}" stroke-width="2" opacity="0.85"/>`;
        }).join('')
      : '';
  const doubleCircle =
    options.style === 'double' || options.style === 'brass' || options.style === 'ornate'
      ? `<circle cx="64" cy="64" r="46" fill="none" stroke="${options.ringColor}" stroke-width="2" opacity="0.55"/>`
      : '';
  const popOutCrest = options.popOut
    ? `<circle cx="64" cy="48" r="24" fill="${options.ringColor}" opacity="0.22"/>`
    : '';

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">',
    `<circle cx="64" cy="64" r="54" fill="${options.backgroundColor}"/>`,
    popOutCrest,
    `<circle cx="64" cy="64" r="54" fill="none" stroke="${options.ringColor}" stroke-width="8"/>`,
    doubleCircle,
    runicTicks,
    `<text x="64" y="74" text-anchor="middle" font-family="Inter,sans-serif" font-weight="700" font-size="34" fill="#e6e4e0">${safeInitials}</text>`,
    '</svg>',
  ].join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Manages Dynamic Token Rings, reactive damage/heal/turn/target/status flashes,
 * and automatic animation lifecycle so idle GPU stays at 0%.
 */
export class DynamicRingController {
  private readonly flashes = new Map<string, ActiveRingFlash>();
  private activeTurnTokenIds = new Set<string>();

  triggerFlash(
    tokenId: string,
    type: RingFlashType,
    options?: { color?: number; durationMs?: number; intensity?: number; nowMs?: number },
  ): ActiveRingFlash {
    const now = options?.nowMs ?? performance.now();
    const defaultDuration = type === 'damage' || type === 'heal' ? 520 : 420;
    const flash: ActiveRingFlash = {
      tokenId,
      type,
      color: options?.color ?? FLASH_DEFAULT_COLORS[type],
      startedAt: now,
      durationMs: Math.max(80, options?.durationMs ?? defaultDuration),
      intensity: clamp(options?.intensity ?? 1, 0.1, 1),
    };
    this.flashes.set(tokenId, flash);
    return flash;
  }

  setActiveTurnToken(tokenId: string | null, nowMs = performance.now()): void {
    this.setActiveTurnTokens(tokenId ? [tokenId] : [], nowMs);
  }

  /** Marks one or more tokens as taking the current turn (multi-segment troops share a turn marker). */
  setActiveTurnTokens(tokenIds: readonly string[], nowMs = performance.now()): void {
    const prev = this.activeTurnTokenIds;
    const next = new Set(tokenIds);
    this.activeTurnTokenIds = next;
    for (const id of next) {
      if (!prev.has(id)) {
        this.triggerFlash(id, 'turn', { durationMs: 650, nowMs });
      }
    }
  }

  getActiveTurnTokenId(): string | null {
    for (const id of this.activeTurnTokenIds) return id;
    return null;
  }

  getActiveTurnTokenIds(): readonly string[] {
    return [...this.activeTurnTokenIds];
  }

  /**
   * Prunes expired transient flashes and reports whether the canvas needs another animation frame.
   * Returns `false` in idle so OnDemandRenderScheduler sleeps at 0% GPU!
   */
  hasActiveAnimations(nowMs: number, profile: PerformanceProfile): boolean {
    for (const [id, flash] of this.flashes.entries()) {
      const effectiveDur = profile === 'eco' ? Math.min(200, flash.durationMs) : flash.durationMs;
      if (nowMs - flash.startedAt >= effectiveDur) {
        this.flashes.delete(id);
      }
    }
    return this.flashes.size > 0;
  }

  evaluate(
    token: TokenDocument,
    nowMs: number,
    profile: PerformanceProfile,
    fallbackColor: number,
  ): EvaluatedTokenRing {
    const enabled = token.ring.enabled;
    const style = resolveRingStyle(token);
    const ringColor = enabled ? parseHexColor(token.ring.ringColor, fallbackColor) : fallbackColor;
    const backgroundColor = enabled
      ? parseHexColor(token.ring.backgroundColor, 0x242427)
      : 0x242427;

    const isActiveTurn = this.activeTurnTokenIds.has(token.id);
    const turnPulseAlpha = isActiveTurn
      ? profile === 'eco'
        ? 0.85
        : 0.55 + 0.35 * Math.sin(nowMs * 0.005)
      : 0;

    let flashColor: number | null = null;
    let flashAlpha = 0;
    let scaleBoost = 1;

    const flash = this.flashes.get(token.id);
    if (flash) {
      const effectiveDur = profile === 'eco' ? Math.min(200, flash.durationMs) : flash.durationMs;
      const t = (nowMs - flash.startedAt) / effectiveDur;
      if (t >= 1) {
        this.flashes.delete(token.id);
      } else if (t >= 0) {
        // Fast attack, smooth ease-out decay
        const env = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
        flashColor = flash.color;
        flashAlpha = clamp(env * flash.intensity, 0, 1);
        if (
          profile !== 'eco' &&
          (flash.type === 'damage' || flash.type === 'heal' || flash.type === 'turn')
        ) {
          scaleBoost = 1 + 0.08 * Math.sin(t * Math.PI);
        }
      }
    }

    return {
      enabled,
      style,
      ringColor,
      backgroundColor,
      subjectSrc: token.ring.subjectSrc ?? null,
      subjectScale: clamp(token.ring.subjectScale ?? 1, 0.4, 2.5),
      popOut: Boolean(enabled && token.ring.effects & RING_EFFECT_FLAGS.POP_OUT),
      hasGradient: Boolean(enabled && token.ring.effects & RING_EFFECT_FLAGS.RING_GRADIENT),
      hasBackgroundWave: Boolean(
        enabled && profile !== 'eco' && token.ring.effects & RING_EFFECT_FLAGS.BACKGROUND_WAVE,
      ),
      isActiveTurn,
      turnPulseAlpha,
      flashColor,
      flashAlpha,
      scaleBoost,
    };
  }

  clear(): void {
    this.flashes.clear();
    this.activeTurnTokenIds.clear();
  }
}
