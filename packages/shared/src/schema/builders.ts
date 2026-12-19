import {
  FORBIDDEN_KEYS,
  Schema,
  isPlainObject,
  type ParseContext,
  type SafeParseResult,
  type ValidationIssue,
} from './types.js';

export interface StringSchemaOptions {
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  trim?: boolean;
  nonEmpty?: boolean;
}

class StringSchema extends Schema<string> {
  constructor(private readonly opts: StringSchemaOptions = {}) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<string> {
    if (typeof input !== 'string') {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected string' }],
      };
    }
    const val = this.opts.trim ? input.trim() : input;
    const issues: ValidationIssue[] = [];
    if (this.opts.nonEmpty && val.length === 0) {
      issues.push({ path: [...ctx.path], code: 'too_small', message: 'String cannot be empty' });
    }
    if (this.opts.minLength !== undefined && val.length < this.opts.minLength) {
      issues.push({
        path: [...ctx.path],
        code: 'too_small',
        message: `String must be at least ${this.opts.minLength} characters`,
        params: { min: this.opts.minLength },
      });
    }
    if (this.opts.maxLength !== undefined && val.length > this.opts.maxLength) {
      issues.push({
        path: [...ctx.path],
        code: 'too_big',
        message: `String must be at most ${this.opts.maxLength} characters`,
        params: { max: this.opts.maxLength },
      });
    }
    if (this.opts.pattern && !this.opts.pattern.test(val)) {
      issues.push({
        path: [...ctx.path],
        code: 'invalid_string',
        message: `String does not match required pattern`,
      });
    }
    return issues.length ? { success: false, issues } : { success: true, data: val };
  }
}

export interface NumberSchemaOptions {
  min?: number;
  max?: number;
  int?: boolean;
  finite?: boolean;
}

class NumberSchema extends Schema<number> {
  constructor(private readonly opts: NumberSchemaOptions = {}) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<number> {
    if (typeof input !== 'number' || Number.isNaN(input)) {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected number' }],
      };
    }
    const finite = this.opts.finite ?? true;
    const issues: ValidationIssue[] = [];
    if (finite && !Number.isFinite(input)) {
      issues.push({ path: [...ctx.path], code: 'not_finite', message: 'Number must be finite' });
    }
    if (this.opts.int && !Number.isInteger(input)) {
      issues.push({ path: [...ctx.path], code: 'not_integer', message: 'Expected integer' });
    }
    if (this.opts.min !== undefined && input < this.opts.min) {
      issues.push({
        path: [...ctx.path],
        code: 'too_small',
        message: `Number must be >= ${this.opts.min}`,
        params: { min: this.opts.min },
      });
    }
    if (this.opts.max !== undefined && input > this.opts.max) {
      issues.push({
        path: [...ctx.path],
        code: 'too_big',
        message: `Number must be <= ${this.opts.max}`,
        params: { max: this.opts.max },
      });
    }
    return issues.length ? { success: false, issues } : { success: true, data: input };
  }
}

class BooleanSchema extends Schema<boolean> {
  _parse(input: unknown, ctx: ParseContext): SafeParseResult<boolean> {
    if (typeof input !== 'boolean') {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected boolean' }],
      };
    }
    return { success: true, data: input };
  }
}

class LiteralSchema<T extends string | number | boolean | null> extends Schema<T> {
  constructor(private readonly expected: T) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T> {
    if (input !== this.expected) {
      return {
        success: false,
        issues: [
          {
            path: [...ctx.path],
            code: 'invalid_literal',
            message: `Expected literal ${JSON.stringify(this.expected)}`,
            params: { expected: this.expected },
          },
        ],
      };
    }
    return { success: true, data: this.expected };
  }
}

class EnumSchema<T extends string | number> extends Schema<T> {
  private readonly allowed: Set<T>;

  constructor(private readonly values: readonly T[]) {
    super();
    this.allowed = new Set(values);
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T> {
    if (!this.allowed.has(input as T)) {
      return {
        success: false,
        issues: [
          {
            path: [...ctx.path],
            code: 'invalid_enum',
            message: `Expected one of: ${this.values.join(', ')}`,
            params: { values: this.values },
          },
        ],
      };
    }
    return { success: true, data: input as T };
  }
}

export type ObjectShape = Record<string, Schema<unknown>>;

type OptionalKeys<S extends ObjectShape> = {
  [K in keyof S]: undefined extends S[K]['_output'] ? K : never;
}[keyof S];

type RequiredKeys<S extends ObjectShape> = Exclude<keyof S, OptionalKeys<S>>;

export type InferObjectShape<S extends ObjectShape> = {
  [K in RequiredKeys<S>]: S[K]['_output'];
} & {
  [K in OptionalKeys<S>]?: S[K]['_output'];
};

export interface ObjectSchemaOptions {
  passthrough?: boolean;
  strict?: boolean;
}

export class ObjectSchema<S extends ObjectShape> extends Schema<InferObjectShape<S>> {
  constructor(
    public readonly shape: S,
    private readonly opts: ObjectSchemaOptions = {},
  ) {
    super();
  }

  extend<E extends ObjectShape>(
    extension: E,
    opts?: ObjectSchemaOptions,
  ): ObjectSchema<Omit<S, keyof E> & E> {
    return new ObjectSchema(
      { ...this.shape, ...extension } as Omit<S, keyof E> & E,
      opts ?? this.opts,
    );
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<InferObjectShape<S>> {
    if (!isPlainObject(input)) {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected object' }],
      };
    }

    const issues: ValidationIssue[] = [];
    const output: Record<string, unknown> = {};
    const knownKeys = new Set(Object.keys(this.shape));

    for (const [key, fieldSchema] of Object.entries(this.shape)) {
      const value = Object.prototype.hasOwnProperty.call(input, key) ? input[key] : undefined;
      const res = fieldSchema._parse(value, { path: [...ctx.path, key] });
      if (!res.success) {
        issues.push(...res.issues);
      } else if (res.data !== undefined || Object.prototype.hasOwnProperty.call(input, key)) {
        output[key] = res.data;
      }
    }

    const extraKeys: string[] = [];
    for (const key of Object.keys(input)) {
      if (FORBIDDEN_KEYS.has(key)) {
        issues.push({
          path: [...ctx.path, key],
          code: 'unsafe_key',
          message: `Forbidden object key "${key}"`,
        });
        continue;
      }
      if (!knownKeys.has(key)) {
        extraKeys.push(key);
        if (this.opts.passthrough) {
          output[key] = input[key];
        }
      }
    }

    if (this.opts.strict && extraKeys.length > 0) {
      issues.push({
        path: [...ctx.path],
        code: 'unrecognized_keys',
        message: `Unrecognized keys: ${extraKeys.join(', ')}`,
        params: { keys: extraKeys },
      });
    }

    return issues.length
      ? { success: false, issues }
      : { success: true, data: output as InferObjectShape<S> };
  }
}

export interface ArraySchemaOptions {
  minLength?: number;
  maxLength?: number;
}

class ArraySchema<T> extends Schema<T[]> {
  constructor(
    private readonly itemSchema: Schema<T>,
    private readonly opts: ArraySchemaOptions = {},
  ) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T[]> {
    if (!Array.isArray(input)) {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected array' }],
      };
    }
    const issues: ValidationIssue[] = [];
    if (this.opts.minLength !== undefined && input.length < this.opts.minLength) {
      issues.push({
        path: [...ctx.path],
        code: 'too_small',
        message: `Array must have at least ${this.opts.minLength} items`,
        params: { min: this.opts.minLength },
      });
    }
    if (this.opts.maxLength !== undefined && input.length > this.opts.maxLength) {
      issues.push({
        path: [...ctx.path],
        code: 'too_big',
        message: `Array must have at most ${this.opts.maxLength} items`,
        params: { max: this.opts.maxLength },
      });
    }

    const out = new Array<T>(input.length);
    for (let i = 0; i < input.length; i++) {
      const res = this.itemSchema._parse(input[i], { path: [...ctx.path, i] });
      if (!res.success) {
        issues.push(...res.issues);
      } else {
        out[i] = res.data;
      }
    }
    return issues.length ? { success: false, issues } : { success: true, data: out };
  }
}

type TupleSchemas = readonly [Schema<unknown>, ...Schema<unknown>[]];
type InferTuple<T extends TupleSchemas> = {
  [K in keyof T]: T[K] extends Schema<infer U> ? U : never;
};

class TupleSchema<T extends TupleSchemas> extends Schema<InferTuple<T>> {
  constructor(private readonly items: T) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<InferTuple<T>> {
    if (!Array.isArray(input)) {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected tuple array' }],
      };
    }
    if (input.length !== this.items.length) {
      return {
        success: false,
        issues: [
          {
            path: [...ctx.path],
            code: 'invalid_value',
            message: `Expected tuple of length ${this.items.length}, got ${input.length}`,
          },
        ],
      };
    }
    const issues: ValidationIssue[] = [];
    const out: unknown[] = [];
    for (let i = 0; i < this.items.length; i++) {
      const res = this.items[i]!._parse(input[i], { path: [...ctx.path, i] });
      if (!res.success) {
        issues.push(...res.issues);
      } else {
        out.push(res.data);
      }
    }
    return issues.length
      ? { success: false, issues }
      : { success: true, data: out as unknown as InferTuple<T> };
  }
}

class RecordSchema<T> extends Schema<Record<string, T>> {
  constructor(private readonly valueSchema: Schema<T>) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<Record<string, T>> {
    if (!isPlainObject(input)) {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected record object' }],
      };
    }
    const issues: ValidationIssue[] = [];
    const out: Record<string, T> = {};
    for (const [key, val] of Object.entries(input)) {
      if (FORBIDDEN_KEYS.has(key)) {
        issues.push({
          path: [...ctx.path, key],
          code: 'unsafe_key',
          message: `Forbidden record key "${key}"`,
        });
        continue;
      }
      const res = this.valueSchema._parse(val, { path: [...ctx.path, key] });
      if (!res.success) {
        issues.push(...res.issues);
      } else {
        out[key] = res.data;
      }
    }
    return issues.length ? { success: false, issues } : { success: true, data: out };
  }
}

class UnionSchema<T extends readonly Schema<unknown>[]> extends Schema<T[number]['_output']> {
  constructor(private readonly variants: T) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T[number]['_output']> {
    for (const variant of this.variants) {
      const res = variant._parse(input, ctx);
      if (res.success) {
        return res;
      }
    }
    return {
      success: false,
      issues: [
        {
          path: [...ctx.path],
          code: 'invalid_union',
          message: 'Value did not match any union variant',
        },
      ],
    };
  }
}

class DiscriminatedUnionSchema<
  K extends string,
  MapT extends Record<string, ObjectSchema<ObjectShape>>,
> extends Schema<MapT[keyof MapT]['_output']> {
  constructor(
    private readonly discriminator: K,
    private readonly map: MapT,
  ) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<MapT[keyof MapT]['_output']> {
    if (!isPlainObject(input)) {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: 'invalid_type', message: 'Expected object' }],
      };
    }
    const tag = input[this.discriminator];
    if (typeof tag !== 'string' || !Object.prototype.hasOwnProperty.call(this.map, tag)) {
      return {
        success: false,
        issues: [
          {
            path: [...ctx.path, this.discriminator],
            code: 'invalid_enum',
            message: `Invalid discriminator "${this.discriminator}": expected one of ${Object.keys(this.map).join(', ')}`,
          },
        ],
      };
    }
    return this.map[tag]!._parse(input, ctx);
  }
}

class UnknownSchema extends Schema<unknown> {
  _parse(input: unknown): SafeParseResult<unknown> {
    return { success: true, data: input };
  }
}

export const s = {
  string: (opts?: StringSchemaOptions): Schema<string> => new StringSchema(opts),
  number: (opts?: NumberSchemaOptions): Schema<number> => new NumberSchema(opts),
  boolean: (): Schema<boolean> => new BooleanSchema(),
  literal: <T extends string | number | boolean | null>(value: T): Schema<T> =>
    new LiteralSchema(value),
  enum: <const T extends readonly (string | number)[]>(values: T): Schema<T[number]> =>
    new EnumSchema(values),
  object: <S extends ObjectShape>(shape: S, opts?: ObjectSchemaOptions): ObjectSchema<S> =>
    new ObjectSchema(shape, opts),
  array: <T>(itemSchema: Schema<T>, opts?: ArraySchemaOptions): Schema<T[]> =>
    new ArraySchema(itemSchema, opts),
  tuple: <T extends TupleSchemas>(items: T): Schema<InferTuple<T>> => new TupleSchema(items),
  record: <T>(valueSchema: Schema<T>): Schema<Record<string, T>> => new RecordSchema(valueSchema),
  union: <const T extends readonly Schema<unknown>[]>(variants: T): Schema<T[number]['_output']> =>
    new UnionSchema(variants),
  discriminatedUnion: <K extends string, MapT extends Record<string, ObjectSchema<ObjectShape>>>(
    discriminator: K,
    map: MapT,
  ): Schema<MapT[keyof MapT]['_output']> => new DiscriminatedUnionSchema(discriminator, map),
  unknown: (): Schema<unknown> => new UnknownSchema(),
};
