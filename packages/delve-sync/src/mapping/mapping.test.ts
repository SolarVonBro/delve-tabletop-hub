import { OWNERSHIP_LEVELS, createDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import {
  defaultDelveCalendar,
  delveDateFromDayIndex,
  delveDayIndex,
  delveWeekdayOf,
  formatDelveDate,
  normalizeDelveCalendar,
} from '../delve/calendar.js';
import {
  delveExcerpt,
  delveHtmlToText,
  delveImageIds,
  delveMentionIds,
  hasDelveSecretBlocks,
  sanitizeDelveHtml,
  stripDelveSecrets,
} from '../delve/html.js';
import { normalizeEntity, normalizeMapMarker } from '../delve/normalize.js';
import { hashPayload, stableStringify } from '../sync/hash.js';
import { diff3Merge, mergeHtml3, mergePayload3, splitHtmlBlocks } from '../sync/merge.js';
import {
  createCalendarAnchor,
  dayOfWorldTime,
  worldTimeForDay,
  SECONDS_PER_DAY,
} from './calendar.js';
import { delveHtmlToVtt, resolveDelveImages, vttHtmlToDelve } from './htmlBridge.js';
import { applyArticleToJournal, projectJournal } from './journals.js';
import type { LinkResolver } from './links.js';
import {
  markerPayloadFromDelve,
  markerToScenePoint,
  noteFromMarker,
  projectNote,
  scenePointToMarker,
} from './scenes.js';
import {
  createUserDirectory,
  delveVisibilityToOwnership,
  ownershipToDelveVisibility,
} from './visibility.js';

const SECRET_HTML =
  '<p>Город у реки.</p><div data-secret="" class="secret-block"><p>Культ под мостом.</p></div><p>Ярмарка.</p>';

describe('Delve article HTML', () => {
  it('strips GM secret blocks, finds mentions and gallery images, builds excerpts', () => {
    expect(hasDelveSecretBlocks(SECRET_HTML)).toBe(true);
    const readable = stripDelveSecrets(SECRET_HTML);
    expect(readable).not.toContain('Культ');
    expect(readable).toContain('Ярмарка');
    const html =
      '<p><a class="mention" data-entity-id="e1">Ориан</a> и <a class="mention" data-entity-id="e2">Лира</a></p><img data-image-id="img1">';
    expect(delveMentionIds(html)).toEqual(['e1', 'e2']);
    expect(delveImageIds(html)).toEqual(['img1']);
    expect(delveExcerpt('<p>' + 'а'.repeat(400) + '</p>').length).toBeLessThanOrEqual(281);
  });

  it('converts mentions to @UUID links and back, keeping unknown ones intact', () => {
    const resolver: LinkResolver = {
      localRefForDelve: (id) =>
        id === 'e1'
          ? { collection: 'JournalEntry', id: 'J1' }
          : id === 'e2'
            ? { collection: 'Actor', id: 'A2' }
            : null,
      delveIdForLocal: (c, id) =>
        c === 'JournalEntry' && id === 'J1' ? 'e1' : c === 'Actor' && id === 'A2' ? 'e2' : null,
    };
    const delve =
      '<p><a class="mention" data-entity-id="e1">Ориан</a>, <a class="mention" data-entity-id="e2">Лира</a>, <a class="mention" data-entity-id="e9">Чужой</a></p>';
    const vtt = delveHtmlToVtt(delve, resolver);
    expect(vtt).toBe(
      '<p>@UUID[JournalEntry.J1]{Ориан}, @UUID[Actor.A2]{Лира}, <a class="mention" data-entity-id="e9">Чужой</a></p>',
    );
    expect(vttHtmlToDelve(vtt, resolver)).toBe(delve);
    expect(
      resolveDelveImages('<img data-image-id="i1">', (id) => (id === 'i1' ? 'blob:1' : null)),
    ).toBe('<img data-image-id="i1" src="blob:1">');
  });
});

describe('sanitizing untrusted Delve HTML', () => {
  it('keeps TipTap markup and strips every executable construct', () => {
    const tiptap =
      '<h2>Город</h2><p style="text-align: center"><strong>Жирный</strong> <a href="https://example.test/x" target="_blank">ссылка</a></p>' +
      '<div data-secret="" class="secret-block"><p>Тайна</p></div><img data-image-id="i1" alt="карта"><ul><li>a</li></ul>';
    expect(sanitizeDelveHtml(tiptap)).toBe(tiptap);

    const evil = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '<img/onerror=alert(1) src=x>',
      '<a href="javascript:alert(1)">a</a>',
      '<a href="jav&#x09;ascript:alert(1)">b</a>',
      '<a href="javascript&colon;alert(1)">c</a>',
      '<a href=" JaVaScRiPt:alert(1)">d</a>',
      '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
      '<svg><script>alert(1)</script></svg>',
      '<scr<script>ipt>alert(1)</script>',
      '<details open ontoggle="alert(1)">e</details>',
      '<p style="background:url(javascript:alert(1))">f</p>',
      '<object data="x.swf"></object><embed src="x"><form action="https://evil"><input name=a></form>',
      '<img src="data:text/html;base64,PHNjcmlwdD4=">',
    ].join('');
    const clean = sanitizeDelveHtml(evil);
    expect(clean).not.toMatch(
      /<script|onerror|ontoggle|javascript|srcdoc|<iframe|<svg|<object|<embed|<form|<input|data:text/i,
    );
    expect(clean).toContain('<details open>e</details>');
    expect(sanitizeDelveHtml('<img src="data:image/png;base64,AAAA" alt="p">')).toBe(
      '<img src="data:image/png;base64,AAAA" alt="p">',
    );
  });

  it('never throws on malformed entities', () => {
    expect(delveHtmlToText('<p>&#99999999; &#x110000; ok</p>')).toBe('&#99999999; &#x110000; ok');
    expect(() => sanitizeDelveHtml('<a href="&#99999999;">x</a>')).not.toThrow();
  });
});

describe('Delve calendar math', () => {
  it('round-trips day indices with leap years and weekdays', () => {
    const cfg = defaultDelveCalendar();
    for (const d of [
      { year: 1, month: 1, day: 1 },
      { year: 1000, month: 2, day: 29 },
      { year: 1203, month: 12, day: 31 },
      { year: -5, month: 6, day: 15 },
    ]) {
      expect(delveDateFromDayIndex(cfg, delveDayIndex(cfg, d))).toEqual(d);
    }
    expect(delveDayIndex(cfg, { year: 1, month: 1, day: 1 })).toBe(0);
    const a = delveDayIndex(cfg, { year: 1203, month: 1, day: 4 });
    expect(delveWeekdayOf(cfg, delveDateFromDayIndex(cfg, a + 7))).toBe(
      delveWeekdayOf(cfg, { year: 1203, month: 1, day: 4 }),
    );
    expect(formatDelveDate(cfg, { year: 1203, month: 1, day: 4 })).toBe('4 января 1203 г.');
  });

  it('normalizes partial site configs and anchors the VTT world time to Delve days', () => {
    const cfg = normalizeDelveCalendar({
      months: [
        { name: 'Абадиус', length: 31 },
        { name: 'Калистрил', length: 28 },
      ],
      current: { year: 4725, month: 2, day: 40 },
    });
    expect(cfg.current).toEqual({ year: 4725, month: 2, day: 28 });

    const worldTime = 10 * SECONDS_PER_DAY + 13 * 3600; // day 10 of the VTT, 13:00
    const anchor = createCalendarAnchor(500, worldTime);
    expect(dayOfWorldTime(anchor, worldTime)).toBe(500);
    expect(dayOfWorldTime(anchor, worldTime + 12 * 3600)).toBe(501);
    // Delve moved the date by 3 days: the time of day is preserved.
    const moved = worldTimeForDay(anchor, 503, worldTime);
    expect(moved - worldTime).toBe(3 * SECONDS_PER_DAY);
  });
});

describe('three-way merge', () => {
  it('splits HTML into top-level blocks', () => {
    expect(
      splitHtmlBlocks('<p>a</p><div data-secret=""><p>b</p></div>текст<img data-image-id="x">'),
    ).toEqual([
      '<p>a</p>',
      '<div data-secret=""><p>b</p></div>',
      'текст',
      '<img data-image-id="x">',
    ]);
  });

  it('merges independent paragraph edits and reports overlapping ones', () => {
    const base = ['A', 'B', 'C'];
    expect(diff3Merge(base, ['A1', 'B', 'C'], ['A', 'B', 'C1'])).toEqual({
      merged: ['A1', 'B', 'C1'],
      conflicts: 0,
    });
    const both = diff3Merge(base, ['A', 'B-local', 'C'], ['A', 'B-remote', 'C']);
    expect(both.conflicts).toBe(1);
    expect(both.merged).toEqual(['A', 'B-local', 'B-remote', 'C']);

    const html = mergeHtml3('<p>1</p><p>2</p>', '<p>1 VTT</p><p>2</p>', '<p>1</p><p>2 Delve</p>');
    expect(html).toEqual({ html: '<p>1 VTT</p><p>2 Delve</p>', conflicts: 0 });

    const payload = mergePayload3(
      { name: 'Город', html: '<p>a</p><p>b</p>', gmNotes: '' },
      { name: 'Город', html: '<p>a!</p><p>b</p>', gmNotes: 'заметка' },
      { name: 'Столица', html: '<p>a</p><p>b?</p>', gmNotes: '' },
      { htmlFields: ['html'] },
    );
    expect(payload).toEqual({
      merged: { name: 'Столица', html: '<p>a!</p><p>b?</p>', gmNotes: 'заметка' },
      conflicts: [],
    });
  });

  it('hashes payloads independently of key order', () => {
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(hashPayload({ a: 1, b: 2 })).toBe(hashPayload({ b: 2, a: 1 }));
    expect(hashPayload({ a: 1 })).not.toBe(hashPayload({ a: 2 }));
  });
});

describe('visibility ↔ ownership', () => {
  const users = createUserDirectory([
    { id: 'u-gm', delveUid: 'gm' },
    { id: 'u-alice', delveUid: 'alice' },
    { id: 'u-bob', delveUid: 'bob' },
    { id: 'u-local', delveUid: null },
  ]);

  it('maps Delve visibility to VTT ownership and back', () => {
    expect(delveVisibilityToOwnership('members', [], 'gm', users).default).toBe(
      OWNERSHIP_LEVELS.OBSERVER,
    );
    const master = delveVisibilityToOwnership('master', [], 'alice', users);
    expect(master).toEqual({ default: OWNERSHIP_LEVELS.NONE, users: {} });
    const custom = delveVisibilityToOwnership('custom', ['bob', 'stranger'], 'alice', users);
    expect(custom).toEqual({
      default: OWNERSHIP_LEVELS.NONE,
      users: { 'u-bob': OWNERSHIP_LEVELS.OBSERVER, 'u-alice': OWNERSHIP_LEVELS.OWNER },
    });

    expect(
      ownershipToDelveVisibility({ default: OWNERSHIP_LEVELS.OBSERVER, users: {} }, users),
    ).toEqual({ visibility: 'members', allowedUids: [] });
    expect(ownershipToDelveVisibility({ default: 0, users: { 'u-bob': 2 } }, users)).toEqual({
      visibility: 'custom',
      allowedUids: ['bob'],
    });
    expect(ownershipToDelveVisibility({ default: 0, users: {} }, users)).toEqual({
      visibility: 'master',
      allowedUids: [],
    });
  });
});

describe('journals and map pins', () => {
  it('keeps extra VTT pages and round-trips the article payload through a journal', () => {
    const entity = normalizeEntity('e1', {
      type: 'location',
      name: 'Абсалом',
      visibility: 'members',
      createdBy: 'gm',
      updatedAt: 5,
    });
    const payload = { name: 'Абсалом', html: SECRET_HTML, gmNotes: 'Мост заминирован' };
    const sync = {
      delveId: 'e1',
      delveWorldId: 'w',
      delveCollection: 'entities',
      lastSyncedRev: null,
      localHash: null,
      remoteUpdatedAt: 5,
      syncDirection: 'bidirectional' as const,
    };
    const meta = {
      localId: 'J1',
      entity,
      delveWorldId: 'w',
      siteUrl: 'https://example.test/',
      ownership: { default: 2, users: {} },
      folderId: null,
      img: null,
      sync,
      now: 1,
    };
    const journal = applyArticleToJournal(null, payload, meta);
    expect(projectJournal(journal)).toEqual(payload);
    expect(journal.flags.delve).toMatchObject({
      entityId: 'e1',
      url: 'https://example.test/#/w/w/e/e1',
    });

    const extraPage = createDocument('JournalPage', {
      type: 'text',
      name: 'Заметки VTT',
      content: '<p>моё</p>',
    } as never);
    const withExtra = { ...journal, pages: [...journal.pages, extraPage as never] };
    const updated = applyArticleToJournal(withExtra, { ...payload, html: '<p>Новое</p>' }, meta);
    expect(updated.pages).toHaveLength(2);
    expect(projectJournal(updated).html).toBe('<p>Новое</p>');
  });

  it('converts Leaflet CRS.Simple coordinates (y from the bottom) to scene pixels and back', () => {
    const geom = { mapWidth: 2000, mapHeight: 1000, sceneWidth: 4000, sceneHeight: 2000 };
    expect(markerToScenePoint(1000, 0, geom)).toEqual({ x: 0, y: 0 });
    expect(markerToScenePoint(250, 500, geom)).toEqual({ x: 1000, y: 1500 });
    expect(scenePointToMarker(1000, 1500, geom)).toEqual({ lat: 250, lng: 500 });

    const marker = normalizeMapMarker('m1', {
      mapId: 'map',
      name: 'Таверна',
      lat: 250,
      lng: 500,
      shape: 'marker',
      colour: '#ff0000',
      visibility: 'master',
    });
    const payload = markerPayloadFromDelve(marker);
    const note = noteFromMarker(null, marker, payload, geom, 'J1');
    expect(note).toMatchObject({
      x: 1000,
      y: 1500,
      text: 'Таверна',
      hidden: true,
      entryId: 'J1',
      delveMarkerId: 'm1',
      iconTint: '#ff0000',
      icon: 'map-pin',
    });
    expect(noteFromMarker(note, { ...marker, icon: 'beer' }, payload, geom, 'J1').icon).toBe(
      'tankard',
    );
    expect(projectNote(note, geom)).toEqual(payload);
  });
});
