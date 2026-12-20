import {
  calculateProficiencyBonus,
  type AttributeSlug,
  type ProficiencyRank,
} from '../constants/index.js';
import type { ClassSystemData } from '../schemas/index.js';

/**
 * All 9 Official PF2e Remaster / GM Core / War of Immortals Variant Rules:
 * 1. Free Archetype
 * 2. Automatic Bonus Progression (ABP — complete with Skill Potency & Level 17 Apex)
 * 3. Proficiency Without Level (PWL)
 * 4. Gradual Ability Boosts
 * 5. Stamina (SP + HP split, Resolve Points, Take a Breather, Steel Your Resolve)
 * 6. Dual Class (merged proficiencies, max HP, dual class feat slots)
 * 7. Ancestry Paragon (bonus ancestry feat at lv 1 + every odd level)
 * 8. Mythic (War of Immortals: Mythic Points, Mythic Proficiency 10 + level, Calling)
 * 9. Relics (Minor / Major / Grand relic gift progression by level)
 */

export interface Pf2eVariantRuleFlags {
  readonly freeArchetype?: boolean;
  readonly automaticBonusProgression?: boolean;
  readonly proficiencyWithoutLevel?: boolean;
  readonly gradualAbilityBoosts?: boolean;
  readonly stamina?: boolean;
  readonly dualClass?: boolean;
  readonly ancestryParagon?: boolean;
  readonly mythic?: boolean;
  readonly relics?: boolean;
}

// ---------------------------------------------------------------------------
// 1, 4, 6, 7. Progression Slots (Free Archetype, Ancestry Paragon, Dual Class, Gradual Boosts)
// ---------------------------------------------------------------------------
export interface LevelProgressionSlots {
  readonly level: number;
  readonly ancestryFeats: number;
  readonly classFeats: number;
  readonly archetypeFeats: number;
  readonly skillFeats: number;
  readonly generalFeats: number;
  readonly attributeBoostsAtLevel: number;
  readonly cumulativeAttributeBoosts: number;
}

/**
 * Computes exact feat and attribute boost slots earned at `level` (1..20) under any combination
 * of `Free Archetype`, `Ancestry Paragon`, `Dual Class`, and `Gradual Ability Boosts`.
 */
export function calculateProgressionSlotsForLevel(
  level: number,
  variants: Pf2eVariantRuleFlags = {},
): LevelProgressionSlots {
  const lv = Math.max(1, Math.min(20, Math.trunc(level)));

  // Standard Ancestry Feats: 1, 5, 9, 13, 17. Ancestry Paragon: 2 at lv 1, then 1 at every odd level (3,5,7..19)!
  const ancestryFeats = variants.ancestryParagon
    ? lv === 1
      ? 2
      : lv % 2 === 1
        ? 1
        : 0
    : lv === 1 || (lv >= 5 && (lv - 1) % 4 === 0)
      ? 1
      : 0;

  // Standard Class Feats: even levels (2, 4, ..., 20) + level 1 for martial classes (we count 1 at even levels; dual class doubles it)
  const baseClassFeats = lv % 2 === 0 ? 1 : 0;
  const classFeats = variants.dualClass ? baseClassFeats * 2 : baseClassFeats;

  // Free Archetype: +1 Archetype feat at every even level (2, 4, ..., 20)
  const archetypeFeats = variants.freeArchetype && lv % 2 === 0 ? 1 : 0;

  // Skill Feats: every even level (2, 4, ..., 20)
  const skillFeats = lv % 2 === 0 ? 1 : 0;

  // General Feats: 3, 7, 11, 15, 19
  const generalFeats = lv >= 3 && (lv - 3) % 4 === 0 ? 1 : 0;

  // Gradual Ability Boosts: 1 boost at levels [2,3,4,5], [7,8,9,10], [12,13,14,15], [17,18,19,20]
  // Standard: 4 boosts at levels 5, 10, 15, 20
  let attributeBoostsAtLevel = 0;
  let cumulativeAttributeBoosts = 0;
  for (let i = 1; i <= lv; i++) {
    let earned = 0;
    if (variants.gradualAbilityBoosts) {
      const mod5 = i % 5;
      // Levels 2,3,4,5 (mod5 = 2,3,4,0), skipping 1, 6, 11, 16!
      if (i >= 2 && mod5 !== 1) earned = 1;
    } else {
      if (i % 5 === 0) earned = 4;
    }
    cumulativeAttributeBoosts += earned;
    if (i === lv) attributeBoostsAtLevel = earned;
  }

  return {
    level: lv,
    ancestryFeats,
    classFeats,
    archetypeFeats,
    skillFeats,
    generalFeats,
    attributeBoostsAtLevel,
    cumulativeAttributeBoosts,
  };
}

// ---------------------------------------------------------------------------
// 2. Full Automatic Bonus Progression (GM Core Table incl. Skill Potency & Apex)
// ---------------------------------------------------------------------------
export interface FullAbpProfile {
  readonly level: number;
  readonly attackPotency: number;
  readonly weaponDice: number;
  readonly defensePotency: number;
  readonly savingThrows: number;
  readonly perception: number;
  readonly skillPotencySlots: readonly { readonly bonus: 1 | 2 | 3; readonly count: number }[];
  readonly hasApexBonus: boolean;
}

export function calculateFullAbpProfile(level: number): FullAbpProfile {
  const lv = Math.max(1, Math.min(20, Math.trunc(level)));
  const attackPotency = lv >= 16 ? 3 : lv >= 10 ? 2 : lv >= 2 ? 1 : 0;
  const weaponDice = lv >= 19 ? 4 : lv >= 12 ? 3 : lv >= 4 ? 2 : 1;
  const defensePotency = lv >= 18 ? 3 : lv >= 11 ? 2 : lv >= 5 ? 1 : 0;
  const savingThrows = lv >= 20 ? 3 : lv >= 14 ? 2 : lv >= 8 ? 1 : 0;
  const perception = lv >= 19 ? 3 : lv >= 13 ? 2 : lv >= 7 ? 1 : 0;

  // GM Core Skill Potency Progression
  const skillPotencySlots: Array<{ bonus: 1 | 2 | 3; count: number }> = [];
  if (lv >= 20) {
    skillPotencySlots.push({ bonus: 3, count: 2 }, { bonus: 2, count: 2 }, { bonus: 1, count: 1 });
  } else if (lv >= 17) {
    skillPotencySlots.push({ bonus: 3, count: 1 }, { bonus: 2, count: 2 }, { bonus: 1, count: 2 });
  } else if (lv >= 15) {
    skillPotencySlots.push({ bonus: 2, count: 2 }, { bonus: 1, count: 2 });
  } else if (lv >= 13) {
    skillPotencySlots.push({ bonus: 2, count: 2 }, { bonus: 1, count: 1 });
  } else if (lv >= 9) {
    skillPotencySlots.push({ bonus: 2, count: 1 }, { bonus: 1, count: 1 });
  } else if (lv >= 6) {
    skillPotencySlots.push({ bonus: 1, count: 2 });
  } else if (lv >= 3) {
    skillPotencySlots.push({ bonus: 1, count: 1 });
  }

  return {
    level: lv,
    attackPotency,
    weaponDice,
    defensePotency,
    savingThrows,
    perception,
    skillPotencySlots,
    hasApexBonus: lv >= 17,
  };
}

// ---------------------------------------------------------------------------
// 5. Stamina Variant Rule (GM Core)
// ---------------------------------------------------------------------------
export interface StaminaPools {
  readonly maxHp: number;
  readonly maxSp: number;
  readonly maxResolve: number;
}

export interface StaminaVitals {
  readonly hp: number;
  readonly maxHp: number;
  readonly sp: number;
  readonly maxSp: number;
  readonly tempHp: number;
  readonly resolvePoints: number;
  readonly maxResolve: number;
}

export function calculateStaminaPools(input: {
  ancestryHp: number;
  classHp: number;
  conMod: number;
  keyAttributeMod: number;
  level: number;
  flatHpBonus?: number;
}): StaminaPools {
  const lv = Math.max(1, Math.trunc(input.level));
  const halfClass = Math.floor(input.classHp / 2);
  const maxHp = Math.max(1, input.ancestryHp + halfClass * lv + (input.flatHpBonus ?? 0));
  const maxSp = Math.max(0, (halfClass + input.conMod) * lv);
  const maxResolve = Math.max(1, input.keyAttributeMod);
  return { maxHp, maxSp, maxResolve };
}

/** Stamina damage pipeline: TempHP -> Stamina Points (SP) -> Hit Points (HP). */
export function applyDamageWithStamina(
  vitals: StaminaVitals,
  damage: number,
): { updated: StaminaVitals; tempLost: number; spLost: number; hpLost: number } {
  let rem = Math.max(0, Math.trunc(damage));
  const tempLost = Math.min(vitals.tempHp, rem);
  rem -= tempLost;
  const spLost = Math.min(vitals.sp, rem);
  rem -= spLost;
  const hpLost = Math.min(vitals.hp, rem);

  return {
    updated: {
      ...vitals,
      tempHp: vitals.tempHp - tempLost,
      sp: vitals.sp - spLost,
      hp: vitals.hp - hpLost,
    },
    tempLost,
    spLost,
    hpLost,
  };
}

/** Take a Breather (10 minutes): spend 1 Resolve Point to restore ALL Stamina Points! */
export function takeABreather(vitals: StaminaVitals): {
  ok: boolean;
  error?: string;
  updated: StaminaVitals;
  spRestored: number;
} {
  if (vitals.resolvePoints < 1) {
    return {
      ok: false,
      error: 'Недостаточно Очков решимости (Resolve Points).',
      updated: vitals,
      spRestored: 0,
    };
  }
  const spRestored = Math.max(0, vitals.maxSp - vitals.sp);
  return {
    ok: true,
    updated: {
      ...vitals,
      sp: vitals.maxSp,
      resolvePoints: vitals.resolvePoints - 1,
    },
    spRestored,
  };
}

/** Steel Your Resolve (1 action): spend 1 Resolve Point to restore half max SP in combat! */
export function steelYourResolve(vitals: StaminaVitals): {
  ok: boolean;
  error?: string;
  updated: StaminaVitals;
  spRestored: number;
} {
  if (vitals.resolvePoints < 1) {
    return {
      ok: false,
      error: 'Недостаточно Очков решимости (Resolve Points).',
      updated: vitals,
      spRestored: 0,
    };
  }
  const gain = Math.floor(vitals.maxSp / 2);
  const nextSp = Math.min(vitals.maxSp, vitals.sp + gain);
  return {
    ok: true,
    updated: {
      ...vitals,
      sp: nextSp,
      resolvePoints: vitals.resolvePoints - 1,
    },
    spRestored: nextSp - vitals.sp,
  };
}

// ---------------------------------------------------------------------------
// 6. Dual Class Merging (GM Core)
// ---------------------------------------------------------------------------
export interface MergedDualClassProfile {
  readonly hp: number;
  readonly keyAbilityOptions: readonly AttributeSlug[];
  readonly perception: ProficiencyRank;
  readonly savingThrows: {
    readonly fortitude: ProficiencyRank;
    readonly reflex: ProficiencyRank;
    readonly will: ProficiencyRank;
  };
  readonly attacks: {
    readonly simple: ProficiencyRank;
    readonly martial: ProficiencyRank;
    readonly advanced: ProficiencyRank;
    readonly unarmed: ProficiencyRank;
  };
  readonly defenses: {
    readonly unarmored: ProficiencyRank;
    readonly light: ProficiencyRank;
    readonly medium: ProficiencyRank;
    readonly heavy: ProficiencyRank;
  };
  readonly classDC: ProficiencyRank;
  readonly trainedSkillsAdditional: number;
}

export function mergeDualClassProfiles(
  classA: ClassSystemData,
  classB: ClassSystemData,
): MergedDualClassProfile {
  const maxRank = (a: ProficiencyRank, b: ProficiencyRank): ProficiencyRank =>
    Math.max(a, b) as ProficiencyRank;

  return {
    hp: Math.max(classA.hp, classB.hp),
    keyAbilityOptions: Array.from(
      new Set([...classA.keyAbilityOptions, ...classB.keyAbilityOptions]),
    ),
    perception: maxRank(classA.perception, classB.perception),
    savingThrows: {
      fortitude: maxRank(classA.savingThrows.fortitude, classB.savingThrows.fortitude),
      reflex: maxRank(classA.savingThrows.reflex, classB.savingThrows.reflex),
      will: maxRank(classA.savingThrows.will, classB.savingThrows.will),
    },
    attacks: {
      simple: maxRank(classA.attacks.simple, classB.attacks.simple),
      martial: maxRank(classA.attacks.martial, classB.attacks.martial),
      advanced: maxRank(classA.attacks.advanced, classB.attacks.advanced),
      unarmed: maxRank(classA.attacks.unarmed, classB.attacks.unarmed),
    },
    defenses: {
      unarmored: maxRank(classA.defenses.unarmored, classB.defenses.unarmored),
      light: maxRank(classA.defenses.light, classB.defenses.light),
      medium: maxRank(classA.defenses.medium, classB.defenses.medium),
      heavy: maxRank(classA.defenses.heavy, classB.defenses.heavy),
    },
    classDC: maxRank(classA.classDC, classB.classDC),
    trainedSkillsAdditional: Math.max(
      classA.trainedSkillsAdditional,
      classB.trainedSkillsAdditional,
    ),
  };
}

// ---------------------------------------------------------------------------
// 8. Mythic Variant Rule (War of Immortals)
// ---------------------------------------------------------------------------
export interface MythicState {
  readonly calling: string;
  readonly mythicPoints: number;
  readonly maxMythicPoints: number;
}

export function createMythicState(calling: string): MythicState {
  return { calling, mythicPoints: 3, maxMythicPoints: 3 };
}

/**
 * Spends 1 Mythic Point to use Mythic Proficiency (`10 + level`, or `10` under PWL) on a check!
 */
export function spendMythicPointForProficiency(
  state: MythicState,
  level: number,
  options: { proficiencyWithoutLevel?: boolean } = {},
): { ok: boolean; error?: string; updated: MythicState; mythicProficiencyBonus: number } {
  if (state.mythicPoints < 1) {
    return {
      ok: false,
      error: 'Недостаточно Мифических очков (Mythic Points).',
      updated: state,
      mythicProficiencyBonus: 0,
    };
  }
  const mythicProficiencyBonus = calculateProficiencyBonus(level, 4, {
    mythic: true,
    proficiencyWithoutLevel: options.proficiencyWithoutLevel,
  });
  return {
    ok: true,
    updated: { ...state, mythicPoints: state.mythicPoints - 1 },
    mythicProficiencyBonus,
  };
}

export function recoverMythicPoints(state: MythicState, amount = 1): MythicState {
  return {
    ...state,
    mythicPoints: Math.min(
      state.maxMythicPoints,
      state.mythicPoints + Math.max(1, Math.trunc(amount)),
    ),
  };
}

// ---------------------------------------------------------------------------
// 9. Relics Variant Rule (GM Core Relic Gifts Progression)
// ---------------------------------------------------------------------------
export type RelicGiftTier = 'minor' | 'major' | 'grand';

export interface RelicGiftAllowance {
  readonly minor: number;
  readonly major: number;
  readonly grand: number;
  readonly total: number;
}

export function getRelicGiftAllowanceForLevel(level: number): RelicGiftAllowance {
  const lv = Math.max(1, Math.min(20, Math.trunc(level)));
  const minor = lv >= 5 ? 2 : 1;
  const major = lv >= 13 ? 2 : lv >= 9 ? 1 : 0;
  const grand = lv >= 17 ? 1 : 0;
  return { minor, major, grand, total: minor + major + grand };
}

export function validateRelicGifts(
  level: number,
  gifts: readonly {
    readonly name: string;
    readonly tier: RelicGiftTier;
    readonly aspect: string;
  }[],
): { valid: boolean; errors: readonly string[]; allowance: RelicGiftAllowance } {
  const allowance = getRelicGiftAllowanceForLevel(level);
  const counts = { minor: 0, major: 0, grand: 0 };
  for (const g of gifts) counts[g.tier] += 1;

  const errors: string[] = [];
  if (counts.minor > allowance.minor) {
    errors.push(`Превышен лимит малых даров реликвии (${counts.minor} / ${allowance.minor}).`);
  }
  if (counts.major > allowance.major) {
    errors.push(`Превышен лимит больших даров реликвии (${counts.major} / ${allowance.major}).`);
  }
  if (counts.grand > allowance.grand) {
    errors.push(`Превышен лимит великих даров реликвии (${counts.grand} / ${allowance.grand}).`);
  }
  return { valid: errors.length === 0, errors, allowance };
}
