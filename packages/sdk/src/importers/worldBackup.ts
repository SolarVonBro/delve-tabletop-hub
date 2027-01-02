import { disarmRegions, sha256Hex, type StorageAdapter, type WorldSnapshot } from '@delve/shared';
import {
  createZipArchive,
  decodeUtf8,
  encodeUtf8,
  readZipArchive,
  type ZipFileEntry,
} from '../archive/index.js';

export interface WorldBackupManifest {
  format: 'delve-world-backup';
  formatVersion: 1;
  worldId: string;
  worldTitle?: string;
  exportedAt: number;
  coreVersion: string;
  documentCount: number;
  assetCount: number;
  totalAssetBytes: number;
}

export interface WorldBackupAssetIndexEntry {
  hash: string;
  mimeType: string;
  filename?: string;
  size: number;
}

export interface ExportWorldBackupOptions {
  coreVersion?: string;
  /** When true, only assets whose SHA-256 hash is referenced inside the world documents are included. */
  onlyReferencedAssets?: boolean;
}

export interface ExportWorldBackupResult {
  bytes: Uint8Array;
  manifest: WorldBackupManifest;
  filename: string;
}

export interface ImportWorldBackupOptions {
  /** Whether to overwrite existing documents in the target world (default: `true`). */
  overwrite?: boolean;
  /** Whether to verify every imported asset against its SHA-256 hash (default: `true`). */
  verifyAssetHashes?: boolean;
  /** Optional override worldId to restore the backup into a fresh/cloned world ID. */
  targetWorldId?: string;
}

export interface ImportWorldBackupResult {
  worldId: string;
  manifest: WorldBackupManifest;
  documentsImported: number;
  assetsImported: number;
}

function collectReferencedHashes(value: unknown, out: Set<string>): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectReferencedHashes(item, out);
    return;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (
      (k === 'assetHash' || k === 'baseHash') &&
      typeof v === 'string' &&
      /^[0-9a-f]{64}$/i.test(v)
    ) {
      out.add(v.toLowerCase());
    } else if (v && typeof v === 'object') {
      collectReferencedHashes(v, out);
    }
  }
}

function countSnapshotDocuments(snapshot: WorldSnapshot): number {
  let count = 0;
  for (const list of Object.values(snapshot.collections)) {
    if (Array.isArray(list)) count += list.length;
  }
  return count;
}

function sanitizeFilenameSegment(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'world';
}

/**
 * Exports a complete Delve VTT world (all documents + content-addressed binary assets)
 * into a portable `.delveworld.zip` archive.
 */
export async function exportWorldBackupZip(
  storage: StorageAdapter,
  worldId: string,
  options: ExportWorldBackupOptions = {},
): Promise<ExportWorldBackupResult> {
  const snapshot = await storage.exportWorldSnapshot(worldId);
  const documentCount = countSnapshotDocuments(snapshot);
  const worldDoc = snapshot.collections.World?.[0];
  const worldTitle = worldDoc?.title;

  let referencedHashes: Set<string> | null = null;
  if (options.onlyReferencedAssets) {
    referencedHashes = new Set<string>();
    collectReferencedHashes(snapshot.collections, referencedHashes);
  }

  const allAssets = await storage.listAssets();
  const assetIndex: WorldBackupAssetIndexEntry[] = [];
  const entries: ZipFileEntry[] = [];
  let totalAssetBytes = 0;

  for (const meta of allAssets) {
    if (referencedHashes && !referencedHashes.has(meta.hash.toLowerCase())) {
      continue;
    }
    const stored = await storage.getAsset(meta.hash);
    if (!stored) continue;
    assetIndex.push({
      hash: stored.meta.hash,
      mimeType: stored.meta.mimeType,
      filename: stored.meta.filename,
      size: stored.data.byteLength,
    });
    totalAssetBytes += stored.data.byteLength;
    entries.push({
      path: `assets/${stored.meta.hash}`,
      data: stored.data,
      // Media blobs (WebP, PNG, OGG, MP3) are already compressed — store verbatim for speed
      compress: false,
    });
  }

  const manifest: WorldBackupManifest = {
    format: 'delve-world-backup',
    formatVersion: 1,
    worldId,
    worldTitle,
    exportedAt: snapshot.exportedAt,
    coreVersion: options.coreVersion ?? '1.16.0',
    documentCount,
    assetCount: assetIndex.length,
    totalAssetBytes,
  };

  entries.unshift(
    {
      path: 'manifest.json',
      data: encodeUtf8(JSON.stringify(manifest, null, 2)),
      compress: true,
    },
    {
      path: 'world.json',
      data: encodeUtf8(JSON.stringify(snapshot)),
      compress: true,
    },
    {
      path: 'assets/index.json',
      data: encodeUtf8(JSON.stringify(assetIndex, null, 2)),
      compress: true,
    },
  );

  const bytes = await createZipArchive(entries);
  const slug = sanitizeFilenameSegment(worldDoc?.slug ?? worldTitle ?? worldId);
  return {
    bytes,
    manifest,
    filename: `${slug}.delveworld.zip`,
  };
}

/**
 * Restores a `.delveworld.zip` backup archive into any `StorageAdapter` (Memory, Browser IDB/OPFS, or Tauri SQLite),
 * verifying SHA-256 asset integrity before committing the world snapshot.
 */
export async function importWorldBackupZip(
  storage: StorageAdapter,
  zipBytes: Uint8Array,
  options: ImportWorldBackupOptions = {},
): Promise<ImportWorldBackupResult> {
  const files = await readZipArchive(zipBytes);

  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) {
    throw new Error('Invalid .delveworld.zip archive: missing manifest.json.');
  }
  const manifest = JSON.parse(decodeUtf8(manifestBytes)) as Partial<WorldBackupManifest>;
  if (
    manifest.format !== 'delve-world-backup' ||
    manifest.formatVersion !== 1 ||
    !manifest.worldId
  ) {
    throw new Error('Unsupported or corrupted Delve world backup manifest.');
  }

  const worldBytes = files.get('world.json');
  if (!worldBytes) {
    throw new Error('Invalid .delveworld.zip archive: missing world.json.');
  }
  const snapshot = JSON.parse(decodeUtf8(worldBytes)) as WorldSnapshot;
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.collections) {
    throw new Error('Invalid world.json snapshot inside .delveworld.zip.');
  }

  const verifyHashes = options.verifyAssetHashes !== false;
  let assetsImported = 0;

  const assetIndexBytes = files.get('assets/index.json');
  if (assetIndexBytes) {
    const assetIndex = JSON.parse(decodeUtf8(assetIndexBytes)) as WorldBackupAssetIndexEntry[];
    for (const meta of assetIndex) {
      const data = files.get(`assets/${meta.hash}`);
      if (!data) {
        throw new Error(`Missing binary asset "${meta.hash}" in .delveworld.zip.`);
      }
      if (verifyHashes) {
        const computed = await sha256Hex(data);
        if (computed !== meta.hash) {
          throw new Error(`SHA-256 mismatch for asset "${meta.hash}": computed "${computed}".`);
        }
      }
      await storage.putAsset(data, {
        hash: verifyHashes ? meta.hash : undefined,
        mimeType: meta.mimeType,
        filename: meta.filename,
      });
      assetsImported++;
    }
  }

  const targetWorldId = options.targetWorldId ?? snapshot.worldId;
  const { Scene: scenes } = snapshot.collections;
  const normalizedSnapshot: WorldSnapshot = {
    ...snapshot,
    collections: {
      ...snapshot.collections,
      // The archive may be somebody else's: the GM of this world has not read its scripts
      ...(scenes
        ? { Scene: scenes.map((sc) => ({ ...sc, regions: disarmRegions(sc.regions ?? []) })) }
        : {}),
    },
    worldId: targetWorldId,
  };

  await storage.importWorldSnapshot(normalizedSnapshot, {
    overwrite: options.overwrite !== false,
  });

  return {
    worldId: targetWorldId,
    manifest: manifest as WorldBackupManifest,
    documentsImported: countSnapshotDocuments(normalizedSnapshot),
    assetsImported,
  };
}
