import { changeIwr, type IwrProfile } from '../../damage/iwr.js';
import { damageTypeGroup } from '../../damage/values.js';
import { evaluatePredicate, expandSelector, type Pf2eModifierInput } from '../modifiers/index.js';
import { changeNumber, resolveRuleNumber, type RuleValueContext } from './valueResolver.js';
import type { ModifierAdjustmentEntry, RuleElementSynthetics } from './types.js';

/** What a roll is made with and against: `@weapon`, `@spell`, `@blast` and `@target` of the rules. */
export type RollResolvables = Readonly<
  Partial<Record<'weapon' | 'spell' | 'blast' | 'target', unknown>>
>;

/** A number of a rule about this very roll (`@weapon.system.damage.dice`, `@spell.rank`). */
export const resolveForRoll = (value: unknown, context: unknown, roll: RollResolvables): number => {
  const own = context as RuleValueContext;
  return Math.trunc(resolveRuleNumber(value, { ...own, extraData: { ...own.extraData, ...roll } }));
};

/** Fills in the values of the modifiers that depend on the roll. */
export function resolveDeferredValues(
  modifiers: readonly Pf2eModifierInput[],
  roll: RollResolvables,
): Pf2eModifierInput[] {
  return modifiers.map((mod) => {
    if (!mod.deferred) return mod;
    const { value, min, max, context } = mod.deferred;
    const low = min === undefined ? -Infinity : resolveForRoll(min, context, roll);
    const high = max === undefined ? Infinity : resolveForRoll(max, context, roll);
    return {
      ...mod,
      modifier: Math.max(low, Math.min(high, resolveForRoll(value, context, roll))),
    };
  });
}

/** Options that describe a modifier itself (`Modifier#getRollOptions`). */
export function modifierRollOptions(
  mod: Pick<
    Pf2eModifierInput,
    'slug' | 'type' | 'modifier' | 'ability' | 'tags' | 'damageType' | 'damageCategory'
  >,
  domains: Iterable<string>,
): string[] {
  const kind =
    mod.modifier >= 0 && mod.type !== 'ability' && mod.type !== 'untyped'
      ? 'bonus'
      : mod.modifier < 0 && mod.type !== 'ability'
        ? 'penalty'
        : 'modifier';
  const tags = mod.tags ?? [];
  const options = [
    `${kind}:slug:${mod.slug}`,
    `${kind}:type:${mod.type}`,
    `${kind}:value:${mod.modifier}`,
    ...(mod.type === 'ability' && mod.ability ? [`modifier:ability:${mod.ability}`] : []),
    ...tags.map((tag) => `${kind}:tag:${tag}`),
  ];
  const all = [...domains];
  for (const dealt of ['damage', 'healing']) {
    if (!all.some((domain) => new RegExp(`\\b${dealt}$`).test(domain))) continue;
    options.push(dealt, `${kind}:${dealt}`);
    const about = [
      ...(mod.damageType ? [`type:${mod.damageType}`] : []),
      ...(mod.damageType && dealt === 'damage' && damageTypeGroup(mod.damageType)
        ? [`category:${damageTypeGroup(mod.damageType)}`]
        : []),
      ...(mod.damageCategory ? [`category:${mod.damageCategory}`] : []),
      ...tags.map((tag) => `tag:${tag}`),
    ];
    options.push(...about.flatMap((a) => [`${dealt}:${a}`, `${kind}:${dealt}:${a}`]));
  }
  return options;
}

/**
 * Applies `AdjustModifier` rules to the modifiers of a statistic (`adjustModifiers` of
 * `actor/modifiers.ts`): the largest modifier first, because some rules change only one of them.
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
  // A rule with several of the domains is still one rule: its entries share the predicate
  const applicable = [
    ...new Map(
      adjustments
        .filter((adj) => domains.has(adj.selector))
        .map((adj) => [adj.predicate, adj] as const),
    ).values(),
  ];
  if (applicable.length === 0) return [...modifiers];

  const applied = new Map<ModifierAdjustmentEntry, number>();
  const adjust = (mod: Pf2eModifierInput): Pf2eModifierInput => {
    const own = applicable.filter(
      (adj) =>
        !adj.targetSlug ||
        adj.targetSlug === mod.slug ||
        // The modifier of an attribute is known by the attribute alone: `dex`
        (mod.type === 'ability' && adj.targetSlug === mod.ability),
    );
    if (own.length === 0) return mod;
    const known = own.some((adj) => adj.predicate.length > 0)
      ? new Set([...rollOptions, ...modifierRollOptions(mod, domains)])
      : rollOptions;
    const passing = own.filter(
      (adj) => adj.predicate.length === 0 || evaluatePredicate(adj.predicate, known),
    );
    if (passing.some((adj) => adj.suppress || adj.mode === 'suppress'))
      return { ...mod, enabled: false };
    let next = mod;
    for (const adj of passing) {
      if (adj.damageType) next = { ...next, damageType: adj.damageType };
      const times = applied.get(adj) ?? 0;
      if (adj.value === undefined || times >= (adj.maxApplications ?? Infinity)) continue;
      applied.set(adj, times + 1);
      const value =
        adj.mode === 'suppress'
          ? next.modifier
          : Math.trunc(changeNumber(adj.mode, next.modifier, adj.value));
      if (value === next.modifier) continue;
      next = {
        ...next,
        modifier: value,
        ...(adj.relabel
          ? { label: adj.relabel.ru, labelRu: adj.relabel.ru, labelEn: adj.relabel.en }
          : {}),
      };
    }
    return next;
  };
  const order = modifiers
    .map((mod, index) => ({ mod, index }))
    .sort((a, b) => Math.abs(b.mod.modifier) - Math.abs(a.mod.modifier));
  const out = [...modifiers];
  for (const { mod, index } of order) out[index] = adjust(mod);
  return out;
}

/**
 * Merges base actor IWR with Rule Element `Immunity`, `Weakness`, and `Resistance` synthetics.
 */
export function mergeIwrWithSynthetics(base: IwrProfile, syn: RuleElementSynthetics): IwrProfile {
  return {
    immunities: changeIwr(base.immunities, syn.immunities),
    weaknesses: changeIwr(base.weaknesses, syn.weaknesses),
    resistances: changeIwr(base.resistances, syn.resistances),
  };
}
