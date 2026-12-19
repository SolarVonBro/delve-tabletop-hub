import { DelveSyncError, isDelveSyncError } from '../errors.js';
import { base64ToBytes } from '../firestore/codec.js';
import type {
  FirestoreDoc,
  FirestoreRestClient,
  FirestoreWrite,
  QueryFilter,
} from '../firestore/restClient.js';
import { delveExcerpt, delveMentionIds, hasDelveSecretBlocks, stripDelveSecrets } from './html.js';
import {
  normalizeBody,
  normalizeCampaign,
  normalizeCampaignSession,
  normalizeEntity,
  normalizeImageMeta,
  normalizeMapLayer,
  normalizeMapMarker,
  normalizeParticipant,
  normalizeRole,
  normalizeRoom,
  normalizeRoomPlaylist,
  normalizeRoomTrack,
  normalizeSecrets,
  normalizeWorld,
  normalizeWorldMember,
} from './normalize.js';
import {
  isDelveMasterRole,
  type DelveAccess,
  type DelveAttribute,
  type DelveBody,
  type DelveCalendarDate,
  type DelveCampaign,
  type DelveCampaignParticipant,
  type DelveCampaignSession,
  type DelveEntity,
  type DelveImageMeta,
  type DelveMapLayer,
  type DelveMapMarker,
  type DelveRoom,
  type DelveRoomPlaylist,
  type DelveRoomTrack,
  type DelveSecrets,
  type DelveVisibility,
  type DelveWorld,
  type DelveWorldMember,
  type DelveWorldSummary,
} from './types.js';

/** A record together with its Firestore `updateTime` (used as an optimistic-concurrency precondition). */
export interface Versioned<T> {
  readonly value: T;
  readonly updateTime: string | null;
}

export interface ArticleText {
  readonly body: DelveBody | null;
  readonly secrets: DelveSecrets | null;
}

export interface SaveArticleInput {
  readonly entity: DelveEntity;
  /** `updateTime` of the entity doc as last read; the commit fails with `conflict` if it changed since. */
  readonly entityUpdateTime: string | null;
  /** Full TipTap HTML including `<div data-secret>` blocks (masters) or the readable HTML (players). */
  readonly fullHtml: string;
  readonly gmNotes?: string;
  /** Private attributes kept in `secrets/{eid}` — preserved as they were read. */
  readonly privateAttributes?: readonly DelveAttribute[];
  readonly name?: string;
  /** Adds a `revisions` snapshot (the site does it at most every 10 minutes per article). */
  readonly createRevision?: boolean;
  readonly authorName?: string;
}

export interface CreateArticleInput {
  readonly type: string;
  readonly name: string;
  readonly fullHtml: string;
  readonly gmNotes?: string;
  readonly visibility: DelveVisibility;
  readonly allowedUids?: readonly string[];
  readonly kind?: string;
}

export interface MarkerPatch {
  name?: string;
  lat?: number;
  lng?: number;
  colour?: string;
  icon?: string;
}

const now = (): number => Date.now();

function chunked<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Typed access to the Delve Platform Firestore data, writing records exactly like the Delve site does
 * (same fields, batch composition and `firestore.rules` expectations), so both sides stay interchangeable.
 */
export class DelveRepository {
  constructor(
    readonly fs: FirestoreRestClient,
    private readonly currentUid: () => string | null,
  ) {}

  private uid(): string {
    const uid = this.currentUid();
    if (!uid)
      throw new DelveSyncError('unauthenticated', 'Войдите в Delve, чтобы синхронизировать мир.');
    return uid;
  }

  // ---------------------------------------------------------------------------
  // Launcher lists: my worlds, games and music rooms
  // ---------------------------------------------------------------------------
  async listMyWorlds(): Promise<DelveWorldSummary[]> {
    const uid = this.uid();
    const memberships = await this.fs.runQuery('', {
      collectionId: 'members',
      allDescendants: true,
      where: [{ field: 'uid', op: 'EQUAL', value: uid }],
    });
    const roles = new Map<string, DelveWorldSummary['role']>();
    for (const m of memberships) {
      const seg = m.path.split('/');
      if (seg[0] !== 'worlds' || seg[2] !== 'members') continue;
      const role = normalizeRole(m.data.role);
      if (role) roles.set(seg[1]!, role);
    }
    if (roles.size === 0) return [];
    const { docs } = await this.fs.batchGet([...roles.keys()].map((wid) => `worlds/${wid}`));
    const out: DelveWorldSummary[] = [];
    for (const [wid, role] of roles) {
      const d = docs.get(`worlds/${wid}`);
      if (d) out.push({ ...normalizeWorld(wid, d.data), role });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  async listMyCampaigns(): Promise<DelveCampaign[]> {
    const uid = this.uid();
    const rows = await this.fs.runQuery('', {
      collectionId: 'campaigns',
      where: [{ field: 'memberUids', op: 'ARRAY_CONTAINS', value: uid }],
    });
    return rows
      .map((d) => normalizeCampaign(d.id, d.data))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async listMyRooms(): Promise<DelveRoom[]> {
    const uid = this.uid();
    const rows = await this.fs.runQuery('', {
      collectionId: 'rooms',
      where: [{ field: 'memberUids', op: 'ARRAY_CONTAINS', value: uid }],
    });
    return rows
      .map((d) => normalizeRoom(d.id, d.data))
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  }

  async getWorld(wid: string): Promise<Versioned<DelveWorld> | null> {
    const d = await this.fs.get(`worlds/${wid}`);
    return d ? { value: normalizeWorld(wid, d.data), updateTime: d.updateTime } : null;
  }

  /** Role of the signed-in user in the world (`null` = not a member). */
  async getAccess(wid: string): Promise<DelveAccess> {
    const uid = this.uid();
    let role: DelveAccess['role'] = null;
    try {
      const m = await this.fs.get(`worlds/${wid}/members/${uid}`);
      role = m ? normalizeRole(m.data.role) : null;
    } catch (err) {
      if (!isDelveSyncError(err, 'permission-denied')) throw err;
    }
    return { wid, uid, role };
  }

  /** Members of a world with the characters they play (any member may list them). */
  async listWorldMembers(wid: string): Promise<DelveWorldMember[]> {
    const rows = await this.fs.list(`worlds/${wid}/members`);
    return rows
      .map((d) => normalizeWorldMember(d.id, d.data))
      .filter((m): m is DelveWorldMember => m !== null);
  }

  // ---------------------------------------------------------------------------
  // Proof of a Delve identity for the VTT host (no token ever leaves the player)
  // ---------------------------------------------------------------------------
  /**
   * The joining player writes the host's one-time challenge into their own member record of the world.
   * `firestore.rules` let only the member themselves change it, so the host reading it back proves that the
   * peer controls that Delve account — without sending an ID token to the host.
   */
  async writeVttProof(wid: string, nonce: string): Promise<void> {
    const uid = this.uid();
    await this.fs.commit([
      {
        type: 'update',
        path: `worlds/${wid}/members/${uid}`,
        patch: { vttProof: { nonce, at: now() } },
        precondition: { exists: true },
      },
    ]);
  }

  /** Host side: `true` when `delveUid` answered this nonce recently (default: within 5 minutes). */
  async checkVttProof(
    wid: string,
    delveUid: string,
    nonce: string,
    maxAgeMs = 5 * 60_000,
  ): Promise<boolean> {
    if (!nonce || !delveUid) return false;
    const d = await this.fs.get(`worlds/${wid}/members/${delveUid}`);
    const proof = d?.data.vttProof as { nonce?: unknown; at?: unknown } | undefined;
    if (!proof || proof.nonce !== nonce) return false;
    const at = typeof proof.at === 'number' ? proof.at : 0;
    return Math.abs(now() - at) <= maxAgeMs;
  }

  // ---------------------------------------------------------------------------
  // Campaigns (games): participants and the session journal
  // ---------------------------------------------------------------------------
  async getCampaign(cid: string): Promise<DelveCampaign | null> {
    const d = await this.fs.get(`campaigns/${cid}`);
    return d ? normalizeCampaign(cid, d.data) : null;
  }

  async listCampaignParticipants(cid: string): Promise<DelveCampaignParticipant[]> {
    const rows = await this.fs.list(`campaigns/${cid}/participants`);
    return rows.map((d) => normalizeParticipant(d.id, d.data));
  }

  async listCampaignSessions(cid: string): Promise<DelveCampaignSession[]> {
    const rows = await this.fs.list(`campaigns/${cid}/sessions`);
    return rows
      .map((d) => normalizeCampaignSession(d.id, d.data))
      .sort((a, b) => a.number - b.number);
  }

  /** Exports a play-session summary into the game's journal on Delve (GMs / world masters only). */
  async createCampaignSession(
    cid: string,
    input: {
      number: number;
      title: string;
      html: string;
      date?: number | null;
      status?: 'planned' | 'done';
    },
  ): Promise<DelveCampaignSession> {
    const uid = this.uid();
    const id = this.fs.newDocumentId();
    const t = now();
    const data = {
      number: input.number,
      title: input.title,
      date: input.date ?? t,
      status: input.status ?? 'done',
      html: input.html,
      createdBy: uid,
      createdAt: t,
      updatedAt: t,
    };
    await this.fs.commit([
      {
        type: 'set',
        path: `campaigns/${cid}/sessions/${id}`,
        data,
        precondition: { exists: false },
      },
    ]);
    return normalizeCampaignSession(id, data);
  }

  // ---------------------------------------------------------------------------
  // Music rooms
  // ---------------------------------------------------------------------------
  async getRoom(rid: string): Promise<DelveRoom | null> {
    const d = await this.fs.get(`rooms/${rid}`);
    return d ? normalizeRoom(rid, d.data) : null;
  }

  async listRoomTracks(rid: string): Promise<DelveRoomTrack[]> {
    const rows = await this.fs.list(`rooms/${rid}/tracks`);
    return rows.map((d) => normalizeRoomTrack(d.id, d.data)).sort((a, b) => a.order - b.order);
  }

  async listRoomPlaylists(rid: string): Promise<DelveRoomPlaylist[]> {
    const rows = await this.fs.list(`rooms/${rid}/playlists`);
    return rows.map((d) => normalizeRoomPlaylist(d.id, d.data)).sort((a, b) => a.order - b.order);
  }

  /** Re-reads known tracks in one request; `readTime` is the server clock (for drift correction). */
  async readRoomTracks(
    rid: string,
    trackIds: readonly string[],
  ): Promise<{ tracks: DelveRoomTrack[]; serverTime: number | null }> {
    const { docs, readTime } = await this.fs.batchGet(
      trackIds.map((t) => `rooms/${rid}/tracks/${t}`),
    );
    const tracks: DelveRoomTrack[] = [];
    for (const d of docs.values()) if (d) tracks.push(normalizeRoomTrack(d.id, d.data));
    return {
      tracks: tracks.sort((a, b) => a.order - b.order),
      serverTime: readTime ? Date.parse(readTime) : null,
    };
  }

  /**
   * Playback control, written like the site's room controls: `at` = server time of the change and
   * `rev` incremented, so every listener (site or VTT) recomputes the same playhead.
   */
  async controlRoomTrack(
    rid: string,
    tid: string,
    patch: { playing?: boolean; position?: number; current?: string | null; volume?: number },
  ): Promise<number | null> {
    const uid = this.uid();
    const res = await this.fs.commit([
      {
        type: 'update',
        path: `rooms/${rid}/tracks/${tid}`,
        patch: { ...patch, updatedAt: now(), updatedBy: uid },
        serverTimestamps: ['at'],
        increments: { rev: 1 },
      },
    ]);
    return res.commitTime ? Date.parse(res.commitTime) : null;
  }

  // ---------------------------------------------------------------------------
  // Articles (entities + bodies + secrets)
  // ---------------------------------------------------------------------------
  /**
   * Articles changed after `since` (epoch ms; 0 = everything visible). Rules are not filters, so players
   * run one query per visibility branch, exactly like the site's `visibleQueries`.
   */
  async listEntitiesChangedSince(
    access: DelveAccess,
    since: number,
  ): Promise<Array<Versioned<DelveEntity>>> {
    const extra: QueryFilter[] =
      since > 0 ? [{ field: 'updatedAt', op: 'GREATER_THAN', value: since }] : [];
    const docs = await this.visibleQuery(access, 'entities', extra);
    return docs.map((d) => ({ value: normalizeEntity(d.id, d.data), updateTime: d.updateTime }));
  }

  async getEntities(
    wid: string,
    ids: readonly string[],
  ): Promise<Map<string, Versioned<DelveEntity> | null>> {
    const out = new Map<string, Versioned<DelveEntity> | null>();
    if (!ids.length) return out;
    const { docs } = await this.fs.batchGet(
      ids.map((id) => `worlds/${wid}/entities/${id}`),
      { deniedAsMissing: true },
    );
    for (const id of ids) {
      const d = docs.get(`worlds/${wid}/entities/${id}`);
      out.set(id, d ? { value: normalizeEntity(id, d.data), updateTime: d.updateTime } : null);
    }
    return out;
  }

  /** Readable bodies (+ master-only secrets for masters) of many articles in one round trip. */
  async getArticleTexts(
    access: DelveAccess,
    ids: readonly string[],
  ): Promise<Map<string, ArticleText>> {
    const out = new Map<string, ArticleText>();
    if (!ids.length) return out;
    const master = isDelveMasterRole(access.role);
    const paths: string[] = [];
    for (const id of ids) {
      paths.push(`worlds/${access.wid}/bodies/${id}`);
      if (master) paths.push(`worlds/${access.wid}/secrets/${id}`);
    }
    const { docs } = await this.fs.batchGet(paths, { deniedAsMissing: true });
    for (const id of ids) {
      const b = docs.get(`worlds/${access.wid}/bodies/${id}`);
      const s = master ? docs.get(`worlds/${access.wid}/secrets/${id}`) : null;
      out.set(id, {
        body: b ? normalizeBody(b.data) : null,
        secrets: s ? normalizeSecrets(s.data) : null,
      });
    }
    return out;
  }

  /** Saves the article text exactly like the site's `saveText` (bodies + secrets + entity + revision). */
  async saveArticle(
    access: DelveAccess,
    input: SaveArticleInput,
  ): Promise<{ entity: DelveEntity; updateTime: string | null }> {
    const uid = this.uid();
    const master = isDelveMasterRole(access.role);
    const e = input.entity;
    const w = access.wid;
    const fullHtml = master ? input.fullHtml : stripDelveSecrets(input.fullHtml);
    const readable = stripDelveSecrets(fullHtml);
    const privateAttributes = [...(input.privateAttributes ?? [])];
    const gmNotes = input.gmNotes ?? '';
    const needSecrets =
      master &&
      (hasDelveSecretBlocks(fullHtml) || privateAttributes.length > 0 || gmNotes.length > 0);
    const rev = (e.bodyRev ?? 0) + 1;
    const t = now();
    const writes: FirestoreWrite[] = [
      {
        type: 'set',
        path: `worlds/${w}/bodies/${e.id}`,
        data: {
          html: readable,
          rev,
          visibility: e.visibility,
          allowedUids: e.allowedUids,
          createdBy: e.createdBy,
          updatedAt: t,
          updatedBy: uid,
        },
      },
    ];
    if (needSecrets) {
      writes.push({
        type: 'set',
        path: `worlds/${w}/secrets/${e.id}`,
        data: {
          html: fullHtml,
          attributes: privateAttributes,
          gmNotes,
          rev,
          updatedAt: t,
          updatedBy: uid,
        },
      });
    } else if (e.hasSecrets && master) {
      writes.push({ type: 'delete', path: `worlds/${w}/secrets/${e.id}` });
    }
    const patch: Record<string, unknown> = {
      bodyRev: rev,
      excerpt: delveExcerpt(readable),
      mentions: delveMentionIds(readable),
      hasSecrets: needSecrets,
      updatedAt: t,
      updatedBy: uid,
    };
    const name = input.name?.trim();
    if (name && name !== e.name) patch.name = name;
    const entityWriteIndex = writes.length;
    writes.push({
      type: 'update',
      path: `worlds/${w}/entities/${e.id}`,
      patch,
      ...(input.entityUpdateTime ? { precondition: { updateTime: input.entityUpdateTime } } : {}),
    });
    if (input.createRevision) {
      const rid = this.fs.newDocumentId();
      writes.push({
        type: 'set',
        path: `worlds/${w}/revisions/${rid}`,
        data: {
          id: rid,
          entityId: e.id,
          postId: null,
          name: name || e.name,
          html: fullHtml,
          createdAt: t,
          createdBy: uid,
          createdByName: input.authorName ?? 'Delve Tabletop Hub',
        },
      });
    }
    const res = await this.fs.commit(writes);
    const next: DelveEntity = {
      ...e,
      ...(patch as Partial<DelveEntity>),
      name: name || e.name,
    };
    return { entity: next, updateTime: res.updateTimes[entityWriteIndex] ?? null };
  }

  /** Publishes a VTT journal as a new Delve article (like the site's `createEntity`). */
  async createArticle(
    access: DelveAccess,
    input: CreateArticleInput,
  ): Promise<{ entity: DelveEntity; updateTime: string | null }> {
    const uid = this.uid();
    const master = isDelveMasterRole(access.role);
    const id = this.fs.newDocumentId();
    const t = now();
    const fullHtml = master ? input.fullHtml : stripDelveSecrets(input.fullHtml);
    const readable = stripDelveSecrets(fullHtml);
    const gmNotes = master ? (input.gmNotes ?? '') : '';
    const secret = master && (hasDelveSecretBlocks(fullHtml) || gmNotes.length > 0);
    const visibility: DelveVisibility =
      !master && input.visibility === 'public' ? 'members' : input.visibility;
    const entity: DelveEntity = {
      id,
      type: input.type,
      name: input.name.trim() || 'Без названия',
      kind: input.kind ?? '',
      parentId: null,
      imageId: null,
      headerImageId: null,
      tagIds: [],
      aliases: [],
      fields: {},
      attributes: [],
      excerpt: delveExcerpt(readable),
      tooltip: '',
      mentions: delveMentionIds(readable),
      editorUids: [],
      hasSecrets: secret,
      bodyRev: fullHtml ? 1 : 0,
      isTemplate: false,
      deleted: false,
      visibility,
      allowedUids: [...(input.allowedUids ?? [])],
      createdBy: uid,
      createdAt: t,
      updatedAt: t,
      updatedBy: uid,
    };
    const writes: FirestoreWrite[] = [
      {
        type: 'set',
        path: `worlds/${access.wid}/entities/${id}`,
        data: { ...entity, links: [], backgroundImageId: null, deletedAt: null },
        precondition: { exists: false },
      },
      {
        type: 'set',
        path: `worlds/${access.wid}/bodies/${id}`,
        data: {
          html: readable,
          rev: entity.bodyRev,
          visibility,
          allowedUids: entity.allowedUids,
          createdBy: uid,
          updatedAt: t,
          updatedBy: uid,
        },
      },
    ];
    if (secret) {
      writes.push({
        type: 'set',
        path: `worlds/${access.wid}/secrets/${id}`,
        data: {
          html: fullHtml,
          attributes: [],
          gmNotes,
          rev: entity.bodyRev,
          updatedAt: t,
          updatedBy: uid,
        },
      });
    }
    const res = await this.fs.commit(writes);
    return { entity, updateTime: res.updateTimes[0] ?? null };
  }

  // ---------------------------------------------------------------------------
  // Maps: layers and markers
  // ---------------------------------------------------------------------------
  async listMapLayers(access: DelveAccess, mapId: string): Promise<DelveMapLayer[]> {
    const docs = await this.visibleQuery(access, 'mapLayers', [], {
      field: 'mapId',
      op: 'EQUAL',
      value: mapId,
    });
    return docs.map((d) => normalizeMapLayer(d.id, d.data)).sort((a, b) => a.order - b.order);
  }

  async listMapMarkers(
    access: DelveAccess,
    mapId: string,
  ): Promise<Array<Versioned<DelveMapMarker>>> {
    const docs = await this.visibleQuery(access, 'mapMarkers', [], {
      field: 'mapId',
      op: 'EQUAL',
      value: mapId,
    });
    return docs.map((d) => ({ value: normalizeMapMarker(d.id, d.data), updateTime: d.updateTime }));
  }

  async updateMapMarker(
    access: DelveAccess,
    markerId: string,
    patch: MarkerPatch,
    updateTime: string | null,
  ): Promise<string | null> {
    const uid = this.uid();
    const res = await this.fs.commit([
      {
        type: 'update',
        path: `worlds/${access.wid}/mapMarkers/${markerId}`,
        patch: { ...patch, updatedAt: now(), updatedBy: uid },
        ...(updateTime ? { precondition: { updateTime } } : {}),
      },
    ]);
    return res.updateTimes[0] ?? null;
  }

  async createMapMarker(
    access: DelveAccess,
    input: {
      mapId: string;
      name: string;
      lat: number;
      lng: number;
      colour?: string;
      icon?: string;
      entityId?: string | null;
      visibility?: DelveVisibility;
    },
  ): Promise<Versioned<DelveMapMarker>> {
    const uid = this.uid();
    const id = this.fs.newDocumentId();
    const t = now();
    const data = {
      mapId: input.mapId,
      groupId: null,
      entityId: input.entityId ?? null,
      name: input.name,
      lat: input.lat,
      lng: input.lng,
      shape: 'marker',
      icon: input.icon ?? 'map-pin',
      colour: input.colour ?? '#c9a227',
      fontColour: '#ffffff',
      opacity: 1,
      size: 32,
      radius: 0,
      points: [],
      html: '',
      isDraggable: false,
      visibility: input.visibility ?? 'members',
      allowedUids: [],
      createdBy: uid,
      createdAt: t,
      updatedAt: t,
      updatedBy: uid,
    };
    const res = await this.fs.commit([
      {
        type: 'set',
        path: `worlds/${access.wid}/mapMarkers/${id}`,
        data,
        precondition: { exists: false },
      },
    ]);
    return { value: normalizeMapMarker(id, data), updateTime: res.updateTimes[0] ?? null };
  }

  async deleteMapMarker(access: DelveAccess, markerId: string): Promise<void> {
    await this.fs.commit([{ type: 'delete', path: `worlds/${access.wid}/mapMarkers/${markerId}` }]);
  }

  // ---------------------------------------------------------------------------
  // Calendar
  // ---------------------------------------------------------------------------
  /** Moves the calendar's current date (only `fields.calendar.current` is touched). */
  async setCalendarCurrent(
    access: DelveAccess,
    calendarId: string,
    date: DelveCalendarDate,
    updateTime: string | null,
  ): Promise<string | null> {
    const uid = this.uid();
    const res = await this.fs.commit([
      {
        type: 'update',
        path: `worlds/${access.wid}/entities/${calendarId}`,
        patch: {
          'fields.calendar.current': { year: date.year, month: date.month, day: date.day },
          updatedAt: now(),
          updatedBy: uid,
        },
        ...(updateTime ? { precondition: { updateTime } } : {}),
      },
    ]);
    return res.updateTimes[0] ?? null;
  }

  // ---------------------------------------------------------------------------
  // PF2e NPC Studio (admin-only in firestore.rules)
  // ---------------------------------------------------------------------------
  /** `null` when the user may not read the NPC Studio (regular masters and players). */
  async listPf2eNpcsChangedSince(
    wid: string,
    since: number,
  ): Promise<Array<Versioned<Record<string, unknown> & { id: string }>> | null> {
    try {
      const docs =
        since > 0
          ? await this.fs.runQuery(`worlds/${wid}`, {
              collectionId: 'pf2eNpcs',
              where: [{ field: 'updatedAt', op: 'GREATER_THAN', value: since }],
            })
          : await this.fs.list(`worlds/${wid}/pf2eNpcs`);
      return docs.map((d) => ({ value: { ...d.data, id: d.id }, updateTime: d.updateTime }));
    } catch (err) {
      if (isDelveSyncError(err, 'permission-denied')) return null;
      throw err;
    }
  }

  async updatePf2eNpc(
    wid: string,
    id: string,
    patch: Record<string, unknown>,
    updateTime: string | null,
  ): Promise<string | null> {
    const uid = this.uid();
    const res = await this.fs.commit([
      {
        type: 'update',
        path: `worlds/${wid}/pf2eNpcs/${id}`,
        patch: { ...patch, updatedAt: now(), updatedBy: uid },
        ...(updateTime ? { precondition: { updateTime } } : {}),
      },
    ]);
    return res.updateTimes[0] ?? null;
  }

  // ---------------------------------------------------------------------------
  // Images (gallery metadata + ≤ 900 KB chunks; the Spark plan has no Cloud Storage)
  // ---------------------------------------------------------------------------
  async getImageMetas(wid: string, ids: readonly string[]): Promise<Map<string, DelveImageMeta>> {
    const out = new Map<string, DelveImageMeta>();
    for (const part of chunked([...new Set(ids)], 100)) {
      const { docs } = await this.fs.batchGet(
        part.map((id) => `worlds/${wid}/images/${id}`),
        { deniedAsMissing: true },
      );
      for (const id of part) {
        const d = docs.get(`worlds/${wid}/images/${id}`);
        if (d && d.data.deleted !== true) out.set(id, normalizeImageMeta(id, d.data));
      }
    }
    return out;
  }

  async downloadImage(wid: string, meta: DelveImageMeta): Promise<Uint8Array> {
    const paths = Array.from(
      { length: meta.chunkCount },
      (_, i) => `worlds/${wid}/imageChunks/${meta.id}_${i}`,
    );
    const { docs } = await this.fs.batchGet(paths);
    const parts: Uint8Array[] = [];
    let total = 0;
    for (const p of paths) {
      const raw = docs.get(p)?.data.data;
      const bytes =
        raw instanceof Uint8Array ? raw : typeof raw === 'string' ? base64ToBytes(raw) : null;
      if (!bytes) throw new DelveSyncError('not-found', `Не хватает части изображения ${meta.id}`);
      parts.push(bytes);
      total += bytes.length;
    }
    const merged = new Uint8Array(total);
    let off = 0;
    for (const part of parts) {
      merged.set(part, off);
      off += part.length;
    }
    return merged;
  }

  // ---------------------------------------------------------------------------
  // helpers
  // ---------------------------------------------------------------------------
  private async visibleQuery(
    access: DelveAccess,
    collectionId: string,
    extra: QueryFilter[],
    scope?: QueryFilter,
  ): Promise<FirestoreDoc[]> {
    const parent = `worlds/${access.wid}`;
    const base = scope ? [scope] : [];
    if (isDelveMasterRole(access.role)) {
      if (!scope && extra.length === 0) return this.fs.list(`${parent}/${collectionId}`);
      return this.fs.runQuery(parent, { collectionId, where: [...base, ...extra] });
    }
    const branches: QueryFilter[][] = access.role
      ? [
          [{ field: 'visibility', op: 'IN', value: ['public', 'members'] }],
          [{ field: 'allowedUids', op: 'ARRAY_CONTAINS', value: access.uid }],
          [{ field: 'createdBy', op: 'EQUAL', value: access.uid }],
        ]
      : [[{ field: 'visibility', op: 'EQUAL', value: 'public' }]];
    const results = await Promise.all(
      branches.map((b) =>
        this.fs.runQuery(parent, { collectionId, where: [...base, ...b, ...extra] }),
      ),
    );
    const merged = new Map<string, FirestoreDoc>();
    for (const list of results) for (const d of list) merged.set(d.id, d);
    return [...merged.values()];
  }
}
