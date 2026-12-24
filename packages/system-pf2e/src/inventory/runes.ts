import type { BilingualLabel, DamageType } from '../constants/index.js';
import type { Pf2eModifierInput } from '../rules/modifiers/index.js';

/**
 * PF2e Remaster Runes & Precious Materials Engine:
 * - Weapon Potency (+1..+3), Striking / Greater / Major Striking (2/3/4 dice)
 * - Armor Potency (+1..+3), Resilient / Greater / Major Resilient (+1..+3 saves)
 * - Shield Reinforcing Runes (Minor..Supreme with exact GM Core Remaster caps!)
 * - Weapon & Armor Property Runes with slot-limit validation
 * - Precious Materials (Remaster names + legacy aliases: Dawnsilver/Mithral, Duskwood/Darkwood,
 *   Silver, Cold Iron, Adamantine, Orichalcum, etc.) with grade, Bulk & armor adjustments.
 */

export const POTENCY_RANKS = [0, 1, 2, 3] as const;
export type PotencyRank = (typeof POTENCY_RANKS)[number];

export const STRIKING_RUNES = ['', 'striking', 'greaterStriking', 'majorStriking'] as const;
export type StrikingRune = (typeof STRIKING_RUNES)[number];

export const RESILIENT_RUNES = ['', 'resilient', 'greaterResilient', 'majorResilient'] as const;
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

export const MATERIAL_GRADES = ['low', 'standard', 'high'] as const;
export type MaterialGrade = (typeof MATERIAL_GRADES)[number];

export const PRECIOUS_MATERIALS = [
  'silver',
  'cold-iron',
  'adamantine',
  'dawnsilver',
  'duskwood',
  'orichalcum',
  'abysium',
  'djeset',
  'inubrix',
  'noqual',
  'peachwood',
  'siccatite',
  'sovereign-steel',
  'sisterstone-dusk',
  'sisterstone-scarlet',
  'keep-stone',
  'warpglass',
] as const;
export type PreciousMaterialType = (typeof PRECIOUS_MATERIALS)[number];

export interface PreciousMaterialSpec extends BilingualLabel {
  readonly slug: PreciousMaterialType;
  readonly aliases?: readonly string[];
  /** Reduces item Bulk by 1 (minimum Light). True for Dawnsilver & Duskwood. */
  readonly reducesBulk: boolean;
  /** Reduces armor Strength requirement by this amount (Dawnsilver: 2). */
  readonly armorStrengthReduction: number;
  /** Reduces armor check penalty magnitude by this amount (Dawnsilver/Duskwood: 1). */
  readonly armorCheckPenaltyReduction: number;
  /** Reduces armor speed penalty magnitude in feet (Duskwood: 5). */
  readonly armorSpeedPenaltyReductionFt: number;
  /** Material traits imparted to attacks (e.g. `silver`, `cold-iron`, `adamantine`). */
  readonly attackTraits: readonly string[];
  /** High-grade Orichalcum grants 1 extra property rune slot. */
  readonly extraPropertySlotAtHighGrade?: boolean;
}

export const PRECIOUS_MATERIAL_SPECS: Record<PreciousMaterialType, PreciousMaterialSpec> = {
  silver: {
    slug: 'silver',
    ru: 'Серебро',
    en: 'Silver',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['silver'],
  },
  'cold-iron': {
    slug: 'cold-iron',
    ru: 'Холодное железо',
    en: 'Cold Iron',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['cold-iron'],
  },
  adamantine: {
    slug: 'adamantine',
    ru: 'Адамантин',
    en: 'Adamantine',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['adamantine'],
  },
  dawnsilver: {
    slug: 'dawnsilver',
    aliases: ['mithral'],
    ru: 'Рассветное серебро (Мифрил)',
    en: 'Dawnsilver',
    reducesBulk: true,
    armorStrengthReduction: 2,
    armorCheckPenaltyReduction: 1,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['silver', 'dawnsilver'],
  },
  duskwood: {
    slug: 'duskwood',
    aliases: ['darkwood'],
    ru: 'Сумеречное дерево',
    en: 'Duskwood',
    reducesBulk: true,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 1,
    armorSpeedPenaltyReductionFt: 5,
    attackTraits: ['duskwood'],
  },
  orichalcum: {
    slug: 'orichalcum',
    ru: 'Орихалк',
    en: 'Orichalcum',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['orichalcum'],
    extraPropertySlotAtHighGrade: true,
  },
  abysium: {
    slug: 'abysium',
    ru: 'Абизий',
    en: 'Abysium',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['abysium'],
  },
  djeset: {
    slug: 'djeset',
    ru: 'Джезет',
    en: 'Djeset',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['djeset'],
  },
  inubrix: {
    slug: 'inubrix',
    ru: 'Инубрикс',
    en: 'Inubrix',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['inubrix'],
  },
  noqual: {
    slug: 'noqual',
    ru: 'Ноквал',
    en: 'Noqual',
    reducesBulk: true,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['noqual'],
  },
  peachwood: {
    slug: 'peachwood',
    ru: 'Персиковое дерево',
    en: 'Peachwood',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['peachwood'],
  },
  siccatite: {
    slug: 'siccatite',
    ru: 'Сиккатит',
    en: 'Siccatite',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['siccatite'],
  },
  'sovereign-steel': {
    slug: 'sovereign-steel',
    ru: 'Владычная сталь',
    en: 'Sovereign Steel',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['sovereign-steel'],
  },
  'sisterstone-dusk': {
    slug: 'sisterstone-dusk',
    ru: 'Сестринский камень (Сумерки)',
    en: 'Sisterstone (Dusk)',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['sisterstone-dusk'],
  },
  'sisterstone-scarlet': {
    slug: 'sisterstone-scarlet',
    ru: 'Сестринский камень (Алый)',
    en: 'Sisterstone (Scarlet)',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['sisterstone-scarlet'],
  },
  'keep-stone': {
    slug: 'keep-stone',
    ru: 'Твердынный камень',
    en: 'Keep Stone',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['keep-stone'],
  },
  warpglass: {
    slug: 'warpglass',
    ru: 'Искажённое стекло',
    en: 'Warpglass',
    reducesBulk: false,
    armorStrengthReduction: 0,
    armorCheckPenaltyReduction: 0,
    armorSpeedPenaltyReductionFt: 0,
    attackTraits: ['warpglass'],
  },
};

const MATERIAL_ALIAS_MAP: Record<string, PreciousMaterialType> = {
  mithral: 'dawnsilver',
  darkwood: 'duskwood',
};

export function normalizePreciousMaterial(
  raw: string | null | undefined,
): PreciousMaterialType | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (key in MATERIAL_ALIAS_MAP) return MATERIAL_ALIAS_MAP[key]!;
  if (key in PRECIOUS_MATERIAL_SPECS) return key as PreciousMaterialType;
  return null;
}

export function getMaterialSpec(raw: string | null | undefined): PreciousMaterialSpec | null {
  const norm = normalizePreciousMaterial(raw);
  return norm ? PRECIOUS_MATERIAL_SPECS[norm] : null;
}

// ---------------------------------------------------------------------------
// Weapon Property Runes Catalog
// ---------------------------------------------------------------------------
export interface WeaponPropertyRuneDamage {
  readonly dice: number;
  readonly die: string;
  readonly damageType: DamageType;
  readonly predicate?: readonly string[];
}

export interface WeaponPropertyRuneSpec extends BilingualLabel {
  readonly slug: string;
  readonly level: number;
  readonly traits: readonly string[];
  readonly damage?: WeaponPropertyRuneDamage;
}

export const WEAPON_PROPERTY_RUNES: Record<string, WeaponPropertyRuneSpec> = {
  flaming: {
    slug: 'flaming',
    ru: 'Пылающая',
    en: 'Flaming',
    level: 8,
    traits: ['fire', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'fire' },
  },
  greaterFlaming: {
    slug: 'greaterFlaming',
    ru: 'Великая пылающая',
    en: 'Greater Flaming',
    level: 15,
    traits: ['fire', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'fire' },
  },
  frost: {
    slug: 'frost',
    ru: 'Морозная',
    en: 'Frost',
    level: 8,
    traits: ['cold', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'cold' },
  },
  shock: {
    slug: 'shock',
    ru: 'Шокирующая',
    en: 'Shock',
    level: 8,
    traits: ['electricity', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'electricity' },
  },
  corrosive: {
    slug: 'corrosive',
    ru: 'Разъедающая',
    en: 'Corrosive',
    level: 8,
    traits: ['acid', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'acid' },
  },
  thundering: {
    slug: 'thundering',
    ru: 'Громовая',
    en: 'Thundering',
    level: 8,
    traits: ['sonic', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'sonic' },
  },
  astral: {
    slug: 'astral',
    ru: 'Астральная',
    en: 'Astral',
    level: 8,
    traits: ['spirit', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'spirit' },
  },
  vitalizing: {
    slug: 'vitalizing',
    ru: 'Животворная',
    en: 'Vitalizing',
    level: 5,
    traits: ['vitality', 'magical'],
    damage: { dice: 1, die: 'd6', damageType: 'vitality', predicate: ['target:trait:undead'] },
  },
  holy: {
    slug: 'holy',
    ru: 'Святая',
    en: 'Holy',
    level: 11,
    traits: ['holy', 'magical'],
    damage: { dice: 1, die: 'd4', damageType: 'spirit', predicate: ['target:trait:unholy'] },
  },
  unholy: {
    slug: 'unholy',
    ru: 'Нечестивая',
    en: 'Unholy',
    level: 11,
    traits: ['unholy', 'magical'],
    damage: { dice: 1, die: 'd4', damageType: 'spirit', predicate: ['target:trait:holy'] },
  },
  ghostTouch: {
    slug: 'ghostTouch',
    ru: 'Призрачное касание',
    en: 'Ghost Touch',
    level: 4,
    traits: ['ghost-touch', 'magical'],
  },
  returning: {
    slug: 'returning',
    ru: 'Возвращающаяся',
    en: 'Returning',
    level: 3,
    traits: ['magical'],
  },
  shifting: {
    slug: 'shifting',
    ru: 'Изменчивая',
    en: 'Shifting',
    level: 6,
    traits: ['magical'],
  },
  wounding: {
    slug: 'wounding',
    ru: 'Ранящая',
    en: 'Wounding',
    level: 7,
    traits: ['magical'],
  },
  fearsome: {
    slug: 'fearsome',
    ru: 'Устрашающая',
    en: 'Fearsome',
    level: 5,
    traits: ['emotion', 'fear', 'mental', 'magical'],
  },
  keen: {
    slug: 'keen',
    ru: 'Острая',
    en: 'Keen',
    level: 13,
    traits: ['magical'],
  },
  speed: {
    slug: 'speed',
    ru: 'Скорости',
    en: 'Speed',
    level: 16,
    traits: ['magical'],
  },
};

// ---------------------------------------------------------------------------
// Armor Property Runes Catalog
// ---------------------------------------------------------------------------
export interface ArmorPropertyRuneSpec extends BilingualLabel {
  readonly slug: string;
  readonly level: number;
  readonly traits: readonly string[];
  readonly modifiers?: readonly Pf2eModifierInput[];
}

export const ARMOR_PROPERTY_RUNES: Record<string, ArmorPropertyRuneSpec> = {
  shadow: {
    slug: 'shadow',
    ru: 'Тени',
    en: 'Shadow',
    level: 5,
    traits: ['magical'],
    modifiers: [
      {
        slug: 'rune-shadow',
        label: 'Руна тени',
        labelRu: 'Руна тени',
        labelEn: 'Shadow Rune',
        selector: 'stealth',
        type: 'item',
        modifier: 1,
      },
    ],
  },
  greaterShadow: {
    slug: 'greaterShadow',
    ru: 'Великая тени',
    en: 'Greater Shadow',
    level: 9,
    traits: ['magical'],
    modifiers: [
      {
        slug: 'rune-greater-shadow',
        label: 'Великая руна тени',
        labelRu: 'Великая руна тени',
        labelEn: 'Greater Shadow Rune',
        selector: 'stealth',
        type: 'item',
        modifier: 2,
      },
    ],
  },
  majorShadow: {
    slug: 'majorShadow',
    ru: 'Высшая тени',
    en: 'Major Shadow',
    level: 17,
    traits: ['magical'],
    modifiers: [
      {
        slug: 'rune-major-shadow',
        label: 'Высшая руна тени',
        labelRu: 'Высшая руна тени',
        labelEn: 'Major Shadow Rune',
        selector: 'stealth',
        type: 'item',
        modifier: 3,
      },
    ],
  },
  slick: {
    slug: 'slick',
    ru: 'Скользкая',
    en: 'Slick',
    level: 5,
    traits: ['magical'],
    modifiers: [
      {
        slug: 'rune-slick',
        label: 'Скользкая руна',
        labelRu: 'Скользкая руна',
        labelEn: 'Slick Rune',
        selector: 'acrobatics',
        type: 'item',
        modifier: 1,
        predicate: [{ or: ['action:escape', 'action:squeeze'] }],
      },
    ],
  },
  greaterSlick: {
    slug: 'greaterSlick',
    ru: 'Великая скользкая',
    en: 'Greater Slick',
    level: 8,
    traits: ['magical'],
    modifiers: [
      {
        slug: 'rune-greater-slick',
        label: 'Великая скользкая руна',
        labelRu: 'Великая скользкая руна',
        labelEn: 'Greater Slick Rune',
        selector: 'acrobatics',
        type: 'item',
        modifier: 2,
        predicate: [{ or: ['action:escape', 'action:squeeze'] }],
      },
    ],
  },
  invisibility: {
    slug: 'invisibility',
    ru: 'Невидимости',
    en: 'Invisibility',
    level: 8,
    traits: ['illusion', 'magical'],
  },
  fortification: {
    slug: 'fortification',
    ru: 'Укрепления',
    en: 'Fortification',
    level: 12,
    traits: ['magical'],
  },
  glamered: {
    slug: 'glamered',
    ru: 'Иллюзорного облика',
    en: 'Glamered',
    level: 5,
    traits: ['illusion', 'magical'],
  },
  ready: {
    slug: 'ready',
    ru: 'Готовности',
    en: 'Ready',
    level: 6,
    traits: ['magical'],
  },
  winged: {
    slug: 'winged',
    ru: 'Крылатая',
    en: 'Winged',
    level: 13,
    traits: ['magical'],
  },
};

// ---------------------------------------------------------------------------
// Fundamental Rune Calculations
// ---------------------------------------------------------------------------
export const STRIKING_DICE_MAP: Record<StrikingRune, number> = {
  '': 1,
  striking: 2,
  greaterStriking: 3,
  majorStriking: 4,
};

export const RESILIENT_BONUS_MAP: Record<ResilientRune, number> = {
  '': 0,
  resilient: 1,
  greaterResilient: 2,
  majorResilient: 3,
};

export interface ReinforcingRuneSpec {
  readonly slug: Exclude<ReinforcingRune, ''>;
  readonly level: number;
  readonly hardnessBonus: number;
  readonly maxHardness: number;
  readonly hpBonus: number;
  readonly maxHp: number;
  readonly btBonus: number;
  readonly maxBt: number;
}

/** Exact PF2e Remaster GM Core Reinforcing Runes Table. */
export const REINFORCING_RUNE_TABLE: Record<Exclude<ReinforcingRune, ''>, ReinforcingRuneSpec> = {
  minor: {
    slug: 'minor',
    level: 4,
    hardnessBonus: 3,
    maxHardness: 10,
    hpBonus: 44,
    maxHp: 84,
    btBonus: 22,
    maxBt: 42,
  },
  lesser: {
    slug: 'lesser',
    level: 7,
    hardnessBonus: 3,
    maxHardness: 13,
    hpBonus: 52,
    maxHp: 104,
    btBonus: 26,
    maxBt: 52,
  },
  moderate: {
    slug: 'moderate',
    level: 10,
    hardnessBonus: 3,
    maxHardness: 15,
    hpBonus: 64,
    maxHp: 120,
    btBonus: 32,
    maxBt: 60,
  },
  greater: {
    slug: 'greater',
    level: 13,
    hardnessBonus: 5,
    maxHardness: 17,
    hpBonus: 80,
    maxHp: 136,
    btBonus: 40,
    maxBt: 68,
  },
  major: {
    slug: 'major',
    level: 16,
    hardnessBonus: 5,
    maxHardness: 20,
    hpBonus: 84,
    maxHp: 160,
    btBonus: 42,
    maxBt: 80,
  },
  supreme: {
    slug: 'supreme',
    level: 19,
    hardnessBonus: 7,
    maxHardness: 22,
    hpBonus: 108,
    maxHp: 176,
    btBonus: 54,
    maxBt: 88,
  },
};

export interface EvaluatedWeaponRunes {
  readonly attackItemBonus: number;
  readonly weaponDice: number;
  readonly maxPropertySlots: number;
  readonly activePropertyRunes: readonly string[];
  readonly extraDamage: readonly WeaponPropertyRuneDamage[];
  readonly addedTraits: readonly string[];
  readonly isMagical: boolean;
  readonly propertyOverflow: boolean;
}

export function evaluateWeaponRunes(input: {
  potency: PotencyRank;
  striking: StrikingRune;
  property: readonly string[];
  /** Runes given by an effect, beyond the places of the weapon. */
  granted?: readonly string[];
  baseDice?: number;
  materialType?: string | null;
  materialGrade?: MaterialGrade | null;
}): EvaluatedWeaponRunes {
  const matSpec = getMaterialSpec(input.materialType);
  const extraSlot = matSpec?.extraPropertySlotAtHighGrade && input.materialGrade === 'high' ? 1 : 0;
  const maxPropertySlots = input.potency + extraSlot;
  const propertyOverflow = input.property.length > maxPropertySlots;
  const activePropertyRunes = [
    ...new Set([...input.property.slice(0, maxPropertySlots), ...(input.granted ?? [])]),
  ];

  const strikingDice = STRIKING_DICE_MAP[input.striking];
  const baseDice = Math.max(1, input.baseDice ?? 1);
  // In PF2e, Striking sets total weapon dice to 2/3/4 (or baseDice if base is somehow higher)
  const weaponDice = Math.max(baseDice, strikingDice);

  const traits = new Set<string>();
  const extraDamage: WeaponPropertyRuneDamage[] = [];

  const isMagical = input.potency > 0 || input.striking !== '' || activePropertyRunes.length > 0;
  if (isMagical) traits.add('magical');
  if (matSpec) {
    for (const t of matSpec.attackTraits) traits.add(t);
  }

  for (const runeSlug of activePropertyRunes) {
    const spec = WEAPON_PROPERTY_RUNES[runeSlug];
    if (!spec) continue;
    for (const t of spec.traits) traits.add(t);
    if (spec.damage) extraDamage.push(spec.damage);
  }

  return {
    attackItemBonus: input.potency,
    weaponDice,
    maxPropertySlots,
    activePropertyRunes,
    extraDamage,
    addedTraits: Array.from(traits),
    isMagical,
    propertyOverflow,
  };
}

export interface EvaluatedArmorRunes {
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
  materialType?: string | null;
  materialGrade?: MaterialGrade | null;
}): EvaluatedArmorRunes {
  const matSpec = getMaterialSpec(input.materialType);
  const extraSlot = matSpec?.extraPropertySlotAtHighGrade && input.materialGrade === 'high' ? 1 : 0;
  const maxPropertySlots = input.potency + extraSlot;
  const propertyOverflow = input.property.length > maxPropertySlots;
  const activePropertyRunes = input.property.slice(0, maxPropertySlots);

  const traits = new Set<string>();
  const extraModifiers: Pf2eModifierInput[] = [];
  const isMagical = input.potency > 0 || input.resilient !== '' || activePropertyRunes.length > 0;
  if (isMagical) traits.add('magical');

  if (matSpec?.slug === 'orichalcum') {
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

  for (const runeSlug of activePropertyRunes) {
    const spec = ARMOR_PROPERTY_RUNES[runeSlug];
    if (!spec) continue;
    for (const t of spec.traits) traits.add(t);
    if (spec.modifiers) extraModifiers.push(...spec.modifiers);
  }

  return {
    acBonusAddition: input.potency,
    resilientSaveBonus: RESILIENT_BONUS_MAP[input.resilient],
    maxPropertySlots,
    activePropertyRunes,
    extraModifiers,
    addedTraits: Array.from(traits),
    isMagical,
    propertyOverflow,
  };
}

export interface EvaluatedShieldRunes {
  readonly hardness: number;
  readonly maxHp: number;
  readonly brokenThreshold: number;
  readonly isMagical: boolean;
}

/**
 * Computes effective shield Hardness, Max HP, and Broken Threshold after applying a Reinforcing rune.
 * Never reduces stats below the shield's base values if the shield already exceeds the rune's cap.
 */
export function evaluateShieldRunes(input: {
  baseHardness: number;
  baseMaxHp: number;
  baseBrokenThreshold?: number;
  reinforcing: ReinforcingRune;
}): EvaluatedShieldRunes {
  const baseBt = input.baseBrokenThreshold ?? Math.floor(input.baseMaxHp / 2);
  if (!input.reinforcing) {
    return {
      hardness: input.baseHardness,
      maxHp: input.baseMaxHp,
      brokenThreshold: baseBt,
      isMagical: false,
    };
  }

  const spec = REINFORCING_RUNE_TABLE[input.reinforcing];
  const hardness = Math.max(
    input.baseHardness,
    Math.min(input.baseHardness + spec.hardnessBonus, spec.maxHardness),
  );
  const maxHp = Math.max(input.baseMaxHp, Math.min(input.baseMaxHp + spec.hpBonus, spec.maxHp));
  const brokenThreshold = Math.max(baseBt, Math.min(baseBt + spec.btBonus, spec.maxBt));

  return {
    hardness,
    maxHp,
    brokenThreshold,
    isMagical: true,
  };
}
