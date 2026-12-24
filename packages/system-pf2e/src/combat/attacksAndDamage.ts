import { DiceEngine, type RandomSource } from '@delve/shared';
import {
  DEGREE_OF_SUCCESS,
  DEGREE_OF_SUCCESS_LABELS,
  type DamageType,
} from '../constants/index.js';
import { expandConditionsWithDependencies, type ConditionMap } from '../conditions/index.js';
import type { StrikingRune } from '../inventory/index.js';
import {
  calculateDegreeOfSuccess,
  evaluatePredicate,
  expandSelector,
  inspectStatistic,
  type DegreeOfSuccessResult,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import type {
  DamageDiceEntry,
  DegreeAdjustmentAmount,
  DegreeOfSuccessAdjustmentEntry,
  MapRuleEntry,
  RollTwiceEntry,
} from '../rules/elements/index.js';
import type { DamageComponentInput } from './iwr.js';

/**
 * PF2e Remaster Combat Automation Engine:
 * - Pre-action Stealth/Condition Flat Checks (`Concealed` DC 5, `Hidden`/`Undetected` DC 11,
 *   `Dazzled` DC 5, `Stupefied N` DC 5+N, `Grabbed` manipulate DC 5).
 * - Roll Twice (Fortune / Misfortune with mutual cancellation).
 * - `AdjustDegreeOfSuccess` Rule Element integration (e.g. Evasion / Juggernaut).
 * - Full Strike & Weapon Traits automation: MAP (Standard / Agile / Flurry), `Sweep`, `Backswing`,
 *   `Forceful`, `Deadly dX`, `Fatal dX`, `Two-Hand dX`, `Modular`, `Splash`, `Scatter`, `Propulsive`,
 *   `Thrown`, `Nonlethal`, `Reach`, plus `DamageDice` (Sneak Attack, property runes) & CritSpec!
 */

// ---------------------------------------------------------------------------
// 1. Stealth & Condition Flat Checks
// ---------------------------------------------------------------------------
export interface RequiredFlatCheck {
  readonly reason: string;
  readonly reasonRu: string;
  readonly dc: number;
  readonly kind: 'targeting' | 'stupefied' | 'manipulate' | 'auditory';
}

export interface FlatCheckRollOutcome extends RequiredFlatCheck {
  readonly rolled: number;
  readonly passed: boolean;
}

export function collectRequiredFlatChecks(input: {
  attackerConditions?: Readonly<ConditionMap>;
  targetConditions?: Readonly<ConditionMap>;
  isSpell?: boolean;
  isManipulate?: boolean;
  isAuditory?: boolean;
}): RequiredFlatCheck[] {
  const checks: RequiredFlatCheck[] = [];
  const atk = expandConditionsWithDependencies(input.attackerConditions ?? {}).effective;
  const tgt = expandConditionsWithDependencies(input.targetConditions ?? {}).effective;

  // Targeting flat check: highest applicable among target Hidden/Undetected/Invisible (11), attacker Blinded (11),
  // target Concealed (5), attacker Dazzled (5)
  let targetingDc = 0;
  let targetingReason = '';
  let targetingReasonRu = '';

  if (tgt['hidden'] || tgt['undetected'] || tgt['unnoticed'] || tgt['invisible']) {
    targetingDc = 11;
    targetingReason = 'Target Hidden / Undetected';
    targetingReasonRu = 'Цель спрятана / необнаружена';
  } else if (atk['blinded']) {
    targetingDc = 11;
    targetingReason = 'Attacker Blinded';
    targetingReasonRu = 'Атакующий ослеплён';
  } else if (tgt['concealed']) {
    targetingDc = 5;
    targetingReason = 'Target Concealed';
    targetingReasonRu = 'Цель скрыта (туманно)';
  }

  if (atk['dazzled'] && targetingDc < 5) {
    targetingDc = 5;
    targetingReason = 'Attacker Dazzled';
    targetingReasonRu = 'Атакующий ошеломлён светом';
  }

  if (targetingDc > 0) {
    checks.push({
      reason: targetingReason,
      reasonRu: targetingReasonRu,
      dc: targetingDc,
      kind: 'targeting',
    });
  }

  // Stupefied flat check when casting a spell (DC 5 + Stupefied value)
  const stup = typeof atk['stupefied'] === 'number' ? (atk['stupefied'] as number) : 0;
  if (input.isSpell && stup > 0) {
    checks.push({
      reason: `Stupefied ${stup} (Spellcasting)`,
      reasonRu: `Одурманенность ${stup} (Сотворение заклинания)`,
      dc: 5 + stup,
      kind: 'stupefied',
    });
  }

  // Grabbed flat check for manipulate actions (DC 5)
  if (input.isManipulate && atk['grabbed']) {
    checks.push({
      reason: 'Grabbed (Manipulate action)',
      reasonRu: 'Схвачен (действие с трейтом манипуляция)',
      dc: 5,
      kind: 'manipulate',
    });
  }

  // Deafened flat check for auditory actions (DC 5)
  if (input.isAuditory && atk['deafened']) {
    checks.push({
      reason: 'Deafened (Auditory action)',
      reasonRu: 'Оглушён (слуховое действие)',
      dc: 5,
      kind: 'auditory',
    });
  }

  return checks;
}

export function rollRequiredFlatChecks(
  checks: readonly RequiredFlatCheck[],
  rng?: RandomSource,
): { allPassed: boolean; results: readonly FlatCheckRollOutcome[] } {
  const engine = new DiceEngine(rng);
  const results: FlatCheckRollOutcome[] = [];
  let allPassed = true;

  for (const ch of checks) {
    const rolled = engine.roll('1d20').total;
    const passed = rolled >= ch.dc;
    if (!passed) allPassed = false;
    results.push({ ...ch, rolled, passed });
  }

  return { allPassed, results };
}

// ---------------------------------------------------------------------------
// 2. Roll Twice (Fortune / Misfortune) & AdjustDegreeOfSuccess
// ---------------------------------------------------------------------------
export type EffectiveRollTwiceMode = 'normal' | 'higher' | 'lower';

export function resolveRollTwiceMode(
  selector: string,
  entries: readonly RollTwiceEntry[],
  rollOptions: ReadonlySet<string>,
): EffectiveRollTwiceMode {
  const domains = new Set(expandSelector(selector));
  let hasHigher = false;
  let hasLower = false;

  for (const e of entries) {
    if (!domains.has(e.selector)) continue;
    if (e.predicate.length > 0 && !evaluatePredicate(e.predicate, rollOptions)) continue;
    if (e.keep === 'higher') hasHigher = true;
    else hasLower = true;
  }

  // PF2e rule: Fortune and Misfortune cancel each other out!
  if (hasHigher && hasLower) return 'normal';
  if (hasHigher) return 'higher';
  if (hasLower) return 'lower';
  return 'normal';
}

function applySingleDegreeAdjustment(
  idx: 0 | 1 | 2 | 3,
  adj: DegreeAdjustmentAmount,
): 0 | 1 | 2 | 3 {
  switch (adj) {
    case 'one-degree-better':
      return Math.min(3, idx + 1) as 0 | 1 | 2 | 3;
    case 'two-degrees-better':
      return Math.min(3, idx + 2) as 0 | 1 | 2 | 3;
    case 'one-degree-worse':
      return Math.max(0, idx - 1) as 0 | 1 | 2 | 3;
    case 'two-degrees-worse':
      return Math.max(0, idx - 2) as 0 | 1 | 2 | 3;
    case 'to-critical-success':
      return 3;
    case 'to-success':
      return 2;
    case 'to-failure':
      return 1;
    case 'to-critical-failure':
      return 0;
  }
}

export function applyDegreeOfSuccessAdjustments(
  baseResult: DegreeOfSuccessResult,
  selector: string,
  entries: readonly DegreeOfSuccessAdjustmentEntry[],
  rollOptions: ReadonlySet<string>,
): DegreeOfSuccessResult {
  const domains = new Set(expandSelector(selector));
  let idx = baseResult.degreeIndex;
  let ruleDelta = 0;

  for (const entry of entries) {
    if (!domains.has(entry.selector)) continue;
    if (entry.predicate.length > 0 && !evaluatePredicate(entry.predicate, rollOptions)) continue;

    const currentDegree = DEGREE_OF_SUCCESS[idx];
    const specific = entry.adjustments[currentDegree] ?? entry.adjustments.all;
    if (specific) {
      const nextIdx = applySingleDegreeAdjustment(idx, specific);
      ruleDelta += nextIdx - idx;
      idx = nextIdx;
    }
  }

  if (idx === baseResult.degreeIndex) return baseResult;
  const degree = DEGREE_OF_SUCCESS[idx];
  return {
    ...baseResult,
    degree,
    degreeIndex: idx,
    ruleAdjustment: baseResult.ruleAdjustment + ruleDelta,
    labelRu: DEGREE_OF_SUCCESS_LABELS[degree].ru,
    labelEn: DEGREE_OF_SUCCESS_LABELS[degree].en,
  };
}

// ---------------------------------------------------------------------------
// 3. Critical Specialization Catalog (PF2e Remaster Weapon Groups)
// ---------------------------------------------------------------------------
export const WEAPON_GROUP_CRIT_SPECS: Readonly<
  Record<string, { ru: string; en: string; effectSlug?: string }>
> = {
  sword: {
    ru: 'Цель застигнута врасплох (Off-Guard) до начала вашего следующего хода.',
    en: 'The target is off-guard until the start of your next turn.',
    effectSlug: 'off-guard',
  },
  hammer: {
    ru: 'Цель проходит спасбросок Стойкости против вашего КС класса или падает ничком (Prone).',
    en: 'Target attempts a Fortitude save against your class DC or is knocked prone.',
    effectSlug: 'prone',
  },
  flail: {
    ru: 'Цель проходит спасбросок Реакции против вашего КС класса или падает ничком (Prone).',
    en: 'Target attempts a Reflex save against your class DC or is knocked prone.',
    effectSlug: 'prone',
  },
  knife: {
    ru: 'Цель получает 1d6 (+ руна потенции) тикающего урона кровотечением.',
    en: 'Target takes 1d6 (+ item bonus) persistent bleed damage.',
    effectSlug: 'persistent-bleed',
  },
  axe: {
    ru: 'Нанесите урон костей оружия соседнему с целью существу (если результат атаки попадает по его КБ).',
    en: 'Deal weapon damage dice to an adjacent creature within reach if your attack roll would hit its AC.',
  },
  bow: {
    ru: 'Цель обездвижена (Immobilized) до успешного Побега (Атлетика КС 10).',
    en: 'Target is immobilized until it succeeds at an Athletics Escape check (DC 10).',
    effectSlug: 'immobilized',
  },
  spear: {
    ru: 'Цель получает Неуклюжесть 1 (Clumsy 1) до начала вашего следующего хода.',
    en: 'Target becomes clumsy 1 until the start of your next turn.',
    effectSlug: 'clumsy',
  },
  club: {
    ru: 'Оттолкните цель до 10 футов от себя в выбранном направлении.',
    en: 'You knock the target away from you up to 10 feet.',
  },
  pick: {
    ru: 'Оружие наносит +2 дополнительного урона за каждую кость урона оружия.',
    en: 'The weapon deals an additional 2 damage per weapon damage die.',
  },
  brawling: {
    ru: 'Цель проходит спасбросок Стойкости против КС класса или становится Замедленной 1 (Slowed 1) до конца вашего следующего хода.',
    en: 'Target attempts a Fortitude save against your class DC or is slowed 1 until the end of your next turn.',
    effectSlug: 'slowed',
  },
  polearm: {
    ru: 'Переместите цель на 5 футов в выбранном направлении.',
    en: 'The target is moved 5 feet in a direction of your choice.',
  },
  firearm: {
    ru: 'Цель проходит спасбросок Стойкости против КС класса или становится Оглушённой 1 (Stunned 1).',
    en: 'Target attempts a Fortitude save against your class DC or is stunned 1.',
    effectSlug: 'stunned',
  },
  shield: {
    ru: 'Оттолкните цель на 5 футов от себя.',
    en: 'You knock the target back from you 5 feet.',
  },
  sling: {
    ru: 'Цель проходит спасбросок Стойкости против КС класса или становится Оглушённой 1 (Stunned 1).',
    en: 'Target attempts a Fortitude save against your class DC or is stunned 1.',
    effectSlug: 'stunned',
  },
  dart: {
    ru: 'Цель получает 1d6 (+ руна потенции) тикающего урона кровотечением.',
    en: 'Target takes 1d6 (+ item bonus) persistent bleed damage.',
    effectSlug: 'persistent-bleed',
  },
  crossbow: {
    ru: 'Цель получает 1d8 (+ руна потенции) тикающего урона кровотечением.',
    en: 'Target takes 1d8 (+ item bonus) persistent bleed damage.',
    effectSlug: 'persistent-bleed',
  },
  bomb: {
    ru: 'Увеличьте радиус брызг (Splash) бомбы до 10 футов.',
    en: 'Increase the radius of the bomb’s splash damage to 10 feet.',
  },
};

// ---------------------------------------------------------------------------
// 4. Weapon Trait Helpers & Full Strike Execution
// ---------------------------------------------------------------------------
function parseDieTrait(
  traits: readonly string[],
  prefix: string,
): 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | null {
  for (const t of traits) {
    const low = t.toLowerCase();
    if (low.startsWith(`${prefix}-`)) {
      const die = low.slice(prefix.length + 1);
      if (die === 'd4' || die === 'd6' || die === 'd8' || die === 'd10' || die === 'd12') {
        return die;
      }
    }
  }
  return null;
}

function parseNumericTrait(traits: readonly string[], prefix: string): number {
  for (const t of traits) {
    const low = t.toLowerCase();
    if (low.startsWith(`${prefix}-`)) {
      const n = Number(low.slice(prefix.length + 1));
      if (Number.isFinite(n) && n > 0) return Math.trunc(n);
    }
  }
  return 0;
}

export interface ExecuteStrikeInput {
  readonly name: string;
  readonly selector: string;
  readonly group?: string | null;
  readonly baseModifiers: readonly Pf2eModifierInput[];
  readonly attackNumber: 1 | 2 | 3;
  readonly targetAc: number;
  readonly traits: readonly string[];
  readonly materials?: readonly string[];
  readonly damage: {
    readonly dice: number;
    readonly die: 'd4' | 'd6' | 'd8' | 'd10' | 'd12';
    readonly flatBonus: number;
    readonly damageType: DamageType;
    readonly splash?: number;
  };
  readonly strikingRune?: StrikingRune;
  readonly twoHanded?: boolean;
  readonly modularDamageType?: DamageType;
  readonly isDifferentTarget?: boolean;
  readonly previousMissed?: boolean;
  readonly hasCritSpec?: boolean;
  readonly extraDamageDice?: readonly DamageDiceEntry[];
  readonly mapRules?: readonly MapRuleEntry[];
  readonly rollTwiceRules?: readonly RollTwiceEntry[];
  readonly degreeAdjustments?: readonly DegreeOfSuccessAdjustmentEntry[];
  readonly rollOptions: ReadonlySet<string>;
  readonly attackerConditions?: Readonly<ConditionMap>;
  readonly targetConditions?: Readonly<ConditionMap>;
  readonly rng?: RandomSource;
}

export interface ExecuteStrikeResult {
  readonly flatChecks: readonly FlatCheckRollOutcome[];
  readonly missedByFlatCheck: boolean;
  readonly rollTwiceMode: EffectiveRollTwiceMode;
  readonly diceRolled: readonly number[];
  readonly naturalDie: number;
  readonly attackTotal: number;
  readonly mapApplied: number;
  readonly degreeOfSuccess: DegreeOfSuccessResult;
  readonly attackInspector: RollInspectionReport;
  readonly damageComponents: readonly DamageComponentInput[];
  readonly totalDamage: number;
  readonly critSpecTriggered: {
    readonly ru: string;
    readonly en: string;
    readonly effectSlug?: string;
  } | null;
}

/**
 * Executes a complete PF2e Remaster Strike:
 * Stealth flat checks -> Fortune/Misfortune -> MAP + Sweep/Backswing -> Attack Roll + 4 Degrees of Success
 * -> Damage Roll (Two-Hand, Forceful, Deadly, Fatal, Modular, Splash/Scatter, DamageDice, Crit ×2, CritSpec).
 */
export function executeStrike(input: ExecuteStrikeInput): ExecuteStrikeResult {
  const engine = new DiceEngine(input.rng);
  const traits = input.traits.map((t) => t.toLowerCase());
  const traitSet = new Set(traits);

  // 1. Stealth / Dazzled flat checks before rolling attack
  const reqFlat = collectRequiredFlatChecks({
    attackerConditions: input.attackerConditions,
    targetConditions: input.targetConditions,
  });
  const flatOutcome = rollRequiredFlatChecks(reqFlat, input.rng);

  // 2. Compute MAP (Agile, Standard, or MultipleAttackPenalty Rule Element override e.g. Flurry Ranger)
  const isAgile = traitSet.has('agile');
  let step2Penalty = isAgile ? -4 : -5;
  if (input.mapRules) {
    const domains = new Set(expandSelector(input.selector));
    for (const mr of input.mapRules) {
      if (!domains.has(mr.selector)) continue;
      if (mr.predicate.length > 0 && !evaluatePredicate(mr.predicate, input.rollOptions)) continue;
      // More favorable (less negative) MAP rule wins!
      if (mr.value > step2Penalty) {
        step2Penalty = mr.value;
      }
    }
  }
  const mapApplied =
    input.attackNumber === 1 ? 0 : input.attackNumber === 2 ? step2Penalty : step2Penalty * 2;

  const attackMods: Pf2eModifierInput[] = [...input.baseModifiers];
  if (mapApplied < 0) {
    attackMods.push({
      slug: 'multiple-attack-penalty',
      label: `Штраф повторной атаки (${input.attackNumber}-я)`,
      labelRu: `Штраф повторной атаки (${input.attackNumber}-я)`,
      labelEn: `Multiple Attack Penalty (#${input.attackNumber})`,
      type: 'untyped',
      modifier: mapApplied,
    });
  }
  if (traitSet.has('sweep') && input.attackNumber >= 2 && input.isDifferentTarget) {
    attackMods.push({
      slug: 'trait-sweep',
      label: 'Размах (Sweep)',
      labelRu: 'Размах (Sweep)',
      labelEn: 'Sweep',
      type: 'circumstance',
      modifier: 1,
    });
  }
  if (traitSet.has('backswing') && input.previousMissed) {
    attackMods.push({
      slug: 'trait-backswing',
      label: 'Обратный замах (Backswing)',
      labelRu: 'Обратный замах (Backswing)',
      labelEn: 'Backswing',
      type: 'circumstance',
      modifier: 1,
    });
  }

  const attackInspector = inspectStatistic(
    input.selector,
    input.name,
    attackMods,
    input.rollOptions,
  );

  // If flat check failed, strike misses automatically without dealing damage
  if (!flatOutcome.allPassed) {
    const missDeg = calculateDegreeOfSuccess(0, input.targetAc, 1);
    return {
      flatChecks: flatOutcome.results,
      missedByFlatCheck: true,
      rollTwiceMode: 'normal',
      diceRolled: [],
      naturalDie: 0,
      attackTotal: 0,
      mapApplied,
      degreeOfSuccess: {
        ...missDeg,
        degree: 'failure',
        degreeIndex: 1,
        labelRu: DEGREE_OF_SUCCESS_LABELS.failure.ru,
        labelEn: DEGREE_OF_SUCCESS_LABELS.failure.en,
      },
      attackInspector,
      damageComponents: [],
      totalDamage: 0,
      critSpecTriggered: null,
    };
  }

  // 3. Roll Twice (Fortune / Misfortune)
  const rollTwiceMode = resolveRollTwiceMode(
    input.selector,
    input.rollTwiceRules ?? [],
    input.rollOptions,
  );
  const diceRolled: number[] = [];
  let naturalDie: number;
  if (rollTwiceMode === 'normal') {
    naturalDie = engine.roll('1d20').total;
    diceRolled.push(naturalDie);
  } else {
    const d1 = engine.roll('1d20').total;
    const d2 = engine.roll('1d20').total;
    diceRolled.push(d1, d2);
    naturalDie = rollTwiceMode === 'higher' ? Math.max(d1, d2) : Math.min(d1, d2);
  }

  const attackTotal = naturalDie + attackInspector.totalModifier;
  let degree = calculateDegreeOfSuccess(attackTotal, input.targetAc, naturalDie);
  if (input.degreeAdjustments && input.degreeAdjustments.length > 0) {
    degree = applyDegreeOfSuccessAdjustments(
      degree,
      input.selector,
      input.degreeAdjustments,
      input.rollOptions,
    );
  }

  // 4. Damage Resolution (Two-Hand, Modular, Forceful, Deadly, Fatal, Splash/Scatter, DamageDice, CritSpec)
  const damageComponents: DamageComponentInput[] = [];
  const isHit = degree.degree === 'success' || degree.degree === 'criticalSuccess';
  const isCrit = degree.degree === 'criticalSuccess';

  const baseDamageType =
    traitSet.has('modular') && input.modularDamageType
      ? input.modularDamageType
      : input.damage.damageType;

  // Splash & Scatter damage (applies on Critical Success, Success, AND normal Failure — NOT Critical Failure! Never doubled!)
  const splashAmt = (input.damage.splash ?? 0) + parseNumericTrait(traits, 'scatter');

  if (isHit) {
    const twoHandDie = input.twoHanded ? parseDieTrait(traits, 'two-hand') : null;
    const fatalDie = isCrit ? parseDieTrait(traits, 'fatal') : null;
    const deadlyDie = isCrit ? parseDieTrait(traits, 'deadly') : null;

    const effectiveDie = fatalDie ?? twoHandDie ?? input.damage.die;
    const baseDiceRoll = engine.roll(`${input.damage.dice}${effectiveDie}`).total;

    // Forceful trait: +1/die on 2nd strike, +2/die on 3rd+ strike (circumstance bonus)
    let forcefulBonus = 0;
    if (traitSet.has('forceful') && input.attackNumber >= 2) {
      forcefulBonus = input.damage.dice * (input.attackNumber === 2 ? 1 : 2);
    }

    // Pick crit specialization adds +2/die on crit
    let pickCritSpecBonus = 0;
    if (isCrit && input.hasCritSpec && input.group === 'pick') {
      pickCritSpecBonus = input.damage.dice * 2;
    }

    const baseHitSum = Math.max(1, baseDiceRoll + input.damage.flatBonus + forcefulBonus);
    let primaryTotal = isCrit ? baseHitSum * 2 + pickCritSpecBonus : baseHitSum;

    // Fatal adds 1 extra fatal die AFTER doubling
    if (isCrit && fatalDie) {
      primaryTotal += engine.roll(`1${fatalDie}`).total;
    }

    // Deadly adds 1 / 2 / 3 deadly dice AFTER doubling based on Striking rank
    if (isCrit && deadlyDie) {
      const deadlyCount =
        input.strikingRune === 'majorStriking'
          ? 3
          : input.strikingRune === 'greaterStriking'
            ? 2
            : 1;
      primaryTotal += engine.roll(`${deadlyCount}${deadlyDie}`).total;
    }

    damageComponents.push({
      amount: primaryTotal,
      damageType: baseDamageType,
      materials: input.materials,
      traits,
      isCritical: isCrit,
    });

    // Extra DamageDice Rule Elements (Sneak Attack, property runes, etc.)
    const dmgDomains = new Set(expandSelector('strike-damage'));
    for (const dd of input.extraDamageDice ?? []) {
      if (
        !dmgDomains.has(dd.selector) &&
        dd.selector !== `${input.selector.replace(/-attack$/, '-damage')}`
      ) {
        continue;
      }
      if (dd.critical === true && !isCrit) continue;
      if (dd.critical === false && isCrit) continue;
      if (dd.predicate.length > 0 && !evaluatePredicate(dd.predicate, input.rollOptions)) continue;
      if (dd.diceNumber <= 0) continue;

      const die = dd.dieSize ?? effectiveDie;
      const rolled = engine.roll(`${dd.diceNumber}${die}`).total;
      const scaled = isCrit && dd.critical !== true ? rolled * 2 : rolled;
      damageComponents.push({
        amount: scaled,
        damageType: dd.damageType ?? baseDamageType,
        category: dd.category,
        materials: input.materials,
        traits,
        isCritical: isCrit,
      });
    }
  }

  // Splash damage applies even on regular Failure (just not Crit Failure), and is never doubled
  if (splashAmt > 0 && degree.degree !== 'criticalFailure') {
    damageComponents.push({
      amount: splashAmt,
      damageType: baseDamageType,
      category: 'splash',
      traits: [...traits, 'splash'],
      isCritical: false,
    });
  }

  const totalDamage = damageComponents.reduce((acc, c) => acc + c.amount, 0);
  const critSpecTriggered =
    isCrit && input.hasCritSpec && input.group && WEAPON_GROUP_CRIT_SPECS[input.group]
      ? WEAPON_GROUP_CRIT_SPECS[input.group]!
      : null;

  return {
    flatChecks: flatOutcome.results,
    missedByFlatCheck: false,
    rollTwiceMode,
    diceRolled,
    naturalDie,
    attackTotal,
    mapApplied,
    degreeOfSuccess: degree,
    attackInspector,
    damageComponents,
    totalDamage,
    critSpecTriggered,
  };
}
