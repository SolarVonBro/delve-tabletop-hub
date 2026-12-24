import type { DamageVocabulary } from '@delve/shared';
import type { DamageKindOption } from '@delve/sdk';
import {
  DAMAGE_TYPE_LABELS,
  DAMAGE_TYPES,
  type BilingualLabel,
  type DamageType,
} from '../constants/index.js';

/** Precious materials that matter to weaknesses and resistances (`config/damage.ts`). */
export const DAMAGE_MATERIALS = [
  'abysium',
  'adamantine',
  'cold-iron',
  'dawnsilver',
  'djezet',
  'duskwood',
  'inubrix',
  'keep-stone',
  'noqual',
  'orichalcum',
  'peachwood',
  'siccatite',
  'silver',
  'sisterstone-dusk',
  'sisterstone-scarlet',
  'sovereign-steel',
  'warpglass',
] as const;
export type DamageMaterial = (typeof DAMAGE_MATERIALS)[number];

export const DAMAGE_KINDS = ['damage', 'healing'] as const;
export type DamageKind = (typeof DAMAGE_KINDS)[number];

export const PF2E_DAMAGE_VOCABULARY: DamageVocabulary = {
  types: DAMAGE_TYPES,
  materials: DAMAGE_MATERIALS,
  persistentTypes: ['bleed'],
  healingTypes: ['vitality', 'void', 'untyped'],
};

const PHYSICAL: ReadonlySet<DamageType> = new Set(['bludgeoning', 'piercing', 'slashing', 'bleed']);
const ENERGY: ReadonlySet<DamageType> = new Set([
  'acid',
  'cold',
  'electricity',
  'fire',
  'sonic',
  'force',
  'vitality',
  'void',
]);

/** Group of a damage type that weaknesses, resistances and rules may name. */
export function damageTypeGroup(type: DamageType): 'physical' | 'energy' | null {
  if (PHYSICAL.has(type)) return 'physical';
  return ENERGY.has(type) ? 'energy' : null;
}

export const SPLASH_LABEL: BilingualLabel = { ru: 'по площади', en: 'splash' };
export const PERSISTENT_LABEL: BilingualLabel = { ru: 'Продолжительный', en: 'Persistent' };

/** Icons of the damage types from the icon set of the interface (`DAMAGE_TYPE_ICONS`). */
const TYPE_ICONS: Readonly<Record<DamageType, string | undefined>> = {
  bleed: 'droplet',
  acid: 'flask-conical',
  bludgeoning: 'hammer',
  cold: 'snowflake',
  electricity: 'zap',
  fire: 'flame',
  force: 'sparkles',
  mental: 'brain',
  piercing: 'sword',
  poison: 'bug',
  slashing: 'axe',
  sonic: 'volume-2',
  spirit: 'ghost',
  vitality: 'sun',
  void: 'skull',
  untyped: undefined,
};

const colorOf = (type: DamageType): { color?: string } => {
  if (type === 'untyped') return {};
  return { color: PHYSICAL.has(type) && type !== 'bleed' ? 'physical' : type };
};

export const damageTypeOptions = (locale: 'ru' | 'en'): DamageKindOption[] =>
  DAMAGE_TYPES.map((value) => ({
    value,
    label: DAMAGE_TYPE_LABELS[value][locale],
    ...(TYPE_ICONS[value] ? { icon: TYPE_ICONS[value] } : {}),
    ...colorOf(value),
  }));

export const damageCategoryOptions = (locale: 'ru' | 'en'): DamageKindOption[] => [
  { value: 'persistent', label: locale === 'ru' ? 'Продолжительный' : 'Persistent', icon: 'hourglass' },
  { value: 'precision', label: locale === 'ru' ? 'Точный' : 'Precision', icon: 'crosshair' },
  { value: 'splash', label: locale === 'ru' ? 'По площади' : 'Splash', icon: 'bomb' },
];
