import type { DegreeOfSuccess } from '../constants/index.js';

/** Dying, wounded, doomed and the arithmetic of counteracting. */

export interface VitalsState {
  readonly hp: number;
  readonly maxHp: number;
  readonly tempHp: number;
  readonly dying: number;
  readonly wounded: number;
  readonly doomed: number;
  readonly heroPoints: number;
  readonly unconscious: boolean;
}

export interface VitalsUpdateResult {
  readonly vitals: VitalsState;
  readonly isDead: boolean;
  readonly stabilized: boolean;
  readonly dyingThreshold: number;
}

export function getDyingDeathThreshold(doomed: number): number {
  return Math.max(1, 4 - Math.max(0, Math.trunc(doomed)));
}

/**
 * Applies damage to a creature's HP/TempHP with full PF2e Dying/Wounded/Doomed automation:
 * - Absorbs TempHP first.
 * - Dropping to 0 HP applies `Unconscious` + `Dying = (isCritical ? 2 : 1) + Wounded`.
 * - Taking damage while already Dying increases `Dying` by `+1` (`+2` on Crit).
 * - Checks death when `Dying >= 4 - Doomed`.
 */
export function applyDamageToVitals(
  current: VitalsState,
  damage: number,
  options: { isCritical?: boolean; nonlethal?: boolean } = {},
): VitalsUpdateResult {
  const amt = Math.max(0, Math.trunc(damage));
  const threshold = getDyingDeathThreshold(current.doomed);

  const tempAbsorbed = Math.min(Math.max(0, current.tempHp), amt);
  const nextTemp = Math.max(0, current.tempHp - tempAbsorbed);
  const hpDmg = amt - tempAbsorbed;
  const nextHp = Math.max(0, current.hp - hpDmg);

  let nextDying = current.dying;
  let nextUnconscious = current.unconscious;

  if (hpDmg > 0 && nextHp === 0) {
    nextUnconscious = true;
    if (!options.nonlethal) {
      const inc = options.isCritical ? 2 : 1;
      if (current.dying > 0) {
        nextDying = current.dying + inc;
      } else {
        nextDying = inc + Math.max(0, current.wounded);
      }
    }
  }

  const isDead = nextDying >= threshold;
  return {
    vitals: {
      ...current,
      hp: nextHp,
      tempHp: nextTemp,
      dying: nextDying,
      unconscious: nextUnconscious,
    },
    isDead,
    stabilized: false,
    dyingThreshold: threshold,
  };
}

/**
 * Applies healing to a creature: waking from 0 HP clears `Dying` and `Unconscious` and increments `Wounded +1`.
 */
export function applyHealingToVitals(current: VitalsState, healing: number): VitalsUpdateResult {
  const amt = Math.max(0, Math.trunc(healing));
  const threshold = getDyingDeathThreshold(current.doomed);
  const nextHp = Math.min(current.maxHp, current.hp + amt);

  let nextDying = current.dying;
  let nextWounded = current.wounded;
  let nextUnconscious = current.unconscious;

  if (current.hp === 0 && nextHp > 0) {
    if (current.dying > 0) {
      nextDying = 0;
      nextWounded = current.wounded + 1;
    }
    nextUnconscious = false;
  }

  return {
    vitals: {
      ...current,
      hp: nextHp,
      dying: nextDying,
      wounded: nextWounded,
      unconscious: nextUnconscious,
    },
    isDead: false,
    stabilized: current.dying > 0 && nextDying === 0,
    dyingThreshold: threshold,
  };
}

/**
 * Heroic Recovery: Spends ALL remaining Hero Points (min 1) to clear `Dying` to 0 WITHOUT increasing `Wounded`!
 */
export function spendHeroPointsToStabilize(current: VitalsState): {
  ok: boolean;
  error?: string;
  vitals: VitalsState;
} {
  if (current.heroPoints < 1) {
    return {
      ok: false,
      error: 'Недостаточно Очков героизма (требуется минимум 1).',
      vitals: current,
    };
  }
  if (current.dying <= 0) {
    return { ok: false, error: 'Персонаж не находится при смерти.', vitals: current };
  }
  return {
    ok: true,
    vitals: {
      ...current,
      dying: 0,
      heroPoints: 0,
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Counteract Calculator (PF2e Remaster GM Core Exact Rules)
// ---------------------------------------------------------------------------
export interface CounteractResult {
  readonly succeeded: boolean;
  readonly maxCounteractableRank: number;
  readonly degree: DegreeOfSuccess;
}

export function evaluateCounteract(
  counteractRank: number,
  targetRank: number,
  degree: DegreeOfSuccess,
): CounteractResult {
  const cRank = Math.trunc(counteractRank);
  const tRank = Math.trunc(targetRank);

  let maxRank: number;
  if (degree === 'criticalSuccess') maxRank = cRank + 3;
  else if (degree === 'success') maxRank = cRank + 1;
  else if (degree === 'failure') maxRank = cRank - 1;
  else maxRank = -999;

  return {
    succeeded: tRank <= maxRank,
    maxCounteractableRank: maxRank,
    degree,
  };
}
