import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDocument } from '../documents/index.js';
import {
  BrowserStorageAdapter,
  MemoryStorageAdapter,
  runStorageConformance,
  sha256Hex,
  sha256HexSync,
  type OpfsDirectoryHandle,
  type StorageAdapter,
} from './index.js';

/**
 * In-memory OPFS mock implementing the exact FileSystemDirectoryHandle subset used by BrowserStorageAdapter.
 */
function createMockOpfsRoot(): { root: OpfsDirectoryHandle; fileCount: () => number } {
  const dirs = new Map<string, Map<string, Uint8Array>>();

  const makeDirHandle = (dirPath: string): OpfsDirectoryHandle => ({
    async getDirectoryHandle(name, opts) {
      const nextPath = dirPath ? `${dirPath}/${name}` : name;
      if (!dirs.has(nextPath)) {
        if (!opts?.create) {
          throw new Error(`Directory not found: ${nextPath}`);
        }
        dirs.set(nextPath, new Map());
      }
      return makeDirHandle(nextPath);
    },
    async getFileHandle(name, opts) {
      let bucket = dirs.get(dirPath);
      if (!bucket) {
        if (!opts?.create) throw new Error(`Missing directory: ${dirPath}`);
        bucket = new Map();
        dirs.set(dirPath, bucket);
      }
      if (!bucket.has(name) && !opts?.create) {
        throw new Error(`File not found: ${dirPath}/${name}`);
      }
      return {
        async getFile() {
          const bytes = bucket!.get(name);
          if (!bytes) throw new Error(`File not found: ${dirPath}/${name}`);
          return {
            async arrayBuffer() {
              return bytes.buffer.slice(
                bytes.byteOffset,
                bytes.byteOffset + bytes.byteLength,
              ) as ArrayBuffer;
            },
          };
        },
        async createWritable() {
          let written = new Uint8Array(0);
          return {
            async write(data) {
              written = new Uint8Array(data);
            },
            async close() {
              bucket!.set(name, written);
            },
          };
        },
      };
    },
    async removeEntry(name) {
      const bucket = dirs.get(dirPath);
      bucket?.delete(name);
    },
  });

  return {
    root: makeDirHandle(''),
    fileCount: () => {
      let count = 0;
      for (const bucket of dirs.values()) {
        count += bucket.size;
      }
      return count;
    },
  };
}

function runStorageAdapterContractSuite(
  suiteName: string,
  createAdapter: () => {
    adapter: StorageAdapter;
    expectedBackend: StorageAdapter['backend'];
    onCheckOpfs?: (expectedCount: number) => void;
  },
) {
  describe(`StorageAdapter contract: ${suiteName}`, () => {
    let adapter: StorageAdapter;
    let expectedBackend: StorageAdapter['backend'];
    let onCheckOpfs: ((expectedCount: number) => void) | undefined;

    beforeEach(async () => {
      const setup = createAdapter();
      adapter = setup.adapter;
      expectedBackend = setup.expectedBackend;
      onCheckOpfs = setup.onCheckOpfs;
      await adapter.open();
    });

    afterEach(async () => {
      if (adapter.isOpen()) {
        await adapter.clear();
        await adapter.close();
      }
    });

    it('reports expected backend and performs document CRUD with deep-clone isolation', async () => {
      expect(adapter.isOpen()).toBe(true);
      expect(adapter.backend).toBe(expectedBackend);

      const actor = createDocument('Actor', {
        name: 'Эзра',
        type: 'character',
        system: { hp: 24 },
      });
      await adapter.putDocument('world-1', 'Actor', actor);

      // Mutating original object after put must not corrupt stored copy
      actor.name = 'Изменено локально';

      const fetched = await adapter.getDocument('world-1', 'Actor', actor.id);
      expect(fetched).not.toBeNull();
      expect(fetched!.name).toBe('Эзра');
      expect(fetched!.system).toEqual({ hp: 24 });

      // World isolation
      expect(await adapter.getDocument('world-2', 'Actor', actor.id)).toBeNull();

      // Delete
      expect(await adapter.deleteDocument('world-1', 'Actor', actor.id)).toBe(true);
      expect(await adapter.deleteDocument('world-1', 'Actor', actor.id)).toBe(false);
      expect(await adapter.getDocument('world-1', 'Actor', actor.id)).toBeNull();
    });

    it('supports batch put, queries (folder, type, RU/EN search, sort, pagination), and deleteWorld', async () => {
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
      const otherWorld = createDocument('Actor', { name: 'Чужой актор', type: 'npc' });

      await adapter.putDocumentsBatch('world-1', 'Actor', [a1, a2, a3]);
      await adapter.putDocument('world-2', 'Actor', otherWorld);

      expect(await adapter.countDocuments('world-1', 'Actor')).toBe(3);
      expect(await adapter.countDocuments('world-1', 'Actor', { type: 'npc' })).toBe(2);

      const goblins = await adapter.listDocuments('world-1', 'Actor', {
        search: 'гоблин',
        sortBy: 'sort',
        sortOrder: 'asc',
      });
      expect(goblins.map((a) => a.name)).toEqual(['Гоблин-пиромант', 'Гоблин-разведчик']);

      const paged = await adapter.listDocuments('world-1', 'Actor', {
        sortBy: 'name',
        sortOrder: 'asc',
        offset: 1,
        limit: 1,
      });
      expect(paged).toHaveLength(1);

      const inFolder2 = await adapter.listDocuments('world-1', 'Actor', { folder: 'f-2' });
      expect(inFolder2.map((a) => a.id)).toEqual([a3.id]);

      await adapter.deleteWorld('world-1');
      expect(await adapter.countDocuments('world-1', 'Actor')).toBe(0);
      expect(await adapter.countDocuments('world-2', 'Actor')).toBe(1);
    });

    it('commits and rolls back transactions atomically', async () => {
      const initial = createDocument('Actor', { name: 'Исходный' });
      await adapter.putDocument('world-tx', 'Actor', initial);

      // Successful transaction sees its own staged writes
      await adapter.transaction('world-tx', async (tx) => {
        const created = createDocument('Actor', { id: 'actor-tx-ok', name: 'Создан в TX' });
        await tx.putDocument('Actor', created);
        const inside = await tx.getDocument('Actor', 'actor-tx-ok');
        expect(inside?.name).toBe('Создан в TX');
      });
      expect((await adapter.getDocument('world-tx', 'Actor', 'actor-tx-ok'))?.name).toBe(
        'Создан в TX',
      );

      // Failing transaction rolls back completely
      await expect(
        adapter.transaction('world-tx', async (tx) => {
          await tx.putDocument(
            'Actor',
            createDocument('Actor', { id: 'actor-rollback', name: 'Нет' }),
          );
          await tx.deleteDocument('Actor', initial.id);
          throw new Error('Simulated crash');
        }),
      ).rejects.toThrow('Simulated crash');

      expect(await adapter.getDocument('world-tx', 'Actor', 'actor-rollback')).toBeNull();
      expect((await adapter.getDocument('world-tx', 'Actor', initial.id))?.name).toBe('Исходный');
    });

    it('stores, deduplicates, verifies SHA-256, and deletes content-addressed binary assets', async () => {
      const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6]);
      const expectedHash = await sha256Hex(payload);

      const meta1 = await adapter.putAsset(payload, {
        mimeType: 'image/webp',
        filename: 'tile-0-0.webp',
      });
      expect(meta1.hash).toBe(expectedHash);
      expect(meta1.size).toBe(payload.byteLength);

      // Deduplicating identical content keeps 1 asset
      await adapter.putAsset(payload, { mimeType: 'image/webp', hash: expectedHash });
      expect(await adapter.listAssets()).toHaveLength(1);
      onCheckOpfs?.(1);

      // Hash mismatch rejected
      await expect(
        adapter.putAsset(payload, { mimeType: 'image/webp', hash: '0'.repeat(64) }),
      ).rejects.toThrow(/hash mismatch/i);

      expect(await adapter.hasAsset(expectedHash)).toBe(true);
      const loaded = await adapter.getAsset(expectedHash);
      expect(loaded).not.toBeNull();
      expect(Array.from(loaded!.data)).toEqual(Array.from(payload));

      const stats = await adapter.getStorageStats();
      expect(stats.assetCount).toBe(1);
      expect(stats.assetBytes).toBe(payload.byteLength);

      expect(await adapter.deleteAsset(expectedHash)).toBe(true);
      expect(await adapter.hasAsset(expectedHash)).toBe(false);
      onCheckOpfs?.(0);
    });

    it('passes the portable conformance checks (shared with the desktop SQLite self-test)', async () => {
      const results = await runStorageConformance(adapter, expectedBackend);
      expect(results.filter((r) => !r.ok)).toEqual([]);
      expect(results).toHaveLength(6);
    });

    it('exports and imports complete world snapshots', async () => {
      const world = createDocument('World', { id: 'w-snap', title: 'Снимок мира' });
      const scene = createDocument('Scene', { name: 'Таверна' });
      const actor = createDocument('Actor', { name: 'Трактирщик' });

      await adapter.putDocument('w-snap', 'World', world);
      await adapter.putDocument('w-snap', 'Scene', scene);
      await adapter.putDocument('w-snap', 'Actor', actor);

      const snapshot = await adapter.exportWorldSnapshot('w-snap');
      expect(snapshot.collections.World).toHaveLength(1);
      expect(snapshot.collections.Scene).toHaveLength(1);
      expect(snapshot.collections.Actor).toHaveLength(1);

      await adapter.deleteWorld('w-snap');
      expect(await adapter.countDocuments('w-snap', 'Actor')).toBe(0);

      await adapter.importWorldSnapshot(snapshot, { overwrite: true });
      expect((await adapter.getDocument('w-snap', 'World', 'w-snap'))?.title).toBe('Снимок мира');
      expect((await adapter.getDocument('w-snap', 'Scene', scene.id))?.name).toBe('Таверна');
      expect((await adapter.getDocument('w-snap', 'Actor', actor.id))?.name).toBe('Трактирщик');
    });
  });
}

runStorageAdapterContractSuite('MemoryStorageAdapter', () => ({
  adapter: new MemoryStorageAdapter(),
  expectedBackend: 'memory',
}));

runStorageAdapterContractSuite('BrowserStorageAdapter (IndexedDB + OPFS)', () => {
  const opfs = createMockOpfsRoot();
  return {
    adapter: new BrowserStorageAdapter({
      dbName: `delve-test-opfs-${Math.random().toString(36).slice(2)}`,
      indexedDB: new IDBFactory(),
      opfsRoot: opfs.root,
    }),
    expectedBackend: 'indexeddb-opfs',
    onCheckOpfs: (expected) => {
      expect(opfs.fileCount()).toBe(expected);
    },
  };
});

runStorageAdapterContractSuite('BrowserStorageAdapter (IndexedDB fallback without OPFS)', () => ({
  adapter: new BrowserStorageAdapter({
    dbName: `delve-test-idb-${Math.random().toString(36).slice(2)}`,
    indexedDB: new IDBFactory(),
    opfsRoot: null,
  }),
  expectedBackend: 'indexeddb',
}));

describe('sha256 fallback for non-secure contexts (LAN pages over plain HTTP)', () => {
  it('matches Web Crypto for empty, short, block-boundary and large inputs', async () => {
    const sizes = [0, 1, 3, 55, 56, 63, 64, 65, 119, 1000, 70_001];
    for (const n of sizes) {
      const data = new Uint8Array(n).map((_, i) => (i * 31 + n) & 0xff);
      expect(sha256HexSync(data)).toBe(await sha256Hex(data));
    }
    expect(sha256HexSync(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
