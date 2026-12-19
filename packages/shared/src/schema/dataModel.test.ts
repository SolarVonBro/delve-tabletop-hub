import { describe, expect, it } from 'vitest';
import {
  DELETE_KEY,
  DataModel,
  MigrationError,
  SchemaValidationError,
  applyDiff,
  computeDiff,
  s,
} from './index.js';

describe('Schema DSL & DataModel', () => {
  it('validates primitives, defaults, transforms, refinements, unions, and tuples', () => {
    const schema = s.object({
      name: s.string({ trim: true, nonEmpty: true, maxLength: 32 }),
      level: s.number({ int: true, min: 1, max: 20 }).default(1),
      active: s.boolean().default(true),
      role: s.enum(['gm', 'player'] as const),
      coords: s.tuple([s.number(), s.number()]),
      tags: s.array(s.string(), { maxLength: 3 }).default(() => []),
      meta: s.record(s.union([s.string(), s.number()])).default(() => ({})),
      note: s.string().nullable().default(null),
      extra: s.string().optional(),
    });

    const parsed = schema.parse({
      name: '  Валерос  ',
      role: 'player',
      coords: [10, 25],
      meta: { hp: 20, cls: 'fighter' },
      unknownIgnoredKey: 'should be stripped',
    });

    expect(parsed).toEqual({
      name: 'Валерос',
      level: 1,
      active: true,
      role: 'player',
      coords: [10, 25],
      tags: [],
      meta: { hp: 20, cls: 'fighter' },
      note: null,
    });
    expect('unknownIgnoredKey' in parsed).toBe(false);

    // Rejects NaN, Infinity, non-int, out-of-bounds
    expect(schema.safeParse({ ...parsed, level: 1.5 }).success).toBe(false);
    expect(schema.safeParse({ ...parsed, level: 25 }).success).toBe(false);
    expect(schema.safeParse({ ...parsed, coords: [Number.NaN, 0] }).success).toBe(false);
    expect(schema.safeParse({ ...parsed, coords: [Number.POSITIVE_INFINITY, 0] }).success).toBe(
      false,
    );
  });

  it('supports strict and passthrough object modes and discriminated unions', () => {
    const strictObj = s.object({ a: s.number() }, { strict: true });
    expect(strictObj.safeParse({ a: 1, b: 2 }).success).toBe(false);

    const passthroughObj = s.object({ a: s.number() }, { passthrough: true });
    expect(passthroughObj.parse({ a: 1, b: 2 })).toEqual({ a: 1, b: 2 });

    const du = s.discriminatedUnion('kind', {
      circle: s.object({ kind: s.literal('circle'), r: s.number({ min: 1 }) }),
      rect: s.object({ kind: s.literal('rect'), w: s.number(), h: s.number() }),
    });
    expect(du.parse({ kind: 'circle', r: 10 })).toEqual({ kind: 'circle', r: 10 });
    expect(du.safeParse({ kind: 'triangle' }).success).toBe(false);
  });

  it('blocks prototype-pollution keys in schemas, merges, and diffs', () => {
    const rec = s.record(s.number());
    const malicious = JSON.parse('{"__proto__": 1, "safe": 2}') as Record<string, unknown>;
    const res = rec.safeParse(malicious);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.issues[0]?.code).toBe('unsafe_key');
    }

    expect(() => applyDiff({}, { '__proto__.polluted': true })).toThrow(/Unsafe patch segment/);
  });

  it('executes multi-step versioned DataModel migrations cleanly without mutating source', () => {
    const v3Schema = s.object({
      id: s.string({ nonEmpty: true }),
      schemaVersion: s.number({ int: true }),
      createdAt: s.number({ int: true }),
      updatedAt: s.number({ int: true }),
      title: s.string({ nonEmpty: true }),
      hp: s.object({
        value: s.number({ int: true, min: 0 }),
        max: s.number({ int: true, min: 1 }),
      }),
      tags: s.array(s.string()).default(() => []),
    });

    const model = new DataModel({
      name: 'TestCreature',
      currentVersion: 3,
      schema: v3Schema,
      migrations: [
        {
          fromVersion: 1,
          toVersion: 2,
          description: 'Rename name -> title and expand scalar hp into { value, max }',
          migrate: (data) => {
            const next = { ...data };
            next.title = next.name;
            delete next.name;
            const rawHp = typeof next.hp === 'number' ? next.hp : 10;
            next.hp = { value: rawHp, max: rawHp };
            return next;
          },
        },
        {
          fromVersion: 2,
          toVersion: 3,
          description: 'Normalize comma-separated tagString into tags array',
          migrate: (data) => {
            const next = { ...data };
            if (typeof next.tagString === 'string') {
              next.tags = next.tagString
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean);
              delete next.tagString;
            }
            return next;
          },
        },
      ],
    });

    const legacyV1 = {
      id: 'creature-1',
      schemaVersion: 1,
      createdAt: 1000,
      updatedAt: 1000,
      name: 'Гоблин-воин',
      hp: 6,
      tagString: 'goblin, humanoid',
    };

    const loaded = model.fromStorage(legacyV1);
    expect(loaded.migrated).toBe(true);
    expect(loaded.fromVersion).toBe(1);
    expect(loaded.document).toEqual({
      id: 'creature-1',
      schemaVersion: 3,
      createdAt: 1000,
      updatedAt: 1000,
      title: 'Гоблин-воин',
      hp: { value: 6, max: 6 },
      tags: ['goblin', 'humanoid'],
    });
    // Original object untouched
    expect(legacyV1.name).toBe('Гоблин-воин');
    expect(legacyV1.schemaVersion).toBe(1);

    // Future schema version throws MigrationError
    expect(() => model.migrate({ ...loaded.document, schemaVersion: 4 })).toThrow(MigrationError);

    // Missing migration step throws MigrationError
    expect(() => model.migrate({ ...legacyV1, schemaVersion: 0 })).toThrow(MigrationError);
  });

  it('creates, updates, diffs, and applies patches via DataModel', () => {
    const schema = s.object({
      id: s.string({ nonEmpty: true }),
      schemaVersion: s.number({ int: true }),
      createdAt: s.number({ int: true }),
      updatedAt: s.number({ int: true }),
      name: s.string().default('Unnamed'),
      stats: s
        .object({
          hp: s.number().default(10),
          ac: s.number().default(15),
        })
        .default(() => ({ hp: 10, ac: 15 })),
      optionalTag: s.string().optional(),
    });

    const model = new DataModel({
      name: 'Unit',
      currentVersion: 1,
      schema,
    });

    const doc1 = model.create({ name: 'Эзра', optionalTag: 'hero' }, { now: 100 });
    expect(doc1.createdAt).toBe(100);
    expect(doc1.stats).toEqual({ hp: 10, ac: 15 });

    const doc2 = model.update(doc1, { stats: { hp: 7 } }, { now: 200 });
    expect(doc2.stats).toEqual({ hp: 7, ac: 15 });
    expect(doc2.updatedAt).toBe(200);
    expect(doc1.stats.hp).toBe(10); // immutable

    const delta = model.diff(doc1, doc2);
    expect(delta).toEqual({
      'stats.hp': 7,
      updatedAt: 200,
    });

    const patched = model.applyDiff(doc1, delta);
    expect(patched).toEqual(doc2);

    // Deletion diff check
    const rawBefore = { a: 1, b: { c: 2, d: 3 } };
    const rawAfter = { a: 1, b: { c: 2 } };
    const delDiff = computeDiff(rawBefore, rawAfter);
    expect(delDiff['b.d']).toBe(DELETE_KEY);
    expect(applyDiff(rawBefore, delDiff)).toEqual(rawAfter);

    expect(() => model.parse('not-an-object')).toThrow(SchemaValidationError);
  });
});
