/**
 * End-to-end check of Delve sync against the real Firebase stack: the Firestore + Auth emulators running the
 * Delve site's own `firestore.rules` (the rules are the contract — "rules are not filters", every query and
 * write must be provable by them).
 *
 * Opt-in (it wipes the emulator's `demo-dezremon` data): start the emulators from the Delve site repo
 *   cd ../dezremon-wiki && npx firebase emulators:start --only firestore,auth --project demo-dezremon
 * then run `npm run test:delve-emulator` here. `DELVE_RULES_PATH` overrides the rules file location.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DelveMusicRoomController,
  MemoryStorageAdapter,
  USER_ROLES,
  createDocument,
  filterDocumentForUser,
  type JournalEntryDocument,
  type SceneDocument,
} from '@delve/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { DelveAuthClient } from '../auth/authClient.js';
import { defaultDelveCalendar } from '../delve/calendar.js';
import { stripDelveSecrets } from '../delve/html.js';
import { DelveRepository } from '../delve/repository.js';
import { FirestoreRestClient } from '../firestore/restClient.js';
import { primaryJournalPage } from '../mapping/journals.js';
import { DelveMusicRoomBridge } from '../music/musicRoomBridge.js';
import { DelveSyncEngine } from '../sync/engine.js';
import { linkKey } from '../sync/state.js';

const ENABLED = process.env.DELVE_EMULATOR === '1';
const HOST = process.env.DELVE_EMULATOR_HOST ?? '127.0.0.1';
const FS_URL = `http://${HOST}:${process.env.DELVE_FIRESTORE_PORT ?? '8080'}`;
const AUTH_URL = `http://${HOST}:${process.env.DELVE_AUTH_PORT ?? '9099'}`;
const PROJECT = 'demo-dezremon';
const RULES_PATH =
  process.env.DELVE_RULES_PATH ??
  fileURLToPath(new URL('../../../../../dezremon-wiki/firestore.rules', import.meta.url));

const W = 'e2eworld1';
const VTT = 'vtt-world';
const T0 = Date.now() - 3600_000;

async function emu(method: string, url: string, body?: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function signUp(email: string, password: string, displayName: string): Promise<string> {
  const r = (await emu(
    'POST',
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`,
    { email, password, displayName, returnSecureToken: true },
  )) as { localId: string };
  return r.localId;
}

/** Admin client (emulator `owner` bypass) — plays the Delve site / Firebase console. */
const admin = new FirestoreRestClient({
  projectId: PROJECT,
  baseUrl: FS_URL,
  getIdToken: async () => 'owner',
});

async function put(path: string, data: Record<string, unknown>): Promise<void> {
  await admin.commit([{ type: 'set', path, data }]);
}

async function read(path: string): Promise<Record<string, unknown> | null> {
  return (await admin.get(path))?.data ?? null;
}

const vis = (visibility: string, createdBy: string, allowedUids: string[] = []) => ({
  visibility,
  allowedUids,
  createdBy,
});

/** An article exactly as the site's saveText writes it: entity + readable body (+ master secrets). */
async function seedArticle(
  id: string,
  a: {
    type: string;
    name: string;
    html: string;
    createdBy: string;
    visibility?: string;
    allowedUids?: string[];
    gmNotes?: string;
    imageId?: string | null;
    fields?: Record<string, unknown>;
  },
): Promise<void> {
  const v = vis(a.visibility ?? 'members', a.createdBy, a.allowedUids);
  const hasSecrets = a.html.includes('data-secret') || Boolean(a.gmNotes);
  await put(`worlds/${W}/entities/${id}`, {
    type: a.type,
    name: a.name,
    kind: '',
    parentId: null,
    imageId: a.imageId ?? null,
    tagIds: [],
    aliases: [],
    attributes: [],
    mentions: [],
    excerpt: '',
    fields: a.fields ?? {},
    isTemplate: false,
    deleted: false,
    bodyRev: 1,
    hasSecrets,
    editorUids: [],
    ...v,
    createdAt: T0,
    updatedAt: T0,
    updatedBy: a.createdBy,
  });
  await put(`worlds/${W}/bodies/${id}`, {
    html: stripDelveSecrets(a.html),
    rev: 1,
    ...v,
    updatedAt: T0,
  });
  if (hasSecrets)
    await put(`worlds/${W}/secrets/${id}`, {
      html: a.html,
      gmNotes: a.gmNotes ?? '',
      attributes: [],
      rev: 1,
      updatedAt: T0,
    });
}

async function seedImage(id: string, createdBy: string, visibility = 'members'): Promise<void> {
  const v = vis(visibility, createdBy);
  const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
  await put(`worlds/${W}/images/${id}`, {
    id,
    name: `${id}.webp`,
    mime: 'image/webp',
    width: 64,
    height: 32,
    size: bytes.length,
    chunkCount: 2,
    thumb: '',
    folder: '',
    deleted: false,
    ...v,
    createdAt: T0,
    updatedAt: T0,
    updatedBy: createdBy,
  });
  await put(`worlds/${W}/imageChunks/${id}_0`, {
    imageId: id,
    n: 0,
    data: bytes.subarray(0, 4),
    ...v,
    updatedAt: T0,
  });
  await put(`worlds/${W}/imageChunks/${id}_1`, {
    imageId: id,
    n: 1,
    data: bytes.subarray(4),
    ...v,
    updatedAt: T0,
  });
}

interface Uids {
  gm: string;
  alice: string;
  bob: string;
}

async function seedDelve(): Promise<Uids> {
  await emu('PUT', `${FS_URL}/emulator/v1/projects/${PROJECT}:securityRules`, {
    rules: { files: [{ name: 'firestore.rules', content: readFileSync(RULES_PATH, 'utf8') }] },
  });
  await emu('DELETE', `${FS_URL}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`);
  await emu('DELETE', `${AUTH_URL}/emulator/v1/projects/${PROJECT}/accounts`);
  const gm = await signUp('e2e-gm@example.com', 'pw-gm-123', 'Мастер');
  const alice = await signUp('e2e-alice@example.com', 'pw-alice-123', 'Алиса');
  const bob = await signUp('e2e-bob@example.com', 'pw-bob-123', 'Боб');

  await put(`worlds/${W}`, {
    name: 'E2E Голарион',
    description: '',
    ownerId: gm,
    isPublic: false,
    imageId: null,
    headerImageId: null,
    aclVersion: 0,
    settings: {
      disabledTypes: [],
      customTypes: [],
      playerCreateTypes: ['journal', 'note'],
      playersCanPost: true,
      defaultVisibility: 'members',
      dashboardPins: [],
      mainCalendarId: 'cal',
      accent: null,
    },
    createdAt: T0,
    updatedAt: T0,
  });
  for (const [uid, role, name] of [
    [gm, 'owner', 'Мастер'],
    [alice, 'player', 'Алиса'],
    [bob, 'player', 'Боб'],
  ] as const)
    await put(`worlds/${W}/members/${uid}`, {
      uid,
      role,
      displayName: name,
      email: '',
      photoURL: null,
      joinedAt: T0,
    });

  await seedArticle('hero', {
    type: 'character',
    name: 'Ориан',
    html: '<p>Паладин.</p><div data-secret="" class="secret-block"><p>Тайный сын короля.</p></div>',
    createdBy: gm,
    imageId: 'img1',
  });
  await seedArticle('city', {
    type: 'location',
    name: 'Абсалом',
    html: '<p>Город у моря.</p><p>Здесь живёт <a class="mention" data-entity-id="hero">Ориан</a>.</p><div data-secret="" class="secret-block"><p>Культ под мостом.</p></div><p>Ярмарка.</p>',
    gmNotes: 'Мост заминирован',
    createdBy: gm,
  });
  await seedArticle('plot', {
    type: 'note',
    name: 'Сюжет кампании',
    html: '<p>Только для мастера.</p>',
    visibility: 'master',
    createdBy: gm,
  });
  await seedArticle('gift', {
    type: 'note',
    name: 'Письмо Алисе',
    // A gallery picture uploaded as master-only inside an article the player can read.
    html: '<p>Лично для Алисы.</p><p><img data-image-id="secretimg" alt="тайна"></p>',
    visibility: 'custom',
    allowedUids: [alice],
    createdBy: gm,
  });
  await seedArticle('diary', {
    type: 'journal',
    name: 'Дневник Алисы',
    html: '<p>День первый.</p>',
    createdBy: alice,
  });
  await seedArticle('cal', {
    type: 'calendar',
    name: 'Календарь Голариона',
    html: '',
    createdBy: gm,
    fields: { calendar: { ...defaultDelveCalendar(), current: { year: 4725, month: 1, day: 10 } } },
  });
  await seedArticle('map1', {
    type: 'map',
    name: 'Карта Абсалома',
    html: '',
    createdBy: gm,
    fields: { mapImageId: 'mapimg', mapWidth: 2000, mapHeight: 1000 },
  });
  await seedImage('img1', gm);
  await seedImage('mapimg', gm);
  await seedImage('secretimg', gm, 'master');

  await put(`worlds/${W}/mapLayers/l1`, {
    mapId: 'map1',
    name: 'Ночь',
    imageId: 'mapimg',
    kind: 'overlay',
    opacity: 0.5,
    order: 1,
    ...vis('members', gm),
    createdAt: T0,
    updatedAt: T0,
  });
  const marker = (name: string, lat: number, lng: number, visibility: string) => ({
    mapId: 'map1',
    groupId: null,
    entityId: null,
    name,
    lat,
    lng,
    shape: 'marker',
    icon: 'map-pin',
    colour: '#c9a227',
    points: [],
    ...vis(visibility, gm),
    createdAt: T0,
    updatedAt: T0,
    updatedBy: gm,
  });
  await put(`worlds/${W}/mapMarkers/m1`, marker('Таверна', 250, 500, 'members'));
  await put(`worlds/${W}/mapMarkers/m2`, marker('Логово', 900, 100, 'master'));

  await put(`worlds/${W}/pf2eNpcs/n1`, { name: 'Гоблин', level: -1, updatedAt: T0 });

  await put('campaigns/c1', {
    name: 'Пепел Абсалома',
    worldId: W,
    worldName: 'E2E Голарион',
    ownerId: gm,
    gmUids: [gm],
    memberUids: [gm, alice],
    characters: { [alice]: ['hero'] },
    roomId: 'r1',
    status: 'active',
    isListed: false,
    createdAt: T0,
    updatedAt: T0,
  });
  await put(`campaigns/c1/participants/${gm}`, { uid: gm, role: 'gm', displayName: 'Мастер' });
  await put(`campaigns/c1/participants/${alice}`, {
    uid: alice,
    role: 'player',
    displayName: 'Алиса',
  });

  await put('rooms/r1', {
    name: 'Пепел Абсалома',
    ownerId: gm,
    hostUids: [],
    memberUids: [gm, alice],
    campaignId: 'c1',
    access: 'campaign',
    controlMode: 'hosts',
    createdAt: T0,
    lastActiveAt: T0,
  });
  await put('rooms/r1/tracks/main', {
    name: 'Музыка',
    kind: 'main',
    order: 0,
    queue: [],
    current: 'p1',
    playlistId: 'main',
    playing: true,
    position: 0,
    at: new Date(Date.now() - 10_000),
    volume: 80,
    loop: 'all',
    rev: 1,
    updatedAt: T0,
  });
  await put('rooms/r1/playlists/main', {
    name: 'Основной',
    items: [
      { id: 'p1', videoId: 'yt-p1', title: 'Лютня', duration: 180 },
      { id: 'p2', videoId: 'yt-p2', title: 'Битва', duration: 240 },
    ],
    updatedAt: T0,
  });
  return { gm, alice, bob };
}

async function connect(email: string, password: string) {
  const auth = new DelveAuthClient({
    apiKey: 'demo-key',
    identityBaseUrl: `${AUTH_URL}/identitytoolkit.googleapis.com`,
    secureTokenBaseUrl: `${AUTH_URL}/securetoken.googleapis.com`,
  });
  await auth.signInWithEmail(email, password);
  const fs = new FirestoreRestClient({
    projectId: PROJECT,
    baseUrl: FS_URL,
    getIdToken: (force) => auth.getIdToken(force),
  });
  const repo = new DelveRepository(fs, () => auth.currentUser?.uid ?? null);
  const storage = new MemoryStorageAdapter();
  await storage.open();
  await storage.putDocument(
    VTT,
    'World',
    createDocument('World', { name: 'VTT', worldTime: 5 * 86_400 + 8 * 3600 }, { id: VTT }),
  );
  const errors: string[] = [];
  const engine = new DelveSyncEngine({
    repo,
    storage,
    worldId: VTT,
    delveWorldId: W,
    pullIntervalMs: 0,
    debounceMs: 0,
  });
  engine.onEvent((e) => {
    if (e.type === 'error') errors.push(String((e as { message?: string }).message ?? e.type));
  });
  return { auth, fs, repo, storage, engine, errors };
}

async function journalFor(storage: MemoryStorageAdapter, delveId: string) {
  const all = (await storage.listDocuments(VTT, 'JournalEntry')) as JournalEntryDocument[];
  return all.find((j) => j.delveSync?.delveId === delveId) ?? null;
}

async function editJournal(storage: MemoryStorageAdapter, doc: JournalEntryDocument, html: string) {
  const page = primaryJournalPage(doc)!;
  await storage.putDocument(VTT, 'JournalEntry', {
    ...doc,
    updatedAt: Date.now(),
    pages: doc.pages.map((p) => (p.id === page.id ? { ...p, content: html } : p)),
  } as JournalEntryDocument);
}

function localJournal(name: string, html: string): JournalEntryDocument {
  const doc = createDocument('JournalEntry', { name });
  const page = createDocument('JournalPage', { type: 'text', name, content: html } as never);
  return { ...doc, pages: [page as never], gmNotes: '' };
}

const pageHtml = (j: JournalEntryDocument | null): string => {
  const p = j ? primaryJournalPage(j) : null;
  return p && p.type === 'text' ? p.content : '';
};

const rulesAvailable = existsSync(RULES_PATH);

describe.skipIf(!ENABLED || !rulesAvailable)(
  'Delve sync against the Firebase emulators + real Delve rules',
  () => {
    let uids: Uids;
    beforeAll(async () => {
      uids = await seedDelve();
    }, 60_000);

    it('signs in and lists the launcher: worlds, games, music rooms', async () => {
      const { auth, repo } = await connect('e2e-alice@example.com', 'pw-alice-123');
      expect(auth.currentUser?.uid).toBe(uids.alice);
      expect(await auth.getIdToken(true)).toMatch(/\./);
      expect((await repo.listMyWorlds()).map((w) => [w.id, w.role])).toEqual([[W, 'player']]);
      expect((await repo.listMyCampaigns()).map((c) => c.id)).toEqual(['c1']);
      expect((await repo.listMyRooms()).map((r) => r.id)).toEqual(['r1']);
      const bob = await connect('e2e-bob@example.com', 'pw-bob-123');
      expect(await bob.repo.listMyCampaigns()).toEqual([]);
    });

    it('master: pulls everything incl. secrets, pushes edits like the site, resolves a conflict', async () => {
      const { engine, storage, errors } = await connect('e2e-gm@example.com', 'pw-gm-123');
      const report = await engine.syncNow();
      expect(errors).toEqual([]);
      const city = (await journalFor(storage, 'city'))!;
      expect(pageHtml(city)).toContain('Культ под мостом');
      expect(city.gmNotes).toBe('Мост заминирован');
      expect(await journalFor(storage, 'plot')).not.toBeNull();
      expect(engine.getImageAssetHash('img1')).toMatch(/^[0-9a-f]{64}$/);
      expect(report.images).toBeGreaterThanOrEqual(1);
      // NPC Studio is admin-only: a regular master simply gets no NPCs (no error).
      expect(
        (await storage.listDocuments(VTT, 'Actor')).some((a) => a.delveSync?.delveId === 'n1'),
      ).toBe(false);

      // VTT edit → Delve, exactly like saveText.
      await editJournal(storage, city, pageHtml(city).replace('Ярмарка.', 'Ярмарка (из VTT).'));
      engine.notifyLocalChange('JournalEntry', city.id);
      expect((await engine.syncNow()).pushed).toBe(1);
      expect(String((await read(`worlds/${W}/bodies/city`))!.html)).toContain('Ярмарка (из VTT).');
      expect(String((await read(`worlds/${W}/bodies/city`))!.html)).not.toContain('Культ');
      expect(String((await read(`worlds/${W}/secrets/city`))!.html)).toContain('Культ под мостом');
      const revisions = await admin.list(`worlds/${W}/revisions`);
      expect(
        revisions.some((r) => r.data.entityId === 'city' && r.data.createdBy === uids.gm),
      ).toBe(true);

      // Concurrent edits on both sides → conflict → merge keeps both.
      const fresh = (await journalFor(storage, 'city'))!;
      await editJournal(
        storage,
        fresh,
        pageHtml(fresh).replace('Город у моря.', 'Город у моря (VTT).'),
      );
      engine.notifyLocalChange('JournalEntry', fresh.id);
      const t = Date.now();
      const remoteHtml = String((await read(`worlds/${W}/secrets/city`))!.html).replace(
        'Ярмарка (из VTT).',
        'Ярмарка (сайт).',
      );
      await admin.commit([
        { type: 'update', path: `worlds/${W}/entities/city`, patch: { updatedAt: t, bodyRev: 9 } },
        {
          type: 'update',
          path: `worlds/${W}/bodies/city`,
          patch: { html: stripDelveSecrets(remoteHtml), updatedAt: t },
        },
        {
          type: 'update',
          path: `worlds/${W}/secrets/city`,
          patch: { html: remoteHtml, updatedAt: t },
        },
      ]);
      await engine.syncNow();
      expect(engine.getConflicts().map((c) => c.key)).toEqual([linkKey('article', 'city')]);
      await engine.resolveConflict(linkKey('article', 'city'), 'merge');

      const merged = String((await read(`worlds/${W}/secrets/city`))!.html);
      expect(merged).toContain('Город у моря (VTT).');
      expect(merged).toContain('Ярмарка (сайт).');
      expect(errors).toEqual([]);
    });

    it('master: map → scene with pins both ways, calendar ↔ world time, publish, session export', async () => {
      const { engine, storage, repo, errors } = await connect('e2e-gm@example.com', 'pw-gm-123');
      await engine.syncNow();
      const sceneId = await engine.importMap('map1');
      let scene = (await storage.getDocument(VTT, 'Scene', sceneId)) as SceneDocument;
      expect(scene).toMatchObject({ width: 2000, height: 1000 });
      expect(scene.notes.map((n) => [n.delveMarkerId, n.hidden]).sort()).toEqual([
        ['m1', false],
        ['m2', true],
      ]);
      const tavern = scene.notes.find((n) => n.delveMarkerId === 'm1')!;
      scene = {
        ...scene,
        updatedAt: Date.now(),
        notes: [
          ...scene.notes.map((n) =>
            n.id === tavern.id ? { ...n, x: 600, y: 700, text: 'Таверна «Якорь»' } : n,
          ),
          createDocument('Note', { x: 1000, y: 500, text: 'Новый лагерь', icon: 'map-pin' }),
        ],
      };
      await storage.putDocument(VTT, 'Scene', scene);
      engine.notifyLocalChange('Scene', sceneId);
      expect((await engine.syncNow()).pushed).toBe(2);
      expect(await read(`worlds/${W}/mapMarkers/m1`)).toMatchObject({
        name: 'Таверна «Якорь»',
        lat: 300,
        lng: 600,
      });
      const markers = await admin.list(`worlds/${W}/mapMarkers`);
      expect(markers.find((m) => m.data.name === 'Новый лагерь')?.data).toMatchObject({
        mapId: 'map1',
        createdBy: uids.gm,
        visibility: 'members',
      });

      expect(engine.calendarId).toBe('cal');
      const world = (await storage.getDocument(VTT, 'World', VTT))!;
      await storage.putDocument(VTT, 'World', {
        ...world,
        worldTime: world.worldTime + 2 * 86_400,
      });
      engine.notifyLocalChange('World', VTT);
      await engine.syncNow();
      const cal = (await read(`worlds/${W}/entities/cal`))!.fields as {
        calendar: { current: unknown };
      };
      expect(cal.calendar.current).toEqual({ year: 4725, month: 1, day: 12 });

      const local = localJournal('Хроника VTT', '<p>Из VTT.</p>');
      await storage.putDocument(VTT, 'JournalEntry', local);
      const delveId = await engine.publishJournal(local.id, {
        type: 'journal',
        visibility: 'members',
      });
      expect(await read(`worlds/${W}/entities/${delveId}`)).toMatchObject({
        name: 'Хроника VTT',
        createdBy: uids.gm,
      });
      expect(String((await read(`worlds/${W}/bodies/${delveId}`))!.html)).toContain('Из VTT.');

      const access = await repo.getAccess(W);
      expect(access.role).toBe('owner');
      const participants = await repo.listCampaignParticipants('c1');
      expect(participants.map((p) => p.uid).sort()).toEqual([uids.alice, uids.gm].sort());
      await repo.createCampaignSession('c1', { title: 'Сессия 1', html: '<p>Итоги.</p>' });
      expect((await repo.listCampaignSessions('c1')).map((s) => s.title)).toContain('Сессия 1');
      expect(errors).toEqual([]);
    });

    it('player: sees only what Delve shows them, edits own articles, never reads master secrets', async () => {
      const { engine, storage, repo, errors } = await connect(
        'e2e-alice@example.com',
        'pw-alice-123',
      );
      await engine.syncNow();
      expect(errors).toEqual([]);
      const city = (await journalFor(storage, 'city'))!;
      expect(pageHtml(city)).toContain('Город у моря');
      expect(pageHtml(city)).not.toContain('Культ');
      expect(city.gmNotes ?? '').toBe('');
      expect(await journalFor(storage, 'plot')).toBeNull();
      expect(await journalFor(storage, 'gift')).not.toBeNull();
      expect(await journalFor(storage, 'diary')).not.toBeNull();
      expect(engine.getImageAssetHash('img1')).toMatch(/^[0-9a-f]{64}$/);
      expect(engine.getImageAssetHash('secretimg')).toBeNull(); // denied by the rules → skipped
      // Even the VTT host filter would have nothing left to strip.
      const asPlayer = filterDocumentForUser('JournalEntry', city, {
        id: 'u',
        role: USER_ROLES.PLAYER,
      });
      expect(JSON.stringify(asPlayer)).not.toContain('Культ');

      const sceneId = await engine.importMap('map1');
      const scene = (await storage.getDocument(VTT, 'Scene', sceneId)) as SceneDocument;
      const visiblePins = scene.notes.map((n) => n.delveMarkerId);
      expect(visiblePins).toContain('m1'); // + the master's «Новый лагерь» from the previous test
      expect(visiblePins).not.toContain('m2'); // master-only pin never reaches the player

      // Own article → pushed; the master's article → stays pull-only, nothing breaks.
      const diary = (await journalFor(storage, 'diary'))!;
      await editJournal(storage, diary, '<p>День первый.</p><p>День второй.</p>');
      engine.notifyLocalChange('JournalEntry', diary.id);
      await editJournal(storage, city, '<p>Игрок переписал город.</p>');
      engine.notifyLocalChange('JournalEntry', city.id);
      await engine.syncNow();
      expect(errors).toEqual([]);
      expect(String((await read(`worlds/${W}/bodies/diary`))!.html)).toContain('День второй.');
      expect(String((await read(`worlds/${W}/bodies/city`))!.html)).not.toContain(
        'Игрок переписал',
      );
      expect(engine.getLinks().find((l) => l.delveId === 'city')?.direction).toBe('pull');

      // Players may publish journals (world setting playerCreateTypes).
      const local = localJournal('Заметки Алисы', '<p>Мои заметки.</p>');
      await storage.putDocument(VTT, 'JournalEntry', local);
      const id = await engine.publishJournal(local.id, { type: 'note', visibility: 'members' });
      expect(await read(`worlds/${W}/entities/${id}`)).toMatchObject({ createdBy: uids.alice });

      // Images the player may not read are skipped, not fatal.
      expect((await repo.getImageMetas(W, ['img1', 'secretimg'])).has('img1')).toBe(true);
      await expect(
        repo.createCampaignSession('c1', { title: 'Не мастер', html: '' }),
      ).rejects.toThrow();
    });

    it('VTT table: proof of a Delve identity through the member record, roster from the game', async () => {
      const alice = await connect('e2e-alice@example.com', 'pw-alice-123');
      const bob = await connect('e2e-bob@example.com', 'pw-bob-123');
      const gm = await connect('e2e-gm@example.com', 'pw-gm-123');

      // Alice answers the host's challenge in her own member record — the rules allow exactly that.
      await alice.repo.writeVttProof(W, 'nonce-alice-1');
      expect(await gm.repo.checkVttProof(W, uids.alice, 'nonce-alice-1')).toBe(true);
      expect(await gm.repo.checkVttProof(W, uids.alice, 'nonce-other')).toBe(false);
      // The site still sees an intact membership (role untouched).
      expect(await read(`worlds/${W}/members/${uids.alice}`)).toMatchObject({ role: 'player' });

      // Bob cannot write into Alice's record, and his own record proves only Bob.
      await expect(
        bob.fs.commit([
          {
            type: 'update',
            path: `worlds/${W}/members/${uids.alice}`,
            patch: { vttProof: { nonce: 'nonce-bob', at: Date.now() } },
          },
        ]),
      ).rejects.toThrow();
      await bob.repo.writeVttProof(W, 'nonce-bob');
      expect(await gm.repo.checkVttProof(W, uids.alice, 'nonce-bob')).toBe(false);
      expect(await gm.repo.checkVttProof(W, uids.bob, 'nonce-bob')).toBe(true);

      // The game's roster seats Alice at the table with her character.
      await gm.engine.syncNow();
      expect(await gm.engine.syncRoster({ campaignId: 'c1' })).toMatchObject({
        players: 1,
        created: 1,
      });
      const users = await gm.storage.listDocuments(VTT, 'User');
      const seat = users.find((u) => u.delveUid === uids.alice)!;
      expect(seat).toMatchObject({ name: 'Алиса', role: USER_ROLES.PLAYER });
      const hero = (await gm.storage.listDocuments(VTT, 'Actor')).find(
        (a) => a.delveSync?.delveId === 'hero',
      )!;
      expect(seat.characterId).toBe(hero.id);
      expect(hero.ownership.users[seat.id]).toBe(3);
      const gift = (await journalFor(gm.storage, 'gift'))!;
      expect(gift.ownership.users[seat.id]).toBe(2);
      // The whole world: Bob joins the roster too.
      expect(await gm.engine.syncRoster({ world: true })).toMatchObject({ players: 2, created: 1 });
    });

    it('music room: listeners follow the room, only hosts control playback', async () => {
      const controller = new DelveMusicRoomController();
      const player = await connect('e2e-alice@example.com', 'pw-alice-123');
      const failures: unknown[] = [];
      const bridge = new DelveMusicRoomBridge({
        repo: player.repo,
        roomId: 'r1',
        target: controller,
        onError: (e) => failures.push(e),
      });
      await bridge.poll();
      expect(controller.getState()).toMatchObject({ playing: true, live: true });
      expect(controller.getState().currentTrack?.title).toBe('Лютня');
      await bridge.pause().catch((e: unknown) => failures.push(e));
      expect(failures.length).toBeGreaterThan(0); // controlMode 'hosts'
      bridge.stop();

      const gm = await connect('e2e-gm@example.com', 'pw-gm-123');
      const gmBridge = new DelveMusicRoomBridge({
        repo: gm.repo,
        roomId: 'r1',
        target: new DelveMusicRoomController(),
      });
      await gmBridge.poll();
      await gmBridge.next();
      expect(await read('rooms/r1/tracks/main')).toMatchObject({ current: 'p2', position: 0 });
      gmBridge.stop();
    });
  },
);
