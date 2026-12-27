import type { SelectOption } from '@delve/ui';
import type { PreparedItemDerived } from '../../../actors/index.js';
import { formatTraitLabel } from '../../../compendium/index.js';
import { DAMAGE_TYPES, type BilingualLabel } from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';
import {
  AMMO_TYPES,
  MATERIAL_GRADES,
  MATERIAL_TABLES,
  PRECIOUS_MATERIAL_SPECS,
  materialUseOf,
  normalizePreciousMaterial,
} from '../../../inventory/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import type { ItemDocument } from '@delve/shared';

/** Choices of the sheets of things (`PhysicalItemSheetPF2e`, `WeaponSheetPF2e` and the like). */

type Raw = Record<string, unknown>;

export const derivedOfItem = (item: ItemDocument): Partial<PreparedItemDerived> =>
  rec(rec(item.system).derived) as Partial<PreparedItemDerived>;

export const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : [];
export const traitsIn = (system: Raw): string[] => strings(rec(system.traits).value);

export const sorted = (
  options: readonly SelectOption<string>[],
  locale: Pf2eLocale,
): SelectOption<string>[] => [...options].sort((a, b) => a.label.localeCompare(b.label, locale));

const BLANK: SelectOption<string> = { value: '', label: '—' };

/** Names in one language, sorted; an unknown value the item has already stays in the list. */
export function choices(
  list: Iterable<{ readonly value: string } & BilingualLabel>,
  locale: Pf2eLocale,
  own = '',
): SelectOption<string>[] {
  const options = [...list].map((it) => ({ value: it.value, label: it[locale] }));
  const isKnown = !own || options.some((it) => it.value === own);
  return [
    BLANK,
    ...(isKnown ? [] : [{ value: own, label: formatTraitLabel(own, locale) }]),
    ...sorted(options, locale),
  ];
}

/** Negligible, light and 1–50 (`PhysicalItemSheetPF2e`). */
export function bulkOptions(
  own: string,
  labels: { readonly negligible: string; readonly light: string },
): SelectOption<string>[] {
  const counts = Array.from({ length: 50 }, (_, i) => String(i + 1));
  const isKnown = ['-', 'L', ...counts].includes(own);
  return [
    { value: '-', label: labels.negligible },
    { value: 'L', label: labels.light },
    ...[...(isKnown ? [] : [own]), ...counts].map((value) => ({ value, label: value })),
  ];
}
export const bulkFrom = (value: string): string | number =>
  value === '-' || value === 'L' ? value : Number(value);

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12'] as const;
export const dieOptions: SelectOption<string>[] = [
  BLANK,
  ...DICE.map((die) => ({ value: die, label: die })),
];

export const damageTypeOptions = (
  locale: Pf2eLocale,
  { bleed = true }: { readonly bleed?: boolean } = {},
): SelectOption<string>[] =>
  sorted(
    DAMAGE_TYPES.filter((type) => bleed || type !== 'bleed').map((type) => ({
      value: type,
      label: formatTraitLabel(type, locale),
    })),
    locale,
  );

const GRADES: Readonly<Record<(typeof MATERIAL_GRADES)[number], BilingualLabel>> = {
  low: { ru: 'Низкокачественный', en: 'Low-Grade' },
  standard: { ru: 'Стандартный', en: 'Standard-Grade' },
  high: { ru: 'Высококачественный', en: 'High-Grade' },
};

export const materialKey = (type: string | null, grade: string | null): string =>
  type ? `${normalizePreciousMaterial(type) ?? type}:${grade ?? ''}` : '';
export function materialFrom(key: string): { type: string | null; grade: string | null } {
  const [type, grade] = key.split(':');
  return { type: type || null, grade: grade || null };
}

/** "Cold Iron (Low-Grade)": a specific item can only be of its own material (`getMaterialSheetData`). */
export function materialOptions(item: ItemDocument, locale: Pf2eLocale): SelectOption<string>[] {
  const system = rec(item.system);
  const own = rec(system.material);
  const use = materialUseOf(item.type, text(system.baseItem));
  const current = materialKey(text(own.type) || null, text(own.grade) || null);
  const label = (slug: string, grade: string): string => {
    const name = PRECIOUS_MATERIAL_SPECS[slug]?.[locale] ?? formatTraitLabel(slug, locale);
    const quality = GRADES[grade as keyof typeof GRADES]?.[locale];
    return quality ? `${name} (${quality})` : name;
  };
  const options = Object.entries(use ? MATERIAL_TABLES[use] : {})
    .filter(
      ([slug]) => system.specific !== true || slug === normalizePreciousMaterial(text(own.type)),
    )
    .map(([slug, grades]) => ({ slug, grades, name: label(slug, '') }))
    .sort((a, b) => a.name.localeCompare(b.name, locale))
    .flatMap(({ slug, grades }) =>
      MATERIAL_GRADES.filter((grade) => grades[grade]).map((grade) => ({
        value: materialKey(slug, grade),
        label: label(slug, grade),
      })),
    );
  if (current && !options.some((it) => it.value === current)) {
    const { type, grade } = materialFrom(current);
    options.unshift({ value: current, label: label(type ?? '', grade ?? '') });
  }
  return [BLANK, ...options];
}

export interface RuneSlot {
  readonly index: number;
  readonly slug: string;
  /** An earlier place is still empty. */
  readonly disabled: boolean;
}

export const runeSlots = (own: readonly string[], count: number): RuneSlot[] =>
  Array.from({ length: count }, (_, index) => ({
    index,
    slug: own[index] ?? '',
    disabled: index > 0 && !own[index - 1],
  }));

/** The runes with another one in the place, without gaps. */
export function withRune(own: readonly string[], index: number, slug: string): string[] {
  const next = [...own];
  next[index] = slug;
  return next.filter(Boolean);
}

/** `WEAPON_RANGES` */
const RANGES = [
  10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 140, 150, 180, 200, 240, 300,
];
const RANGED_GROUPS: ReadonlySet<string> = new Set(['bomb', 'bow', 'crossbow', 'firearm', 'sling']);
const RANGED_TRAITS = ['combination', 'thrown', 'volley-20', 'volley-30', 'volley-50'];

export interface RangeRules {
  /** A trait of melee weapons: it has no range of its own. */
  readonly mandatoryMelee: boolean;
  readonly mandatoryRanged: boolean;
}

export function rangeRules(system: Raw): RangeRules {
  const traits = traitsIn(system);
  return {
    mandatoryMelee: traits.some((trait) => /^thrown-\d+$/.test(trait)),
    mandatoryRanged:
      RANGED_GROUPS.has(text(system.group)) || RANGED_TRAITS.some((it) => traits.includes(it)),
  };
}

export function rangeOptions(
  system: Raw,
  labels: { readonly none: string; readonly feet: string },
): SelectOption<number>[] {
  const own = Number(system.range) || 0;
  const values = RANGES.includes(own) || !own ? RANGES : [...RANGES, own].sort((a, b) => a - b);
  return [
    ...(rangeRules(system).mandatoryRanged && own ? [] : [{ value: 0, label: labels.none }]),
    ...values.map((value) => ({ value, label: `${value} ${labels.feet}` })),
  ];
}

export const isThrowable = (system: Raw): boolean =>
  [...traitsIn(system), ...strings(rec(system.meleeUsage).traits)].some((trait) =>
    trait.startsWith('thrown'),
  ) || ['alchemical-bomb', 'grenade'].includes(text(system.baseItem));

const RELOADS = ['-', '0', '1', '2', '3', '10'];
export function reloadOptions(own: string, minute: string): SelectOption<string>[] {
  const values = RELOADS.includes(own) ? RELOADS : [...RELOADS, own];
  return values.map((value) => ({
    value,
    label: value === '-' ? '—' : value === '10' ? minute : value,
  }));
}

/** Kinds of ammunition; those for one weapon say so. */
export function ammoOptions(
  locale: Pf2eLocale,
  labels: { readonly any: string; readonly weaponSpecific: string; readonly weapons?: string },
): SelectOption<string>[] {
  const types = Object.values(AMMO_TYPES).map((it) => ({
    value: it.slug,
    label: it[locale],
    ...(it.weapon ? { description: labels.weaponSpecific } : {}),
  }));
  const dart = { value: 'dart', label: locale === 'ru' ? 'Дротик' : 'Dart' };
  return [
    { value: '', label: labels.any },
    ...sorted(types, locale),
    ...(labels.weapons ? [{ ...dart, description: labels.weapons }] : []),
  ];
}
export const isMagazine = (baseType: string): boolean => (AMMO_TYPES[baseType]?.magazine ?? 0) > 0;

/** Tags of things the rules group without a trait (`otherWeaponTags`, `otherArmorTags` and the like). */
export const OTHER_TAGS: Readonly<Record<string, readonly string[]>> = {
  armor: ['shoddy'],
  consumable: ['alchemical-food', 'alchemical-tool', 'herbal'],
  weapon: ['handwraps-of-mighty-blows', 'improvised', 'shoddy'],
};
export const otherTagsOf = (item: ItemDocument): string[] => {
  const system = rec(item.system);
  return [...new Set([...strings(system.otherTags), ...strings(rec(system.traits).otherTags)])];
};

const DAMAGE_CONSUMABLES: ReadonlySet<string> = new Set([
  'elixir',
  'oil',
  'other',
  'poison',
  'potion',
  'snare',
]);
export const canHaveDamage = (category: string): boolean => DAMAGE_CONSUMABLES.has(category);
/** Only vitality, void and untyped can heal, and a snare never does. */
export const canHeal = (category: string, type: string): boolean =>
  category !== 'snare' && ['vitality', 'void', 'untyped'].includes(type);
