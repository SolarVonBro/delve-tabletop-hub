import { DiceEngine, type RandomSource } from '@delve/shared';
import type { DegreeOfSuccess } from '../constants/index.js';
import { calculateLevelBasedDC } from '../actors/dcMath.js';
import { calculateDegreeOfSuccess, type Pf2eModifierInput } from '../rules/modifiers/index.js';

/**
 * PF2e Remaster Class Subsystems (Part 2 — Casters, Divine, Occult & War of Immortals Classes):
 * 9.  Oracle (Remaster Cursebound 0..4 progression + Refocus reduction)
 * 10. Psychic (Amp + Unleash Psyche 2-round damage surge -> Stupefied 1)
 * 11. Bard (Compositions: Courageous Anthem, Dirge of Doom, Lingering Composition)
 * 12. Champion Remaster (Champion's Aura 15 ft + Reaction damage reduction `2 + level`)
 * 13. Cleric Remaster (Divine Font 4/5/6 slots independent of CHA + Sanctification)
 * 14. Witch Remaster (Familiar bonus abilities + 1/round Hex + Patron effect)
 * 15. Animist (War of Immortals: Apparitions 2..4, Primary Apparition Attunement, Vessel Spells)
 * 16. Exemplar (War of Immortals: 3 Ikons, Divine Spark, Shift Immanence & Transcendence)
 */

// ---------------------------------------------------------------------------
// 9. ORACLE (Remaster Player Core 2: Cursebound 0..4)
// ---------------------------------------------------------------------------
export interface OracleCurseboundState {
  readonly mystery: string;
  readonly level: number;
  readonly cursebound: number;
  readonly maxCursebound: 2 | 3 | 4;
}

export function getMaxCursebound(level: number): 2 | 3 | 4 {
  if (level >= 17) return 4;
  if (level >= 11) return 3;
  return 2;
}

export function createOracleState(mystery: string, level: number): OracleCurseboundState {
  return {
    mystery,
    level,
    cursebound: 0,
    maxCursebound: getMaxCursebound(level),
  };
}

export function useCurseboundAbility(
  state: OracleCurseboundState,
  increase = 1,
): { ok: boolean; error?: string; updated: OracleCurseboundState } {
  const next = state.cursebound + Math.max(1, Math.trunc(increase));
  if (next > state.maxCursebound) {
    return {
      ok: false,
      error: `Нельзя превысить максимум Cursebound (${state.maxCursebound}).`,
      updated: state,
    };
  }
  return { ok: true, updated: { ...state, cursebound: next } };
}

export function refocusOracleCurse(state: OracleCurseboundState): OracleCurseboundState {
  return { ...state, cursebound: Math.max(0, state.cursebound - 1) };
}

// ---------------------------------------------------------------------------
// 10. PSYCHIC (Unleash Psyche + Amp)
// ---------------------------------------------------------------------------
export interface PsychicState {
  readonly phase: 'normal' | 'unleashed' | 'stupefied';
  readonly roundsRemaining: number;
}

export function unleashPsyche(): PsychicState {
  return { phase: 'unleashed', roundsRemaining: 2 };
}

export function getUnleashPsycheSpellDamageBonus(state: PsychicState, spellRank: number): number {
  if (state.phase !== 'unleashed') return 0;
  return Math.max(1, Math.trunc(spellRank)) * 2;
}

/** Advances Psychic Unleash Psyche timer by 1 round: 2 rounds Unleashed -> 2 rounds Stupefied 1 -> Normal! */
export function advancePsychicRound(state: PsychicState): PsychicState {
  if (state.phase === 'normal') return state;
  const rem = state.roundsRemaining - 1;
  if (rem > 0) return { ...state, roundsRemaining: rem };
  if (state.phase === 'unleashed') {
    return { phase: 'stupefied', roundsRemaining: 2 };
  }
  return { phase: 'normal', roundsRemaining: 0 };
}

// ---------------------------------------------------------------------------
// 11. BARD (Compositions & Lingering Composition)
// ---------------------------------------------------------------------------
export type BardCompositionSlug = 'courageous-anthem' | 'dirge-of-doom' | 'rallying-anthem';

export function getCompositionModifiers(slug: BardCompositionSlug): Pf2eModifierInput[] {
  if (slug === 'courageous-anthem') {
    return [
      {
        slug: 'courageous-anthem-attack',
        label: 'Гимн отваги',
        labelRu: 'Гимн отваги',
        labelEn: 'Courageous Anthem',
        selector: 'attack-roll',
        type: 'status',
        modifier: 1,
      },
      {
        slug: 'courageous-anthem-damage',
        label: 'Гимн отваги',
        labelRu: 'Гимн отваги',
        labelEn: 'Courageous Anthem',
        selector: 'damage',
        type: 'status',
        modifier: 1,
      },
      {
        slug: 'courageous-anthem-fear',
        label: 'Гимн отваги (против страха)',
        labelRu: 'Гимн отваги (против страха)',
        labelEn: 'Courageous Anthem (vs Fear)',
        selector: 'saving-throw',
        type: 'status',
        modifier: 1,
        predicate: ['origin:trait:fear'],
      },
    ];
  }
  if (slug === 'rallying-anthem') {
    return [
      {
        slug: 'rallying-anthem-ac',
        label: 'Сплочающий гимн',
        labelRu: 'Сплочающий гимн',
        labelEn: 'Rallying Anthem',
        selector: 'ac',
        type: 'status',
        modifier: 1,
      },
      {
        slug: 'rallying-anthem-saves',
        label: 'Сплочающий гимн',
        labelRu: 'Сплочающий гимн',
        labelEn: 'Rallying Anthem',
        selector: 'saving-throw',
        type: 'status',
        modifier: 1,
      },
    ];
  }
  return [];
}

/**
 * Lingering Composition: Performance check vs standard DC of highest-level target.
 * - Critical Success: lasts 4 rounds (spends 1 Focus Point)
 * - Success: lasts 3 rounds (spends 1 Focus Point)
 * - Failure / Crit Failure: lasts 1 round (Focus Point is NOT spent!)
 */
export function rollLingeringComposition(input: {
  performanceMod: number;
  highestTargetLevel: number;
  proficiencyWithoutLevel?: boolean;
  rng?: RandomSource;
}): {
  dc: number;
  naturalDie: number;
  total: number;
  degree: DegreeOfSuccess;
  durationRounds: 1 | 3 | 4;
  focusPointSpent: boolean;
} {
  const dc = calculateLevelBasedDC(input.highestTargetLevel, {
    proficiencyWithoutLevel: input.proficiencyWithoutLevel,
  });
  const engine = new DiceEngine(input.rng);
  const nat = engine.roll('1d20').total;
  const total = nat + input.performanceMod;
  const deg = calculateDegreeOfSuccess(total, dc, nat).degree;

  if (deg === 'criticalSuccess') {
    return { dc, naturalDie: nat, total, degree: deg, durationRounds: 4, focusPointSpent: true };
  }
  if (deg === 'success') {
    return { dc, naturalDie: nat, total, degree: deg, durationRounds: 3, focusPointSpent: true };
  }
  return { dc, naturalDie: nat, total, degree: deg, durationRounds: 1, focusPointSpent: false };
}

// ---------------------------------------------------------------------------
// 12. CHAMPION (Remaster Player Core 2: Aura 15 ft & Reaction 2 + level DR)
// ---------------------------------------------------------------------------
export type ChampionCause =
  'justice' | 'redemption' | 'liberation' | 'grandeur' | 'obedience' | 'desecration' | 'iniquity';

export function resolveChampionReaction(input: {
  championLevel: number;
  cause: ChampionCause;
  incomingDamageToAlly: number;
  allyInAura: boolean;
}): {
  triggered: boolean;
  damageResistance: number;
  damageAfterReaction: number;
  causeEffectRu: string;
} {
  if (!input.allyInAura) {
    return {
      triggered: false,
      damageResistance: 0,
      damageAfterReaction: input.incomingDamageToAlly,
      causeEffectRu: 'Союзник вне 15-футовой ауры Чемпиона.',
    };
  }
  const dr = 2 + Math.max(1, Math.trunc(input.championLevel));
  const after = Math.max(0, Math.trunc(input.incomingDamageToAlly) - dr);
  const effects: Record<ChampionCause, string> = {
    justice: 'Ответный удар по атакующему (Retributive Strike).',
    redemption: 'Проблеск искупления: враг выбирает отменить урон или получить Enfeebled 2.',
    liberation: 'Союзник освобождается от захвата и может сделать Шаг.',
    grandeur: 'Вспышка величия: враг Ошеломлён светом (Dazzled) и теряет маскировку.',
    obedience: 'Железный приказ: враг встаёт на колени или получает психический урон.',
    desecration: 'Эгоистичный щит: снижение урона по себе + бонус к ответному удару.',
    iniquity: 'Разрушительное возмездие: ответный духовный урон атакующему.',
  };

  return {
    triggered: true,
    damageResistance: dr,
    damageAfterReaction: after,
    causeEffectRu: effects[input.cause],
  };
}

// ---------------------------------------------------------------------------
// 13. CLERIC (Remaster Player Core: 4/5/6 Divine Font slots independent of CHA!)
// ---------------------------------------------------------------------------
export function getRemasterDivineFontSlots(level: number): {
  slots: 4 | 5 | 6;
  spellRank: number;
} {
  const lv = Math.max(1, Math.min(20, Math.trunc(level)));
  const slots: 4 | 5 | 6 = lv >= 15 ? 6 : lv >= 5 ? 5 : 4;
  const spellRank = Math.min(10, Math.ceil(lv / 2));
  return { slots, spellRank };
}

// ---------------------------------------------------------------------------
// 14. WITCH (Remaster Player Core: Familiar bonus abilities & 1/round Hex)
// ---------------------------------------------------------------------------
export function getWitchFamiliarAbilityCount(level: number): number {
  const lv = Math.max(1, Math.trunc(level));
  // Witch starts with 3 familiar abilities (4 at lv 6, 5 at lv 12, 6 at lv 18)
  if (lv >= 18) return 6;
  if (lv >= 12) return 5;
  if (lv >= 6) return 4;
  return 3;
}

export interface WitchHexTurnState {
  readonly hexCastThisRound: boolean;
  readonly patronEffectTriggeredThisRound: boolean;
}

export function castWitchHex(state: WitchHexTurnState): {
  ok: boolean;
  error?: string;
  updated: WitchHexTurnState;
} {
  if (state.hexCastThisRound) {
    return {
      ok: false,
      error: 'Ведьма может сотворить только 1 сглаз (Hex) за раунд.',
      updated: state,
    };
  }
  return {
    ok: true,
    updated: { hexCastThisRound: true, patronEffectTriggeredThisRound: true },
  };
}

// ---------------------------------------------------------------------------
// 15. ANIMIST (War of Immortals: Apparitions & Vessel Spells)
// ---------------------------------------------------------------------------
export interface AnimistApparition {
  readonly slug: string;
  readonly name: string;
  readonly vesselSpellSlug: string;
  readonly loreSkills: readonly string[];
}

export interface AnimistState {
  readonly level: number;
  readonly maxAttunedApparitions: 2 | 3 | 4;
  readonly attunedApparitions: readonly AnimistApparition[];
  readonly primaryApparitionSlug: string | null;
}

export function getAnimistMaxApparitions(level: number): 2 | 3 | 4 {
  if (level >= 15) return 4;
  if (level >= 7) return 3;
  return 2;
}

export function switchPrimaryApparition(
  state: AnimistState,
  slug: string,
): { ok: boolean; error?: string; updated: AnimistState } {
  if (!state.attunedApparitions.some((a) => a.slug === slug)) {
    return { ok: false, error: `Призрак "${slug}" не связан на сегодня.`, updated: state };
  }
  return { ok: true, updated: { ...state, primaryApparitionSlug: slug } };
}

// ---------------------------------------------------------------------------
// 16. EXEMPLAR (War of Immortals: 3 Ikons, Divine Spark, Shift Immanence & Transcendence)
// ---------------------------------------------------------------------------
export interface ExemplarIkon {
  readonly slug: string;
  readonly name: string;
  readonly kind: 'weapon' | 'worn' | 'body';
  readonly immanenceModifiers: readonly Pf2eModifierInput[];
  readonly transcendenceLabel: string;
}

export interface ExemplarState {
  readonly ikons: readonly ExemplarIkon[];
  readonly sparkIkonSlug: string;
}

export function shiftImmanence(
  state: ExemplarState,
  targetIkonSlug: string,
): {
  ok: boolean;
  error?: string;
  updated: ExemplarState;
  activeModifiers: readonly Pf2eModifierInput[];
} {
  const ikon = state.ikons.find((i) => i.slug === targetIkonSlug);
  if (!ikon) {
    return {
      ok: false,
      error: `Икона "${targetIkonSlug}" не найдена у Экзампляра.`,
      updated: state,
      activeModifiers: [],
    };
  }
  return {
    ok: true,
    updated: { ...state, sparkIkonSlug: targetIkonSlug },
    activeModifiers: ikon.immanenceModifiers,
  };
}

/**
 * Using an Ikon's Transcendence ability automatically shifts the Divine Spark into a DIFFERENT Ikon!
 */
export function triggerExemplarTranscendence(
  state: ExemplarState,
  nextSparkIkonSlug: string,
): {
  ok: boolean;
  error?: string;
  updated: ExemplarState;
  activeModifiers: readonly Pf2eModifierInput[];
} {
  if (nextSparkIkonSlug === state.sparkIkonSlug) {
    return {
      ok: false,
      error: 'После Transcendence Божественная искра обязана переместиться в ДРУГУЮ икону.',
      updated: state,
      activeModifiers: [],
    };
  }
  return shiftImmanence(state, nextSparkIkonSlug);
}
