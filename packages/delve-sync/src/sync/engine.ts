import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  generateId,
  type ActorDocument,
  type UserDocument,
  type UserRole,
  type DelveSyncMetadata,
  type FolderDocument,
  type JournalEntryDocument,
  type NoteDocument,
  type OwnershipConfig,
  type SceneDocument,
  type StorageAdapter,
  type WorldDocument,
} from '@delve/shared';
import type { DelveActorMapper, DelveActorMappingContext } from '@delve/sdk';
import { DELVE_SITE_URL } from '../config.js';
import { DelveSyncError, isDelveSyncError } from '../errors.js';
import { delveImageIds, sanitizeDelveHtml } from '../delve/html.js';
import type { ArticleText, DelveRepository, Versioned } from '../delve/repository.js';
import {
  DELVE_NON_JOURNAL_TYPES,
  DELVE_TYPE_LABELS,
  isDelveMasterRole,
  type DelveAccess,
  type DelveEntity,
  type DelveMapLayer,
  type DelveMapMarker,
  type DelveVisibility,
} from '../delve/types.js';
import {
  applyCharacterToActor,
  applyNpcRecordToActor,
  projectActorArticle,
} from '../mapping/actors.js';
import {
  createCalendarAnchor,
  currentCalendarDay,
  dateForDay,
  dayOfWorldTime,
  worldTimeForDay,
  type CalendarAnchor,
} from '../mapping/calendar.js';
import { vttHtmlToDelve } from '../mapping/htmlBridge.js';
import {
  ARTICLE_HTML_FIELDS,
  applyArticleToJournal,
  articlePayloadFromDelve,
  primaryJournalPage,
  projectJournal,
  type ArticlePayload,
} from '../mapping/journals.js';
import type { LinkResolver, LinkedCollection, LocalRef } from '../mapping/links.js';
import {
  applyMapToScene,
  geometryOfScene,
  isMovableMarker,
  mapGeometryFor,
  mapImageIdOf,
  markerPayloadFromDelve,
  markerToScenePoint,
  noteFromMarker,
  projectNote,
  scenePointToMarker,
  type ImageRef,
  type MarkerPayload,
} from '../mapping/scenes.js';
import {
  EMPTY_USER_DIRECTORY,
  createUserDirectory,
  delveCharacterIdsOf,
  delveVisibilityToOwnership,
  ownershipToDelveVisibility,
  type UserDirectory,
} from '../mapping/visibility.js';
import { hashPayload, stableStringify } from './hash.js';
import { mergePayload3 } from './merge.js';
import {
  MemorySyncStatePersistence,
  StorageSyncStatePersistence,
  createSyncState,
  linkKey,
  type DelveSyncState,
  type SyncConflict,
  type SyncDirection,
  type SyncKind,
  type SyncLink,
  type SyncStatePersistence,
} from './state.js';

export type ConflictPolicy = 'ask' | 'prefer-local' | 'prefer-remote' | 'merge';
export type ConflictResolution = 'local' | 'remote' | 'merge';
export type DelveSyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'stopped';

export interface DelveSyncInclude {
  /** Articles of every journal-like type → JournalEntry. */
  articles: boolean;
  /** `character` articles → actors. */
  characters: boolean;
  /** NPC Studio statblocks (`pf2eNpcs`, readable by service admins only) → actors of the active system. */
  npcs: boolean;
  /** Imported map scenes: layers and pins. */
  maps: boolean;
  /** Bound calendar ↔ world time. */
  calendar: boolean;
  /** Download gallery images into the local asset cache. */
  images: boolean;
  /** Pins placed on a Delve map scene in the VTT are published as Delve markers (masters). */
  createMarkers: boolean;
}

export interface DelveSyncStats {
  status: DelveSyncStatus;
  role: DelveAccess['role'];
  links: number;
  pending: number;
  conflicts: number;
  lastPullAt: number;
  lastPushAt: number;
  reads: number;
  writes: number;
  lastError: string | null;
}

/** Who sits at the VTT table: the players of one Delve game, or every member of the world. */
export type DelveRosterSource = { readonly campaignId: string } | { readonly world: true };

export interface DelveRosterReport {
  readonly players: number;
  readonly created: number;
  readonly updated: number;
}

/** Delve visibility of a synced article, kept in the link so ownership can be recomputed locally. */
interface AclBasis {
  readonly id: string;
  readonly visibility: DelveVisibility;
  readonly allowedUids: readonly string[];
  readonly createdBy: string;
}

const ROSTER_COLORS = ['#7fb3d5', '#c39bd3', '#82e0aa', '#f0b27a', '#f1948a', '#76d7c4', '#f7dc6f'];

export interface DelveSyncPassReport {
  pulled: number;
  pushed: number;
  conflicts: number;
  images: number;
  changed: LinkedCollection[];
}

export type DelveSyncEvent =
  | { type: 'status'; status: DelveSyncStatus; error?: string }
  | { type: 'progress'; message: string }
  | { type: 'conflict'; conflict: SyncConflict }
  | { type: 'changed'; collections: LinkedCollection[] }
  | { type: 'pass'; report: DelveSyncPassReport };

export interface DelveSyncTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface DelveSyncEngineOptions {
  readonly repo: DelveRepository;
  readonly storage: StorageAdapter;
  /** Local VTT world id inside the storage adapter. */
  readonly worldId: string;
  readonly delveWorldId: string;
  readonly siteUrl?: string;
  readonly persistence?: SyncStatePersistence;
  readonly actorMapper?: DelveActorMapper | null;
  /** VTT users ↔ Delve accounts (defaults to `User.delveUid` of the stored users). */
  readonly users?: () => UserDirectory | Promise<UserDirectory>;
  readonly conflictPolicy?: ConflictPolicy;
  readonly include?: Partial<DelveSyncInclude>;
  readonly locale?: 'ru' | 'en';
  readonly now?: () => number;
  /** Quiet period after a local edit before it is pushed (Firebase Spark quota friendly). */
  readonly debounceMs?: number;
  readonly timers?: DelveSyncTimers;
  readonly maxImagesPerPass?: number;
  readonly authorName?: string;
  /** Background pull period while started (default 60 s; 0 = only manual / local-change passes). */
  readonly pullIntervalMs?: number;
}

const DEFAULT_INCLUDE: DelveSyncInclude = {
  articles: true,
  characters: true,
  npcs: true,
  maps: true,
  calendar: true,
  images: true,
  createMarkers: true,
};

/** Tolerated clock skew between Delve writers (the site uses the same overlap for its delta sync). */
const DELTA_OVERLAP_MS = 15 * 60 * 1000;
const FULL_SYNC_EVERY_MS = 24 * 60 * 60 * 1000;
const REVISION_EVERY_MS = 10 * 60 * 1000;
const MAX_BACKOFF_MS = 60_000;

interface ReconcileInput {
  key: string;
  kind: SyncKind;
  delveId: string;
  title: string;
  localCollection: LinkedCollection;
  localId: string;
  localSubId?: string | null;
  remote: Record<string, unknown>;
  remoteUpdatedAt: number;
  remoteUpdateTime: string | null;
  direction?: SyncDirection;
  extra?: Record<string, unknown>;
  htmlFields?: readonly string[];
  loadLocal(link: SyncLink): Promise<Record<string, unknown> | null>;
  applyRemote(payload: Record<string, unknown>, link: SyncLink): Promise<void>;
}

type ReconcileOutcome =
  'created' | 'applied' | 'unchanged' | 'local-ahead' | 'conflict' | 'ignored';

/**
 * Two-way autosync between one VTT world and one Delve world.
 *
 * - **Pull:** delta reads by `updatedAt` (15 min overlap, full resync daily or when Delve narrowed access).
 * - **Push:** debounced, state-based (the current VTT document is diffed against the last agreed payload),
 *   written with the record's Firestore `updateTime` as precondition — a concurrent Delve edit can never
 *   be overwritten silently.
 * - **Conflicts:** `ask` (dialog: keep VTT / take Delve / merge), or automatic policies.
 * - **Offline:** edits queue up in `state.dirty` and are pushed with exponential backoff once online.
 */
export class DelveSyncEngine {
  private state: DelveSyncState;
  private readonly persistence: SyncStatePersistence;
  private readonly include: DelveSyncInclude;
  private readonly now: () => number;
  private readonly timers: DelveSyncTimers;
  private readonly listeners = new Set<(e: DelveSyncEvent) => void>();
  private status: DelveSyncStatus = 'stopped';
  private access: DelveAccess | null = null;
  private users: UserDirectory = EMPTY_USER_DIRECTORY;
  private running: Promise<DelveSyncPassReport> | null = null;
  /** Follow-up pass requested while another one was running (shared by every caller). */
  private queued: Promise<DelveSyncPassReport> | null = null;
  private queuedFull = false;
  /** Set when a pass discovered more work (a push lost a race with a Delve edit). */
  private rerun = false;
  private pushTimer: unknown = null;
  private retryTimer: unknown = null;
  private pollTimer: unknown = null;
  private failures = 0;
  private lastError: string | null = null;
  private loaded = false;
  private changed = new Set<LinkedCollection>();
  private readonly folderCache = new Set<string>();

  constructor(private readonly opts: DelveSyncEngineOptions) {
    this.persistence =
      opts.persistence ??
      (opts.storage
        ? new StorageSyncStatePersistence(opts.storage, opts.worldId, opts.delveWorldId)
        : new MemorySyncStatePersistence());
    this.include = { ...DEFAULT_INCLUDE, ...(opts.include ?? {}) };
    this.now = opts.now ?? Date.now;
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    };
    this.state = createSyncState(opts.delveWorldId);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  onEvent(handler: (e: DelveSyncEvent) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  getStatus(): DelveSyncStatus {
    return this.status;
  }

  getStats(): DelveSyncStats {
    return {
      status: this.status,
      role: this.access?.role ?? this.state.role,
      links: Object.keys(this.state.links).length,
      pending: this.state.dirty.length,
      conflicts: Object.keys(this.state.conflicts).length,
      lastPullAt: this.state.lastPullAt,
      lastPushAt: this.state.lastPushAt,
      reads: this.opts.repo.fs.usage.reads,
      writes: this.opts.repo.fs.usage.writes,
      lastError: this.lastError,
    };
  }

  getConflicts(): SyncConflict[] {
    return Object.values(this.state.conflicts).sort((a, b) => a.detectedAt - b.detectedAt);
  }

  getLinks(): SyncLink[] {
    return Object.values(this.state.links);
  }

  /** Delve articles of a type known from the last pulls (e.g. `map`, `calendar`) for pickers. */
  listRemote(type: string): Array<{ id: string; name: string; linked: boolean }> {
    const kind: SyncKind | null = type === 'map' ? 'map' : type === 'calendar' ? 'calendar' : null;
    return Object.values(this.state.remoteIndex)
      .filter((e) => e.type === type)
      .map((e) => ({
        id: e.id,
        name: e.name,
        linked: kind ? Boolean(this.state.links[linkKey(kind, e.id)]) : false,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  /** SHA-256 of the cached copy of a Delve gallery image (for `delve-image:<id>` references). */
  getImageAssetHash(imageId: string): string | null {
    return this.state.images[imageId] ?? null;
  }

  get calendarId(): string | null {
    return this.state.calendarId;
  }

  async start(): Promise<DelveSyncPassReport | null> {
    await this.ensureLoaded();
    this.setStatus('idle');
    try {
      return await this.syncNow();
    } catch {
      return null;
    }
  }

  stop(): void {
    if (this.pushTimer) this.timers.clearTimeout(this.pushTimer);
    if (this.retryTimer) this.timers.clearTimeout(this.retryTimer);
    if (this.pollTimer) this.timers.clearTimeout(this.pollTimer);
    this.pushTimer = null;
    this.retryTimer = null;
    this.pollTimer = null;
    this.setStatus('stopped');
  }

  private schedulePoll(): void {
    const every = this.opts.pullIntervalMs ?? 60_000;
    if (this.pollTimer) this.timers.clearTimeout(this.pollTimer);
    this.pollTimer = null;
    if (!every || this.status === 'stopped') return;
    this.pollTimer = this.timers.setTimeout(() => {
      this.pollTimer = null;
      void this.syncNow().catch(() => undefined);
    }, every);
  }

  /** Call when a VTT document changed (journal edited, actor renamed, pin moved, time advanced…). */
  notifyLocalChange(collection: LinkedCollection, localId: string): void {
    let touched = false;
    for (const link of Object.values(this.state.links)) {
      if (
        link.localCollection === collection &&
        link.localId === localId &&
        link.direction !== 'pull' &&
        link.direction !== 'none'
      ) {
        if (!this.state.dirty.includes(link.key)) this.state.dirty.push(link.key);
        touched = true;
      }
    }
    if (collection === 'Scene' && this.include.createMarkers) touched = true;
    if (touched) this.schedulePush();
  }

  /** Browser `online` / `offline` events. */
  setOnline(online: boolean): void {
    if (!online) {
      this.setStatus('offline');
      return;
    }
    if (this.status === 'offline' || this.status === 'error') {
      if (this.retryTimer) this.timers.clearTimeout(this.retryTimer);
      this.retryTimer = null;
      void this.syncNow().catch(() => undefined);
    }
  }

  /**
   * Full pull + push pass. A call made while a pass is running resolves with the follow-up pass that
   * starts right after it (all such calls share that one pass), so callers always see their changes.
   */
  syncNow(options: { full?: boolean } = {}): Promise<DelveSyncPassReport> {
    if (this.running) {
      this.queuedFull ||= options.full ?? false;
      this.queued ??= this.running
        .catch(() => undefined)
        .then(() => {
          const full = this.queuedFull;
          this.queued = null;
          this.queuedFull = false;
          return this.syncNow({ full });
        });
      return this.queued;
    }
    this.rerun = false;
    this.running = this.runPass(options.full ?? false).finally(() => {
      this.running = null;
      if (this.rerun && !this.queued) this.followUp();
    });
    return this.running;
  }

  /** Background follow-up pass (only while started; a manual `syncNow` picks the work up otherwise). */
  private followUp(): void {
    this.rerun = false;
    if (this.status === 'stopped') return;
    this.timers.setTimeout(() => void this.syncNow().catch(() => undefined), 0);
  }

  /** Resolves a conflict from the comparison dialog and pushes / applies the outcome. */
  async resolveConflict(key: string, resolution: ConflictResolution): Promise<void> {
    await this.ensureLoaded();
    const conflict = this.state.conflicts[key];
    const link = this.state.links[key];
    if (!conflict || !link) return;
    delete this.state.conflicts[key];
    const handler = this.kindHandler();
    if (resolution === 'remote') {
      await handler.applyRemote(conflict.remote, link);
      this.markSynced(link, conflict.remote, conflict.remoteUpdatedAt, conflict.remoteUpdateTime);
      await this.persistence.saveBase(key, conflict.remote);
      this.state.dirty = this.state.dirty.filter((k) => k !== key);
    } else {
      let payload = conflict.local;
      if (resolution === 'merge') {
        const merged = mergePayload3(
          conflict.base ?? conflict.remote,
          conflict.local,
          conflict.remote,
          {
            htmlFields: ARTICLE_HTML_FIELDS,
          },
        );
        payload = merged.merged;
        await handler.applyRemote(payload, link);
      }
      // Delve's current version becomes the base; the VTT version is pushed on top of it.
      link.baseHash = hashPayload(conflict.remote);
      link.remoteUpdatedAt = conflict.remoteUpdatedAt;
      link.remoteUpdateTime = conflict.remoteUpdateTime;
      await this.persistence.saveBase(key, conflict.remote);
      if (hashPayload(payload) !== link.baseHash && !this.state.dirty.includes(key))
        this.state.dirty.push(key);
    }
    await this.saveState();
    this.emitChanged();
    // Wait for the chosen version to reach Delve, so the conflict dialog closes on the final state and a
    // failure is reported to the caller; offline it stays queued for the reconnect retry.
    if (!this.state.dirty.includes(key)) return;
    if (this.status === 'offline') return;
    await this.pushOnly();
  }

  /**
   * Seats the Delve game (or the whole world) at the VTT table: one VTT user per Delve account, matched by
   * `User.delveUid`, with the characters they play. Synced journals and characters immediately follow
   * (custom-visible articles for those players, their characters owned by them). A joining peer is
   * matched to such a user only after proving the Delve identity to the host (see `checkVttProof`).
   */
  async syncRoster(source: DelveRosterSource): Promise<DelveRosterReport> {
    await this.ensureLoaded();
    if (this.running) await this.running.catch(() => undefined);
    const access = await this.ensureAccess();
    const repo = this.opts.repo;
    let people: Array<{ uid: string; name: string; role: UserRole; characterIds: string[] }>;
    if ('campaignId' in source) {
      const [campaign, participants] = await Promise.all([
        repo.getCampaign(source.campaignId),
        repo.listCampaignParticipants(source.campaignId),
      ]);
      if (!campaign) throw new DelveSyncError('not-found', 'Игра не найдена в Delve.');
      people = participants.map((p) => ({
        uid: p.uid,
        name: p.displayName,
        role: p.role === 'gm' ? USER_ROLES.ASSISTANT : USER_ROLES.PLAYER,
        characterIds: campaign.characters[p.uid] ?? (p.characterId ? [p.characterId] : []),
      }));
    } else {
      const members = await repo.listWorldMembers(access.wid);
      people = members.map((m) => ({
        uid: m.uid,
        name: m.displayName,
        role: m.role === 'player' ? USER_ROLES.PLAYER : USER_ROLES.ASSISTANT,
        characterIds: m.characterIds,
      }));
    }
    people = people.filter((p) => p.uid && p.uid !== access.uid);

    const users = await this.opts.storage.listDocuments(this.opts.worldId, 'User');
    const actorFor = (entityId: string): string | null =>
      this.state.links[linkKey('character', entityId)]?.localId ?? null;
    let created = 0;
    let updated = 0;
    for (const [i, p] of people.entries()) {
      const existing = users.find((u) => u.delveUid === p.uid) ?? null;
      const delveFlags = { ...((existing?.flags.delve as Record<string, unknown>) ?? {}) };
      delveFlags.characterIds = p.characterIds;
      const characterId =
        p.characterIds.map(actorFor).find((id): id is string => Boolean(id)) ??
        existing?.characterId ??
        null;
      if (existing) {
        const next: UserDocument = {
          ...existing,
          name: p.name.slice(0, 80) || existing.name,
          characterId,
          flags: { ...existing.flags, delve: delveFlags },
        };
        if (stableStringify(next) === stableStringify(existing)) continue;
        await this.opts.storage.putDocument(this.opts.worldId, 'User', {
          ...next,
          updatedAt: this.now(),
        });
        updated++;
      } else {
        const user = createDocument(
          'User',
          {
            name: p.name.slice(0, 80) || 'Игрок',
            role: p.role,
            color: ROSTER_COLORS[i % ROSTER_COLORS.length]!,
            delveUid: p.uid,
            characterId,
            flags: { delve: delveFlags },
          },
          { id: generateId(this.now()), now: this.now() },
        );
        await this.opts.storage.putDocument(this.opts.worldId, 'User', user);
        created++;
      }
    }
    this.state.extra = { ...(this.state.extra ?? {}), roster: source };
    if (created || updated) this.changed.add('User');
    await this.reloadUsers();
    await this.saveState();
    this.emitChanged();
    return { players: people.length, created, updated };
  }

  /** The roster source chosen last for this world (restored after a restart). */
  get rosterSource(): DelveRosterSource | null {
    return (this.state.extra?.roster as DelveRosterSource | undefined) ?? null;
  }

  /** Imports a Delve map as a VTT scene (layers + pins) and keeps it in sync. */
  async importMap(mapEntityId: string): Promise<string> {
    await this.ensureLoaded();
    const access = await this.ensureAccess();
    const entity = (await this.opts.repo.getEntities(access.wid, [mapEntityId])).get(mapEntityId);
    if (!entity) throw new DelveSyncError('not-found', 'Карта не найдена в Delve.');
    const key = linkKey('map', mapEntityId);
    const link =
      this.state.links[key] ??
      this.newLink(key, 'map', mapEntityId, 'Scene', this.localIdFor('Scene'), 'pull');
    this.state.links[key] = link;
    delete this.state.ignored[key];
    await this.refreshMapScene(access, link, entity.value, true);
    await this.saveState();
    this.emitChanged();
    return link.localId;
  }

  /** Binds the world time of the VTT to a Delve calendar (`null` unbinds). */
  async bindCalendar(calendarId: string | null): Promise<void> {
    await this.ensureLoaded();
    for (const link of Object.values(this.state.links)) {
      if (link.kind === 'calendar') delete this.state.links[link.key];
    }
    this.state.calendarId = calendarId;
    if (calendarId) {
      const access = await this.ensureAccess();
      const entity = (await this.opts.repo.getEntities(access.wid, [calendarId])).get(calendarId);
      if (!entity) throw new DelveSyncError('not-found', 'Календарь не найден в Delve.');
      await this.pullCalendar(entity, true);
    }
    await this.saveState();
  }

  /** Publishes a local journal as a new Delve article and links both. */
  async publishJournal(
    localId: string,
    options: { type?: string; visibility?: DelveVisibility } = {},
  ): Promise<string> {
    await this.ensureLoaded();
    const access = await this.ensureAccess();
    const doc = await this.opts.storage.getDocument(this.opts.worldId, 'JournalEntry', localId);
    if (!doc) throw new DelveSyncError('not-found', 'Журнал не найден.');
    const existing = this.findLinkByLocal('JournalEntry', localId);
    if (existing) return existing.delveId;
    this.users = await this.loadUsers();
    const vis = options.visibility
      ? { visibility: options.visibility, allowedUids: [] as string[] }
      : ownershipToDelveVisibility(doc.ownership, this.users);
    const payload = projectJournal(doc);
    const { entity, updateTime } = await this.opts.repo.createArticle(access, {
      type: options.type ?? 'note',
      name: payload.name,
      fullHtml: vttHtmlToDelve(payload.html, this.resolver()),
      gmNotes: payload.gmNotes,
      visibility: vis.visibility,
      allowedUids: vis.allowedUids,
    });
    const key = linkKey('article', entity.id);
    const link = this.newLink(key, 'article', entity.id, 'JournalEntry', localId, 'bidirectional');
    this.markSynced(
      link,
      payload as unknown as Record<string, unknown>,
      entity.updatedAt,
      updateTime,
    );
    this.state.links[key] = link;
    this.state.remoteIndex[entity.id] = {
      id: entity.id,
      type: entity.type,
      name: entity.name,
      kind: entity.kind,
      updatedAt: entity.updatedAt,
    };
    await this.persistence.saveBase(key, payload as unknown as Record<string, unknown>);
    await this.opts.storage.putDocument(this.opts.worldId, 'JournalEntry', {
      ...doc,
      delveSync: this.syncMeta(link, 'entities'),
      flags: {
        ...doc.flags,
        delve: { entityId: entity.id, worldId: access.wid, type: entity.type },
      },
    });
    await this.saveState();
    return entity.id;
  }

  // ---------------------------------------------------------------------------
  // Pass orchestration
  // ---------------------------------------------------------------------------
  private async runPass(forceFull: boolean): Promise<DelveSyncPassReport> {
    await this.ensureLoaded();
    if (this.status !== 'stopped') this.setStatus('syncing');
    this.changed = new Set();
    const report: DelveSyncPassReport = {
      pulled: 0,
      pushed: 0,
      conflicts: 0,
      images: 0,
      changed: [],
    };
    try {
      const access = await this.ensureAccess(true);
      if (!access.role) {
        throw new DelveSyncError('permission-denied', 'Вы не участник этого мира Delve.');
      }
      const world = await this.opts.repo.getWorld(access.wid);
      if (!world) throw new DelveSyncError('not-found', 'Мир Delve не найден.');
      await this.reloadUsers();
      const full =
        forceFull ||
        this.state.cursors.entities === 0 ||
        this.state.role !== access.role ||
        this.state.aclVersion !== world.value.aclVersion ||
        this.now() - this.state.lastFullSyncAt > FULL_SYNC_EVERY_MS;
      this.state.role = access.role;
      this.state.aclVersion = world.value.aclVersion;
      if (!this.state.calendarId && world.value.settings.mainCalendarId && this.include.calendar) {
        this.state.calendarId = world.value.settings.mainCalendarId;
      }

      this.emit({ type: 'progress', message: 'Загрузка изменений из Delve…' });
      report.pulled += await this.pullEntities(access, full);
      if (this.include.npcs && this.opts.actorMapper?.mapNpcRecord)
        report.pulled += await this.pullNpcs(access, full);
      if (this.include.maps) report.pulled += await this.pullMaps(access);
      this.state.lastPullAt = this.now();
      if (full) this.state.lastFullSyncAt = this.now();

      this.emit({ type: 'progress', message: 'Отправка изменений VTT в Delve…' });
      await this.scanLocalChanges();
      report.pushed += await this.pushDirty(access);
      if (this.include.images) report.images += await this.downloadImages(access);

      report.conflicts = Object.keys(this.state.conflicts).length;
      report.changed = [...this.changed];
      await this.saveState();
      this.failures = 0;
      this.lastError = null;
      if (this.status !== 'stopped') this.setStatus('idle');
      this.emitChanged();
      this.emit({ type: 'pass', report });
      this.schedulePoll();
      return report;
    } catch (err) {
      await this.saveState().catch(() => undefined);
      this.emitChanged();
      this.handleFailure(err);
      throw err;
    }
  }

  private handleFailure(err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    this.lastError = message;
    if (this.status === 'stopped') return;
    if (isDelveSyncError(err) && err.retryable) {
      this.failures++;
      this.setStatus('offline', message);
      const delay = Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(this.failures - 1, 5));
      if (this.retryTimer) this.timers.clearTimeout(this.retryTimer);
      this.retryTimer = this.timers.setTimeout(() => {
        this.retryTimer = null;
        void this.syncNow().catch(() => undefined);
      }, delay);
    } else {
      this.setStatus('error', message);
    }
  }

  private schedulePush(delay = this.opts.debounceMs ?? 2000): void {
    if (this.status === 'stopped') return;
    if (this.pushTimer) this.timers.clearTimeout(this.pushTimer);
    this.pushTimer = this.timers.setTimeout(() => {
      this.pushTimer = null;
      if (this.status === 'offline') return; // the retry timer owns the next attempt
      void this.pushOnly().catch(() => undefined);
    }, delay);
  }

  /** Quick pass after local edits: push only (no remote scan) to save reads. */
  private async pushOnly(): Promise<void> {
    if (this.running) {
      // The running pass may have taken its push snapshot already: queue a full pass after it.
      await this.syncNow();
      return;
    }
    this.rerun = false;
    this.running = (async () => {
      const report: DelveSyncPassReport = {
        pulled: 0,
        pushed: 0,
        conflicts: 0,
        images: 0,
        changed: [],
      };
      if (this.status !== 'stopped') this.setStatus('syncing');
      this.changed = new Set();
      try {
        const access = await this.ensureAccess();
        if (this.include.createMarkers) await this.scanLocalChanges(['Scene']);
        report.pushed = await this.pushDirty(access);
        report.conflicts = Object.keys(this.state.conflicts).length;
        report.changed = [...this.changed];
        await this.saveState();
        this.failures = 0;
        if (this.status !== 'stopped') this.setStatus('idle');
        this.emitChanged();
        this.emit({ type: 'pass', report });
        return report;
      } catch (err) {
        await this.saveState().catch(() => undefined);
        this.handleFailure(err);
        throw err;
      }
    })().finally(() => {
      this.running = null;
      if (this.rerun && !this.queued) this.followUp();
    });
    await this.running;
  }

  // ---------------------------------------------------------------------------
  // Pull: articles, characters, calendars
  // ---------------------------------------------------------------------------
  private async pullEntities(access: DelveAccess, full: boolean): Promise<number> {
    const since = full ? 0 : Math.max(0, this.state.cursors.entities - DELTA_OVERLAP_MS);
    const changed = await this.opts.repo.listEntitiesChangedSince(access, since);
    let maxSeen = full ? 0 : this.state.cursors.entities;
    const seen = new Set<string>();
    for (const { value: e } of changed) {
      seen.add(e.id);
      if (e.updatedAt > maxSeen) maxSeen = e.updatedAt;
      if (e.deleted || e.isTemplate) delete this.state.remoteIndex[e.id];
      else
        this.state.remoteIndex[e.id] = {
          id: e.id,
          type: e.type,
          name: e.name,
          kind: e.kind,
          updatedAt: e.updatedAt,
        };
    }
    if (full) {
      // Anything we mirrored that Delve no longer shows us was deleted or hidden from us.
      for (const id of Object.keys(this.state.remoteIndex))
        if (!seen.has(id)) delete this.state.remoteIndex[id];
      for (const link of Object.values(this.state.links)) {
        if (
          (link.kind === 'article' || link.kind === 'character' || link.kind === 'map') &&
          !seen.has(link.delveId)
        ) {
          await this.detach(link, 'remote-gone');
        }
      }
    }
    this.state.cursors.entities = Math.min(maxSeen, this.now());

    const npcEntityIds = new Set(
      Object.values(this.state.links)
        .filter((l) => l.kind === 'npc' && typeof l.extra.entityId === 'string')
        .map((l) => l.extra.entityId as string),
    );
    const candidates: Array<Versioned<DelveEntity>> = [];
    for (const v of changed) {
      const e = v.value;
      if (e.deleted || e.isTemplate) {
        const link =
          this.state.links[linkKey('article', e.id)] ??
          this.state.links[linkKey('character', e.id)];
        if (link) await this.detach(link, 'remote-gone');
        continue;
      }
      if (e.type === 'calendar' && this.include.calendar && e.id === this.state.calendarId) {
        await this.pullCalendar(v, false);
        continue;
      }
      if (e.type === 'map') {
        const link = this.state.links[linkKey('map', e.id)];
        if (link && this.include.maps && e.updatedAt > link.remoteUpdatedAt)
          await this.refreshMapScene(access, link, e, false);
        continue;
      }
      if (e.type === 'character') {
        if (!this.include.characters || npcEntityIds.has(e.id)) continue;
      } else if (DELVE_NON_JOURNAL_TYPES.has(e.type) || !this.include.articles) {
        continue;
      }
      const kind: SyncKind = e.type === 'character' ? 'character' : 'article';
      const key = linkKey(kind, e.id);
      if (this.state.ignored[key]) continue;
      const link = this.state.links[key];
      if (link) link.extra.acl = aclBasisOf(e);
      if (
        link &&
        !full &&
        e.updatedAt <= link.remoteUpdatedAt &&
        v.updateTime === link.remoteUpdateTime
      )
        continue;
      candidates.push(v);
    }
    if (!candidates.length) return 0;

    // Allocate local ids first so mentions between articles of this batch resolve to @UUID links.
    for (const { value: e } of candidates) {
      const kind: SyncKind = e.type === 'character' ? 'character' : 'article';
      const key = linkKey(kind, e.id);
      if (!this.state.links[key]) {
        const collection: LinkedCollection = kind === 'character' ? 'Actor' : 'JournalEntry';
        this.state.links[key] = this.newLink(
          key,
          kind,
          e.id,
          collection,
          this.localIdFor(collection),
          'bidirectional',
        );
        this.state.links[key]!.extra.pendingCreate = true;
      }
      this.state.links[key]!.extra.acl = aclBasisOf(e);
    }

    let applied = 0;
    const master = isDelveMasterRole(access.role);
    for (let i = 0; i < candidates.length; i += 100) {
      const chunk = candidates.slice(i, i + 100);
      this.emit({
        type: 'progress',
        message: `Статьи Delve: ${Math.min(i + chunk.length, candidates.length)} / ${candidates.length}`,
      });
      const texts = await this.opts.repo.getArticleTexts(
        access,
        chunk.map((c) => c.value.id),
      );
      for (const v of chunk) {
        const e = v.value;
        const text = texts.get(e.id);
        const payload = articlePayloadFromDelve(e, text, master, this.resolver());
        this.queueImages([...delveImageIds(payload.html), e.imageId]);
        const outcome =
          e.type === 'character'
            ? await this.reconcileCharacter(e, v.updateTime, payload)
            : await this.reconcileArticle(e, v.updateTime, payload);
        if (outcome === 'created' || outcome === 'applied') applied++;
      }
    }
    return applied;
  }

  private reconcileArticle(
    e: DelveEntity,
    updateTime: string | null,
    payload: ArticlePayload,
  ): Promise<ReconcileOutcome> {
    const key = linkKey('article', e.id);
    const link = this.state.links[key]!;
    return this.reconcile({
      key,
      kind: 'article',
      delveId: e.id,
      title: e.name,
      localCollection: 'JournalEntry',
      localId: link.localId,
      remote: payload as unknown as Record<string, unknown>,
      remoteUpdatedAt: e.updatedAt,
      remoteUpdateTime: updateTime,
      htmlFields: ARTICLE_HTML_FIELDS,
      extra: { entityType: e.type, bodyRev: e.bodyRev },
      loadLocal: (l) => this.loadLocalPayload(l),
      applyRemote: async (p, l) => {
        const existing = await this.opts.storage.getDocument(
          this.opts.worldId,
          'JournalEntry',
          l.localId,
        );
        const folderId = existing
          ? existing.folder
          : await this.ensureFolder('JournalEntry', e.type);
        const doc = applyArticleToJournal(existing, p as unknown as ArticlePayload, {
          localId: l.localId,
          entity: e,
          delveWorldId: this.opts.delveWorldId,
          siteUrl: this.opts.siteUrl ?? DELVE_SITE_URL,
          ownership: this.ownershipFor(e),
          folderId,
          img: e.imageId ? delveImageRef(e.imageId) : null,
          sync: this.syncMeta(l, 'entities', e.updatedAt),
          now: this.now(),
        });
        await this.opts.storage.putDocument(this.opts.worldId, 'JournalEntry', doc);
        this.changed.add('JournalEntry');
      },
    });
  }

  private reconcileCharacter(
    e: DelveEntity,
    updateTime: string | null,
    payload: ArticlePayload,
  ): Promise<ReconcileOutcome> {
    const key = linkKey('character', e.id);
    const link = this.state.links[key]!;
    return this.reconcile({
      key,
      kind: 'character',
      delveId: e.id,
      title: e.name,
      localCollection: 'Actor',
      localId: link.localId,
      remote: payload as unknown as Record<string, unknown>,
      remoteUpdatedAt: e.updatedAt,
      remoteUpdateTime: updateTime,
      htmlFields: ARTICLE_HTML_FIELDS,
      extra: { entityType: e.type, bodyRev: e.bodyRev },
      loadLocal: (l) => this.loadLocalPayload(l),
      applyRemote: async (p, l) => {
        const existing = await this.opts.storage.getDocument(this.opts.worldId, 'Actor', l.localId);
        const folderId = existing ? existing.folder : await this.ensureFolder('Actor', 'character');
        const doc = applyCharacterToActor(existing, e, p as unknown as ArticlePayload, {
          localId: l.localId,
          delveWorldId: this.opts.delveWorldId,
          siteUrl: this.opts.siteUrl ?? DELVE_SITE_URL,
          ownership: this.ownershipFor(e),
          folderId,
          img: e.imageId ? delveImageRef(e.imageId) : null,
          sync: this.syncMeta(l, 'entities', e.updatedAt),
          now: this.now(),
          mapper: this.opts.actorMapper ?? null,
          ctx: this.mappingContext(),
        });
        await this.opts.storage.putDocument(this.opts.worldId, 'Actor', doc);
        this.changed.add('Actor');
      },
    });
  }

  private async pullCalendar(v: Versioned<DelveEntity>, rebind: boolean): Promise<void> {
    const e = v.value;
    const key = linkKey('calendar', e.id);
    const world = await this.ensureWorldDoc();
    const remoteDay = currentCalendarDay(e);
    if (rebind || !this.state.links[key]) {
      const link = this.newLink(key, 'calendar', e.id, 'World', this.opts.worldId, 'bidirectional');
      const anchor = createCalendarAnchor(remoteDay, world.worldTime);
      link.extra = { ...anchor };
      this.markSynced(link, { day: remoteDay }, e.updatedAt, v.updateTime);
      this.state.links[key] = link;
      await this.persistence.saveBase(key, { day: remoteDay });
      return;
    }
    await this.reconcile({
      key,
      kind: 'calendar',
      delveId: e.id,
      title: e.name,
      localCollection: 'World',
      localId: this.opts.worldId,
      remote: { day: remoteDay },
      remoteUpdatedAt: e.updatedAt,
      remoteUpdateTime: v.updateTime,
      loadLocal: (l) => this.loadLocalPayload(l),
      applyRemote: async (p, l) => {
        const w = await this.ensureWorldDoc();
        const next: WorldDocument = {
          ...w,
          worldTime: worldTimeForDay(anchorOf(l), Number(p.day), w.worldTime),
          updatedAt: this.now(),
        };
        await this.opts.storage.putDocument(this.opts.worldId, 'World', next);
        this.changed.add('World');
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Pull: NPC Studio statblocks
  // ---------------------------------------------------------------------------
  private async pullNpcs(access: DelveAccess, full: boolean): Promise<number> {
    const mapper = this.opts.actorMapper;
    if (!mapper?.mapNpcRecord) return 0;
    const since = full ? 0 : Math.max(0, this.state.cursors.pf2eNpcs - DELTA_OVERLAP_MS);
    const rows = await this.opts.repo.listPf2eNpcsChangedSince(access.wid, since);
    if (!rows) return 0;
    let applied = 0;
    let maxSeen = this.state.cursors.pf2eNpcs;
    for (const { value: rawRecord, updateTime } of rows) {
      // Statblock texts (notes, ability descriptions) are HTML written by others: sanitize before mapping.
      const record = sanitizeStrings(rawRecord) as typeof rawRecord;
      const updatedAt = typeof record.updatedAt === 'number' ? record.updatedAt : 0;
      if (updatedAt > maxSeen) maxSeen = updatedAt;
      const key = linkKey('npc', record.id);
      if (this.state.ignored[key]) continue;
      const existingLink = this.state.links[key];
      if (
        existingLink &&
        !full &&
        updatedAt <= existingLink.remoteUpdatedAt &&
        updateTime === existingLink.remoteUpdateTime
      )
        continue;
      const localId = existingLink?.localId ?? this.localIdFor('Actor');
      const twoWay = Boolean(mapper.projectNpcRecord && mapper.npcRecordPatchFromActor);
      const remote = mapper.projectNpcRecord ? mapper.projectNpcRecord(record) : { updatedAt };
      const portrait = typeof record.portraitImageId === 'string' ? record.portraitImageId : null;
      const token = typeof record.tokenImageId === 'string' ? record.tokenImageId : null;
      this.queueImages([portrait, token]);
      const outcome = await this.reconcile({
        key,
        kind: 'npc',
        delveId: record.id,
        title: String(record.name ?? 'NPC'),
        localCollection: 'Actor',
        localId,
        remote,
        remoteUpdatedAt: updatedAt,
        remoteUpdateTime: updateTime,
        direction: twoWay ? 'bidirectional' : 'pull',
        extra: { entityId: typeof record.entityId === 'string' ? record.entityId : null },
        loadLocal: (l) => this.loadLocalPayload(l),
        applyRemote: async (_p, l) => {
          const existing = await this.opts.storage.getDocument(
            this.opts.worldId,
            'Actor',
            l.localId,
          );
          const folderId = existing ? existing.folder : await this.ensureFolder('Actor', 'pf2eNpc');
          const doc = applyNpcRecordToActor(existing, record, {
            localId: l.localId,
            recordId: record.id,
            delveWorldId: this.opts.delveWorldId,
            siteUrl: this.opts.siteUrl ?? DELVE_SITE_URL,
            ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
            folderId,
            img: portrait ? delveImageRef(portrait) : null,
            sync: this.syncMeta(l, 'pf2eNpcs', updatedAt),
            now: this.now(),
            mapper,
            ctx: this.mappingContext(),
          });
          if (!doc) return;
          await this.opts.storage.putDocument(this.opts.worldId, 'Actor', doc);
          this.changed.add('Actor');
        },
      });
      if (outcome === 'created' || outcome === 'applied') applied++;
    }
    this.state.cursors.pf2eNpcs = Math.min(maxSeen, this.now());
    return applied;
  }

  // ---------------------------------------------------------------------------
  // Pull: map scenes (layers Delve → VTT, pins two-way)
  // ---------------------------------------------------------------------------
  private async pullMaps(access: DelveAccess): Promise<number> {
    const mapLinks = Object.values(this.state.links).filter((l) => l.kind === 'map');
    if (!mapLinks.length) return 0;
    let applied = 0;
    for (const link of mapLinks) {
      const markers = await this.opts.repo.listMapMarkers(access, link.delveId);
      // Pins are few per map: the full list is cheaper than a delta index and also reveals deletions.
      applied += await this.applyMarkers(link, markers);
    }
    return applied;
  }

  private async refreshMapScene(
    access: DelveAccess,
    link: SyncLink,
    entity: DelveEntity,
    withMarkers: boolean,
  ): Promise<void> {
    const layers = await this.opts.repo.listMapLayers(access, entity.id);
    const mainImage = mapImageIdOf(entity);
    const images = [mainImage, ...layers.map((l) => l.imageId)].filter((x): x is string =>
      Boolean(x),
    );
    const metas = mainImage ? await this.opts.repo.getImageMetas(access.wid, [mainImage]) : null;
    const geom = mapGeometryFor(entity, mainImage ? (metas?.get(mainImage) ?? null) : null);
    this.queueImages(images);
    const existing = await this.opts.storage.getDocument(this.opts.worldId, 'Scene', link.localId);
    const scene = applyMapToScene(existing, entity, layers, {
      localId: link.localId,
      delveWorldId: this.opts.delveWorldId,
      geom,
      background: mainImage ? this.imageRef(mainImage) : null,
      layerImage: (id) => this.imageRef(id),
      ownership: {
        default: entity.visibility === 'master' ? OWNERSHIP_LEVELS.NONE : OWNERSHIP_LEVELS.OBSERVER,
        users: {},
      },
      sync: this.syncMeta(link, 'entities', entity.updatedAt),
      now: this.now(),
    });
    await this.opts.storage.putDocument(this.opts.worldId, 'Scene', scene);
    link.remoteUpdatedAt = entity.updatedAt;
    link.syncedAt = this.now();
    link.extra = { ...link.extra, layerIds: layers.map((l: DelveMapLayer) => l.id) };
    this.changed.add('Scene');
    if (withMarkers) {
      const markers = await this.opts.repo.listMapMarkers(access, entity.id);
      await this.applyMarkers(link, markers);
    }
  }

  private async applyMarkers(
    mapLink: SyncLink,
    markers: Array<Versioned<DelveMapMarker>>,
  ): Promise<number> {
    let applied = 0;
    const seen = new Set<string>();
    for (const { value: m, updateTime } of markers) {
      seen.add(m.id);
      const key = linkKey('marker', m.id);
      if (this.state.ignored[key]) continue;
      const existing = this.state.links[key];
      if (
        existing &&
        m.updatedAt <= existing.remoteUpdatedAt &&
        updateTime === existing.remoteUpdateTime
      )
        continue;
      const noteId = existing?.localSubId ?? `delve-pin-${m.id}`;
      const outcome = await this.reconcile({
        key,
        kind: 'marker',
        delveId: m.id,
        title: m.name || 'Метка',
        localCollection: 'Scene',
        localId: mapLink.localId,
        localSubId: noteId,
        remote: markerPayloadFromDelve(m) as unknown as Record<string, unknown>,
        remoteUpdatedAt: m.updatedAt,
        remoteUpdateTime: updateTime,
        direction: isMovableMarker(m) ? 'bidirectional' : 'pull',
        loadLocal: (l) => this.loadLocalPayload(l),
        applyRemote: async (p, l) => {
          const scene = await this.opts.storage.getDocument(this.opts.worldId, 'Scene', l.localId);
          if (!scene) return;
          const geom = geometryOfScene(scene);
          if (!geom) return;
          const prev = scene.notes.find((n) => n.id === l.localSubId) ?? null;
          const entryRef = m.entityId ? this.resolver().localRefForDelve(m.entityId) : null;
          const note = noteFromMarker(
            prev,
            m,
            p as unknown as MarkerPayload,
            geom,
            entryRef?.collection === 'JournalEntry' ? entryRef.id : null,
          );
          note.id = l.localSubId ?? note.id;
          const notes = prev
            ? scene.notes.map((n) => (n.id === note.id ? note : n))
            : [...scene.notes, note];
          await this.opts.storage.putDocument(this.opts.worldId, 'Scene', {
            ...scene,
            notes,
            updatedAt: this.now(),
          });
          this.changed.add('Scene');
        },
      });
      if (outcome === 'created' || outcome === 'applied') applied++;
    }
    {
      // Pins deleted on Delve disappear from the scene too (only the ones we mirrored).
      const gone = Object.values(this.state.links).filter(
        (l) => l.kind === 'marker' && l.localId === mapLink.localId && !seen.has(l.delveId),
      );
      if (gone.length) {
        const scene = await this.opts.storage.getDocument(
          this.opts.worldId,
          'Scene',
          mapLink.localId,
        );
        if (scene) {
          const drop = new Set(gone.map((l) => l.localSubId));
          await this.opts.storage.putDocument(this.opts.worldId, 'Scene', {
            ...scene,
            notes: scene.notes.filter((n) => !drop.has(n.id)),
            updatedAt: this.now(),
          });
          this.changed.add('Scene');
        }
        for (const l of gone) {
          delete this.state.links[l.key];
          await this.persistence.deleteBase(l.key);
        }
      }
    }
    return applied;
  }

  // ---------------------------------------------------------------------------
  // Reconcile (the heart of two-way sync)
  // ---------------------------------------------------------------------------
  private async reconcile(input: ReconcileInput): Promise<ReconcileOutcome> {
    const remoteHash = hashPayload(input.remote);
    let link = this.state.links[input.key];
    const isNew = !link || link.extra.pendingCreate === true;
    if (!link) {
      link = this.newLink(
        input.key,
        input.kind,
        input.delveId,
        input.localCollection,
        input.localId,
        input.direction ?? 'bidirectional',
      );
      this.state.links[input.key] = link;
    }
    link.localSubId = input.localSubId ?? link.localSubId;
    link.extra = { ...link.extra, ...(input.extra ?? {}) };
    if (input.direction && link.direction === 'bidirectional') link.direction = input.direction;

    if (isNew) {
      delete link.extra.pendingCreate;
      await input.applyRemote(input.remote, link);
      this.markSynced(link, input.remote, input.remoteUpdatedAt, input.remoteUpdateTime);
      await this.persistence.saveBase(input.key, input.remote);
      return 'created';
    }

    const local = await input.loadLocal(link);
    if (local === null) {
      // The VTT copy was deleted: keep it deleted and stop mirroring this record.
      await this.detach(link, 'local-deleted');
      return 'ignored';
    }
    if (link.direction === 'none') return 'ignored';
    const localHash = hashPayload(local);
    const localChanged = localHash !== link.baseHash;
    const remoteChanged = remoteHash !== link.baseHash;

    if (!remoteChanged) {
      link.remoteUpdatedAt = input.remoteUpdatedAt;
      link.remoteUpdateTime = input.remoteUpdateTime;
      if (localChanged) this.markDirty(link.key);
      return localChanged ? 'local-ahead' : 'unchanged';
    }
    if (!localChanged || link.direction === 'pull') {
      await input.applyRemote(input.remote, link);
      this.markSynced(link, input.remote, input.remoteUpdatedAt, input.remoteUpdateTime);
      await this.persistence.saveBase(input.key, input.remote);
      this.clearDirty(link.key);
      return 'applied';
    }
    if (localHash === remoteHash) {
      this.markSynced(link, input.remote, input.remoteUpdatedAt, input.remoteUpdateTime);
      await this.persistence.saveBase(input.key, input.remote);
      this.clearDirty(link.key);
      return 'unchanged';
    }

    // Both sides changed since the last sync.
    const policy: ConflictPolicy =
      link.direction === 'push' ? 'prefer-local' : (this.opts.conflictPolicy ?? 'ask');
    const acceptRemoteBase = async (): Promise<void> => {
      link!.baseHash = remoteHash;
      link!.remoteUpdatedAt = input.remoteUpdatedAt;
      link!.remoteUpdateTime = input.remoteUpdateTime;
      await this.persistence.saveBase(input.key, input.remote);
      this.markDirty(link!.key);
    };
    if (policy === 'prefer-remote') {
      await input.applyRemote(input.remote, link);
      this.markSynced(link, input.remote, input.remoteUpdatedAt, input.remoteUpdateTime);
      await this.persistence.saveBase(input.key, input.remote);
      this.clearDirty(link.key);
      return 'applied';
    }
    if (policy === 'prefer-local') {
      await acceptRemoteBase();
      return 'local-ahead';
    }
    const base = await this.persistence.loadBase(input.key);
    if (policy === 'merge' && base) {
      const merged = mergePayload3(base, local, input.remote, {
        htmlFields: input.htmlFields ?? [],
      });
      if (merged.conflicts.length === 0) {
        await input.applyRemote(merged.merged, link);
        await acceptRemoteBase();
        return 'applied';
      }
    }
    const conflict: SyncConflict = {
      key: input.key,
      kind: input.kind,
      title: input.title,
      local,
      remote: input.remote,
      base,
      remoteUpdatedAt: input.remoteUpdatedAt,
      remoteUpdateTime: input.remoteUpdateTime,
      detectedAt: this.now(),
    };
    this.state.conflicts[input.key] = conflict;
    this.clearDirty(link.key);
    this.emit({ type: 'conflict', conflict });
    return 'conflict';
  }

  // ---------------------------------------------------------------------------
  // Push
  // ---------------------------------------------------------------------------
  /** Marks every link whose VTT document drifted from the agreed payload (catches edits made offline). */
  private async scanLocalChanges(only?: LinkedCollection[]): Promise<void> {
    for (const link of Object.values(this.state.links)) {
      if (only && !only.includes(link.localCollection)) continue;
      if (link.direction === 'pull' || link.direction === 'none' || this.state.conflicts[link.key])
        continue;
      if (link.kind === 'map') continue;
      const local = await this.loadLocalPayload(link);
      if (local === null) {
        await this.detach(link, 'local-deleted');
        continue;
      }
      if (hashPayload(local) !== link.baseHash) this.markDirty(link.key);
    }
    if (this.include.createMarkers && isDelveMasterRole(this.access?.role))
      await this.collectNewPins();
  }

  /** Notes added by the GM on a Delve map scene become new Delve markers. */
  private async collectNewPins(): Promise<void> {
    for (const mapLink of Object.values(this.state.links)) {
      if (mapLink.kind !== 'map') continue;
      const scene = await this.opts.storage.getDocument(
        this.opts.worldId,
        'Scene',
        mapLink.localId,
      );
      if (!scene) continue;
      for (const note of scene.notes) {
        if (
          note.delveMarkerId ||
          (note.flags.delve as Record<string, unknown> | undefined)?.localOnly
        )
          continue;
        const key = `newpin:${mapLink.localId}:${note.id}`;
        if (!this.state.dirty.includes(key)) this.state.dirty.push(key);
      }
    }
  }

  private async pushDirty(access: DelveAccess): Promise<number> {
    let pushed = 0;
    const queue = [...this.state.dirty];
    for (const key of queue) {
      try {
        const ok = key.startsWith('newpin:')
          ? await this.pushNewPin(access, key)
          : await this.pushLink(access, key);
        if (ok) pushed++;
      } catch (err) {
        if (isDelveSyncError(err, 'conflict')) {
          // Delve changed under us: the next pull brings the remote version into reconcile().
          const link = this.state.links[key];
          if (link) {
            link.remoteUpdatedAt = 0;
            link.remoteUpdateTime = null;
          }
          this.rerun = true;
          continue;
        }
        if (isDelveSyncError(err, 'permission-denied')) {
          const link = this.state.links[key];
          if (link) link.direction = 'pull';
          this.clearDirty(key);
          continue;
        }
        throw err;
      }
    }
    if (pushed) this.state.lastPushAt = this.now();
    return pushed;
  }

  private async pushLink(access: DelveAccess, key: string): Promise<boolean> {
    const link = this.state.links[key];
    if (
      !link ||
      link.direction === 'pull' ||
      link.direction === 'none' ||
      this.state.conflicts[key]
    ) {
      this.clearDirty(key);
      return false;
    }
    const local = await this.loadLocalPayload(link);
    if (local === null) {
      await this.detach(link, 'local-deleted');
      this.clearDirty(key);
      return false;
    }
    const localHash = hashPayload(local);
    if (localHash === link.baseHash) {
      this.clearDirty(key);
      return false;
    }
    const repo = this.opts.repo;
    if (link.kind === 'article' || link.kind === 'character') {
      const current = (await repo.getEntities(access.wid, [link.delveId])).get(link.delveId);
      if (!current || current.value.deleted) {
        await this.detach(link, 'remote-gone');
        return false;
      }
      if (link.remoteUpdateTime && current.updateTime !== link.remoteUpdateTime) {
        // Delve moved on since our last sync: reconcile against the fresh version instead of overwriting.
        const texts = await repo.getArticleTexts(access, [link.delveId]);
        const payload = articlePayloadFromDelve(
          current.value,
          texts.get(link.delveId),
          isDelveMasterRole(access.role),
          this.resolver(),
        );
        const outcome =
          link.kind === 'character'
            ? await this.reconcileCharacter(current.value, current.updateTime, payload)
            : await this.reconcileArticle(current.value, current.updateTime, payload);
        if (outcome !== 'local-ahead') return false;
      }
      const texts: ArticleText | undefined = isDelveMasterRole(access.role)
        ? (await repo.getArticleTexts(access, [link.delveId])).get(link.delveId)
        : undefined;
      const p = local as unknown as ArticlePayload;
      const lastRevisionAt =
        typeof link.extra.lastRevisionAt === 'number' ? link.extra.lastRevisionAt : 0;
      const createRevision = this.now() - lastRevisionAt > REVISION_EVERY_MS;
      const res = await repo.saveArticle(access, {
        entity: current.value,
        entityUpdateTime: link.remoteUpdateTime ?? current.updateTime,
        fullHtml: vttHtmlToDelve(p.html, this.resolver()),
        gmNotes: p.gmNotes,
        privateAttributes: texts?.secrets?.attributes ?? [],
        name: p.name,
        createRevision,
        ...(this.opts.authorName ? { authorName: this.opts.authorName } : {}),
      });
      if (createRevision) link.extra.lastRevisionAt = this.now();
      this.markSynced(link, local, res.entity.updatedAt, res.updateTime);
    } else if (link.kind === 'npc') {
      const mapper = this.opts.actorMapper;
      const actor = await this.opts.storage.getDocument(this.opts.worldId, 'Actor', link.localId);
      if (!mapper?.npcRecordPatchFromActor || !actor) return false;
      const base = (await this.persistence.loadBase(key)) ?? {};
      const patch = mapper.npcRecordPatchFromActor(actor, base);
      const updateTime = await repo.updatePf2eNpc(
        access.wid,
        link.delveId,
        patch,
        link.remoteUpdateTime,
      );
      this.markSynced(link, local, this.now(), updateTime);
    } else if (link.kind === 'marker') {
      const p = local as unknown as MarkerPayload;
      const updateTime = await repo.updateMapMarker(
        access,
        link.delveId,
        { name: p.name, lat: p.lat, lng: p.lng },
        link.remoteUpdateTime,
      );
      this.markSynced(link, local, this.now(), updateTime);
    } else if (link.kind === 'calendar') {
      const current = (await repo.getEntities(access.wid, [link.delveId])).get(link.delveId);
      if (!current) {
        await this.detach(link, 'remote-gone');
        return false;
      }
      const day = Number(local.day);
      const updateTime = await repo.setCalendarCurrent(
        access,
        link.delveId,
        dateForDay(current.value, day),
        link.remoteUpdateTime ?? current.updateTime,
      );
      this.markSynced(link, local, this.now(), updateTime);
    } else {
      this.clearDirty(key);
      return false;
    }
    await this.persistence.saveBase(key, local);
    this.clearDirty(key);
    return true;
  }

  private async pushNewPin(access: DelveAccess, key: string): Promise<boolean> {
    const [, sceneId, noteId] = key.split(':');
    this.clearDirty(key);
    const mapLink = Object.values(this.state.links).find(
      (l) => l.kind === 'map' && l.localId === sceneId,
    );
    if (!mapLink || !sceneId || !noteId) return false;
    const scene = await this.opts.storage.getDocument(this.opts.worldId, 'Scene', sceneId);
    const note = scene?.notes.find((n) => n.id === noteId);
    const geom = scene ? geometryOfScene(scene) : null;
    if (!scene || !note || !geom || note.delveMarkerId) return false;
    const pos = scenePointToMarker(note.x, note.y, geom);
    const entryDelveId = note.entryId
      ? this.resolver().delveIdForLocal('JournalEntry', note.entryId)
      : null;
    const created = await this.opts.repo.createMapMarker(access, {
      mapId: mapLink.delveId,
      name: note.text || 'Метка',
      lat: pos.lat,
      lng: pos.lng,
      entityId: entryDelveId,
      visibility: note.hidden ? 'master' : 'members',
      ...(note.iconTint ? { colour: note.iconTint } : {}),
    });
    const m = created.value;
    const linkKeyStr = linkKey('marker', m.id);
    const link = this.newLink(linkKeyStr, 'marker', m.id, 'Scene', sceneId, 'bidirectional');
    link.localSubId = note.id;
    const updatedNote: NoteDocument = {
      ...note,
      delveMarkerId: m.id,
      flags: { ...note.flags, delve: { markerId: m.id, shape: 'marker' } },
    };
    await this.opts.storage.putDocument(this.opts.worldId, 'Scene', {
      ...scene,
      notes: scene.notes.map((n) => (n.id === note.id ? updatedNote : n)),
    });
    const payload = projectNote(updatedNote, geom) as unknown as Record<string, unknown>;
    this.markSynced(link, payload, m.updatedAt, created.updateTime);
    this.state.links[linkKeyStr] = link;
    await this.persistence.saveBase(linkKeyStr, payload);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Images
  // ---------------------------------------------------------------------------
  private queueImages(ids: ReadonlyArray<string | null | undefined>): void {
    if (!this.include.images) return;
    for (const id of ids) {
      if (id && !this.state.images[id] && !this.state.pendingImages.includes(id))
        this.state.pendingImages.push(id);
    }
  }

  private async downloadImages(access: DelveAccess): Promise<number> {
    const batch = this.state.pendingImages.slice(0, this.opts.maxImagesPerPass ?? 8);
    if (!batch.length) return 0;
    const metas = await this.opts.repo.getImageMetas(access.wid, batch);
    let done = 0;
    for (const id of batch) {
      this.state.pendingImages = this.state.pendingImages.filter((x) => x !== id);
      const meta = metas.get(id);
      if (!meta) continue;
      try {
        const bytes = await this.opts.repo.downloadImage(access.wid, meta);
        const asset = await this.opts.storage.putAsset(bytes, {
          mimeType: meta.mime,
          filename: meta.name,
        });
        this.state.images[id] = asset.hash;
        done++;
      } catch (err) {
        if (isDelveSyncError(err) && err.retryable) {
          this.state.pendingImages.push(id);
          throw err;
        }
      }
    }
    if (done) await this.refreshSceneAssetHashes();
    return done;
  }

  /** Fills `assetHash` of map backgrounds / layer tiles once their images are cached. */
  private async refreshSceneAssetHashes(): Promise<void> {
    for (const link of Object.values(this.state.links)) {
      if (link.kind !== 'map') continue;
      const scene = await this.opts.storage.getDocument(this.opts.worldId, 'Scene', link.localId);
      if (!scene) continue;
      let dirty = false;
      const fix = (src: string, hash: string | null): string | null => {
        const id = parseDelveImageRef(src);
        const known = id ? (this.state.images[id] ?? null) : null;
        if (known && known !== hash) {
          dirty = true;
          return known;
        }
        return hash;
      };
      const background = {
        ...scene.background,
        assetHash: fix(scene.background.src, scene.background.assetHash),
      };
      const tiles = scene.tiles.map((t) => ({
        ...t,
        texture: { ...t.texture, assetHash: fix(t.texture.src, t.texture.assetHash) },
      }));
      if (dirty) {
        await this.opts.storage.putDocument(this.opts.worldId, 'Scene', {
          ...scene,
          background,
          tiles,
        });
        this.changed.add('Scene');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Local documents
  // ---------------------------------------------------------------------------
  /** Applies a stored payload (conflict dialog) without the full Delve record at hand. */
  private kindHandler(): { applyRemote(p: Record<string, unknown>, l: SyncLink): Promise<void> } {
    return {
      applyRemote: async (p, l) => {
        if (l.kind === 'article') {
          const doc = await this.opts.storage.getDocument(
            this.opts.worldId,
            'JournalEntry',
            l.localId,
          );
          if (!doc) return;
          const primary = primaryJournalPage(doc);
          const pages = doc.pages.map((page) =>
            page.type === 'text' && page.id === primary?.id
              ? { ...page, content: String(p.html ?? ''), name: String(p.name ?? page.name) }
              : page,
          );
          await this.opts.storage.putDocument(this.opts.worldId, 'JournalEntry', {
            ...doc,
            name: String(p.name ?? doc.name),
            gmNotes: String(p.gmNotes ?? ''),
            pages,
            updatedAt: this.now(),
          });
          this.changed.add('JournalEntry');
        } else if (l.kind === 'character') {
          const doc = await this.opts.storage.getDocument(this.opts.worldId, 'Actor', l.localId);
          if (!doc) return;
          const flags = (doc.flags.delve ?? {}) as Record<string, unknown>;
          await this.opts.storage.putDocument(this.opts.worldId, 'Actor', {
            ...doc,
            name: String(p.name ?? doc.name),
            gmNotes: String(p.gmNotes ?? ''),
            flags: { ...doc.flags, delve: { ...flags, gm: { html: String(p.html ?? '') } } },
            updatedAt: this.now(),
          });
          this.changed.add('Actor');
        } else if (l.kind === 'marker') {
          const scene = await this.opts.storage.getDocument(this.opts.worldId, 'Scene', l.localId);
          const geom = scene ? geometryOfScene(scene) : null;
          if (!scene || !geom) return;
          const mp = p as unknown as MarkerPayload;
          const notes = scene.notes.map((n) => {
            if (n.id !== l.localSubId) return n;
            const pos = markerToScenePoint(mp.lat, mp.lng, geom);
            return { ...n, text: mp.name, x: pos.x, y: pos.y };
          });
          await this.opts.storage.putDocument(this.opts.worldId, 'Scene', {
            ...scene,
            notes,
            updatedAt: this.now(),
          });
          this.changed.add('Scene');
        } else if (l.kind === 'calendar') {
          const w = await this.ensureWorldDoc();
          await this.opts.storage.putDocument(this.opts.worldId, 'World', {
            ...w,
            worldTime: worldTimeForDay(anchorOf(l), Number(p.day), w.worldTime),
            updatedAt: this.now(),
          });
          this.changed.add('World');
        }
        // NPC statblocks: the dialog only offers «keep VTT» / «take Delve»; taking Delve re-pulls the record.
        else if (l.kind === 'npc') {
          l.remoteUpdatedAt = 0;
          l.remoteUpdateTime = null;
        }
      },
    };
  }

  private async loadLocalPayload(link: SyncLink): Promise<Record<string, unknown> | null> {
    const { storage, worldId } = this.opts;
    switch (link.kind) {
      case 'article': {
        const doc = await storage.getDocument(worldId, 'JournalEntry', link.localId);
        if (doc?.delveSync?.syncDirection) link.direction = doc.delveSync.syncDirection;
        return doc ? (projectJournal(doc) as unknown as Record<string, unknown>) : null;
      }
      case 'character': {
        const doc = await storage.getDocument(worldId, 'Actor', link.localId);
        if (doc?.delveSync?.syncDirection) link.direction = doc.delveSync.syncDirection;
        return doc ? (projectActorArticle(doc) as unknown as Record<string, unknown>) : null;
      }
      case 'npc': {
        const doc = await storage.getDocument(worldId, 'Actor', link.localId);
        if (!doc) return null;
        const mapper = this.opts.actorMapper;
        if (!mapper?.npcRecordPatchFromActor) return { updatedAt: link.remoteUpdatedAt };
        const base = (await this.persistence.loadBase(link.key)) ?? {};
        return mapper.npcRecordPatchFromActor(doc, base);
      }
      case 'marker': {
        const scene = await storage.getDocument(worldId, 'Scene', link.localId);
        const note = scene?.notes.find((n) => n.id === link.localSubId);
        const geom = scene ? geometryOfScene(scene) : null;
        return note && geom
          ? (projectNote(note, geom) as unknown as Record<string, unknown>)
          : null;
      }
      case 'calendar': {
        const w = await this.ensureWorldDoc();
        return { day: dayOfWorldTime(anchorOf(link), w.worldTime) };
      }
      case 'map':
        return {};
    }
  }

  private async ensureWorldDoc(): Promise<WorldDocument> {
    const existing = await this.opts.storage.getDocument(
      this.opts.worldId,
      'World',
      this.opts.worldId,
    );
    if (existing) return existing;
    const created = createDocument(
      'World',
      { delveWorldId: this.opts.delveWorldId },
      { id: this.opts.worldId },
    );
    await this.opts.storage.putDocument(this.opts.worldId, 'World', created);
    return created;
  }

  private async ensureFolder(
    collection: 'JournalEntry' | 'Actor',
    delveType: string,
  ): Promise<string | null> {
    const safeType = delveType.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);
    const id = `delve-${collection === 'Actor' ? 'actors' : 'journals'}-${safeType}`;
    if (this.folderCache.has(id)) return id;
    const existing = await this.opts.storage.getDocument(this.opts.worldId, 'Folder', id);
    if (!existing) {
      const label =
        delveType === 'pf2eNpc'
          ? 'NPC (мастерская PF2e)'
          : (DELVE_TYPE_LABELS[delveType] ?? delveType);
      const folder: FolderDocument = createDocument(
        'Folder',
        { name: `Delve · ${label}`, type: collection, color: '#c9b07a' },
        { id },
      );
      await this.opts.storage.putDocument(this.opts.worldId, 'Folder', folder);
    }
    this.folderCache.add(id);
    return id;
  }

  private async detach(link: SyncLink, reason: 'local-deleted' | 'remote-gone'): Promise<void> {
    delete this.state.links[link.key];
    delete this.state.conflicts[link.key];
    this.clearDirty(link.key);
    await this.persistence.deleteBase(link.key);
    if (reason === 'local-deleted') {
      this.state.ignored[link.key] = true;
      return;
    }
    // Remote article gone (trash / hidden): keep the VTT copy, just mark it as no longer synced.
    const collection = link.localCollection;
    if (collection === 'JournalEntry' || collection === 'Actor' || collection === 'Scene') {
      const doc = (await this.opts.storage.getDocument(
        this.opts.worldId,
        collection,
        link.localId,
      )) as JournalEntryDocument | ActorDocument | SceneDocument | null;
      if (doc?.delveSync) {
        await this.opts.storage.putDocument(this.opts.worldId, collection, {
          ...doc,
          delveSync: { ...doc.delveSync, syncDirection: 'none' },
        } as never);
        this.changed.add(collection);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const stored = await this.persistence.load();
    if (stored) {
      this.state = { ...createSyncState(this.opts.delveWorldId), ...stored };
    }
    this.loaded = true;
  }

  private async ensureAccess(refresh = false): Promise<DelveAccess> {
    if (!this.access || refresh)
      this.access = await this.opts.repo.getAccess(this.opts.delveWorldId);
    return this.access;
  }

  private async loadUsers(): Promise<UserDirectory> {
    if (this.opts.users) return this.opts.users();
    const users = await this.opts.storage.listDocuments(this.opts.worldId, 'User');
    return createUserDirectory(
      users.map((u) => ({
        id: u.id,
        delveUid: u.delveUid,
        characterIds: delveCharacterIdsOf(u.flags),
      })),
    );
  }

  /** Reloads the VTT ↔ Delve user directory; when it changed, ownership of synced documents follows. */
  private async reloadUsers(): Promise<void> {
    this.users = await this.loadUsers();
    const users = await this.opts.storage.listDocuments(this.opts.worldId, 'User');
    const signature = stableStringify(
      users
        .filter((u) => u.delveUid)
        .map((u) => [u.id, u.delveUid, delveCharacterIdsOf(u.flags)])
        .sort(),
    );
    if (signature === this.state.extra?.usersSignature) return;
    this.state.extra = { ...(this.state.extra ?? {}), usersSignature: signature };
    await this.refreshOwnership();
  }

  /**
   * Recomputes ownership of every synced journal / character from its Delve visibility and the current
   * users (roster, characters they play). Local only: ownership is never part of what is pushed to Delve.
   */
  private async refreshOwnership(): Promise<number> {
    let changed = 0;
    for (const link of Object.values(this.state.links)) {
      if (link.kind !== 'article' && link.kind !== 'character') continue;
      const acl = link.extra.acl as AclBasis | undefined;
      if (!acl) continue;
      const collection = link.localCollection === 'Actor' ? 'Actor' : 'JournalEntry';
      const doc = await this.opts.storage.getDocument(this.opts.worldId, collection, link.localId);
      if (!doc) continue;
      const ownership = this.ownershipFor(acl);
      if (stableStringify(doc.ownership) === stableStringify(ownership)) continue;
      await this.opts.storage.putDocument(this.opts.worldId, collection, {
        ...doc,
        ownership,
        updatedAt: this.now(),
      } as never);
      this.changed.add(collection);
      changed++;
    }
    return changed;
  }

  private ownershipFor(e: AclBasis): OwnershipConfig {
    const ownership = delveVisibilityToOwnership(
      e.visibility,
      e.allowedUids,
      e.createdBy,
      this.users,
    );
    // Whoever plays this character in the game owns the VTT copy (sheet, token control).
    for (const userId of this.users.userIdsPlaying(e.id))
      ownership.users[userId] = OWNERSHIP_LEVELS.OWNER;
    return ownership;
  }

  private mappingContext(): DelveActorMappingContext {
    return {
      delveWorldId: this.opts.delveWorldId,
      locale: this.opts.locale ?? 'ru',
      resolveImage: (id) => (id ? delveImageRef(id) : ''),
    };
  }

  private imageRef(imageId: string): ImageRef {
    return { src: delveImageRef(imageId), assetHash: this.state.images[imageId] ?? null };
  }

  private resolver(): LinkResolver {
    const byDelve = new Map<string, LocalRef>();
    const byLocal = new Map<string, string>();
    for (const l of Object.values(this.state.links)) {
      if (l.kind === 'article' || l.kind === 'character' || l.kind === 'map') {
        byDelve.set(l.delveId, { collection: l.localCollection, id: l.localId });
        byLocal.set(`${l.localCollection}.${l.localId}`, l.delveId);
      } else if (l.kind === 'npc' && typeof l.extra.entityId === 'string') {
        byDelve.set(l.extra.entityId, { collection: 'Actor', id: l.localId });
        byLocal.set(`Actor.${l.localId}`, l.extra.entityId);
      }
    }
    return {
      localRefForDelve: (id) => byDelve.get(id) ?? null,
      delveIdForLocal: (collection, id) => byLocal.get(`${collection}.${id}`) ?? null,
    };
  }

  private findLinkByLocal(collection: LinkedCollection, localId: string): SyncLink | null {
    return (
      Object.values(this.state.links).find(
        (l) => l.localCollection === collection && l.localId === localId && l.localSubId === null,
      ) ?? null
    );
  }

  private localIdFor(_collection: LinkedCollection): string {
    return generateId(this.now());
  }

  private newLink(
    key: string,
    kind: SyncKind,
    delveId: string,
    localCollection: LinkedCollection,
    localId: string,
    direction: SyncDirection,
  ): SyncLink {
    return {
      key,
      kind,
      delveId,
      localCollection,
      localId,
      localSubId: null,
      remoteUpdatedAt: 0,
      remoteUpdateTime: null,
      baseHash: '',
      syncedAt: 0,
      direction,
      extra: {},
    };
  }

  private markSynced(
    link: SyncLink,
    payload: Record<string, unknown>,
    remoteUpdatedAt: number,
    remoteUpdateTime: string | null,
  ): void {
    link.baseHash = hashPayload(payload);
    link.remoteUpdatedAt = remoteUpdatedAt;
    link.remoteUpdateTime = remoteUpdateTime;
    link.syncedAt = this.now();
  }

  private syncMeta(
    link: SyncLink,
    collection: string,
    remoteUpdatedAt?: number,
  ): DelveSyncMetadata {
    return {
      delveId: link.delveId,
      delveWorldId: this.opts.delveWorldId,
      delveCollection: collection,
      lastSyncedRev: link.remoteUpdateTime,
      localHash: link.baseHash || null,
      remoteUpdatedAt: remoteUpdatedAt ?? (link.remoteUpdatedAt || null),
      syncDirection: link.direction,
    };
  }

  private markDirty(key: string): void {
    if (!this.state.dirty.includes(key)) this.state.dirty.push(key);
  }

  private clearDirty(key: string): void {
    this.state.dirty = this.state.dirty.filter((k) => k !== key);
  }

  private async saveState(): Promise<void> {
    await this.persistence.save(this.state);
  }

  private setStatus(status: DelveSyncStatus, error?: string): void {
    if (this.status === status && !error) return;
    this.status = status;
    this.emit({ type: 'status', status, ...(error ? { error } : {}) });
  }

  private emitChanged(): void {
    if (this.changed.size === 0) return;
    this.emit({ type: 'changed', collections: [...this.changed] });
    this.changed = new Set();
  }

  private emit(e: DelveSyncEvent): void {
    for (const cb of this.listeners) {
      try {
        cb(e);
      } catch {
        // A faulty UI listener must never break the sync pass.
      }
    }
  }
}

/** Stable VTT reference to a Delve gallery image (resolved through `getImageAssetHash`). */
export const DELVE_IMAGE_REF_PREFIX = 'delve-image:';

export function delveImageRef(imageId: string): string {
  return `${DELVE_IMAGE_REF_PREFIX}${imageId}`;
}

export function parseDelveImageRef(ref: string | null | undefined): string | null {
  return ref && ref.startsWith(DELVE_IMAGE_REF_PREFIX)
    ? ref.slice(DELVE_IMAGE_REF_PREFIX.length)
    : null;
}

function sanitizeStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.includes('<') ? sanitizeDelveHtml(value) : value;
  if (Array.isArray(value)) return value.map(sanitizeStrings);
  if (value && typeof value === 'object' && !(value instanceof Uint8Array)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitizeStrings(v);
    return out;
  }
  return value;
}

function aclBasisOf(e: DelveEntity): AclBasis {
  return {
    id: e.id,
    visibility: e.visibility,
    allowedUids: [...e.allowedUids],
    createdBy: e.createdBy,
  };
}

function anchorOf(link: SyncLink): CalendarAnchor {
  return {
    anchorDay: Number(link.extra.anchorDay ?? 0),
    anchorWorldTime: Number(link.extra.anchorWorldTime ?? 0),
  };
}
