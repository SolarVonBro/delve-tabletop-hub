import { DiceEngine, cloneDefault, type ActorDocument, type RandomSource } from '@delve/shared';
import type { DegreeOfSuccess, Rarity } from '../constants/index.js';
import { calculateRecallKnowledgeDC } from '../actors/dcMath.js';
import {
  applyConditionToMap,
  processTurnEndConditions,
  processTurnStartConditions,
  removeConditionFromMap,
  type ConditionMap,
  type TurnEndConditionUpdate,
  type TurnStartActionBudget,
} from '../conditions/index.js';
import type { FastHealingEntry } from '../rules/elements/index.js';
import { calculateDegreeOfSuccess } from '../rules/modifiers/index.js';
import type { IwrProfile } from './iwr.js';
import {
  processPersistentDamageTurnEnd,
  type PersistentDamageEntry,
  type PersistentDamageTurnResult,
} from './persistentDamage.js';

/**
 * PF2e Remaster Vitals & Subsystem Automation:
 * - Dying / Wounded / Doomed + Recovery Check + Hero Point Stabilization
 * - Afflictions (Diseases, Poisons, Curses) with Stages, Onset & Virulent trait
 * - Counteract Rank Calculator (GM Core exact rules)
 * - Recall Knowledge Blind GM Check (auto-DC by level, rarity, Lore discount & attempt escalation)
 * - Rest for the Night (character & full party)
 * - Turn-Start & Turn-End Combat Lifecycle Automation
 */

// ---------------------------------------------------------------------------
// 1. Dying / Wounded / Doomed & Recovery Check
// ---------------------------------------------------------------------------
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

export interface RecoveryCheckResult extends VitalsUpdateResult {
  readonly dc: number;
  readonly rolled: number;
  readonly degree: DegreeOfSuccess;
}

/**
 * PF2e Remaster Recovery Check at start of turn (`DC 10 + Dying`):
 * - Critical Success: `Dying - 2`
 * - Success: `Dying - 1`
 * - Failure: `Dying + 1`
 * - Critical Failure: `Dying + 2`
 * Reaching `Dying <= 0` stabilizes the creature and increments `Wounded + 1`.
 */
export function rollRecoveryCheck(
  current: VitalsState,
  options: { rng?: RandomSource } = {},
): RecoveryCheckResult {
  const threshold = getDyingDeathThreshold(current.doomed);
  const dc = 10 + Math.max(1, current.dying);
  const engine = new DiceEngine(options.rng);
  const rolled = engine.roll('1d20').total;
  const deg = calculateDegreeOfSuccess(rolled, dc, rolled);

  const delta =
    deg.degree === 'criticalSuccess'
      ? -2
      : deg.degree === 'success'
        ? -1
        : deg.degree === 'failure'
          ? 1
          : 2;

  const rawDying = Math.max(0, current.dying + delta);
  const stabilized = current.dying > 0 && rawDying === 0;
  const nextWounded = stabilized ? current.wounded + 1 : current.wounded;
  const isDead = rawDying >= threshold;

  return {
    dc,
    rolled,
    degree: deg.degree,
    vitals: {
      ...current,
      dying: rawDying,
      wounded: nextWounded,
    },
    isDead,
    stabilized,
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
// 2. Afflictions (Diseases, Poisons, Curses)
// ---------------------------------------------------------------------------
export interface AfflictionStageSpec {
  readonly stage: number;
  readonly durationSeconds: number;
  readonly damage?: string;
  readonly damageType?: string;
  readonly conditions?: readonly string[];
  readonly description?: string;
}

export interface AfflictionState {
  readonly id: string;
  readonly name: string;
  readonly category: 'disease' | 'poison' | 'curse';
  readonly saveType: 'fortitude' | 'reflex' | 'will';
  readonly saveDC: number;
  readonly virulent?: boolean;
  readonly onsetSeconds?: number;
  readonly onsetRemainingSeconds: number;
  readonly stage: number; // 0 = exposed/onset or cured, 1..N = active stage
  readonly stageRemainingSeconds: number;
  /** Tracks first success on virulent afflictions (virulent requires 2 consecutive successes to drop 1 stage). */
  readonly virulentSuccesses: number;
  readonly stages: readonly AfflictionStageSpec[];
}

export interface AfflictionSaveOutcome {
  readonly updated: AfflictionState;
  readonly rolled: number;
  readonly total: number;
  readonly degree: DegreeOfSuccess;
  readonly previousStage: number;
  readonly newStage: number;
  readonly cured: boolean;
  readonly activeStageSpec: AfflictionStageSpec | null;
}

/**
 * Resolves a saving throw against an Affliction (Disease / Poison / Curse),
 * including Virulent rules and automatic stage progression / cure!
 */
export function evaluateAfflictionSave(
  state: AfflictionState,
  saveModifier: number,
  options: { rng?: RandomSource } = {},
): AfflictionSaveOutcome {
  const engine = new DiceEngine(options.rng);
  const nat = engine.roll('1d20').total;
  const total = nat + saveModifier;
  const deg = calculateDegreeOfSuccess(total, state.saveDC, nat);
  const maxStage = state.stages.length;

  let nextStage = state.stage;
  let virulentSucc = state.virulentSuccesses;

  if (state.stage === 0) {
    // Initial saving throw against exposure
    if (deg.degree === 'failure') nextStage = Math.min(maxStage, 1);
    else if (deg.degree === 'criticalFailure') nextStage = Math.min(maxStage, 2);
    else nextStage = 0; // resisted exposure!
  } else {
    if (deg.degree === 'criticalSuccess') {
      virulentSucc = 0;
      nextStage = Math.max(0, state.stage - (state.virulent ? 1 : 2));
    } else if (deg.degree === 'success') {
      if (state.virulent) {
        virulentSucc += 1;
        if (virulentSucc >= 2) {
          nextStage = Math.max(0, state.stage - 1);
          virulentSucc = 0;
        }
      } else {
        nextStage = Math.max(0, state.stage - 1);
      }
    } else if (deg.degree === 'failure') {
      virulentSucc = 0;
      nextStage = Math.min(maxStage, state.stage + 1);
    } else {
      virulentSucc = 0;
      nextStage = Math.min(maxStage, state.stage + 2);
    }
  }

  const cured = nextStage <= 0;
  const activeStageSpec = cured ? null : (state.stages[nextStage - 1] ?? null);

  return {
    updated: {
      ...state,
      stage: nextStage,
      onsetRemainingSeconds: 0,
      stageRemainingSeconds: activeStageSpec?.durationSeconds ?? 0,
      virulentSuccesses: virulentSucc,
    },
    rolled: nat,
    total,
    degree: deg.degree,
    previousStage: state.stage,
    newStage: nextStage,
    cured,
    activeStageSpec,
  };
}

/**
 * Advances an affliction's onset/stage timer by `deltaSeconds` (e.g. `6` seconds per combat round)
 * and signals whether a new saving throw is now due!
 */
export function advanceAfflictionTimer(
  state: AfflictionState,
  deltaSeconds: number,
): { updated: AfflictionState; saveDue: boolean } {
  const dt = Math.max(0, deltaSeconds);
  if (state.onsetRemainingSeconds > 0) {
    const rem = Math.max(0, state.onsetRemainingSeconds - dt);
    return {
      updated: { ...state, onsetRemainingSeconds: rem },
      saveDue: rem === 0,
    };
  }
  if (state.stage <= 0) {
    return { updated: state, saveDue: false };
  }
  const rem = Math.max(0, state.stageRemainingSeconds - dt);
  return {
    updated: { ...state, stageRemainingSeconds: rem },
    saveDue: rem === 0,
  };
}

// ---------------------------------------------------------------------------
// 3. Counteract Calculator (PF2e Remaster GM Core Exact Rules)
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

// ---------------------------------------------------------------------------
// 4. Recall Knowledge Blind GM Check Automation
// ---------------------------------------------------------------------------
export interface RecallKnowledgeInput {
  readonly skillSlug: string;
  readonly skillModifier: number;
  readonly targetLevel: number;
  readonly targetRarity?: Rarity;
  readonly loreSpecificity?: 'none' | 'unspecific' | 'specific';
  /** Number of previous attempts on this target (0 = base, 1 = +2, 2 = +5, 3+ = +10). */
  readonly previousAttempts?: number;
  readonly proficiencyWithoutLevel?: boolean;
  readonly rng?: RandomSource;
}

export interface RecallKnowledgeResult {
  readonly rollMode: 'blindroll';
  readonly skillSlug: string;
  readonly dc: number;
  readonly naturalDie: number;
  readonly total: number;
  readonly degree: DegreeOfSuccess;
  readonly gmHintRu: string;
  readonly gmHintEn: string;
}

const ATTEMPT_ESCALATION = [0, 2, 5, 10] as const;

export function executeRecallKnowledge(input: RecallKnowledgeInput): RecallKnowledgeResult {
  const baseDc = calculateRecallKnowledgeDC(input.targetLevel, input.targetRarity ?? 'common', {
    proficiencyWithoutLevel: input.proficiencyWithoutLevel,
  });
  const loreAdjust =
    input.loreSpecificity === 'specific' ? -5 : input.loreSpecificity === 'unspecific' ? -2 : 0;
  const attemptIdx = Math.min(3, Math.max(0, Math.trunc(input.previousAttempts ?? 0)));
  const dc = Math.max(5, baseDc + loreAdjust + ATTEMPT_ESCALATION[attemptIdx]!);

  const engine = new DiceEngine(input.rng);
  const naturalDie = engine.roll('1d20').total;
  const total = naturalDie + input.skillModifier;
  const deg = calculateDegreeOfSuccess(total, dc, naturalDie);

  const hints: Record<DegreeOfSuccess, { ru: string; en: string }> = {
    criticalSuccess: {
      ru: 'Крит. успех: сообщите игроку 2 точных факта о существе (например, слабый спасбросок и слабость/способность).',
      en: 'Critical Success: Give the player 2 accurate facts about the creature.',
    },
    success: {
      ru: 'Успех: сообщите игроку 1 точный факт о существе.',
      en: 'Success: Give the player 1 accurate fact about the creature.',
    },
    failure: {
      ru: 'Провал: персонаж ничего не вспоминает (дальнейшие попытки этим же персонажем невозможны).',
      en: 'Failure: The character recalls nothing.',
    },
    criticalFailure: {
      ru: 'Крит. провал: сообщите игроку 1 правдоподобную ЛОЖНУЮ информацию.',
      en: 'Critical Failure: Give the player 1 piece of erroneous information.',
    },
  };

  return {
    rollMode: 'blindroll',
    skillSlug: input.skillSlug,
    dc,
    naturalDie,
    total,
    degree: deg.degree,
    gmHintRu: hints[deg.degree].ru,
    gmHintEn: hints[deg.degree].en,
  };
}

// ---------------------------------------------------------------------------
// 5. Rest for the Night (Character & Full Party)
// ---------------------------------------------------------------------------
export interface RestOutcome {
  readonly updatedActor: ActorDocument;
  readonly hpRestored: number;
  readonly drainedReduced: boolean;
  readonly doomedReduced: boolean;
  readonly fatiguedCleared: boolean;
  readonly focusRestored: number;
  readonly spellSlotsRestored: number;
}

/**
 * PF2e Remaster Rest for the Night:
 * - Restores `max(1, CON) * level` HP (×2 for a full 24h rest).
 * - Clears `Fatigued`, reduces `Drained` by 1 and `Doomed` by 1.
 * - Restores Focus Points to max, spellcasting entry slots to max, and daily action frequencies to max.
 */
export function restForTheNight(
  actor: ActorDocument,
  options: { fullDayRest?: boolean } = {},
): RestOutcome {
  const clone = cloneDefault(actor);
  const sys = clone.system as Record<string, unknown>;
  const details = (sys.details as { level?: number } | undefined) ?? {};
  const abilities = (sys.abilities as { con?: number } | undefined) ?? {};
  const attrs =
    (sys.attributes as
      | {
          hp?: { value: number; max?: number; temp?: number };
          focusPoints?: { value: number; max: number };
        }
      | undefined) ?? {};

  const level = Math.max(1, details.level ?? 1);
  const con = abilities.con ?? 0;
  const mult = options.fullDayRest ? 2 : 1;
  const healAmt = Math.max(1, con) * level * mult;

  let hpRestored = 0;
  if (attrs.hp) {
    const prevHp = attrs.hp.value ?? 0;
    const maxHp = attrs.hp.max ?? prevHp + healAmt;
    const nextHp = Math.min(maxHp, prevHp + healAmt);
    hpRestored = Math.max(0, nextHp - prevHp);
    attrs.hp.value = nextHp;
    attrs.hp.temp = 0;
  }

  let focusRestored = 0;
  if (attrs.focusPoints) {
    const prev = attrs.focusPoints.value ?? 0;
    const max = attrs.focusPoints.max ?? 0;
    focusRestored = Math.max(0, max - prev);
    attrs.focusPoints.value = max;
  }

  // Conditions: clear Fatigued, reduce Drained & Doomed by 1
  const conds: ConditionMap = { ...((sys.conditions as ConditionMap | undefined) ?? {}) };
  let fatiguedCleared = false;
  let drainedReduced = false;
  let doomedReduced = false;

  if (conds['fatigued']) {
    delete conds['fatigued'];
    fatiguedCleared = true;
  }
  if (typeof conds['drained'] === 'number' && conds['drained'] > 0) {
    drainedReduced = true;
    if (conds['drained'] <= 1) delete conds['drained'];
    else conds['drained'] -= 1;
  }
  if (typeof conds['doomed'] === 'number' && conds['doomed'] > 0) {
    doomedReduced = true;
    if (conds['doomed'] <= 1) delete conds['doomed'];
    else conds['doomed'] -= 1;
  }
  sys.conditions = conds;

  // Restore spellcasting slots & daily frequencies on embedded items
  let spellSlotsRestored = 0;
  for (const item of clone.items) {
    if (item.type === 'spellcastingEntry') {
      const slots = item.system.slots as Record<string, { value: number; max: number }> | undefined;
      if (slots) {
        for (const slot of Object.values(slots)) {
          if (slot.value < slot.max) {
            spellSlotsRestored += slot.max - slot.value;
            slot.value = slot.max;
          }
        }
      }
    } else if (item.type === 'action') {
      const freq = item.system.frequency as
        { value: number; max: number; per?: string } | null | undefined;
      if (freq && freq.per === 'day') {
        freq.value = freq.max;
      }
    }
  }

  return {
    updatedActor: clone,
    hpRestored,
    drainedReduced,
    doomedReduced,
    fatiguedCleared,
    focusRestored,
    spellSlotsRestored,
  };
}

// ---------------------------------------------------------------------------
// 6. Combat Turn-Start & Turn-End Lifecycle Automation
// ---------------------------------------------------------------------------
export interface TurnStartAutomationResult {
  readonly actionBudget: TurnStartActionBudget;
  readonly fastHealingApplied: number;
  readonly recoveryCheck: RecoveryCheckResult | null;
  readonly updatedVitals: VitalsState;
  readonly updatedConditions: ConditionMap;
}

export function runCombatTurnStart(input: {
  vitals: VitalsState;
  conditions: Readonly<ConditionMap>;
  fastHealing?: readonly FastHealingEntry[];
  deactivatedDamageTypes?: readonly string[];
  rng?: RandomSource;
}): TurnStartAutomationResult {
  let vitals = { ...input.vitals };
  let conds: ConditionMap = { ...input.conditions };
  const deactivated = new Set((input.deactivatedDamageTypes ?? []).map((d) => d.toLowerCase()));

  // 1. Fast Healing & Regeneration (unless deactivated by fire/acid etc.)
  let fastHealingApplied = 0;
  if (vitals.hp > 0 || (input.fastHealing ?? []).some((fh) => fh.type === 'regeneration')) {
    let bestHeal = 0;
    for (const fh of input.fastHealing ?? []) {
      if (fh.deactivatedBy.some((t) => deactivated.has(t))) continue;
      if (fh.type === 'fast-healing' && vitals.hp <= 0) continue;
      if (fh.value > bestHeal) bestHeal = fh.value;
    }
    if (bestHeal > 0) {
      const healed = applyHealingToVitals(vitals, bestHeal);
      fastHealingApplied = healed.vitals.hp - vitals.hp;
      vitals = healed.vitals;
    }
  }

  // 2. Recovery Check if Dying > 0
  let recoveryCheck: RecoveryCheckResult | null = null;
  if (vitals.dying > 0) {
    recoveryCheck = rollRecoveryCheck(vitals, { rng: input.rng });
    vitals = recoveryCheck.vitals;
    if (vitals.dying === 0) {
      conds = removeConditionFromMap(conds, 'dying');
      if (vitals.wounded > 0) conds = applyConditionToMap(conds, 'wounded', vitals.wounded);
    } else {
      conds = applyConditionToMap(conds, 'dying', vitals.dying);
    }
  }

  // 3. Action Budget (Slowed / Stunned / Quickened)
  const actionBudget = processTurnStartConditions(conds);

  return {
    actionBudget,
    fastHealingApplied,
    recoveryCheck,
    updatedVitals: vitals,
    updatedConditions: actionBudget.updatedConditions,
  };
}

export interface TurnEndAutomationResult {
  readonly persistentDamage: PersistentDamageTurnResult;
  readonly conditionUpdates: TurnEndConditionUpdate;
  readonly updatedVitals: VitalsState;
  readonly updatedConditions: ConditionMap;
}

export function runCombatTurnEnd(input: {
  vitals: VitalsState;
  conditions: Readonly<ConditionMap>;
  persistentDamage: readonly PersistentDamageEntry[];
  iwrProfile: IwrProfile;
  rng?: RandomSource;
}): TurnEndAutomationResult {
  // 1. Persistent Damage + IWR + Flat Recovery Checks
  const pd = processPersistentDamageTurnEnd(input.persistentDamage, input.iwrProfile, {
    rng: input.rng,
  });

  let vitals = { ...input.vitals };
  let conds: ConditionMap = { ...input.conditions };

  if (pd.totalDamageTaken > 0) {
    const dmgRes = applyDamageToVitals(vitals, pd.totalDamageTaken);
    vitals = dmgRes.vitals;
    if (vitals.dying > 0) {
      conds = applyConditionToMap(conds, 'dying', vitals.dying);
    }
  }

  // 2. Auto-decrement Frightened N at end of turn
  const condUpdates = processTurnEndConditions(conds);

  return {
    persistentDamage: pd,
    conditionUpdates: condUpdates,
    updatedVitals: vitals,
    updatedConditions: condUpdates.updatedConditions,
  };
}
