import type { BulkCalculationOptions } from '../inventory/index.js';
import {
  collectBySelector,
  resolveStatisticModifiers,
  type Pf2eModifierInput,
} from '../rules/modifiers/index.js';
import type { RuleElementSynthetics } from '../rules/elements/index.js';
import { GEAR_WEIGHT, type ConditionState } from './conditionState.js';
import { carryLimits } from './ruleBatches.js';

type Limits = Omit<BulkCalculationOptions, 'size'>;

/** How far rules move the limits of what a creature carries (Hefty Hauler, invested items). */
export function bulkLimits(
  modifiers: ReadonlyMap<string, readonly Pf2eModifierInput[]>,
  rollOptions: ReadonlySet<string>,
  changes: RuleElementSynthetics['activeEffectLikes'],
): Limits {
  const bonus = (selector: string): number =>
    resolveStatisticModifiers(
      selector,
      selector,
      collectBySelector(modifiers, selector),
      rollOptions,
    ).totalModifier;
  const limits = carryLimits(changes);
  return {
    encumberedBonus: bonus('bulk-encumbered') + limits.encumberedBonus,
    maxBulkBonus: bonus('bulk-max') + limits.maxBulkBonus,
    investedMax: limits.investedMax,
    investedMaxBonus: bonus('invested-max'),
  };
}

/** The modifiers known so far and those that the rules add. */
export function withModifiers(
  known: ReadonlyMap<string, readonly Pf2eModifierInput[]>,
  added: RuleElementSynthetics['modifiers'],
): Map<string, readonly Pf2eModifierInput[]> {
  const all = new Map(known);
  for (const [selector, list] of added) {
    all.set(selector, [...(all.get(selector) ?? []), ...list.map((mod) => ({ ...mod, selector }))]);
  }
  return all;
}

/**
 * `imposeEncumberedCondition` of `foundryvtt/pf2e`: with the world setting on, a creature that carries too
 * much has the condition while it does. It is never stored. Returns whether it was added.
 */
export function imposeEncumbered(
  conditions: ConditionState,
  enabled: boolean | undefined,
  immune: ReadonlySet<string>,
  carriesTooMuch: () => boolean,
): boolean {
  if (!enabled || conditions.active.encumbered || immune.has('encumbered') || !carriesTooMuch()) {
    return false;
  }
  conditions.hold('encumbered', true, GEAR_WEIGHT);
  return true;
}
