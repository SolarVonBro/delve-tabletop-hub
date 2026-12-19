import type { PerformanceProfile, StorageAdapter } from '@delve/shared';
import type { DelveActorMapper } from '@delve/sdk';
import { preloadGoogleSignIn, signInWithGooglePopup } from './googleSignIn';
import {
  DELVE_FIREBASE_PROJECT_ID,
  DELVE_SITE_URL,
  DelveAuthClient,
  DelveMusicRoomBridge,
  DelveRepository,
  DelveSyncEngine,
  FirestoreRestClient,
  delveImageIds,
  isDelveMasterRole,
  type ConflictResolution,
  type DelveCampaign,
  type DelveRoom,
  type DelveSyncEvent,
  type DelveSyncPassReport,
  type DelveSyncStats,
  type DelveUser,
  type DelveWorldSummary,
  type KeyValueStore,
  type MusicRoomTarget,
  type SyncConflict,
} from '@delve/delve-sync';

/**
 * Client glue for the Delve Platform: sign-in, the launcher lists (worlds, games, music rooms), the
 * two-way world sync and the live music room. Only the host/GM runs the sync; players receive the
 * result through the regular P2P session, so Firebase Spark quotas are spent once per table.
 */
export interface DelveClientState {
  configured: boolean;
  user: DelveUser | null;
  busy: boolean;
  error: string;
  info: string;
  worlds: DelveWorldSummary[];
  campaigns: DelveCampaign[];
  rooms: DelveRoom[];
  boundWorldId: string | null;
  boundWorldName: string;
  boundRole: string | null;
  boundRoomId: string | null;
  boundRoomName: string;
  stats: DelveSyncStats | null;
  conflicts: SyncConflict[];
  lastReport: DelveSyncPassReport | null;
  progress: string;
  maps: Array<{ id: string; name: string; linked: boolean }>;
  calendars: Array<{ id: string; name: string; linked: boolean }>;
  calendarId: string | null;
  /** «Состав стола»: a Delve game id, `'world'` (every member) or `null` (not seated yet). */
  rosterSource: string | null;
  online: boolean;
}

export interface DelveClientHost {
  readonly storage: StorageAdapter;
  readonly worldId: string;
  /** Called before every pass: writes the live workspace (journals, scenes, world) into storage. */
  flushWorkspace(): Promise<void>;
  /** Called after the sync changed VTT documents. */
  onDocumentsChanged(collections: string[]): void;
  actorMapper(): DelveActorMapper | null;
  profile(): PerformanceProfile;
  musicTarget: MusicRoomTarget;
}

const BINDING_KEY = 'delve-sync.binding.v1';

export class LocalStorageKeyValueStore implements KeyValueStore {
  get(key: string): string | null {
    try {
      return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  set(key: string, value: string): void {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // Private mode / quota: the session simply is not remembered.
    }
  }
  remove(key: string): void {
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      // ignore
    }
  }
}

const humanize = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class DelveClient {
  readonly state: DelveClientState;
  private readonly listeners = new Set<(s: DelveClientState) => void>();
  private readonly store = new LocalStorageKeyValueStore();
  private readonly auth: DelveAuthClient | null;
  private readonly fs: FirestoreRestClient | null;
  private readonly repo: DelveRepository | null;
  private engine: DelveSyncEngine | null = null;
  private engineOff: (() => void) | null = null;
  private music: DelveMusicRoomBridge | null = null;
  private readonly imageUrls = new Map<string, string>();

  constructor(
    private readonly host: DelveClientHost,
    private readonly apiKey: string | undefined,
  ) {
    this.state = {
      configured: Boolean(apiKey),
      user: null,
      busy: false,
      error: '',
      info: '',
      worlds: [],
      campaigns: [],
      rooms: [],
      boundWorldId: null,
      boundWorldName: '',
      boundRole: null,
      boundRoomId: null,
      boundRoomName: '',
      stats: null,
      conflicts: [],
      lastReport: null,
      progress: '',
      maps: [],
      calendars: [],
      calendarId: null,
      rosterSource: null,
      online: typeof navigator === 'undefined' ? true : navigator.onLine,
    };
    if (apiKey) {
      this.auth = new DelveAuthClient({ apiKey, store: this.store });
      this.fs = new FirestoreRestClient({
        projectId: DELVE_FIREBASE_PROJECT_ID,
        getIdToken: (f) => this.auth!.getIdToken(f),
      });
      this.repo = new DelveRepository(this.fs, () => this.auth!.currentUser?.uid ?? null);
      this.auth.onChange((u) => {
        this.state.user = u;
        this.emit();
      });
    } else {
      this.auth = null;
      this.fs = null;
      this.repo = null;
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
    }
  }

  private readonly onOnline = (): void => this.setOnline(true);
  private readonly onOffline = (): void => this.setOnline(false);

  /** Stops timers and polling (app unmount / HMR); the saved world/room binding is kept for the next start. */
  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
    }
    this.music?.stop();
    this.music = null;
    this.engine?.stop();
    this.engineOff?.();
    this.engine = null;
    this.engineOff = null;
    for (const url of this.imageUrls.values()) URL.revokeObjectURL(url);
    this.imageUrls.clear();
    this.listeners.clear();
  }

  onChange(cb: (s: DelveClientState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  snapshot(): DelveClientState {
    return { ...this.state };
  }

  /** Object URL of a cached Delve gallery image (journal pictures, portraits). */
  imageUrl(imageId: string): string | null {
    return this.imageUrls.get(imageId) ?? null;
  }

  imageUrlMap(): Record<string, string> {
    return Object.fromEntries(this.imageUrls);
  }

  /** Resolves `delve-image:<id>` references to object URLs once their assets are cached. */
  async warmImages(htmlOrIds: Array<string | null | undefined>): Promise<boolean> {
    const engine = this.engine;
    if (!engine) return false;
    const ids = new Set<string>();
    for (const v of htmlOrIds) {
      if (!v) continue;
      if (v.startsWith('delve-image:')) ids.add(v.slice('delve-image:'.length));
      else for (const id of delveImageIds(v)) ids.add(id);
    }
    let added = false;
    for (const id of ids) {
      if (this.imageUrls.has(id)) continue;
      const hash = engine.getImageAssetHash(id);
      if (!hash) continue;
      const asset = await this.host.storage.getAsset(hash);
      if (!asset) continue;
      const copy = new Uint8Array(asset.data.byteLength);
      copy.set(asset.data);
      this.imageUrls.set(
        id,
        URL.createObjectURL(new Blob([copy.buffer], { type: asset.meta.mimeType })),
      );
      added = true;
    }
    return added;
  }

  imageAssetHash(imageId: string): string | null {
    return this.engine?.getImageAssetHash(imageId) ?? null;
  }

  // ---------------------------------------------------------------------------
  // Auth
  // ---------------------------------------------------------------------------
  async init(): Promise<void> {
    if (!this.auth) return;
    await this.run(async () => {
      const user = await this.auth!.restoreSession();
      this.state.user = user;
      if (!user) return;
      await this.refreshLists();
      const raw = this.store.get(BINDING_KEY);
      const binding = raw ? (JSON.parse(raw) as { worldId?: string; roomId?: string }) : {};
      if (binding.worldId) await this.bindWorld(binding.worldId);
      if (binding.roomId) await this.bindRoom(binding.roomId);
    });
  }

  async signInWithEmail(email: string, password: string): Promise<void> {
    if (!this.auth) return;
    await this.run(async () => {
      await this.auth!.signInWithEmail(email, password);
      await this.refreshLists();
      this.state.info = 'Вход в Delve выполнен.';
    });
  }

  async sendPasswordReset(email: string): Promise<void> {
    if (!this.auth) return;
    await this.run(async () => {
      await this.auth!.sendPasswordReset(email);
      this.state.info = 'Письмо для сброса пароля отправлено.';
    });
  }

  /** Starts loading the Google sign-in SDK chunk while the sign-in screen is open. */
  preloadGoogle(): void {
    if (this.auth && !this.state.user) preloadGoogleSignIn();
  }

  /**
   * Google sign-in in a Firebase popup (`googleSignIn.ts`); the REST client then owns the session. The page's
   * origin must be an authorized domain of the Firebase project (localhost is by default).
   */
  async signInWithGoogle(): Promise<void> {
    if (!this.auth || !this.apiKey) return;
    const apiKey = this.apiKey;
    await this.run(async () => {
      const g = await signInWithGooglePopup(apiKey);
      await this.auth!.signInWithRefreshToken(g.refreshToken, {
        email: g.email,
        displayName: g.displayName,
        photoUrl: g.photoUrl,
        providerId: 'google.com',
      });
      await this.refreshLists();
      this.state.info = 'Вход через Google выполнен.';
    });
  }

  async signInWithConnectionKey(key: string): Promise<void> {
    if (!this.auth) return;
    await this.run(async () => {
      const res = await this.auth!.signInWithConnectionKey(key);
      await this.refreshLists();
      await this.bindWorld(res.worldId);
    });
  }

  async signOut(): Promise<void> {
    this.unbindRoom();
    this.unbindWorld();
    await this.auth?.signOut();
    this.state.worlds = [];
    this.state.campaigns = [];
    this.state.rooms = [];
    this.emit();
  }

  async refreshLists(): Promise<void> {
    if (!this.repo || !this.auth?.currentUser) return;
    const [worlds, campaigns, rooms] = await Promise.all([
      this.repo.listMyWorlds(),
      this.repo.listMyCampaigns().catch(() => []),
      this.repo.listMyRooms().catch(() => []),
    ]);
    this.state.worlds = worlds;
    this.state.campaigns = campaigns;
    this.state.rooms = rooms;
    this.emit();
  }

  // ---------------------------------------------------------------------------
  // World sync
  // ---------------------------------------------------------------------------
  async bindWorld(worldId: string): Promise<void> {
    if (!this.repo) return;
    this.unbindWorld();
    const summary = this.state.worlds.find((w) => w.id === worldId);
    const eco = this.host.profile() === 'eco';
    const engine = new DelveSyncEngine({
      repo: this.repo,
      storage: this.host.storage,
      worldId: this.host.worldId,
      delveWorldId: worldId,
      siteUrl: DELVE_SITE_URL,
      actorMapper: this.host.actorMapper(),
      conflictPolicy: 'ask',
      pullIntervalMs: eco ? 120_000 : 60_000,
      maxImagesPerPass: eco ? 4 : 8,
      authorName: `${this.state.user?.displayName || 'Мастер'} (Delve Tabletop Hub)`,
    });
    this.engine = engine;
    this.engineOff = engine.onEvent((e) => this.onEngineEvent(e));
    this.state.boundWorldId = worldId;
    this.state.boundWorldName = summary?.name ?? worldId;
    this.state.boundRole = summary?.role ?? null;
    this.saveBinding();
    this.emit();
    await this.host.flushWorkspace();
    await engine.start();
    this.refreshEngineState();
    // Keep the seated players fresh (names, characters) — a couple of reads per bind.
    const roster = engine.rosterSource;
    if (roster) await engine.syncRoster(roster).catch(() => undefined);
    this.refreshEngineState();
  }

  /** Seats the players of a Delve game (or every world member) at the VTT table. */
  async setRoster(source: string | null): Promise<void> {
    const engine = this.engine;
    if (!engine || !source) return;
    await this.run(async () => {
      const report = await engine.syncRoster(
        source === 'world' ? { world: true } : { campaignId: source },
      );
      this.state.info = `Состав стола: ${report.players} игрок(ов), новых ${report.created}, обновлено ${report.updated}.`;
      this.refreshEngineState();
    });
  }

  /** Delve account the VTT is signed in with (`null` when signed out). */
  get delveUid(): string | null {
    return this.state.user?.uid ?? null;
  }

  /** Player side: answers the host's challenge by writing it into our own member record of its world. */
  async proveVttIdentity(delveWorldId: string, nonce: string): Promise<void> {
    if (!this.repo || !this.state.user) throw new Error('Не выполнен вход в Delve.');
    await this.repo.writeVttProof(delveWorldId, nonce);
  }

  /** Host side: verifies joining players against the bound Delve world (masters only, they may read members). */
  identityVerifier(): {
    delveWorldId: string;
    verify(uid: string, nonce: string): Promise<boolean>;
  } | null {
    const repo = this.repo;
    const wid = this.state.boundWorldId;
    if (!repo || !wid || !isDelveMasterRole(this.state.boundRole as never)) return null;
    return { delveWorldId: wid, verify: (uid, nonce) => repo.checkVttProof(wid, uid, nonce) };
  }

  unbindWorld(): void {
    this.engine?.stop();
    this.engineOff?.();
    this.engine = null;
    this.engineOff = null;
    this.state.boundWorldId = null;
    this.state.boundWorldName = '';
    this.state.boundRole = null;
    this.state.stats = null;
    this.state.conflicts = [];
    this.state.maps = [];
    this.state.calendars = [];
    for (const url of this.imageUrls.values()) URL.revokeObjectURL(url);
    this.imageUrls.clear();
    this.saveBinding();
    this.emit();
  }

  get isMaster(): boolean {
    return isDelveMasterRole(this.state.boundRole as never);
  }

  async syncNow(full = false): Promise<void> {
    const engine = this.engine;
    if (!engine) return;
    await this.run(async () => {
      await this.host.flushWorkspace();
      await engine.syncNow({ full });
    });
  }

  /** A VTT document changed: pushed to Delve after the 2 s debounce. */
  async notifyLocalChange(
    collection: 'JournalEntry' | 'Actor' | 'Scene' | 'World',
    id: string,
  ): Promise<void> {
    if (!this.engine) return;
    await this.host.flushWorkspace();
    this.engine.notifyLocalChange(collection, id);
  }

  async resolveConflict(key: string, resolution: ConflictResolution): Promise<void> {
    const engine = this.engine;
    if (!engine) return;
    await this.run(async () => {
      await engine.resolveConflict(key, resolution);
      await engine.syncNow();
    });
  }

  async importMap(mapId: string): Promise<string | null> {
    const engine = this.engine;
    if (!engine) return null;
    let sceneId: string | null = null;
    await this.run(async () => {
      sceneId = await engine.importMap(mapId);
      await engine.syncNow();
      this.state.info = 'Карта Delve импортирована как сцена.';
    });
    return sceneId;
  }

  async bindCalendar(calendarId: string | null): Promise<void> {
    const engine = this.engine;
    if (!engine) return;
    await this.run(async () => {
      await this.host.flushWorkspace();
      await engine.bindCalendar(calendarId);
      this.state.info = calendarId
        ? 'Календарь Delve связан с игровым временем.'
        : 'Календарь отвязан.';
    });
  }

  async publishJournal(localId: string): Promise<void> {
    const engine = this.engine;
    if (!engine) return;
    await this.run(async () => {
      await this.host.flushWorkspace();
      await engine.publishJournal(localId);
      this.state.info = 'Журнал опубликован в вики Delve.';
    });
  }

  /** Session summary → the game's journal on Delve (`campaigns/{cid}/sessions`). */
  async exportSession(campaignId: string, title: string, html: string): Promise<void> {
    if (!this.repo) return;
    await this.run(async () => {
      const sessions = await this.repo!.listCampaignSessions(campaignId);
      const number = sessions.reduce((m, s) => Math.max(m, s.number), 0) + 1;
      await this.repo!.createCampaignSession(campaignId, {
        number,
        title,
        html,
        date: Date.now(),
        status: 'done',
      });
      this.state.info = `Сессия №${number} добавлена в журнал игры на Delve.`;
    });
  }

  // ---------------------------------------------------------------------------
  // Music room
  // ---------------------------------------------------------------------------
  async bindRoom(roomId: string): Promise<void> {
    if (!this.repo) return;
    this.unbindRoom();
    const bridge = new DelveMusicRoomBridge({
      repo: this.repo,
      roomId,
      target: this.host.musicTarget,
      profile: this.host.profile(),
      isForeground: () => typeof document === 'undefined' || document.visibilityState === 'visible',
      onError: (err) => {
        this.state.error = humanize(err);
        this.emit();
      },
    });
    this.music = bridge;
    await this.run(async () => {
      await bridge.start();
      this.state.boundRoomId = roomId;
      this.state.boundRoomName = bridge.roomName;
      this.saveBinding();
    });
  }

  unbindRoom(): void {
    this.music?.stop();
    this.music = null;
    this.state.boundRoomId = null;
    this.state.boundRoomName = '';
    this.saveBinding();
    this.emit();
  }

  get musicBridge(): DelveMusicRoomBridge | null {
    return this.music;
  }

  // ---------------------------------------------------------------------------
  private onEngineEvent(e: DelveSyncEvent): void {
    if (e.type === 'changed') {
      this.host.onDocumentsChanged(e.collections);
    } else if (e.type === 'progress') {
      this.state.progress = e.message;
    } else if (e.type === 'pass') {
      this.state.lastReport = e.report;
      this.state.progress = '';
    } else if (e.type === 'status' && e.error) {
      this.state.error = e.error;
    }
    this.refreshEngineState();
  }

  private refreshEngineState(): void {
    const engine = this.engine;
    if (!engine) return;
    this.state.stats = engine.getStats();
    this.state.conflicts = engine.getConflicts();
    this.state.maps = engine.listRemote('map');
    this.state.calendars = engine.listRemote('calendar');
    this.state.calendarId = engine.calendarId;
    const roster = engine.rosterSource;
    this.state.rosterSource = !roster ? null : 'world' in roster ? 'world' : roster.campaignId;
    this.emit();
  }

  private setOnline(online: boolean): void {
    this.state.online = online;
    this.engine?.setOnline(online);
    this.emit();
  }

  private saveBinding(): void {
    this.store.set(
      BINDING_KEY,
      JSON.stringify({ worldId: this.state.boundWorldId, roomId: this.state.boundRoomId }),
    );
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.state.busy = true;
    this.state.error = '';
    this.state.info = '';
    this.emit();
    try {
      await fn();
    } catch (err) {
      this.state.error = humanize(err);
    } finally {
      this.state.busy = false;
      this.refreshEngineState();
      this.emit();
    }
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const cb of this.listeners) cb(snap);
  }
}
