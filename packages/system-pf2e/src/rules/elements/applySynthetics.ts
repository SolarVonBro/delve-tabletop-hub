import type { IwrProfile } from '../../combat/iwr.js';
import { evaluatePredicate, expandSelector, type Pf2eModifierInput } from '../modifiers/index.js';
import { resolveRuleNumber, type RuleValueContext } from './valueResolver.js';
import type { ModifierAdjustmentEntry, RuleElementSynthetics } from './types.js';

/** Fills in the values that depend on the weapon of the attack (`@weapon.system.damage.dice`). */
export function resolveWeaponValues(
  modifiers: readonly Pf2eModifierInput[],
  weapon: Readonly<Record<string, unknown>>,
): Pf2eModifierInput[] {
  return modifiers.map((mod) => {
    if (!mod.weaponValue) return mod;
    const context = mod.weaponValue.context as RuleValueContext;
    return {
      ...mod,
      modifier: Math.trunc(
        resolveRuleNumber(mod.weaponValue.value, {
          ...context,
          extraData: { ...context.extraData, weapon },
        }),
      ),
    };
  });
}

/**
 * Applies `AdjustModifier` Rule Elements to a candidate modifier list for a given `selector`.
 * Supports `override`, `add`, `upgrade`, `downgrade`, `multiply`, and `suppress`.
 */
export function applyModifierAdjustments(
  selector: string,
  modifiers: readonly Pf2eModifierInput[],
  adjustments: readonly ModifierAdjustmentEntry[],
  rollOptions: ReadonlySet<string>,
  /** All domains of the roll, when they are more than those of `selector`. */
  allDomains?: readonly string[],
): Pf2eModifierInput[] {
  if (adjustments.length === 0) return [...modifiers];

  const domains = new Set(allDomains ?? expandSelector(selector));
  const applicable = adjustments.filter(
    (adj) =>
      domains.has(adj.selector) &&
      (adj.predicate.length === 0 || evaluatePredicate(adj.predicate, rollOptions)),
  );
  if (applicable.length === 0) return [...modifiers];

  return modifiers.map((mod) => {
    let next = mod;
    for (const adj of applicable) {
      if (adj.targetSlug && adj.targetSlug !== mod.slug) continue;

      if (adj.suppress || adj.mode === 'suppress') {
        next = { ...next, enabled: false };
        continue;
      }

      if (typeof adj.value !== 'number') continue;

      let value = next.modifier;
      switch (adj.mode) {
        case 'override':
          value = adj.value;
          break;
        case 'add':
          value = value + adj.value;
          break;
        case 'upgrade':
          value = Math.max(value, adj.value);
          break;
        case 'downgrade':
          value = Math.min(value, adj.value);
          break;
        case 'multiply':
          value = Math.trunc(value * adj.value);
          break;
      }
      next = { ...next, modifier: value };
    }
    return next;
  });
}

/**
 * Merges base actor IWR with Rule Element `Immunity`, `Weakness`, and `Resistance` synthetics.
 */
export function mergeIwrWithSynthetics(base: IwrProfile, syn: RuleElementSynthetics): IwrProfile {
  return {
    immunities: [...base.immunities, ...syn.immunities],
    weaknesses: [...base.weaknesses, ...syn.weaknesses],
    resistances: [...base.resistances, ...syn.resistances],
  };
}
