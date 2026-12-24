import {
  DAMAGE_TYPES,
  type BilingualLabel,
  type DamageCategory,
  type DamageType,
  type DegreeOfSuccess,
} from '../constants/index.js';
import {
  applyModifierAdjustments,
  changeNumber,
  DAMAGE_DIE_SIZES,
  modifierRollOptions,
  resolveForRoll,
  resolveRuleNumber,
  resolveRuleString,
  stepDamageDie,
  type DamageAlterationEntry,
  type DamageDieSize,
  type RollResolvables,
  type RuleElementSynthetics,
} from '../rules/elements/index.js';
import {
  evaluatePredicate,
  resolveStatisticModifiers,
  type Pf2eModifierInput,
  type RawPredicate,
  type ResolvedPf2eModifier,
} from '../rules/modifiers/index.js';
import type { BaseDamage, DamageDice, DamageModifier } from './formula.js';
import { damageTypeGroup, type DamageKind, type DamageMaterial } from './values.js';

/**
 * What the rules of a creature make of the damage of its weapon or spell: extra dice, changes of dice and
 * types, bonuses (`system/damage/helpers.ts`, `rules/helpers.ts` of `foundryvtt/pf2e`).
 */

export interface DamageRules {
  readonly synthetics: RuleElementSynthetics | undefined;
  readonly domains: readonly string[];
  readonly options: ReadonlySet<string>;
  readonly roll: RollResolvables;
  readonly locale: 'ru' | 'en';
}

export interface DamageDie extends DamageDice {
  readonly tags?: readonly string[];
  /** The dialog tells nothing about dice that do not apply. */
  readonly hideIfDisabled?: boolean;
  readonly predicate?: RawPredicate;
  readonly source?: string;
}

export interface DamageNote extends BilingualLabel {
  readonly title: BilingualLabel;
  readonly outcomes?: readonly DegreeOfSuccess[];
  readonly predicate?: RawPredicate;
}

/** How the damage deals with the defenses of the target. */
export interface DamageBypass {
  readonly ignoredResistances?: readonly DamageType[];
  /** Damage counts as the other type when that is better for the attacker. */
  readonly redirect?: readonly { readonly from: DamageType; readonly to: DamageType }[];
}

/** Everything a damage roll is made of; the dialog shows it and the formula is built from it. */
export interface DamageParts {
  readonly base: readonly BaseDamage[];
  readonly dice: readonly DamageDie[];
  readonly modifiers: readonly ResolvedPf2eModifier[];
  readonly maxIncreases?: number;
  readonly materials: readonly DamageMaterial[];
  readonly notes: readonly DamageNote[];
  readonly bypass: DamageBypass;
  readonly options: ReadonlySet<string>;
  /** Damage unless told otherwise. */
  readonly kinds?: readonly DamageKind[];
}

const TYPES: ReadonlySet<string> = new Set(DAMAGE_TYPES);

export const passes = (predicate: RawPredicate | undefined, options: ReadonlySet<string>): boolean =>
  !predicate || predicate.length === 0 || evaluatePredicate(predicate, options);

/** A rule with several of the domains is one rule: its entries share the predicate. */
function inDomains<T extends { readonly selector: string; readonly predicate: RawPredicate }>(
  entries: readonly T[],
  domains: readonly string[],
): T[] {
  const found = domains.flatMap((domain) => entries.filter((entry) => entry.selector === domain));
  return [...new Map(found.map((entry) => [entry.predicate, entry] as const)).values()];
}

// --- Dice ----------------------------------------------------------------------------------------------

/** Options that describe the dice themselves (`DamageDicePF2e#getRollOptions`). */
function diceRollOptions(die: DamageDie, domains: readonly string[]): string[] {
  const dealt = domains.some((domain) => domain.endsWith('damage')) ? 'damage' : 'healing';
  const group = damageTypeGroup(die.damageType ?? 'untyped');
  const about = [
    ...(die.category ? [`category:${die.category}`] : []),
    ...(group ? [`category:${group}`] : []),
    ...(die.damageType ? [`type:${die.damageType}`] : []),
  ];
  return [
    dealt,
    `dice:slug:${die.slug}`,
    `dice:number:${die.diceNumber}`,
    `dice:faces:${die.dieSize ?? null}`,
    `dice:${dealt}`,
    ...about.flatMap((a) => [`${dealt}:${a}`, `dice:${dealt}:${a}`]),
    ...(die.tags ?? []).flatMap((tag) => [`${dealt}:tag:${tag}`, `dice:tag:${tag}`]),
  ];
}

/** Dice that `DamageDice` rules add or that change the base damage. */
function ruleDice({ synthetics, domains, options, roll, locale }: DamageRules): DamageDie[] {
  return inDomains(synthetics?.damageDice ?? [], domains).map((entry): DamageDie => {
    const { deferred } = entry;
    const later = (value: unknown): number =>
      Math.max(0, resolveForRoll(value ?? 0, deferred?.context, roll));
    return {
      slug: entry.slug,
      label: entry.label[locale],
      diceNumber: deferred ? later(deferred.diceNumber) : entry.diceNumber,
      dieSize: entry.dieSize,
      damageType: entry.damageType,
      category: entry.category,
      critical: entry.critical,
      tags: entry.tags,
      hideIfDisabled: entry.hideIfDisabled,
      override:
        entry.override && deferred?.overrideNumber !== undefined
          ? { ...entry.override, diceNumber: later(deferred.overrideNumber) }
          : entry.override,
      enabled: passes(entry.predicate, options),
      predicate: entry.predicate,
      source: entry.source,
    };
  });
}

// --- Alterations ---------------------------------------------------------------------------------------

function alterationsOf({ synthetics, domains }: DamageRules, slug: string): DamageAlterationEntry[] {
  const known = new Set(domains);
  return (synthetics?.damageAlterations ?? []).filter(
    (entry) => (entry.slug === null || entry.slug === slug) && entry.selectors.some((s) => known.has(s)),
  );
}

const alterationApplies = (
  entry: DamageAlterationEntry,
  rules: DamageRules,
  own: () => readonly string[],
): boolean =>
  entry.predicate.length === 0 ||
  evaluatePredicate(
    entry.predicate,
    new Set([...rules.options, ...own(), `parent:level:${entry.context.itemLevel}`]),
  );

function newTags(entry: DamageAlterationEntry, tags: readonly string[]): readonly string[] {
  const values = [entry.value].flat().map(String);
  if (entry.mode === 'override') return values;
  if (entry.mode === 'add') return [...new Set([...tags, ...values])];
  return entry.mode === 'remove' || entry.mode === 'subtract'
    ? tags.filter((tag) => !values.includes(tag))
    : tags;
}

const newType = (entry: DamageAlterationEntry): DamageType | null => {
  const type = resolveRuleString(entry.value, entry.context);
  return TYPES.has(type) ? (type as DamageType) : null;
};

/** The die of a weapon grows only once, whatever the number of rules that make it larger. */
export interface GrowthState {
  grown: boolean;
}

function alterDie(die: DamageDie, rules: DamageRules, growth?: GrowthState): DamageDie {
  // Dice that only change the base damage have nothing to alter
  if (die.override && !die.damageType && !die.diceNumber && !die.dieSize) return die;
  let next = die;
  for (const entry of alterationsOf(rules, die.slug)) {
    const current = next;
    if (!alterationApplies(entry, rules, () => diceRollOptions(current, rules.domains))) continue;
    switch (entry.property) {
      case 'damage-type':
        next = { ...next, damageType: newType(entry) ?? next.damageType };
        break;
      case 'tags':
        next = { ...next, tags: newTags(entry, next.tags ?? []) };
        break;
      case 'dice-number': {
        const change = resolveForRoll(entry.value, entry.context, rules.roll);
        const number = Math.floor(changeNumber(entry.mode, next.diceNumber, change));
        next = { ...next, diceNumber: Math.max(0, Math.min(99, number)) };
        break;
      }
      case 'dice-faces': {
        const size = next.dieSize;
        if (!size) break;
        const wanted = `d${resolveRuleNumber(entry.value, entry.context, 0)}` as DamageDieSize;
        const known = DAMAGE_DIE_SIZES.includes(wanted);
        const rank = (d: DamageDieSize): number => DAMAGE_DIE_SIZES.indexOf(d);
        let changed = size;
        if (entry.mode === 'override' && known) changed = wanted;
        else if (entry.mode === 'upgrade') {
          changed = known ? (rank(wanted) > rank(size) ? wanted : size) : stepDamageDie(size, 1);
        } else if (entry.mode === 'downgrade') {
          changed = known ? (rank(wanted) < rank(size) ? wanted : size) : stepDamageDie(size, -1);
        }
        if (changed === size) break;
        if (entry.slug === 'base' && entry.mode === 'upgrade' && growth) {
          if (growth.grown) break;
          growth.grown = true;
        }
        next = { ...next, dieSize: changed };
      }
    }
  }
  return next;
}

function alterModifier<T extends Pf2eModifierInput>(mod: T, rules: DamageRules): T {
  let next = mod;
  for (const entry of alterationsOf(rules, mod.slug)) {
    if (entry.property !== 'damage-type' && entry.property !== 'tags') continue;
    const current = next;
    if (!alterationApplies(entry, rules, () => modifierRollOptions(current, rules.domains))) continue;
    next =
      entry.property === 'tags'
        ? { ...next, tags: newTags(entry, next.tags ?? []) }
        : { ...next, damageType: newType(entry) ?? next.damageType };
  }
  return next;
}

/** `base` alterations of a weapon or spell: its dice, their number and the type of the damage. */
export function alterBase(
  base: readonly BaseDamage[],
  rules: DamageRules,
  growth?: GrowthState,
): BaseDamage[] {
  if (alterationsOf(rules, 'base').length === 0) return [...base];
  return base.map((entry) => {
    let { damageType } = entry;
    const terms = entry.terms.map((term) => {
      if (term.dice) {
        const die = alterDie(
          {
            slug: 'base',
            label: '',
            diceNumber: term.dice.number,
            dieSize: `d${term.dice.faces}` as DamageDieSize,
            damageType,
            category: entry.category,
          },
          rules,
          growth,
        );
        damageType = die.damageType ?? damageType;
        return { ...term, dice: { number: die.diceNumber, faces: Number(die.dieSize!.slice(1)) } };
      }
      const modifier = { slug: 'base', label: '', type: 'untyped', modifier: term.modifier } as const;
      damageType =
        alterModifier({ ...modifier, damageType, damageCategory: entry.category }, rules).damageType ??
        damageType;
      return term;
    });
    return { ...entry, damageType, terms };
  });
}

// --- Everything together -------------------------------------------------------------------------------

/** Of several modifiers with one slug only the largest counts. */
function withoutDuplicates(modifiers: readonly Pf2eModifierInput[]): Pf2eModifierInput[] {
  const kept = new Map<string, Pf2eModifierInput>();
  for (const mod of modifiers) {
    const own = kept.get(mod.slug);
    if (!own || own.enabled === false || Math.abs(mod.modifier) > Math.abs(own.modifier)) {
      kept.set(mod.slug, mod);
    }
  }
  return [...kept.values()];
}

/**
 * Bonuses and penalties to persistent damage stack apart from the others. Damage that is only persistent
 * takes nothing else.
 */
export function stackDamageModifiers(
  modifiers: readonly Pf2eModifierInput[],
  options: ReadonlySet<string>,
): ResolvedPf2eModifier[] {
  const persistent = (mod: Pf2eModifierInput): boolean => mod.damageCategory === 'persistent';
  return [modifiers.filter((mod) => !persistent(mod)), modifiers.filter(persistent)].flatMap((group) =>
    group.length === 0
      ? []
      : resolveStatisticModifiers('damage', '', withoutDuplicates(group), options, {
          captureTraces: false,
        }).modifiers,
  );
}

/** Lets the rules of the creature change these modifiers (`AdjustModifier`). */
export const adjustDamage = (
  { synthetics, options, domains }: DamageRules,
  modifiers: readonly Pf2eModifierInput[],
): Pf2eModifierInput[] =>
  applyModifierAdjustments(
    'strike-damage',
    modifiers,
    synthetics?.modifierAdjustments ?? [],
    options,
    domains,
  );

export interface OwnDamage {
  readonly base: readonly BaseDamage[];
  /** Dice of the weapon or spell itself: traits, runes. */
  readonly dice: readonly DamageDie[];
  readonly modifiers: readonly Pf2eModifierInput[];
  /** Modifiers of the creature that apply to this damage, already adjusted. */
  readonly bonuses: readonly Pf2eModifierInput[];
}

/** Adds the dice and modifiers of the rules and lets the rules change all of them. */
export function applyDamageRules(
  own: OwnDamage,
  rules: DamageRules,
  growth?: GrowthState,
): { readonly dice: DamageDie[]; readonly modifiers: ResolvedPf2eModifier[] } {
  const onlyPersistent = own.base.length > 0 && own.base.every((b) => b.category === 'persistent');
  const fits = (category: DamageCategory | null | undefined): boolean =>
    !onlyPersistent || category === 'persistent' || category === 'splash';
  const dice = [...own.dice, ...ruleDice(rules).filter((die) => fits(die.category))];
  const modifiers = [...own.modifiers, ...own.bonuses].filter((mod) => fits(mod.damageCategory));
  return {
    dice: dice.map((die) => alterDie(die, rules, growth)),
    modifiers: stackDamageModifiers(
      modifiers.map((mod) => alterModifier(mod, rules)),
      rules.options,
    ),
  };
}

export const damageModifierOf = (mod: ResolvedPf2eModifier, locale: 'ru' | 'en'): DamageModifier => ({
  slug: mod.slug,
  label: (locale === 'ru' ? mod.labelRu : mod.labelEn) || mod.label,
  modifier: mod.modifier,
  type: mod.type,
  damageType: mod.damageType,
  category: mod.damageCategory,
  critical: mod.critical,
  enabled: !mod.ignored,
});
