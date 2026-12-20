import { generateId } from '../ids/ulid.js';
import {
  FORBIDDEN_KEYS,
  SchemaValidationError,
  cloneDefault,
  isPlainObject,
  type SafeParseResult,
  type Schema,
} from './types.js';

export type DeepPartial<T> =
  T extends Array<infer U>
    ? Array<DeepPartial<U>>
    : T extends Record<string, unknown>
      ? { [K in keyof T]?: DeepPartial<T[K]> }
      : T;

export interface MigrationStep {
  fromVersion: number;
  toVersion: number;
  description?: string;
  migrate: (data: Record<string, unknown>) => Record<string, unknown>;
}

export interface MigrationResult {
  data: Record<string, unknown>;
  migrated: boolean;
  fromVersion: number;
  toVersion: number;
  stepsApplied: number;
}

export interface DataModelConfig<T extends Record<string, unknown>> {
  name: string;
  currentVersion: number;
  schema: Schema<T>;
  migrations?: MigrationStep[];
  /**
   * Optional defaults factory merged before schema parsing in `create()`.
   * Ensures required fields like `id`, `schemaVersion`, timestamps can be hydrated cleanly.
   */
  defaults?: (ctx: { id: string; now: number; schemaVersion: number }) => Record<string, unknown>;
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

export function safeDeepMerge(
  target: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = cloneDefault(target);
  for (const [key, value] of Object.entries(patch)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new Error(`Unsafe merge key "${key}" rejected`);
    }
    if (value === undefined) {
      continue;
    }
    const existing = result[key];
    if (isPlainObject(existing) && isPlainObject(value)) {
      result[key] = safeDeepMerge(existing, value);
    } else {
      result[key] = cloneDefault(value);
    }
  }
  return result;
}

/**
 * Computes a flat dot-path delta between two documents for host-authoritative sync and Undo/Redo.
 * Deleted keys are encoded with the sentinel value `DELETE_KEY`.
 */
export const DELETE_KEY = Symbol.for('delve.delta.delete');

export function computeDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  prefix = '',
): Record<string, unknown> {
  const ops: Record<string, unknown> = {};
  const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);

  for (const key of allKeys) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const hasBefore = Object.prototype.hasOwnProperty.call(before, key);
    const hasAfter = Object.prototype.hasOwnProperty.call(after, key);

    if (!hasAfter) {
      ops[fullPath] = DELETE_KEY;
      continue;
    }
    const a = before[key];
    const b = after[key];
    if (!hasBefore) {
      ops[fullPath] = cloneDefault(b);
      continue;
    }
    if (Object.is(a, b)) continue;

    if (isPlainObject(a) && isPlainObject(b)) {
      const nested = computeDiff(a, b, fullPath);
      Object.assign(ops, nested);
    } else if (Array.isArray(a) && Array.isArray(b)) {
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        ops[fullPath] = cloneDefault(b);
      }
    } else {
      ops[fullPath] = cloneDefault(b);
    }
  }
  return ops;
}

/**
 * Applies a `computeDiff` delta. Copy-on-write: only the objects along the patched paths are copied, the
 * untouched parts are shared with `target` (which is never modified). Callers treat documents as
 * immutable values, so applying `{ updatedAt }` to an 8K scene with 500 walls copies one object, not the
 * whole scene.
 */
export function applyDiff(
  target: Record<string, unknown>,
  ops: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...target };
  const owned = new Set<Record<string, unknown>>([result]);
  for (const [dotPath, value] of Object.entries(ops)) {
    const segments = dotPath.split('.');
    let cursor: Record<string, unknown> = result;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]!;
      if (FORBIDDEN_KEYS.has(seg)) {
        throw new Error(`Unsafe patch segment "${seg}"`);
      }
      const next = cursor[seg];
      let child: Record<string, unknown>;
      if (isPlainObject(next)) {
        if (owned.has(next)) {
          child = next;
        } else {
          child = { ...next };
          owned.add(child);
        }
      } else {
        child = {};
        owned.add(child);
      }
      cursor[seg] = child;
      cursor = child;
    }
    const leaf = segments[segments.length - 1]!;
    if (FORBIDDEN_KEYS.has(leaf)) {
      throw new Error(`Unsafe patch segment "${leaf}"`);
    }
    if (value === DELETE_KEY) {
      delete cursor[leaf];
    } else {
      cursor[leaf] = cloneDefault(value);
    }
  }
  return result;
}

export class DataModel<T extends Record<string, unknown>> {
  public readonly name: string;
  public readonly currentVersion: number;
  public readonly schema: Schema<T>;
  private readonly migrationsByFrom: Map<number, MigrationStep>;
  private readonly defaultsFactory?: DataModelConfig<T>['defaults'];

  constructor(config: DataModelConfig<T>) {
    this.name = config.name;
    this.currentVersion = config.currentVersion;
    this.schema = config.schema;
    this.defaultsFactory = config.defaults;
    this.migrationsByFrom = new Map();

    for (const step of config.migrations ?? []) {
      if (step.toVersion <= step.fromVersion) {
        throw new MigrationError(
          `Invalid migration for ${this.name}: toVersion (${step.toVersion}) must be > fromVersion (${step.fromVersion})`,
        );
      }
      if (this.migrationsByFrom.has(step.fromVersion)) {
        throw new MigrationError(
          `Duplicate migration from version ${step.fromVersion} for ${this.name}`,
        );
      }
      this.migrationsByFrom.set(step.fromVersion, step);
    }
  }

  validate(raw: unknown): SafeParseResult<T> {
    return this.schema.safeParse(raw);
  }

  parse(raw: unknown): T {
    return this.schema.parse(raw, this.name);
  }

  migrate(raw: unknown): MigrationResult {
    if (!isPlainObject(raw)) {
      throw new SchemaValidationError(
        [{ path: [], code: 'invalid_type', message: 'Expected document object' }],
        this.name,
      );
    }

    const fromVersion =
      typeof raw.schemaVersion === 'number' && Number.isInteger(raw.schemaVersion)
        ? raw.schemaVersion
        : 0;

    if (fromVersion > this.currentVersion) {
      throw new MigrationError(
        `Document ${this.name} has schemaVersion ${fromVersion}, which is newer than supported version ${this.currentVersion}`,
      );
    }

    let current = cloneDefault(raw);
    let version = fromVersion;
    let stepsApplied = 0;

    while (version < this.currentVersion) {
      const step = this.migrationsByFrom.get(version);
      if (!step) {
        throw new MigrationError(
          `Missing migration step for ${this.name} from version ${version} to ${this.currentVersion}`,
        );
      }
      current = step.migrate(current);
      current.schemaVersion = step.toVersion;
      version = step.toVersion;
      stepsApplied += 1;
    }

    if (current.schemaVersion === undefined) {
      current.schemaVersion = this.currentVersion;
    }

    return {
      data: current,
      migrated: stepsApplied > 0,
      fromVersion,
      toVersion: version,
      stepsApplied,
    };
  }

  fromStorage(raw: unknown): { document: T; migrated: boolean; fromVersion: number } {
    const migration = this.migrate(raw);
    const document = this.parse(migration.data);
    return {
      document,
      migrated: migration.migrated,
      fromVersion: migration.fromVersion,
    };
  }

  create(
    input: DeepPartial<T> = {} as DeepPartial<T>,
    options: { id?: string; now?: number } = {},
  ): T {
    const now = options.now ?? Date.now();
    const id =
      options.id ??
      (isPlainObject(input) && typeof input.id === 'string' && input.id.length > 0
        ? input.id
        : generateId(now));

    const baseDefaults: Record<string, unknown> = {
      id,
      schemaVersion: this.currentVersion,
      createdAt: now,
      updatedAt: now,
      ...(this.defaultsFactory
        ? this.defaultsFactory({ id, now, schemaVersion: this.currentVersion })
        : {}),
    };

    const merged = isPlainObject(input)
      ? safeDeepMerge(baseDefaults, input as Record<string, unknown>)
      : baseDefaults;

    return this.parse(merged);
  }

  update(current: T, patch: DeepPartial<T>, options: { now?: number } = {}): T {
    const next = safeDeepMerge(current, patch as Record<string, unknown>);
    if ('updatedAt' in current) {
      next.updatedAt = options.now ?? Date.now();
    }
    return this.parse(next);
  }

  diff(before: T, after: T): Record<string, unknown> {
    return computeDiff(before, after);
  }

  applyDiff(current: T, ops: Record<string, unknown>): T {
    // `parse` may fill defaults in place: give it its own copy, not one sharing parts with `current`.
    const next = cloneDefault(applyDiff(current, ops));
    return this.parse(next);
  }
}
