import type { ItemDocument } from '@delve/shared';
import type { CompendiumBrowserFilter } from '@delve/sdk';
import {
  ATTRIBUTE_ABBREVIATIONS,
  type AttributeSlug,
  type ProficiencyRank,
  type SkillSlug,
} from '../../constants/index.js';
import { calculateLevelBasedDC } from '../../actors/dcMath.js';
import type { CharacterSystemData } from '../../schemas/index.js';

/**
 * Pure domain helpers & Remaster catalogs for the 9-tab PF2e Character Sheet (Phase 28):
 * - ABC Attribute Builder mathematics (boosts, partial boosts above +4, flaws, voluntary 2-for-1, Gradual Boosts)
 * - 17 Basic Skill Actions + Exploration & Downtime activities
 * - Structured Feat Slot Grid by level (Ancestry, Class, Skill, General, Free Archetype, Ancestry Paragon, Dual Class)
 * - Crafting Cost / DC / Daily Discount Calculator (GM Core / Player Core Remaster)
 */

// ---------------------------------------------------------------------------
// 1. ABC Attribute Builder Math (PF2e Remaster)
// ---------------------------------------------------------------------------
export type AttributeBoostMatrix = CharacterSystemData['build']['attributeBoosts'];

export interface AbcAttributeComputation {
  readonly modifiers: Record<AttributeSlug, number>;
  readonly partials: Record<AttributeSlug, boolean>;
  readonly warnings: readonly string[];
}

/**
 * Computes exact PF2e Remaster attribute modifiers from the ABC Boost Matrix:
 * - Starts at 0 for all 6 attributes.
 * - Ancestry Flaws & Voluntary Flaws subtract 1 (flaws apply before boosts above +4).
 * - Each boost adds +1 while modifier < 4; at +4 or higher, 2 boosts are required for +1 (partial boost).
 * - Level 5/10/15/20 rows unlock based on character `level` (or incrementally under `gradualAbilityBoosts`).
 */
export function computeAbcAttributes(
  matrix: AttributeBoostMatrix,
  level: number,
  options: { gradualAbilityBoosts?: boolean } = {},
): AbcAttributeComputation {
  const mods: Record<AttributeSlug, number> = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
  const partials: Record<AttributeSlug, boolean> = {
    str: false,
    dex: false,
    con: false,
    int: false,
    wis: false,
    cha: false,
  };
  const warnings: string[] = [];

  const applyBoost = (attr: AttributeSlug) => {
    if (mods[attr] < 4) {
      mods[attr] += 1;
    } else if (!partials[attr]) {
      partials[attr] = true;
    } else {
      partials[attr] = false;
      mods[attr] += 1;
    }
  };

  // Apply flaws first
  for (const flaw of matrix.ancestryFlaws) mods[flaw] -= 1;
  for (const vf of matrix.voluntaryFlaws.slice(0, 2)) mods[vf] -= 1;

  const checkUnique = (list: readonly AttributeSlug[], limit: number, label: string) => {
    const uniq = new Set(list);
    if (uniq.size !== list.length) warnings.push(`duplicate:${label}`);
    if (list.length > limit) warnings.push(`limit:${label}`);
    return [...uniq].slice(0, limit);
  };

  // Level 1: Ancestry (up to 3), Background (up to 2), Class (1), Free1 (up to 4), Voluntary Boost (1 if 2 flaws)
  for (const a of checkUnique(matrix.ancestry, 3, 'ancestry')) applyBoost(a);
  for (const a of checkUnique(matrix.background, 2, 'background')) applyBoost(a);
  if (matrix.class) applyBoost(matrix.class);
  for (const a of checkUnique(matrix.free1, 4, 'free1')) applyBoost(a);
  if (matrix.voluntaryFlaws.length >= 2 && matrix.voluntaryBoost) {
    applyBoost(matrix.voluntaryBoost);
  }

  // Level 5 / 10 / 15 / 20 boost sets (with Gradual Ability Boosts support: 1 per level at 2..5, 7..10, 12..15, 17..20)
  const allowedForTier = (tierLevel: number): number => {
    if (level >= tierLevel) return 4;
    if (!options.gradualAbilityBoosts) return 0;
    const start = tierLevel - 3; // 2, 7, 12, 17
    return Math.max(0, Math.min(4, level - start + 1));
  };

  const tiers: Array<[keyof AttributeBoostMatrix, number]> = [
    ['level5', 5],
    ['level10', 10],
    ['level15', 15],
    ['level20', 20],
  ];
  for (const [key, tierLv] of tiers) {
    const cap = allowedForTier(tierLv);
    if (cap <= 0) continue;
    const arr = matrix[key] as readonly AttributeSlug[];
    for (const a of checkUnique(arr, cap, key)) applyBoost(a);
  }

  // Clamp sanity
  for (const a of ATTRIBUTE_ABBREVIATIONS) {
    mods[a] = Math.max(-5, Math.min(10, mods[a]));
  }

  return { modifiers: mods, partials, warnings };
}

export function allowedBoostsForTier(
  tierLevel: 5 | 10 | 15 | 20,
  charLevel: number,
  gradualAbilityBoosts: boolean,
): number {
  if (charLevel >= tierLevel) return 4;
  if (!gradualAbilityBoosts) return 0;
  return Math.max(0, Math.min(4, charLevel - (tierLevel - 3) + 1));
}

// ---------------------------------------------------------------------------
// 2. Basic Skill Actions, Exploration & Downtime Catalogs (PF2e Remaster)
// ---------------------------------------------------------------------------
export interface BasicSkillActionSpec {
  readonly slug: string;
  readonly skill: SkillSlug | 'perception' | 'flat';
  readonly actionCost: '1' | '2' | '3' | 'reaction' | 'free';
  readonly ru: string;
  readonly en: string;
  readonly traits: readonly string[];
  readonly summaryRu: string;
  readonly summaryEn: string;
}

export const BASIC_SKILL_ACTIONS: readonly BasicSkillActionSpec[] = [
  {
    slug: 'trip',
    skill: 'athletics',
    actionCost: '1',
    ru: 'Подсечка',
    en: 'Trip',
    traits: ['attack'],
    summaryRu: 'Проверка Атлетики против КС Реакции цели; сбивает с ног (Ничком).',
    summaryEn: 'Athletics vs. Reflex DC; knocks target prone.',
  },
  {
    slug: 'grapple',
    skill: 'athletics',
    actionCost: '1',
    ru: 'Захват',
    en: 'Grapple',
    traits: ['attack'],
    summaryRu: 'Проверка Атлетики против КС Стойкости цели; накладывает Захват / Удержание.',
    summaryEn: 'Athletics vs. Fortitude DC; inflicts Grabbed / Restrained.',
  },
  {
    slug: 'shove',
    skill: 'athletics',
    actionCost: '1',
    ru: 'Толчок',
    en: 'Shove',
    traits: ['attack'],
    summaryRu: 'Проверка Атлетики против КС Стойкости цели; отталкивает на 5–10 фт.',
    summaryEn: 'Athletics vs. Fortitude DC; pushes target 5–10 ft.',
  },
  {
    slug: 'disarm',
    skill: 'athletics',
    actionCost: '1',
    ru: 'Обезоруживание',
    en: 'Disarm',
    traits: ['attack'],
    summaryRu: 'Проверка Атлетики против КС Реакции; ослабляет хват (−2) или выбивает предмет.',
    summaryEn: 'Athletics vs. Reflex DC; weakens grip (−2) or knocks item away.',
  },
  {
    slug: 'demoralize',
    skill: 'intimidation',
    actionCost: '1',
    ru: 'Запугивание',
    en: 'Demoralize',
    traits: ['auditory', 'concentrate', 'emotion', 'fear', 'mental'],
    summaryRu: 'Проверка Запугивания против КС Воли в 30 фт; накладывает Испуг 1 (или 2 при крите).',
    summaryEn: 'Intimidation vs. Will DC within 30 ft; inflicts Frightened 1 (2 on crit).',
  },
  {
    slug: 'feint',
    skill: 'deception',
    actionCost: '1',
    ru: 'Финт',
    en: 'Feint',
    traits: ['mental'],
    summaryRu: 'Проверка Обмана против КС Внимания; цель застигнута врасплох против ближних атак.',
    summaryEn: 'Deception vs. Perception DC; target is Off-Guard to your melee attacks.',
  },
  {
    slug: 'tumble-through',
    skill: 'acrobatics',
    actionCost: '1',
    ru: 'Кувырок сквозь врага',
    en: 'Tumble Through',
    traits: ['move'],
    summaryRu: 'Перемещение сквозь клетку врага по проверке Акробатики против КС Реакции.',
    summaryEn: 'Move through enemy space with Acrobatics vs. Reflex DC.',
  },
  {
    slug: 'balance',
    skill: 'acrobatics',
    actionCost: '1',
    ru: 'Балансировать',
    en: 'Balance',
    traits: ['move'],
    summaryRu: 'Движение по узкой или скользкой поверхности по проверке Акробатики.',
    summaryEn: 'Move across narrow or uneven surfaces with Acrobatics.',
  },
  {
    slug: 'hide',
    skill: 'stealth',
    actionCost: '1',
    ru: 'Спрятаться',
    en: 'Hide',
    traits: ['secret'],
    summaryRu: 'Секретная проверка Скрытности против КС Внимания наблюдателей.',
    summaryEn: 'Secret Stealth check vs. observers’ Perception DC.',
  },
  {
    slug: 'sneak',
    skill: 'stealth',
    actionCost: '1',
    ru: 'Прокрасться',
    en: 'Sneak',
    traits: ['move', 'secret'],
    summaryRu: 'Перемещение на ½ скорости с секретной проверкой Скрытности.',
    summaryEn: 'Move up to half Speed with a secret Stealth check.',
  },
  {
    slug: 'seek',
    skill: 'perception',
    actionCost: '1',
    ru: 'Поиск',
    en: 'Seek',
    traits: ['concentrate', 'secret'],
    summaryRu: 'Поиск скрытых существ и ловушек в конусе 30 фт или взрыве 15 фт.',
    summaryEn: 'Search for hidden creatures or hazards in 30-ft cone / 15-ft burst.',
  },
  {
    slug: 'treat-wounds',
    skill: 'medicine',
    actionCost: '2',
    ru: 'Лечение ран',
    en: 'Treat Wounds',
    traits: ['exploration', 'healing', 'manipulate'],
    summaryRu: '10 минут; Медицина (КС 15/20/30/40) восстанавливает 2d8 (+10/+30/+50) ОЗ.',
    summaryEn: '10 min; Medicine (DC 15/20/30/40) heals 2d8 (+10/+30/+50) HP.',
  },
  {
    slug: 'recall-knowledge',
    skill: 'arcana',
    actionCost: '1',
    ru: 'Вспомнить знания',
    en: 'Recall Knowledge',
    traits: ['concentrate', 'secret'],
    summaryRu: 'Секретная проверка Арканы/Природы/Религии/Оккультизма/Общества/Знания.',
    summaryEn: 'Secret Arcana/Nature/Religion/Occultism/Society/Lore check.',
  },
  {
    slug: 'aid',
    skill: 'diplomacy',
    actionCost: 'reaction',
    ru: 'Помощь',
    en: 'Aid',
    traits: [],
    summaryRu: 'Реакция (КС 15): даёт союзнику бонус обстоятельства +1 (+2/+3/+4 при крите).',
    summaryEn: 'Reaction (DC 15): grant ally +1 circumstance bonus (+2/+3/+4 on crit).',
  },
  {
    slug: 'escape',
    skill: 'athletics',
    actionCost: '1',
    ru: 'Освободиться',
    en: 'Escape',
    traits: ['attack'],
    summaryRu: 'Безоружная атака, Акробатика или Атлетика против КС захвата/пут.',
    summaryEn: 'Unarmed attack, Acrobatics or Athletics vs. Escape DC.',
  },
  {
    slug: 'create-a-diversion',
    skill: 'deception',
    actionCost: '1',
    ru: 'Отвлечь внимание',
    en: 'Create a Diversion',
    traits: ['mental'],
    summaryRu: 'Проверка Обмана против КС Внимания; вы становитесь Скрытым.',
    summaryEn: 'Deception vs. Perception DC; become Hidden.',
  },
  {
    slug: 'request',
    skill: 'diplomacy',
    actionCost: '1',
    ru: 'Умолять / Попросить',
    en: 'Request',
    traits: ['auditory', 'concentrate', 'linguistic', 'mental'],
    summaryRu: 'Проверка Дипломатии для просьбы дружелюбному или полезному NPC.',
    summaryEn: 'Diplomacy check to ask a favor from a friendly/helpful NPC.',
  },
];

export interface ExplorationActivitySpec {
  readonly slug: string;
  readonly ru: string;
  readonly en: string;
  readonly skill: SkillSlug | 'perception' | null;
  readonly descRu: string;
  readonly descEn: string;
}

export const EXPLORATION_ACTIVITY_SPECS: readonly ExplorationActivitySpec[] = [
  {
    slug: 'avoid-notice',
    ru: 'Избегать обнаружения',
    en: 'Avoid Notice',
    skill: 'stealth',
    descRu: 'Передвижение на ½ скорости; можно бросать Скрытность на инициативу.',
    descEn: 'Move at half Speed; roll Stealth for initiative.',
  },
  {
    slug: 'defend',
    ru: 'Оборона',
    en: 'Defend',
    skill: null,
    descRu: 'Передвижение с поднятым щитом до начала первого хода.',
    descEn: 'Move with your shield raised before your first turn.',
  },
  {
    slug: 'detect-magic',
    ru: 'Обнаружение магии',
    en: 'Detect Magic',
    skill: 'arcana',
    descRu: 'Регулярное сотворение заговора «Обнаружение магии» по пути.',
    descEn: 'Cast Detect Magic regularly while traveling.',
  },
  {
    slug: 'follow-the-expert',
    ru: 'Следовать за экспертом',
    en: 'Follow the Expert',
    skill: null,
    descRu: 'Добавьте уровень + бонус обстоятельства +2/+3/+4 к навыку союзника-эксперта.',
    descEn: 'Add level + +2/+3/+4 circumstance bonus following an expert ally.',
  },
  {
    slug: 'hustle',
    ru: 'Спешка',
    en: 'Hustle',
    skill: null,
    descRu: 'Удвоенная скорость путешествия до (ВЫН × 10) минут (мин. 10 мин).',
    descEn: 'Double travel speed for up to CON × 10 minutes (min 10).',
  },
  {
    slug: 'investigate',
    ru: 'Исследование',
    en: 'Investigate',
    skill: 'arcana',
    descRu: 'Изучение улик и среды с помощью Вспоминания знаний.',
    descEn: 'Study surroundings using Recall Knowledge.',
  },
  {
    slug: 'repeat-a-spell',
    ru: 'Повторение заклинания',
    en: 'Repeat a Spell',
    skill: null,
    descRu: 'Непрерывное сотворение одного и того же заговора или заклинания.',
    descEn: 'Repeatedly cast the same cantrip or spell.',
  },
  {
    slug: 'scout',
    ru: 'Разведка',
    en: 'Scout',
    skill: 'perception',
    descRu: 'Даёт всей партии бонус обстоятельства +1 к броскам инициативы.',
    descEn: 'Grant the whole party +1 circumstance bonus to initiative.',
  },
  {
    slug: 'search',
    ru: 'Поиск',
    en: 'Search',
    skill: 'perception',
    descRu: 'Активный поиск скрытых дверей, опасностей и предметов по ходу пути.',
    descEn: 'Actively Seek hidden doors, hazards, and objects.',
  },
  {
    slug: 'track',
    ru: 'Выслеживание',
    en: 'Track',
    skill: 'survival',
    descRu: 'Следование по следам с помощью проверки Выживания.',
    descEn: 'Follow tracks using Survival.',
  },
];

export interface DowntimeActivitySpec {
  readonly slug: string;
  readonly ru: string;
  readonly en: string;
  readonly skill: SkillSlug;
  readonly descRu: string;
  readonly descEn: string;
}

export const DOWNTIME_ACTIVITY_SPECS: readonly DowntimeActivitySpec[] = [
  {
    slug: 'earn-income',
    ru: 'Заработок',
    en: 'Earn Income',
    skill: 'crafting',
    descRu: 'Использование Ремесла, Выступления или Знания для заработка монет в день.',
    descEn: 'Use Crafting, Performance, or Lore to earn daily income.',
  },
  {
    slug: 'craft',
    ru: 'Создание предмета (Крафт)',
    en: 'Craft',
    skill: 'crafting',
    descRu: 'Изготовление предметов по формуле или без неё с проверкой Ремесла.',
    descEn: 'Craft items with or without a formula via Crafting check.',
  },
  {
    slug: 'subsist',
    ru: 'Пропитание',
    en: 'Subsist',
    skill: 'survival',
    descRu: 'Добыча еды и крова с помощью Выживания или Общества.',
    descEn: 'Forage or find food & shelter via Survival or Society.',
  },
  {
    slug: 'treat-disease',
    ru: 'Лечение болезни',
    en: 'Treat Disease',
    skill: 'medicine',
    descRu: '8 часов ухода; проверка Медицины против КС болезни.',
    descEn: '8 hours of care; Medicine check vs. disease DC.',
  },
  {
    slug: 'retrain',
    ru: 'Переобучение',
    en: 'Retrain',
    skill: 'society',
    descRu: 'Неделя тренировок для замены черты, навыка или классового выбора.',
    descEn: 'A week of training to swap a feat, skill, or class choice.',
  },
];

// ---------------------------------------------------------------------------
// 3. Structured Feat Slot Grid (PF2e Remaster + Variant Rules)
// ---------------------------------------------------------------------------
export interface FeatSlotEntry {
  readonly slotKey: string;
  readonly level: number;
  readonly category: string;
  readonly feat: ItemDocument | null;
  readonly browseFilter: CompendiumBrowserFilter;
}

export interface FeatSlotGroup {
  readonly id: string;
  readonly labelKey: string;
  readonly slots: readonly FeatSlotEntry[];
  readonly overflowFeats: readonly ItemDocument[];
}

export interface FeatSlotOptions {
  readonly level: number;
  readonly classSlug?: string | null;
  readonly ancestrySlug?: string | null;
  readonly freeArchetype?: boolean;
  readonly ancestryParagon?: boolean;
  readonly dualClass?: boolean;
}

function featCategoryOf(item: ItemDocument): string {
  return String(item.system?.['category'] ?? 'general').toLowerCase();
}

function featSlotKeyOf(item: ItemDocument): string | null {
  const pf2e = item.flags?.['pf2e'] as { slotKey?: unknown } | undefined;
  return typeof pf2e?.slotKey === 'string' ? pf2e.slotKey : null;
}

/**
 * Organizes a character's feats into the authentic `foundryvtt/pf2e` level-slot grid
 * (Ancestry, Class, Free Archetype, Skill, General, and Class Features / Bonus), attaching
 * a pre-configured 6-tab Compendium Browser deep-link filter to every empty slot!
 */
export function buildFeatSlotGroups(
  allFeats: readonly ItemDocument[],
  opts: FeatSlotOptions,
): readonly FeatSlotGroup[] {
  const maxLv = Math.max(1, Math.min(20, opts.level));
  const isSkillHeavyClass = opts.classSlug === 'rogue' || opts.classSlug === 'investigator';
  const assignedIds = new Set<string>();

  const claimFeat = (
    slotKey: string,
    allowedCategories: readonly string[],
    slotLevel: number,
  ): ItemDocument | null => {
    // 1. Exact slotKey match (when dropped directly onto this slot)
    const exact = allFeats.find(
      (f) => !assignedIds.has(f.id) && featSlotKeyOf(f) === slotKey,
    );
    if (exact) {
      assignedIds.add(exact.id);
      return exact;
    }
    // 2. Category match with feat level <= slotLevel (preferring highest matching level)
    const candidates = allFeats
      .filter(
        (f) =>
          !assignedIds.has(f.id) &&
          !featSlotKeyOf(f) &&
          allowedCategories.includes(featCategoryOf(f)) &&
          Number(f.system?.['level'] ?? 1) <= slotLevel,
      )
      .sort((a, b) => Number(a.system?.['level'] ?? 1) - Number(b.system?.['level'] ?? 1));
    const pick = candidates[0] ?? null;
    if (pick) assignedIds.add(pick.id);
    return pick;
  };

  const makeSlot = (
    groupId: string,
    lv: number,
    featCat: string,
    allowed: readonly string[],
    traits?: readonly string[],
    suffix = '',
  ): FeatSlotEntry => {
    const slotKey = `${groupId}-${lv}${suffix}`;
    return {
      slotKey,
      level: lv,
      category: featCat,
      feat: claimFeat(slotKey, allowed, lv),
      browseFilter: {
        tab: 'feats',
        filters: {
          featCategory: featCat,
          maxLevel: lv,
          ...(traits && traits.length > 0 ? { traits } : {}),
        },
      },
    };
  };

  const groups: FeatSlotGroup[] = [];

  // 1. Ancestry Feats (1, 5, 9, 13, 17 + Ancestry Paragon: extra 1, 3, 7, 11, 15, 19)
  const ancestryLevels = opts.ancestryParagon
    ? [1, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]
    : [1, 5, 9, 13, 17];
  const ancTraits = opts.ancestrySlug ? [opts.ancestrySlug] : undefined;
  groups.push({
    id: 'ancestry',
    labelKey: 'pf2e.character.featGroups.ancestry',
    slots: ancestryLevels
      .filter((lv) => lv <= maxLv)
      .map((lv, idx) => makeSlot('ancestry', lv, 'ancestry', ['ancestry'], ancTraits, `-${idx}`)),
    overflowFeats: [],
  });

  // 2. Class Feats (1, 2, 4, 6..20; Dual Class doubles even levels + lv 1)
  const classLevels: number[] = [1];
  for (let lv = 2; lv <= 20; lv += 2) classLevels.push(lv);
  const fullClassLevels = opts.dualClass
    ? classLevels.flatMap((lv) => [lv, lv])
    : classLevels;
  const clsTraits = opts.classSlug ? [opts.classSlug] : undefined;
  groups.push({
    id: 'class',
    labelKey: 'pf2e.character.featGroups.class',
    slots: fullClassLevels
      .filter((lv) => lv <= maxLv)
      .map((lv, idx) =>
        makeSlot('class', lv, 'class', ['class', 'archetype'], clsTraits, `-${idx}`),
      ),
    overflowFeats: [],
  });

  // 2b. Free Archetype (when variant rule enabled: 2, 4, 6..20)
  if (opts.freeArchetype) {
    const faLevels: number[] = [];
    for (let lv = 2; lv <= maxLv; lv += 2) faLevels.push(lv);
    groups.push({
      id: 'archetype',
      labelKey: 'pf2e.character.featGroups.archetype',
      slots: faLevels.map((lv) =>
        makeSlot('archetype', lv, 'archetype', ['archetype', 'class'], ['archetype']),
      ),
      overflowFeats: [],
    });
  }

  // 3. Skill Feats (2, 4, 6..20 — or every level 1..20 for Rogue/Investigator)
  const skillLevels: number[] = [];
  if (isSkillHeavyClass) {
    for (let lv = 1; lv <= maxLv; lv++) skillLevels.push(lv);
  } else {
    for (let lv = 2; lv <= maxLv; lv += 2) skillLevels.push(lv);
  }
  groups.push({
    id: 'skill',
    labelKey: 'pf2e.character.featGroups.skill',
    slots: skillLevels.map((lv) => makeSlot('skill', lv, 'skill', ['skill'])),
    overflowFeats: [],
  });

  // 4. General Feats (3, 7, 11, 15, 19)
  const generalLevels = [3, 7, 11, 15, 19].filter((lv) => lv <= maxLv);
  groups.push({
    id: 'general',
    labelKey: 'pf2e.character.featGroups.general',
    slots: generalLevels.map((lv) => makeSlot('general', lv, 'general', ['general', 'skill'])),
    overflowFeats: [],
  });

  // 5. Class / Ancestry Features & Bonus / Unassigned Feats
  const overflowFeats = allFeats.filter((f) => !assignedIds.has(f.id));
  groups.push({
    id: 'features',
    labelKey: 'pf2e.character.featGroups.features',
    slots: [],
    overflowFeats,
  });

  return groups;
}

// ---------------------------------------------------------------------------
// 4. PF2e Remaster Crafting Cost & Time Calculator
// ---------------------------------------------------------------------------
// Daily Earned Income / Crafting discount per day in copper pieces by character level & TEML rank
// (Player Core Table 4-2, levels 0..20, columns: Trained / Expert / Master / Legendary)
const DAILY_INCOME_CP: ReadonlyArray<readonly [number, number, number, number]> = [
  [5, 5, 5, 5], // lv 0
  [20, 20, 20, 20], // lv 1
  [30, 30, 30, 30], // lv 2
  [50, 50, 50, 50], // lv 3
  [70, 80, 80, 80], // lv 4
  [90, 100, 100, 100], // lv 5
  [150, 200, 200, 200], // lv 6
  [200, 250, 250, 250], // lv 7
  [250, 300, 300, 300], // lv 8
  [300, 400, 400, 400], // lv 9
  [400, 500, 600, 600], // lv 10
  [500, 600, 800, 800], // lv 11
  [600, 800, 1000, 1000], // lv 12
  [700, 1000, 1500, 1500], // lv 13
  [800, 1500, 2000, 2000], // lv 14
  [1000, 2000, 2800, 2800], // lv 15
  [1300, 2500, 3600, 4000], // lv 16
  [1500, 3000, 4500, 5500], // lv 17
  [2000, 4500, 7000, 9000], // lv 18
  [3000, 6000, 10000, 13000], // lv 19
  [4000, 7500, 15000, 20000], // lv 20
];

export interface CraftBatchEstimate {
  readonly dc: number;
  readonly totalPriceCp: number;
  readonly materialsCp: number;
  readonly remainingCp: number;
  readonly setupDays: number;
  readonly dailyDiscountCp: number;
  readonly daysForFreeRemainder: number;
}

export function calculateCraftBatch(input: {
  itemLevel: number;
  unitPriceCp: number;
  batchSize: number;
  hasFormula: boolean;
  characterLevel: number;
  craftingRank: ProficiencyRank;
}): CraftBatchEstimate {
  const qty = Math.max(1, Math.trunc(input.batchSize));
  const totalPriceCp = Math.max(0, Math.trunc(input.unitPriceCp)) * qty;
  const materialsCp = Math.ceil(totalPriceCp / 2);
  const remainingCp = Math.max(0, totalPriceCp - materialsCp);
  const setupDays = input.hasFormula ? 1 : 2;
  const lvIdx = Math.max(0, Math.min(20, Math.trunc(input.characterLevel)));
  const rankCol = Math.max(0, Math.min(3, Math.max(1, input.craftingRank) - 1));
  const dailyDiscountCp = input.craftingRank >= 1 ? DAILY_INCOME_CP[lvIdx]![rankCol]! : 0;
  const daysForFreeRemainder =
    dailyDiscountCp > 0 ? Math.ceil(remainingCp / dailyDiscountCp) : 0;

  return {
    dc: calculateLevelBasedDC(Math.max(0, Math.trunc(input.itemLevel))),
    totalPriceCp,
    materialsCp,
    remainingCp,
    setupDays,
    dailyDiscountCp,
    daysForFreeRemainder,
  };
}
