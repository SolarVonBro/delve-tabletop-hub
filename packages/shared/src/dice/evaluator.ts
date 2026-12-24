import { FORBIDDEN_KEYS } from '../schema/index.js';
import type { RollMode } from '../documents/index.js';
import {
  damageFormulaParts,
  hasD20,
  looksLikeDamage,
  namesDamage,
  rollDamageParts,
  type DamageFormulaPart,
  type DamageVocabulary,
} from './damage.js';
import { applyDieModifiers, applyPoolModifiers, rollSingleDie } from './modifiers.js';
import { parseFormula, type AstNode } from './parser.js';
import { defaultCryptoRng, SeededRandomSource, type RandomSource } from './rng.js';
import {
  DiceError,
  type EvaluatedPoolEntry,
  type EvaluatedTerm,
  type FlavorBreakdown,
  type ParsedRollCommand,
  type RollEvaluationOptions,
  type RollResult,
} from './types.js';

const DEFAULT_MAX_DICE_PER_TERM = 1000;
const DEFAULT_MAX_TOTAL_DICE = 5000;
const DEFAULT_MAX_MODIFIER_ITERATIONS = 1000;

type MathFunction = (...args: number[]) => number;

const MATH_FUNCTIONS: Record<string, { minArgs: number; maxArgs: number; fn: MathFunction }> = {
  floor: { minArgs: 1, maxArgs: 1, fn: (a) => Math.floor(a!) },
  ceil: { minArgs: 1, maxArgs: 1, fn: (a) => Math.ceil(a!) },
  round: { minArgs: 1, maxArgs: 1, fn: (a) => Math.round(a!) },
  trunc: { minArgs: 1, maxArgs: 1, fn: (a) => Math.trunc(a!) },
  abs: { minArgs: 1, maxArgs: 1, fn: (a) => Math.abs(a!) },
  sign: { minArgs: 1, maxArgs: 1, fn: (a) => Math.sign(a!) },
  sqrt: { minArgs: 1, maxArgs: 1, fn: (a) => Math.sqrt(a!) },
  min: { minArgs: 1, maxArgs: Infinity, fn: (...args) => Math.min(...args) },
  max: { minArgs: 1, maxArgs: Infinity, fn: (...args) => Math.max(...args) },
  pow: { minArgs: 2, maxArgs: 2, fn: (a, b) => Math.pow(a!, b!) },
  clamp: {
    minArgs: 3,
    maxArgs: 3,
    fn: (val, lo, hi) => Math.min(Math.max(val!, lo!), hi!),
  },
};

interface EvalContext {
  data: Record<string, unknown>;
  rng: RandomSource;
  strictVariables: boolean;
  maxDicePerTerm: number;
  maxTotalDice: number;
  maxModifierIterations: number;
  totalDiceRolled: number;
}

interface EvalValue {
  value: number;
  terms: EvaluatedTerm[];
  flavorTotals: Map<string, number>;
  normalized: string;
}

function addFlavorTotals(target: Map<string, number>, source: Map<string, number>, sign = 1): void {
  for (const [flavor, amount] of source.entries()) {
    target.set(flavor, (target.get(flavor) ?? 0) + amount * sign);
  }
}

function attachFlavors(
  value: number,
  flavors: readonly string[],
  existing: Map<string, number>,
): Map<string, number> {
  if (flavors.length === 0) return existing;
  const result = new Map(existing);
  for (const flavor of flavors) {
    result.set(flavor, (result.get(flavor) ?? 0) + value);
  }
  return result;
}

function resolveVariable(path: string, data: Record<string, unknown>, strict: boolean): number {
  const segments = path.split('.');
  let current: unknown = data;
  for (const seg of segments) {
    if (FORBIDDEN_KEYS.has(seg)) {
      throw new DiceError('UNSAFE_VARIABLE', `Forbidden variable segment "${seg}" in "@${path}"`);
    }
    if (
      current !== null &&
      typeof current === 'object' &&
      Object.prototype.hasOwnProperty.call(current, seg)
    ) {
      current = (current as Record<string, unknown>)[seg];
    } else {
      if (strict) {
        throw new DiceError('UNKNOWN_VARIABLE', `Variable "@${path}" was not found in roll data`);
      }
      return 0;
    }
  }
  if (typeof current === 'number' && Number.isFinite(current)) {
    return current;
  }
  if (typeof current === 'boolean') {
    return current ? 1 : 0;
  }
  if (typeof current === 'string' && current.trim() !== '') {
    const parsed = Number(current);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (strict) {
    throw new DiceError('UNKNOWN_VARIABLE', `Variable "@${path}" does not resolve to a number`);
  }
  return 0;
}

function evalNode(node: AstNode, ctx: EvalContext): EvalValue {
  switch (node.type) {
    case 'Number': {
      const flavorTotals = attachFlavors(node.value, node.flavors, new Map());
      const tagStr = node.flavors.length ? `[${node.flavors.join(', ')}]` : '';
      return {
        value: node.value,
        terms: [
          {
            kind: 'number',
            expression: `${node.value}${tagStr}`,
            value: node.value,
            flavors: [...node.flavors],
          },
        ],
        flavorTotals,
        normalized: `${node.value}${tagStr}`,
      };
    }

    case 'Variable': {
      const resolved = resolveVariable(node.path, ctx.data, ctx.strictVariables);
      const flavorTotals = attachFlavors(resolved, node.flavors, new Map());
      const tagStr = node.flavors.length ? `[${node.flavors.join(', ')}]` : '';
      return {
        value: resolved,
        terms: [
          {
            kind: 'number',
            expression: `${resolved}${tagStr}`,
            value: resolved,
            flavors: [...node.flavors],
          },
        ],
        flavorTotals,
        normalized: `${resolved}${tagStr}`,
      };
    }

    case 'Dice': {
      const countEval = evalNode(node.count, ctx);
      const count = Math.trunc(countEval.value);
      if (count < 0) {
        throw new DiceError('INVALID_DICE', `Dice count cannot be negative (${count})`);
      }
      if (node.faces !== 'F' && (!Number.isInteger(node.faces) || node.faces < 1)) {
        throw new DiceError('INVALID_DICE', `Invalid die faces "${node.faces}"`);
      }
      if (count > ctx.maxDicePerTerm) {
        throw new DiceError(
          'DICE_LIMIT_EXCEEDED',
          `Dice count ${count} exceeds limit of ${ctx.maxDicePerTerm} per term`,
        );
      }
      if (ctx.totalDiceRolled + count > ctx.maxTotalDice) {
        throw new DiceError(
          'DICE_LIMIT_EXCEEDED',
          `Total dice count exceeds limit of ${ctx.maxTotalDice}`,
        );
      }
      ctx.totalDiceRolled += count;

      const initial = [];
      for (let i = 0; i < count; i++) {
        initial.push(rollSingleDie(node.faces, ctx.rng));
      }

      const applied = applyDieModifiers(
        initial,
        node.faces,
        node.modifiers,
        ctx.rng,
        ctx.maxModifierIterations,
      );

      const modStr = node.modifiers.map((m) => m.raw).join('');
      const tagStr = node.flavors.length ? `[${node.flavors.join(', ')}]` : '';
      const expression = `${count}d${node.faces}${modStr}${tagStr}`;
      const flavorTotals = attachFlavors(applied.total, node.flavors, new Map());

      return {
        value: applied.total,
        terms: [
          {
            kind: 'die',
            expression,
            count,
            faces: node.faces,
            modifiers: node.modifiers.map((m) => m.raw),
            results: applied.results,
            total: applied.total,
            isCountMode: applied.isCountMode,
            flavors: [...node.flavors],
          },
        ],
        flavorTotals,
        normalized: expression,
      };
    }

    case 'Pool': {
      const entries: EvaluatedPoolEntry[] = [];
      const itemNorms: string[] = [];
      for (const item of node.items) {
        const res = evalNode(item, ctx);
        entries.push({
          expression: res.normalized,
          total: res.value,
          active: true,
          terms: res.terms,
        });
        itemNorms.push(res.normalized);
      }
      const applied = applyPoolModifiers(entries, node.modifiers);
      const modStr = node.modifiers.map((m) => m.raw).join('');
      const tagStr = node.flavors.length ? `[${node.flavors.join(', ')}]` : '';
      const expression = `{${itemNorms.join(', ')}}${modStr}${tagStr}`;
      const flavorTotals = attachFlavors(applied.total, node.flavors, new Map());

      return {
        value: applied.total,
        terms: [
          {
            kind: 'pool',
            expression,
            modifiers: node.modifiers.map((m) => m.raw),
            entries: applied.entries,
            total: applied.total,
            isCountMode: applied.isCountMode,
            flavors: [...node.flavors],
          },
        ],
        flavorTotals,
        normalized: expression,
      };
    }

    case 'Group': {
      const inner = evalNode(node.expr, ctx);
      const flavorTotals =
        node.flavors.length > 0
          ? attachFlavors(inner.value, node.flavors, inner.flavorTotals)
          : inner.flavorTotals;
      const tagStr = node.flavors.length ? `[${node.flavors.join(', ')}]` : '';
      return {
        value: inner.value,
        terms: inner.terms,
        flavorTotals,
        normalized: `(${inner.normalized})${tagStr}`,
      };
    }

    case 'Call': {
      const spec = MATH_FUNCTIONS[node.name];
      if (!spec) {
        throw new DiceError('UNKNOWN_FUNCTION', `Unknown math function "${node.name}"`);
      }
      if (node.args.length < spec.minArgs || node.args.length > spec.maxArgs) {
        throw new DiceError(
          'SYNTAX_ERROR',
          `Function "${node.name}" expects between ${spec.minArgs} and ${spec.maxArgs} arguments`,
        );
      }
      const evaluatedArgs = node.args.map((a) => evalNode(a, ctx));
      const val = spec.fn(...evaluatedArgs.map((a) => a.value));
      if (!Number.isFinite(val)) {
        throw new DiceError('SYNTAX_ERROR', `Function "${node.name}" returned a non-finite value`);
      }
      const terms = evaluatedArgs.flatMap((a) => a.terms);
      const flavorTotals = attachFlavors(val, node.flavors, new Map());
      const tagStr = node.flavors.length ? `[${node.flavors.join(', ')}]` : '';
      return {
        value: val,
        terms,
        flavorTotals,
        normalized: `${node.name}(${evaluatedArgs.map((a) => a.normalized).join(', ')})${tagStr}`,
      };
    }

    case 'Unary': {
      const arg = evalNode(node.arg, ctx);
      let val: number;
      const flavorTotals = new Map<string, number>();
      if (node.op === '-') {
        val = -arg.value;
        addFlavorTotals(flavorTotals, arg.flavorTotals, -1);
      } else if (node.op === '+') {
        val = +arg.value;
        addFlavorTotals(flavorTotals, arg.flavorTotals, 1);
      } else {
        val = arg.value === 0 ? 1 : 0;
      }
      const mergedFlavors = attachFlavors(val, node.flavors, flavorTotals);
      return {
        value: val,
        terms: arg.terms,
        flavorTotals: mergedFlavors,
        normalized: `${node.op}${arg.normalized}`,
      };
    }

    case 'Binary': {
      const left = evalNode(node.left, ctx);
      const right = evalNode(node.right, ctx);
      let val: number;
      const flavorTotals = new Map<string, number>();

      switch (node.op) {
        case '+':
          val = left.value + right.value;
          addFlavorTotals(flavorTotals, left.flavorTotals, 1);
          addFlavorTotals(flavorTotals, right.flavorTotals, 1);
          break;
        case '-':
          val = left.value - right.value;
          addFlavorTotals(flavorTotals, left.flavorTotals, 1);
          addFlavorTotals(flavorTotals, right.flavorTotals, -1);
          break;
        case '*':
          val = left.value * right.value;
          if (left.flavorTotals.size > 0 && right.flavorTotals.size === 0) {
            addFlavorTotals(flavorTotals, left.flavorTotals, right.value);
          } else if (right.flavorTotals.size > 0 && left.flavorTotals.size === 0) {
            addFlavorTotals(flavorTotals, right.flavorTotals, left.value);
          }
          break;
        case '/':
          if (right.value === 0) {
            throw new DiceError('DIVISION_BY_ZERO', 'Division by zero in dice formula');
          }
          val = left.value / right.value;
          if (left.flavorTotals.size > 0 && right.flavorTotals.size === 0) {
            addFlavorTotals(flavorTotals, left.flavorTotals, 1 / right.value);
          }
          break;
        case '%':
          if (right.value === 0) {
            throw new DiceError('DIVISION_BY_ZERO', 'Modulo by zero in dice formula');
          }
          val = left.value % right.value;
          break;
        case '^':
          val = Math.pow(left.value, right.value);
          break;
        case '==':
          val = left.value === right.value ? 1 : 0;
          break;
        case '!=':
          val = left.value !== right.value ? 1 : 0;
          break;
        case '<':
          val = left.value < right.value ? 1 : 0;
          break;
        case '<=':
          val = left.value <= right.value ? 1 : 0;
          break;
        case '>':
          val = left.value > right.value ? 1 : 0;
          break;
        case '>=':
          val = left.value >= right.value ? 1 : 0;
          break;
        case '&&':
          val = left.value !== 0 && right.value !== 0 ? 1 : 0;
          break;
        case '||':
          val = left.value !== 0 || right.value !== 0 ? 1 : 0;
          break;
        default:
          throw new DiceError('SYNTAX_ERROR', `Unsupported operator "${node.op}"`);
      }

      if (!Number.isFinite(val)) {
        throw new DiceError('SYNTAX_ERROR', `Expression produced non-finite value`);
      }

      return {
        value: val,
        terms: [...left.terms, ...right.terms],
        flavorTotals,
        normalized: `${left.normalized} ${node.op} ${right.normalized}`,
      };
    }

    case 'Ternary': {
      const cond = evalNode(node.condition, ctx);
      const branch =
        cond.value !== 0 ? evalNode(node.consequent, ctx) : evalNode(node.alternate, ctx);
      const flavorTotals = attachFlavors(branch.value, node.flavors, branch.flavorTotals);
      return {
        value: branch.value,
        terms: [...cond.terms, ...branch.terms],
        flavorTotals,
        normalized: `(${cond.normalized} ? ${branch.normalized})`,
      };
    }
  }
}

const COMMAND_PREFIXES: Array<{ regex: RegExp; mode: RollMode }> = [
  { regex: /^\/(?:r|roll|б|бросок)\s+/i, mode: 'public' },
  { regex: /^\/(?:gmr|gmroll|гм|мастеру)\s+/i, mode: 'gmroll' },
  { regex: /^\/(?:br|broll|blindroll|слепой)\s+/i, mode: 'blindroll' },
  { regex: /^\/(?:sr|sroll|selfroll|себе)\s+/i, mode: 'selfroll' },
];

/**
 * Parses slash-commands (EN + RU) and optional `# flavor comment`:
 * e.g. `/б 2к6[огонь] + 4 # Огненный клинок` or `/blindroll 1d20+7 # Скрытность`
 */
export function parseRollCommand(input: string): ParsedRollCommand {
  const trimmed = input.trim();
  let mode: RollMode = 'public';
  let rest = trimmed;
  let isRollCommand = false;

  for (const entry of COMMAND_PREFIXES) {
    const match = entry.regex.exec(trimmed);
    if (match) {
      mode = entry.mode;
      rest = trimmed.slice(match[0].length).trim();
      isRollCommand = true;
      break;
    }
  }

  let formula = rest;
  let flavor = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx !== -1) {
    formula = rest.slice(0, hashIdx).trim();
    flavor = rest.slice(hashIdx + 1).trim();
  }

  return { mode, formula, flavor, isRollCommand };
}

/** Vocabulary of the running game system, for every engine without one of its own. */
let systemVocabulary: DamageVocabulary | null = null;

/** Damage types of the game system: from then on damage is rolled by types. */
export function setSystemDamageVocabulary(vocabulary: DamageVocabulary | null): void {
  systemVocabulary = vocabulary;
}

export class DiceEngine {
  private readonly defaultRng: RandomSource;
  private vocabulary: DamageVocabulary | null = null;

  constructor(defaultRng: RandomSource = defaultCryptoRng) {
    this.defaultRng = defaultRng;
  }

  setDamageVocabulary(vocabulary: DamageVocabulary | null): void {
    this.vocabulary = vocabulary;
  }

  /** A damage formula by types, without rolling it. */
  damageParts(formula: string): DamageFormulaPart[] {
    const vocabulary = this.vocabulary ?? systemVocabulary;
    return vocabulary ? damageFormulaParts(formula, vocabulary) : [];
  }

  validate(formula: string): { valid: true } | { valid: false; error: DiceError } {
    try {
      parseFormula(formula);
      return { valid: true };
    } catch (err) {
      if (err instanceof DiceError) {
        return { valid: false, error: err };
      }
      return {
        valid: false,
        error: new DiceError('SYNTAX_ERROR', err instanceof Error ? err.message : String(err)),
      };
    }
  }

  roll(formulaOrCommand: string, options: RollEvaluationOptions = {}): RollResult {
    const parsedCmd = parseRollCommand(formulaOrCommand);
    const formula = parsedCmd.formula;
    const mode = options.mode ?? parsedCmd.mode;
    const flavorText = options.flavor ?? parsedCmd.flavor;

    const rng =
      options.rng ??
      (options.seed !== undefined ? new SeededRandomSource(options.seed) : this.defaultRng);

    const ast = parseFormula(formula);
    const ctx: EvalContext = {
      data: options.data ?? {},
      rng,
      strictVariables: options.strictVariables ?? false,
      maxDicePerTerm: options.maxDicePerTerm ?? DEFAULT_MAX_DICE_PER_TERM,
      maxTotalDice: options.maxTotalDice ?? DEFAULT_MAX_TOTAL_DICE,
      maxModifierIterations: options.maxModifierIterations ?? DEFAULT_MAX_MODIFIER_ITERATIONS,
      totalDiceRolled: 0,
    };

    const vocabulary = this.vocabulary ?? systemVocabulary;
    const isDamage =
      vocabulary !== null &&
      (options.damage ?? (looksLikeDamage(ast) || (!hasD20(ast) && namesDamage(ast, vocabulary))));
    if (vocabulary && isDamage) {
      const { damage, terms } = rollDamageParts(ast, vocabulary, (node) => evalNode(node, ctx), {
        evaluatePersistent: options.evaluatePersistent,
      });
      return {
        formula,
        normalizedFormula: damage.parts.map((part) => part.formula).join(' + '),
        total: damage.total,
        terms,
        flavors: damage.parts.map((part) => ({ flavor: part.type, total: part.total })),
        flavorText,
        mode,
        isDeterministic: rng.isDeterministic,
        damage,
        ...(rng.seed !== undefined ? { seed: rng.seed } : {}),
        timestamp: Date.now(),
      };
    }

    const evaluated = evalNode(ast, ctx);
    const flavors: FlavorBreakdown[] = Array.from(evaluated.flavorTotals.entries()).map(
      ([flavor, total]) => ({ flavor, total }),
    );

    return {
      formula,
      normalizedFormula: evaluated.normalized,
      total: evaluated.value,
      terms: evaluated.terms,
      flavors,
      flavorText,
      mode,
      isDeterministic: rng.isDeterministic,
      ...(rng.seed !== undefined ? { seed: rng.seed } : {}),
      timestamp: Date.now(),
    };
  }

  /**
   * Evaluates inline rolls in journal/chat text such as `[[/r 2d6+3]]` or `[[2к6[огонь]]]`.
   */
  evaluateInlineRolls(
    text: string,
    options: RollEvaluationOptions = {},
  ): { text: string; rolls: RollResult[] } {
    const rolls: RollResult[] = [];
    const replaced = text.replace(/\[\[(.+?)\]\]/g, (_full, inner: string) => {
      const result = this.roll(inner.trim(), options);
      rolls.push(result);
      return String(result.total);
    });
    return { text: replaced, rolls };
  }
}

export const defaultDiceEngine = new DiceEngine();

export function rollDice(formulaOrCommand: string, options?: RollEvaluationOptions): RollResult {
  return defaultDiceEngine.roll(formulaOrCommand, options);
}
