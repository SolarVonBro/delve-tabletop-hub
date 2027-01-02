import {
  createDocument,
  generateId,
  settingDocumentId,
  type SettingDocument,
  type StorageAdapter,
} from '@delve/shared';

/**
 * World file library: uploaded images, audio and video organised in folders.
 *
 * File bytes live in the content-addressed asset store (deduplicated across worlds); the folder
 * tree and display names live in a per-world `Setting` document. It uses the `client` scope with no
 * user, so the host never syncs it to players (file names can hint at GM secrets); the world
 * backup still carries the referenced files because the index holds their hashes.
 */
export type MediaKind = 'image' | 'audio' | 'video' | 'other';
/** What a place takes from the library; `picture`: an image or a video. */
export type AcceptedMedia = MediaKind | 'picture' | 'all';

export const acceptsMedia = (accept: AcceptedMedia, kind: MediaKind): boolean =>
  accept === 'all' ||
  accept === kind ||
  (accept === 'picture' && (kind === 'image' || kind === 'video'));

export interface LibraryFolder {
  id: string;
  name: string;
  parentId: string | null;
}

export interface LibraryFile {
  hash: string;
  name: string;
  mimeType: string;
  size: number;
  folderId: string | null;
  addedAt: number;
  width?: number;
  height?: number;
}

export interface AssetLibraryIndex {
  version: 1;
  folders: LibraryFolder[];
  files: LibraryFile[];
}

export interface LibraryUpload {
  name: string;
  type: string;
  bytes: Uint8Array;
  width?: number;
  height?: number;
}

export const ASSET_LIBRARY_NAMESPACE = 'core';
export const ASSET_LIBRARY_KEY = 'assetLibrary';
/** Upload limit per file; larger media belongs on a CDN / Delve storage. */
export const MAX_LIBRARY_FILE_BYTES = 200 * 1024 * 1024;

const ACCEPTED_PREFIXES = ['image/', 'audio/', 'video/'];

export function mediaKindOf(mimeType: string): MediaKind {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  return 'other';
}

export function isAcceptedMedia(mimeType: string): boolean {
  return ACCEPTED_PREFIXES.some((p) => mimeType.startsWith(p));
}

/** `asset:<hash>` reference used in documents (token textures, scene backgrounds, tiles, sounds). */
export function assetRef(hash: string): string {
  return `asset:${hash}`;
}

function emptyIndex(): AssetLibraryIndex {
  return { version: 1, folders: [], files: [] };
}

function normalizeIndex(raw: unknown): AssetLibraryIndex {
  if (!raw || typeof raw !== 'object') return emptyIndex();
  const r = raw as Partial<AssetLibraryIndex>;
  const folders = Array.isArray(r.folders)
    ? r.folders.filter(
        (f): f is LibraryFolder => !!f && typeof f.id === 'string' && typeof f.name === 'string',
      )
    : [];
  const folderIds = new Set(folders.map((f) => f.id));
  const files = Array.isArray(r.files)
    ? r.files
        .filter(
          (f): f is LibraryFile => !!f && typeof f.hash === 'string' && typeof f.name === 'string',
        )
        .map((f) => ({
          ...f,
          folderId: f.folderId && folderIds.has(f.folderId) ? f.folderId : null,
        }))
    : [];
  return { version: 1, folders, files };
}

export class AssetLibrary {
  private index: AssetLibraryIndex = emptyIndex();
  private loaded = false;
  private readonly listeners = new Set<(index: AssetLibraryIndex) => void>();

  constructor(
    private readonly storage: StorageAdapter,
    private readonly worldId: string,
  ) {}

  private get docId(): string {
    return settingDocumentId(ASSET_LIBRARY_NAMESPACE, ASSET_LIBRARY_KEY);
  }

  async load(): Promise<AssetLibraryIndex> {
    if (this.loaded) return this.index;
    const doc = await this.storage.getDocument(this.worldId, 'Setting', this.docId);
    this.index = normalizeIndex(doc?.value);
    this.loaded = true;
    return this.index;
  }

  snapshot(): AssetLibraryIndex {
    return this.index;
  }

  onChange(listener: (index: AssetLibraryIndex) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async commit(next: AssetLibraryIndex): Promise<void> {
    this.index = next;
    const doc: SettingDocument = createDocument('Setting', {
      id: this.docId,
      namespace: ASSET_LIBRARY_NAMESPACE,
      key: ASSET_LIBRARY_KEY,
      scope: 'client',
      userId: null,
      value: next,
    });
    await this.storage.putDocument(this.worldId, 'Setting', doc);
    for (const l of this.listeners) l(next);
  }

  /** Stores the files and adds them to a folder; returns the added entries (skips duplicates). */
  async addFiles(
    uploads: readonly LibraryUpload[],
    folderId: string | null,
  ): Promise<{ added: LibraryFile[]; rejected: string[]; files: LibraryFile[] }> {
    await this.load();
    const added: LibraryFile[] = [];
    /** Those that were there before, too. */
    const taken: LibraryFile[] = [];
    const rejected: string[] = [];
    const files = [...this.index.files];
    for (const up of uploads) {
      if (!isAcceptedMedia(up.type) || up.bytes.byteLength > MAX_LIBRARY_FILE_BYTES) {
        rejected.push(up.name);
        continue;
      }
      const meta = await this.storage.putAsset(up.bytes, { mimeType: up.type, filename: up.name });
      const existing = files.find((f) => f.hash === meta.hash && f.folderId === folderId);
      if (existing) {
        taken.push(existing);
        continue;
      }
      const entry: LibraryFile = {
        hash: meta.hash,
        name: up.name,
        mimeType: meta.mimeType,
        size: meta.size,
        folderId,
        addedAt: Date.now(),
        ...(up.width && up.height ? { width: up.width, height: up.height } : {}),
      };
      files.push(entry);
      added.push(entry);
      taken.push(entry);
    }
    if (added.length > 0) await this.commit({ ...this.index, files });
    return { added, rejected, files: taken };
  }

  async createFolder(name: string, parentId: string | null): Promise<LibraryFolder> {
    await this.load();
    const folder: LibraryFolder = { id: generateId(), name: name.trim() || '—', parentId };
    await this.commit({ ...this.index, folders: [...this.index.folders, folder] });
    return folder;
  }

  async renameFolder(id: string, name: string): Promise<void> {
    await this.load();
    const clean = name.trim();
    if (!clean) return;
    await this.commit({
      ...this.index,
      folders: this.index.folders.map((f) => (f.id === id ? { ...f, name: clean } : f)),
    });
  }

  /** Deletes a folder; its files and sub-folders move to the parent folder. */
  async deleteFolder(id: string): Promise<void> {
    await this.load();
    const target = this.index.folders.find((f) => f.id === id);
    if (!target) return;
    await this.commit({
      ...this.index,
      folders: this.index.folders
        .filter((f) => f.id !== id)
        .map((f) => (f.parentId === id ? { ...f, parentId: target.parentId } : f)),
      files: this.index.files.map((f) =>
        f.folderId === id ? { ...f, folderId: target.parentId } : f,
      ),
    });
  }

  async moveFile(hash: string, fromFolder: string | null, toFolder: string | null): Promise<void> {
    await this.load();
    if (fromFolder === toFolder) return;
    const duplicate = this.index.files.some((f) => f.hash === hash && f.folderId === toFolder);
    await this.commit({
      ...this.index,
      files: duplicate
        ? this.index.files.filter((f) => !(f.hash === hash && f.folderId === fromFolder))
        : this.index.files.map((f) =>
            f.hash === hash && f.folderId === fromFolder ? { ...f, folderId: toFolder } : f,
          ),
    });
  }

  async renameFile(hash: string, folderId: string | null, name: string): Promise<void> {
    await this.load();
    const clean = name.trim();
    if (!clean) return;
    await this.commit({
      ...this.index,
      files: this.index.files.map((f) =>
        f.hash === hash && f.folderId === folderId ? { ...f, name: clean } : f,
      ),
    });
  }

  /** Removes the entry from the library (the bytes stay in the shared asset store). */
  async removeFile(hash: string, folderId: string | null): Promise<void> {
    await this.load();
    await this.commit({
      ...this.index,
      files: this.index.files.filter((f) => !(f.hash === hash && f.folderId === folderId)),
    });
  }

  /** Files of one folder (or everywhere when `query` is set), filtered by media kind. */
  list(options: { folderId: string | null; kind?: AcceptedMedia; query?: string }): LibraryFile[] {
    const q = options.query?.trim().toLocaleLowerCase() ?? '';
    const kind = options.kind ?? 'all';
    return this.index.files
      .filter((f) => (q ? f.name.toLocaleLowerCase().includes(q) : f.folderId === options.folderId))
      .filter((f) => acceptsMedia(kind, mediaKindOf(f.mimeType)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  childFolders(parentId: string | null): LibraryFolder[] {
    return this.index.folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  folderPath(id: string | null): LibraryFolder[] {
    const path: LibraryFolder[] = [];
    let cur = id ? this.index.folders.find((f) => f.id === id) : undefined;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      path.unshift(cur);
      cur = cur.parentId ? this.index.folders.find((f) => f.id === cur!.parentId) : undefined;
    }
    return path;
  }
}

// ---------------------------------------------------------------------------
// Scene from image: grid calibration
// ---------------------------------------------------------------------------

export interface GridCalibration {
  /** Grid square size in image pixels. */
  size: number;
  offsetX: number;
  offsetY: number;
  columns: number;
  rows: number;
}

/**
 * Grid from an image size and either a known number of columns or a square size in pixels;
 * offsets keep the grid aligned to the image's top-left corner modulo the square size.
 */
export function calibrateGrid(
  imageWidth: number,
  imageHeight: number,
  input: { columns?: number; size?: number; offsetX?: number; offsetY?: number },
): GridCalibration {
  const raw =
    input.size && input.size > 0
      ? input.size
      : input.columns && input.columns > 0
        ? imageWidth / input.columns
        : 100;
  const size = Math.max(20, Math.min(400, Math.round(raw * 100) / 100));
  const mod = (v: number) => ((Math.round(v) % size) + size) % size;
  const offsetX = mod(input.offsetX ?? 0);
  const offsetY = mod(input.offsetY ?? 0);
  return {
    size,
    offsetX,
    offsetY,
    columns: Math.round(((imageWidth - offsetX) / size) * 10) / 10,
    rows: Math.round(((imageHeight - offsetY) / size) * 10) / 10,
  };
}

/** Square size from two clicks on opposite corners of `squares` grid cells in a row. */
export function gridSizeFromSpan(x1: number, x2: number, squares: number): number | null {
  const span = Math.abs(x2 - x1);
  if (squares <= 0 || span < 10) return null;
  return span / squares;
}
