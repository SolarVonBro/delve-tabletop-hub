/**
 * PF2e Remaster Core Constants: Attributes, TEML Proficiencies, Saves, Sizes, Rarities, Speeds, Senses.
 */

export const ATTRIBUTE_ABBREVIATIONS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type AttributeSlug = (typeof ATTRIBUTE_ABBREVIATIONS)[number];

export interface BilingualLabel {
  readonly ru: string;
  readonly en: string;
  readonly shortRu?: string;
  readonly shortEn?: string;
}

export const ATTRIBUTE_LABELS: Record<AttributeSlug, BilingualLabel> = {
  str: { ru: 'Сила', en: 'Strength', shortRu: 'СИЛ', shortEn: 'STR' },
  dex: { ru: 'Ловкость', en: 'Dexterity', shortRu: 'ЛОВ', shortEn: 'DEX' },
  con: { ru: 'Выносливость', en: 'Constitution', shortRu: 'ВЫН', shortEn: 'CON' },
  int: { ru: 'Интеллект', en: 'Intelligence', shortRu: 'ИНТ', shortEn: 'INT' },
  wis: { ru: 'Мудрость', en: 'Wisdom', shortRu: 'МДР', shortEn: 'WIS' },
  cha: { ru: 'Харизма', en: 'Charisma', shortRu: 'ХАР', shortEn: 'CHA' },
};

// ---------------------------------------------------------------------------
// TEML Proficiency Ranks (0 = Untrained, 1 = Trained, 2 = Expert, 3 = Master, 4 = Legendary)
// ---------------------------------------------------------------------------
export const PROFICIENCY_RANK_VALUES = [0, 1, 2, 3, 4] as const;
export type ProficiencyRank = (typeof PROFICIENCY_RANK_VALUES)[number];

export const PROFICIENCY_RANK_SLUGS = [
  'untrained',
  'trained',
  'expert',
  'master',
  'legendary',
] as const;
export type ProficiencyRankSlug = (typeof PROFICIENCY_RANK_SLUGS)[number];

export const PROFICIENCY_RANK_LABELS: Record<ProficiencyRank, BilingualLabel> = {
  0: { ru: 'Нетренирован', en: 'Untrained', shortRu: 'Н', shortEn: 'U' },
  1: { ru: 'Тренирован', en: 'Trained', shortRu: 'Т', shortEn: 'T' },
  2: { ru: 'Эксперт', en: 'Expert', shortRu: 'Э', shortEn: 'E' },
  3: { ru: 'Мастер', en: 'Master', shortRu: 'М', shortEn: 'M' },
  4: { ru: 'Легенда', en: 'Legendary', shortRu: 'Л', shortEn: 'L' },
};

export interface ProficiencyCalculationOptions {
  /** Variant rule: Proficiency Without Level (removes +level from trained+ proficiencies). */
  proficiencyWithoutLevel?: boolean;
  /** General feat: Untrained Improvisation (adds level to untrained checks, half-level before 7 in legacy or full level in Remaster). */
  untrainedImprovisation?: boolean;
  /** Optional Mythic proficiency override (Remaster War of Immortals: 10 + level). */
  mythic?: boolean;
}

/**
 * Exact PF2e Remaster TEML proficiency bonus calculation:
 * - Untrained (0): 0 (or level if Untrained Improvisation is active; -2 with PWL if untrained)
 * - Trained (1):   2 + level (or 2 with PWL)
 * - Expert (2):    4 + level (or 4 with PWL)
 * - Master (3):    6 + level (or 6 with PWL)
 * - Legendary (4): 8 + level (or 8 with PWL)
 */
export function calculateProficiencyBonus(
  level: number,
  rank: ProficiencyRank,
  options: ProficiencyCalculationOptions = {},
): number {
  const safeLevel = Math.trunc(level);
  const pwl = options.proficiencyWithoutLevel ?? false;

  if (options.mythic) {
    return 10 + (pwl ? 0 : safeLevel);
  }

  if (rank === 0) {
    if (options.untrainedImprovisation) {
      // PF2e Remaster Untrained Improvisation: adds full level starting at level 1 (or half-level below 7 in legacy; Remaster Player Core gives +level at level 7+, +floor(level/2) at 1..6)
      if (pwl) return 0;
      return safeLevel >= 7 ? safeLevel : Math.floor(safeLevel / 2);
    }
    return pwl ? -2 : 0;
  }

  return rank * 2 + (pwl ? 0 : safeLevel);
}

export function proficiencyRankToSlug(rank: ProficiencyRank): ProficiencyRankSlug {
  return PROFICIENCY_RANK_SLUGS[rank];
}

// ---------------------------------------------------------------------------
// Saving Throws
// ---------------------------------------------------------------------------
export const SAVE_TYPES = ['fortitude', 'reflex', 'will'] as const;
export type SaveType = (typeof SAVE_TYPES)[number];

export const SAVE_ATTRIBUTE_MAP: Record<SaveType, AttributeSlug> = {
  fortitude: 'con',
  reflex: 'dex',
  will: 'wis',
};

export const SAVE_LABELS: Record<SaveType, BilingualLabel> = {
  fortitude: { ru: 'Стойкость', en: 'Fortitude', shortRu: 'СТК', shortEn: 'FORT' },
  reflex: { ru: 'Реакция', en: 'Reflex', shortRu: 'РЕА', shortEn: 'REF' },
  will: { ru: 'Воля', en: 'Will', shortRu: 'ВОЛ', shortEn: 'WILL' },
};

// ---------------------------------------------------------------------------
// Creature Sizes (PF2e Remaster)
// ---------------------------------------------------------------------------
export const CREATURE_SIZES = ['tiny', 'sm', 'med', 'lg', 'huge', 'grg'] as const;
export type CreatureSize = (typeof CREATURE_SIZES)[number];

export interface CreatureSizeMetadata {
  readonly slug: CreatureSize;
  readonly ru: string;
  readonly en: string;
  readonly tokenFootprint: number;
  readonly spaceFt: number;
  readonly defaultReachFt: number;
}

export const CREATURE_SIZE_DATA: Record<CreatureSize, CreatureSizeMetadata> = {
  tiny: {
    slug: 'tiny',
    ru: 'Крошечный',
    en: 'Tiny',
    tokenFootprint: 0.5,
    spaceFt: 2.5,
    defaultReachFt: 0,
  },
  sm: {
    slug: 'sm',
    ru: 'Маленький',
    en: 'Small',
    tokenFootprint: 1,
    spaceFt: 5,
    defaultReachFt: 5,
  },
  med: {
    slug: 'med',
    ru: 'Средний',
    en: 'Medium',
    tokenFootprint: 1,
    spaceFt: 5,
    defaultReachFt: 5,
  },
  lg: {
    slug: 'lg',
    ru: 'Большой',
    en: 'Large',
    tokenFootprint: 2,
    spaceFt: 10,
    defaultReachFt: 10,
  },
  huge: {
    slug: 'huge',
    ru: 'Огромный',
    en: 'Huge',
    tokenFootprint: 3,
    spaceFt: 15,
    defaultReachFt: 15,
  },
  grg: {
    slug: 'grg',
    ru: 'Громадный',
    en: 'Gargantuan',
    tokenFootprint: 4,
    spaceFt: 20,
    defaultReachFt: 20,
  },
};

// ---------------------------------------------------------------------------
// Rarities & Recall Knowledge DC Adjustments
// ---------------------------------------------------------------------------
export const RARITIES = ['common', 'uncommon', 'rare', 'unique'] as const;
export type Rarity = (typeof RARITIES)[number];

export const RARITY_DC_ADJUSTMENTS: Record<Rarity, number> = {
  common: 0,
  uncommon: 2,
  rare: 5,
  unique: 10,
};

export const RARITY_LABELS: Record<Rarity, BilingualLabel> = {
  common: { ru: 'Обычный', en: 'Common' },
  uncommon: { ru: 'Необычный', en: 'Uncommon' },
  rare: { ru: 'Редкий', en: 'Rare' },
  unique: { ru: 'Уникальный', en: 'Unique' },
};

// ---------------------------------------------------------------------------
// Speeds & Senses
// ---------------------------------------------------------------------------
export const SPEED_TYPES = ['land', 'fly', 'swim', 'climb', 'burrow'] as const;
export type SpeedType = (typeof SPEED_TYPES)[number];

export const SPEED_LABELS: Record<SpeedType, BilingualLabel> = {
  land: { ru: 'Пешая', en: 'Land' },
  fly: { ru: 'Полёт', en: 'Fly' },
  swim: { ru: 'Плавание', en: 'Swim' },
  climb: { ru: 'Лазание', en: 'Climb' },
  burrow: { ru: 'Рытьё', en: 'Burrow' },
};

export const SENSE_ACUITIES = ['precise', 'imprecise', 'vague'] as const;
export type SenseAcuity = (typeof SENSE_ACUITIES)[number];

export const SENSE_TYPES = [
  'low-light-vision',
  'darkvision',
  'greater-darkvision',
  'scent',
  'tremorsense',
  'thoughtsense',
  'echolocation',
  'lifesense',
  'wavesense',
  'motionsense',
  'see-invisibility',
  'truesight',
  'bloodsense',
  'heatsense',
  'magicsense',
  'spiritsense',
  'infrared-vision',
  'electromagnetic-sense',
] as const;
export type SenseType = (typeof SENSE_TYPES)[number];

export const SENSE_LABELS: Record<SenseType, BilingualLabel> = {
  'low-light-vision': { ru: 'Сумеречное зрение', en: 'Low-Light Vision' },
  darkvision: { ru: 'Тёмное зрение', en: 'Darkvision' },
  'greater-darkvision': { ru: 'Высшее тёмное зрение', en: 'Greater Darkvision' },
  scent: { ru: 'Обоняние', en: 'Scent' },
  tremorsense: { ru: 'Чувство вибрации', en: 'Tremorsense' },
  thoughtsense: { ru: 'Чувство мыслей', en: 'Thoughtsense' },
  echolocation: { ru: 'Эхолокация', en: 'Echolocation' },
  lifesense: { ru: 'Чувство жизни', en: 'Lifesense' },
  wavesense: { ru: 'Чувство волн', en: 'Wavesense' },
  motionsense: { ru: 'Чувство движения', en: 'Motionsense' },
  'see-invisibility': { ru: 'Видение невидимого', en: 'See Invisibility' },
  truesight: { ru: 'Истинное зрение', en: 'Truesight' },
  bloodsense: { ru: 'Чувство крови', en: 'Bloodsense' },
  heatsense: { ru: 'Чувство тепла', en: 'Heatsense' },
  magicsense: { ru: 'Чувство магии', en: 'Magicsense' },
  spiritsense: { ru: 'Чувство духов', en: 'Spiritsense' },
  'infrared-vision': { ru: 'Инфракрасное зрение', en: 'Infrared Vision' },
  'electromagnetic-sense': { ru: 'Электромагнитное чувство', en: 'Electromagnetic Sense' },
};
