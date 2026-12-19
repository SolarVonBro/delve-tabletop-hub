/**
 * PF2e Predicate AST Engine:
 * - O(1) string-flag lookup against `Set<string>` of active `RollOptions`.
 * - Full logical operators: `and`, `or`, `not`, `nand`, `nor`, `xor`.
 * - Full comparison operators: `eq`, `gt`, `gte`, `lt`, `lte` with automatic numeric/string resolution
 *   from RollOptions (e.g. `"self:level:7"` resolves `"self:level"` -> `7`).
 * - Detailed evaluation trace (`explain`) powering the PF2e Roll Inspector.
 */

export type PredicateOperand = string | number;

export type PredicateStatement =
  | string
  | { readonly and: readonly PredicateStatement[] }
  | { readonly or: readonly PredicateStatement[] }
  | { readonly not: PredicateStatement }
  | { readonly nand: readonly PredicateStatement[] }
  | { readonly nor: readonly PredicateStatement[] }
  | { readonly xor: readonly PredicateStatement[] }
  | { readonly eq: readonly [PredicateOperand, PredicateOperand] }
  | { readonly gt: readonly [PredicateOperand, PredicateOperand] }
  | { readonly gte: readonly [PredicateOperand, PredicateOperand] }
  | { readonly lt: readonly [PredicateOperand, PredicateOperand] }
  | { readonly lte: readonly [PredicateOperand, PredicateOperand] };

export type RawPredicate = readonly PredicateStatement[];

export interface PredicateTraceNode {
  readonly statement: PredicateStatement;
  readonly passed: boolean;
  readonly detail?: string;
  readonly children?: readonly PredicateTraceNode[];
}

export interface PredicateEvaluationTrace {
  readonly passed: boolean;
  readonly nodes: readonly PredicateTraceNode[];
}

export type PredicateValueIndex = ReadonlyMap<string, number | string>;

/**
 * Extracts key -> value mappings from colon-delimited RollOptions so numeric/string comparisons
 * execute in O(1) without scanning the Set per comparison.
 * Example: `"self:level:7"` -> `map.set("self:level", 7)`, `"self:size:large"` -> `map.set("self:size", "large")`.
 */
export function buildPredicateValueIndex(
  rollOptions: ReadonlySet<string>,
  explicitValues?: Readonly<Record<string, number | string>>,
): Map<string, number | string> {
  const index = new Map<string, number | string>();

  for (const opt of rollOptions) {
    const lastColon = opt.lastIndexOf(':');
    if (lastColon <= 0 || lastColon === opt.length - 1) continue;
    const key = opt.slice(0, lastColon);
    const rawVal = opt.slice(lastColon + 1);
    const numVal = Number(rawVal);
    if (rawVal.length > 0 && Number.isFinite(numVal)) {
      const existing = index.get(key);
      // Keep the highest numeric value if multiple exist (e.g. valued conditions)
      if (typeof existing !== 'number' || numVal > existing) {
        index.set(key, numVal);
      }
    } else if (!index.has(key)) {
      index.set(key, rawVal);
    }
  }

  if (explicitValues) {
    for (const [k, v] of Object.entries(explicitValues)) {
      index.set(k, v);
    }
  }

  return index;
}

function resolveOperand(
  operand: PredicateOperand,
  valueIndex: PredicateValueIndex,
  expectNumeric: boolean,
): number | string | undefined {
  if (typeof operand === 'number') return operand;

  const indexed = valueIndex.get(operand);
  if (indexed !== undefined) {
    if (expectNumeric) {
      return typeof indexed === 'number' ? indexed : undefined;
    }
    return indexed;
  }

  if (!expectNumeric) {
    // Literal string comparison RHS (e.g. `{ eq: ['self:size', 'large'] }`)
    return operand;
  }

  // Allow numeric string literal
  const parsed = Number(operand);
  if (operand.trim().length > 0 && Number.isFinite(parsed)) {
    return parsed;
  }
  return undefined;
}

function evalStatement(
  stmt: PredicateStatement,
  rollOptions: ReadonlySet<string>,
  valueIndex: PredicateValueIndex,
  collectTrace: boolean,
): PredicateTraceNode {
  if (typeof stmt === 'string') {
    const passed = rollOptions.has(stmt);
    return collectTrace
      ? { statement: stmt, passed, detail: passed ? `present: ${stmt}` : `missing: ${stmt}` }
      : { statement: stmt, passed };
  }

  if ('and' in stmt) {
    const children: PredicateTraceNode[] = [];
    let passed = true;
    for (const sub of stmt.and) {
      const res = evalStatement(sub, rollOptions, valueIndex, collectTrace);
      if (collectTrace) children.push(res);
      if (!res.passed) {
        passed = false;
        if (!collectTrace) break;
      }
    }
    return collectTrace
      ? { statement: stmt, passed, children }
      : { statement: stmt, passed };
  }

  if ('or' in stmt) {
    const children: PredicateTraceNode[] = [];
    let passed = false;
    for (const sub of stmt.or) {
      const res = evalStatement(sub, rollOptions, valueIndex, collectTrace);
      if (collectTrace) children.push(res);
      if (res.passed) {
        passed = true;
        if (!collectTrace) break;
      }
    }
    return collectTrace
      ? { statement: stmt, passed, children }
      : { statement: stmt, passed };
  }

  if ('not' in stmt) {
    const child = evalStatement(stmt.not, rollOptions, valueIndex, collectTrace);
    const passed = !child.passed;
    return collectTrace
      ? { statement: stmt, passed, children: [child] }
      : { statement: stmt, passed };
  }

  if ('nand' in stmt) {
    const children: PredicateTraceNode[] = [];
    let allPassed = true;
    for (const sub of stmt.nand) {
      const res = evalStatement(sub, rollOptions, valueIndex, collectTrace);
      if (collectTrace) children.push(res);
      if (!res.passed) {
        allPassed = false;
        if (!collectTrace) break;
      }
    }
    const passed = !allPassed;
    return collectTrace
      ? { statement: stmt, passed, children }
      : { statement: stmt, passed };
  }

  if ('nor' in stmt) {
    const children: PredicateTraceNode[] = [];
    let anyPassed = false;
    for (const sub of stmt.nor) {
      const res = evalStatement(sub, rollOptions, valueIndex, collectTrace);
      if (collectTrace) children.push(res);
      if (res.passed) {
        anyPassed = true;
        if (!collectTrace) break;
      }
    }
    const passed = !anyPassed;
    return collectTrace
      ? { statement: stmt, passed, children }
      : { statement: stmt, passed };
  }

  if ('xor' in stmt) {
    const children: PredicateTraceNode[] = [];
    let passCount = 0;
    for (const sub of stmt.xor) {
      const res = evalStatement(sub, rollOptions, valueIndex, collectTrace);
      if (collectTrace) children.push(res);
      if (res.passed) passCount++;
    }
    const passed = passCount === 1;
    return collectTrace
      ? { statement: stmt, passed, detail: `matched ${passCount} of ${stmt.xor.length}`, children }
      : { statement: stmt, passed };
  }

  if ('eq' in stmt) {
    const [rawL, rawR] = stmt.eq;
    const lhs = resolveOperand(rawL, valueIndex, false);
    const rhs = resolveOperand(rawR, valueIndex, false);
    // If lhs was a key not found in valueIndex and rawL was a string that didn't resolve,
    // check whether rawL actually existed in valueIndex; otherwise comparing e.g. 'self:level' to 5 is false.
    const lhsHasKey = typeof rawL === 'number' || valueIndex.has(rawL);
    const passed = lhsHasKey && lhs === rhs;
    return collectTrace
      ? {
          statement: stmt,
          passed,
          detail: `${String(rawL)}(${lhsHasKey ? String(lhs) : 'unset'}) === ${String(rhs)}`,
        }
      : { statement: stmt, passed };
  }

  const cmpEntries: Array<{
    op: 'gt' | 'gte' | 'lt' | 'lte';
    pair: readonly [PredicateOperand, PredicateOperand];
    fn: (a: number, b: number) => boolean;
  }> = [];

  if ('gt' in stmt) cmpEntries.push({ op: 'gt', pair: stmt.gt, fn: (a, b) => a > b });
  else if ('gte' in stmt) cmpEntries.push({ op: 'gte', pair: stmt.gte, fn: (a, b) => a >= b });
  else if ('lt' in stmt) cmpEntries.push({ op: 'lt', pair: stmt.lt, fn: (a, b) => a < b });
  else if ('lte' in stmt) cmpEntries.push({ op: 'lte', pair: stmt.lte, fn: (a, b) => a <= b });

  const cmp = cmpEntries[0];
  if (cmp) {
    const [rawL, rawR] = cmp.pair;
    const lhs = resolveOperand(rawL, valueIndex, true);
    const rhs = resolveOperand(rawR, valueIndex, true);
    const passed = typeof lhs === 'number' && typeof rhs === 'number' && cmp.fn(lhs, rhs);
    return collectTrace
      ? {
          statement: stmt,
          passed,
          detail: `${String(rawL)}(${lhs ?? 'unset'}) ${cmp.op} ${String(rawR)}(${rhs ?? 'unset'})`,
        }
      : { statement: stmt, passed };
  }

  return { statement: stmt, passed: false, detail: 'unknown predicate statement' };
}

/**
 * Evaluates a PF2e predicate array (implicit logical AND over top-level statements).
 * Empty predicate always evaluates to `true`.
 */
export function evaluatePredicate(
  statements: RawPredicate | undefined,
  rollOptions: ReadonlySet<string> | readonly string[],
  valueIndex?: PredicateValueIndex,
): boolean {
  if (!statements || statements.length === 0) return true;
  const optionSet = rollOptions instanceof Set ? rollOptions : new Set(rollOptions);
  const idx = valueIndex ?? buildPredicateValueIndex(optionSet);
  for (const stmt of statements) {
    if (!evalStatement(stmt, optionSet, idx, false).passed) {
      return false;
    }
  }
  return true;
}

/**
 * Evaluates a PF2e predicate and returns a complete structured trace for Roll Inspector diagnostics.
 */
export function explainPredicate(
  statements: RawPredicate | undefined,
  rollOptions: ReadonlySet<string> | readonly string[],
  valueIndex?: PredicateValueIndex,
): PredicateEvaluationTrace {
  if (!statements || statements.length === 0) {
    return { passed: true, nodes: [] };
  }
  const optionSet = rollOptions instanceof Set ? rollOptions : new Set(rollOptions);
  const idx = valueIndex ?? buildPredicateValueIndex(optionSet);
  const nodes = statements.map((stmt) => evalStatement(stmt, optionSet, idx, true));
  const passed = nodes.every((n) => n.passed);
  return { passed, nodes };
}

export class Predicate {
  public readonly statements: readonly PredicateStatement[];

  constructor(statements: RawPredicate = []) {
    this.statements = [...statements];
  }

  get isEmpty(): boolean {
    return this.statements.length === 0;
  }

  test(
    rollOptions: ReadonlySet<string> | readonly string[],
    valueIndex?: PredicateValueIndex,
  ): boolean {
    return evaluatePredicate(this.statements, rollOptions, valueIndex);
  }

  explain(
    rollOptions: ReadonlySet<string> | readonly string[],
    valueIndex?: PredicateValueIndex,
  ): PredicateEvaluationTrace {
    return explainPredicate(this.statements, rollOptions, valueIndex);
  }

  toJSON(): PredicateStatement[] {
    return [...this.statements];
  }
}
