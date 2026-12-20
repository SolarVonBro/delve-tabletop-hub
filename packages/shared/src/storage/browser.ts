import { cloneDefault } from '../schema/index.js';
import {
  CORE_DOCUMENT_TYPES,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type WorldDocument,
} from '../documents/index.js';
import { sha256Hex } from './hash.js';
import { applyDocumentQuery } from './query.js';
import type {
  AssetMetadata,
  DocumentQuery,
  PutAssetMetadata,
  StorageAdapter,
  StorageStats,
  StorageTransaction,
  StoredAsset,
  WorldSnapshot,
} from './types.js';

export interface OpfsWritableStream {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface OpfsFileHandle {
  getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
  createWritable(): Promise<OpfsWritableStream>;
}

export interface OpfsDirectoryHandle {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
}

export interface BrowserStorageOptions {
  dbName?: string;
  indexedDB?: IDBFactory;
  /**
   * Optional OPFS root handle or async resolver.
   * When omitted in browsers, attempts `navigator.storage.getDirectory()`.
   * Pass `null` to force pure IndexedDB fallback (e.g., for fallback testing).
   */
  opfsRoot?: OpfsDirectoryHandle | null | (() => Promise<OpfsDirectoryHandle | null>);
}

interface StoredDocRecord {
  pk: string;
  worldId: string;
  collection: CoreDocumentType;
  id: string;
  worldCollection: string;
  data: Record<string, unknown>;
}

interface StoredAssetBlobRecord {
  hash: string;
  data: Uint8Array;
}

const DB_VERSION = 1;
const STORE_DOCUMENTS = 'documents';
const STORE_ASSET_META = 'assetMeta';
const STORE_ASSET_BLOBS = 'assetBlobs';
const OPFS_ASSETS_DIR = 'delve-assets';

function makePk(worldId: string, collection: CoreDocumentType, id: string): string {
  return `${worldId}\0${collection}\0${id}`;
}

function makeWorldCollection(worldId: string, collection: CoreDocumentType): string {
  return `${worldId}\0${collection}`;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionToPromise(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Browser storage engine backed by IndexedDB (structured documents + metadata)
 * and OPFS (Origin Private File System) for fast content-addressed binary assets,
 * with automatic fallback to IndexedDB blob storage when OPFS is unavailable.
 */
export class BrowserStorageAdapter implements StorageAdapter {
  private readonly dbName: string;
  private readonly idbFactory: IDBFactory;
  private readonly opfsOption?: BrowserStorageOptions['opfsRoot'];
  private db: IDBDatabase | null = null;
  private opfsAssetsDir: OpfsDirectoryHandle | null = null;

  constructor(options: BrowserStorageOptions = {}) {
    this.dbName = options.dbName ?? 'delve-tabletop-hub';
    const factory = options.indexedDB ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error('IndexedDB is not available in this environment');
    }
    this.idbFactory = factory;
    this.opfsOption = options.opfsRoot;
  }

  get backend(): StorageStats['backend'] {
    return this.opfsAssetsDir ? 'indexeddb-opfs' : 'indexeddb';
  }

  private assertDb(): IDBDatabase {
    if (!this.db) {
      throw new Error('BrowserStorageAdapter is not open. Call open() first.');
    }
    return this.db;
  }

  async open(): Promise<void> {
    if (this.db) return;

    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = this.idbFactory.open(this.dbName, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DOCUMENTS)) {
          const docStore = db.createObjectStore(STORE_DOCUMENTS, { keyPath: 'pk' });
          docStore.createIndex('by_world', 'worldId', { unique: false });
          docStore.createIndex('by_world_collection', 'worldCollection', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_ASSET_META)) {
          db.createObjectStore(STORE_ASSET_META, { keyPath: 'hash' });
        }
        if (!db.objectStoreNames.contains(STORE_ASSET_BLOBS)) {
          db.createObjectStore(STORE_ASSET_BLOBS, { keyPath: 'hash' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    });

    this.opfsAssetsDir = await this.resolveOpfsAssetsDir();
  }

  private async resolveOpfsAssetsDir(): Promise<OpfsDirectoryHandle | null> {
    try {
      let root: OpfsDirectoryHandle | null = null;
      if (this.opfsOption === null) {
        return null;
      } else if (typeof this.opfsOption === 'function') {
        root = await this.opfsOption();
      } else if (this.opfsOption) {
        root = this.opfsOption;
      } else if (
        typeof navigator !== 'undefined' &&
        navigator.storage &&
        typeof (navigator.storage as { getDirectory?: () => Promise<OpfsDirectoryHandle> })
          .getDirectory === 'function'
      ) {
        root = await (
          navigator.storage as { getDirectory: () => Promise<OpfsDirectoryHandle> }
        ).getDirectory();
      }

      if (!root) return null;
      return await root.getDirectoryHandle(OPFS_ASSETS_DIR, { create: true });
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.opfsAssetsDir = null;
  }

  isOpen(): boolean {
    return this.db !== null;
  }

  async clear(): Promise<void> {
    const db = this.assertDb();
    if (this.opfsAssetsDir) {
      const existingAssets = await this.listAssets();
      for (const asset of existingAssets) {
        await this.deleteOpfsFile(asset.hash);
      }
    }
    const tx = db.transaction([STORE_DOCUMENTS, STORE_ASSET_META, STORE_ASSET_BLOBS], 'readwrite');
    tx.objectStore(STORE_DOCUMENTS).clear();
    tx.objectStore(STORE_ASSET_META).clear();
    tx.objectStore(STORE_ASSET_BLOBS).clear();
    await transactionToPromise(tx);
  }

  async getDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    id: string,
  ): Promise<CoreDocumentTypeMap[K] | null> {
    const db = this.assertDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readonly');
    const rec = await requestToPromise<StoredDocRecord | undefined>(
      tx.objectStore(STORE_DOCUMENTS).get(makePk(worldId, collection, id)),
    );
    return rec ? (cloneDefault(rec.data) as CoreDocumentTypeMap[K]) : null;
  }

  async putDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    doc: CoreDocumentTypeMap[K],
  ): Promise<void> {
    const db = this.assertDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
    const record: StoredDocRecord = {
      pk: makePk(worldId, collection, doc.id),
      worldId,
      collection,
      id: doc.id,
      worldCollection: makeWorldCollection(worldId, collection),
      data: cloneDefault(doc),
    };
    tx.objectStore(STORE_DOCUMENTS).put(record);
    await transactionToPromise(tx);
  }

  async putDocumentsBatch<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    docs: readonly CoreDocumentTypeMap[K][],
  ): Promise<void> {
    if (docs.length === 0) return;
    const db = this.assertDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
    const store = tx.objectStore(STORE_DOCUMENTS);
    const wc = makeWorldCollection(worldId, collection);
    for (const doc of docs) {
      const record: StoredDocRecord = {
        pk: makePk(worldId, collection, doc.id),
        worldId,
        collection,
        id: doc.id,
        worldCollection: wc,
        data: cloneDefault(doc),
      };
      store.put(record);
    }
    await transactionToPromise(tx);
  }

  async deleteDocument(
    worldId: string,
    collection: CoreDocumentType,
    id: string,
  ): Promise<boolean> {
    const db = this.assertDb();
    const pk = makePk(worldId, collection, id);
    const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
    const store = tx.objectStore(STORE_DOCUMENTS);
    const existing = await requestToPromise<StoredDocRecord | undefined>(store.get(pk));
    if (!existing) {
      await transactionToPromise(tx);
      return false;
    }
    store.delete(pk);
    await transactionToPromise(tx);
    return true;
  }

  async listDocuments<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    query?: DocumentQuery,
  ): Promise<CoreDocumentTypeMap[K][]> {
    const db = this.assertDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readonly');
    const idx = tx.objectStore(STORE_DOCUMENTS).index('by_world_collection');
    const records = await requestToPromise<StoredDocRecord[]>(
      idx.getAll(makeWorldCollection(worldId, collection)),
    );
    const docs = records.map((r) => r.data);
    return applyDocumentQuery(docs, query).map((d) => cloneDefault(d) as CoreDocumentTypeMap[K]);
  }

  async countDocuments(
    worldId: string,
    collection: CoreDocumentType,
    query?: DocumentQuery,
  ): Promise<number> {
    const list = await this.listDocuments(worldId, collection, {
      ...query,
      offset: undefined,
      limit: undefined,
    });
    return list.length;
  }

  async listWorlds(): Promise<WorldDocument[]> {
    const db = this.assertDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readonly');
    const records = await requestToPromise<StoredDocRecord[]>(
      tx.objectStore(STORE_DOCUMENTS).getAll(),
    );
    const worlds = records
      .filter((r) => r.collection === 'World')
      .map((r) => cloneDefault(r.data) as WorldDocument);
    worlds.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    return worlds;
  }

  async deleteWorld(worldId: string): Promise<void> {
    const db = this.assertDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
    const store = tx.objectStore(STORE_DOCUMENTS);
    const idx = store.index('by_world');
    const keys = await requestToPromise<IDBValidKey[]>(idx.getAllKeys(worldId));
    for (const key of keys) {
      store.delete(key);
    }
    await transactionToPromise(tx);
  }

  /**
   * Buffers writes/deletes during the async callback and commits them in a single
   * atomic IndexedDB readwrite transaction. If the callback throws, nothing is committed.
   */
  async transaction<R>(worldId: string, fn: (tx: StorageTransaction) => Promise<R>): Promise<R> {
    const db = this.assertDb();
    const stagedPuts = new Map<string, StoredDocRecord>();
    const stagedDeletes = new Set<string>();

    const txApi: StorageTransaction = {
      getDocument: async <K extends CoreDocumentType>(
        collection: K,
        id: string,
      ): Promise<CoreDocumentTypeMap[K] | null> => {
        const pk = makePk(worldId, collection, id);
        if (stagedDeletes.has(pk)) return null;
        const staged = stagedPuts.get(pk);
        if (staged) return cloneDefault(staged.data) as CoreDocumentTypeMap[K];
        return this.getDocument(worldId, collection, id);
      },
      putDocument: async <K extends CoreDocumentType>(
        collection: K,
        doc: CoreDocumentTypeMap[K],
      ): Promise<void> => {
        const pk = makePk(worldId, collection, doc.id);
        stagedDeletes.delete(pk);
        stagedPuts.set(pk, {
          pk,
          worldId,
          collection,
          id: doc.id,
          worldCollection: makeWorldCollection(worldId, collection),
          data: cloneDefault(doc),
        });
      },
      deleteDocument: async (collection: CoreDocumentType, id: string): Promise<boolean> => {
        const pk = makePk(worldId, collection, id);
        const existed =
          stagedPuts.has(pk) || (await this.getDocument(worldId, collection, id)) !== null;
        stagedPuts.delete(pk);
        stagedDeletes.add(pk);
        return existed;
      },
    };

    const result = await fn(txApi);

    if (stagedPuts.size > 0 || stagedDeletes.size > 0) {
      const idbTx = db.transaction(STORE_DOCUMENTS, 'readwrite');
      const store = idbTx.objectStore(STORE_DOCUMENTS);
      for (const pk of stagedDeletes) {
        store.delete(pk);
      }
      for (const rec of stagedPuts.values()) {
        store.put(rec);
      }
      await transactionToPromise(idbTx);
    }

    return result;
  }

  private async writeOpfsFile(hash: string, data: Uint8Array): Promise<void> {
    const dir = this.opfsAssetsDir!;
    const bucket = await dir.getDirectoryHandle(hash.slice(0, 2), { create: true });
    const fileHandle = await bucket.getFileHandle(hash, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(new Uint8Array(data));
    await writable.close();
  }

  private async readOpfsFile(hash: string): Promise<Uint8Array | null> {
    if (!this.opfsAssetsDir) return null;
    try {
      const bucket = await this.opfsAssetsDir.getDirectoryHandle(hash.slice(0, 2), {
        create: false,
      });
      const fileHandle = await bucket.getFileHandle(hash, { create: false });
      const file = await fileHandle.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
  }

  private async deleteOpfsFile(hash: string): Promise<void> {
    if (!this.opfsAssetsDir) return;
    try {
      const bucket = await this.opfsAssetsDir.getDirectoryHandle(hash.slice(0, 2), {
        create: false,
      });
      await bucket.removeEntry(hash);
    } catch {
      // Ignore if file already absent
    }
  }

  async putAsset(data: Uint8Array, meta: PutAssetMetadata): Promise<AssetMetadata> {
    const db = this.assertDb();
    const computedHash = await sha256Hex(data);
    if (meta.hash && meta.hash !== computedHash) {
      throw new Error(`Asset hash mismatch: expected ${meta.hash}, computed ${computedHash}`);
    }

    const existingTx = db.transaction(STORE_ASSET_META, 'readonly');
    const existing = await requestToPromise<AssetMetadata | undefined>(
      existingTx.objectStore(STORE_ASSET_META).get(computedHash),
    );

    const now = Date.now();
    const recordMeta: AssetMetadata = {
      hash: computedHash,
      mimeType: meta.mimeType,
      size: data.byteLength,
      filename: meta.filename ?? existing?.filename,
      createdAt: existing?.createdAt ?? now,
      lastAccessedAt: now,
    };

    if (this.opfsAssetsDir) {
      await this.writeOpfsFile(computedHash, data);
      const tx = db.transaction(STORE_ASSET_META, 'readwrite');
      tx.objectStore(STORE_ASSET_META).put(recordMeta);
      await transactionToPromise(tx);
    } else {
      const tx = db.transaction([STORE_ASSET_META, STORE_ASSET_BLOBS], 'readwrite');
      tx.objectStore(STORE_ASSET_META).put(recordMeta);
      const blobRecord: StoredAssetBlobRecord = {
        hash: computedHash,
        data: new Uint8Array(data),
      };
      tx.objectStore(STORE_ASSET_BLOBS).put(blobRecord);
      await transactionToPromise(tx);
    }

    return { ...recordMeta };
  }

  async getAsset(hash: string): Promise<StoredAsset | null> {
    const db = this.assertDb();
    const metaTx = db.transaction(STORE_ASSET_META, 'readonly');
    const meta = await requestToPromise<AssetMetadata | undefined>(
      metaTx.objectStore(STORE_ASSET_META).get(hash),
    );
    if (!meta) return null;

    let bytes: Uint8Array | null = null;
    if (this.opfsAssetsDir) {
      bytes = await this.readOpfsFile(hash);
    }
    if (!bytes) {
      const blobTx = db.transaction(STORE_ASSET_BLOBS, 'readonly');
      const rec = await requestToPromise<StoredAssetBlobRecord | undefined>(
        blobTx.objectStore(STORE_ASSET_BLOBS).get(hash),
      );
      if (rec) {
        bytes = new Uint8Array(rec.data);
      }
    }
    if (!bytes) return null;

    const updatedMeta: AssetMetadata = { ...meta, lastAccessedAt: Date.now() };
    const touchTx = db.transaction(STORE_ASSET_META, 'readwrite');
    touchTx.objectStore(STORE_ASSET_META).put(updatedMeta);
    await transactionToPromise(touchTx);

    return { data: bytes, meta: updatedMeta };
  }

  async hasAsset(hash: string): Promise<boolean> {
    const db = this.assertDb();
    const tx = db.transaction(STORE_ASSET_META, 'readonly');
    const key = await requestToPromise<IDBValidKey | undefined>(
      tx.objectStore(STORE_ASSET_META).getKey(hash),
    );
    return key !== undefined;
  }

  async deleteAsset(hash: string): Promise<boolean> {
    const db = this.assertDb();
    const exists = await this.hasAsset(hash);
    if (!exists) return false;

    if (this.opfsAssetsDir) {
      await this.deleteOpfsFile(hash);
    }
    const tx = db.transaction([STORE_ASSET_META, STORE_ASSET_BLOBS], 'readwrite');
    tx.objectStore(STORE_ASSET_META).delete(hash);
    tx.objectStore(STORE_ASSET_BLOBS).delete(hash);
    await transactionToPromise(tx);
    return true;
  }

  async listAssets(): Promise<AssetMetadata[]> {
    const db = this.assertDb();
    const tx = db.transaction(STORE_ASSET_META, 'readonly');
    return requestToPromise<AssetMetadata[]>(tx.objectStore(STORE_ASSET_META).getAll());
  }

  async getStorageStats(): Promise<StorageStats> {
    const db = this.assertDb();
    const tx = db.transaction([STORE_DOCUMENTS, STORE_ASSET_META], 'readonly');
    const [documentCount, assets] = await Promise.all([
      requestToPromise<number>(tx.objectStore(STORE_DOCUMENTS).count()),
      requestToPromise<AssetMetadata[]>(tx.objectStore(STORE_ASSET_META).getAll()),
    ]);
    let assetBytes = 0;
    for (const asset of assets) {
      assetBytes += asset.size;
    }
    return {
      documentCount,
      assetCount: assets.length,
      assetBytes,
      backend: this.backend,
    };
  }

  async exportWorldSnapshot(worldId: string): Promise<WorldSnapshot> {
    this.assertDb();
    const collections: WorldSnapshot['collections'] = {};
    for (const collection of CORE_DOCUMENT_TYPES) {
      const docs = await this.listDocuments(worldId, collection);
      if (docs.length > 0) {
        (collections as Record<string, unknown[]>)[collection] = docs;
      }
    }
    return {
      version: 1,
      worldId,
      exportedAt: Date.now(),
      collections,
    };
  }

  async importWorldSnapshot(
    snapshot: WorldSnapshot,
    options: { overwrite?: boolean } = {},
  ): Promise<void> {
    this.assertDb();
    if (options.overwrite) {
      await this.deleteWorld(snapshot.worldId);
    }
    await this.transaction(snapshot.worldId, async (tx) => {
      for (const collection of CORE_DOCUMENT_TYPES) {
        const list = snapshot.collections[collection];
        if (!list) continue;
        for (const doc of list) {
          await tx.putDocument(collection, doc as never);
        }
      }
    });
  }
}
