import {
  DAMAGE_TYPE_LABELS,
  type DamageCategory,
  type DamageType,
  type DegreeOfSuccess,
} from '../constants/index.js';
import { stepDamageDie, type DamageDieSize } from '../rules/elements/valueResolver.js';
import { PERSISTENT_LABEL, SPLASH_LABEL, type DamageKind, type DamageMaterial } from './values.js';

/**
 * Builds the formula of a damage roll from its parts (`system/damage/formula.ts`): what a critical hit
 * doubles, what it adds, and which type every die and modifier has.
 */

export interface DamageTerm {
  readonly modifier: number;
  readonly dice: { readonly number: number; readonly faces: number } | null;
}

export interface BaseDamage {
  readonly damageType: DamageType;
  readonly category: DamageCategory | null;
  readonly terms: readonly DamageTerm[];
  readonly materials?: readonly DamageMaterial[];
}

export interface DamageDiceOverride {
  readonly upgrade?: boolean;
  readonly downgrade?: boolean;
  readonly damageType?: DamageType;
  readonly diceNumber?: number;
  readonly dieSize?: DamageDieSize;
}

export interface DamageDice {
  readonly slug: string;
  readonly label: string;
  readonly diceNumber: number;
  /** The die of the base damage when absent. */
  readonly dieSize?: DamageDieSize | null;
  /** The type of the base damage when absent. */
  readonly damageType?: DamageType | null;
  readonly category?: DamageCategory | null;
  /** `true`: only on a critical hit, not doubled; `false`: never doubled; `null`: doubled. */
  readonly critical?: boolean | null;
  readonly enabled?: boolean;
  /** Changes the base damage instead of adding to it. */
  readonly override?: DamageDiceOverride | null;
}

export interface DamageModifier {
  readonly slug: string;
  readonly label: string;
  readonly modifier: number;
  readonly type?: string;
  readonly damageType?: DamageType | null;
  readonly category?: DamageCategory | null;
  readonly critical?: boolean | null;
  readonly enabled?: boolean;
}

export interface DamageFormulaInput {
  readonly base: readonly BaseDamage[];
  readonly dice?: readonly DamageDice[];
  readonly modifiers?: readonly DamageModifier[];
  /** How many times a die may grow; a weapon die grows once. */
  readonly maxIncreases?: number;
  readonly kinds?: readonly DamageKind[];
}

export interface DamageFormulaOptions {
  readonly degree?: DegreeOfSuccess;
  /** World setting `critRule`: double the result or the number of dice. */
  readonly critRule?: 'doubledamage' | 'doubledice';
  readonly locale?: 'ru' | 'en';
}

export interface DamageFormula {
  readonly formula: string;
  /** What the damage is made of: `1d8 + 4 Slashing`, `Sneak Attack +1d6`. */
  readonly breakdown: readonly string[];
}

const FACES: readonly number[] = [4, 6, 8, 10, 12];
const CATEGORIES = [null, 'persistent', 'precision', 'splash'] as const;

export const dieFaces = (die: string | null | undefined): number | null => {
  const faces = Number(die?.replace('d', ''));
  return FACES.includes(faces) ? faces : null;
};

/** Merges dice of the same size, the largest first, and all constants. */
export function combineTerms(terms: readonly DamageTerm[]): DamageTerm[] {
  const numbers = new Map<number, number>();
  for (const { dice } of terms) {
    if (dice) numbers.set(dice.faces, (numbers.get(dice.faces) ?? 0) + dice.number);
  }
  const modifier = terms.reduce((sum, term) => sum + term.modifier, 0);
  const combined: DamageTerm[] = [...numbers]
    .filter(([, number]) => number > 0)
    .sort(([a], [b]) => b - a)
    .map(([faces, number]) => ({ modifier: 0, dice: { number, faces } }));
  if (modifier !== 0) combined.push({ modifier, dice: null });
  return combined.length > 0 ? combined : [{ modifier: 0, dice: null }];
}

/** `2d6 + 4` as terms. Null for a formula with anything but dice, numbers, `+` and `-`. */
export function parseDamageTerms(formula: string): DamageTerm[] | null {
  const compact = formula.replace(/[\s()]/g, '').replace(/[–—−]/g, '-');
  if (!/^[+-]?\d+(?:d\d+)?(?:[+-]\d+(?:d\d+)?)*$/i.test(compact)) return null;
  return [...compact.matchAll(/([+-]?)(\d+)(?:d(\d+))?/gi)].map(([, sign, count, faces]) => {
    const amount = Number(count) * (sign === '-' ? -1 : 1);
    return faces
      ? { modifier: 0, dice: { number: amount, faces: Number(faces) } }
      : { modifier: amount, dice: null };
  });
}

/** `2d6 + 4` from terms, without types. */
export function formatTerms(terms: readonly DamageTerm[], doubleDice = false): string {
  const combined = combineTerms(terms);
  const dice = combined.flatMap((term) =>
    term.dice
      ? [doubleDice ? `${term.dice.number * 2}d${term.dice.faces}[doubled]` : `${term.dice.number}d${term.dice.faces}`]
      : [],
  );
  const constant = combined.find((term) => !term.dice)?.modifier ?? 0;
  if (dice.length === 0) return doubleDice && constant ? `2 * ${constant}` : String(constant);
  if (constant === 0) return dice.join(' + ');
  const amount = doubleDice ? `2 * ${Math.abs(constant)}` : String(Math.abs(constant));
  return `${dice.join(' + ')} ${constant > 0 ? '+' : '-'} ${amount}`;
}

interface Partial extends DamageTerm {
  /** Null for the base damage: its parts are told in one piece. */
  readonly label: string | null;
  readonly category: DamageCategory | null;
  readonly critical: boolean | null;
  readonly materials: readonly DamageMaterial[];
}

const hasOperators = (formula: string): boolean => /[-+*/]/.test(formula);

/** Damage dice whose rules replace or grow the dice of the base damage. */
export function overrideBaseDice(
  base: readonly BaseDamage[],
  dice: readonly DamageDice[],
  options: { readonly critical?: boolean; readonly maxIncreases?: number } = {},
): { readonly base: BaseDamage[]; readonly dice: DamageDice[] } {
  const critical = options.critical === true;
  const limit = options.maxIncreases ?? Infinity;
  const overrides = dice.filter((d) => d.enabled !== false && d.override);
  let extra = [...dice];
  if (overrides.length === 0) return { base: [...base], dice: extra };

  const changed = base.map((entry): BaseDamage => {
    const at = entry.terms.findIndex((term) => term.dice);
    if (at < 0) return entry;
    const fitting = overrides.filter(
      (d) =>
        ((d.critical ?? null) === null || d.critical === critical) &&
        (!d.damageType || d.damageType === entry.damageType),
    );
    const count = (key: 'upgrade' | 'downgrade'): number =>
      Math.min(limit, fitting.filter((d) => d.override?.[key]).length);
    let { number, faces } = entry.terms[at]!.dice!;
    const size = stepDamageDie(`d${faces}` as DamageDieSize, count('upgrade') - count('downgrade'));
    faces = dieFaces(size) ?? faces;
    let { damageType } = entry;
    for (const { override } of fitting) {
      const type = override?.damageType;
      if (type) {
        damageType = type;
        // The dice of deadly and fatal have the type of the weapon
        extra = extra.map((d) => (/^(?:deadly|fatal)-/.test(d.slug) ? { ...d, damageType: type } : d));
      }
      number = override?.diceNumber ?? number;
      faces = dieFaces(override?.dieSize) ?? faces;
    }
    const terms = entry.terms.map((term, i) => (i === at ? { ...term, dice: { number, faces } } : term));
    return { ...entry, damageType, terms };
  });
  return { base: changed, dice: extra };
}

/** Null when nothing is dealt: a critical failure, or a miss without splash damage. */
export function createDamageFormula(
  input: DamageFormulaInput,
  options: DamageFormulaOptions = {},
): DamageFormula | null {
  const { degree = 'success', critRule = 'doubledamage', locale = 'ru' } = options;
  if (degree === 'criticalFailure' || input.base.length === 0) return null;
  const critical = degree === 'criticalSuccess';
  const missed = degree === 'failure';
  const applies = (part: { enabled?: boolean; category?: DamageCategory | null; critical?: boolean | null }) =>
    part.enabled !== false &&
    (critical || part.critical !== true) &&
    (!missed || part.category === 'splash');

  const { base, dice } = overrideBaseDice(input.base, input.dice ?? [], {
    critical,
    maxIncreases: input.maxIncreases,
  });
  const modifiers = (input.modifiers ?? []).filter((m) => m.enabled !== false);

  const types = new Map<DamageType, Partial[]>();
  const add = (type: DamageType, partial: Partial): void => {
    types.set(type, [...(types.get(type) ?? []), partial]);
  };
  for (const entry of base) {
    if (missed && entry.category !== 'splash') continue;
    for (const term of entry.terms) {
      add(entry.damageType, {
        ...term,
        label: null,
        category: entry.category,
        critical: null,
        materials: entry.materials ?? [],
      });
    }
  }

  for (const die of dice.filter(applies)) {
    const matching = base.find((b) => b.damageType === die.damageType) ?? base[0]!;
    const faces = dieFaces(die.dieSize) ?? matching.terms.find((term) => term.dice)?.dice?.faces;
    if (die.diceNumber <= 0 || !faces) continue;
    add(die.damageType ?? matching.damageType, {
      label: `${die.label} +${die.diceNumber}d${faces}`,
      dice: { number: die.diceNumber, faces },
      modifier: 0,
      category: die.category ?? null,
      critical: die.critical ?? null,
      materials: [],
    });
  }

  // A bonus or a penalty needs damage of its type and category to change
  const receivers: { damageType?: DamageType | null; category?: DamageCategory | null }[] = [
    ...base,
    ...dice.filter((d) => d.enabled !== false),
    ...modifiers.filter((m) => m.modifier > 0 && (m.type ?? 'untyped') === 'untyped'),
  ];
  for (const modifier of modifiers.filter(applies)) {
    const type = modifier.type ?? 'untyped';
    const category = modifier.category ?? null;
    const sameType = (b: (typeof receivers)[number]): boolean =>
      b.damageType === (modifier.damageType ?? b.damageType);
    const plain = type === 'ability' || (type === 'untyped' && modifier.modifier >= 0);
    const matching = plain
      ? (receivers.find(sameType) ?? base[0])
      : receivers.find((b) => sameType(b) && (b.category ?? null) === category);
    if (!matching) continue;
    add(modifier.damageType ?? matching.damageType ?? 'untyped', {
      label: `${modifier.label} ${modifier.modifier < 0 ? '-' : '+'}${Math.abs(modifier.modifier)}`,
      dice: null,
      modifier: modifier.modifier,
      category,
      critical: modifier.critical ?? null,
      materials: [],
    });
  }

  const formulas: string[] = [];
  const breakdown: string[] = [];
  for (const persistent of [false, true]) {
    for (const [type, all] of types) {
      const partials = all.filter((p) => (p.category === 'persistent') === persistent);
      if (partials.length === 0) continue;

      const categorized = (inclusion: readonly (boolean | null)[], doubleDice = false): string[] =>
        CATEGORIES.flatMap((category) => {
          const own = partials.filter((p) => p.category === category && inclusion.includes(p.critical));
          const expression = formatTerms(own, doubleDice);
          if (expression === '0') return [];
          if (category !== 'precision' && category !== 'splash') return [expression];
          return [
            hasOperators(expression) || expression.endsWith(']')
              ? `(${expression})[${category}]`
              : `${expression}[${category}]`,
          ];
        });
      const sum = (parts: readonly string[]): string => parts.join(' + ').replace(/ \+ -(\d+)/g, ' - $1');

      let formula: string;
      if (critical) {
        const doubleDice = critRule === 'doubledice';
        const doubled = sum(categorized([null], doubleDice));
        const once = sum(categorized([true, false]));
        const twice =
          doubled && !doubleDice ? `2 * ${hasOperators(doubled) ? `(${doubled})` : doubled}` : doubled;
        formula = sum([twice, once].filter(Boolean));
      } else {
        formula = sum(categorized([null, false]));
      }
      if (!formula && persistent) continue;

      const kinds = input.kinds ?? ['damage'];
      const flavor = [
        ...(kinds.includes('healing') ? (kinds.includes('damage') ? ['damage', 'healing'] : ['healing']) : []),
        ...(type === 'untyped' && !persistent ? [] : [type]),
        ...(persistent ? ['persistent'] : []),
        ...new Set(all.flatMap((p) => p.materials)),
      ].join(',');
      const head = !formula || /^(?:\d+(?:d\d+)?|\([^()]*\))$/.test(formula) ? formula || '0' : `(${formula})`;
      formulas.push(flavor ? `${head}[${flavor}]` : head);

      const labels = CATEGORIES.flatMap((category) => {
        const own = partials.filter((p) => p.category === category);
        const plain = own.filter((p) => p.label === null);
        const named = own.flatMap((p) => (p.label === null ? [] : [{ label: p.label, critical: p.critical }]));
        if (plain.length === 0) return named;
        const text = formatTerms(plain);
        if (text === '0' && named.length > 0) return named;
        const suffix = category === 'splash' ? ` ${SPLASH_LABEL[locale]}` : '';
        return [{ label: `${text}${suffix}`, critical: null }, ...named];
      });
      const ordered = [
        ...labels.filter((entry) => entry.critical !== true),
        ...(critical ? labels.filter((entry) => entry.critical === true) : []),
      ].map((entry) => entry.label);
      if (ordered.length > 0) {
        const typeLabel = DAMAGE_TYPE_LABELS[type][locale];
        ordered[0] += ` ${persistent ? `${PERSISTENT_LABEL[locale]}: ${typeLabel}` : typeLabel}`;
        breakdown.push(...ordered);
      }
    }
  }
  return formulas.length > 0 ? { formula: `{${formulas.join(',')}}`, breakdown } : null;
}
