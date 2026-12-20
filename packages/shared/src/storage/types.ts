import type { CoreDocumentType, CoreDocumentTypeMap, WorldDocument } from '../documents/index.js';

export interface DocumentQuery {
  ids?: readonly string[];
  folder?: string | null;
  type?: string;
  search?: string;
  sortBy?: 'name' | 'sort' | 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
  offset?: number;
  limit?: number;
}

export interface AssetMetadata {
  hash: string;
  mimeType: string;
  size: number;
  filename?: string;
  createdAt: number;
  lastAccessedAt: number;
}

export interface PutAssetMetadata {
  hash?: string;
  mimeType: string;
  filename?: string;
}

export interface StoredAsset {
  data: Uint8Array;
  meta: AssetMetadata;
}

export interface StorageStats {
  documentCount: number;
  assetCount: number;
  assetBytes: number;
  backend: 'memory' | 'indexeddb-opfs' | 'indexeddb' | 'sqlite';
}

export interface WorldSnapshot {
  version: number;
  worldId: string;
  exportedAt: number;
  collections: Partial<{
    [K in CoreDocumentType]: CoreDocumentTypeMap[K][];
  }>;
}

export interface StorageTransaction {
  getDocument<K extends CoreDocumentType>(
    collection: K,
    id: string,
  ): Promise<CoreDocumentTypeMap[K] | null>;
  putDocument<K extends CoreDocumentType>(
    collection: K,
    doc: CoreDocumentTypeMap[K],
  ): Promise<void>;
  deleteDocument(collection: CoreDocumentType, id: string): Promise<boolean>;
}

/**
 * Unified storage contract implemented by:
 * - MemoryStorageAdapter (Node / headless tests)
 * - BrowserStorageAdapter (IndexedDB + OPFS with automatic IDB blob fallback)
 * - TauriSqliteStorageAdapter (Phase 14: Rust SQLite WAL + FTS5 + filesystem)
 */
export interface StorageAdapter {
  readonly backend: StorageStats['backend'];

  open(): Promise<void>;
  close(): Promise<void>;
  isOpen(): boolean;
  clear(): Promise<void>;

  getDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    id: string,
  ): Promise<CoreDocumentTypeMap[K] | null>;

  putDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    doc: CoreDocumentTypeMap[K],
  ): Promise<void>;

  putDocumentsBatch<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    docs: readonly CoreDocumentTypeMap[K][],
  ): Promise<void>;

  deleteDocument(worldId: string, collection: CoreDocumentType, id: string): Promise<boolean>;

  listDocuments<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    query?: DocumentQuery,
  ): Promise<CoreDocumentTypeMap[K][]>;

  countDocuments(
    worldId: string,
    collection: CoreDocumentType,
    query?: DocumentQuery,
  ): Promise<number>;

  listWorlds(): Promise<WorldDocument[]>;

  deleteWorld(worldId: string): Promise<void>;

  transaction<R>(worldId: string, fn: (tx: StorageTransaction) => Promise<R>): Promise<R>;

  putAsset(data: Uint8Array, meta: PutAssetMetadata): Promise<AssetMetadata>;
  getAsset(hash: string): Promise<StoredAsset | null>;
  hasAsset(hash: string): Promise<boolean>;
  deleteAsset(hash: string): Promise<boolean>;
  listAssets(): Promise<AssetMetadata[]>;

  getStorageStats(): Promise<StorageStats>;

  exportWorldSnapshot(worldId: string): Promise<WorldSnapshot>;
  importWorldSnapshot(snapshot: WorldSnapshot, options?: { overwrite?: boolean }): Promise<void>;
}
