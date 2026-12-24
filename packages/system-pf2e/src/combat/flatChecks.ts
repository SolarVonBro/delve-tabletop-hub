import { DiceEngine, type RandomSource } from '@delve/shared';
import { expandConditionsWithDependencies, type ConditionMap } from '../conditions/index.js';

/** Flat checks that conditions ask for before an attack or a spell. */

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
      reasonRu: 'Глухота (слуховое действие)',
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
