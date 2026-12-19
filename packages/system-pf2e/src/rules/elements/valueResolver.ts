import { DiceEngine } from '@delve/shared';
import type { BracketedValue, ResolvableValue } from './types.js';

/**
 * Dynamic Value & Formula Resolver for PF2e Rule Elements:
 * - Resolves raw primitives, `{ brackets: [{ start?, end?, value }], field? }`,
 *   Foundry-style `{actor|level}` / `{item|flags.pf2e.rulesSelections.*}` interpolations,
 *   and mathematical expressions (`floor(@actor.level / 2)`, `max(1, @actor.abilities.con)`).
 */

export interface RuleValueContext {
  readonly actorLevel: number;
  readonly itemLevel: number;
  readonly abilities: Readonly<Record<string, number>>;
  readonly selections: Readonly<Record<string, string | number>>;
  readonly extraData?: Readonly<Record<string, unknown>>;
}

const deterministicDice = new DiceEngine();

function isBracketedValue(val: unknown): val is BracketedValue<unknown> {
  return (
    typeof val === 'object' &&
    val !== null &&
    'brackets' in val &&
    Array.isArray((val as BracketedValue).brackets)
  );
}

function resolveFieldPath(path: string, ctx: RuleValueContext): unknown {
  const clean = path.trim();
  if (clean === 'actor|level' || clean === '@actor.level' || clean === 'actor.level') {
    return ctx.actorLevel;
  }
  if (clean === 'item|level' || clean === '@item.level' || clean === 'item.level') {
    return ctx.itemLevel;
  }
  if (clean.startsWith('actor|abilities.') || clean.startsWith('@actor.abilities.')) {
    const abbr = clean.split('.').pop() ?? '';
    return ctx.abilities[abbr] ?? 0;
  }
  if (clean.includes('rulesSelections.')) {
    const flag = clean.split('rulesSelections.').pop() ?? '';
    return ctx.selections[flag];
  }
  if (clean.startsWith('selection:')) {
    return ctx.selections[clean.slice('selection:'.length)];
  }
  if (ctx.extraData && Object.prototype.hasOwnProperty.call(ctx.extraData, clean)) {
    return ctx.extraData[clean];
  }
  return undefined;
}

/**
 * Interpolates `{actor|level}` / `{item|flags.pf2e.rulesSelections.foo}` tokens inside strings.
 */
export function interpolateRuleString(template: string, ctx: RuleValueContext): string {
  return template.replace(/\{([^}]+)\}/g, (_match, expr: string) => {
    const resolved = resolveFieldPath(expr, ctx);
    return resolved !== undefined && resolved !== null ? String(resolved) : '';
  });
}

/**
 * Evaluates a numeric Rule Element value (number, bracketed table, or formula string).
 */
export function resolveRuleNumber(
  raw: ResolvableValue<number | string> | unknown,
  ctx: RuleValueContext,
  fallback = 0,
): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }

  if (isBracketedValue(raw)) {
    const fieldName = raw.field ?? 'actor|level';
    const rawFieldVal = resolveFieldPath(fieldName, ctx);
    const numField = typeof rawFieldVal === 'number' ? rawFieldVal : ctx.actorLevel;

    for (const bracket of raw.brackets) {
      const lo = bracket.start ?? -Infinity;
      const hi = bracket.end ?? Infinity;
      if (numField >= lo && numField <= hi) {
        return resolveRuleNumber(bracket.value, ctx, fallback);
      }
    }
    return fallback;
  }

  if (typeof raw === 'string') {
    const interpolated = interpolateRuleString(raw, ctx).trim();
    if (!interpolated) return fallback;
    const direct = Number(interpolated);
    if (Number.isFinite(direct)) return direct;

    try {
      const roll = deterministicDice.roll(interpolated, {
        data: {
          actor: {
            level: ctx.actorLevel,
            abilities: ctx.abilities,
          },
          item: {
            level: ctx.itemLevel,
          },
          ...ctx.extraData,
        },
      });
      return Number.isFinite(roll.total) ? roll.total : fallback;
    } catch {
      return fallback;
    }
  }

  return fallback;
}

/**
 * Evaluates a string Rule Element value (plain string, bracketed string, or `{...}` template).
 */
export function resolveRuleString(
  raw: ResolvableValue<string | number> | unknown,
  ctx: RuleValueContext,
  fallback = '',
): string {
  if (typeof raw === 'string') {
    return interpolateRuleString(raw, ctx);
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }
  if (isBracketedValue(raw)) {
    const fieldName = raw.field ?? 'actor|level';
    const rawFieldVal = resolveFieldPath(fieldName, ctx);
    const numField = typeof rawFieldVal === 'number' ? rawFieldVal : ctx.actorLevel;
    for (const bracket of raw.brackets) {
      const lo = bracket.start ?? -Infinity;
      const hi = bracket.end ?? Infinity;
      if (numField >= lo && numField <= hi) {
        return resolveRuleString(bracket.value, ctx, fallback);
      }
    }
  }
  return fallback;
}

const DIE_PROGRESSION = ['d4', 'd6', 'd8', 'd10', 'd12'] as const;
export type DamageDieSize = (typeof DIE_PROGRESSION)[number];

export function stepDamageDie(
  current: DamageDieSize,
  steps: number,
): DamageDieSize {
  const idx = DIE_PROGRESSION.indexOf(current);
  if (idx < 0) return current;
  const next = Math.max(0, Math.min(DIE_PROGRESSION.length - 1, idx + steps));
  return DIE_PROGRESSION[next]!;
}

/**
 * Safely reads or mutates a dot-path on a plain object (used by `ActiveEffectLike` & `ItemAlteration`).
 * Protects strictly against prototype pollution (`__proto__`, `constructor`, `prototype`).
 */
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export function applyDotPathChange(
  target: Record<string, unknown>,
  path: string,
  mode: 'add' | 'multiply' | 'override' | 'upgrade' | 'downgrade',
  value: unknown,
): boolean {
  const parts = path.split('.').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => FORBIDDEN_PATH_SEGMENTS.has(p))) {
    return false;
  }

  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i]!;
    const next = cursor[seg];
    if (typeof next !== 'object' || next === null || Array.isArray(next)) {
      const created: Record<string, unknown> = {};
      cursor[seg] = created;
      cursor = created;
    } else {
      cursor = next as Record<string, unknown>;
    }
  }

  const leaf = parts[parts.length - 1]!;
  const prev = cursor[leaf];

  switch (mode) {
    case 'override':
      cursor[leaf] = value;
      return true;
    case 'add':
      if (typeof prev === 'number' && typeof value === 'number') {
        cursor[leaf] = prev + value;
      } else if (Array.isArray(prev)) {
        cursor[leaf] = [...prev, value];
      } else if (typeof value === 'number') {
        cursor[leaf] = value;
      }
      return true;
    case 'multiply':
      if (typeof prev === 'number' && typeof value === 'number') {
        cursor[leaf] = prev * value;
      }
      return true;
    case 'upgrade':
      if (typeof value === 'number') {
        cursor[leaf] = typeof prev === 'number' ? Math.max(prev, value) : value;
      }
      return true;
    case 'downgrade':
      if (typeof value === 'number') {
        cursor[leaf] = typeof prev === 'number' ? Math.min(prev, value) : value;
      }
      return true;
  }
}
