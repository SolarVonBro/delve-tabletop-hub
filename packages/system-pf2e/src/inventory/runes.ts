import type { BilingualLabel, Rarity } from '../constants/index.js';
import type { Pf2eModifierInput } from '../rules/modifiers/index.js';
import { ARMOR_PROPERTY_RUNES } from './armorPropertyRunes.js';
import { getMaterialSpec, materialValuation, type MaterialGrade } from './materials.js';
import { WEAPON_PROPERTY_RUNES } from './weaponPropertyRunes.js';

/**
 * Runes of weapons, armor and shields (`item/physical/runes.ts`, `item/weapon/document.ts`,
 * `item/armor/document.ts` and `item/shield/document.ts` of `foundryvtt/pf2e`).
 */

export const POTENCY_RANKS = [0, 1, 2, 3, 4] as const;
export type PotencyRank = (typeof POTENCY_RANKS)[number];

export const STRIKING_RUNES = [
  '',
  'striking',
  'greaterStriking',
  'majorStriking',
  'mythicStriking',
] as const;
export type StrikingRune = (typeof STRIKING_RUNES)[number];

export const RESILIENT_RUNES = [
  '',
  'resilient',
  'greaterResilient',
  'majorResilient',
  'mythicResilient',
] as const;
export type ResilientRune = (typeof RESILIENT_RUNES)[number];

export const REINFORCING_RUNES = [
  '',
  'minor',
  'lesser',
  'moderate',
  'greater',
  'major',
  'supreme',
] as const;
export type ReinforcingRune = (typeof REINFORCING_RUNES)[number];

/** What a rune adds to the level, the price (in gold pieces) and the rarity of its item. */
export interface RuneValuation {
  readonly level: number;
  readonly price: number;
  readonly rarity: Rarity;
}
export interface FundamentalRuneSpec extends BilingualLabel, RuneValuation {}

const rune = (
  en: string,
  ru: string,
  level: number,
  price: number,
  rarity: Rarity = 'common',
): FundamentalRuneSpec => ({ en, ru, level, price, rarity });

/** By rank; there is no rune of the rank 0. */
export const WEAPON_POTENCY_RUNES: readonly (FundamentalRuneSpec | null)[] = [
  null,
  rune('Weapon Potency (+1)', 'Усиления оружия (+1)', 2, 35),
  rune('Weapon Potency (+2)', 'Усиления оружия (+2)', 10, 935),
  rune('Weapon Potency (+3)', 'Усиления оружия (+3)', 16, 8935),
  rune('Weapon Potency (+4)', 'Усиления оружия (+4)', 20, 70000, 'rare'),
];

export const ARMOR_POTENCY_RUNES: readonly (FundamentalRuneSpec | null)[] = [
  null,
  rune('Armor Potency (+1)', 'Усиления брони (+1)', 5, 160),
  rune('Armor Potency (+2)', 'Усиления брони (+2)', 11, 1060),
  rune('Armor Potency (+3)', 'Усиления брони (+3)', 18, 20560),
  rune('Armor Potency (+4)', 'Усиления брони (+4)', 20, 70000, 'rare'),
];

export const STRIKING_RUNE_SPECS: Readonly<Record<Exclude<StrikingRune, ''>, FundamentalRuneSpec>> =
  {
    striking: rune('Striking', 'Разящая', 4, 65),
    greaterStriking: rune('Greater Striking', 'Улучшенная разящая', 12, 1065),
    majorStriking: rune('Major Striking', 'Высшая разящая', 19, 31065),
    mythicStriking: rune('Mythic Striking', 'Мифическая разящая', 20, 70000, 'rare'),
  };

export const RESILIENT_RUNE_SPECS: Readonly<
  Record<Exclude<ResilientRune, ''>, FundamentalRuneSpec>
> = {
  resilient: rune('Resilient', 'Укреплённая', 8, 340),
  greaterResilient: rune('Greater Resilient', 'Улучшенная укреплённая', 14, 3440),
  majorResilient: rune('Major Resilient', 'Высшая укреплённая', 20, 49440),
  mythicResilient: rune('Mythic Resilient', 'Мифическая укреплённая', 20, 70000, 'rare'),
};

export interface ReinforcingRuneSpec extends FundamentalRuneSpec {
  readonly hardnessBonus: number;
  readonly maxHardness: number;
  readonly hpBonus: number;
  readonly maxHp: number;
}

export const REINFORCING_RUNE_TABLE: Readonly<
  Record<Exclude<ReinforcingRune, ''>, ReinforcingRuneSpec>
> = {
  minor: {
    ...rune('Minor Reinforcing', 'Низшая армированная', 4, 75),
    hardnessBonus: 3,
    maxHardness: 8,
    hpBonus: 44,
    maxHp: 64,
  },
  lesser: {
    ...rune('Lesser Reinforcing', 'Малая армированная', 7, 300),
    hardnessBonus: 3,
    maxHardness: 10,
    hpBonus: 52,
    maxHp: 80,
  },
  moderate: {
    ...rune('Moderate Reinforcing', 'Средняя армированная', 10, 900),
    hardnessBonus: 3,
    maxHardness: 13,
    hpBonus: 64,
    maxHp: 104,
  },
  greater: {
    ...rune('Greater Reinforcing', 'Улучшенная армированная', 13, 2500),
    hardnessBonus: 5,
    maxHardness: 15,
    hpBonus: 80,
    maxHp: 120,
  },
  major: {
    ...rune('Major Reinforcing', 'Высшая армированная', 16, 8000),
    hardnessBonus: 5,
    maxHardness: 17,
    hpBonus: 84,
    maxHp: 136,
  },
  supreme: {
    ...rune('Supreme Reinforcing', 'Превосходная армированная', 19, 32000),
    hardnessBonus: 7,
    maxHardness: 20,
    hpBonus: 108,
    maxHp: 160,
  },
};

const TRADITIONS: ReadonlySet<string> = new Set(['arcane', 'divine', 'occult', 'primal']);

/** Traits that runes give; an item of a magical tradition is not merely "magical". */
const magicalTraits = (own: readonly string[], hasRunes: boolean): readonly string[] =>
  hasRunes && !own.some((trait) => TRADITIONS.has(trait)) ? ['magical'] : [];

/** Places for property runes: one for each point of potency, one more in orichalcum. */
export function propertyRuneSlots(potency: number, material?: string | null): number {
  return potency + (getMaterialSpec(material)?.slug === 'orichalcum' ? 1 : 0);
}

const capital = (slug: string): string => slug.charAt(0).toUpperCase() + slug.slice(1);

/** Leaves out runes named twice and those with a better version of the same rune next to them. */
export function prunePropertyRunes(runes: readonly string[]): string[] {
  const all = new Set(runes);
  return [...all].filter(
    (slug) =>
      !all.has(`greater${capital(slug)}`) &&
      !all.has(`major${capital(slug.replace(/^greater/, ''))}`) &&
      !all.has(`true${capital(slug.replace(/^(?:greater|major)/, ''))}`),
  );
}

export interface EvaluatedWeaponRunes {
  /** Potency that works: consumables have none, automatic bonuses take its place. */
  readonly potency: PotencyRank;
  readonly attackItemBonus: number;
  readonly weaponDice: number;
  readonly maxPropertySlots: number;
  readonly activePropertyRunes: readonly string[];
  readonly addedTraits: readonly string[];
  /** Traits of the Strike itself: Holy and Unholy. */
  readonly actionTraits: readonly string[];
  /** What the weapon counts as against weaknesses and resistances. */
  readonly materials: readonly string[];
  readonly isMagical: boolean;
  readonly propertyOverflow: boolean;
}

export function evaluateWeaponRunes(input: {
  potency: PotencyRank;
  striking: StrikingRune;
  property: readonly string[];
  /** Runes given by an effect, beyond the places of the weapon. */
  granted?: readonly string[];
  /** Item bonus to attack rolls of the weapon itself: alchemical bombs. */
  bonus?: number;
  traits?: readonly string[];
  /** Dice of the weapon itself; `null` when its damage is a number. */
  baseDice?: number | null;
  materialType?: string | null;
  /** Automatic Bonus Progression: potency of the wielder, instead of the fundamental runes. */
  automaticPotency?: number | null;
}): EvaluatedWeaponRunes {
  const own = input.traits ?? [];
  const automatic = input.automaticPotency ?? null;
  const hasFundamental = automatic === null && !own.includes('consumable');
  const potency = hasFundamental ? input.potency : 0;
  const striking = hasFundamental ? input.striking : '';
  const maxPropertySlots = propertyRuneSlots(automatic ?? potency, input.materialType);
  const placed = input.property.slice(0, maxPropertySlots);
  const granted = input.granted ?? [];
  const activePropertyRunes =
    granted.length > 0 ? prunePropertyRunes([...placed, ...granted]) : [...new Set(placed)];

  const baseDice = input.baseDice === undefined ? 1 : input.baseDice;
  // "increasing the weapon damage dice it deals to two instead of one": other weapons stay as they are
  const weaponDice = baseDice === 1 ? 1 + STRIKING_RUNES.indexOf(striking) : (baseDice ?? 0);

  const isMagical = potency > 0 || striking !== '' || activePropertyRunes.length > 0;
  const traits = new Set(magicalTraits(own, isMagical));
  if (activePropertyRunes.includes('hooked')) traits.add('trip');
  if (activePropertyRunes.includes('merciful')) traits.add('nonlethal');
  const material = getMaterialSpec(input.materialType)?.slug;

  return {
    potency,
    attackItemBonus: Math.max(potency, input.bonus ?? 0, 0),
    weaponDice,
    maxPropertySlots,
    activePropertyRunes,
    addedTraits: [...traits],
    actionTraits: activePropertyRunes.filter((slug) => slug === 'holy' || slug === 'unholy'),
    // Dawnsilver is treated as silver
    materials: !material ? [] : material === 'dawnsilver' ? ['silver', material] : [material],
    isMagical,
    propertyOverflow: input.property.length > maxPropertySlots,
  };
}

export interface EvaluatedArmorRunes {
  readonly potency: PotencyRank;
  /** What the potency adds to AC now: nothing until the armor is invested. */
  readonly acBonusAddition: number;
  readonly resilientSaveBonus: number;
  readonly maxPropertySlots: number;
  readonly activePropertyRunes: readonly string[];
  readonly extraModifiers: readonly Pf2eModifierInput[];
  readonly addedTraits: readonly string[];
  readonly isMagical: boolean;
  readonly propertyOverflow: boolean;
}

export function evaluateArmorRunes(input: {
  potency: PotencyRank;
  resilient: ResilientRune;
  property: readonly string[];
  /** Armor with fundamental runes works only for the one who invested it. */
  invested: boolean;
  traits?: readonly string[];
  materialType?: string | null;
  automaticPotency?: number | null;
}): EvaluatedArmorRunes {
  const automatic = input.automaticPotency ?? null;
  const potency = automatic === null ? input.potency : 0;
  const resilient = automatic === null ? input.resilient : '';
  const maxPropertySlots = propertyRuneSlots(automatic ?? potency, input.materialType);
  const activePropertyRunes = [...new Set(input.property.slice(0, maxPropertySlots))];
  const isRunic =
    potency > 0 || resilient !== '' || (automatic !== null && activePropertyRunes.length > 0);

  const extraModifiers: Pf2eModifierInput[] = [];
  if (getMaterialSpec(input.materialType)?.slug === 'orichalcum') {
    extraModifiers.push({
      slug: 'material-orichalcum-initiative',
      label: 'Орихалковая броня',
      labelRu: 'Орихалковая броня',
      labelEn: 'Orichalcum Armor',
      selector: 'initiative',
      type: 'circumstance',
      modifier: 1,
    });
  }
  if (input.invested) {
    for (const slug of activePropertyRunes) {
      extraModifiers.push(...(ARMOR_PROPERTY_RUNES[slug]?.modifiers ?? []));
    }
  }

  return {
    potency,
    acBonusAddition: input.invested ? potency : 0,
    resilientSaveBonus: input.invested ? RESILIENT_RUNES.indexOf(resilient) : 0,
    maxPropertySlots,
    activePropertyRunes,
    extraModifiers,
    addedTraits: isRunic ? ['invested', ...magicalTraits(input.traits ?? [], true)] : [],
    isMagical: isRunic,
    propertyOverflow: input.property.length > maxPropertySlots,
  };
}

export interface EvaluatedShieldRunes {
  readonly hardness: number;
  readonly maxHp: number;
  readonly brokenThreshold: number;
  readonly addedTraits: readonly string[];
  readonly isMagical: boolean;
}

/**
 * Hardness and Hit Points of a shield: those of its precious material, then what the reinforcing rune
 * adds, up to the most the rune can give. A shield that is better than that already loses nothing.
 */
export function evaluateShieldRunes(input: {
  baseHardness: number;
  baseMaxHp: number;
  reinforcing: ReinforcingRune;
  traits?: readonly string[];
  baseItem?: string | null;
  materialType?: string | null;
  materialGrade?: MaterialGrade | null;
  /** A specific magic shield keeps its own numbers when they are better. */
  specific?: boolean;
}): EvaluatedShieldRunes {
  const material = materialValuation(
    'shield',
    input.baseItem,
    input.materialType,
    input.materialGrade,
  );
  const madeOf = (own: number, given: number | undefined): number =>
    given === undefined ? own : input.specific ? Math.max(own, given) : given;
  const hardness = madeOf(input.baseHardness, material?.hardness);
  const maxHp = madeOf(input.baseMaxHp, material?.maxHp);
  const spec = input.reinforcing ? REINFORCING_RUNE_TABLE[input.reinforcing] : null;
  const reinforced = (own: number, bonus: number, most: number): number =>
    Math.min(own + bonus, Math.max(own, most));
  const total = spec ? reinforced(maxHp, spec.hpBonus, spec.maxHp) : maxHp;
  return {
    hardness: spec ? reinforced(hardness, spec.hardnessBonus, spec.maxHardness) : hardness,
    maxHp: total,
    brokenThreshold: Math.floor(total / 2),
    addedTraits: magicalTraits(input.traits ?? [], spec !== null),
    isMagical: spec !== null,
  };
}

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

const weaponRuneValues = (runes: Raw): (RuneValuation | null | undefined)[] => [
  WEAPON_POTENCY_RUNES[Number(runes.potency) || 0],
  STRIKING_RUNE_SPECS[runes.striking as Exclude<StrikingRune, ''>],
  ...strings(runes.property).map((slug) => WEAPON_PROPERTY_RUNES[slug]),
];

/** Runes of an item that count for its level, price and rarity (`getRuneValuationData`). */
export function runeValuations(type: string, system: Raw): RuneValuation[] {
  const runes = rec(system.runes);
  const slots = propertyRuneSlots(
    Number(runes.potency) || 0,
    rec(system.material).type as string | null | undefined,
  );
  const placed = { ...runes, property: strings(runes.property).slice(0, slots) };
  const found =
    type === 'weapon'
      ? weaponRuneValues(placed)
      : type === 'armor'
        ? [
            ARMOR_POTENCY_RUNES[Number(runes.potency) || 0],
            RESILIENT_RUNE_SPECS[runes.resilient as Exclude<ResilientRune, ''>],
            ...placed.property.map((slug) => ARMOR_PROPERTY_RUNES[slug]),
          ]
        : type === 'shield'
          ? [
              REINFORCING_RUNE_TABLE[runes.reinforcing as Exclude<ReinforcingRune, ''>],
              ...weaponRuneValues(rec(rec(system.integrated).runes)),
            ]
          : [];
  return found.filter((value): value is RuneValuation => Boolean(value));
}
