import type { BilingualLabel } from './attributes.js';

/**
 * PF2e Remaster Damage, Weapon, Armor, Magic, Action & Exploration Vocabularies.
 */

export const DAMAGE_TYPES = [
  'bludgeoning',
  'piercing',
  'slashing',
  'bleed',
  'acid',
  'cold',
  'electricity',
  'fire',
  'force',
  'sonic',
  'vitality',
  'void',
  'mental',
  'poison',
  'spirit',
  'untyped',
] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const DAMAGE_TYPE_LABELS: Record<DamageType, BilingualLabel> = {
  bludgeoning: { ru: 'Дробящий', en: 'Bludgeoning' },
  piercing: { ru: 'Колющий', en: 'Piercing' },
  slashing: { ru: 'Рубящий', en: 'Slashing' },
  bleed: { ru: 'Кровотечение', en: 'Bleed' },
  acid: { ru: 'Кислота', en: 'Acid' },
  cold: { ru: 'Холод', en: 'Cold' },
  electricity: { ru: 'Электричество', en: 'Electricity' },
  fire: { ru: 'Огонь', en: 'Fire' },
  force: { ru: 'Силовое поле', en: 'Force' },
  sonic: { ru: 'Звук', en: 'Sonic' },
  vitality: { ru: 'Жизненная энергия', en: 'Vitality' },
  void: { ru: 'Пустота', en: 'Void' },
  mental: { ru: 'Психический', en: 'Mental' },
  poison: { ru: 'Яд', en: 'Poison' },
  spirit: { ru: 'Духовный', en: 'Spirit' },
  untyped: { ru: 'Без типа', en: 'Untyped' },
};

export const DAMAGE_CATEGORIES = ['persistent', 'precision', 'splash'] as const;
export type DamageCategory = (typeof DAMAGE_CATEGORIES)[number];

/** Defenses a spell may target without a saving throw. */
export const SPELL_PASSIVE_DEFENSES = ['ac', 'fortitude-dc', 'reflex-dc', 'will-dc'] as const;
export type SpellPassiveDefense = (typeof SPELL_PASSIVE_DEFENSES)[number];

export const WEAPON_CATEGORIES = ['unarmed', 'simple', 'martial', 'advanced'] as const;
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];

export const WEAPON_GROUPS = [
  'axe',
  'bomb',
  'bow',
  'brawling',
  'club',
  'crossbow',
  'dart',
  'firearm',
  'flail',
  'hammer',
  'knife',
  'pick',
  'polearm',
  'shield',
  'sling',
  'spear',
  'sword',
] as const;
export type WeaponGroup = (typeof WEAPON_GROUPS)[number];

export const WEAPON_GROUP_LABELS: Readonly<Record<WeaponGroup, BilingualLabel>> = {
  axe: { ru: 'Топор', en: 'Axe' },
  bomb: { ru: 'Бомба', en: 'Bomb' },
  bow: { ru: 'Лук', en: 'Bow' },
  brawling: { ru: 'Рукопашное', en: 'Brawling' },
  club: { ru: 'Дубина', en: 'Club' },
  crossbow: { ru: 'Арбалет', en: 'Crossbow' },
  dart: { ru: 'Дротик', en: 'Dart' },
  firearm: { ru: 'Огнестрельное', en: 'Firearm' },
  flail: { ru: 'Цеп', en: 'Flail' },
  hammer: { ru: 'Молот', en: 'Hammer' },
  knife: { ru: 'Нож', en: 'Knife' },
  pick: { ru: 'Клевец', en: 'Pick' },
  polearm: { ru: 'Древковое', en: 'Polearm' },
  shield: { ru: 'Щит', en: 'Shield' },
  sling: { ru: 'Праща', en: 'Sling' },
  spear: { ru: 'Копьё', en: 'Spear' },
  sword: { ru: 'Меч', en: 'Sword' },
};

export const ARMOR_CATEGORIES = ['unarmored', 'light', 'medium', 'heavy'] as const;
export type ArmorCategory = (typeof ARMOR_CATEGORIES)[number];

/** Armor item categories including companion barding (`ArmorCategory` in `foundryvtt/pf2e`). */
export const ARMOR_ITEM_CATEGORIES = [
  'unarmored',
  'light',
  'medium',
  'heavy',
  'light-barding',
  'heavy-barding',
] as const;
export type ArmorItemCategory = (typeof ARMOR_ITEM_CATEGORIES)[number];

export const ARMOR_GROUPS = [
  'ceramic',
  'chain',
  'cloth',
  'composite',
  'leather',
  'plate',
  'skeletal',
  'wood',
] as const;
export type ArmorGroup = (typeof ARMOR_GROUPS)[number];

export const CARRY_TYPES = ['worn', 'held', 'stowed', 'dropped', 'attached', 'implanted'] as const;
export type CarryType = (typeof CARRY_TYPES)[number];

export const PHYSICAL_ITEM_TYPES: ReadonlySet<string> = new Set([
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'ammo',
  'book',
  'backpack',
  'treasure',
]);

export const MAGIC_TRADITIONS = ['arcane', 'divine', 'occult', 'primal'] as const;
export type MagicTradition = (typeof MAGIC_TRADITIONS)[number];

export const MAGIC_TRADITION_LABELS: Record<MagicTradition, BilingualLabel> = {
  arcane: { ru: 'Арканная', en: 'Arcane' },
  divine: { ru: 'Божественная', en: 'Divine' },
  occult: { ru: 'Оккультная', en: 'Occult' },
  primal: { ru: 'Природная', en: 'Primal' },
};

export const SPELLCASTING_TYPES = [
  'prepared',
  'spontaneous',
  'focus',
  'innate',
  'items',
  'ritual',
] as const;
export type SpellcastingType = (typeof SPELLCASTING_TYPES)[number];

export const ACTION_TYPES = ['action', 'reaction', 'free', 'passive'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const FEAT_CATEGORIES = [
  'ancestry',
  'ancestryfeature',
  'class',
  'classfeature',
  'skill',
  'general',
  'bonus',
  'calling',
  'deityboon',
  'curse',
  'pfsboon',
] as const;
export type FeatCategory = (typeof FEAT_CATEGORIES)[number];
/** Kinds of `feat` items that nobody chose as a feat. */
export const FEATURE_CATEGORIES: ReadonlySet<string> = new Set([
  'ancestryfeature',
  'calling',
  'classfeature',
  'curse',
  'deityboon',
  'pfsboon',
]);

export const CONSUMABLE_CATEGORIES = [
  'catalyst',
  'drug',
  'elixir',
  'fulu',
  'gadget',
  'mutagen',
  'oil',
  'other',
  'poison',
  'potion',
  'scroll',
  'snare',
  'talisman',
  'toolkit',
  'wand',
] as const;
export type ConsumableCategory = (typeof CONSUMABLE_CATEGORIES)[number];

export const TREASURE_CATEGORIES = ['art-object', 'coin', 'gem', 'material'] as const;
export type TreasureCategory = (typeof TREASURE_CATEGORIES)[number];

export const AFFLICTION_CATEGORIES = ['disease', 'poison', 'curse'] as const;
export type AfflictionCategory = (typeof AFFLICTION_CATEGORIES)[number];

export const DEGREE_OF_SUCCESS = [
  'criticalFailure',
  'failure',
  'success',
  'criticalSuccess',
] as const;
export type DegreeOfSuccess = (typeof DEGREE_OF_SUCCESS)[number];

export const DEGREE_OF_SUCCESS_LABELS: Record<DegreeOfSuccess, BilingualLabel> = {
  criticalFailure: { ru: 'Критический провал', en: 'Critical Failure' },
  failure: { ru: 'Провал', en: 'Failure' },
  success: { ru: 'Успех', en: 'Success' },
  criticalSuccess: { ru: 'Критический успех', en: 'Critical Success' },
};
