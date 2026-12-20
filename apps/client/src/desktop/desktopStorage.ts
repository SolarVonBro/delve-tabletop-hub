import {
  CORE_DOCUMENT_TYPES,
  type AssetMetadata,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type DocumentQuery,
  type NativeTilePyramidSlicer,
  type PutAssetMetadata,
  type StorageAdapter,
  type StorageStats,
  type StorageTransaction,
  type StoredAsset,
  type WorldDocument,
  type WorldSnapshot,
} from '@delve/shared';
import { toBytes, type DesktopIpc } from './ipc.js';

type AnyDoc = { id: string } & Record<string, unknown>;
type TxOp =
  { op: 'put'; collection: string; doc: AnyDoc } | { op: 'delete'; collection: string; id: string };

const BATCH = 500;

/**
 * `StorageAdapter` of the desktop app: SQLite (WAL + FTS5 trigram search) and content-addressed asset files
 * in the native shell (`apps/desktop/src-tauri/src/storage.rs`). Documents cross the IPC as JSON (which
 * also gives the deep-clone isolation of the other adapters), assets and tiles as raw bytes. Transactions
 * stage their writes here and commit them atomically in one SQLite transaction.
 */
export class DesktopStorageAdapter implements StorageAdapter, NativeTilePyramidSlicer {
  readonly backend = 'sqlite' as const;
  private opened = false;

  constructor(private readonly ipc: DesktopIpc) {}

  private assertOpen(): void {
    if (!this.opened) throw new Error('DesktopStorageAdapter is not open. Call open() first.');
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
    await this.ipc.invoke('storage_clear');
  }

  async getDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    id: string,
  ): Promise<CoreDocumentTypeMap[K] | null> {
    this.assertOpen();
    return this.ipc.invoke<CoreDocumentTypeMap[K] | null>('storage_get', {
      world: worldId,
      collection,
      id,
    });
  }

  async putDocument<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    doc: CoreDocumentTypeMap[K],
  ): Promise<void> {
    await this.putDocumentsBatch(worldId, collection, [doc]);
  }

  async putDocumentsBatch<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    docs: readonly CoreDocumentTypeMap[K][],
  ): Promise<void> {
    this.assertOpen();
    for (let i = 0; i < docs.length; i += BATCH) {
      await this.ipc.invoke('storage_put', {
        world: worldId,
        collection,
        docs: docs.slice(i, i + BATCH),
      });
    }
  }

  async deleteDocument(
    worldId: string,
    collection: CoreDocumentType,
    id: string,
  ): Promise<boolean> {
    this.assertOpen();
    return this.ipc.invoke<boolean>('storage_delete', { world: worldId, collection, id });
  }

  async listDocuments<K extends CoreDocumentType>(
    worldId: string,
    collection: K,
    query?: DocumentQuery,
  ): Promise<CoreDocumentTypeMap[K][]> {
    this.assertOpen();
    return this.ipc.invoke<CoreDocumentTypeMap[K][]>('storage_list', {
      world: worldId,
      collection,
      query: query ?? null,
    });
  }

  async countDocuments(
    worldId: string,
    collection: CoreDocumentType,
    query?: DocumentQuery,
  ): Promise<number> {
    this.assertOpen();
    const rest = { ...query };
    delete rest.offset;
    delete rest.limit;
    return this.ipc.invoke<number>('storage_count', { world: worldId, collection, query: rest });
  }

  async listWorlds(): Promise<WorldDocument[]> {
    this.assertOpen();
    return this.ipc.invoke<WorldDocument[]>('storage_list_worlds');
  }

  async deleteWorld(worldId: string): Promise<void> {
    this.assertOpen();
    await this.ipc.invoke('storage_delete_world', { world: worldId });
  }

  async transaction<R>(worldId: string, fn: (tx: StorageTransaction) => Promise<R>): Promise<R> {
    this.assertOpen();
    const staged = new Map<string, { collection: string; id: string; doc: AnyDoc | null }>();
    const key = (collection: string, id: string) => `${collection}\u0000${id}`;
    const tx: StorageTransaction = {
      getDocument: async (collection, id) => {
        const s = staged.get(key(collection, id));
        if (s) return s.doc ? structuredClone(s.doc as never) : null;
        return this.getDocument(worldId, collection, id);
      },
      putDocument: async (collection, doc) => {
        const k = key(collection, doc.id);
        staged.delete(k);
        staged.set(k, { collection, id: doc.id, doc: structuredClone(doc) as AnyDoc });
      },
      deleteDocument: async (collection, id) => {
        const k = key(collection, id);
        const s = staged.get(k);
        const existed = s
          ? s.doc !== null
          : (await this.getDocument(worldId, collection, id)) !== null;
        staged.delete(k);
        staged.set(k, { collection, id, doc: null });
        return existed;
      },
    };
    const result = await fn(tx);
    await this.apply(worldId, [...staged.values()], false);
    return result;
  }

  private async apply(
    worldId: string,
    writes: Array<{ collection: string; id: string; doc: AnyDoc | null }>,
    replaceWorld: boolean,
  ): Promise<void> {
    if (!writes.length && !replaceWorld) return;
    const ops: TxOp[] = writes.map((w) =>
      w.doc
        ? { op: 'put', collection: w.collection, doc: w.doc }
        : { op: 'delete', collection: w.collection, id: w.id },
    );
    await this.ipc.invoke('storage_apply', { world: worldId, ops, replaceWorld });
  }

  async putAsset(data: Uint8Array, meta: PutAssetMetadata): Promise<AssetMetadata> {
    this.assertOpen();
    return this.ipc.invoke<AssetMetadata>('asset_put', data, {
      headers: {
        'x-mime': encodeURIComponent(meta.mimeType),
        'x-filename': encodeURIComponent(meta.filename ?? ''),
        'x-hash': meta.hash ?? '',
      },
    });
  }

  async getAsset(hash: string): Promise<StoredAsset | null> {
    this.assertOpen();
    const packed = toBytes(await this.ipc.invoke<ArrayBuffer>('asset_get', { hash }));
    if (packed.byteLength === 0) return null;
    const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
    const metaLen = view.getUint32(0, true);
    const meta = JSON.parse(
      new TextDecoder().decode(packed.subarray(4, 4 + metaLen)),
    ) as AssetMetadata;
    return { meta, data: packed.slice(4 + metaLen) };
  }

  async hasAsset(hash: string): Promise<boolean> {
    this.assertOpen();
    return this.ipc.invoke<boolean>('asset_has', { hash });
  }

  async deleteAsset(hash: string): Promise<boolean> {
    this.assertOpen();
    return this.ipc.invoke<boolean>('asset_delete', { hash });
  }

  async listAssets(): Promise<AssetMetadata[]> {
    this.assertOpen();
    return this.ipc.invoke<AssetMetadata[]>('asset_list');
  }

  async getStorageStats(): Promise<StorageStats> {
    this.assertOpen();
    return this.ipc.invoke<StorageStats>('storage_stats');
  }

  async exportWorldSnapshot(worldId: string): Promise<WorldSnapshot> {
    this.assertOpen();
    const collections = await this.ipc.invoke<WorldSnapshot['collections']>('storage_export', {
      world: worldId,
    });
    return { version: 1, worldId, exportedAt: Date.now(), collections };
  }

  async importWorldSnapshot(
    snapshot: WorldSnapshot,
    options: { overwrite?: boolean } = {},
  ): Promise<void> {
    this.assertOpen();
    const writes: Array<{ collection: string; id: string; doc: AnyDoc }> = [];
    for (const collection of CORE_DOCUMENT_TYPES) {
      for (const doc of (snapshot.collections[collection] ?? []) as AnyDoc[]) {
        writes.push({ collection, id: doc.id, doc });
      }
    }
    await this.apply(snapshot.worldId, writes, Boolean(options.overwrite));
  }

  async sliceTilePyramid(
    bytes: Uint8Array,
    options: { baseHash: string; tileSize: number; quality: number; profile?: string },
  ): Promise<{ width: number; height: number; tileHashes: Record<string, string> }> {
    this.assertOpen();
    return this.ipc.invoke('tiles_slice', bytes, {
      headers: {
        'x-base-hash': encodeURIComponent(options.baseHash),
        'x-tile-size': String(options.tileSize),
        'x-quality': String(options.quality),
        'x-profile': options.profile ?? 'balanced',
      },
    });
  }
}
