import {
  MemoryStorageAdapter,
  USER_ROLES,
  createDocument,
  filterDocumentForUser,
  type ActorDocument,
  type JournalEntryDocument,
  type SettingDocument,
} from '@delve/shared';
import type { DelveActorMapper } from '@delve/sdk';
import { describe, expect, it } from 'vitest';
import { DelveAuthClient } from '../auth/authClient.js';
import { defaultDelveCalendar, delveDayIndex } from '../delve/calendar.js';
import { hasDelveSecretBlocks, stripDelveSecrets } from '../delve/html.js';
import { DelveRepository } from '../delve/repository.js';
import { FirestoreRestClient } from '../firestore/restClient.js';
import { primaryJournalPage } from '../mapping/journals.js';
import { FakeDelveBackend } from '../testing/fakeDelveBackend.js';
import { DelveSyncEngine, type DelveSyncEngineOptions } from './engine.js';
import { DELVE_SYNC_SETTING_USER, linkKey } from './state.js';

const W = 'w1';
const VTT = 'vtt-world';
const T0 = Date.now() - 2 * 3600_000;

interface ArticleSeed {
  type?: string;
  name: string;
  html: string;
  gmNotes?: string;
  visibility?: 'public' | 'members' | 'master' | 'custom';
  allowedUids?: string[];
  createdBy?: string;
  imageId?: string | null;
  fields?: Record<string, unknown>;
}

function seedArticle(b: FakeDelveBackend, id: string, a: ArticleSeed, updatedAt = T0): void {
  const visibility = a.visibility ?? 'members';
  const createdBy = a.createdBy ?? 'gm';
  const secret = hasDelveSecretBlocks(a.html) || Boolean(a.gmNotes);
  b.seed(`worlds/${W}/entities/${id}`, {
    type: a.type ?? 'location',
    name: a.name,
    kind: '',
    visibility,
    allowedUids: a.allowedUids ?? [],
    createdBy,
    createdAt: T0,
    updatedAt,
    updatedBy: createdBy,
    bodyRev: 1,
    hasSecrets: secret,
    imageId: a.imageId ?? null,
    fields: a.fields ?? {},
    tagIds: [],
    excerpt: '',
  });
  b.seed(`worlds/${W}/bodies/${id}`, {
    html: stripDelveSecrets(a.html),
    rev: 1,
    visibility,
    allowedUids: a.allowedUids ?? [],
    createdBy,
    updatedAt,
  });
  if (secret)
    b.seed(`worlds/${W}/secrets/${id}`, {
      html: a.html,
      gmNotes: a.gmNotes ?? '',
      attributes: [],
      rev: 1,
      updatedAt,
    });
}

/** An edit made on the Delve site (bumps `updatedAt`, rewrites bodies + secrets like `saveText`). */
function siteEdit(
  b: FakeDelveBackend,
  id: string,
  html: string,
  extra: Record<string, unknown> = {},
): void {
  const t = Date.now();
  const e = b.read(`worlds/${W}/entities/${id}`)!;
  b.patch(`worlds/${W}/entities/${id}`, { updatedAt: t, bodyRev: Number(e.bodyRev) + 1, ...extra });
  b.patch(`worlds/${W}/bodies/${id}`, { html: stripDelveSecrets(html), updatedAt: t });
  if (b.read(`worlds/${W}/secrets/${id}`))
    b.patch(`worlds/${W}/secrets/${id}`, { html, updatedAt: t });
}

function seedWorld(): FakeDelveBackend {
  const b = new FakeDelveBackend({ startTime: Date.now() });
  b.addAccount('gm', 'gm@example.test', 'pw-gm', 'Мастер');
  b.addAccount('alice', 'alice@example.test', 'pw-alice', 'Алиса');
  b.seed(`worlds/${W}`, {
    name: 'Голарион',
    ownerId: 'gm',
    aclVersion: 1,
    settings: { mainCalendarId: 'cal' },
    updatedAt: T0,
  });
  b.seed(`worlds/${W}/members/gm`, { uid: 'gm', role: 'owner' });
  b.seed(`worlds/${W}/members/alice`, { uid: 'alice', role: 'player' });

  seedArticle(b, 'hero', {
    type: 'character',
    name: 'Ориан',
    html: '<p>Паладин.</p><div data-secret="" class="secret-block"><p>Тайный сын короля.</p></div>',
    imageId: 'img1',
  });
  seedArticle(b, 'city', {
    name: 'Абсалом',
    html: '<p>Город у моря.</p><p>Здесь живёт <a class="mention" data-entity-id="hero">Ориан</a>.</p><div data-secret="" class="secret-block"><p>Культ под мостом.</p></div><p>Ярмарка.</p>',
    gmNotes: 'Мост заминирован',
  });
  seedArticle(b, 'plot', {
    type: 'note',
    name: 'Сюжет кампании',
    html: '<p>Только для мастера.</p>',
    visibility: 'master',
  });
  seedArticle(b, 'cal', {
    type: 'calendar',
    name: 'Календарь Голариона',
    html: '',
    fields: { calendar: { ...defaultDelveCalendar(), current: { year: 4725, month: 1, day: 10 } } },
  });

  b.seed(`worlds/${W}/images/img1`, {
    name: 'orian.webp',
    mime: 'image/webp',
    width: 64,
    height: 64,
    chunkCount: 2,
    visibility: 'members',
  });
  b.seed(`worlds/${W}/imageChunks/img1_0`, { data: new Uint8Array([1, 2, 3]) });
  b.seed(`worlds/${W}/imageChunks/img1_1`, { data: new Uint8Array([4, 5]) });
  return b;
}

async function connect(
  b: FakeDelveBackend,
  email: string,
  password: string,
  opts: Partial<DelveSyncEngineOptions> = {},
) {
  const auth = new DelveAuthClient({ apiKey: b.apiKey, fetch: b.fetch });
  await auth.signInWithEmail(email, password);
  const fs = new FirestoreRestClient({
    projectId: b.projectId,
    fetch: b.fetch,
    getIdToken: (f) => auth.getIdToken(f),
  });
  const repo = new DelveRepository(fs, () => auth.currentUser?.uid ?? null);
  const storage = opts.storage ?? new MemoryStorageAdapter();
  if (!opts.storage) {
    await (storage as MemoryStorageAdapter).open();
    await storage.putDocument(
      VTT,
      'World',
      createDocument('World', { name: 'VTT', worldTime: 5 * 86_400 + 8 * 3600 }, { id: VTT }),
    );
    await storage.putDocument(
      VTT,
      'User',
      createDocument(
        'User',
        { name: 'Алиса', role: USER_ROLES.PLAYER, delveUid: 'alice' },
        { id: 'u-alice' },
      ),
    );
  }
  const engine = new DelveSyncEngine({
    repo,
    storage,
    worldId: VTT,
    delveWorldId: W,
    pullIntervalMs: 0,
    ...opts,
  });
  return { auth, fs, repo, storage, engine };
}

/** Manual timers: nothing runs until the test flushes them. */
function manualTimers() {
  const pending = new Map<number, () => void>();
  let id = 0;
  return {
    timers: {
      setTimeout: (fn: () => void) => {
        pending.set(++id, fn);
        return id;
      },
      clearTimeout: (h: unknown) => {
        pending.delete(h as number);
      },
    },
    async flush(): Promise<void> {
      const fns = [...pending.values()];
      pending.clear();
      for (const fn of fns) fn();
      await new Promise((r) => setTimeout(r, 0));
    },
    get size() {
      return pending.size;
    },
  };
}

async function journalFor(
  storage: MemoryStorageAdapter | { listDocuments: MemoryStorageAdapter['listDocuments'] },
  delveId: string,
) {
  const all = (await storage.listDocuments(VTT, 'JournalEntry')) as JournalEntryDocument[];
  return all.find((j) => j.delveSync?.delveId === delveId) ?? null;
}

async function editJournal(
  storage: MemoryStorageAdapter,
  doc: JournalEntryDocument,
  html: string,
  patch: Partial<JournalEntryDocument> = {},
) {
  const page = primaryJournalPage(doc)!;
  await storage.putDocument(VTT, 'JournalEntry', {
    ...doc,
    ...patch,
    pages: doc.pages.map((p) => (p.id === page.id ? { ...p, content: html } : p)),
  } as JournalEntryDocument);
}

describe('DelveSyncEngine — pull', () => {
  it('mirrors a Delve world for its master: journals with secrets, characters as actors, images, folders', async () => {
    const b = seedWorld();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm');
    const report = await engine.syncNow();
    expect(report.pulled).toBe(3); // city, plot (journals) + hero (actor)
    expect(report.images).toBe(1);

    const city = (await journalFor(storage, 'city'))!;
    const actors = await storage.listDocuments(VTT, 'Actor');
    const hero = actors.find((a) => a.delveSync?.delveId === 'hero')!;
    const page = primaryJournalPage(city)!;
    expect(page.type === 'text' && page.content).toContain('Культ под мостом');
    expect(page.type === 'text' && page.content).toContain(`@UUID[Actor.${hero.id}]{Ориан}`);
    expect(city.gmNotes).toBe('Мост заминирован');
    expect(city.ownership.default).toBe(2);
    expect(city.folder).toBe('delve-journals-location');
    expect((await storage.getDocument(VTT, 'Folder', 'delve-journals-location'))?.name).toBe(
      'Delve · Локации',
    );

    const plot = (await journalFor(storage, 'plot'))!;
    expect(plot.ownership.default).toBe(0); // master-only article → GM-only journal

    expect(hero.img).toBe('delve-image:img1');
    expect((hero.flags.delve as { gm: { html: string } }).gm.html).toContain('Тайный сын');
    expect(engine.getImageAssetHash('img1')).toMatch(/^[0-9a-f]{64}$/);
    const asset = await storage.getAsset(engine.getImageAssetHash('img1')!);
    expect(Array.from(asset!.data)).toEqual([1, 2, 3, 4, 5]);

    // The host filter keeps every GM secret on the host.
    const alice = { id: 'u-alice', role: USER_ROLES.PLAYER };
    const cityForAlice = filterDocumentForUser('JournalEntry', city, alice)!;
    const alicePage = primaryJournalPage(cityForAlice)!;
    expect(alicePage.type === 'text' && alicePage.content).not.toContain('Культ');
    expect(cityForAlice.gmNotes).toBe('');
    expect(filterDocumentForUser('JournalEntry', plot, alice)).toBeNull();
    expect(JSON.stringify(filterDocumentForUser('Actor', hero, alice))).not.toContain('Тайный сын');

    // Sync bookkeeping is a user-scoped setting of a pseudo-user: never sent to players.
    const settings = (await storage.listDocuments(VTT, 'Setting')) as SettingDocument[];
    expect(settings.length).toBeGreaterThan(0);
    expect(settings.every((s) => s.scope === 'user' && s.userId === DELVE_SYNC_SETTING_USER)).toBe(
      true,
    );
    expect(
      settings.map((s) => filterDocumentForUser('Setting', s, alice)).every((s) => s === null),
    ).toBe(true);

    // A second pass with nothing changed writes nothing and only reads deltas.
    const writes = engine.getStats().writes;
    const again = await engine.syncNow();
    expect(again).toMatchObject({ pulled: 0, pushed: 0, conflicts: 0 });
    expect(engine.getStats().writes).toBe(writes);
  });

  it('gives players only what Delve shows them and drops articles hidden later (ACL version)', async () => {
    const b = seedWorld();
    const { engine, storage } = await connect(b, 'alice@example.test', 'pw-alice');
    await engine.syncNow();
    const city = (await journalFor(storage, 'city'))!;
    const page = primaryJournalPage(city)!;
    expect(page.type === 'text' && page.content).not.toContain('Культ');
    expect(city.gmNotes).toBe('');
    expect(await journalFor(storage, 'plot')).toBeNull();

    // The master hides the article and Delve bumps the world's aclVersion.
    b.patch(`worlds/${W}/entities/city`, { visibility: 'master', updatedAt: Date.now() });
    b.patch(`worlds/${W}`, { aclVersion: 2 });
    await engine.syncNow();
    expect(engine.getLinks().some((l) => l.delveId === 'city')).toBe(false);
    expect((await journalFor(storage, 'city'))?.delveSync?.syncDirection).toBe('none');
  });

  it('follows site edits and deletions, and never resurrects journals deleted in the VTT', async () => {
    const b = seedWorld();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm');
    await engine.syncNow();

    siteEdit(b, 'city', '<p>Город у моря.</p><p>Новый абзац с сайта.</p>');
    const r = await engine.syncNow();
    expect(r.pulled).toBe(1);
    const page = primaryJournalPage((await journalFor(storage, 'city'))!)!;
    expect(page.type === 'text' && page.content).toBe(
      '<p>Город у моря.</p><p>Новый абзац с сайта.</p>',
    );

    b.patch(`worlds/${W}/entities/plot`, { deleted: true, updatedAt: Date.now() });
    await engine.syncNow();
    expect((await journalFor(storage, 'plot'))?.delveSync?.syncDirection).toBe('none');
    expect(engine.getLinks().some((l) => l.delveId === 'plot')).toBe(false);

    const city = (await journalFor(storage, 'city'))!;
    await storage.deleteDocument(VTT, 'JournalEntry', city.id);
    await engine.syncNow({ full: true });
    expect(await journalFor(storage, 'city')).toBeNull();
  });
});

describe('DelveSyncEngine — push and conflicts', () => {
  it('pushes VTT edits like the site saveText: readable body, master secrets, mentions, revision', async () => {
    const b = seedWorld();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm', {
      authorName: 'Мастер (VTT)',
    });
    await engine.syncNow();
    const city = (await journalFor(storage, 'city'))!;
    const hero = (await storage.listDocuments(VTT, 'Actor')).find(
      (a) => a.delveSync?.delveId === 'hero',
    )!;
    await editJournal(
      storage,
      city,
      `<p>Город у моря.</p><p>Тут бывает @UUID[Actor.${hero.id}]{Ориан}.</p><div data-secret="" class="secret-block"><p>Новый культ.</p></div>`,
      { gmNotes: 'Мост разминирован', name: 'Абсалом, Город Света' },
    );
    const report = await engine.syncNow();
    expect(report.pushed).toBe(1);

    const body = b.read(`worlds/${W}/bodies/city`)!;
    const secrets = b.read(`worlds/${W}/secrets/city`)!;
    const entity = b.read(`worlds/${W}/entities/city`)!;
    expect(body.html).toBe(
      '<p>Город у моря.</p><p>Тут бывает <a class="mention" data-entity-id="hero">Ориан</a>.</p>',
    );
    expect(secrets.html).toContain('Новый культ');
    expect(secrets.gmNotes).toBe('Мост разминирован');
    expect(entity).toMatchObject({
      name: 'Абсалом, Город Света',
      bodyRev: 2,
      hasSecrets: true,
      mentions: ['hero'],
    });
    const revisions = b.paths(`worlds/${W}/revisions/`);
    expect(revisions).toHaveLength(1);
    expect(b.read(revisions[0]!)).toMatchObject({
      entityId: 'city',
      createdByName: 'Мастер (VTT)',
    });

    // Our own write is not pulled back as a remote change.
    expect(await engine.syncNow()).toMatchObject({ pulled: 0, pushed: 0, conflicts: 0 });
  });

  it('detects concurrent edits and resolves them: merge, take Delve, keep VTT', async () => {
    const b = seedWorld();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm');
    await engine.syncNow();
    const base = (primaryJournalPage((await journalFor(storage, 'city'))!) as { content: string })
      .content;
    const paras = base.split('</p>');

    // 1. Different paragraphs → «Объединить» keeps both edits.
    await editJournal(
      storage,
      (await journalFor(storage, 'city'))!,
      base.replace('Город у моря.', 'Город у моря (VTT).'),
    );
    siteEdit(b, 'city', base.replace('Ярмарка.', 'Ярмарка (сайт).'));
    const r1 = await engine.syncNow();
    expect(r1.conflicts).toBe(1);
    const [c1] = engine.getConflicts();
    expect(c1).toMatchObject({ key: linkKey('article', 'city'), title: 'Абсалом' });
    expect(paras.length).toBeGreaterThan(2);
    await engine.resolveConflict(c1!.key, 'merge');
    await engine.syncNow();
    const merged = String(b.read(`worlds/${W}/secrets/city`)!.html);
    expect(merged).toContain('Город у моря (VTT).');
    expect(merged).toContain('Ярмарка (сайт).');
    expect(engine.getConflicts()).toHaveLength(0);

    // 2. «Принять из вики Delve».
    const cur = (primaryJournalPage((await journalFor(storage, 'city'))!) as { content: string })
      .content;
    await editJournal(storage, (await journalFor(storage, 'city'))!, '<p>VTT-версия</p>');
    siteEdit(b, 'city', '<p>Delve-версия</p>');
    await engine.syncNow();
    await engine.resolveConflict(linkKey('article', 'city'), 'remote');
    expect(
      (primaryJournalPage((await journalFor(storage, 'city'))!) as { content: string }).content,
    ).toBe('<p>Delve-версия</p>');
    expect(await engine.syncNow()).toMatchObject({ pushed: 0, conflicts: 0 });

    // 3. «Оставить версию VTT».
    await editJournal(storage, (await journalFor(storage, 'city'))!, '<p>VTT победил</p>');
    siteEdit(b, 'city', '<p>Сайт проиграл</p>');
    await engine.syncNow();
    await engine.resolveConflict(linkKey('article', 'city'), 'local');
    // The chosen version is already in Delve when resolveConflict() returns.
    expect(b.read(`worlds/${W}/bodies/city`)!.html).toBe('<p>VTT победил</p>');
    expect(await engine.syncNow()).toMatchObject({ pushed: 0, conflicts: 0 });
    expect(cur).not.toBe('');
  });

  it('never overwrites a Delve edit that lands between pull and push (precondition)', async () => {
    const b = seedWorld();
    const t = manualTimers();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm', {
      timers: t.timers,
      debounceMs: 2000,
    });
    await engine.start();
    const city = (await journalFor(storage, 'city'))!;
    await editJournal(storage, city, '<p>Правка в VTT</p>');
    engine.notifyLocalChange('JournalEntry', city.id);
    siteEdit(b, 'city', '<p>Правка на сайте</p>');
    await t.flush(); // debounced push-only pass
    await new Promise((r) => setTimeout(r, 10));
    expect(b.read(`worlds/${W}/bodies/city`)!.html).toBe('<p>Правка на сайте</p>');
    expect(engine.getConflicts().map((c) => c.key)).toEqual([linkKey('article', 'city')]);
    engine.stop();
  });

  it('auto-resolves with prefer-remote / prefer-local policies', async () => {
    for (const policy of ['prefer-remote', 'prefer-local'] as const) {
      const b = seedWorld();
      const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm', {
        conflictPolicy: policy,
      });
      await engine.syncNow();
      await editJournal(storage, (await journalFor(storage, 'city'))!, '<p>VTT</p>');
      siteEdit(b, 'city', '<p>Delve</p>');
      await engine.syncNow();
      expect(engine.getConflicts()).toHaveLength(0);
      const local = (
        primaryJournalPage((await journalFor(storage, 'city'))!) as { content: string }
      ).content;
      const remote = b.read(`worlds/${W}/bodies/city`)!.html;
      if (policy === 'prefer-remote')
        expect([local, remote]).toEqual(['<p>Delve</p>', '<p>Delve</p>']);
      else expect([local, remote]).toEqual(['<p>VTT</p>', '<p>VTT</p>']);
    }
  });

  it('queues edits while offline and pushes them after reconnecting (with backoff)', async () => {
    const b = seedWorld();
    const t = manualTimers();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm', { timers: t.timers });
    await engine.start();
    const statuses: string[] = [];
    engine.onEvent((e) => e.type === 'status' && statuses.push(e.status));

    b.offline = true;
    const city = (await journalFor(storage, 'city'))!;
    await editJournal(storage, city, '<p>Записано в подземелье без сети</p>');
    engine.notifyLocalChange('JournalEntry', city.id);
    expect(engine.getStats().pending).toBe(1);
    await expect(engine.syncNow()).rejects.toMatchObject({ code: 'offline' });
    expect(engine.getStatus()).toBe('offline');
    expect(t.size).toBeGreaterThan(0); // retry scheduled

    b.offline = false;
    engine.setOnline(true);
    await engine.syncNow();
    expect(engine.getStats().pending).toBe(0);
    expect(b.read(`worlds/${W}/bodies/city`)!.html).toBe('<p>Записано в подземелье без сети</p>');
    expect(statuses).toContain('offline');
    expect(engine.getStatus()).toBe('idle');
    engine.stop();
  });

  it('persists links in the VTT world: a restarted engine continues without duplicates', async () => {
    const b = seedWorld();
    const first = await connect(b, 'gm@example.test', 'pw-gm');
    await first.engine.syncNow();
    const count = (await first.storage.listDocuments(VTT, 'JournalEntry')).length;
    const second = await connect(b, 'gm@example.test', 'pw-gm', { storage: first.storage });
    expect(await second.engine.syncNow()).toMatchObject({ pulled: 0, pushed: 0 });
    expect((await first.storage.listDocuments(VTT, 'JournalEntry')).length).toBe(count);
  });

  it('publishes a local journal as a new Delve article', async () => {
    const b = seedWorld();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm');
    await engine.syncNow();
    const doc = createDocument('JournalEntry', {
      name: 'Таверна «Пьяный гоблин»',
      ownership: { default: 0, users: { 'u-alice': 2 } },
    });
    const page = createDocument('JournalPage', {
      type: 'text',
      name: 'Текст',
      content: '<p>Эль и драки.</p><div data-secret=""><p>Хозяин — шпион.</p></div>',
    } as never);
    await storage.putDocument(VTT, 'JournalEntry', { ...doc, pages: [page as never], gmNotes: '' });
    const id = await engine.publishJournal(doc.id);
    expect(b.read(`worlds/${W}/entities/${id}`)).toMatchObject({
      name: 'Таверна «Пьяный гоблин»',
      visibility: 'custom',
      allowedUids: ['alice'],
      hasSecrets: true,
    });
    expect(b.read(`worlds/${W}/bodies/${id}`)!.html).toBe('<p>Эль и драки.</p>');
    expect(await engine.syncNow()).toMatchObject({ pulled: 0, pushed: 0 });
  });
});

describe('DelveSyncEngine — table roster', () => {
  it('seats the Delve game at the VTT table: users by delveUid, characters owned by their players', async () => {
    const b = seedWorld();
    b.addAccount('bob', 'bob@example.test', 'pw-bob', 'Боб');
    b.seed(`worlds/${W}/members/bob`, {
      uid: 'bob',
      role: 'player',
      displayName: 'Боб',
      characterIds: [],
    });
    b.patch(`worlds/${W}/members/alice`, { displayName: 'Алиса', characterIds: ['hero'] });
    b.seed('campaigns/c1', {
      name: 'Пепел',
      worldId: W,
      ownerId: 'gm',
      gmUids: ['gm'],
      memberUids: ['gm', 'alice'],
      characters: { alice: ['hero'] },
      updatedAt: T0,
    });
    b.seed('campaigns/c1/participants/gm', { uid: 'gm', role: 'gm', displayName: 'Мастер' });
    b.seed('campaigns/c1/participants/alice', {
      uid: 'alice',
      role: 'player',
      displayName: 'Алиса',
    });
    seedArticle(b, 'letter', {
      type: 'note',
      name: 'Письмо Бобу',
      html: '<p>Тсс.</p>',
      visibility: 'custom',
      allowedUids: ['bob'],
    });
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm');
    await engine.syncNow();
    const heroBefore = (await storage.listDocuments(VTT, 'Actor')).find(
      (a) => a.delveSync?.delveId === 'hero',
    )!;
    expect(heroBefore.ownership.users['u-alice']).toBeUndefined();
    expect((await journalFor(storage, 'letter'))!.ownership).toEqual({ default: 0, users: {} });

    // The game's roster: Alice (already a VTT user) plays the hero.
    expect(await engine.syncRoster({ campaignId: 'c1' })).toEqual({
      players: 1,
      created: 0,
      updated: 1,
    });
    const alice = (await storage.getDocument(VTT, 'User', 'u-alice'))!;
    expect(alice).toMatchObject({ characterId: heroBefore.id, delveUid: 'alice' });
    const hero = (await storage.getDocument(VTT, 'Actor', heroBefore.id))!;
    expect(hero.ownership.users['u-alice']).toBe(3);
    expect(engine.rosterSource).toEqual({ campaignId: 'c1' });

    // The whole world: Bob gets a VTT user and his custom-visible letter.
    expect(await engine.syncRoster({ world: true })).toMatchObject({ players: 2, created: 1 });
    const bob = (await storage.listDocuments(VTT, 'User')).find((u) => u.delveUid === 'bob')!;
    expect(bob).toMatchObject({ name: 'Боб', role: USER_ROLES.PLAYER });
    expect((await journalFor(storage, 'letter'))!.ownership.users[bob.id]).toBe(2);
    // Ownership survives later pulls of the article, and nothing about it is pushed to Delve.
    siteEdit(b, 'hero', '<p>Паладин, уже рыцарь.</p>');
    expect(await engine.syncNow()).toMatchObject({ pushed: 0 });
    expect(
      (await storage.getDocument(VTT, 'Actor', heroBefore.id))!.ownership.users['u-alice'],
    ).toBe(3);
  });
});

describe('DelveSyncEngine — maps, calendar, NPC Studio', () => {
  function seedMap(b: FakeDelveBackend): void {
    seedArticle(b, 'map1', {
      type: 'map',
      name: 'Карта Абсалома',
      html: '',
      fields: { mapWidth: 2000, mapHeight: 1000, mapImageId: 'img1' },
    });
    b.seed(`worlds/${W}/mapLayers/l1`, {
      mapId: 'map1',
      name: 'Ночь',
      imageId: 'img2',
      kind: 'overlay',
      opacity: 0.5,
      order: 1,
      visibility: 'members',
      updatedAt: T0,
    });
    b.seed(`worlds/${W}/mapMarkers/m1`, {
      mapId: 'map1',
      name: 'Таверна',
      lat: 250,
      lng: 500,
      shape: 'marker',
      entityId: 'city',
      visibility: 'members',
      updatedAt: T0,
    });
    b.seed(`worlds/${W}/mapMarkers/m2`, {
      mapId: 'map1',
      name: 'Логово',
      lat: 900,
      lng: 100,
      shape: 'marker',
      visibility: 'master',
      updatedAt: T0,
    });
    b.seed(`worlds/${W}/mapMarkers/m3`, {
      mapId: 'map1',
      name: 'Болото',
      shape: 'polygon',
      points: [
        { lat: 0, lng: 0 },
        { lat: 100, lng: 0 },
        { lat: 100, lng: 100 },
      ],
      visibility: 'members',
      updatedAt: T0,
    });
  }

  it('imports a Delve map as a scene and keeps its pins in sync both ways', async () => {
    const b = seedWorld();
    seedMap(b);
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm');
    await engine.syncNow();
    expect(engine.listRemote('map')).toEqual([
      { id: 'map1', name: 'Карта Абсалома', linked: false },
    ]);

    const sceneId = await engine.importMap('map1');
    let scene = (await storage.getDocument(VTT, 'Scene', sceneId))!;
    const city = (await journalFor(storage, 'city'))!;
    expect(scene).toMatchObject({ name: 'Карта Абсалома', width: 2000, height: 1000 });
    expect(scene.background.src).toBe('delve-image:img1');
    expect(scene.tiles).toHaveLength(1);
    expect(scene.tiles[0]).toMatchObject({ alpha: 0.5, texture: { src: 'delve-image:img2' } });
    const tavern = scene.notes.find((n) => n.delveMarkerId === 'm1')!;
    expect(tavern).toMatchObject({
      x: 500,
      y: 750,
      text: 'Таверна',
      entryId: city.id,
      hidden: false,
    });
    expect(scene.notes.find((n) => n.delveMarkerId === 'm2')?.hidden).toBe(true);
    expect(scene.notes).toHaveLength(3);
    expect(engine.listRemote('map')[0]?.linked).toBe(true);

    // The GM drags a pin and adds a new one in the VTT.
    const newNote = createDocument('Note', {
      x: 1000,
      y: 500,
      text: 'Новый лагерь',
      icon: 'map-pin',
    });
    scene = {
      ...scene,
      notes: [
        ...scene.notes.map((n) =>
          n.id === tavern.id ? { ...n, x: 600, y: 700, text: 'Таверна «Якорь»' } : n,
        ),
        newNote,
      ],
    };
    await storage.putDocument(VTT, 'Scene', scene);
    const r = await engine.syncNow();
    expect(r.pushed).toBe(2);
    expect(b.read(`worlds/${W}/mapMarkers/m1`)).toMatchObject({
      name: 'Таверна «Якорь»',
      lat: 300,
      lng: 600,
    });
    const created = b.paths(`worlds/${W}/mapMarkers/`).filter((p) => !/m[123]$/.test(p));
    expect(created).toHaveLength(1);
    expect(b.read(created[0]!)).toMatchObject({
      name: 'Новый лагерь',
      lat: 500,
      lng: 1000,
      mapId: 'map1',
      visibility: 'members',
    });

    // Delve moves one pin and deletes another.
    b.patch(`worlds/${W}/mapMarkers/m2`, { lat: 800, updatedAt: Date.now() });
    b.remove(`worlds/${W}/mapMarkers/m3`);
    await engine.syncNow();
    scene = (await storage.getDocument(VTT, 'Scene', sceneId))!;
    expect(scene.notes.find((n) => n.delveMarkerId === 'm2')?.y).toBe(200);
    expect(scene.notes.some((n) => n.delveMarkerId === 'm3')).toBe(false);
    expect(scene.notes).toHaveLength(3);
    expect(await engine.syncNow()).toMatchObject({ pushed: 0, conflicts: 0 });
  });

  it('binds the main calendar to the world clock in both directions', async () => {
    const b = seedWorld();
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm');
    await engine.syncNow();
    expect(engine.calendarId).toBe('cal');
    const cfg = defaultDelveCalendar();

    // Two days pass in the VTT → Delve's current date moves.
    const world = (await storage.getDocument(VTT, 'World', VTT))!;
    const startTime = world.worldTime;
    await storage.putDocument(VTT, 'World', { ...world, worldTime: startTime + 2 * 86_400 });
    engine.notifyLocalChange('World', VTT);
    expect((await engine.syncNow()).pushed).toBe(1);
    const current = (
      b.read(`worlds/${W}/entities/cal`)!.fields as { calendar: { current: unknown } }
    ).calendar.current;
    expect(current).toEqual({ year: 4725, month: 1, day: 12 });

    // The site jumps to day 20 → VTT time moves, the time of day is kept.
    const calFields = b.read(`worlds/${W}/entities/cal`)!.fields as {
      calendar: Record<string, unknown>;
    };
    b.patch(`worlds/${W}/entities/cal`, {
      fields: { calendar: { ...calFields.calendar, current: { year: 4725, month: 1, day: 20 } } },
      updatedAt: Date.now(),
    });
    await engine.syncNow();
    const after = (await storage.getDocument(VTT, 'World', VTT))!.worldTime;
    expect(after - startTime).toBe(10 * 86_400);
    expect(after % 86_400).toBe(startTime % 86_400);
    expect(
      delveDayIndex(cfg, { year: 4725, month: 1, day: 20 }) -
        delveDayIndex(cfg, { year: 4725, month: 1, day: 10 }),
    ).toBe(10);
  });

  it('maps NPC Studio statblocks through the active system mapper (two-way)', async () => {
    const b = seedWorld();
    b.seed(`worlds/${W}/pf2eNpcs/n1`, {
      name: 'Гоблин-воин',
      level: -1,
      hp: { max: 6 },
      entityId: null,
      updatedAt: T0,
    });
    const mapper: DelveActorMapper = {
      systemId: 'test',
      mapNpcRecord: (rec) => ({
        type: 'npc',
        name: String(rec.name),
        system: { level: rec.level, hp: rec.hp },
      }),
      projectNpcRecord: (rec) => ({ name: rec.name, level: rec.level, hp: rec.hp }),
      npcRecordPatchFromActor: (actor) => ({
        name: actor.name,
        level: actor.system.level,
        hp: actor.system.hp,
      }),
    };
    const { engine, storage } = await connect(b, 'gm@example.test', 'pw-gm', {
      actorMapper: mapper,
    });
    await engine.syncNow();
    const npc = (await storage.listDocuments(VTT, 'Actor')).find(
      (a) => a.delveSync?.delveId === 'n1',
    ) as ActorDocument;
    expect(npc).toMatchObject({
      type: 'npc',
      name: 'Гоблин-воин',
      system: { level: -1, hp: { max: 6 } },
      folder: 'delve-actors-pf2eNpc',
    });

    await storage.putDocument(VTT, 'Actor', { ...npc, system: { ...npc.system, level: 1 } });
    expect((await engine.syncNow()).pushed).toBe(1);
    expect(b.read(`worlds/${W}/pf2eNpcs/n1`)).toMatchObject({ level: 1, name: 'Гоблин-воин' });

    // Regular masters cannot read the NPC Studio: the sync simply skips it.
    const b2 = seedWorld();
    b2.rules = (_op, path) => !path.includes('/pf2eNpcs');
    const other = await connect(b2, 'gm@example.test', 'pw-gm', { actorMapper: mapper });
    await expect(other.engine.syncNow()).resolves.toMatchObject({ conflicts: 0 });
  });
});
