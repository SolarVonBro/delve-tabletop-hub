import { slugifyPf2e } from '../../../constants/index.js';

/**
 * Fields a rule element is made of, after the data fields of Foundry (`common/data/fields`) and of
 * `foundryvtt/pf2e` (`system/schema-data-fields.ts`). One description serves the checks shown on the
 * card of a rule, the removal of default values on save, the generated forms and the hints of the editor.
 */

export type RawRule = Record<string, unknown>;
export type Bilingual = { readonly ru: string; readonly en: string };

/** What is wrong with a rule: `path` is empty when several fields contradict each other. */
export interface RuleFailure extends Bilingual {
  readonly path: string;
}

export type FieldChoices = readonly (string | number | boolean)[];
type Initial = unknown | ((source: RawRule) => unknown);

interface Common {
  readonly required: boolean;
  readonly nullable: boolean;
  /** Used when the field is left out; a function reads the object the field is in. */
  readonly initial?: Initial;
  /** The default says something about the rest of the rule: a chosen value equal to it is kept. */
  readonly keep?: boolean;
  /** A further check of a value that has the right type; `source` is the object the field is in. */
  readonly check?: (value: unknown, source: RawRule) => Bilingual | null;
}

export type RuleField = Common &
  (
    | {
        readonly kind: 'string';
        readonly blank: boolean;
        readonly choices?: FieldChoices;
        readonly strict?: boolean;
        readonly html?: boolean;
      }
    | { readonly kind: 'slug'; readonly camel?: boolean }
    | {
        readonly kind: 'number';
        readonly integer?: boolean;
        readonly positive?: boolean;
        readonly min?: number;
        readonly max?: number;
        readonly choices?: FieldChoices;
        readonly strict?: boolean;
      }
    | { readonly kind: 'boolean'; readonly strict?: boolean }
    | { readonly kind: 'color' }
    | {
        readonly kind: 'array';
        readonly of: RuleField;
        readonly min?: number;
        /** A value that is not a list is an error and not a list of one. */
        readonly strict?: boolean;
      }
    | { readonly kind: 'object'; readonly fields: RuleFields }
    | { readonly kind: 'record'; readonly keys?: FieldChoices; readonly of: RuleField }
    | { readonly kind: 'json' }
    /** A number, a formula, or brackets by level (`ResolvableValueField`). */
    | { readonly kind: 'value' }
    | { readonly kind: 'predicate' }
    | { readonly kind: 'union'; readonly of: readonly RuleField[] }
    | { readonly kind: 'choice'; readonly choices: FieldChoices }
  );

export type RuleFields = Readonly<Record<string, RuleField>>;
type Kind<K extends RuleField['kind']> = Extract<RuleField, { kind: K }>;
type Options<K extends RuleField['kind']> = Partial<Omit<Kind<K>, 'kind' | 'of' | 'fields'>>;

// ---------------------------------------------------------------------------
// Building blocks. The defaults are those of the classes of Foundry.
// ---------------------------------------------------------------------------

export const str = (options: Options<'string'> = {}): RuleField => ({
  kind: 'string',
  required: false,
  nullable: false,
  blank: options.choices === undefined,
  ...options,
});
/** A required string that is never empty. */
export const text = (options: Options<'string'> = {}): RuleField =>
  str({ required: true, blank: false, ...options });
export const oneOf = (choices: FieldChoices, options: Options<'string'> = {}): RuleField =>
  str({ required: true, choices, ...options });
export const slug = (options: Options<'slug'> = {}): RuleField => ({
  kind: 'slug',
  required: false,
  nullable: true,
  ...('initial' in options ? {} : { initial: null }),
  ...options,
});
export const num = (options: Options<'number'> = {}): RuleField => ({
  kind: 'number',
  required: false,
  nullable: true,
  ...options,
});
export const bool = (options: Options<'boolean'> = {}): RuleField => ({
  kind: 'boolean',
  required: true,
  nullable: false,
  ...('initial' in options ? {} : { initial: false }),
  ...options,
});
export const color = (options: Options<'color'> = {}): RuleField => ({
  kind: 'color',
  required: false,
  nullable: true,
  ...('initial' in options ? {} : { initial: null }),
  ...options,
});
export const alpha = (options: Options<'number'> = {}): RuleField =>
  num({ required: true, nullable: false, initial: 1, min: 0, max: 1, ...options });
export const list = (of: RuleField, options: Options<'array'> = {}): RuleField => ({
  kind: 'array',
  of,
  required: true,
  nullable: false,
  ...options,
});
export const obj = (fields: RuleFields, options: Options<'object'> = {}): RuleField => ({
  kind: 'object',
  fields,
  required: true,
  nullable: false,
  ...options,
});
export const record = (
  of: RuleField,
  keys?: FieldChoices,
  options: Options<'record'> = {},
): RuleField => ({ kind: 'record', of, keys, required: true, nullable: false, ...options });
export const json = (options: Options<'json'> = {}): RuleField => ({
  kind: 'json',
  required: true,
  nullable: false,
  ...options,
});
export const value = (options: Options<'value'> = {}): RuleField => ({
  kind: 'value',
  required: true,
  nullable: false,
  ...options,
});
export const predicate = (options: Options<'predicate'> = {}): RuleField => ({
  kind: 'predicate',
  required: true,
  nullable: false,
  ...options,
});
export const union = (of: readonly RuleField[], options: Options<'union'> = {}): RuleField => ({
  kind: 'union',
  of,
  required: true,
  nullable: false,
  ...options,
});
export const choice = (choices: FieldChoices, options: Options<'choice'> = {}): RuleField => ({
  kind: 'choice',
  choices,
  required: false,
  nullable: false,
  ...options,
});

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

export const isObject = (it: unknown): it is RawRule =>
  typeof it === 'object' && it !== null && !Array.isArray(it);

export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((it, i) => isSame(it, b[i]));
  }
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && isSame(a[k], b[k]));
}

/** What the rule means when the field is left out. */
export function initialOf(field: RuleField, source: RawRule = {}): unknown {
  const initial = typeof field.initial === 'function' ? field.initial(source) : field.initial;
  if (initial !== undefined) return initial;
  if (!field.required) return undefined;
  if (field.kind === 'array' || field.kind === 'predicate') return field.nullable ? null : [];
  if (field.nullable) return null;
  if (field.kind === 'string' && field.blank) return '';
  if (field.kind === 'object') {
    return Object.fromEntries(
      Object.entries(field.fields)
        .map(([key, it]) => [key, initialOf(it)] as const)
        .filter(([, it]) => it !== undefined),
    );
  }
  if (field.kind === 'json' || field.kind === 'record') return {};
  return undefined;
}

/** An object with every field the source leaves out at its default. */
export function filledFields(fields: RuleFields, source: RawRule): RawRule {
  const filled: RawRule = { ...source };
  for (const [key, field] of Object.entries(fields)) {
    const raw = source[key] === undefined ? initialOf(field, source) : source[key];
    if (raw === undefined) continue;
    filled[key] = field.kind === 'object' && isObject(raw) ? filledFields(field.fields, raw) : raw;
  }
  return filled;
}

const NUMERIC = /^-?\d+(?:\.\d+)?$/;

/** A typed value: a number where it looks like one, `null` when it may be empty and is. */
export function typedValue(typed: string, nullable = false): number | string | null {
  const trimmed = typed.trim();
  if (nullable && trimmed === '') return null;
  return NUMERIC.test(trimmed) ? Number(trimmed) : trimmed || 0;
}

/** Brings a value to the type of its field where that is meant without doubt (`DataField#clean`). */
export function cleanValue(field: RuleField, raw: unknown): unknown {
  if (raw === undefined || raw === null) return raw;
  switch (field.kind) {
    case 'string': {
      // An emptied field that takes no empty text is one that is left out
      if (typeof raw === 'string') return raw.trim() || (field.blank ? '' : undefined);
      return field.strict || typeof raw === 'object' ? raw : String(raw);
    }
    case 'slug':
      return typeof raw === 'string' ? toSlug(raw, field.camel) || null : raw;
    case 'number': {
      const typed = !field.strict && typeof raw === 'string' && NUMERIC.test(raw.trim());
      const amount = typed ? Number(raw) : raw;
      if (field.strict || typeof amount !== 'number') return amount;
      const whole = field.integer ? Math.round(amount) : amount;
      return Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, whole));
    }
    case 'boolean':
      return field.strict || typeof raw === 'object' ? raw : raw === 'false' ? false : !!raw;
    case 'array': {
      if (!Array.isArray(raw)) return field.strict ? raw : [cleanValue(field.of, raw)];
      return raw.map((it) => cleanValue(field.of, it));
    }
    case 'object':
      return isObject(raw) ? cleanFields(field.fields, raw) : raw;
    case 'record':
      return isObject(raw)
        ? Object.fromEntries(Object.entries(raw).map(([k, it]) => [k, cleanValue(field.of, it)]))
        : raw;
    case 'value':
      return typeof raw === 'string' ? typedValue(raw, field.nullable) : raw;
    default:
      return raw;
  }
}

/** `sluggify`; with `camel`, in the way of flags: `huntersOnslaught`. */
export function toSlug(typed: string, camel = false): string {
  if (!camel) return slugifyPf2e(typed);
  const words = typed.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const joined = words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join('');
  return joined.slice(0, 1).toLowerCase() + joined.slice(1);
}

/** Fields the schema does not know stay as they are. */
export function cleanFields(fields: RuleFields, source: RawRule): RawRule {
  return Object.fromEntries(
    Object.entries(source).map(([key, raw]) => {
      const field = fields[key];
      return [key, field ? cleanValue(field, raw) : raw];
    }),
  );
}

/** Drops what says nothing: values equal to the default ones (`#pruneInitialValues`). */
export function pruneFields(fields: RuleFields, source: RawRule): RawRule {
  const kept: RawRule = {};
  for (const [key, raw] of Object.entries(source)) {
    if (raw === undefined) continue;
    const field = fields[key];
    if (!field) {
      kept[key] = raw;
      continue;
    }
    if (field.keep) {
      kept[key] = raw;
      continue;
    }
    const initial = initialOf(field, source);
    if (isSame(raw, initial)) continue;
    if (field.kind === 'object' && isObject(raw)) {
      const inner = pruneFields(field.fields, raw);
      // An empty object equals the default one, unless the field is empty by default
      if (Object.keys(inner).length === 0 && isObject(initial)) continue;
      kept[key] = inner;
    } else if (field.kind === 'array' && field.of.kind === 'object' && Array.isArray(raw)) {
      const element = field.of.fields;
      kept[key] = raw.map((it) => (isObject(it) ? pruneFields(element, it) : it));
    } else {
      kept[key] = raw;
    }
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

const say = (ru: string, en: string): Bilingual => ({ ru, en });
const shown = (raw: unknown): string => (typeof raw === 'string' ? raw : JSON.stringify(raw));

const BINARY = ['eq', 'gt', 'gte', 'lt', 'lte'];
const LISTS = ['and', 'nand', 'nor', 'or', 'xor'];

/** Whether this is a statement of a predicate (`StatementValidator.isStatement`). */
export function isStatement(it: unknown): boolean {
  if (typeof it === 'string') return it.length > 0;
  if (!isObject(it)) return false;
  const [key, ...more] = Object.keys(it);
  if (key === undefined) return false;
  if (more.length === 1 && 'if' in it && 'then' in it) {
    return isStatement(it.if) && isStatement(it.then);
  }
  if (more.length > 0) return false;
  const inner = it[key];
  if (BINARY.includes(key)) {
    return (
      Array.isArray(inner) &&
      inner.length === 2 &&
      typeof inner[0] === 'string' &&
      ['string', 'number'].includes(typeof inner[1])
    );
  }
  if (LISTS.includes(key) || key === 'iff') return Array.isArray(inner) && inner.every(isStatement);
  return key === 'not' && isStatement(inner);
}

function typeFailure(field: RuleField, raw: unknown): Bilingual | null {
  const wrongChoice = (): Bilingual =>
    say(`«${shown(raw)}» — недопустимое значение`, `"${shown(raw)}" is not a valid choice`);
  switch (field.kind) {
    case 'string':
      if (typeof raw !== 'string') return say('нужна строка', 'must be a string');
      if (raw === '') {
        return field.blank ? null : say('не может быть пустым', 'may not be a blank string');
      }
      return field.choices && !field.choices.includes(raw) ? wrongChoice() : null;
    case 'slug':
      return typeof raw === 'string' && raw !== ''
        ? null
        : say('нужна непустая строка', 'must be a non-empty string');
    case 'number': {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return say('нужно число', 'must be a finite number');
      }
      if (field.integer && !Number.isInteger(raw)) {
        return say('нужно целое число', 'must be an integer');
      }
      if (field.positive && raw <= 0) {
        return say('нужно число больше нуля', 'must be a positive number');
      }
      if (field.min !== undefined && raw < field.min) {
        return say(`не может быть меньше ${field.min}`, `must be at least ${field.min}`);
      }
      if (field.max !== undefined && raw > field.max) {
        return say(`не может быть больше ${field.max}`, `must be at most ${field.max}`);
      }
      return field.choices && !field.choices.includes(raw) ? wrongChoice() : null;
    }
    case 'boolean':
      return typeof raw === 'boolean'
        ? null
        : say('нужно true или false', 'must be a boolean (true or false)');
    case 'color':
      return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw)
        ? null
        : say('нужен цвет вида #rrggbb', 'must be a valid color string');
    case 'array':
      if (!Array.isArray(raw)) return say('нужен список', 'must be an array');
      return field.min && raw.length < field.min
        ? say(`нужно хотя бы значений: ${field.min}`, `must have at least ${field.min} element(s)`)
        : null;
    case 'object':
    case 'record':
    case 'json':
      return isObject(raw) ? null : say('нужен объект', 'must be an object');
    case 'value':
      return ['string', 'number', 'object', 'boolean'].includes(typeof raw)
        ? null
        : say('недопустимое значение', 'is not a valid value');
    case 'predicate':
      return Array.isArray(raw) && raw.every(isStatement)
        ? null
        : say('условие составлено неверно', 'must be a list of predicate statements');
    case 'choice':
      return field.choices.includes(raw as string) ? null : wrongChoice();
    case 'union':
      return null;
  }
}

export function valueFailures(
  field: RuleField,
  raw: unknown,
  path: string,
  source: RawRule,
): RuleFailure[] {
  const settled = raw === undefined ? initialOf(field, source) : raw;
  if (settled === undefined || (settled !== null && cleanValue(field, settled) === undefined)) {
    if (initialOf(field, source) !== undefined) return [];
    return field.required ? [{ path, ...say('не задано', 'may not be undefined') }] : [];
  }
  if (settled === null) {
    // Foundry puts the default in place of a `null` the field does not take
    if (field.nullable || initialOf(field, source) !== undefined || !field.required) return [];
    return [{ path, ...say('не может быть null', 'may not be null') }];
  }
  const cleaned = cleanValue(field, settled);
  const wrong = typeFailure(field, cleaned) ?? field.check?.(cleaned, source) ?? null;
  if (wrong) return [{ path, ru: wrong.ru, en: wrong.en }];

  switch (field.kind) {
    case 'array':
      return (cleaned as unknown[]).flatMap((it, i) =>
        valueFailures(field.of, it, `${path}.${i}`, source),
      );
    case 'object':
      return fieldFailures(field.fields, cleaned as RawRule, `${path}.`);
    case 'record':
      return Object.entries(cleaned as RawRule).flatMap(([key, it]) =>
        field.keys && !field.keys.includes(key)
          ? [
              {
                path,
                ...say(`«${key}» — недопустимый ключ`, `"${key}" is not a valid key`),
              },
            ]
          : valueFailures(field.of, it, `${path}.${key}`, source),
      );
    case 'union': {
      const tries = field.of.map((it) => ({ it, wrong: valueFailures(it, cleaned, path, source) }));
      if (tries.some((it) => it.wrong.length === 0)) return [];
      // The variant that is meant: the one of the same shape
      const kinds: readonly RuleField['kind'][] = Array.isArray(cleaned)
        ? ['array', 'predicate']
        : isObject(cleaned)
          ? ['object', 'json', 'record']
          : [];
      return (
        ([...tries].reverse().find((it) => kinds.includes(it.it.kind)) ?? tries.at(-1))?.wrong ?? []
      );
    }
    default:
      return [];
  }
}

export function fieldFailures(fields: RuleFields, source: RawRule, prefix = ''): RuleFailure[] {
  return Object.entries(fields).flatMap(([key, field]) =>
    valueFailures(field, source[key], `${prefix}${key}`, source),
  );
}
