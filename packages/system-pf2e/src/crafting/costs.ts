import { num, sysOf, traitsOf } from '../hud/shared.js';
import { INCOME } from './income.js';
import { priceOf, type Formula } from './formulas.js';

/**
 * What crafting takes (`crafting/helpers.ts` of `foundryvtt/pf2e`, Craft in Player Core): half of the
 * price in materials; every further day pays for a part of the other half. All sums are in copper.
 */

export type CraftDegree = 'criticalSuccess' | 'success';

export interface CraftCosts {
  readonly price: number;
  readonly materials: number;
  /** Ruined by a critical failure. */
  readonly lost: number;
  /** What a day of work saves. */
  readonly perDay: Readonly<Record<CraftDegree, number>>;
  /** Days after which nothing but the materials is paid. */
  readonly daysToFree: Readonly<Record<CraftDegree, number>>;
  /** Days before the check. */
  readonly setupDays: number;
}

export interface Crafter {
  readonly level: number;
  /** Rank in Crafting. */
  readonly rank: number;
}

export function craftCosts(
  formula: Formula,
  quantity: number,
  { level, rank }: Crafter,
  { hasFormula = true }: { readonly hasFormula?: boolean } = {},
): CraftCosts {
  const price = priceOf(formula, quantity);
  const materials = Math.floor(price / 2);
  const own = Math.max(0, Math.min(20, level));
  const rankColumn = Math.max(1, Math.min(4, rank)) as 1 | 2 | 3 | 4;
  const perDay = {
    criticalSuccess: INCOME[own + 1]![rankColumn],
    success: INCOME[own]![rankColumn],
  };
  const days = (income: number): number => Math.ceil((price - materials) / income);
  return {
    price,
    materials,
    lost: Math.floor(materials / 10),
    perDay,
    daysToFree: { criticalSuccess: days(perDay.criticalSuccess), success: days(perDay.success) },
    setupDays: hasFormula ? 1 : 2,
  };
}

/** What the item costs in all after so many further days of work. */
export const costAfter = (costs: CraftCosts, degree: CraftDegree, days: number): number =>
  Math.max(costs.materials, costs.price - costs.perDay[degree] * Math.max(0, Math.trunc(days)));

export type CraftBar = 'untrained' | 'level' | 'master' | 'legendary';

/** Why the character cannot craft the item with a check; `null` = nothing is in the way. */
export function craftBar(formula: Formula, { level, rank }: Crafter): CraftBar | null {
  if (rank < 1) return 'untrained';
  if (formula.level > level) return 'level';
  if (formula.level >= 17 && rank < 4) return 'legendary';
  if (formula.level >= 9 && rank < 3) return 'master';
  return null;
}

export type CraftingFeat = 'alchemical-crafting' | 'magical-crafting' | 'snare-crafting';

const MAGICAL = ['magical', 'arcane', 'divine', 'occult', 'primal'];

/** The skill feat such items ask for. The character may do without it only through another ability. */
export function craftingFeatOf(formula: Formula): CraftingFeat | null {
  const traits = traitsOf(formula.item);
  if (traits.includes('alchemical')) return 'alchemical-crafting';
  if (traits.includes('snare')) return 'snare-crafting';
  const { runes } = sysOf(formula.item) as { runes?: { potency?: unknown } | null };
  return MAGICAL.some((it) => traits.includes(it)) || num(runes?.potency) > 0
    ? 'magical-crafting'
    : null;
}
