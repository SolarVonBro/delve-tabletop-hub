import type { SpellDefinitionInput } from './heightening.js';

/**
 * PF2e Spell Area -> MeasuredTemplate Adapter & Real-Time / Combat-Round Duration Tracker:
 * - Converts PF2e spell areas (`burst`, `cone`, `emanation`, `line`, `square`) into
 *   canvas-ready `MeasuredTemplate` specifications.
 * - Tracks spell & effect durations across BOTH **Combat Tracker rounds/turns** and
 *   **World Time (seconds)** (`1 round = 6 s`, `1 min = 60 s`, `1 hour = 3600 s`, `1 day = 86400 s`).
 * - Tracks **Sustained** spells: automatically expires at end of caster's turn unless `sustainEffect()` was called!
 */

export interface SpellTemplateDescriptor {
  readonly t: 'circle' | 'cone' | 'ray' | 'rect';
  readonly distance: number;
  readonly angle?: number;
  readonly width?: number;
  readonly emanation?: boolean;
}

export function spellAreaToTemplateDescriptor(
  area: SpellDefinitionInput['area'],
): SpellTemplateDescriptor | null {
  if (!area || area.value <= 0) return null;
  switch (area.type) {
    case 'burst':
      return { t: 'circle', distance: area.value, emanation: false };
    case 'emanation':
      return { t: 'circle', distance: area.value, emanation: true };
    case 'cone':
      return { t: 'cone', distance: area.value, angle: 90 };
    case 'line':
      return { t: 'ray', distance: area.value, width: 5 };
    case 'square':
      return { t: 'rect', distance: area.value };
  }
}

export type DurationUnit = 'rounds' | 'minutes' | 'hours' | 'days' | 'encounter' | 'unlimited';

export const DURATION_UNIT_SECONDS: Record<Exclude<DurationUnit, 'encounter' | 'unlimited'>, number> = {
  rounds: 6,
  minutes: 60,
  hours: 3600,
  days: 86400,
};

export function durationToSeconds(value: number, unit: DurationUnit): number | null {
  if (unit === 'unlimited' || unit === 'encounter' || value < 0) return null;
  return Math.max(0, Math.trunc(value)) * DURATION_UNIT_SECONDS[unit];
}

export interface TrackedTimedEffect {
  readonly id: string;
  readonly name: string;
  readonly actorId: string;
  readonly casterId?: string;
  readonly unit: DurationUnit;
  readonly value: number;
  readonly startWorldTime: number;
  readonly expiresAtWorldTime: number | null;
  readonly remainingRounds: number | null;
  readonly expiryTiming: 'turn-start' | 'turn-end' | 'round-end';
  readonly sustained: boolean;
  readonly sustainedThisRound: boolean;
  readonly expired: boolean;
}

export function createTrackedEffect(input: {
  id: string;
  name: string;
  actorId: string;
  casterId?: string;
  value: number;
  unit: DurationUnit;
  currentWorldTime: number;
  expiryTiming?: 'turn-start' | 'turn-end' | 'round-end';
  sustained?: boolean;
}): TrackedTimedEffect {
  const secs = durationToSeconds(input.value, input.unit);
  const remainingRounds =
    secs !== null ? Math.ceil(secs / 6) : null;

  return {
    id: input.id,
    name: input.name,
    actorId: input.actorId,
    casterId: input.casterId ?? input.actorId,
    unit: input.unit,
    value: input.value,
    startWorldTime: input.currentWorldTime,
    expiresAtWorldTime: secs !== null ? input.currentWorldTime + secs : null,
    remainingRounds,
    expiryTiming: input.expiryTiming ?? 'turn-start',
    sustained: Boolean(input.sustained),
    sustainedThisRound: Boolean(input.sustained), // active on the round it was cast
    expired: false,
  };
}

/**
 * Tracks active timed spell & buff durations across combat rounds AND world-time advancement.
 */
export class Pf2eDurationTracker {
  private readonly effects = new Map<string, TrackedTimedEffect>();

  add(effect: TrackedTimedEffect): void {
    this.effects.set(effect.id, effect);
  }

  remove(id: string): boolean {
    return this.effects.delete(id);
  }

  getAll(): TrackedTimedEffect[] {
    return Array.from(this.effects.values());
  }

  getActiveForActor(actorId: string): TrackedTimedEffect[] {
    return this.getAll().filter((e) => e.actorId === actorId && !e.expired);
  }

  /** Marks a Sustained spell as sustained during the caster's current turn (extends until next turn). */
  sustainEffect(effectId: string): boolean {
    const eff = this.effects.get(effectId);
    if (!eff || eff.expired || !eff.sustained) return false;
    this.effects.set(effectId, { ...eff, sustainedThisRound: true });
    return true;
  }

  /**
   * Called on combat turn start / turn end for `actorId`:
   * - Decrements round-based durations matching `expiryTiming`.
   * - On caster's `turn-start`, resets `sustainedThisRound = false` so the caster must Sustain this turn.
   * - On caster's `turn-end`, expires any Sustained effect that was NOT sustained this turn!
   */
  onCombatTurn(
    actorId: string,
    timing: 'turn-start' | 'turn-end',
  ): { expiredIds: string[] } {
    const expiredIds: string[] = [];

    for (const [id, eff] of Array.from(this.effects.entries())) {
      if (eff.expired) continue;
      const ownerId = eff.casterId ?? eff.actorId;
      if (ownerId !== actorId) continue;

      let next = eff;

      // Sustained spell lifecycle
      if (eff.sustained) {
        if (timing === 'turn-start') {
          next = { ...next, sustainedThisRound: false };
        } else if (timing === 'turn-end' && !next.sustainedThisRound) {
          next = { ...next, expired: true, remainingRounds: 0 };
          this.effects.set(id, next);
          expiredIds.push(id);
          continue;
        }
      }

      // Round countdown
      if (next.expiryTiming === timing && next.remainingRounds !== null) {
        const rem = next.remainingRounds - 1;
        if (rem <= 0) {
          next = { ...next, remainingRounds: 0, expired: true };
          expiredIds.push(id);
        } else {
          next = { ...next, remainingRounds: rem };
        }
      }

      this.effects.set(id, next);
    }

    return { expiredIds };
  }

  /** Called when combat ends: expires all `unit: 'encounter'` effects. */
  onCombatEnd(): { expiredIds: string[] } {
    const expiredIds: string[] = [];
    for (const [id, eff] of Array.from(this.effects.entries())) {
      if (!eff.expired && eff.unit === 'encounter') {
        this.effects.set(id, { ...eff, expired: true });
        expiredIds.push(id);
      }
    }
    return { expiredIds };
  }

  /**
   * Advances world time (e.g. +600s for 10-minute exploration / Refocus / Treat Wounds,
   * or +28800s for 8-hour rest) and expires all effects whose timestamp has passed!
   */
  onWorldTimeAdvance(newWorldTime: number): { expiredIds: string[] } {
    const expiredIds: string[] = [];
    for (const [id, eff] of Array.from(this.effects.entries())) {
      if (eff.expired || eff.expiresAtWorldTime === null) continue;
      if (newWorldTime >= eff.expiresAtWorldTime) {
        this.effects.set(id, { ...eff, expired: true, remainingRounds: 0 });
        expiredIds.push(id);
      } else {
        const remSec = eff.expiresAtWorldTime - newWorldTime;
        this.effects.set(id, { ...eff, remainingRounds: Math.ceil(remSec / 6) });
      }
    }
    return { expiredIds };
  }
}
