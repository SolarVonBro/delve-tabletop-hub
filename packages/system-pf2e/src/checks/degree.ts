import type { DegreeOfSuccess } from '@delve/shared';
import { evaluatePredicate } from '../rules/modifiers/index.js';
import type {
  DegreeAdjustmentAmount,
  DegreeAdjustmentKey,
  DegreeOfSuccessAdjustmentEntry,
} from '../rules/elements/index.js';

/** Degrees of success and the rules that change them (`system/degree-of-success.ts`). */

export const DEGREES: readonly DegreeOfSuccess[] = [
  'criticalFailure',
  'failure',
  'success',
  'criticalSuccess',
];

const AMOUNTS: Readonly<Record<DegreeAdjustmentAmount, (degree: number) => number>> = {
  'one-degree-better': (d) => d + 1,
  'one-degree-worse': (d) => d - 1,
  'two-degrees-better': (d) => d + 2,
  'two-degrees-worse': (d) => d - 2,
  'to-critical-success': () => 3,
  'to-success': () => 2,
  'to-failure': () => 1,
  'to-critical-failure': () => 0,
};

export interface DegreeAdjustment {
  readonly label: string;
  readonly amount: DegreeAdjustmentAmount;
}

export type DegreeAdjustments = Partial<Record<DegreeAdjustmentKey, DegreeAdjustment>>;

/** A degree by the numbers alone: the difference and a natural 20 or 1. */
export function plainDegree(total: number, dc: number, natural: number | undefined): number {
  const delta = total - dc;
  const degree = delta >= 10 ? 3 : delta >= 0 ? 2 : delta > -10 ? 1 : 0;
  if (natural === 20) return Math.min(3, degree + 1);
  return natural === 1 ? Math.max(0, degree - 1) : degree;
}

/** The rules whose conditions are met, merged: the last one of every kind counts. */
export function mergeAdjustments(
  entries: readonly DegreeOfSuccessAdjustmentEntry[],
  options: ReadonlySet<string>,
  locale: 'ru' | 'en',
): DegreeAdjustments {
  const out: DegreeAdjustments = {};
  for (const entry of entries) {
    if (entry.predicate.length > 0 && !evaluatePredicate(entry.predicate, options)) continue;
    for (const key of ['all', ...DEGREES] as const) {
      const amount = entry.adjustments[key];
      if (amount) out[key] = { label: entry.label[locale], amount };
    }
  }
  return out;
}

/** Only one rule changes a degree, however many could. */
export function adjustDegree(
  degree: number,
  adjustments: DegreeAdjustments,
): { readonly degree: number; readonly label?: string } {
  for (const key of ['all', ...DEGREES] as const) {
    const rule = adjustments[key];
    if (!rule || (key !== 'all' && DEGREES[degree] !== key)) continue;
    const next = Math.max(0, Math.min(3, AMOUNTS[rule.amount](degree)));
    if (degree === 3 && rule.amount === 'one-degree-better') continue;
    if (degree === 0 && rule.amount === 'one-degree-worse') continue;
    return { degree: next, label: rule.label };
  }
  return { degree };
}
