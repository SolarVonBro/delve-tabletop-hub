import { DiceEngine } from '@delve/shared';
import type { BracketedValue, ResolvableValue, RuleChangeMode } from './types.js';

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
  readonly selections: Readonly<Record<string, unknown>>;
  /** Names of answers that were typed in. */
  readonly selectionLabels?: Readonly<Record<string, string>>;
  readonly itemId?: string;
  readonly itemName?: string;
  readonly itemDescription?: string;
  /** Items the item granted, by the flag of the rule. */
  readonly itemGrants?: Readonly<Record<string, { readonly id: string }>>;
  /** Counter value of the effect the rule belongs to. */
  readonly itemBadge?: number;
  /** `flags.system` of the actor, as the rules processed so far have set them. */
  readonly actorFlags?: Readonly<Record<string, unknown>>;
  /** `weapon`, `spell`, `target` of the roll being prepared; `actor`: further system data of the actor. */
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

const COMPARE: Readonly<Record<string, string>> = {
  gte: '>=',
  gt: '>',
  lte: '<=',
  lt: '<',
  eq: '==',
  ne: '!=',
  and: '&&',
  or: '||',
};

interface MathCall {
  readonly name: string;
  readonly start: number;
  /** Index of the closing bracket. */
  readonly end: number;
  readonly args: readonly string[];
}

function findCall(expr: string, names: RegExp): MathCall | null {
  const call = names.exec(expr);
  if (!call) return null;
  const args: string[] = [];
  let depth = 0;
  let from = call.index + call[0].length;
  for (let i = from; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ')') {
      args.push(expr.slice(from, i).trim());
      return { name: call[1]!, start: call.index, end: i, args };
    } else if (ch === ',' && depth === 0) {
      args.push(expr.slice(from, i).trim());
      from = i + 1;
    }
  }
  return null;
}

/**
 * `ternary(gte(a, b), c, d)` in the notation of our dice engine: `((a)>=(b)?(c):(d))`. The branches of
 * `match(when(a, b), when(c, d), e)` are tried one after another.
 */
export function rewriteMathCalls(expr: string): string {
  const call = findCall(expr, /\b(ternary|match|btwn|gte|gt|lte|lt|eq|ne|and|or)\(/);
  if (!call) return expr;
  const wrap = (arg: string): string => `(${rewriteMathCalls(arg)})`;
  const { name, args } = call;
  let body: string;
  if (name === 'match') {
    body = args.reduceRight((rest, arg) => {
      const branch = findCall(arg, /^(when)\(/);
      return branch
        ? `(${wrap(branch.args[0]!)}?${wrap(branch.args[1] ?? '0')}:${rest})`
        : wrap(arg);
    }, '0');
  } else if (name === 'ternary') {
    body = `${wrap(args[0]!)}?${wrap(args[1] ?? '0')}:${wrap(args[2] ?? '0')}`;
  } else if (name === 'btwn') {
    const val = wrap(args[0]!);
    body = `${val}>=${wrap(args[1] ?? '0')}&&${val}<=${wrap(args[2] ?? '0')}`;
  } else body = args.map(wrap).join(COMPARE[name]!);
  return `${expr.slice(0, call.start)}(${body})${rewriteMathCalls(expr.slice(call.end + 1))}`;
}

function readPath(root: unknown, path: string): unknown {
  let cursor = root;
  for (const key of path.split('.')) {
    if (typeof cursor !== 'object' || cursor === null) return undefined;
    if (!Object.prototype.hasOwnProperty.call(cursor, key)) return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

function resolveFieldPath(path: string, ctx: RuleValueContext): unknown {
  const clean = path.trim();
  if (clean.startsWith('selection:')) return ctx.selections[clean.slice('selection:'.length)];
  if (ctx.extraData && Object.prototype.hasOwnProperty.call(ctx.extraData, clean)) {
    return ctx.extraData[clean];
  }
  const ref = /^@?(actor|item|weapon|spell|blast|target|armor)[|.](.+)$/.exec(clean);
  if (!ref) return undefined;
  const root = ref[1]!;
  const rest = ref[2]!;
  if (root === 'weapon' || root === 'spell' || root === 'blast' || root === 'target') {
    return readPath(ctx.extraData?.[root], rest);
  }
  if (root === 'armor') return readPath(ctx.extraData?.actor, `armor.${rest}`);

  const answer = /(?:^|\.)rulesSelectionLabels\.(.+)$/.exec(rest)?.[1];
  if (answer) return ctx.selectionLabels?.[answer];
  const selection = /(?:^|\.)rules[Ss]elections\.(.+)$/.exec(rest)?.[1];
  if (selection) return ctx.selections[selection] ?? readPath(ctx.selections, selection);
  const own = rest.replace(/^system\./, '');
  if (root === 'item') {
    if (own === 'level' || own === 'level.value') return ctx.itemLevel;
    if (own === 'id' || own === '_id') return ctx.itemId;
    if (own === 'badge.value') return ctx.itemBadge;
    if (own === 'name') return ctx.itemName;
    if (own === 'description' || own === 'description.value') return ctx.itemDescription;
    const grant = /^flags\.(?:system|pf2e)\.itemGrants\.(.+)$/.exec(own)?.[1];
    return grant ? readPath(ctx.itemGrants, grant) : undefined;
  }
  if (own === 'level' || own === 'details.level.value') return ctx.actorLevel;
  const ability = /^abilities\.(\w+)(?:\.mod)?$/.exec(own)?.[1];
  if (ability) return ctx.abilities[ability] ?? 0;
  const flag = /^flags\.(?:system|pf2e)\.(.+)$/.exec(rest)?.[1];
  if (flag) return readPath(ctx.actorFlags, flag);
  return readPath(ctx.extraData?.actor, own);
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

/** Resolves the `{...}` references inside the statements of a predicate. */
export function interpolatePredicate<T>(value: T, ctx: RuleValueContext): T {
  if (typeof value === 'string') {
    return (value.includes('{') ? interpolateRuleString(value, ctx) : value) as T;
  }
  if (Array.isArray(value)) return value.map((v: unknown) => interpolatePredicate(v, ctx)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, interpolatePredicate(v as unknown, ctx)]),
  ) as T;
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
    // Ability modifiers are plain numbers here, and our dice engine writes comparisons as operators
    const interpolated = rewriteMathCalls(
      interpolateRuleString(raw, ctx).replace(
        /@actor\.(?:system\.)?abilities\.(\w{3})\.mod\b/g,
        '@actor.abilities.$1',
      ),
    ).trim();
    if (!interpolated) return fallback;
    const direct = Number(interpolated);
    if (Number.isFinite(direct)) return direct;

    try {
      const roll = deterministicDice.roll(interpolated, {
        data: {
          ...ctx.extraData,
          armor: (ctx.extraData?.actor as { armor?: unknown } | undefined)?.armor,
          actor: {
            ...(ctx.extraData?.actor as Record<string, unknown> | undefined),
            level: ctx.actorLevel,
            abilities: ctx.abilities,
            flags: { system: ctx.actorFlags ?? {}, pf2e: ctx.actorFlags ?? {} },
            system: {
              abilities: ctx.abilities,
              details: { level: { value: ctx.actorLevel } },
              ...(ctx.extraData?.actor as Record<string, unknown> | undefined),
            },
          },
          item: {
            level: ctx.itemLevel,
            badge: { value: ctx.itemBadge ?? 0 },
            flags: {
              system: { rulesSelections: ctx.selections },
              pf2e: { rulesSelections: ctx.selections },
            },
            system: { level: { value: ctx.itemLevel }, badge: { value: ctx.itemBadge ?? 0 } },
          },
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

export const DAMAGE_DIE_SIZES = ['d4', 'd6', 'd8', 'd10', 'd12'] as const;
export type DamageDieSize = (typeof DAMAGE_DIE_SIZES)[number];

/** A number after a rule has changed it (`AELikeRuleElement.getNewValue`). */
export function changeNumber(mode: RuleChangeMode, current: number, change: number): number {
  switch (mode) {
    case 'add':
      return current + change;
    case 'subtract':
    case 'remove':
      return current - change;
    case 'multiply':
      return Math.trunc(current * change);
    case 'upgrade':
      return Math.max(current, change);
    case 'downgrade':
      return Math.min(current, change);
    case 'override':
      return change;
  }
}

export function stepDamageDie(current: DamageDieSize, steps: number): DamageDieSize {
  const idx = DAMAGE_DIE_SIZES.indexOf(current);
  if (idx < 0) return current;
  const next = Math.max(0, Math.min(DAMAGE_DIE_SIZES.length - 1, idx + steps));
  return DAMAGE_DIE_SIZES[next]!;
}

/**
 * Safely reads or mutates a dot-path on a plain object (used by `ActiveEffectLike` & `ItemAlteration`).
 * Protects strictly against prototype pollution (`__proto__`, `constructor`, `prototype`).
 */
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export function applyDotPathChange(
  target: Record<string, unknown>,
  path: string,
  mode: RuleChangeMode,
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
    case 'subtract':
    case 'remove':
      if (typeof prev === 'number' && typeof value === 'number') {
        cursor[leaf] = prev - value;
      } else if (Array.isArray(prev)) {
        cursor[leaf] = prev.filter((v) => v !== value);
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
