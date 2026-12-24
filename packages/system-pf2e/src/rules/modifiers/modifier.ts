import type { AttributeSlug, DamageCategory, DamageType } from '../../constants/index.js';
import {
  buildPredicateValueIndex,
  explainPredicate,
  type PredicateEvaluationTrace,
  type RawPredicate,
} from './predicate.js';

/**
 * Strict PF2e Remaster Modifier Stacking Engine:
 * - Modifier types: `ability`, `proficiency`, `status`, `circumstance`, `item`, `untyped`.
 * - Within `status`, `circumstance`, and `item`: ONLY the single highest bonus (> 0) and
 *   ONLY the single worst penalty (< 0) apply. Losing modifiers are kept with
 *   `ignored: true`, `suppressionReason`, and `suppressedBy` for transparent Roll Inspector output.
 * - `untyped` penalties (< 0) ALWAYS stack (MAP, range penalty, encumbered penalties, etc.).
 * - `untyped` bonuses (> 0) do NOT stack unless explicitly flagged `stackable: true`.
 * - Predicates are evaluated against active `RollOptions` with full trace capture.
 */

export const MODIFIER_TYPES = [
  'ability',
  'proficiency',
  'status',
  'circumstance',
  'item',
  'untyped',
] as const;
export type ModifierType = (typeof MODIFIER_TYPES)[number];

export type ModifierSuppressionReason =
  null | 'disabled' | 'predicate-failed' | 'stacking-bonus' | 'stacking-penalty';

export interface Pf2eModifierInput {
  readonly slug: string;
  readonly label: string;
  readonly labelRu?: string;
  readonly labelEn?: string;
  readonly modifier: number;
  readonly type: ModifierType;
  readonly ability?: AttributeSlug | null;
  readonly selector?: string;
  readonly predicate?: RawPredicate;
  readonly enabled?: boolean;
  /** Allows positive `untyped` bonuses to stack when explicitly required by a special rule. */
  readonly stackable?: boolean;
  readonly source?: string;
  readonly damageType?: DamageType | null;
  readonly damageCategory?: DamageCategory | null;
  readonly critical?: boolean | null;
  readonly hideIfDisabled?: boolean;
  readonly tags?: readonly string[];
  /** Formula with `@weapon`: known only for a particular attack, 0 everywhere else. */
  readonly weaponValue?: { readonly value: unknown; readonly context: unknown };
}

export interface ResolvedPf2eModifier {
  readonly slug: string;
  readonly label: string;
  readonly labelRu?: string;
  readonly labelEn?: string;
  readonly modifier: number;
  readonly type: ModifierType;
  readonly ability: AttributeSlug | null;
  readonly selector?: string;
  readonly predicate: RawPredicate;
  readonly enabled: boolean;
  readonly ignored: boolean;
  readonly suppressionReason: ModifierSuppressionReason;
  readonly suppressedBy: string | null;
  readonly predicateTrace?: PredicateEvaluationTrace;
  readonly stackable: boolean;
  readonly source?: string;
  readonly damageType: DamageType | null;
  readonly damageCategory: DamageCategory | null;
  readonly critical: boolean | null;
  readonly hideIfDisabled: boolean;
  readonly tags: readonly string[];
}

export interface StatisticModifierResult {
  readonly slug: string;
  readonly label: string;
  readonly totalModifier: number;
  readonly dc: number;
  readonly modifiers: readonly ResolvedPf2eModifier[];
  readonly appliedModifiers: readonly ResolvedPf2eModifier[];
  readonly suppressedModifiers: readonly ResolvedPf2eModifier[];
  readonly rollOptions: readonly string[];
}

export interface ResolveModifiersOptions {
  /** Base value added before modifiers (e.g. `0` for checks, `10` for AC). Default `0`. */
  readonly baseValue?: number;
  /** Whether to capture detailed predicate traces (default `true`). */
  readonly captureTraces?: boolean;
}

const TYPED_NON_STACKING = new Set<ModifierType>(['status', 'circumstance', 'item']);

interface MutableResolved {
  readonly input: Pf2eModifierInput;
  enabled: boolean;
  ignored: boolean;
  suppressionReason: ModifierSuppressionReason;
  suppressedBy: string | null;
  predicateTrace?: PredicateEvaluationTrace;
}

/**
 * Resolves a list of PF2e modifiers against `rollOptions`, enforcing strict PF2e stacking rules
 * and returning complete applied/suppressed diagnostics.
 */
export function resolveStatisticModifiers(
  slug: string,
  label: string,
  modifiers: readonly Pf2eModifierInput[],
  rollOptions: ReadonlySet<string> | readonly string[] = new Set<string>(),
  options: ResolveModifiersOptions = {},
): StatisticModifierResult {
  const optionSet = rollOptions instanceof Set ? rollOptions : new Set(rollOptions);
  const valueIndex = buildPredicateValueIndex(optionSet);
  const captureTraces = options.captureTraces ?? true;
  const baseValue = options.baseValue ?? 0;

  const working: MutableResolved[] = modifiers.map((input) => {
    if (input.enabled === false) {
      return {
        input,
        enabled: false,
        ignored: true,
        suppressionReason: 'disabled',
        suppressedBy: null,
      };
    }

    const pred = input.predicate;
    if (pred && pred.length > 0) {
      const trace = explainPredicate(pred, optionSet, valueIndex);
      if (!trace.passed) {
        return {
          input,
          enabled: false,
          ignored: true,
          suppressionReason: 'predicate-failed',
          suppressedBy: null,
          predicateTrace: captureTraces ? trace : undefined,
        };
      }
      return {
        input,
        enabled: true,
        ignored: false,
        suppressionReason: null,
        suppressedBy: null,
        predicateTrace: captureTraces ? trace : undefined,
      };
    }

    return {
      input,
      enabled: true,
      ignored: false,
      suppressionReason: null,
      suppressedBy: null,
    };
  });

  // Track best active bonus / worst active penalty per non-stacking type
  const bestBonusByType = new Map<ModifierType, MutableResolved>();
  const worstPenaltyByType = new Map<ModifierType, MutableResolved>();

  // Track single best ability & proficiency modifiers if multiple are supplied
  let bestAbility: MutableResolved | null = null;
  let bestProficiency: MutableResolved | null = null;
  let bestUntypedBonus: MutableResolved | null = null;

  for (const item of working) {
    if (item.ignored) continue;

    const { type, modifier, stackable } = item.input;

    if (type === 'ability') {
      if (!bestAbility) {
        bestAbility = item;
      } else if (modifier > bestAbility.input.modifier) {
        bestAbility.ignored = true;
        bestAbility.suppressionReason = 'stacking-bonus';
        bestAbility.suppressedBy = item.input.slug;
        bestAbility = item;
      } else {
        item.ignored = true;
        item.suppressionReason = 'stacking-bonus';
        item.suppressedBy = bestAbility.input.slug;
      }
      continue;
    }

    if (type === 'proficiency') {
      if (!bestProficiency) {
        bestProficiency = item;
      } else if (modifier > bestProficiency.input.modifier) {
        bestProficiency.ignored = true;
        bestProficiency.suppressionReason = 'stacking-bonus';
        bestProficiency.suppressedBy = item.input.slug;
        bestProficiency = item;
      } else {
        item.ignored = true;
        item.suppressionReason = 'stacking-bonus';
        item.suppressedBy = bestProficiency.input.slug;
      }
      continue;
    }

    if (TYPED_NON_STACKING.has(type)) {
      if (modifier > 0) {
        const current = bestBonusByType.get(type);
        if (!current) {
          bestBonusByType.set(type, item);
        } else if (modifier > current.input.modifier) {
          current.ignored = true;
          current.suppressionReason = 'stacking-bonus';
          current.suppressedBy = item.input.slug;
          bestBonusByType.set(type, item);
        } else {
          item.ignored = true;
          item.suppressionReason = 'stacking-bonus';
          item.suppressedBy = current.input.slug;
        }
      } else if (modifier < 0) {
        const current = worstPenaltyByType.get(type);
        if (!current) {
          worstPenaltyByType.set(type, item);
        } else if (modifier < current.input.modifier) {
          current.ignored = true;
          current.suppressionReason = 'stacking-penalty';
          current.suppressedBy = item.input.slug;
          worstPenaltyByType.set(type, item);
        } else {
          item.ignored = true;
          item.suppressionReason = 'stacking-penalty';
          item.suppressedBy = current.input.slug;
        }
      }
      continue;
    }

    // `untyped` modifiers:
    // - Penalties (< 0) ALWAYS stack in PF2e!
    // - Bonuses (> 0) do NOT stack unless `stackable: true`!
    if (type === 'untyped' && modifier > 0 && !stackable) {
      if (!bestUntypedBonus) {
        bestUntypedBonus = item;
      } else if (modifier > bestUntypedBonus.input.modifier) {
        bestUntypedBonus.ignored = true;
        bestUntypedBonus.suppressionReason = 'stacking-bonus';
        bestUntypedBonus.suppressedBy = item.input.slug;
        bestUntypedBonus = item;
      } else {
        item.ignored = true;
        item.suppressionReason = 'stacking-bonus';
        item.suppressedBy = bestUntypedBonus.input.slug;
      }
    }
  }

  let total = baseValue;
  const resolved: ResolvedPf2eModifier[] = [];
  const applied: ResolvedPf2eModifier[] = [];
  const suppressed: ResolvedPf2eModifier[] = [];

  for (const w of working) {
    const rec: ResolvedPf2eModifier = {
      slug: w.input.slug,
      label: w.input.label,
      labelRu: w.input.labelRu,
      labelEn: w.input.labelEn,
      modifier: w.input.modifier,
      type: w.input.type,
      ability: w.input.ability ?? null,
      selector: w.input.selector,
      predicate: w.input.predicate ?? [],
      enabled: w.enabled,
      ignored: w.ignored,
      suppressionReason: w.suppressionReason,
      suppressedBy: w.suppressedBy,
      predicateTrace: w.predicateTrace,
      stackable: w.input.stackable ?? false,
      source: w.input.source,
      damageType: w.input.damageType ?? null,
      damageCategory: w.input.damageCategory ?? null,
      critical: w.input.critical ?? null,
      hideIfDisabled: w.input.hideIfDisabled ?? false,
      tags: w.input.tags ?? [],
    };
    resolved.push(rec);
    if (!rec.ignored) {
      total += rec.modifier;
      applied.push(rec);
    } else {
      suppressed.push(rec);
    }
  }

  return {
    slug,
    label,
    totalModifier: total,
    dc: baseValue === 10 ? total : 10 + total,
    modifiers: resolved,
    appliedModifiers: applied,
    suppressedModifiers: suppressed,
    rollOptions: Array.from(optionSet).sort(),
  };
}

/**
 * Convenience stateful wrapper around `resolveStatisticModifiers` mirroring PF2e `StatisticModifier`.
 */
export class StatisticModifier {
  public readonly slug: string;
  public readonly label: string;
  private readonly items: Pf2eModifierInput[];

  constructor(slug: string, label: string, modifiers: readonly Pf2eModifierInput[] = []) {
    this.slug = slug;
    this.label = label;
    this.items = [...modifiers];
  }

  push(...mods: Pf2eModifierInput[]): this {
    this.items.push(...mods);
    return this;
  }

  resolve(
    rollOptions?: ReadonlySet<string> | readonly string[],
    options?: ResolveModifiersOptions,
  ): StatisticModifierResult {
    return resolveStatisticModifiers(this.slug, this.label, this.items, rollOptions, options);
  }
}
