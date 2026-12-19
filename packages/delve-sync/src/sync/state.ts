import { createDocument, type SettingDocument, type StorageAdapter } from '@delve/shared';
import type { DelveRole } from '../delve/types.js';
import type { LinkedCollection } from '../mapping/links.js';
import { hashString } from './hash.js';

export type SyncKind = 'article' | 'character' | 'npc' | 'map' | 'marker' | 'calendar';
export type SyncDirection = 'bidirectional' | 'pull' | 'push' | 'none';

/** One Delve record ↔ one VTT document (or a note inside a scene for map pins). */
export interface SyncLink {
  key: string;
  kind: SyncKind;
  delveId: string;
  localCollection: LinkedCollection;
  localId: string;
  /** Embedded document id (the Note of a map pin). */
  localSubId: string | null;
  /** Delve `updatedAt` (epoch ms) of the record as last synced. */
  remoteUpdatedAt: number;
  /** Firestore `updateTime` of the record as last synced — the precondition of the next push. */
  remoteUpdateTime: string | null;
  /** Hash of the payload both sides agreed on at the last sync. */
  baseHash: string;
  syncedAt: number;
  direction: SyncDirection;
  extra: Record<string, unknown>;
}

export interface SyncConflict {
  key: string;
  kind: SyncKind;
  title: string;
  local: Record<string, unknown>;
  remote: Record<string, unknown>;
  base: Record<string, unknown> | null;
  remoteUpdatedAt: number;
  remoteUpdateTime: string | null;
  detectedAt: number;
}

export interface RemoteIndexEntry {
  id: string;
  type: string;
  name: string;
  kind: string;
  updatedAt: number;
}

export interface DelveSyncState {
  version: 1;
  delveWorldId: string;
  role: DelveRole | null;
  aclVersion: number;
  cursors: { entities: number; pf2eNpcs: number; mapMarkers: number };
  links: Record<string, SyncLink>;
  /** Links with local edits not yet on Delve (survives restarts: the offline outbox). */
  dirty: string[];
  conflicts: Record<string, SyncConflict>;
  /** Links the user detached on purpose (local copy deleted): never re-created automatically. */
  ignored: Record<string, true>;
  /** Lightweight catalog of visible Delve articles (maps and calendars for the launcher). */
  remoteIndex: Record<string, RemoteIndexEntry>;
  /** Delve gallery image id → SHA-256 of the cached asset. */
  images: Record<string, string>;
  pendingImages: string[];
  calendarId: string | null;
  lastPullAt: number;
  lastPushAt: number;
  lastFullSyncAt: number;
  /** Small bookkeeping values (user directory signature, roster source); optional for old states. */
  extra?: Record<string, unknown>;
}

export function createSyncState(delveWorldId: string): DelveSyncState {
  return {
    version: 1,
    delveWorldId,
    role: null,
    aclVersion: 0,
    cursors: { entities: 0, pf2eNpcs: 0, mapMarkers: 0 },
    links: {},
    dirty: [],
    conflicts: {},
    ignored: {},
    remoteIndex: {},
    images: {},
    pendingImages: [],
    calendarId: null,
    lastPullAt: 0,
    lastPushAt: 0,
    lastFullSyncAt: 0,
  };
}

export const linkKey = (kind: SyncKind, delveId: string): string => `${kind}:${delveId}`;

/** Where the sync state and the merge bases live between sessions. */
export interface SyncStatePersistence {
  load(): Promise<DelveSyncState | null>;
  save(state: DelveSyncState): Promise<void>;
  loadBase(key: string): Promise<Record<string, unknown> | null>;
  saveBase(key: string, payload: Record<string, unknown>): Promise<void>;
  deleteBase(key: string): Promise<void>;
}

export class MemorySyncStatePersistence implements SyncStatePersistence {
  private state: DelveSyncState | null = null;
  private readonly bases = new Map<string, Record<string, unknown>>();
  async load(): Promise<DelveSyncState | null> {
    return this.state ? structuredClone(this.state) : null;
  }
  async save(state: DelveSyncState): Promise<void> {
    this.state = structuredClone(state);
  }
  async loadBase(key: string): Promise<Record<string, unknown> | null> {
    const b = this.bases.get(key);
    return b ? structuredClone(b) : null;
  }
  async saveBase(key: string, payload: Record<string, unknown>): Promise<void> {
    this.bases.set(key, structuredClone(payload));
  }
  async deleteBase(key: string): Promise<void> {
    this.bases.delete(key);
  }
}

/**
 * Stores the sync state inside the VTT world as `Setting` documents with `scope: 'user'` bound to a
 * pseudo-user: the host ACL filter never sends them to players (merge bases may hold GM secrets).
 */
export const DELVE_SYNC_SETTING_NAMESPACE = 'delve-sync';
export const DELVE_SYNC_SETTING_USER = '__delve_sync__';

export class StorageSyncStatePersistence implements SyncStatePersistence {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly worldId: string,
    private readonly delveWorldId: string,
  ) {}

  private stateId(): string {
    return `delve-sync-state-${hashString(this.delveWorldId)}`;
  }

  private baseId(key: string): string {
    return `delve-sync-base-${hashString(`${this.delveWorldId}|${key}`)}`;
  }

  private async read(id: string): Promise<unknown> {
    const doc = await this.storage.getDocument(this.worldId, 'Setting', id);
    return doc ? doc.value : null;
  }

  private async write(id: string, key: string, value: unknown): Promise<void> {
    const doc: SettingDocument = createDocument(
      'Setting',
      {
        namespace: DELVE_SYNC_SETTING_NAMESPACE,
        key,
        scope: 'user',
        userId: DELVE_SYNC_SETTING_USER,
        value,
      } as never,
      { id },
    );
    // `value` is `unknown` in the schema: keep the exact object instead of a parsed copy.
    await this.storage.putDocument(this.worldId, 'Setting', { ...doc, value });
  }

  async load(): Promise<DelveSyncState | null> {
    const v = (await this.read(this.stateId())) as DelveSyncState | null;
    return v && v.version === 1 && v.delveWorldId === this.delveWorldId ? structuredClone(v) : null;
  }

  async save(state: DelveSyncState): Promise<void> {
    await this.write(this.stateId(), `state:${this.delveWorldId}`, structuredClone(state));
  }

  async loadBase(key: string): Promise<Record<string, unknown> | null> {
    const v = await this.read(this.baseId(key));
    return v && typeof v === 'object' ? structuredClone(v as Record<string, unknown>) : null;
  }

  async saveBase(key: string, payload: Record<string, unknown>): Promise<void> {
    await this.write(this.baseId(key), `base:${key}`, structuredClone(payload));
  }

  async deleteBase(key: string): Promise<void> {
    await this.storage.deleteDocument(this.worldId, 'Setting', this.baseId(key));
  }
}
