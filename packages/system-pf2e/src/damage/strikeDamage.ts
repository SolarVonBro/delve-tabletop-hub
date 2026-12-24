import type { DamageCategory, DamageType } from '../constants/index.js';
import { formatTraitLabel } from '../compendium/traitLabels.js';
import { WEAPON_PROPERTY_RUNES, type WeaponPropertyRuneSpec } from '../inventory/weaponPropertyRunes.js';
import {
  resolveDeferredValues,
  resolveForRoll,
  type CritSpecEntry,
  type DamageDieSize,
  type RuleElementSynthetics,
} from '../rules/elements/index.js';
import type { Pf2eModifierInput } from '../rules/modifiers/index.js';
import { CRITICAL_SPECIALIZATION_NOTES } from './criticalSpecialization.js';
import {
  adjustDamage,
  alterBase,
  applyDamageRules,
  damageModifierOf,
  passes,
  type DamageDie,
  type DamageNote,
  type DamageParts,
  type DamageRules,
} from './damageRules.js';
import {
  createDamageFormula,
  dieFaces,
  formatTerms,
  overrideBaseDice,
  type BaseDamage,
  type DamageTerm,
} from './formula.js';
import { DAMAGE_MATERIALS, type DamageMaterial } from './values.js';

/**
 * Damage of a Strike with a weapon or an NPC attack (`system/damage/weapon.ts` of `foundryvtt/pf2e`):
 * dice, runes, traits, critical specialization and the rules of the attacker.
 */

export interface StrikeDamagePart {
  readonly dice: number;
  readonly die: DamageDieSize | null;
  readonly modifier: number;
  readonly damageType: DamageType;
  readonly category: DamageCategory | null;
}

/** What an attack has by itself, before the rules of the attacker. Kept on the prepared strike. */
export interface StrikeDamageSource {
  readonly itemId: string;
  readonly isNpc: boolean;
  readonly isRanged: boolean;
  readonly traits: readonly string[];
  readonly group: string | null;
  readonly base: StrikeDamagePart;
  /** Constant or dice of persistent damage a weapon deals besides its base damage. */
  readonly persistent: {
    readonly number: number;
    readonly faces: number | null;
    readonly type: DamageType;
  } | null;
  /** Further damage of an NPC attack. */
  readonly secondary: readonly StrikeDamagePart[];
  readonly splash: number;
  /** Dice of the weapon without its striking rune. */
  readonly ownDice: number;
  readonly strikingDice: number;
  /** Item bonus to attack rolls. */
  readonly potency: number;
  readonly runes: readonly string[];
  readonly materials: readonly string[];
  /** Strength of the attacker, where the attack adds it. */
  readonly attribute: Pf2eModifierInput | null;
  /** Modifiers of the attacker for this damage, as the rules and conditions give them. */
  readonly bonuses: readonly Pf2eModifierInput[];
  readonly domains: readonly string[];
  readonly options: readonly string[];
  /** `@weapon` of the rules. */
  readonly weapon: unknown;
  /** A rule has already made the die of the weapon larger. */
  readonly dieUpgraded: boolean;
  /**
   * An attack whose numbers a rule gives in full: `fixed` for `Strike` rules, `battle-form` for the
   * forms. Most bonuses of the creature do not apply to it.
   */
  readonly closed?: 'fixed' | 'battle-form';
}

export const CRITICAL_SPECIALIZATION_LABEL = {
  ru: 'Критическая специализация',
  en: 'Critical Specialization',
} as const;

const SLUG = 'critical-specialization';

const CATEGORY_LABELS = {
  precision: { ru: 'Точный урон', en: 'Precision' },
} as const;

/** Only what every attack shares applies to an attack with fixed numbers. */
export const isSharedModifier = (mod: Pick<Pf2eModifierInput, 'type' | 'modifier'>): boolean =>
  mod.type === 'status' ||
  mod.type === 'circumstance' ||
  (mod.modifier < 0 && mod.type !== 'ability' && mod.type !== 'proficiency');

interface CriticalSpecialization {
  readonly notes: readonly DamageNote[];
  readonly dice: readonly DamageDie[];
  readonly modifiers: readonly Pf2eModifierInput[];
}

const named = (label: { readonly ru: string; readonly en: string }) => ({
  label: label.ru,
  labelRu: label.ru,
  labelEn: label.en,
});

/** The effect of a critical hit with a weapon the attacker has mastered. */
function criticalSpecialization(
  source: StrikeDamageSource,
  rules: DamageRules,
): CriticalSpecialization | null {
  const last = (alternate: boolean): CritSpecEntry | undefined =>
    (rules.synthetics?.criticalSpecializations ?? [])
      .filter((entry) => entry.alternate === alternate && passes(entry.predicate, rules.options))
      .at(-1);
  // Another effect replaces only the one the attacker would have
  if (!last(false)) return null;
  const label = CRITICAL_SPECIALIZATION_LABEL[rules.locale];
  const note = (text: { readonly ru: string; readonly en: string }): DamageNote => ({
    ...text,
    title: CRITICAL_SPECIALIZATION_LABEL,
    outcomes: ['criticalSuccess'],
  });
  const other = last(true);
  if (other) {
    const { text, damageDice, modifier, context } = other;
    const amount = (value: unknown, fallback: number): number =>
      Math.max(1, Math.min(10, Math.abs(resolveForRoll(value, context, rules.roll)))) || fallback;
    return {
      notes: text ? [note(text)] : [],
      dice: damageDice
        ? [
            {
              slug: SLUG,
              label,
              diceNumber: amount(damageDice.number, 1),
              dieSize: `d${damageDice.faces}` as DamageDieSize,
              damageType: damageDice.damageType,
              category: damageDice.category,
              critical: true,
            },
          ]
        : [],
      modifiers: modifier
        ? [
            {
              slug: SLUG,
              ...named(CRITICAL_SPECIALIZATION_LABEL),
              type: modifier.type,
              modifier: amount(modifier.value, 0),
              damageType: modifier.damageType,
              damageCategory: modifier.category,
              critical: true,
            },
          ]
        : [],
    };
  }
  switch (source.group) {
    case null:
      return { notes: [], dice: [], modifiers: [] };
    case 'crossbow':
    case 'dart':
    case 'knife':
      return {
        notes: [],
        dice: [
          {
            slug: SLUG,
            label,
            diceNumber: 1,
            dieSize: source.group === 'crossbow' ? 'd8' : 'd6',
            damageType: 'bleed',
            category: 'persistent',
            critical: true,
          },
        ],
        modifiers:
          source.potency > 0
            ? [
                {
                  slug: SLUG,
                  ...named(CRITICAL_SPECIALIZATION_LABEL),
                  type: 'item',
                  modifier: source.potency,
                  damageType: 'bleed',
                  damageCategory: 'persistent',
                  critical: true,
                },
              ]
            : [],
      };
    case 'pick':
      return {
        notes: [],
        dice: [],
        modifiers: source.base.die
          ? [
              {
                slug: SLUG,
                ...named(CRITICAL_SPECIALIZATION_LABEL),
                type: 'untyped',
                // The Grievous rune doubles it
                modifier: 2 * source.base.dice * (source.runes.includes('grievous') ? 2 : 1),
                critical: true,
              },
            ]
          : [],
      };
    default: {
      const text = CRITICAL_SPECIALIZATION_NOTES[source.group];
      return { notes: text ? [note(text)] : [], dice: [], modifiers: [] };
    }
  }
}

function partOf(part: StrikeDamagePart, materials: readonly DamageMaterial[]): BaseDamage | null {
  const faces = dieFaces(part.die);
  const terms = [
    ...(faces && part.dice > 0 ? [{ modifier: 0, dice: { number: part.dice, faces } }] : []),
    ...(part.modifier === 0 ? [] : [{ modifier: part.modifier, dice: null }]),
  ];
  if (terms.length === 0) return null;
  return {
    damageType: part.damageType,
    category: part.category === 'persistent' ? 'persistent' : null,
    terms,
    materials,
  };
}

/** Dice and modifiers of the traits of the weapon. */
function traitDamage(
  source: StrikeDamageSource,
  base: StrikeDamagePart,
  options: ReadonlySet<string>,
  locale: 'ru' | 'en',
): { readonly dice: DamageDie[]; readonly before: Pf2eModifierInput[]; readonly after: Pf2eModifierInput[] } {
  const { traits, strikingDice, isNpc } = source;
  const label = (trait: string) => named({ ru: formatTraitLabel(trait, 'ru'), en: formatTraitLabel(trait, 'en') });
  const has = (trait: string): boolean => traits.includes(trait);
  const dice: DamageDie[] = [];
  const before: Pf2eModifierInput[] = [];
  const after: Pf2eModifierInput[] = [];

  const scatters = traits.some((trait) => trait.startsWith('scatter-'));
  const splash = isNpc ? 0 : source.splash || (scatters ? base.dice : 0);
  if (splash > 0) {
    const slug = scatters ? 'scatter' : 'splash';
    before.push({
      slug,
      ...label(slug),
      type: 'untyped',
      modifier: splash,
      damageType: base.damageType,
      damageCategory: 'splash',
      critical: false,
    });
  }
  if (has('kickback') && !isNpc) {
    before.push({ slug: 'kickback', ...label('kickback'), type: 'untyped', modifier: 1 });
  }

  if (has('backstabber') && options.has('target:condition:off-guard')) {
    after.push({
      slug: 'backstabber',
      ...label('backstabber'),
      type: 'untyped',
      modifier: source.potency > 2 ? 2 : 1,
      damageCategory: 'precision',
    });
  }
  for (const trait of traits) {
    const deadly = /^deadly-(\d?)(d\d+)?/.exec(trait);
    const fatal = /^fatal-(d\d+)$/.exec(trait);
    if (deadly) {
      const number = Number(deadly[1]) || 1;
      dice.push({
        slug: trait,
        label: formatTraitLabel(trait, locale),
        diceNumber: strikingDice > 1 ? strikingDice * number : number,
        dieSize: (deadly[2] as DamageDieSize | undefined) ?? base.die,
        critical: true,
      });
    } else if (fatal) {
      const dieSize = fatal[1] as DamageDieSize;
      dice.push({
        slug: trait,
        label: formatTraitLabel(trait, locale),
        diceNumber: 1,
        dieSize,
        critical: true,
        override: { dieSize },
      });
    }
  }

  // Nobody but the player knows which attack with this weapon it is
  const later = (slug: string, text: { ru: string; en: string }, modifier: number): Pf2eModifierInput => ({
    slug,
    ...named(text),
    type: 'circumstance',
    modifier,
    enabled: false,
  });
  const weaponDice = source.ownDice + strikingDice;
  if (has('forceful') && !isNpc) {
    after.push(
      later('forceful-second', { ru: 'Напористое, 2-я атака', en: 'Forceful 2nd Attack' }, weaponDice),
      later('forceful-third', { ru: 'Напористое, 3-я и далее', en: 'Forceful 3rd+ Attack' }, 2 * weaponDice),
    );
  }
  const lasting = (slug: string, damageType: DamageType): Pf2eModifierInput => ({
    slug,
    ...label(slug),
    type: 'untyped',
    modifier: strikingDice > 1 ? 2 : 1,
    damageType,
    damageCategory: 'persistent',
  });
  if (has('tearing')) after.push(lasting('tearing', 'bleed'));
  if (has('twin') && !isNpc) {
    after.push(later('twin-second', { ru: 'Парное, 2-я атака и далее', en: 'Twin 2nd+ Attack' }, weaponDice));
  }
  if (has('venomous')) after.push(lasting('venomous', 'poison'));
  const boost = traits.map((trait) => /^boost-(\d?)(d\d+)$/.exec(trait)).find(Boolean);
  if (boost) {
    dice.push({
      slug: 'boost',
      label: formatTraitLabel(boost[0], locale),
      diceNumber: (Number(boost[1]) || 1) + strikingDice,
      dieSize: boost[2] as DamageDieSize,
      critical: false,
      enabled: options.has(`item:boosted:${source.itemId}`),
    });
  }
  return { dice, before, after };
}

/** Property runes by their names; unknown ones do nothing. */
export const runesOf = (slugs: readonly string[]): WeaponPropertyRuneSpec[] =>
  slugs.flatMap((slug) => {
    const rune = WEAPON_PROPERTY_RUNES[slug];
    return rune ? [rune] : [];
  });

function runeDamage(
  source: StrikeDamageSource,
  base: StrikeDamagePart,
  options: ReadonlySet<string>,
  locale: 'ru' | 'en',
): { readonly dice: DamageDie[]; readonly modifiers: Pf2eModifierInput[]; readonly notes: DamageNote[] } {
  const runes = runesOf(source.runes);
  return {
    dice: runes.flatMap((rune) =>
      (rune.dice ?? []).map((die): DamageDie => ({
        ...die,
        slug: die.slug ?? rune.slug.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`),
        label: rune[locale],
        category: die.damageType === 'bleed' ? 'persistent' : (die.category ?? null),
        critical: die.critical ?? null,
        enabled: passes(die.predicate, options),
        predicate: die.predicate,
      })),
    ),
    modifiers: runes
      .filter((rune) => rune.slug === 'shockwave')
      .map((rune) => ({
        slug: rune.slug,
        ...named(rune),
        type: 'untyped' as const,
        modifier: base.dice,
        damageType: 'bludgeoning' as const,
        damageCategory: 'splash' as const,
        critical: false,
        predicate: ['item:melee', 'item:damage:type:bludgeoning'],
      })),
    notes: runes.flatMap((rune) =>
      (rune.damageNotes ?? []).map((note) => ({ ...note, title: { ru: rune.ru, en: rune.en } })),
    ),
  };
}

/** Switches off what does not apply to an attack with numbers of its own. */
function closeOff(source: StrikeDamageSource): {
  readonly die: (die: DamageDie) => DamageDie;
  readonly modifier: (mod: Pf2eModifierInput) => Pf2eModifierInput;
} {
  const { closed, traits } = source;
  if (!closed) return { die: (die) => die, modifier: (mod) => mod };
  const ofTrait = (slug: string): boolean =>
    traits.some((trait) => trait === slug || trait.startsWith(`${slug}-`));
  const forForms = (predicate: DamageDie['predicate']): boolean =>
    /"battle-form"/.test(JSON.stringify(predicate ?? []));
  if (closed === 'fixed') {
    return {
      die: (die) => (ofTrait(die.slug) ? die : { ...die, enabled: false }),
      modifier: (mod) => (ofTrait(mod.slug) || isSharedModifier(mod) ? mod : { ...mod, enabled: false }),
    };
  }
  return {
    die: (die) =>
      /^(?:deadly|fatal)-\d?d\d{1,2}$/.test(die.slug) || forForms(die.predicate)
        ? die
        : { ...die, enabled: false },
    modifier: (mod) =>
      isSharedModifier(mod) || (mod.modifier < 0 && mod.type !== 'ability') || forForms(mod.predicate)
        ? mod
        : { ...mod, enabled: false },
  };
}

/** Null when the attack deals no damage. */
export function strikeDamage(
  source: StrikeDamageSource,
  synthetics: RuleElementSynthetics | undefined,
  given: Iterable<string>,
  roll: { readonly target?: unknown; readonly locale?: 'ru' | 'en' } = {},
): DamageParts | null {
  const { domains, isNpc } = source;
  const locale = roll.locale ?? 'ru';
  const options = new Set([
    ...given,
    ...source.options,
    ...source.traits,
    source.isRanged ? 'ranged' : 'melee',
  ]);
  const rules: DamageRules = {
    synthetics,
    domains,
    options,
    roll: { weapon: source.weapon, target: roll.target },
    locale,
  };

  const precious: ReadonlySet<string> = new Set(DAMAGE_MATERIALS);
  const materials = [...new Set([...(isNpc ? source.traits : []), ...source.materials])].filter(
    (material): material is DamageMaterial => precious.has(material),
  );
  for (const material of materials) options.add(`item:material:${material}`);

  // The base damage as the rules change it
  const growth = { grown: source.dieUpgraded };
  const [own] = alterBase([partOf(source.base, materials)].flatMap((p) => p ?? []), rules, growth);
  const { persistent } = source;
  const [lasting] = persistent
    ? alterBase(
        [
          {
            damageType: persistent.type,
            category: 'persistent',
            terms: persistent.faces
              ? [{ modifier: 0, dice: { number: persistent.number, faces: persistent.faces } }]
              : [{ modifier: persistent.number, dice: null }],
          },
        ],
        rules,
      )
    : [];
  const rolled = own?.terms.find((term) => term.dice)?.dice;
  const current: StrikeDamagePart = {
    ...source.base,
    damageType: own?.damageType ?? source.base.damageType,
    dice: rolled?.number ?? 0,
    die: rolled ? (`d${rolled.faces}` as DamageDieSize) : source.base.die,
  };

  const critical = criticalSpecialization({ ...source, base: current }, rules);
  if (critical) options.add(SLUG);
  const runes = runeDamage(source, current, options, locale);
  const traits = traitDamage(source, current, options, locale);
  const base = [own, lasting].flatMap((entry) => entry ?? []);
  const splashes =
    traits.before.some((mod) => mod.damageCategory === 'splash') ||
    source.secondary.some((part) => part.category === 'splash');
  if (base.length === 0 && !splashes) return null;

  const secondary = source.secondary.filter((part) => part.dice > 0 || part.modifier !== 0);
  const nameOf = (category: DamageCategory | null) =>
    category === 'splash'
      ? source.traits.some((trait) => trait.startsWith('scatter-'))
        ? { ru: formatTraitLabel('scatter', 'ru'), en: formatTraitLabel('scatter', 'en') }
        : { ru: formatTraitLabel('splash', 'ru'), en: formatTraitLabel('splash', 'en') }
      : category === 'precision'
        ? CATEGORY_LABELS.precision
        : { ru: '', en: '' };
  const extraDice = secondary.flatMap((part): DamageDie[] =>
    part.dice > 0 && part.die
      ? [
          {
            slug: 'base',
            label: nameOf(part.category)[locale],
            diceNumber: part.dice,
            dieSize: part.die,
            damageType: part.damageType,
            category: part.category,
            critical: part.category === 'splash' ? false : null,
          },
        ]
      : [],
  );
  const extraModifiers = secondary
    .filter((part) => part.modifier !== 0)
    .map((part, i): Pf2eModifierInput => ({
      slug: i === 0 ? 'base' : `base-${i}`,
      ...named(nameOf(part.category)),
      type: 'untyped',
      modifier: part.modifier,
      damageType: part.damageType,
      damageCategory: part.category,
      critical: part.category === 'splash' ? false : null,
    }));

  const adjust = (modifiers: readonly Pf2eModifierInput[]): Pf2eModifierInput[] =>
    adjustDamage(rules, modifiers);
  const closing = closeOff(source);
  const bonuses = resolveDeferredValues(source.bonuses, rules.roll);
  const all = applyDamageRules(
    {
      base,
      dice: [...extraDice, ...(critical?.dice ?? []), ...runes.dice, ...traits.dice],
      modifiers: adjust([
        ...extraModifiers,
        ...(source.attribute ? [source.attribute] : []),
        ...traits.before,
        ...(critical?.modifiers ?? []),
        ...runes.modifiers,
        ...traits.after,
      ]).map(closing.modifier),
      bonuses: adjust(bonuses).map(closing.modifier),
    },
    rules,
    growth,
  );

  // Without base damage there is nothing to add to, only splash and persistent damage is left
  const bare = !base[0]?.terms.some((term) => term.dice || term.modifier !== 0);
  const fits = (category: DamageCategory | null | undefined): boolean =>
    !bare || category === 'splash' || category === 'persistent';
  const redirect = source.traits.includes('concussive')
    ? ([
        { from: 'piercing', to: 'bludgeoning' },
        { from: 'bludgeoning', to: 'piercing' },
      ] as const)
    : [];
  return {
    base:
      base.length > 0
        ? base
        : [{ damageType: current.damageType, category: null, terms: [{ modifier: 0, dice: null }], materials }],
    dice: all.dice.map(closing.die).filter((die) => fits(die.category)),
    modifiers: all.modifiers.filter((mod) => fits(mod.damageCategory)),
    maxIncreases: isNpc ? 1 : growth.grown ? 0 : 1,
    materials,
    notes: [...runes.notes, ...(critical?.notes ?? [])],
    bypass: {
      ignoredResistances: runesOf(source.runes).flatMap((rune) => rune.ignoredResistances ?? []),
      redirect,
    },
    options,
  };
}

/** What a sheet tells about damage: without a target and a critical hit. */
export interface DamageSummary {
  readonly dice: number;
  /** Null for a weapon that deals a set number. */
  readonly die: string | null;
  readonly flatBonus: number;
  readonly damageType: DamageType;
  /** The base damage without types: `2d8 + 4`. */
  readonly formula: string;
  /** All of the damage with types; empty when the attack deals none. */
  readonly typed: string;
}

/** Damage of a prepared attack. */
export interface PreparedStrikeDamage extends DamageSummary {
  readonly source: StrikeDamageSource;
}

export function prepareStrikeDamage(
  source: StrikeDamageSource,
  synthetics: RuleElementSynthetics | undefined,
  options: Iterable<string>,
): PreparedStrikeDamage {
  const parts = strikeDamage(source, synthetics, options);
  return { ...summarizeDamage(parts, source.base.damageType), source };
}

export function summarizeDamage(parts: DamageParts | null, damageType: DamageType = 'untyped'): DamageSummary {
  if (!parts) return { dice: 0, die: null, flatBonus: 0, damageType, formula: '0', typed: '' };
  const modifiers = parts.modifiers.map((mod) => damageModifierOf(mod, 'ru'));
  const { maxIncreases } = parts;
  const { base, dice } = overrideBaseDice(parts.base, parts.dice, { maxIncreases });
  const [main] = base;
  const type = main!.damageType;
  const ownKind = (part: {
    readonly damageType?: DamageType | null;
    readonly category?: DamageCategory | null;
    readonly critical?: boolean | null;
    readonly enabled?: boolean;
  }): boolean =>
    part.enabled !== false &&
    part.critical !== true &&
    (part.category ?? null) === main!.category &&
    (part.damageType ?? type) === type;
  const terms: DamageTerm[] = [
    ...main!.terms,
    ...dice.filter(ownKind).flatMap((die): DamageTerm[] => {
      const faces = dieFaces(die.dieSize) ?? main!.terms.find((term) => term.dice)?.dice?.faces;
      return faces && die.diceNumber > 0 ? [{ modifier: 0, dice: { number: die.diceNumber, faces } }] : [];
    }),
    ...modifiers.filter(ownKind).map((mod): DamageTerm => ({ modifier: mod.modifier, dice: null })),
  ];
  const rolled = main!.terms.find((term) => term.dice)?.dice;
  return {
    dice: rolled?.number ?? 0,
    die: rolled ? `d${rolled.faces}` : null,
    flatBonus: terms.reduce((sum, term) => sum + term.modifier, 0),
    damageType: type,
    formula: formatTerms(terms),
    typed:
      createDamageFormula({ base: parts.base, dice: parts.dice, modifiers, maxIncreases, kinds: parts.kinds })
        ?.formula ?? '',
  };
}
