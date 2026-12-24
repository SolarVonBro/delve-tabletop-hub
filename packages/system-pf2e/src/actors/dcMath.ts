import {
  RARITY_DC_ADJUSTMENTS,
  type AttributeSlug,
  type ProficiencyRank,
  type Rarity,
} from '../constants/index.js';

/**
 * PF2e Remaster DC Tables, Attribute Boost Math & Automatic Bonus Progression (ABP) Tables.
 */

/** Exact PF2e Remaster GM Core Level-Based DC Table (levels -1 through 25). */
export const LEVEL_BASED_DC_TABLE: Readonly<Record<number, number>> = {
  [-1]: 13,
  0: 14,
  1: 15,
  2: 16,
  3: 18,
  4: 19,
  5: 20,
  6: 22,
  7: 23,
  8: 24,
  9: 26,
  10: 27,
  11: 28,
  12: 30,
  13: 31,
  14: 32,
  15: 34,
  16: 35,
  17: 36,
  18: 38,
  19: 39,
  20: 40,
  21: 42,
  22: 44,
  23: 46,
  24: 48,
  25: 50,
};

/** Exact PF2e Remaster Simple DC Table by Proficiency Rank. */
export const SIMPLE_DC_TABLE: Readonly<Record<ProficiencyRank, number>> = {
  0: 10,
  1: 15,
  2: 20,
  3: 30,
  4: 40,
};

export function calculateLevelBasedDC(
  level: number,
  options: { proficiencyWithoutLevel?: boolean } = {},
): number {
  const lv = Math.trunc(level);
  let dc: number;
  if (Object.prototype.hasOwnProperty.call(LEVEL_BASED_DC_TABLE, lv)) {
    dc = LEVEL_BASED_DC_TABLE[lv]!;
  } else if (lv < -1) {
    dc = Math.max(10, 13 + (lv + 1));
  } else {
    dc = 50 + (lv - 25) * 2;
  }

  // A level of -1 is a creature level and gives nothing back
  return options.proficiencyWithoutLevel ? dc - Math.max(lv, 0) : dc;
}

export function calculateSimpleDC(
  rank: ProficiencyRank,
  options: { proficiencyWithoutLevel?: boolean } = {},
): number {
  return options.proficiencyWithoutLevel ? 10 + 5 * rank : SIMPLE_DC_TABLE[rank];
}

export function calculateRecallKnowledgeDC(
  level: number,
  rarity: Rarity = 'common',
  options: { proficiencyWithoutLevel?: boolean } = {},
): number {
  return calculateLevelBasedDC(level, options) + RARITY_DC_ADJUSTMENTS[rarity];
}

/** Converts a legacy 1..30 attribute score to a PF2e Remaster attribute modifier. */
export function legacyScoreToModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export interface AttributeBoostResult {
  readonly modifiers: Record<AttributeSlug, number>;
  readonly partialBoosts: Record<AttributeSlug, boolean>;
}

/**
 * Exact PF2e Remaster Attribute Boost math:
 * - Starting from base (default 0): each flaw subtracts 1; each boost adds +1 up to +4.
 * - At +4 or higher, a boost first marks a partial boost; a second boost completes it (+1).
 */
export function applyAttributeBoosts(
  boosts: readonly AttributeSlug[],
  flaws: readonly AttributeSlug[] = [],
  base: Partial<Record<AttributeSlug, number>> = {},
): AttributeBoostResult {
  const modifiers: Record<AttributeSlug, number> = {
    str: base.str ?? 0,
    dex: base.dex ?? 0,
    con: base.con ?? 0,
    int: base.int ?? 0,
    wis: base.wis ?? 0,
    cha: base.cha ?? 0,
  };
  const partialBoosts: Record<AttributeSlug, boolean> = {
    str: false,
    dex: false,
    con: false,
    int: false,
    wis: false,
    cha: false,
  };

  for (const flaw of flaws) {
    modifiers[flaw] -= 1;
  }

  for (const boost of boosts) {
    if (modifiers[boost] < 4) {
      modifiers[boost] += 1;
    } else if (!partialBoosts[boost]) {
      partialBoosts[boost] = true;
    } else {
      partialBoosts[boost] = false;
      modifiers[boost] += 1;
    }
  }

  return { modifiers, partialBoosts };
}

export interface AbpBonuses {
  readonly attackPotency: number;
  readonly weaponDice: number;
  readonly defensePotency: number;
  readonly savingThrows: number;
  readonly perception: number;
}

/**
 * Exact PF2e Remaster GM Core Automatic Bonus Progression (ABP) table by character level.
 */
export function calculateAbpBonuses(level: number): AbpBonuses {
  const lv = Math.trunc(level);
  const attackPotency = lv >= 16 ? 3 : lv >= 10 ? 2 : lv >= 2 ? 1 : 0;
  const weaponDice = lv >= 19 ? 4 : lv >= 12 ? 3 : lv >= 4 ? 2 : 1;
  const defensePotency = lv >= 18 ? 3 : lv >= 11 ? 2 : lv >= 5 ? 1 : 0;
  const savingThrows = lv >= 20 ? 3 : lv >= 14 ? 2 : lv >= 8 ? 1 : 0;
  const perception = lv >= 19 ? 3 : lv >= 13 ? 2 : lv >= 7 ? 1 : 0;

  return {
    attackPotency,
    weaponDice,
    defensePotency,
    savingThrows,
    perception,
  };
}
