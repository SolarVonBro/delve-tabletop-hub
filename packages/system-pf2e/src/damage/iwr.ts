import type { DamagePart, DamageRoll } from '@delve/shared';
import { DAMAGE_TYPE_LABELS, type DamageType } from '../constants/index.js';
import { evaluatePredicate, type PredicateStatement, type RawPredicate } from '../rules/modifiers/index.js';
import type { DamageBypass } from './damageRules.js';
import { IWR_TYPE_LABELS } from './iwrLabels.js';
import { DAMAGE_MATERIALS, damageTypeGroup } from './values.js';

/**
 * Immunities, weaknesses and resistances, as `actor/data/iwr.ts` and `system/damage/iwr.ts` of
 * `foundryvtt/pf2e`: every one of them is a question to the roll options of the damage.
 */

type Locale = 'ru' | 'en';
type Kind = 'immunity' | 'weakness' | 'resistance';

/** "Except silver", or an exception a rule describes itself. */
export type IwrException = string | { readonly definition: RawPredicate; readonly label: string };

export interface IwrImmunity {
  readonly type: string;
  readonly exceptions?: readonly IwrException[];
  /** What a `custom` one is about. */
  readonly definition?: RawPredicate;
  readonly label?: { readonly ru: string; readonly en: string };
}

export interface IwrWeakness extends IwrImmunity {
  readonly value: number;
  /** A weakness to a touch, not to damage: it counts once per roll. */
  readonly applyOnce?: boolean;
}

export interface IwrResistance extends IwrImmunity {
  readonly value: number;
  readonly doubleVs?: readonly IwrException[];
}

export interface IwrProfile {
  readonly immunities: readonly IwrImmunity[];
  readonly weaknesses: readonly IwrWeakness[];
  readonly resistances: readonly IwrResistance[];
}

export const NO_IWR: IwrProfile = { immunities: [], weaknesses: [], resistances: [] };

const TRADITIONS = ['arcane', 'divine', 'occult', 'primal'];

/** Weaknesses to things that "[don't] normally deal damage, such as water". */
const APPLY_ONCE: ReadonlySet<string> = new Set([
  ...TRADITIONS,
  'air',
  'arrow-vulnerability',
  'axe-vulnerability',
  'critical-hits',
  'earth',
  'ghost-touch',
  'holy',
  'metal',
  'plant',
  'radiation',
  'salt-water',
  'salt',
  'spells',
  'unholy',
  'water',
  'wood',
]);

// --- What an entry is about -----------------------------------------------------------------------------

const ITEM_TRAITS: ReadonlySet<string> = new Set([
  'air',
  'alchemical',
  'auditory',
  'disease',
  'earth',
  'light',
  'metal',
  'olfactory',
  'prediction',
  'radiation',
  'time',
  'visual',
  'water',
  'wood',
]);

const anyOf = (...options: PredicateStatement[]): PredicateStatement => ({ or: options });

const DESCRIPTIONS: Readonly<Record<string, readonly PredicateStatement[]>> = {
  'all-damage': ['damage'],
  'area-damage': ['area-damage'],
  'arrow-vulnerability': ['item:group:bow'],
  axes: ['item:group:axe'],
  'axe-vulnerability': ['item:group:axe'],
  'critical-hits': ['check:outcome:critical-success'],
  emotion: ['item:type:effect', 'item:trait:emotion'],
  energy: ['damage:category:energy'],
  physical: ['damage:category:physical'],
  'fear-effects': ['item:type:effect', 'item:trait:fear'],
  'ghost-touch': [
    anyOf(
      'item:rune:property:astral',
      'item:rune:property:ghost-touch',
      'item:rune:property:greater-astral',
    ),
  ],
  holy: [anyOf('origin:action:trait:holy', 'item:trait:holy')],
  unholy: [anyOf('origin:action:trait:unholy', 'item:trait:unholy')],
  magic: [anyOf('origin:action:trait:impulse', 'item:from-spell', 'item:type:spell')],
  magical: [
    anyOf(
      'item:magical',
      'origin:action:trait:magical',
      ...TRADITIONS.map((tradition) => `origin:action:trait:${tradition}`),
    ),
  ],
  mental: [anyOf('damage:type:mental', { and: ['item:type:effect', 'item:trait:mental'] })],
  'non-magical': [{ not: 'item:magical' }],
  'object-immunities': [
    anyOf(
      ...['bleed', 'mental', 'poison', 'spirit', 'vitality', 'void'].map((type) => `damage:type:${type}`),
      'origin:action:trait:vitality',
      'origin:action:trait:void',
    ),
  ],
  'persistent-damage': ['damage:category:persistent'],
  precision: ['damage:component:precision'],
  'splash-damage': ['damage:component:splash'],
  spells: ['damage', anyOf('item:type:spell', 'item:from-spell', 'item:trait:impulse')],
  'damage-from-spells': ['damage', anyOf('item:type:spell', 'item:from-spell', 'item:trait:impulse')],
  'unarmed-attacks': ['item:category:unarmed'],
  weapons: ['item:type:weapon', { not: 'item:category:unarmed' }],
};

const MATERIALS: ReadonlySet<string> = new Set(DAMAGE_MATERIALS);

function describeMaterial(material: string, kind: Kind): PredicateStatement {
  const own = `damage:material:${material}`;
  if (material === 'adamantine' && kind === 'resistance') return anyOf(own, 'damage:material:keep-stone');
  if (material === 'cold-iron' && kind === 'weakness') return anyOf(own, 'damage:material:sovereign-steel');
  if (material === 'silver' && kind === 'weakness') return anyOf(own, 'damage:material:dawnsilver');
  if (material === 'duskwood') return anyOf(own, { and: ['self:mode:undead', 'damage:material:peachwood'] });
  return own;
}

function describe(entry: IwrException, kind: Kind): readonly PredicateStatement[] {
  if (typeof entry !== 'string') return entry.definition;
  const known = DESCRIPTIONS[entry];
  if (known) return known;
  if (ITEM_TRAITS.has(entry)) return [`item:trait:${entry}`];
  if (TRADITIONS.includes(entry)) return [anyOf(`item:trait:${entry}`, `origin:action:trait:${entry}`)];
  if (entry in DAMAGE_TYPE_LABELS) return [`damage:type:${entry}`];
  if (MATERIALS.has(entry)) return [describeMaterial(entry, kind)];
  // Conditions and effects: no damage is ever one of them
  return ['item:type:condition', `item:slug:${entry}`];
}

const whole = (statements: readonly PredicateStatement[]): PredicateStatement =>
  statements.length === 1 ? statements[0]! : { and: [...statements] };

const predicates = new WeakMap<IwrImmunity, RawPredicate>();

function predicateOf(entry: IwrImmunity, kind: Kind): RawPredicate {
  const known = predicates.get(entry);
  if (known) return known;
  const about = entry.type === 'custom' ? (entry.definition ?? []) : describe(entry.type, kind);
  const except = (entry.exceptions ?? []).map((exception) =>
    whole(describe(exception, kind).filter((statement) => statement !== 'damage')),
  );
  const predicate = [...about, ...(except.length > 0 ? [{ nor: except }] : [])];
  predicates.set(entry, predicate);
  return predicate;
}

const test = (entry: IwrImmunity, kind: Kind, options: ReadonlySet<string>): boolean =>
  evaluatePredicate(predicateOf(entry, kind), options);

/** The value of a resistance against this very damage ("double resistance vs. non-magical"). */
function valueAgainst(resistance: IwrResistance, options: ReadonlySet<string>): number {
  const { doubleVs = [], value } = resistance;
  const doubles = doubleVs.some((entry) => evaluatePredicate([...describe(entry, 'resistance')], options));
  return doubles ? value * 2 : value;
}

// --- Names ----------------------------------------------------------------------------------------------

const nameOf = (entry: IwrException, locale: Locale): string =>
  typeof entry !== 'string'
    ? entry.label
    : (DAMAGE_TYPE_LABELS[entry as DamageType]?.[locale].toLowerCase() ??
      IWR_TYPE_LABELS[entry]?.[locale] ??
      entry);

/** Name of a type alone, without what is excepted. */
export const iwrTypeName = (type: string, locale: Locale): string => nameOf(type, locale);

const typeName = (entry: IwrImmunity, locale: Locale): string =>
  entry.type === 'custom' ? (entry.label?.[locale] ?? 'custom') : nameOf(entry.type, locale);

/** "physical 5 (except silver; double resistance vs. non-magical)". */
export function iwrLabel(
  entry: IwrImmunity & Partial<Pick<IwrResistance, 'value' | 'doubleVs'>>,
  locale: Locale,
  withValue = true,
): string {
  const either = new Intl.ListFormat(locale, { type: 'disjunction' });
  const list = (entries: readonly IwrException[]): string =>
    either.format(entries.map((other) => nameOf(other, locale)));
  const { exceptions = [], doubleVs = [], value } = entry;
  const notes = [
    exceptions.length > 0 ? `${locale === 'ru' ? 'кроме' : 'except'} ${list(exceptions)}` : '',
    doubleVs.length > 0
      ? `${locale === 'ru' ? 'двойное сопротивление против' : 'double resistance vs.'} ${list(doubleVs)}`
      : '',
  ].filter(Boolean);
  return [
    typeName(entry, locale),
    withValue && value !== undefined ? String(value) : '',
    notes.length > 0 ? `(${notes.join('; ')})` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

// --- Rules that change them -----------------------------------------------------------------------------

export type IwrChange<T extends IwrImmunity> = T & {
  readonly mode?: 'remove';
  /** Takes the place of the same entry even when that one is higher. */
  readonly override?: boolean;
  readonly source?: string;
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** What rules add and take away, one after another (`rule-element/iwr/*.ts`). */
export function changeIwr<T extends IwrImmunity & { readonly value?: number; readonly doubleVs?: unknown }>(
  base: readonly T[],
  changes: readonly IwrChange<T>[],
): T[] {
  const out = [...base];
  for (const { mode, override, ...rest } of changes) {
    const entry = rest as unknown as T;
    if (mode === 'remove') {
      const index = out.findIndex((other) => other.type === entry.type);
      if (index >= 0) out.splice(index, 1);
      continue;
    }
    const isImmunity = entry.value === undefined;
    const index = out.findIndex(
      (other) =>
        other.type === entry.type &&
        ((isImmunity && !entry.exceptions?.length) || same(other.exceptions, entry.exceptions)) &&
        same(other.doubleVs, entry.doubleVs) &&
        same(other.definition, entry.definition),
    );
    const found = out[index];
    if (!found) out.push(entry);
    else if (isImmunity) continue;
    else if (override) out.splice(index, 1, entry);
    else out[index] = { ...found, value: Math.max(found.value ?? 0, entry.value ?? 0) };
  }
  return out;
}

// --- What they do to damage -----------------------------------------------------------------------------

export interface IwrApplication {
  readonly category: 'unaffected' | 'immunity' | 'weakness' | 'resistance' | 'reduction';
  readonly type: string;
  readonly adjustment: number;
  /** The damage counted as another type that hurts more. */
  readonly redirect?: string;
  /** The attack ignores the resistance. */
  readonly ignored?: boolean;
}

export interface IwrContext {
  /** Options of the damage and of the one who takes it. */
  readonly options: Iterable<string>;
  readonly critical?: boolean;
  readonly bypass?: DamageBypass;
  /** "Vitality damage harms only the undead". */
  readonly affects?: (type: string) => boolean;
  /** Persistent damage is being dealt, and not only begins. */
  readonly persistentNow?: boolean;
  readonly locale: Locale;
}

export interface IwrResult {
  readonly finalDamage: number;
  readonly applications: readonly IwrApplication[];
  /** Persistent damage the creature is not immune to. */
  readonly persistent: readonly DamagePart[];
}

/** Statements about one part of the damage (`DamageInstance#formalDescription`). */
function describePart(part: DamagePart): string[] {
  const group = part.type in DAMAGE_TYPE_LABELS ? damageTypeGroup(part.type as DamageType) : null;
  return [
    'damage',
    `damage:type:${part.type}`,
    ...(group ? [`damage:category:${group}`] : []),
    ...(part.persistent ? ['damage:category:persistent'] : []),
    ...part.materials.map((material) => `damage:material:${material}`),
  ];
}

const optionsOfType = (type: DamageType): ReadonlySet<string> => {
  const group = damageTypeGroup(type);
  return new Set([`damage:type:${type}`, ...(group ? [`damage:category:${group}`] : [])]);
};

interface Working {
  readonly resistance: IwrResistance;
  readonly value: number;
  readonly ignored: boolean;
}

const highestOf = <T extends { readonly value: number }>(entries: readonly T[]): T | null =>
  entries.reduce<T | null>((best, entry) => (!best || entry.value > best.value ? entry : best), null);

type Redirect = NonNullable<DamageBypass['redirect']>[number];

/** "Use the weaker of the target's resistance or immunity to piercing or to bludgeoning". */
function redirectResistance(
  redirects: readonly Redirect[],
  immunities: readonly IwrImmunity[],
  resistances: readonly Working[],
  highest: { readonly type: string; readonly value: number } | null,
): { readonly redirect: Redirect; readonly resistance: Working | null } | null {
  if (!highest) return null;
  let best: { redirect: Redirect; resistance: Working | null } | null = null;
  for (const redirect of redirects) {
    if (redirect.from !== highest.type || redirect.to === highest.type) continue;
    const options = optionsOfType(redirect.to);
    if (immunities.some((entry) => test(entry, 'immunity', options))) continue;
    if (best && !best.resistance) return best;
    const resistance = resistances.find((r) => !r.ignored && test(r.resistance, 'resistance', options)) ?? null;
    const least = Math.min(highest.value, best?.resistance?.value ?? Infinity);
    if ((resistance?.value ?? 0) < least) best = { redirect, resistance };
  }
  return best;
}

export function applyIwr(roll: DamageRoll, profile: IwrProfile, context: IwrContext): IwrResult {
  const { immunities, weaknesses, resistances } = profile;
  const { locale, critical = false, bypass = {}, affects = () => true, persistentNow = false } = context;
  const redirects = bypass.redirect ?? [];
  const ignored = (bypass.ignoredResistances ?? []).map((type): IwrResistance => ({ type, value: Infinity }));
  const label = (entry: IwrImmunity): string => iwrLabel(entry, locale, false);
  const given = [...context.options, ...(critical ? ['check:outcome:critical-success'] : [])];

  const parts = roll.parts.map((part) => ({
    part,
    options: new Set([...describePart(part), ...given]),
    waits: part.persistent && !persistentNow,
  }));
  const onceOnly = weaknesses.filter(
    (weakness) =>
      (weakness.applyOnce ?? APPLY_ONCE.has(weakness.type)) &&
      parts.some(({ options, waits }) => !waits && test(weakness, 'weakness', options)),
  );
  const persistent: DamagePart[] = [];

  const applyTo = ({ part, options, waits }: (typeof parts)[number]): IwrApplication[] => {
    const total = Math.max(0, part.total);
    if (!affects(part.type)) return [{ category: 'unaffected', type: nameOf(part.type, locale), adjustment: -total }];

    // Step 1: immunities; those to critical hits and precision damage take only a part of the damage
    const redirectOf = (entry: IwrImmunity): Redirect | undefined =>
      redirects.find(
        ({ from, to }) =>
          test(entry, 'immunity', optionsOfType(from)) &&
          !immunities.some((other) => test(other, 'immunity', optionsOfType(to))),
      );
    const applicable = immunities.filter(
      (entry) => entry.type !== 'critical-hits' && test(entry, 'immunity', options),
    );
    const immune = applicable.find((entry) => !redirectOf(entry));
    if (immune) return [{ category: 'immunity', type: label(immune), adjustment: -total }];

    const out: IwrApplication[] = [];
    let redirected: DamageType | null = null;
    for (const entry of applicable) {
      const redirect = redirectOf(entry)!;
      redirected = redirect.to;
      out.push({
        category: 'immunity',
        type: typeName(entry, locale),
        adjustment: 0,
        redirect: nameOf(redirect.to, locale),
      });
    }

    const critImmunity = critical
      ? immunities.find((entry) => entry.type === 'critical-hits' && test(entry, 'immunity', options))
      : undefined;
    const undoubles = critImmunity !== undefined && part.undoubled < total;
    if (undoubles) {
      out.push({ category: 'immunity', type: label(critImmunity), adjustment: part.undoubled - total });
    }

    const precise = new Set([...options, 'damage:component:precision']);
    const precisionImmunity = immunities.find((entry) => entry.type === 'precision');
    // Immunity to critical hits has taken the other half already
    const precision = undoubles ? Math.floor(part.precision / 2) : part.precision;
    if (precision > 0 && precisionImmunity && test(precisionImmunity, 'immunity', precise)) {
      const most = Math.min(precision, undoubles ? part.undoubled : total);
      if (most > 0) out.push({ category: 'immunity', type: label(precisionImmunity), adjustment: -most });
    }

    const afterImmunities = Math.max(0, out.reduce((sum, { adjustment }) => sum + adjustment, total));
    if (waits) persistent.push(part);
    if (afterImmunities === 0) return out;

    // Step 2: the highest weakness
    const weakness = highestOf([
      ...weaknesses.filter((entry) => !onceOnly.includes(entry) && test(entry, 'weakness', options)),
      ...(precision > 0
        ? weaknesses.filter((entry) => entry.type === 'precision' && test(entry, 'weakness', precise))
        : []),
      ...(part.splash > 0 ? weaknesses.filter((entry) => entry.type === 'splash-damage').slice(0, 1) : []),
    ]);
    if (weakness) out.push({ category: 'weakness', type: label(weakness), adjustment: weakness.value });
    const afterWeaknesses = afterImmunities + (weakness?.value ?? 0);

    // Step 3: the highest resistance the attack does not ignore
    const isIgnored = ignored.some((entry) => test(entry, 'resistance', options));
    const working = resistances.map((resistance) => ({
      resistance,
      value: valueAgainst(resistance, options),
      ignored: isIgnored,
      applies:
        test(resistance, 'resistance', options) &&
        !applicable.some(
          (entry) =>
            entry.type === resistance.type &&
            (entry.exceptions ?? []).every((e) => resistance.exceptions?.some((other) => same(e, other))),
        ),
    }));
    const against: Working[] = working.filter((entry) => entry.applies && entry.resistance.type !== 'critical-hits');
    const critResistance = critical && resistances.find((entry) => entry.type === 'critical-hits');
    if (critResistance && total > part.undoubled) {
      const value = Math.min(valueAgainst(critResistance, options), total - part.undoubled);
      against.push({ resistance: critResistance, value, ignored: isIgnored });
    }
    const precisionResistance =
      precision > 0 && !precisionImmunity
        ? resistances.find((entry) => entry.type === 'precision' && test(entry, 'resistance', precise))
        : undefined;
    if (precisionResistance) {
      const value = Math.min(valueAgainst(precisionResistance, options), precision);
      against.push({ resistance: precisionResistance, value, ignored: false });
    }
    const highest = highestOf(against.filter((entry) => !entry.ignored));

    const [first] = applicable;
    const redirect = redirectResistance(
      redirects,
      immunities,
      working,
      first
        ? { type: first.type, value: Infinity }
        : highest && { type: highest.resistance.type, value: highest.value },
    );
    const final = highest ?? redirect?.resistance;
    if (final?.value) {
      const value = redirect ? (redirect.resistance?.value ?? 0) : final.value;
      out.push({
        category: 'resistance',
        type: label(final.resistance),
        adjustment: -Math.min(afterWeaknesses, value),
        ...(redirect && redirect.redirect.to !== redirected
          ? { redirect: nameOf(redirect.redirect.to, locale) }
          : {}),
      });
    } else if (against.some((entry) => entry.ignored)) {
      const entry = ignored.find((other) => test(other, 'resistance', options))!;
      out.push({ category: 'resistance', type: typeName(entry, locale), adjustment: 0, ignored: true });
    }
    return out;
  };

  const order = ['unaffected', 'immunity', 'weakness', 'resistance', 'reduction'];
  const applications = [
    ...parts.flatMap(applyTo),
    ...onceOnly.map((entry): IwrApplication => ({
      category: 'weakness',
      type: typeName(entry, locale),
      adjustment: entry.value,
    })),
  ].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  const change = applications.reduce((sum, { adjustment }) => sum + adjustment, 0);
  return { finalDamage: Math.max(0, roll.total + change), applications, persistent };
}

/** "Resistance: physical (except silver) −5". */
export function describeApplication(application: IwrApplication, locale: Locale): string {
  const { category, type, adjustment, redirect, ignored } = application;
  const names: Record<IwrApplication['category'], { ru: string; en: string }> = {
    unaffected: { ru: 'Не действует', en: 'Unaffected by' },
    immunity: { ru: 'Иммунитет', en: 'Immunity' },
    weakness: { ru: 'Слабость', en: 'Weakness' },
    resistance: ignored
      ? { ru: 'Сопротивление обойдено', en: 'Resistance ignored' }
      : { ru: 'Сопротивление', en: 'Resistance' },
    reduction: { ru: 'Уменьшено', en: 'Reduced by' },
  };
  const as = redirect ? ` (${locale === 'ru' ? 'считается как' : 'treated as'} ${redirect})` : '';
  const change = adjustment === 0 ? '' : ` ${adjustment < 0 ? '−' : '+'}${Math.abs(adjustment)}`;
  return `${names[category][locale]}: ${type}${as}${change}`;
}
