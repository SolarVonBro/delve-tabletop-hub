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

function docKey(worldId: string, collection: CoreDocumentType, id: string): string {
  return `${worldId}\0${collection}\0${id}`;
}

function prefixForCollection(worldId: string, collection: CoreDocumentType): string {
  return `${worldId}\0${collection}\0`;
}

function prefixForWorld(worldId: string): string {
  return `${worldId}\0`;
}

/**
 * Full-featured in-memory StorageAdapter with deep-clone isolation,
 * atomic transactional rollback, query/search filtering, and SHA-256 asset store.
 */
export class MemoryStorageAdapter implements StorageAdapter {
  public readonly backend = 'memory' as const;
  private opened = false;
  private documents = new Map<string, Record<string, unknown>>();
  private assets = new Map<string, { data: Uint8Array; meta: AssetMetadata }>();

  private assertOpen(): void {
    if (!this.opened) {
      throw new Error('MemoryStorageAdapter is not open. Call open() first.');
    }
  }

  async open(): Promise<void> {
    this.opened = true;
  }

  async close(): Promise<void> {
    this.opened = false;
  }

  isOpen(): boolean {
    return this.opened;
  }

  async clear(): Promise<void> {
    this.assertOpen();
    this.documents.clear();
    this.assets.clear();
  }

  async getDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    id: string,
  ): Promise<CoreDocumentTypeMap[K] | null> {
    this.assertOpen();
    const doc = this.documents.get(docKey(worldId, collection, id));
    return doc ? (cloneDefault(doc) as CoreDocumentTypeMap[K]) : null;
  }

  async putDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    doc: CoreDocumentTypeMap[K],
  ): Promise<void> {
    this.assertOpen();
    this.documents.set(docKey(worldId, collection, doc.id), cloneDefault(doc));
  }

  async putDocumentsBatch<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    docs: readonly CoreDocumentTypeMap[K][],
  ): Promise<void> {
    this.assertOpen();
    for (const doc of docs) {
      this.documents.set(docKey(worldId, collection, doc.id), cloneDefault(doc));
    }
  }

  async deleteDocument(
    worldId: string,
    collection: CoreDocumentType,
    id: string,
  ): Promise<boolean> {
    this.assertOpen();
    return this.documents.delete(docKey(worldId, collection, id));
  }

  async listDocuments<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    query?: DocumentQuery,
  ): Promise<CoreDocumentTypeMap[K][]> {
    this.assertOpen();
    const prefix = prefixForCollection(worldId, collection);
    const items: Record<string, unknown>[] = [];
    for (const [k, v] of this.documents.entries()) {
      if (k.startsWith(prefix)) {
        items.push(v);
      }
    }
    return applyDocumentQuery(items, query).map((d) => cloneDefault(d) as CoreDocumentTypeMap[K]);
  }

  async countDocuments(
    worldId: string,
    collection: CoreDocumentType,
    query?: DocumentQuery,
  ): Promise<number> {
    const items = await this.listDocuments(worldId, collection, {
      ...query,
      offset: undefined,
      limit: undefined,
    });
    return items.length;
  }

  async listWorlds(): Promise<WorldDocument[]> {
    this.assertOpen();
    const worlds: WorldDocument[] = [];
    for (const [key, doc] of this.documents.entries()) {
      const parts = key.split('\0');
      if (parts[1] === 'World') {
        worlds.push(cloneDefault(doc) as WorldDocument);
      }
    }
    worlds.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    return worlds;
  }

  async deleteWorld(worldId: string): Promise<void> {
    this.assertOpen();
    const prefix = prefixForWorld(worldId);
    for (const key of Array.from(this.documents.keys())) {
      if (key.startsWith(prefix)) {
        this.documents.delete(key);
      }
    }
  }

  async transaction<R>(worldId: string, fn: (tx: StorageTransaction) => Promise<R>): Promise<R> {
    this.assertOpen();
    const prefix = prefixForWorld(worldId);
    const snapshot = new Map<string, Record<string, unknown>>();
    for (const [k, v] of this.documents.entries()) {
      if (k.startsWith(prefix)) {
        snapshot.set(k, cloneDefault(v));
      }
    }

    const tx: StorageTransaction = {
      getDocument: (collection, id) => this.getDocument(worldId, collection, id),
      putDocument: (collection, doc) => this.putDocument(worldId, collection, doc),
      deleteDocument: (collection, id) => this.deleteDocument(worldId, collection, id),
    };

    try {
      return await fn(tx);
    } catch (err) {
      // Atomic rollback of all changes in this world
      for (const key of Array.from(this.documents.keys())) {
        if (key.startsWith(prefix)) {
          this.documents.delete(key);
        }
      }
      for (const [k, v] of snapshot.entries()) {
        this.documents.set(k, v);
      }
      throw err;
    }
  }

  async putAsset(data: Uint8Array, meta: PutAssetMetadata): Promise<AssetMetadata> {
    this.assertOpen();
    const computedHash = await sha256Hex(data);
    if (meta.hash && meta.hash !== computedHash) {
      throw new Error(`Asset hash mismatch: expected ${meta.hash}, computed ${computedHash}`);
    }
    const now = Date.now();
    const existing = this.assets.get(computedHash);
    const recordMeta: AssetMetadata = {
      hash: computedHash,
      mimeType: meta.mimeType,
      size: data.byteLength,
      filename: meta.filename ?? existing?.meta.filename,
      createdAt: existing?.meta.createdAt ?? now,
      lastAccessedAt: now,
    };
    this.assets.set(computedHash, {
      data: new Uint8Array(data),
      meta: recordMeta,
    });
    return { ...recordMeta };
  }

  async getAsset(hash: string): Promise<StoredAsset | null> {
    this.assertOpen();
    const entry = this.assets.get(hash);
    if (!entry) return null;
    entry.meta.lastAccessedAt = Date.now();
    return {
      data: new Uint8Array(entry.data),
      meta: { ...entry.meta },
    };
  }

  async hasAsset(hash: string): Promise<boolean> {
    this.assertOpen();
    return this.assets.has(hash);
  }

  async deleteAsset(hash: string): Promise<boolean> {
    this.assertOpen();
    return this.assets.delete(hash);
  }

  async listAssets(): Promise<AssetMetadata[]> {
    this.assertOpen();
    return Array.from(this.assets.values(), (a) => ({ ...a.meta }));
  }

  async getStorageStats(): Promise<StorageStats> {
    this.assertOpen();
    let assetBytes = 0;
    for (const a of this.assets.values()) {
      assetBytes += a.data.byteLength;
    }
    return {
      documentCount: this.documents.size,
      assetCount: this.assets.size,
      assetBytes,
      backend: this.backend,
    };
  }

  async exportWorldSnapshot(worldId: string): Promise<WorldSnapshot> {
    this.assertOpen();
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
    this.assertOpen();
    await this.transaction(snapshot.worldId, async (tx) => {
      if (options.overwrite) {
        await this.deleteWorld(snapshot.worldId);
      }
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
