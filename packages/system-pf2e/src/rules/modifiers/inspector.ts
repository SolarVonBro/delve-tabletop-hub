import { DiceEngine, type RandomSource, type RollResult } from '@delve/shared';
import {
  DEGREE_OF_SUCCESS,
  DEGREE_OF_SUCCESS_LABELS,
  type DegreeOfSuccess,
} from '../../constants/index.js';
import {
  resolveStatisticModifiers,
  type Pf2eModifierInput,
  type ResolvedPf2eModifier,
  type ResolveModifiersOptions,
  type StatisticModifierResult,
} from './modifier.js';
import { expandSelector, type SelectorExpansionOptions } from './selectors.js';

/**
 * PF2e Roll Inspector & Check Roller:
 * - Full diagnostic report showing expanded selector chain, active RollOptions,
 *   applied modifiers, and suppressed modifiers with exact suppression reasons & predicate traces.
 * - Integrates with `@delve/shared` `DiceEngine` and PF2e 4-Degree-of-Success calculation
 *   (including natural 20 / natural 1 degree shifts).
 */

export interface DegreeOfSuccessResult {
  readonly degree: DegreeOfSuccess;
  readonly degreeIndex: 0 | 1 | 2 | 3;
  readonly unadjustedDegree: DegreeOfSuccess;
  readonly naturalAdjustment: -1 | 0 | 1;
  readonly ruleAdjustment: number;
  readonly delta: number;
  readonly labelRu: string;
  readonly labelEn: string;
}

export interface RollInspectionReport {
  readonly selector: string;
  readonly label: string;
  readonly expandedDomains: readonly string[];
  readonly totalModifier: number;
  readonly dc: number;
  readonly formula: string;
  readonly activeRollOptions: readonly string[];
  readonly appliedModifiers: readonly ResolvedPf2eModifier[];
  readonly suppressedModifiers: readonly ResolvedPf2eModifier[];
  readonly rollResult?: RollResult;
  readonly naturalDie?: number;
  readonly targetDc?: number;
  readonly degreeOfSuccess?: DegreeOfSuccessResult;
}

export function formatSignedModifier(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

export function formatCheckFormula(totalModifier: number): string {
  if (totalModifier === 0) return '1d20';
  return totalModifier > 0 ? `1d20 + ${totalModifier}` : `1d20 - ${Math.abs(totalModifier)}`;
}

/**
 * Exact PF2e Remaster 4-Degree-of-Success resolution:
 * - total >= dc + 10 -> Critical Success (3)
 * - total >= dc      -> Success (2)
 * - total <= dc - 10 -> Critical Failure (0)
 * - otherwise        -> Failure (1)
 * - Natural 20 upgrades degree by +1 (capped at 3); Natural 1 downgrades degree by -1 (floored at 0).
 * - Optional `adjustment` (for Rule Element `AdjustDegreeOfSuccess` in Phase 10).
 */
export function calculateDegreeOfSuccess(
  total: number,
  dc: number,
  naturalDie?: number,
  adjustment = 0,
): DegreeOfSuccessResult {
  const delta = total - dc;
  let baseIdx: 0 | 1 | 2 | 3;
  if (delta >= 10) baseIdx = 3;
  else if (delta >= 0) baseIdx = 2;
  else if (delta <= -10) baseIdx = 0;
  else baseIdx = 1;

  const naturalAdjustment: -1 | 0 | 1 = naturalDie === 20 ? 1 : naturalDie === 1 ? -1 : 0;

  const finalIdx = Math.max(0, Math.min(3, baseIdx + naturalAdjustment + adjustment)) as
    0 | 1 | 2 | 3;
  const degree = DEGREE_OF_SUCCESS[finalIdx];
  const unadjustedDegree = DEGREE_OF_SUCCESS[baseIdx];

  return {
    degree,
    degreeIndex: finalIdx,
    unadjustedDegree,
    naturalAdjustment,
    ruleAdjustment: adjustment,
    delta,
    labelRu: DEGREE_OF_SUCCESS_LABELS[degree].ru,
    labelEn: DEGREE_OF_SUCCESS_LABELS[degree].en,
  };
}

export function createRollInspectionReport(
  selector: string,
  result: StatisticModifierResult,
  selectorOptions?: SelectorExpansionOptions,
): RollInspectionReport {
  return {
    selector,
    label: result.label,
    expandedDomains: expandSelector(selector, selectorOptions),
    totalModifier: result.totalModifier,
    dc: result.dc,
    formula: formatCheckFormula(result.totalModifier),
    activeRollOptions: result.rollOptions,
    appliedModifiers: result.appliedModifiers,
    suppressedModifiers: result.suppressedModifiers,
  };
}

export interface InspectAndRollOptions extends ResolveModifiersOptions {
  readonly selectorOptions?: SelectorExpansionOptions;
  readonly targetDc?: number;
  readonly degreeAdjustment?: number;
  readonly rng?: RandomSource;
  readonly diceEngine?: DiceEngine;
}

/**
 * Resolves a PF2e statistic/check and produces its Roll Inspector report without rolling.
 */
export function inspectStatistic(
  selector: string,
  label: string,
  modifiers: readonly Pf2eModifierInput[],
  rollOptions: ReadonlySet<string> | readonly string[] = new Set<string>(),
  options: InspectAndRollOptions = {},
): RollInspectionReport {
  const resolved = resolveStatisticModifiers(selector, label, modifiers, rollOptions, options);
  return createRollInspectionReport(selector, resolved, options.selectorOptions);
}

/** The modifiers of a report as they were before they were summed up. */
export const modifierInputsOf = (report: RollInspectionReport): Pf2eModifierInput[] =>
  [...report.appliedModifiers, ...report.suppressedModifiers].map((m) => ({
    ...m,
    ability: m.ability ?? undefined,
    enabled: m.suppressionReason === 'disabled' ? false : undefined,
  }));

/**
 * Resolves modifiers, rolls `1d20 + totalModifier` using `@delve/shared`'s `DiceEngine`,
 * evaluates PF2e 4-Degree-of-Success when `targetDc` is supplied, and returns the full Roll Inspector report.
 */
export function rollStatisticCheck(
  selector: string,
  label: string,
  modifiers: readonly Pf2eModifierInput[],
  rollOptions: ReadonlySet<string> | readonly string[] = new Set<string>(),
  options: InspectAndRollOptions = {},
): RollInspectionReport {
  const report = inspectStatistic(selector, label, modifiers, rollOptions, options);
  const engine = options.diceEngine ?? new DiceEngine(options.rng);
  const rollResult = engine.roll(report.formula);

  // Extract the primary d20 natural roll result
  const firstDieTerm = rollResult.terms.find((t) => t.kind === 'die');
  const naturalDie =
    firstDieTerm && firstDieTerm.kind === 'die'
      ? firstDieTerm.results.find((r) => r.active)?.value
      : undefined;

  const degreeOfSuccess =
    typeof options.targetDc === 'number'
      ? calculateDegreeOfSuccess(
          rollResult.total,
          options.targetDc,
          naturalDie,
          options.degreeAdjustment ?? 0,
        )
      : undefined;

  return {
    ...report,
    rollResult,
    naturalDie,
    targetDc: options.targetDc,
    degreeOfSuccess,
  };
}

/**
 * Formats a Roll Inspector report as concise bilingual diagnostic lines for UI/chat tooltips.
 */
export function formatRollInspectorLines(
  report: RollInspectionReport,
  locale: 'ru' | 'en' = 'ru',
): string[] {
  const lines: string[] = [];
  lines.push(
    locale === 'ru'
      ? `${report.label}: ${formatSignedModifier(report.totalModifier)} (КС ${report.dc}) · [${report.formula}]`
      : `${report.label}: ${formatSignedModifier(report.totalModifier)} (DC ${report.dc}) · [${report.formula}]`,
  );

  for (const mod of report.appliedModifiers) {
    const lbl = locale === 'ru' ? (mod.labelRu ?? mod.label) : (mod.labelEn ?? mod.label);
    lines.push(`  ${formatSignedModifier(mod.modifier)} ${lbl} (${mod.type})`);
  }

  for (const mod of report.suppressedModifiers) {
    const lbl = locale === 'ru' ? (mod.labelRu ?? mod.label) : (mod.labelEn ?? mod.label);
    const reason = mod.suppressedBy
      ? `${mod.suppressionReason} ← ${mod.suppressedBy}`
      : (mod.suppressionReason ?? 'ignored');
    const ignored = locale === 'ru' ? 'не учтено' : 'ignored';
    lines.push(
      `  ${ignored}: ${formatSignedModifier(mod.modifier)} ${lbl} (${mod.type}) [${reason}]`,
    );
  }

  if (report.rollResult) {
    const natStr = report.naturalDie !== undefined ? ` (d20=${report.naturalDie})` : '';
    const degStr = report.degreeOfSuccess
      ? ` — ${locale === 'ru' ? report.degreeOfSuccess.labelRu : report.degreeOfSuccess.labelEn}`
      : '';
    lines.push(
      locale === 'ru'
        ? `  Бросок: ${report.rollResult.total}${natStr}${degStr}`
        : `  Roll: ${report.rollResult.total}${natStr}${degStr}`,
    );
  }

  return lines;
}
