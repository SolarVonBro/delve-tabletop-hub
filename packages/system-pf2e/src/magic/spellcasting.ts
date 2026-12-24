import { DiceEngine, type RandomSource } from '@delve/shared';
import type { DegreeOfSuccess, MagicTradition } from '../constants/index.js';
import { evaluateCounteract, type CounteractResult } from '../combat/dying.js';
import { calculateDegreeOfSuccess } from '../rules/modifiers/index.js';
import {
  calculateAutoHeightenedRank,
  isCantripSpell,
  isFocusSpell,
  loadSpell,
  spellBaseRank,
  type LoadedSpell,
  type SpellSource,
} from './spellData.js';

/**
 * Full PF2e Remaster Spellcasting Engine:
 * - Prepared (slot preparation, school/font slots, Flexible Spellcaster)
 * - Spontaneous (repertoire, Signature Spells, shared slots)
 * - Focus (1..3 Focus Pool + Remaster unlimited Refocus 10 min)
 * - Innate (daily charges + auto-rank)
 * - Rituals (Primary & Secondary caster checks with exact PF2e modifiers)
 * - Magic Item Spellcasting: Staves (daily charges + slot sacrifice / spontaneous split),
 *   Wands (1/day + Overcharge DC 10 flat check -> broken / destroyed), Scrolls (consume on cast)
 * - Counterspell integrated with PF2e Counteract rank resolution!
 */

export interface SpellSlotRankState {
  readonly rank: number;
  readonly value: number;
  readonly max: number;
  /** Prepared spell IDs mapped to slot indices (for `prepared` casters). */
  readonly prepared: readonly { readonly spellId: string | null; readonly expended: boolean }[];
}

export interface SpellcastingEntryState {
  readonly id: string;
  readonly name: string;
  readonly tradition: MagicTradition;
  readonly type: 'prepared' | 'spontaneous' | 'focus' | 'innate' | 'ritual';
  readonly flexible?: boolean;
  readonly actorLevel: number;
  readonly slots: Readonly<Record<number, SpellSlotRankState>>;
  /** Spell IDs known in repertoire (Spontaneous) or spellbook (Prepared). */
  readonly repertoireIds: readonly string[];
  /** Signature spell IDs (Spontaneous): can be freely heightened to any available slot rank! */
  readonly signatureSpellIds: readonly string[];
  /** Innate daily uses per spellId. */
  readonly innateUses?: Readonly<Record<string, { readonly value: number; readonly max: number }>>;
  /** Focus Point pool (1..3). */
  readonly focusPool?: { readonly value: number; readonly max: number };
}

export interface CastSpellOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly updatedEntry: SpellcastingEntryState;
  readonly heightened: LoadedSpell | null;
  readonly slotRankSpent: number | null;
  readonly focusSpent: number;
}

/**
 * Prepares a spell in a specific slot index for a `prepared` caster.
 */
export function prepareSpellInSlot(
  entry: SpellcastingEntryState,
  rank: number,
  slotIndex: number,
  spellId: string | null,
): SpellcastingEntryState {
  const slot = entry.slots[rank];
  if (!slot || slotIndex < 0 || slotIndex >= slot.prepared.length) return entry;
  const nextPrepared = slot.prepared.map((s, idx) =>
    idx === slotIndex ? { spellId, expended: false } : s,
  );
  return {
    ...entry,
    slots: {
      ...entry.slots,
      [rank]: {
        ...slot,
        prepared: nextPrepared,
        value: nextPrepared.filter((s) => !s.expended).length,
      },
    },
  };
}

/**
 * Casts a spell from Prepared, Flexible Prepared, Spontaneous, Focus, or Innate spellcasting entry!
 */
export function castSpellFromEntry(
  entry: SpellcastingEntryState,
  spell: SpellSource,
  options: { castRank?: number; slotIndex?: number } = {},
): CastSpellOutcome {
  // Cantrips never consume slots or focus points and auto-heighten to ceil(level/2)
  if (isCantripSpell(spell)) {
    const h = loadSpell(spell, { rank: calculateAutoHeightenedRank(entry.actorLevel), actorLevel: entry.actorLevel });
    return { ok: true, updatedEntry: entry, heightened: h, slotRankSpent: null, focusSpent: 0 };
  }

  // Focus Spells
  if (entry.type === 'focus' || isFocusSpell(spell)) {
    const pool = entry.focusPool ?? { value: 0, max: 1 };
    if (pool.value < 1) {
      return {
        ok: false,
        error: 'Недостаточно Фокус-очков (используйте Refocus за 10 минут).',
        updatedEntry: entry,
        heightened: null,
        slotRankSpent: null,
        focusSpent: 0,
      };
    }
    const h = loadSpell(spell, { rank: calculateAutoHeightenedRank(entry.actorLevel), actorLevel: entry.actorLevel });
    return {
      ok: true,
      updatedEntry: { ...entry, focusPool: { ...pool, value: pool.value - 1 } },
      heightened: h,
      slotRankSpent: null,
      focusSpent: 1,
    };
  }

  // Innate Spells
  if (entry.type === 'innate') {
    const uses = entry.innateUses?.[spell.id];
    if (!uses || uses.value < 1) {
      return {
        ok: false,
        error: `Заряды врождённого заклинания «${spell.name}» исчерпаны.`,
        updatedEntry: entry,
        heightened: null,
        slotRankSpent: null,
        focusSpent: 0,
      };
    }
    const h = loadSpell(spell, { rank: options.castRank ?? spellBaseRank(spell), actorLevel: entry.actorLevel });
    return {
      ok: true,
      updatedEntry: {
        ...entry,
        innateUses: {
          ...entry.innateUses,
          [spell.id]: { ...uses, value: uses.value - 1 },
        },
      },
      heightened: h,
      slotRankSpent: null,
      focusSpent: 0,
    };
  }

  const targetRank = Math.max(spellBaseRank(spell), options.castRank ?? spellBaseRank(spell));
  const rankSlot = entry.slots[targetRank];
  if (!rankSlot || rankSlot.value < 1) {
    return {
      ok: false,
      error: `Нет свободных ячеек ${targetRank}-го ранга.`,
      updatedEntry: entry,
      heightened: null,
      slotRankSpent: null,
      focusSpent: 0,
    };
  }

  // Spontaneous OR Flexible Prepared casting
  if (entry.type === 'spontaneous' || entry.flexible) {
    const isSignature = entry.signatureSpellIds.includes(spell.id);
    const inRepertoire = entry.repertoireIds.includes(spell.id);
    if (!inRepertoire && !isSignature) {
      return {
        ok: false,
        error: `Заклинание «${spell.name}» отсутствует в репертуаре.`,
        updatedEntry: entry,
        heightened: null,
        slotRankSpent: null,
        focusSpent: 0,
      };
    }
    if (entry.type === 'spontaneous' && targetRank > spellBaseRank(spell) && !isSignature) {
      return {
        ok: false,
        error: `Спонтанный заклинатель может усиливать «${spell.name}» выше ${spellBaseRank(spell)}-го ранга только если оно Сигнатурное.`,
        updatedEntry: entry,
        heightened: null,
        slotRankSpent: null,
        focusSpent: 0,
      };
    }

    const h = loadSpell(spell, { rank: targetRank, actorLevel: entry.actorLevel });
    return {
      ok: true,
      updatedEntry: {
        ...entry,
        slots: {
          ...entry.slots,
          [targetRank]: { ...rankSlot, value: rankSlot.value - 1 },
        },
      },
      heightened: h,
      slotRankSpent: targetRank,
      focusSpent: 0,
    };
  }

  // Standard Prepared casting
  const idx =
    options.slotIndex !== undefined
      ? options.slotIndex
      : rankSlot.prepared.findIndex((s) => s.spellId === spell.id && !s.expended);

  const chosen = rankSlot.prepared[idx];
  if (idx < 0 || !chosen || chosen.expended || chosen.spellId !== spell.id) {
    return {
      ok: false,
      error: `Заклинание «${spell.name}» не подготовлено в свободной ячейке ${targetRank}-го ранга.`,
      updatedEntry: entry,
      heightened: null,
      slotRankSpent: null,
      focusSpent: 0,
    };
  }

  const nextPrepared = rankSlot.prepared.map((s, i) => (i === idx ? { ...s, expended: true } : s));
  const h = loadSpell(spell, { rank: targetRank, actorLevel: entry.actorLevel });

  return {
    ok: true,
    updatedEntry: {
      ...entry,
      slots: {
        ...entry.slots,
        [targetRank]: {
          ...rankSlot,
          prepared: nextPrepared,
          value: nextPrepared.filter((s) => !s.expended).length,
        },
      },
    },
    heightened: h,
    slotRankSpent: targetRank,
    focusSpent: 0,
  };
}

/**
 * PF2e Remaster Refocus (10 minutes per Focus Point; Remaster removes the old "only 1 between spends" cap!).
 */
export function refocusPool(
  pool: { readonly value: number; readonly max: number },
  tenMinuteIntervals = 1,
): { readonly value: number; readonly max: number; readonly restored: number } {
  const max = Math.max(0, Math.min(3, pool.max));
  const next = Math.min(max, pool.value + Math.max(1, Math.trunc(tenMinuteIntervals)));
  return { value: next, max, restored: next - pool.value };
}

// ---------------------------------------------------------------------------
// Magic Items Spellcasting: Staff, Wand (Overcharge), Scroll
// ---------------------------------------------------------------------------
export interface StaffState {
  readonly id: string;
  readonly name: string;
  readonly charges: number;
  readonly maxCharges: number;
  readonly spellIdsByRank: Readonly<Record<number, readonly string[]>>;
}

/**
 * Daily Preparation for a Staff:
 * - Sets base charges = caster's highest spell slot rank.
 * - Prepared caster may optionally expend 1 spell slot of `sacrificedSlotRank` to add `+sacrificedSlotRank` charges!
 */
export function prepareStaffDaily(
  staff: StaffState,
  highestSpellRank: number,
  sacrificedSlotRank = 0,
): StaffState {
  const total =
    Math.max(1, Math.trunc(highestSpellRank)) + Math.max(0, Math.trunc(sacrificedSlotRank));
  return {
    ...staff,
    charges: total,
    maxCharges: total,
  };
}

/**
 * Casts a spell from a Staff:
 * - Standard: spends `castRank` charges.
 * - Spontaneous caster option (`useSpontaneousSplit: true`): spends 1 charge from staff + 1 spell slot of `castRank`!
 */
export function castFromStaff(
  staff: StaffState,
  spell: SpellSource,
  castRank: number,
  options: { useSpontaneousSplit?: boolean; spontaneousEntry?: SpellcastingEntryState } = {},
): {
  ok: boolean;
  error?: string;
  updatedStaff: StaffState;
  updatedEntry?: SpellcastingEntryState;
  heightened: LoadedSpell | null;
} {
  if (isCantripSpell(spell)) {
    return {
      ok: true,
      updatedStaff: staff,
      heightened: loadSpell(spell, { rank: castRank }),
    };
  }

  const chargeCost = options.useSpontaneousSplit ? 1 : castRank;
  if (staff.charges < chargeCost) {
    return {
      ok: false,
      error: `Недостаточно зарядов посоха (${staff.charges} < ${chargeCost}).`,
      updatedStaff: staff,
      heightened: null,
    };
  }

  let updatedEntry = options.spontaneousEntry;
  if (options.useSpontaneousSplit) {
    if (!updatedEntry) {
      return {
        ok: false,
        error: 'Для спонтанного сотворения из посоха требуется источник слотов.',
        updatedStaff: staff,
        heightened: null,
      };
    }
    const slot = updatedEntry.slots[castRank];
    if (!slot || slot.value < 1) {
      return {
        ok: false,
        error: `Нет свободной ячейки ${castRank}-го ранга для сотворения из посоха.`,
        updatedStaff: staff,
        updatedEntry,
        heightened: null,
      };
    }
    updatedEntry = {
      ...updatedEntry,
      slots: { ...updatedEntry.slots, [castRank]: { ...slot, value: slot.value - 1 } },
    };
  }

  return {
    ok: true,
    updatedStaff: { ...staff, charges: staff.charges - chargeCost },
    updatedEntry,
    heightened: loadSpell(spell, { rank: castRank }),
  };
}

export interface WandState {
  readonly id: string;
  readonly name: string;
  readonly spell: SpellSource;
  readonly rank: number;
  readonly expendedToday: boolean;
  readonly overchargedToday: boolean;
  readonly broken: boolean;
  readonly destroyed: boolean;
}

export interface CastWandOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly updatedWand: WandState;
  readonly heightened: LoadedSpell | null;
  readonly overchargeRoll?: number;
}

/**
 * PF2e Remaster Wand Casting & Overcharge:
 * - 1st cast per day: automatic success, marks `expendedToday: true`.
 * - 2nd cast (Overcharge): flat check DC 10 -> Success = wand becomes `broken` (can be repaired);
 *   Failure = wand is `destroyed`! Attempting a 3rd cast automatically destroys the wand!
 */
export function castFromWand(
  wand: WandState,
  options: { allowOvercharge?: boolean; rng?: RandomSource } = {},
): CastWandOutcome {
  if (wand.destroyed || wand.broken) {
    return {
      ok: false,
      error: wand.destroyed ? 'Жезл уничтожен.' : 'Жезл сломан и требует починки.',
      updatedWand: wand,
      heightened: null,
    };
  }

  if (!wand.expendedToday) {
    return {
      ok: true,
      updatedWand: { ...wand, expendedToday: true },
      heightened: loadSpell(wand.spell, { rank: wand.rank }),
    };
  }

  if (!options.allowOvercharge) {
    return {
      ok: false,
      error: 'Жезл уже использован сегодня (разрешите Overcharge для повторной активации).',
      updatedWand: wand,
      heightened: null,
    };
  }

  if (wand.overchargedToday) {
    return {
      ok: true,
      updatedWand: { ...wand, broken: true, destroyed: true },
      heightened: loadSpell(wand.spell, { rank: wand.rank }),
    };
  }

  const engine = new DiceEngine(options.rng);
  const roll = engine.roll('1d20').total;
  const survived = roll >= 10;

  return {
    ok: true,
    overchargeRoll: roll,
    updatedWand: {
      ...wand,
      overchargedToday: true,
      broken: true,
      destroyed: !survived,
    },
    heightened: loadSpell(wand.spell, { rank: wand.rank }),
  };
}

export interface ScrollState {
  readonly id: string;
  readonly name: string;
  readonly spell: SpellSource;
  readonly rank: number;
  readonly quantity: number;
}

export function castFromScroll(scroll: ScrollState): {
  ok: boolean;
  error?: string;
  updatedScroll: ScrollState;
  heightened: LoadedSpell | null;
} {
  if (scroll.quantity < 1) {
    return {
      ok: false,
      error: 'Свиток уже израсходован.',
      updatedScroll: scroll,
      heightened: null,
    };
  }
  return {
    ok: true,
    updatedScroll: { ...scroll, quantity: scroll.quantity - 1 },
    heightened: loadSpell(scroll.spell, { rank: scroll.rank }),
  };
}

// ---------------------------------------------------------------------------
// Rituals (Primary + Secondary Casters)
// ---------------------------------------------------------------------------
export interface RitualSecondaryCheckInput {
  readonly casterName: string;
  readonly skill: string;
  readonly modifier: number;
  readonly dc: number;
}

export interface RitualExecutionInput {
  readonly name: string;
  readonly rank: number;
  readonly primaryCaster: {
    readonly name: string;
    readonly skill: string;
    readonly modifier: number;
    readonly dc: number;
  };
  readonly secondaryCasters?: readonly RitualSecondaryCheckInput[];
  readonly rng?: RandomSource;
}

export interface RitualExecutionResult {
  readonly secondaryOutcomes: readonly {
    readonly casterName: string;
    readonly skill: string;
    readonly naturalDie: number;
    readonly total: number;
    readonly degree: DegreeOfSuccess;
    readonly primaryModifierApplied: number;
  }[];
  readonly totalSecondaryModifier: number;
  readonly primaryNaturalDie: number;
  readonly primaryTotal: number;
  readonly degree: DegreeOfSuccess;
  readonly worsenedBySecondaryCritFail: boolean;
}

/**
 * Exact PF2e Remaster Ritual Resolution:
 * - Each secondary caster rolls first:
 *   - Critical Success: `+2 circumstance` bonus to primary check
 *   - Success: `0`
 *   - Failure: `-4 circumstance` penalty to primary check
 *   - Critical Failure: `-4 circumstance` penalty AND worsens primary check outcome by 1 step!
 * - Circumstance bonus/penalty stacking applies cleanly (max +2, min -4).
 */
export function executeRitual(input: RitualExecutionInput): RitualExecutionResult {
  const engine = new DiceEngine(input.rng);
  const secondaryOutcomes: Array<{
    casterName: string;
    skill: string;
    naturalDie: number;
    total: number;
    degree: DegreeOfSuccess;
    primaryModifierApplied: number;
  }> = [];

  let bestCircBonus = 0;
  let worstCircPenalty = 0;
  let worsenedByCritFail = false;

  for (const sec of input.secondaryCasters ?? []) {
    const nat = engine.roll('1d20').total;
    const total = nat + sec.modifier;
    const deg = calculateDegreeOfSuccess(total, sec.dc, nat).degree;
    let mod = 0;
    if (deg === 'criticalSuccess') {
      mod = 2;
      bestCircBonus = Math.max(bestCircBonus, 2);
    } else if (deg === 'failure') {
      mod = -4;
      worstCircPenalty = Math.min(worstCircPenalty, -4);
    } else if (deg === 'criticalFailure') {
      mod = -4;
      worstCircPenalty = Math.min(worstCircPenalty, -4);
      worsenedByCritFail = true;
    }
    secondaryOutcomes.push({
      casterName: sec.casterName,
      skill: sec.skill,
      naturalDie: nat,
      total,
      degree: deg,
      primaryModifierApplied: mod,
    });
  }

  const totalSecondaryModifier = bestCircBonus + worstCircPenalty;
  const primaryNat = engine.roll('1d20').total;
  const primaryTotal = primaryNat + input.primaryCaster.modifier + totalSecondaryModifier;
  const primaryDeg = calculateDegreeOfSuccess(
    primaryTotal,
    input.primaryCaster.dc,
    primaryNat,
    worsenedByCritFail ? -1 : 0,
  );

  return {
    secondaryOutcomes,
    totalSecondaryModifier,
    primaryNaturalDie: primaryNat,
    primaryTotal,
    degree: primaryDeg.degree,
    worsenedBySecondaryCritFail: worsenedByCritFail,
  };
}

// ---------------------------------------------------------------------------
// Counterspell Automation (Integrated with Counteract!)
// ---------------------------------------------------------------------------
export interface CounterspellInput {
  readonly counterSpellRank: number;
  readonly targetSpellRank: number;
  readonly casterSpellAttackOrCounteractMod: number;
  readonly targetSpellDC: number;
  readonly sameSpellPreparedOrKnown: boolean;
  readonly cleverCounterspellFeat?: boolean;
  readonly sharedTraitOrTradition?: boolean;
  readonly rng?: RandomSource;
}

export interface CounterspellOutcome {
  readonly eligible: boolean;
  readonly reason?: string;
  readonly naturalDie?: number;
  readonly total?: number;
  readonly counteract?: CounteractResult;
  readonly countered: boolean;
}

export function executeCounterspell(input: CounterspellInput): CounterspellOutcome {
  const eligible =
    input.sameSpellPreparedOrKnown ||
    Boolean(input.cleverCounterspellFeat && input.sharedTraitOrTradition);

  if (!eligible) {
    return {
      eligible: false,
      reason:
        'Для Counterspell требуется то же заклинание (или черта Clever Counterspell с общим трейтом/традицией).',
      countered: false,
    };
  }

  const engine = new DiceEngine(input.rng);
  const nat = engine.roll('1d20').total;
  const total = nat + input.casterSpellAttackOrCounteractMod;
  const deg = calculateDegreeOfSuccess(total, input.targetSpellDC, nat).degree;
  const counteract = evaluateCounteract(input.counterSpellRank, input.targetSpellRank, deg);

  return {
    eligible: true,
    naturalDie: nat,
    total,
    counteract,
    countered: counteract.succeeded,
  };
}
