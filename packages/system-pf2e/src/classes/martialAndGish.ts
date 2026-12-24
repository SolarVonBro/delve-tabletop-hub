import { DiceEngine, type RandomSource } from '@delve/shared';
import {
  calculateProficiencyBonus,
  type DamageType,
  type DegreeOfSuccess,
  type ProficiencyRank,
} from '../constants/index.js';
import { calculateLevelBasedDC } from '../actors/dcMath.js';
import { calculateAutoHeightenedRank } from '../magic/heightening.js';
import { calculateDegreeOfSuccess, type Pf2eModifierInput } from '../rules/modifiers/index.js';

/**
 * PF2e Remaster Class Subsystems (Part 1 — Martial, Alchemical & Kinetic/Hybrid Classes):
 * 1. Kineticist (Kinetic Aura, Overflow, Elements, Impulse Attack/DC, Elemental Blast)
 * 2. Alchemist Remaster (Versatile Vials 2+INT, 10-min recharge, Quick Alchemy, Advanced Alchemy)
 * 3. Summoner (Shared HP Pool + AoE single-higher-damage rule, Act Together, Manifest Eidolon)
 * 4. Magus (Spellstrike charge/recharge, Arcane Cascade stance)
 * 5. Thaumaturge (Exploit Vulnerability: Mortal Weakness / Personal Antithesis, Implement's Empowerment)
 * 6. Barbarian Remaster (Rage without AC penalty, TempHP, Instinct damage, Quick-Tempered)
 * 7. Gunslinger (Reload / Magazine Capacity, Slinger's Reload)
 * 8. Inventor (Overdrive check & Unstable DC 15/17 flat check)
 */

// ---------------------------------------------------------------------------
// 1. KINETICIST
// ---------------------------------------------------------------------------
export const KINETIC_ELEMENTS = ['air', 'earth', 'fire', 'metal', 'water', 'wood'] as const;
export type KineticElement = (typeof KINETIC_ELEMENTS)[number];

export interface KineticistState {
  readonly level: number;
  readonly conMod: number;
  readonly strMod: number;
  readonly impulseProficiency: ProficiencyRank;
  readonly gateAttenuatorBonus: number;
  readonly elements: readonly KineticElement[];
  readonly auraActive: boolean;
}

export interface KineticBlastResult {
  readonly attackModifier: number;
  readonly impulseDC: number;
  readonly impulseRank: number;
  readonly diceCount: number;
  readonly die: 'd6' | 'd8';
  readonly flatDamageBonus: number;
  readonly damageFormula: string;
  readonly damageType: DamageType;
}

const ELEMENT_DEFAULT_BLAST: Record<KineticElement, { die: 'd6' | 'd8'; damageType: DamageType }> =
  {
    air: { die: 'd6', damageType: 'electricity' },
    earth: { die: 'd8', damageType: 'bludgeoning' },
    fire: { die: 'd6', damageType: 'fire' },
    metal: { die: 'd8', damageType: 'slashing' },
    water: { die: 'd8', damageType: 'bludgeoning' },
    wood: { die: 'd8', damageType: 'bludgeoning' },
  };

export function channelElements(state: KineticistState): KineticistState {
  return { ...state, auraActive: true };
}

/** Overflow impulse automatically dismisses the Kinetic Aura! */
export function useKineticImpulse(
  state: KineticistState,
  options: { isOverflow?: boolean } = {},
): { ok: boolean; error?: string; updated: KineticistState; impulseRank: number } {
  if (!state.auraActive) {
    return {
      ok: false,
      error: 'Кинетическая аура не активна (используйте Channel Elements).',
      updated: state,
      impulseRank: calculateAutoHeightenedRank(state.level),
    };
  }
  return {
    ok: true,
    updated: options.isOverflow ? { ...state, auraActive: false } : state,
    impulseRank: calculateAutoHeightenedRank(state.level),
  };
}

export function computeElementalBlast(
  state: KineticistState,
  element: KineticElement,
  options: {
    actions: 1 | 2;
    isMelee?: boolean;
    proficiencyWithoutLevel?: boolean;
    /** Traits of a weapon infusion: `thrown` and `propulsive` bring Strength to a ranged blast. */
    traits?: readonly string[];
  },
): KineticBlastResult {
  const prof = calculateProficiencyBonus(state.level, state.impulseProficiency, {
    proficiencyWithoutLevel: options.proficiencyWithoutLevel,
  });
  const attackModifier = state.conMod + prof + state.gateAttenuatorBonus;
  const impulseDC = 10 + state.conMod + prof;
  const impulseRank = calculateAutoHeightenedRank(state.level);
  // Elemental Blast scales +1 die at levels 5, 9, 13, 17
  const diceCount = 1 + Math.floor((Math.max(1, state.level) - 1) / 4);
  const spec = ELEMENT_DEFAULT_BLAST[element];
  const strength =
    options.isMelee || options.traits?.includes('thrown')
      ? state.strMod
      : options.traits?.includes('propulsive')
        ? state.strMod < 0
          ? state.strMod
          : Math.floor(state.strMod / 2)
        : 0;
  const flatDamageBonus = strength + (options.actions === 2 ? state.conMod : 0);
  const damageFormula =
    flatDamageBonus === 0
      ? `${diceCount}${spec.die}`
      : flatDamageBonus > 0
        ? `${diceCount}${spec.die} + ${flatDamageBonus}`
        : `${diceCount}${spec.die} - ${Math.abs(flatDamageBonus)}`;

  return {
    attackModifier,
    impulseDC,
    impulseRank,
    diceCount,
    die: spec.die,
    flatDamageBonus,
    damageFormula,
    damageType: spec.damageType,
  };
}

// ---------------------------------------------------------------------------
// 2. ALCHEMIST (Remaster Player Core 2: Versatile Vials + Advanced Alchemy)
// ---------------------------------------------------------------------------
export interface AlchemistState {
  readonly level: number;
  readonly intMod: number;
  readonly versatileVials: number;
  readonly maxVersatileVials: number;
  readonly advancedAlchemyRemaining: number;
  readonly maxAdvancedAlchemy: number;
  readonly formulaBook: readonly string[];
}

export function createAlchemistState(
  level: number,
  intMod: number,
  formulaBook: readonly string[] = [],
): AlchemistState {
  const maxVials = Math.max(2, 2 + intMod);
  const maxAdv = Math.max(4, 4 + intMod);
  return {
    level,
    intMod,
    versatileVials: maxVials,
    maxVersatileVials: maxVials,
    advancedAlchemyRemaining: maxAdv,
    maxAdvancedAlchemy: maxAdv,
    formulaBook: [...formulaBook],
  };
}

export function useQuickAlchemy(
  state: AlchemistState,
  formulaSlug: string,
): { ok: boolean; error?: string; updated: AlchemistState; ephemeralItemSlug: string | null } {
  if (state.versatileVials < 1) {
    return {
      ok: false,
      error: 'Нет доступных Универсальных фиалов (Versatile Vials).',
      updated: state,
      ephemeralItemSlug: null,
    };
  }
  return {
    ok: true,
    updated: { ...state, versatileVials: state.versatileVials - 1 },
    ephemeralItemSlug: formulaSlug,
  };
}

/** Remaster Alchemist regenerates 2 Versatile Vials every 10 minutes of exploration! */
export function rechargeVersatileVials(
  state: AlchemistState,
  tenMinuteIntervals = 1,
): AlchemistState {
  const gained = Math.max(1, Math.trunc(tenMinuteIntervals)) * 2;
  return {
    ...state,
    versatileVials: Math.min(state.maxVersatileVials, state.versatileVials + gained),
  };
}

// ---------------------------------------------------------------------------
// 3. SUMMONER (Shared HP Pool + AoE Rule + Act Together)
// ---------------------------------------------------------------------------
export interface SummonerSharedVitals {
  readonly hp: number;
  readonly maxHp: number;
  readonly tempHp: number;
  readonly eidolonManifested: boolean;
}

/**
 * Exact PF2e Summoner Shared HP Rule:
 * - Summoner and Eidolon share ONE HP pool.
 * - If BOTH are caught in the same Area of Effect, only the SINGLE HIGHER damage amount applies!
 */
export function applySummonerDamage(
  vitals: SummonerSharedVitals,
  summonerDamage: number,
  eidolonDamage = 0,
  options: { sameAreaEffect?: boolean } = {},
): { updated: SummonerSharedVitals; appliedDamage: number } {
  const sDmg = Math.max(0, Math.trunc(summonerDamage));
  const eDmg = Math.max(0, Math.trunc(eidolonDamage));
  const appliedDamage = options.sameAreaEffect ? Math.max(sDmg, eDmg) : sDmg + eDmg;

  const tempAbs = Math.min(vitals.tempHp, appliedDamage);
  const nextTemp = vitals.tempHp - tempAbs;
  const nextHp = Math.max(0, vitals.hp - (appliedDamage - tempAbs));

  return {
    updated: { ...vitals, hp: nextHp, tempHp: nextTemp },
    appliedDamage,
  };
}

export function planActTogether(primaryActions: 1 | 2 | 3): {
  ok: boolean;
  summonerOrEidolonActions: number;
  partnerSingleAction: number;
  totalTurnActionsSpent: number;
} {
  // Act Together spends 1/2/3 actions for one partner AND grants 1 single action to the other partner!
  return {
    ok: true,
    summonerOrEidolonActions: primaryActions,
    partnerSingleAction: 1,
    totalTurnActionsSpent: primaryActions,
  };
}

// ---------------------------------------------------------------------------
// 4. MAGUS (Spellstrike + Arcane Cascade)
// ---------------------------------------------------------------------------
export interface MagusState {
  readonly spellstrikeCharged: boolean;
  readonly arcaneCascadeActive: boolean;
  readonly cascadeDamageType: DamageType;
  /** 1 base, 2 with weapon specialization (lv 7), 3 with greater weapon specialization (lv 15). */
  readonly cascadeDamageBonus: 1 | 2 | 3;
}

export function dischargeSpellstrike(state: MagusState): {
  ok: boolean;
  error?: string;
  updated: MagusState;
} {
  if (!state.spellstrikeCharged) {
    return {
      ok: false,
      error: 'Spellstrike разряжен (требуется перезарядка за 1 действие или Conflux-заклинание).',
      updated: state,
    };
  }
  return { ok: true, updated: { ...state, spellstrikeCharged: false } };
}

export function rechargeSpellstrike(state: MagusState): MagusState {
  return { ...state, spellstrikeCharged: true };
}

export function enterArcaneCascade(
  state: MagusState,
  lastSpellDamageType: DamageType,
  level: number,
): MagusState {
  const bonus: 1 | 2 | 3 = level >= 15 ? 3 : level >= 7 ? 2 : 1;
  return {
    ...state,
    arcaneCascadeActive: true,
    cascadeDamageType: lastSpellDamageType,
    cascadeDamageBonus: bonus,
  };
}

// ---------------------------------------------------------------------------
// 5. THAUMATURGE (Exploit Vulnerability + Implement's Empowerment)
// ---------------------------------------------------------------------------
export interface ExploitVulnerabilityResult {
  readonly dc: number;
  readonly naturalDie: number;
  readonly total: number;
  readonly degree: DegreeOfSuccess;
  readonly mode: 'mortal-weakness' | 'personal-antithesis' | 'none';
  readonly weaknessValue: number;
  readonly targetHighestWeaknessType: string | null;
}

export function executeExploitVulnerability(input: {
  thaumaturgeLevel: number;
  esotericLoreMod: number;
  targetLevel: number;
  targetWeaknesses: readonly { readonly type: string; readonly value: number }[];
  preferPersonalAntithesis?: boolean;
  proficiencyWithoutLevel?: boolean;
  rng?: RandomSource;
}): ExploitVulnerabilityResult {
  const dc = calculateLevelBasedDC(input.targetLevel, {
    proficiencyWithoutLevel: input.proficiencyWithoutLevel,
  });
  const engine = new DiceEngine(input.rng);
  const nat = engine.roll('1d20').total;
  const total = nat + input.esotericLoreMod;
  const deg = calculateDegreeOfSuccess(total, dc, nat).degree;

  const personalVal = 2 + Math.floor(Math.max(1, input.thaumaturgeLevel) / 2);
  let bestWeak: { type: string; value: number } | null = null;
  for (const w of input.targetWeaknesses) {
    if (!bestWeak || w.value > bestWeak.value) bestWeak = w;
  }

  if (deg === 'criticalFailure') {
    return {
      dc,
      naturalDie: nat,
      total,
      degree: deg,
      mode: 'none',
      weaknessValue: 0,
      targetHighestWeaknessType: null,
    };
  }

  if (deg === 'failure') {
    // PF2e Thaumaturge: even on Failure, Personal Antithesis applies (unarmed/one-handed strikes)!
    return {
      dc,
      naturalDie: nat,
      total,
      degree: deg,
      mode: 'personal-antithesis',
      weaknessValue: personalVal,
      targetHighestWeaknessType: null,
    };
  }

  // Success / Crit Success: choose Mortal Weakness if target has weakness (and not overridden), else Personal Antithesis
  if (bestWeak && !input.preferPersonalAntithesis && bestWeak.value >= personalVal) {
    return {
      dc,
      naturalDie: nat,
      total,
      degree: deg,
      mode: 'mortal-weakness',
      weaknessValue: bestWeak.value,
      targetHighestWeaknessType: bestWeak.type,
    };
  }

  return {
    dc,
    naturalDie: nat,
    total,
    degree: deg,
    mode: 'personal-antithesis',
    weaknessValue: personalVal,
    targetHighestWeaknessType: bestWeak?.type ?? null,
  };
}

export function getImplementsEmpowermentBonus(weaponDamageDice: number): number {
  return Math.max(1, Math.trunc(weaponDamageDice)) * 2;
}

// ---------------------------------------------------------------------------
// 6. BARBARIAN (Remaster Player Core 2: NO -1 AC penalty in Rage!)
// ---------------------------------------------------------------------------
export interface BarbarianRageState {
  readonly active: boolean;
  readonly tempHpGranted: number;
  readonly damageBonus: number;
  readonly acPenalty: 0; // Remaster Player Core 2 removed the legacy -1 AC penalty!
  readonly modifiers: readonly Pf2eModifierInput[];
}

export function activateBarbarianRage(input: {
  level: number;
  conMod: number;
  instinctDamageBonus?: number;
  isAgileWeapon?: boolean;
}): BarbarianRageState {
  const tempHpGranted = Math.max(1, input.level + input.conMod);
  const rawBonus = input.instinctDamageBonus ?? 2;
  const damageBonus = input.isAgileWeapon ? Math.floor(rawBonus / 2) : rawBonus;

  return {
    active: true,
    tempHpGranted,
    damageBonus,
    acPenalty: 0,
    modifiers: [
      {
        slug: 'barbarian-rage-damage',
        label: 'Ярость (урон)',
        labelRu: 'Ярость (урон)',
        labelEn: 'Rage Damage',
        selector: 'strike-damage',
        type: 'untyped',
        modifier: damageBonus,
        stackable: true,
        predicate: ['item:melee'],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 7. GUNSLINGER (Reload / Capacity / Slinger's Reload)
// ---------------------------------------------------------------------------
export interface GunslingerWeaponReloadState {
  readonly weaponId: string;
  readonly loadedRounds: number;
  readonly capacity: number;
  readonly reloadActions: number;
}

export function fireGunslingerWeapon(state: GunslingerWeaponReloadState): {
  ok: boolean;
  error?: string;
  updated: GunslingerWeaponReloadState;
} {
  if (state.loadedRounds < 1) {
    return { ok: false, error: 'Оружие разряжено (требуется Перезарядка).', updated: state };
  }
  return { ok: true, updated: { ...state, loadedRounds: state.loadedRounds - 1 } };
}

export function slingersReload(state: GunslingerWeaponReloadState): GunslingerWeaponReloadState {
  return { ...state, loadedRounds: Math.min(state.capacity, state.loadedRounds + 1) };
}

// ---------------------------------------------------------------------------
// 8. INVENTOR (Overdrive & Unstable Flat Check)
// ---------------------------------------------------------------------------
export interface OverdriveResult {
  readonly dc: number;
  readonly naturalDie: number;
  readonly total: number;
  readonly degree: DegreeOfSuccess;
  readonly active: boolean;
  readonly bonusDamage: number;
}

export function executeOverdrive(input: {
  level: number;
  intMod: number;
  craftingMod: number;
  proficiencyWithoutLevel?: boolean;
  rng?: RandomSource;
}): OverdriveResult {
  const dc = calculateLevelBasedDC(input.level, {
    proficiencyWithoutLevel: input.proficiencyWithoutLevel,
  });
  const engine = new DiceEngine(input.rng);
  const nat = engine.roll('1d20').total;
  const total = nat + input.craftingMod;
  const deg = calculateDegreeOfSuccess(total, dc, nat).degree;

  if (deg === 'criticalSuccess') {
    return {
      dc,
      naturalDie: nat,
      total,
      degree: deg,
      active: true,
      bonusDamage: Math.max(1, input.intMod),
    };
  }
  if (deg === 'success') {
    return {
      dc,
      naturalDie: nat,
      total,
      degree: deg,
      active: true,
      bonusDamage: Math.max(1, Math.floor(input.intMod / 2)),
    };
  }
  return { dc, naturalDie: nat, total, degree: deg, active: false, bonusDamage: 0 };
}

export function rollUnstableCheck(options: { dc?: number; rng?: RandomSource } = {}): {
  dc: number;
  rolled: number;
  passed: boolean;
  unstableLockedUntilRepair: boolean;
} {
  // Remaster Guns & Gears errata lowered Unstable flat check DC from 17 to 15!
  const dc = options.dc ?? 15;
  const engine = new DiceEngine(options.rng);
  const rolled = engine.roll('1d20').total;
  const passed = rolled >= dc;
  return { dc, rolled, passed, unstableLockedUntilRepair: !passed };
}
