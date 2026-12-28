import type { RuleElementKey } from '../types.js';
import {
  cleanFields,
  fieldFailures,
  initialOf,
  isSame,
  pruneFields,
  type RawRule,
  type RuleFailure,
} from './fields.js';
import { PF2E_RULE_SCHEMAS, type RuleSchema } from './ruleSchemas.js';

export * from './fields.js';
export * from './ruleSchemas.js';

/** Names under which rules were stored by earlier versions. */
export const RULE_ELEMENT_KEY_ALIASES: Readonly<Record<string, RuleElementKey>> = {
  CritSpec: 'CriticalSpecialization',
};

/** Schema of a rule; none for a key nobody knows. */
export function schemaOf(rule: RawRule): RuleSchema | null {
  const key = typeof rule.key === 'string' ? (RULE_ELEMENT_KEY_ALIASES[rule.key] ?? rule.key) : '';
  return Object.hasOwn(PF2E_RULE_SCHEMAS, key) ? PF2E_RULE_SCHEMAS[key]! : null;
}

const known = new WeakMap<object, readonly RuleFailure[]>();

/** What is wrong with a rule by itself. A rule with a failure does not work (`RuleElement.invalid`). */
export function ruleFailures(rule: RawRule): readonly RuleFailure[] {
  const cached = known.get(rule);
  if (cached) return cached;
  const schema = schemaOf(rule);
  const failures = schema ? fieldFailures(schema.fields, rule) : [];
  // As in Foundry, the fields are compared only once each of them is right by itself
  const joint = failures.length === 0 ? schema?.joint?.(cleanFields(schema.fields, rule)) : null;
  const all = joint ? [{ path: '', ...joint }] : failures;
  known.set(rule, all);
  return all;
}

/** The order of a rule when none is chosen: shown in the empty field. */
export const defaultPriority = (rule: RawRule): number =>
  Number(initialOf(schemaOf(rule)?.fields.priority ?? { ...NO_PRIORITY }, rule));
const NO_PRIORITY = { kind: 'number', required: true, nullable: false, initial: 100 } as const;

/** Value of a field, or what it means when it is left out. `path`: `ring.subject.scale`. */
export function fieldValue(rule: RawRule, path: string): unknown {
  let fields = schemaOf(rule)?.fields;
  let source: unknown = rule;
  let found: unknown;
  for (const key of path.split('.')) {
    const field = fields?.[key];
    const inside = (typeof source === 'object' && source !== null ? source : {}) as RawRule;
    found = inside[key];
    if (found === undefined && field) found = initialOf(field, inside);
    fields = field?.kind === 'object' ? field.fields : undefined;
    source = found;
  }
  return found;
}

/** A copy of the rule with other values of some fields; `undefined` takes a field out. */
export function changedRule(rule: RawRule, changes: Readonly<Record<string, unknown>>): RawRule {
  const next = structuredClone(rule);
  for (const [path, raw] of Object.entries(changes)) {
    const keys = path.split('.');
    const last = keys.pop()!;
    let at: RawRule = next;
    let where = '';
    for (const key of keys) {
      where = where ? `${where}.${key}` : key;
      const inner = at[key];
      if (typeof inner !== 'object' || inner === null) {
        // What the rule means now has to stay: only the changed part of an object is new
        const initial = fieldValue(rule, where);
        at[key] = typeof initial === 'object' && initial !== null ? structuredClone(initial) : {};
      }
      at = at[key] as RawRule;
    }
    if (raw === undefined) delete at[last];
    else at[last] = raw;
  }
  return settledRule(next);
}

/** A rule as it is stored: values in their types, without those that say nothing. */
export function settledRule(rule: RawRule): RawRule {
  const schema = schemaOf(rule);
  return schema ? pruneFields(schema.fields, cleanFields(schema.fields, rule)) : rule;
}

export const isSameRule = (a: RawRule, b: RawRule): boolean => isSame(a, b);
