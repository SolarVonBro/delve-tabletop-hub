import type { DamageCategory, DamageType } from '../constants/index.js';

/**
 * Exact PF2e Remaster Immunities -> Weaknesses -> Resistances (IWR) Pipeline:
 * 1. Applies damage scaling (`full`, `half`, `double`) BEFORE IWR per Player Core rules.
 * 2. Evaluates **Immunities** (respecting `exceptions[]`). Immune components drop to 0 and do NOT trigger weaknesses.
 * 3. Evaluates **Weaknesses** across all non-immune components: per PF2e Remaster, at most ONE (highest)
 *    applicable weakness triggers per damage instance (respecting `exceptions[]`).
 * 4. Evaluates **Resistances** per component (respecting `exceptions[]` and `doubleVs[]`, applying
 *    the single highest resistance per component; `all-damage` applies separately to each damage type).
 */

export interface IwrImmunity {
  readonly type: string;
  readonly exceptions?: readonly string[];
}

export interface IwrWeakness {
  readonly type: string;
  readonly value: number;
  readonly exceptions?: readonly string[];
}

export interface IwrResistance {
  readonly type: string;
  readonly value: number;
  readonly exceptions?: readonly string[];
  readonly doubleVs?: readonly string[];
}

export interface IwrProfile {
  readonly immunities: readonly IwrImmunity[];
  readonly weaknesses: readonly IwrWeakness[];
  readonly resistances: readonly IwrResistance[];
}

export interface DamageComponentInput {
  readonly amount: number;
  readonly damageType: DamageType | string;
  readonly category?: DamageCategory | null;
  readonly materials?: readonly string[];
  readonly traits?: readonly string[];
  readonly isCritical?: boolean;
  readonly isArea?: boolean;
}

export type DamageApplyMode = 'full' | 'half' | 'double' | 'heal';

export interface ComponentIwrBreakdown {
  readonly damageType: string;
  readonly rawAmount: number;
  readonly scaledAmount: number;
  readonly immune: boolean;
  readonly immuneReason: string | null;
  readonly weaknessApplied: number;
  readonly weaknessReason: string | null;
  readonly resistanceApplied: number;
  readonly resistanceReason: string | null;
  readonly finalAmount: number;
}

export interface IwrEvaluationResult {
  readonly mode: DamageApplyMode;
  readonly totalRaw: number;
  readonly totalFinal: number;
  readonly totalWeaknessAdded: number;
  readonly totalResistanceBlocked: number;
  readonly components: readonly ComponentIwrBreakdown[];
  readonly summaryRu: string;
  readonly summaryEn: string;
}

const PHYSICAL_TYPES = new Set(['bludgeoning', 'piercing', 'slashing', 'bleed']);
const ENERGY_TYPES = new Set([
  'acid',
  'cold',
  'electricity',
  'fire',
  'force',
  'sonic',
  'vitality',
  'void',
]);

function collectComponentTags(comp: DamageComponentInput): Set<string> {
  const tags = new Set<string>();
  const dt = comp.damageType.toLowerCase();
  tags.add(dt);
  tags.add('all-damage');
  if (PHYSICAL_TYPES.has(dt)) tags.add('physical');
  if (ENERGY_TYPES.has(dt)) tags.add('energy');
  if (comp.category) tags.add(comp.category.toLowerCase());
  if (comp.isCritical) tags.add('critical-hits');
  if (comp.isArea) tags.add('area-damage');

  const mats = (comp.materials ?? []).map((m) => m.toLowerCase());
  for (const m of mats) {
    tags.add(m);
    if (m === 'dawnsilver' || m === 'mithral') tags.add('silver');
  }
  const traits = (comp.traits ?? []).map((t) => t.toLowerCase());
  for (const t of traits) tags.add(t);

  if (!tags.has('magical')) tags.add('non-magical');
  if (!tags.has('ghost-touch')) tags.add('non-ghost-touch');
  if (tags.has('physical') && !tags.has('magical')) tags.add('non-magical-physical');

  return tags;
}

function matchesIwrType(ruleType: string, tags: ReadonlySet<string>): boolean {
  const rt = ruleType.trim().toLowerCase();
  return tags.has(rt);
}

function hasMatchingException(
  exceptions: readonly string[] | undefined,
  tags: ReadonlySet<string>,
): boolean {
  if (!exceptions || exceptions.length === 0) return false;
  for (const ex of exceptions) {
    const clean = ex.trim().toLowerCase();
    if (tags.has(clean)) return true;
  }
  return false;
}

/**
 * Evaluates incoming damage components against a target's PF2e Remaster IWR profile.
 */
export function evaluateIwrDamage(
  components: readonly DamageComponentInput[],
  profile: IwrProfile,
  mode: DamageApplyMode = 'full',
): IwrEvaluationResult {
  const totalRaw = components.reduce((acc, c) => acc + Math.max(0, Math.trunc(c.amount)), 0);

  if (mode === 'heal') {
    const breakdowns: ComponentIwrBreakdown[] = components.map((c) => {
      const amt = Math.max(0, Math.trunc(c.amount));
      return {
        damageType: c.damageType,
        rawAmount: amt,
        scaledAmount: amt,
        immune: false,
        immuneReason: null,
        weaknessApplied: 0,
        weaknessReason: null,
        resistanceApplied: 0,
        resistanceReason: null,
        finalAmount: amt,
      };
    });
    return {
      mode,
      totalRaw,
      totalFinal: totalRaw,
      totalWeaknessAdded: 0,
      totalResistanceBlocked: 0,
      components: breakdowns,
      summaryRu: `Лечение: +${totalRaw} ОЗ`,
      summaryEn: `Healing: +${totalRaw} HP`,
    };
  }

  // Step 1 & 2: Scale damage (full / half / double) and check Immunities per component
  const working = components.map((comp) => {
    const raw = Math.max(0, Math.trunc(comp.amount));
    const scaled =
      mode === 'half' ? Math.floor(raw / 2) : mode === 'double' ? raw * 2 : raw;
    const tags = collectComponentTags(comp);

    let immune = false;
    let immuneReason: string | null = null;

    if (scaled > 0) {
      for (const imm of profile.immunities) {
        if (matchesIwrType(imm.type, tags) && !hasMatchingException(imm.exceptions, tags)) {
          immune = true;
          immuneReason = imm.type;
          break;
        }
      }
    }

    return {
      comp,
      raw,
      scaled,
      tags,
      immune,
      immuneReason,
      weaknessApplied: 0,
      weaknessReason: null as string | null,
      resistanceApplied: 0,
      resistanceReason: null as string | null,
      finalAmount: immune ? 0 : scaled,
    };
  });

  // Step 3: Weaknesses — PF2e Remaster rule: only the SINGLE HIGHEST weakness triggers per damage instance!
  let bestWeaknessVal = 0;
  let bestWeaknessType: string | null = null;
  let bestWeaknessTargetIdx = -1;

  for (let i = 0; i < working.length; i++) {
    const w = working[i]!;
    if (w.immune || w.scaled <= 0) continue;
    for (const weak of profile.weaknesses) {
      if (weak.value <= 0) continue;
      if (matchesIwrType(weak.type, w.tags) && !hasMatchingException(weak.exceptions, w.tags)) {
        if (weak.value > bestWeaknessVal) {
          bestWeaknessVal = weak.value;
          bestWeaknessType = weak.type;
          bestWeaknessTargetIdx = i;
        }
      }
    }
  }

  if (bestWeaknessTargetIdx >= 0 && bestWeaknessVal > 0) {
    const target = working[bestWeaknessTargetIdx]!;
    target.weaknessApplied = bestWeaknessVal;
    target.weaknessReason = bestWeaknessType;
    target.finalAmount += bestWeaknessVal;
  }

  // Step 4: Resistances — single highest applicable resistance per damage component (with doubleVs support)
  let totalResistanceBlocked = 0;
  for (const w of working) {
    if (w.immune || w.finalAmount <= 0) continue;
    let bestResVal = 0;
    let bestResReason: string | null = null;

    for (const res of profile.resistances) {
      if (res.value <= 0) continue;
      if (!matchesIwrType(res.type, w.tags)) continue;
      if (hasMatchingException(res.exceptions, w.tags)) continue;

      let effectiveRes = res.value;
      const doubled =
        res.doubleVs &&
        res.doubleVs.length > 0 &&
        res.doubleVs.some((dv) => w.tags.has(dv.trim().toLowerCase()));
      if (doubled) {
        effectiveRes *= 2;
      }

      if (effectiveRes > bestResVal) {
        bestResVal = effectiveRes;
        bestResReason = doubled ? `${res.type} (×2)` : res.type;
      }
    }

    if (bestResVal > 0) {
      const blocked = Math.min(w.finalAmount, bestResVal);
      w.resistanceApplied = blocked;
      w.resistanceReason = bestResReason;
      w.finalAmount = Math.max(0, w.finalAmount - blocked);
      totalResistanceBlocked += blocked;
    }
  }

  const totalFinal = working.reduce((acc, w) => acc + w.finalAmount, 0);
  const breakdowns: ComponentIwrBreakdown[] = working.map((w) => ({
    damageType: w.comp.damageType,
    rawAmount: w.raw,
    scaledAmount: w.scaled,
    immune: w.immune,
    immuneReason: w.immuneReason,
    weaknessApplied: w.weaknessApplied,
    weaknessReason: w.weaknessReason,
    resistanceApplied: w.resistanceApplied,
    resistanceReason: w.resistanceReason,
    finalAmount: w.finalAmount,
  }));

  const summaryRu = `Урон: ${totalFinal} (баз. ${totalRaw}${bestWeaknessVal > 0 ? `, слабость +${bestWeaknessVal}` : ''}${totalResistanceBlocked > 0 ? `, сопротивление −${totalResistanceBlocked}` : ''})`;
  const summaryEn = `Damage: ${totalFinal} (raw ${totalRaw}${bestWeaknessVal > 0 ? `, weakness +${bestWeaknessVal}` : ''}${totalResistanceBlocked > 0 ? `, resistance -${totalResistanceBlocked}` : ''})`;

  return {
    mode,
    totalRaw,
    totalFinal,
    totalWeaknessAdded: bestWeaknessVal,
    totalResistanceBlocked,
    components: breakdowns,
    summaryRu,
    summaryEn,
  };
}
