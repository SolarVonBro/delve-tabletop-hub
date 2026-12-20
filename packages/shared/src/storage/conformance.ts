import { createDocument } from '../documents/index.js';
import { sha256Hex } from './hash.js';
import type { StorageAdapter } from './types.js';

/**
 * Framework-free `StorageAdapter` contract checks. Vitest runs them against the browser and memory
 * adapters; the desktop app runs the very same checks against its native SQLite backend in its
 * self-test (`DELVE_SELFTEST`), so every backend behaves identically.
 */
export interface ConformanceResult {
  name: string;
  ok: boolean;
  error?: string;
  ms: number;
}

class ConformanceError extends Error {}

function eq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new ConformanceError(`${label}: expected ${e}, got ${a}`);
}

async function rejects(fn: () => Promise<unknown>, pattern: RegExp, label: string): Promise<void> {
  try {
    await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!pattern.test(msg)) throw new ConformanceError(`${label}: wrong error "${msg}"`);
    return;
  }
  throw new ConformanceError(`${label}: expected a rejection`);
}

type Check = [name: string, run: (s: StorageAdapter) => Promise<void>];

const CHECKS: Check[] = [
  [
    'document CRUD, deep-clone isolation, world isolation',
    async (s) => {
      const actor = createDocument('Actor', {
        name: 'Эзра',
        type: 'character',
        system: { hp: 24 },
      });
      await s.putDocument('world-1', 'Actor', actor);
      actor.name = 'Изменено локально';
      const fetched = await s.getDocument('world-1', 'Actor', actor.id);
      eq(fetched?.name, 'Эзра', 'stored copy');
      eq(fetched?.system, { hp: 24 }, 'nested data');
      eq(await s.getDocument('world-2', 'Actor', actor.id), null, 'other world');
      eq(await s.deleteDocument('world-1', 'Actor', actor.id), true, 'delete');
      eq(await s.deleteDocument('world-1', 'Actor', actor.id), false, 'delete again');
      eq(await s.getDocument('world-1', 'Actor', actor.id), null, 'deleted');
    },
  ],
  [
    'batch put, folder/type/RU search/sort/pagination queries, deleteWorld',
    async (s) => {
      const a1 = createDocument('Actor', {
        name: 'Гоблин-разведчик',
        type: 'npc',
        folder: 'f-1',
        sort: 20,
      });
      const a2 = createDocument('Actor', {
        name: 'Гоблин-пиромант',
        type: 'npc',
        folder: 'f-1',
        sort: 10,
      });
      const a3 = createDocument('Actor', {
        name: 'Валерос Воин',
        type: 'character',
        folder: 'f-2',
        sort: 5,
      });
      await s.putDocumentsBatch('world-1', 'Actor', [a1, a2, a3]);
      await s.putDocument(
        'world-2',
        'Actor',
        createDocument('Actor', { name: 'Чужой гоблин', type: 'npc' }),
      );
      eq(await s.countDocuments('world-1', 'Actor'), 3, 'count');
      eq(await s.countDocuments('world-1', 'Actor', { type: 'npc' }), 2, 'count by type');
      const goblins = await s.listDocuments('world-1', 'Actor', {
        search: 'ГОБЛИН',
        sortBy: 'sort',
        sortOrder: 'asc',
      });
      eq(
        goblins.map((a) => a.name),
        ['Гоблин-пиромант', 'Гоблин-разведчик'],
        'search + sort',
      );
      eq(
        (await s.listDocuments('world-1', 'Actor', { search: 'гоб раз' })).map((a) => a.id),
        [a1.id],
        'every token must match',
      );
      const paged = await s.listDocuments('world-1', 'Actor', {
        sortBy: 'name',
        sortOrder: 'desc',
        offset: 1,
        limit: 1,
      });
      eq(
        paged.map((a) => a.name),
        ['Гоблин-пиромант'],
        'name desc page',
      );
      eq(
        (await s.listDocuments('world-1', 'Actor', { folder: 'f-2' })).map((a) => a.id),
        [a3.id],
        'folder',
      );
      eq(
        (await s.listDocuments('world-1', 'Actor', { ids: [a3.id, a1.id] })).map((a) => a.id),
        [a1.id, a3.id],
        'ids keep storage order',
      );
      eq(
        await s.countDocuments('world-1', 'Actor', { search: 'гоблин', limit: 1 }),
        2,
        'count ignores limit',
      );
      await s.putDocument(
        'world-2',
        'World',
        createDocument('World', { id: 'world-2', title: 'Второй мир', updatedAt: 200 }),
      );
      await s.putDocument(
        'world-1',
        'World',
        createDocument('World', { id: 'world-1', title: 'Первый мир', updatedAt: 100 }),
      );
      const worlds = await s.listWorlds();
      eq(
        worlds.map((w) => w.id),
        ['world-2', 'world-1'],
        'listWorlds ordered by updatedAt desc',
      );
      await s.deleteWorld('world-1');
      eq(await s.countDocuments('world-1', 'Actor'), 0, 'world deleted');
      eq(await s.countDocuments('world-2', 'Actor'), 1, 'other world kept');
      eq(
        (await s.listWorlds()).map((w) => w.id),
        ['world-2'],
        'listWorlds after deleteWorld',
      );
    },
  ],
  [
    'transactions commit atomically and roll back on errors',
    async (s) => {
      const initial = createDocument('Actor', { name: 'Исходный' });
      await s.putDocument('world-tx', 'Actor', initial);
      await s.transaction('world-tx', async (tx) => {
        await tx.putDocument(
          'Actor',
          createDocument('Actor', { id: 'actor-tx-ok', name: 'Создан в TX' }),
        );
        eq((await tx.getDocument('Actor', 'actor-tx-ok'))?.name, 'Создан в TX', 'own staged write');
        eq(await tx.deleteDocument('Actor', 'missing'), false, 'delete missing');
      });
      eq(
        (await s.getDocument('world-tx', 'Actor', 'actor-tx-ok'))?.name,
        'Создан в TX',
        'committed',
      );
      await rejects(
        () =>
          s.transaction('world-tx', async (tx) => {
            await tx.putDocument(
              'Actor',
              createDocument('Actor', { id: 'actor-rollback', name: 'Нет' }),
            );
            eq(await tx.deleteDocument('Actor', initial.id), true, 'staged delete');
            eq(await tx.getDocument('Actor', initial.id), null, 'deleted inside tx');
            throw new Error('Simulated crash');
          }),
        /Simulated crash/,
        'failing transaction',
      );
      eq(await s.getDocument('world-tx', 'Actor', 'actor-rollback'), null, 'rolled back put');
      eq(
        (await s.getDocument('world-tx', 'Actor', initial.id))?.name,
        'Исходный',
        'rolled back delete',
      );
    },
  ],
  [
    'content-addressed assets: dedup, SHA-256 verification, delete',
    async (s) => {
      const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6]);
      const hash = await sha256Hex(payload);
      const meta = await s.putAsset(payload, { mimeType: 'image/webp', filename: 'тайл 0-0.webp' });
      eq(
        [meta.hash, meta.size, meta.filename],
        [hash, payload.byteLength, 'тайл 0-0.webp'],
        'meta',
      );
      await s.putAsset(payload, { mimeType: 'image/webp', hash });
      eq((await s.listAssets()).length, 1, 'deduplicated');
      await rejects(
        () => s.putAsset(payload, { mimeType: 'image/webp', hash: '0'.repeat(64) }),
        /hash mismatch/i,
        'hash mismatch',
      );
      eq(await s.hasAsset(hash), true, 'has');
      const loaded = await s.getAsset(hash);
      eq(Array.from(loaded?.data ?? []), Array.from(payload), 'bytes');
      eq(loaded?.meta.mimeType, 'image/webp', 'mime');
      const stats = await s.getStorageStats();
      eq([stats.assetCount, stats.assetBytes], [1, payload.byteLength], 'stats');
      eq(await s.getAsset('f'.repeat(64)), null, 'missing asset');
      eq(await s.deleteAsset(hash), true, 'delete');
      eq(await s.hasAsset(hash), false, 'deleted');
    },
  ],
  [
    'world snapshots export and import with overwrite',
    async (s) => {
      const world = createDocument('World', { id: 'w-snap', title: 'Снимок мира' });
      const scene = createDocument('Scene', { name: 'Таверна' });
      const actor = createDocument('Actor', { name: 'Трактирщик' });
      await s.putDocument('w-snap', 'World', world);
      await s.putDocument('w-snap', 'Scene', scene);
      await s.putDocument('w-snap', 'Actor', actor);
      const snapshot = await s.exportWorldSnapshot('w-snap');
      eq(
        [
          snapshot.collections.World?.length,
          snapshot.collections.Scene?.length,
          snapshot.collections.Actor?.length,
        ],
        [1, 1, 1],
        'exported collections',
      );
      await s.putDocument('w-snap', 'Actor', createDocument('Actor', { name: 'Лишний' }));
      await s.importWorldSnapshot(snapshot, { overwrite: true });
      eq(await s.countDocuments('w-snap', 'Actor'), 1, 'overwrite replaced the world');
      eq((await s.getDocument('w-snap', 'World', 'w-snap'))?.title, 'Снимок мира', 'world');
      eq((await s.getDocument('w-snap', 'Scene', scene.id))?.name, 'Таверна', 'scene');
    },
  ],
];

/** Runs every check on a clean, open adapter (it is cleared before each check and at the end). */
export async function runStorageConformance(
  adapter: StorageAdapter,
  expectedBackend: StorageAdapter['backend'],
): Promise<ConformanceResult[]> {
  const results: ConformanceResult[] = [];
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  results.push({
    name: 'backend',
    ok: adapter.backend === expectedBackend && adapter.isOpen(),
    error: adapter.backend === expectedBackend ? undefined : `backend ${adapter.backend}`,
    ms: 0,
  });
  for (const [name, run] of CHECKS) {
    const t0 = now();
    try {
      await adapter.clear();
      await run(adapter);
      results.push({ name, ok: true, ms: Math.round(now() - t0) });
    } catch (err) {
      results.push({
        name,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        ms: Math.round(now() - t0),
      });
    }
  }
  await adapter.clear();
  return results;
}
