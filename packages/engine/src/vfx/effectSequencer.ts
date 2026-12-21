import type { PerformanceProfile } from '@delve/shared';
import type { Point } from '../math/index.js';
import {
  AssetEffectPackRegistry,
  EFFECT_PALETTES,
  type EffectSpec,
  type EffectTrajectoryMode,
  type ProceduralEffectType,
} from './effectTypes.js';

interface DraftStep {
  effect: ProceduralEffectType;
  mode?: EffectTrajectoryMode;
  from: Point;
  to?: Point;
  radiusPx?: number;
  coneAngleDeg?: number;
  colorOverride?: number;
  assetKey?: string;
  durationMs?: number;
  delayMs?: number;
  waitForPrevious?: boolean;
  onComplete?: () => void;
}

/**
 * Fluent Sequencer-like builder (`sequencer.sequence().effect('fire').atLocation(a).stretchTo(b).thenEffect(...).play()`).
 */
export class EffectSequenceBuilder {
  private readonly steps: DraftStep[] = [];
  private readonly sequencer: EffectSequencer;

  constructor(sequencer: EffectSequencer) {
    this.sequencer = sequencer;
  }

  effect(
    type: ProceduralEffectType,
    options?: {
      mode?: EffectTrajectoryMode;
      radiusPx?: number;
      coneAngleDeg?: number;
      assetKey?: string;
      colorOverride?: number;
    },
  ): this {
    this.steps.push({
      effect: type,
      mode: options?.mode,
      from: { x: 0, y: 0 },
      radiusPx: options?.radiusPx,
      coneAngleDeg: options?.coneAngleDeg,
      assetKey: options?.assetKey,
      colorOverride: options?.colorOverride,
      waitForPrevious: false,
    });
    return this;
  }

  thenEffect(
    type: ProceduralEffectType,
    options?: {
      mode?: EffectTrajectoryMode;
      radiusPx?: number;
      coneAngleDeg?: number;
      assetKey?: string;
      colorOverride?: number;
    },
  ): this {
    this.effect(type, options);
    this.currentStep().waitForPrevious = true;
    return this;
  }

  atLocation(point: Point): this {
    this.currentStep().from = { x: point.x, y: point.y };
    return this;
  }

  stretchTo(point: Point): this {
    this.currentStep().to = { x: point.x, y: point.y };
    return this;
  }

  duration(ms: number): this {
    this.currentStep().durationMs = Math.max(60, ms);
    return this;
  }

  delay(ms: number): this {
    this.currentStep().delayMs = Math.max(0, ms);
    return this;
  }

  onComplete(cb: () => void): this {
    this.currentStep().onComplete = cb;
    return this;
  }

  play(nowMs = performance.now()): EffectSpec[] {
    return this.sequencer.enqueueSteps(this.steps, nowMs);
  }

  private currentStep(): DraftStep {
    if (this.steps.length === 0) {
      throw new Error('Call .effect(...) before configuring step properties.');
    }
    return this.steps[this.steps.length - 1]!;
  }
}

export interface EvaluatedEffect {
  spec: EffectSpec;
  /** Normalized progress `[0..1]` inside the active duration. */
  progress: number;
  active: boolean;
}

/**
 * Declarative VFX Sequencer managing active spell/attack animations,
 * respecting `PerformanceProfile` (`ultra`/`balanced`/`eco`) and returning cleanly to 0% GPU idle.
 */
export class EffectSequencer {
  public readonly packs = new AssetEffectPackRegistry();
  private readonly active: EffectSpec[] = [];
  private profile: PerformanceProfile = 'balanced';
  private nextId = 1;
  private readonly onWake?: () => void;

  constructor(options?: { profile?: PerformanceProfile; onWake?: () => void }) {
    this.profile = options?.profile ?? 'balanced';
    this.onWake = options?.onWake;
  }

  setProfile(profile: PerformanceProfile): void {
    this.profile = profile;
  }

  sequence(): EffectSequenceBuilder {
    return new EffectSequenceBuilder(this);
  }

  /** @internal */
  enqueueSteps(steps: readonly DraftStep[], nowMs: number): EffectSpec[] {
    const spawned: EffectSpec[] = [];
    let chainCursorMs = 0;

    for (const step of steps) {
      const palette = EFFECT_PALETTES[step.effect];
      const baseDur = step.durationMs ?? palette.defaultDurationMs;
      // Eco profile uses snappy, minimal-overhead indicators (<= 180 ms)
      const effectiveDur =
        this.profile === 'eco' ? Math.min(180, Math.round(baseDur * 0.45)) : baseDur;

      const resolvedAsset =
        step.assetKey && this.profile !== 'eco' ? this.packs.resolve(step.assetKey) : null;

      const delayMs = (step.waitForPrevious ? chainCursorMs : 0) + (step.delayMs ?? 0);
      const spec: EffectSpec = {
        id: `vfx_${this.nextId++}`,
        effect: step.effect,
        mode: step.mode ?? resolvedAsset?.mode ?? palette.defaultMode,
        from: { ...step.from },
        to: step.to ? { ...step.to } : undefined,
        radiusPx: step.radiusPx ?? palette.defaultRadiusPx,
        coneAngleDeg: step.coneAngleDeg ?? 60,
        colorOverride: step.colorOverride,
        assetUrl: resolvedAsset?.url,
        durationMs: effectiveDur,
        delayMs,
        startedAt: nowMs,
        seed: this.nextId * 7919,
        onComplete: step.onComplete,
      };
      this.active.push(spec);
      spawned.push(spec);
      chainCursorMs = delayMs + effectiveDur;
    }

    if (spawned.length > 0) {
      this.onWake?.();
    }
    return spawned;
  }

  /**
   * Evaluates all currently active effects at `nowMs`, pruning finished ones BEFORE invoking `onComplete`
   * so re-entrant callbacks (e.g. `syncAnimationLeases()` -> `hasActiveEffects()`) never recurse.
   */
  evaluate(nowMs: number): EvaluatedEffect[] {
    const out: EvaluatedEffect[] = [];
    const remaining: EffectSpec[] = [];
    const completed: Array<() => void> = [];

    for (const spec of this.active) {
      const elapsed = nowMs - spec.startedAt - spec.delayMs;
      if (elapsed < 0) {
        remaining.push(spec);
        continue;
      }
      if (elapsed >= spec.durationMs) {
        if (spec.onComplete) {
          completed.push(spec.onComplete);
          spec.onComplete = undefined;
        }
        continue;
      }
      remaining.push(spec);
      out.push({
        spec,
        progress: elapsed / spec.durationMs,
        active: true,
      });
    }

    this.active.length = 0;
    this.active.push(...remaining);

    for (const cb of completed) {
      cb();
    }
    return out;
  }

  hasActiveEffects(nowMs = performance.now()): boolean {
    if (this.active.length === 0) return false;
    let anyLive = false;
    const remaining: EffectSpec[] = [];
    const completed: Array<() => void> = [];
    for (const spec of this.active) {
      const elapsed = nowMs - spec.startedAt - spec.delayMs;
      if (elapsed >= spec.durationMs) {
        if (spec.onComplete) {
          completed.push(spec.onComplete);
          spec.onComplete = undefined;
        }
      } else {
        remaining.push(spec);
        anyLive = true;
      }
    }
    this.active.length = 0;
    this.active.push(...remaining);

    for (const cb of completed) {
      cb();
    }
    return anyLive;
  }

  getActiveCount(): number {
    return this.active.length;
  }

  clear(): void {
    this.active.length = 0;
  }
}
