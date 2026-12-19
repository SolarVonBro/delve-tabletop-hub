export type ValidationIssueCode =
  | 'invalid_type'
  | 'invalid_value'
  | 'invalid_literal'
  | 'invalid_enum'
  | 'too_small'
  | 'too_big'
  | 'invalid_string'
  | 'not_integer'
  | 'not_finite'
  | 'unrecognized_keys'
  | 'invalid_union'
  | 'unsafe_key'
  | 'custom';

export interface ValidationIssue {
  path: Array<string | number>;
  code: ValidationIssueCode;
  message: string;
  params?: Record<string, unknown>;
}

export type SafeParseSuccess<T> = {
  success: true;
  data: T;
};

export type SafeParseFailure = {
  success: false;
  issues: ValidationIssue[];
};

export type SafeParseResult<T> = SafeParseSuccess<T> | SafeParseFailure;

export class SchemaValidationError extends Error {
  public readonly issues: ValidationIssue[];

  constructor(issues: ValidationIssue[], contextName?: string) {
    const summary = issues
      .slice(0, 5)
      .map((i) => `${i.path.length ? i.path.join('.') : '<root>'}: ${i.message}`)
      .join('; ');
    super(
      contextName
        ? `Validation failed for ${contextName}: ${summary}`
        : `Validation failed: ${summary}`,
    );
    this.name = 'SchemaValidationError';
    this.issues = issues;
  }
}

export interface ParseContext {
  path: Array<string | number>;
}

export abstract class Schema<TOutput = unknown> {
  declare readonly _output: TOutput;

  abstract _parse(input: unknown, ctx: ParseContext): SafeParseResult<TOutput>;

  parse(input: unknown, contextName?: string): TOutput {
    const res = this.safeParse(input);
    if (!res.success) {
      throw new SchemaValidationError(res.issues, contextName);
    }
    return res.data;
  }

  safeParse(input: unknown): SafeParseResult<TOutput> {
    return this._parse(input, { path: [] });
  }

  optional(): Schema<TOutput | undefined> {
    return new OptionalSchema(this);
  }

  nullable(): Schema<TOutput | null> {
    return new NullableSchema(this);
  }

  default(defaultValue: TOutput | (() => TOutput)): Schema<TOutput> {
    return new DefaultSchema(this, defaultValue);
  }

  refine(
    predicate: (value: TOutput) => boolean,
    message: string,
    code: ValidationIssueCode = 'custom',
  ): Schema<TOutput> {
    return new RefinedSchema(this, predicate, message, code);
  }

  transform<TNext>(fn: (value: TOutput) => TNext): Schema<TNext> {
    return new TransformedSchema(this, fn);
  }
}

export type Infer<S extends Schema<unknown>> = S['_output'];

export class OptionalSchema<T> extends Schema<T | undefined> {
  constructor(private readonly inner: Schema<T>) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T | undefined> {
    if (input === undefined) {
      return { success: true, data: undefined };
    }
    return this.inner._parse(input, ctx);
  }
}

export class NullableSchema<T> extends Schema<T | null> {
  constructor(private readonly inner: Schema<T>) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T | null> {
    if (input === null) {
      return { success: true, data: null };
    }
    return this.inner._parse(input, ctx);
  }
}

export class DefaultSchema<T> extends Schema<T> {
  constructor(
    private readonly inner: Schema<T>,
    private readonly defaultValue: T | (() => T),
  ) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T> {
    if (input === undefined) {
      const value =
        typeof this.defaultValue === 'function'
          ? (this.defaultValue as () => T)()
          : cloneDefault(this.defaultValue);
      return this.inner._parse(value, ctx);
    }
    return this.inner._parse(input, ctx);
  }
}

export class RefinedSchema<T> extends Schema<T> {
  constructor(
    private readonly inner: Schema<T>,
    private readonly predicate: (value: T) => boolean,
    private readonly message: string,
    private readonly code: ValidationIssueCode,
  ) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<T> {
    const res = this.inner._parse(input, ctx);
    if (!res.success) return res;
    if (!this.predicate(res.data)) {
      return {
        success: false,
        issues: [{ path: [...ctx.path], code: this.code, message: this.message }],
      };
    }
    return res;
  }
}

export class TransformedSchema<TIn, TOut> extends Schema<TOut> {
  constructor(
    private readonly inner: Schema<TIn>,
    private readonly fn: (value: TIn) => TOut,
  ) {
    super();
  }

  _parse(input: unknown, ctx: ParseContext): SafeParseResult<TOut> {
    const res = this.inner._parse(input, ctx);
    if (!res.success) return res;
    try {
      return { success: true, data: this.fn(res.data) };
    } catch (err) {
      return {
        success: false,
        issues: [
          {
            path: [...ctx.path],
            code: 'custom',
            message: err instanceof Error ? err.message : 'Transform failed',
          },
        ],
      };
    }
  }
}

export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function cloneDefault<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}
