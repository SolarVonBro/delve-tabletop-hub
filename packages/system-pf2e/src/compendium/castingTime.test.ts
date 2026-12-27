import { describe, expect, it, vi } from 'vitest';
import {
  COMPENDIUM_CASTING_TIMES_FORMAT,
  COMPENDIUM_CASTING_TIMES_SCHEMA_VERSION,
  COMPENDIUM_FORMAT,
  COMPENDIUM_SEGMENT_FORMAT,
  CompendiumSearchCore,
  Pf2eBilingualCompendium,
  SEGMENTED_SCHEMA_VERSION,
  SegmentedCompendiumRuntime,
  compendiumIndexFingerprint,
  compendiumSearchCacheKey,
  createCompendiumRuntimeClient,
  decodeCastingTimesIndex,
  decodeFacets,
  encodeFacets,
  extractEntryFacets,
  handleCompendiumRequest,
  normalizeCastingTime,
  normalizeCastingTimeSelection,
  parseCastingTimeKey,
  sortCastingTimes,
  toIndexRow,
  type CompendiumSearchQuery,
  type CompendiumSegmentFile,
  type CompendiumWorkerRequest,
  type Pf2eCompendiumEntry,
  type SegmentedCompendiumIndex,
} from './index.js';
import { makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';
import { LazyPf2eCompendiumStore } from '../ui/lazyCompendiumStore.js';
import { createTestSqliteBackend } from '../../tests/compendiumTestFixtures.js';

function spellEntry(
  index: number,
  time: string | undefined,
  overrides: Partial<Pf2eCompendiumEntry> = {},
): Pf2eCompendiumEntry {
  const base = makeCompendiumEntry(index, {
    id: `spell-${String(index).padStart(4, '0')}`,
    slug: `spell-${index}`,
    category: 'spell',
    nameRu: `Заклинание ${index}`,
    nameEn: `Spell ${index}`,
    level: 2,
    rank: 2,
    traits: ['fire', 'magical'],
    source: 'Player Core',
    system: { time, isCantrip: false, isFocus: false, isRitual: false },
    facets: undefined,
    ...overrides,
  });
  const facets = overrides.facets ?? extractEntryFacets(base);
  return { ...base, facets };
}

function withoutCastingTimeFacet(entry: Pf2eCompendiumEntry): Pf2eCompendiumEntry {
  if (!entry.facets) return entry;
  const { castingTime: _castingTime, ...rest } = entry.facets;
  return { ...entry, facets: rest };
}

const SPELLS: Pf2eCompendiumEntry[] = [
  spellEntry(0, '1', { traits: ['fire'], source: 'Player Core', rank: 1, level: 1 }),
  spellEntry(1, '1 to 3', { traits: ['fire', 'attack'], source: 'Player Core', rank: 1, level: 1 }),
  spellEntry(2, '2', { traits: ['cold'], source: 'Player Core 2', rank: 2, level: 2 }),
  spellEntry(3, '10 minutes', { traits: ['fire'], source: 'Player Core', rank: 3, level: 3 }),
  spellEntry(4, '1 minute', { traits: ['fire'], source: 'Player Core', rank: 4, level: 4 }),
  spellEntry(5, '1 hour', { traits: ['fire'], source: 'Player Core', rank: 5, level: 5 }),
  spellEntry(6, 'reaction', { traits: ['fire'], source: 'Player Core', rank: 2, level: 2 }),
  spellEntry(7, 'free', { traits: ['fire'], source: 'Player Core', rank: 2, level: 2 }),
  spellEntry(8, '1 day', { traits: ['fire'], source: 'Player Core', rank: 2, level: 2 }),
  spellEntry(9, '1 week', { traits: ['fire'], source: 'Player Core', rank: 2, level: 2 }),
  spellEntry(10, undefined, {
    traits: ['fire'],
    source: 'Player Core',
    rank: 2,
    level: 2,
    facets: { hasRu: true, spellCategory: 'spell' },
  }),
];

function searchIds(entries: Pf2eCompendiumEntry[], query: CompendiumSearchQuery): string[] {
  const core = new Pf2eBilingualCompendium(entries);
  return core.search({ ...query, limit: 1000 }).entries.map((entry) => entry.id);
}

interface SidecarFixture {
  readonly indexUrl: string;
  readonly sidecarUrl: string;
  readonly segmentUrl: string;
  readonly index: SegmentedCompendiumIndex;
  readonly indexText: string;
  readonly sidecar: Record<string, unknown>;
  readonly urls: string[];
  readonly fetchImpl: typeof fetch;
}

function buildSidecarFixture(
  rawEntries: readonly Pf2eCompendiumEntry[],
  options: {
    readonly sidecarMutation?: (sidecar: Record<string, unknown>) => Record<string, unknown>;
    readonly omitSidecar?: boolean;
    readonly encodeFacetsInIndex?: boolean;
  } = {},
): SidecarFixture {
  const entries = options.encodeFacetsInIndex
    ? [...rawEntries]
    : rawEntries.map(withoutCastingTimeFacet);
  const indexUrl = 'https://fixture.test/systems/pf2e/compendium.json';
  const sidecarUrl = 'https://fixture.test/systems/pf2e/casting-times.json';
  const segmentUrl = 'https://fixture.test/systems/pf2e/compendium/spell-000.json';
  const sources = [...new Set(entries.map((entry) => entry.source))];
  const counts: Record<string, number> = {};
  for (const entry of entries) counts[entry.category] = (counts[entry.category] ?? 0) + 1;
  const index: SegmentedCompendiumIndex = {
    format: COMPENDIUM_FORMAT,
    schemaVersion: SEGMENTED_SCHEMA_VERSION,
    version: 'fixture-sidecar-1',
    builtAt: '2026-01-01T00:00:00.000Z',
    counts,
    sources,
    segments: [
      {
        file: 'compendium/spell-000.json',
        category: 'spell',
        count: entries.length,
        bytes: 0,
      },
    ],
    rows: entries.map((entry) => toIndexRow(entry, 0, sources.indexOf(entry.source), -1)),
  };
  const segment: CompendiumSegmentFile = {
    format: COMPENDIUM_SEGMENT_FORMAT,
    schemaVersion: SEGMENTED_SCHEMA_VERSION,
    entries: [...entries],
  };
  const indexText = JSON.stringify(index);
  const byEntryId = new Map<string, string>();
  for (const entry of rawEntries) {
    const key = normalizeCastingTime(entry.system?.time);
    if (key) byEntryId.set(entry.id, key);
  }
  const values = sortCastingTimes(byEntryId.values());
  const valueCode = new Map(values.map((value, code) => [value, code]));
  const entriesMap: Record<string, number> = {};
  const absent: string[] = [];
  for (const row of index.rows) {
    if (row[2] !== 'spell') continue;
    const time = byEntryId.get(row[0]);
    if (time) entriesMap[row[0]] = valueCode.get(time)!;
    else absent.push(row[0]);
  }
  const baseSidecar: Record<string, unknown> = {
    format: COMPENDIUM_CASTING_TIMES_FORMAT,
    schemaVersion: COMPENDIUM_CASTING_TIMES_SCHEMA_VERSION,
    sourceVersion: index.version,
    sourceFingerprint: compendiumIndexFingerprint(indexText),
    sourceEntries: index.rows.length,
    values,
    entries: entriesMap,
    absent,
  };
  const sidecar = options.sidecarMutation ? options.sidecarMutation(baseSidecar) : baseSidecar;
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    urls.push(url);
    if (url === indexUrl) {
      return new Response(indexText, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === sidecarUrl && !options.omitSidecar) {
      return new Response(JSON.stringify(sidecar), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === segmentUrl) {
      return new Response(JSON.stringify(segment), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { indexUrl, sidecarUrl, segmentUrl, index, indexText, sidecar, urls, fetchImpl };
}

describe('Exact spell casting time normalization and ordering', () => {
  it('normalizes every real local casting-time value, reaction and free', () => {
    const cases: Array<[string, string]> = [
      ['1', '1'],
      ['2', '2'],
      ['3', '3'],
      ['1 to 3', '1-to-3'],
      ['1 or 2', '1-or-2'],
      ['2 or 3', '2-or-3'],
      ['reaction', 'reaction'],
      ['Reaction', 'reaction'],
      ['free', 'free'],
      ['1 minute', '1-minute'],
      ['5 minutes', '5-minutes'],
      ['10 minutes', '10-minutes'],
      ['30 minutes', '30-minutes'],
      ['1 hour', '1-hour'],
      ['2 hours', '2-hours'],
      ['3 hours', '3-hours'],
      ['4 hours', '4-hours'],
      ['8 hours', '8-hours'],
      ['1 day', '1-day'],
      ['2 days', '2-days'],
      ['3 days', '3-days'],
      ['4 days', '4-days'],
      ['6 days', '6-days'],
      ['7 days', '7-days'],
      ['9 days', '9-days'],
      ['1 week', '1-week'],
      ['2 to 2 rounds', '2-to-2-rounds'],
      ['  1 TO 3  ', '1-to-3'],
    ];
    for (const [raw, expected] of cases) {
      expect(normalizeCastingTime(raw), raw).toBe(expected);
    }
    expect(normalizeCastingTime(undefined)).toBeUndefined();
    expect(normalizeCastingTime(null)).toBeUndefined();
    expect(normalizeCastingTime('')).toBeUndefined();
    expect(normalizeCastingTime('   ')).toBeUndefined();
    expect(normalizeCastingTime(2)).toBeUndefined();
    expect(normalizeCastingTime('1 fortnight')).toBe('1-fortnight');
    expect(
      normalizeCastingTimeSelection(['10-minutes', '1-minute', '10-minutes', ' ', 'bogus']),
    ).toEqual(['1-minute', '10-minutes', 'bogus']);
    expect(normalizeCastingTimeSelection(undefined)).toEqual([]);
  });

  it('keeps 1 action, 1-to-3 and duration values distinct in the facet contract', () => {
    expect(extractEntryFacets(spellEntry(0, '1 to 3')).castingTime).toBe('1-to-3');
    expect(extractEntryFacets(spellEntry(0, '1 to 3')).actionCost).toBe('1');
    expect(extractEntryFacets(spellEntry(0, '1')).castingTime).toBe('1');
    expect(extractEntryFacets(spellEntry(0, '1 minute')).castingTime).toBe('1-minute');
    expect(extractEntryFacets(spellEntry(0, '10 minutes')).castingTime).toBe('10-minutes');
    expect(extractEntryFacets(spellEntry(0, '1 hour')).castingTime).toBe('1-hour');
    expect(extractEntryFacets(spellEntry(0, undefined)).castingTime).toBeUndefined();
    expect(extractEntryFacets(spellEntry(0, undefined)).actionCost).toBeUndefined();
  });

  it('encodes and decodes ct= without breaking old facet codes', () => {
    const facets = extractEntryFacets(spellEntry(0, '1 to 3'));
    const code = encodeFacets(facets);
    expect(code).toContain('ct=1-to-3');
    expect(decodeFacets(code)).toMatchObject({ actionCost: '1', castingTime: '1-to-3' });
    expect(decodeFacets('ru=1|a=1|sc=spell|sd=none')).toEqual({
      hasRu: true,
      actionCost: '1',
      spellCategory: 'spell',
      spellDefense: 'none',
    });
    expect(decodeFacets(encodeFacets({ castingTime: '10-minutes' }))).toEqual({
      castingTime: '10-minutes',
    });
  });

  it('orders options free, reaction, actions, variable actions, rounds, minutes, hours, days', () => {
    expect(
      sortCastingTimes([
        '1-week',
        '10-minutes',
        '2',
        '1-hour',
        '2-to-2-rounds',
        '1-minute',
        '3',
        'reaction',
        '1-or-2',
        '1',
        'free',
        '2-or-3',
        '1-to-3',
        '5-minutes',
        '1-day',
        '2-fortnights',
      ]),
    ).toEqual([
      'free',
      'reaction',
      '1',
      '2',
      '3',
      '1-or-2',
      '1-to-3',
      '2-or-3',
      '2-to-2-rounds',
      '1-minute',
      '5-minutes',
      '10-minutes',
      '1-hour',
      '1-day',
      '1-week',
      '2-fortnights',
    ]);
    expect(parseCastingTimeKey('1-to-3')).toMatchObject({
      kind: 'duration',
      unit: 'action',
      from: 1,
      to: 3,
      connector: 'to',
    });
    expect(parseCastingTimeKey('10-minutes')).toMatchObject({
      kind: 'duration',
      unit: 'minute',
      from: 10,
      to: 10,
    });
    expect(parseCastingTimeKey('2-to-2-rounds')).toMatchObject({
      kind: 'duration',
      unit: 'round',
      from: 2,
      to: 2,
      connector: 'to',
    });
    expect(parseCastingTimeKey('free')).toMatchObject({ kind: 'special', special: 'free' });
    expect(parseCastingTimeKey('2-fortnights')).toEqual({ kind: 'unknown', key: '2-fortnights' });
  });
});

describe('Exact casting-time filters, OR/AND, cache and legacy actionCost', () => {
  it('matches OR inside castingTimes and AND with sources, traits and ranks', () => {
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['1'] })).toEqual([
      'spell-0000',
    ]);
    expect(
      searchIds(SPELLS, { categories: ['spell'], castingTimes: ['1', '1-to-3'] }).sort(),
    ).toEqual(['spell-0000', 'spell-0001']);
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['1-minute'] })).toEqual([
      'spell-0004',
    ]);
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['10-minutes'] })).toEqual([
      'spell-0003',
    ]);
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['1-hour'] })).toEqual([
      'spell-0005',
    ]);
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['reaction'] })).toEqual([
      'spell-0006',
    ]);
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['free'] })).toEqual([
      'spell-0007',
    ]);
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['missing'] })).toEqual([]);

    expect(
      searchIds(SPELLS, {
        categories: ['spell'],
        castingTimes: ['1', '1-to-3'],
        sources: ['Player Core'],
        traits: ['fire'],
        spellRanks: [1],
      }).sort(),
    ).toEqual(['spell-0000', 'spell-0001']);
    expect(
      searchIds(SPELLS, {
        categories: ['spell'],
        castingTimes: ['2'],
        sources: ['Player Core'],
      }),
    ).toEqual([]);
    expect(
      searchIds(SPELLS, {
        categories: ['spell'],
        castingTimes: ['10-minutes'],
        spellRanks: [4],
      }),
    ).toEqual([]);
    expect(
      searchIds(SPELLS, {
        categories: ['spell'],
        castingTimes: ['10-minutes'],
        spellRanks: [3],
        traits: ['fire'],
      }),
    ).toEqual(['spell-0003']);

    // Missing exact time is never matched by a time filter or invented as two actions.
    expect(searchIds(SPELLS, { categories: ['spell'] })).toContain('spell-0010');
    expect(searchIds(SPELLS, { categories: ['spell'], castingTimes: ['2'] })).not.toContain(
      'spell-0010',
    );
  });

  it('preserves the previous actionCost semantics and legacy buckets', () => {
    expect(searchIds(SPELLS, { categories: ['spell'], actionCosts: ['1'] }).sort()).toEqual([
      'spell-0000',
      'spell-0001',
    ]);
    expect(
      searchIds(SPELLS, { categories: ['spell'], actionCosts: ['exploration'] }).sort(),
    ).toEqual(['spell-0003', 'spell-0004', 'spell-0005', 'spell-0008']);
    // 1 week had no actionCost before and stays outside the old actionCost buckets.
    expect(
      searchIds(SPELLS, { categories: ['spell'], actionCosts: ['1', '2', '3'] }),
    ).not.toContain('spell-0009');
  });

  it('normalizes the cache key by order and duplicates and caches filtered results', () => {
    const a = compendiumSearchCacheKey({
      categories: ['spell'],
      castingTimes: ['10-minutes', '1-minute', '10-minutes'],
    });
    const b = compendiumSearchCacheKey({
      categories: ['spell'],
      castingTimes: [' 1-minute ', '10-minutes'],
    });
    expect(a).toBe(b);
    expect(a).not.toBe(
      compendiumSearchCacheKey({ categories: ['spell'], castingTimes: ['1-minute'] }),
    );
    expect(compendiumSearchCacheKey({ castingTimes: [] })).toBe(compendiumSearchCacheKey({}));

    const core = new CompendiumSearchCore(SPELLS);
    expect(
      core.search({ categories: ['spell'], castingTimes: ['10-minutes', '1-minute'] }).totalMatches,
    ).toBe(2);
    expect(core.searchResultBuilds).toBe(1);
    expect(
      core.search({ categories: ['spell'], castingTimes: ['1-minute', '10-minutes', '1-minute'] })
        .totalMatches,
    ).toBe(2);
    expect(core.searchResultBuilds).toBe(1);
    const page = core.search({
      categories: ['spell'],
      castingTimes: ['1', '1-to-3', '2'],
      offset: 1,
      limit: 2,
    });
    expect(page.totalMatches).toBe(3);
    expect(page.entries.map((entry) => entry.id)).toEqual(['spell-0001', 'spell-0002']);
    expect(core.searchResultBuilds).toBe(2);
  });
});

describe('Exact casting-time sidecar index compatibility and staleness', () => {
  it('decodes a valid sidecar and rejects malformed or stale data directly', () => {
    const fixture = buildSidecarFixture(SPELLS);
    const expected = {
      version: 'fixture-sidecar-1',
      fingerprint: compendiumIndexFingerprint(fixture.indexText),
      entryCount: fixture.index.rows.length,
    };
    const decoded = decodeCastingTimesIndex(fixture.sidecar, expected);
    expect(decoded?.get('spell-0000')).toBe('1');
    expect(decoded?.get('spell-0001')).toBe('1-to-3');
    expect(
      decodeCastingTimesIndex({ ...fixture.sidecar, sourceVersion: 'stale' }, expected),
    ).toBeNull();
    expect(
      decodeCastingTimesIndex({ ...fixture.sidecar, sourceFingerprint: 'stale' }, expected),
    ).toBeNull();
    expect(
      decodeCastingTimesIndex({ ...fixture.sidecar, sourceEntries: 999 }, expected),
    ).toBeNull();
    expect(
      decodeCastingTimesIndex({ ...fixture.sidecar, values: ['not normalized'] }, expected),
    ).toBeNull();
  });

  it('loads the sidecar bound to version/fingerprint and filters without loading segments', async () => {
    const fixture = buildSidecarFixture(SPELLS);
    const runtime = new SegmentedCompendiumRuntime(fixture.fetchImpl);
    const info = await runtime.load(fixture.indexUrl);
    expect(info.castingTimeSource).toBe('sidecar');
    expect(fixture.urls).toEqual([fixture.indexUrl, fixture.sidecarUrl]);
    expect(runtime.getFacetCatalog().castingTimes).toEqual(
      sortCastingTimes([
        '1',
        '1-to-3',
        '2',
        '10-minutes',
        '1-minute',
        '1-hour',
        'reaction',
        'free',
        '1-day',
        '1-week',
      ]),
    );
    const oneToThree = runtime.search({ categories: ['spell'], castingTimes: ['1-to-3'] });
    expect(oneToThree.entries.map((entry) => entry.id)).toEqual(['spell-0001']);
    expect(oneToThree.entries[0]?.facets?.castingTime).toBe('1-to-3');
    expect(
      runtime.search({ categories: ['spell'], castingTimes: ['1'] }).entries.map((e) => e.id),
    ).toEqual(['spell-0000']);
    expect(fixture.urls.some((url) => url.includes('/compendium/'))).toBe(false);
  });

  it('ignores absent, stale and malformed sidecars while keeping legacy actionCost working', async () => {
    const variants = [
      buildSidecarFixture(SPELLS, { omitSidecar: true }),
      buildSidecarFixture(SPELLS, {
        sidecarMutation: (sidecar) => ({ ...sidecar, sourceVersion: 'old-version' }),
      }),
      buildSidecarFixture(SPELLS, {
        sidecarMutation: (sidecar) => ({ ...sidecar, sourceFingerprint: 'deadbeef' }),
      }),
      buildSidecarFixture(SPELLS, {
        sidecarMutation: (sidecar) => ({ ...sidecar, entries: { 'spell-0000': 99 } }),
      }),
    ];
    for (const fixture of variants) {
      const runtime = new SegmentedCompendiumRuntime(fixture.fetchImpl);
      const info = await runtime.load(fixture.indexUrl);
      expect(info.castingTimeSource).toBe('none');
      expect(runtime.getFacetCatalog().castingTimes).toEqual([]);
      expect(runtime.search({ categories: ['spell'], castingTimes: ['1'] }).totalMatches).toBe(0);
      expect(
        runtime.search({ categories: ['spell'], actionCosts: ['1'] }).entries.map((e) => e.id),
      ).toEqual(['spell-0000', 'spell-0001']);
      expect(runtime.search({ categories: ['spell'], castingTimes: ['1'] }).totalMatches).toBe(0);
      expect(fixture.urls.some((url) => url.includes('/compendium/'))).toBe(false);
    }
  });

  it('uses complete ct= directly from a new index without requesting a sidecar', async () => {
    const timedSpells = SPELLS.filter((entry) => normalizeCastingTime(entry.system?.time));
    const fixture = buildSidecarFixture(
      timedSpells.map((entry) => ({
        ...entry,
        facets: {
          ...(entry.facets ?? {}),
          castingTime: normalizeCastingTime(entry.system?.time),
        },
      })),
      { encodeFacetsInIndex: true },
    );
    const runtime = new SegmentedCompendiumRuntime(fixture.fetchImpl);
    const info = await runtime.load(fixture.indexUrl);
    expect(info.castingTimeSource).toBe('index');
    expect(fixture.urls).toEqual([fixture.indexUrl]);
    expect(
      runtime.search({ categories: ['spell'], castingTimes: ['1-to-3'] }).entries.map((e) => e.id),
    ).toEqual(['spell-0001']);
  });

  it('rejects a partially populated inline ct= facet instead of hiding unindexed spells', async () => {
    const fixture = buildSidecarFixture(
      SPELLS.map((entry) =>
        entry.id === 'spell-0001' || entry.id === 'spell-0010'
          ? entry
          : {
              ...entry,
              facets: {
                ...(entry.facets ?? {}),
                castingTime: normalizeCastingTime(entry.system?.time),
              },
            },
      ),
      { encodeFacetsInIndex: true, omitSidecar: true },
    );
    const runtime = new SegmentedCompendiumRuntime(fixture.fetchImpl);
    const info = await runtime.load(fixture.indexUrl);
    expect(info.castingTimeSource).toBe('none');
    expect(runtime.getFacetCatalog().castingTimes).toEqual([]);
    expect(runtime.search({ categories: ['spell'], castingTimes: ['1-to-3'] }).totalMatches).toBe(
      0,
    );
    expect(
      runtime.search({ categories: ['spell'], actionCosts: ['1'] }).entries.map((e) => e.id),
    ).toEqual(['spell-0000', 'spell-0001']);
  });

  it('fills a partial inline ct= facet from a complete validated sidecar', async () => {
    const fixture = buildSidecarFixture(
      SPELLS.map((entry) =>
        entry.id === 'spell-0000'
          ? {
              ...entry,
              facets: {
                ...(entry.facets ?? {}),
                castingTime: '1',
              },
            }
          : entry,
      ),
      { encodeFacetsInIndex: true },
    );
    const runtime = new SegmentedCompendiumRuntime(fixture.fetchImpl);
    const info = await runtime.load(fixture.indexUrl);
    expect(info.castingTimeSource).toBe('sidecar');
    expect(fixture.urls).toEqual([fixture.indexUrl, fixture.sidecarUrl]);
    expect(runtime.getFacetCatalog().castingTimes).toEqual(
      sortCastingTimes([
        '1',
        '1-to-3',
        '2',
        '10-minutes',
        '1-minute',
        '1-hour',
        'reaction',
        'free',
        '1-day',
        '1-week',
      ]),
    );
    expect(
      runtime.search({ categories: ['spell'], castingTimes: ['1-to-3'] }).entries.map((e) => e.id),
    ).toEqual(['spell-0001']);
  });

  it('rejects incomplete, unknown-id and duplicate-source sidecars', async () => {
    const missingEntry = buildSidecarFixture(SPELLS, {
      sidecarMutation: (sidecar) => {
        const entries = { ...(sidecar.entries as Record<string, number>) };
        delete entries['spell-0001'];
        return { ...sidecar, entries };
      },
    });
    const unknownEntry = buildSidecarFixture(SPELLS, {
      sidecarMutation: (sidecar) => ({
        ...sidecar,
        entries: { ...(sidecar.entries as Record<string, number>), 'unknown-spell': 0 },
      }),
    });
    const overlappingAbsent = buildSidecarFixture(SPELLS, {
      sidecarMutation: (sidecar) => ({
        ...sidecar,
        absent: [...(sidecar.absent as string[]), 'spell-0000'],
      }),
    });
    for (const fixture of [missingEntry, unknownEntry, overlappingAbsent]) {
      const runtime = new SegmentedCompendiumRuntime(fixture.fetchImpl);
      const info = await runtime.load(fixture.indexUrl);
      expect(info.castingTimeSource).toBe('none');
      expect(runtime.getFacetCatalog().castingTimes).toEqual([]);
      expect(runtime.search({ categories: ['spell'], castingTimes: ['1-to-3'] }).totalMatches).toBe(
        0,
      );
      expect(runtime.search({ categories: ['spell'] }).totalMatches).toBe(SPELLS.length);
    }

    const duplicateFixture = buildSidecarFixture(SPELLS);
    const duplicateIndex = {
      ...duplicateFixture.index,
      rows: [...duplicateFixture.index.rows, duplicateFixture.index.rows[0]!],
    };
    const duplicateText = JSON.stringify(duplicateIndex);
    let duplicateSidecarFetched = false;
    const duplicateFetch = (async (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === duplicateFixture.indexUrl) {
        return new Response(duplicateText, { status: 200 });
      }
      if (url === duplicateFixture.sidecarUrl) {
        duplicateSidecarFetched = true;
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;
    const duplicateRuntime = new SegmentedCompendiumRuntime(duplicateFetch);
    const duplicateInfo = await duplicateRuntime.load(duplicateFixture.indexUrl);
    expect(duplicateInfo.castingTimeSource).toBe('none');
    expect(duplicateSidecarFetched).toBe(false);
    expect(duplicateRuntime.getFacetCatalog().castingTimes).toEqual([]);
  });

  it('never invents a time for a spell explicitly covered as absent', async () => {
    const fixture = buildSidecarFixture(SPELLS);
    const runtime = new SegmentedCompendiumRuntime(fixture.fetchImpl);
    const info = await runtime.load(fixture.indexUrl);
    expect(info.castingTimeSource).toBe('sidecar');
    const absent = runtime.summaries().find((entry) => entry.id === 'spell-0010');
    expect(absent?.facets?.castingTime).toBeUndefined();
    expect(
      runtime.search({ categories: ['spell'], castingTimes: ['2'] }).entries.map((e) => e.id),
    ).not.toContain('spell-0010');
  });
});

describe('Exact casting-time parity across core, inline, Worker and SQLite', () => {
  it('supports core, inline runtime and Worker with identical results', async () => {
    const core = new Pf2eBilingualCompendium(SPELLS).search({
      categories: ['spell'],
      castingTimes: ['10-minutes', '1-minute'],
    });
    expect(core.totalMatches).toBe(2);

    const inlineFixture = buildSidecarFixture(SPELLS);
    const inline = createCompendiumRuntimeClient({
      fetchImpl: inlineFixture.fetchImpl,
      workerFactory: null,
    });
    const inlineInfo = await inline.load(inlineFixture.indexUrl);
    expect(inlineInfo.castingTimeSource).toBe('sidecar');
    const inlineRes = await inline.search({
      categories: ['spell'],
      castingTimes: ['10-minutes', '1-minute'],
    });
    expect(inlineRes.entries.map((entry) => entry.id).sort()).toEqual(['spell-0003', 'spell-0004']);
    expect(inlineFixture.urls.some((url) => url.includes('/compendium/'))).toBe(false);

    const workerFixture = buildSidecarFixture(SPELLS);
    const workerRuntime = new SegmentedCompendiumRuntime(workerFixture.fetchImpl);
    const sentOps: string[] = [];
    const worker = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage(message: CompendiumWorkerRequest) {
        const cloned = structuredClone(message);
        sentOps.push(cloned.op);
        void handleCompendiumRequest(workerRuntime, cloned).then(
          (result) =>
            this.onmessage?.({
              data: { id: cloned.id, ok: true, result: structuredClone(result) },
            }),
          (err: unknown) =>
            this.onmessage?.({
              data: {
                id: cloned.id,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              },
            }),
        );
      },
      terminate: () => {},
    };
    const viaWorker = createCompendiumRuntimeClient({
      fetchImpl: workerFixture.fetchImpl,
      workerFactory: () => worker as unknown as Worker,
    });
    const workerInfo = await viaWorker.load(workerFixture.indexUrl);
    expect(workerInfo.castingTimeSource).toBe('sidecar');
    const workerRes = await viaWorker.search({
      categories: ['spell'],
      castingTimes: ['10-minutes', '1-minute'],
    });
    expect(workerRes.entries.map((entry) => entry.id).sort()).toEqual(['spell-0003', 'spell-0004']);
    expect(workerFixture.urls.some((url) => url.includes('/compendium/'))).toBe(false);
    expect(sentOps).toContain('load');
    expect(sentOps).toContain('search');
  });

  it('applies castingTimes in SQLite FTS5 post-filter before pagination and caches normalized queries', async () => {
    const entries = [
      ...Array.from({ length: 5 }, (_, index) =>
        spellEntry(index, '1', {
          id: `sqlite-one-${index}`,
          slug: `sqlite-one-${index}`,
          nameEn: `Spell One ${index}`,
          nameRu: `Заклинание Один ${index}`,
        }),
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        spellEntry(100 + index, '10 minutes', {
          id: `sqlite-ten-${index}`,
          slug: `sqlite-ten-${index}`,
          nameEn: `Spell Ten ${index}`,
          nameRu: `Заклинание Десять ${index}`,
        }),
      ),
    ];
    const fixture = buildSidecarFixture(entries);
    const backend = createTestSqliteBackend(entries, { seededVersion: null });
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      backend,
      versionStamp: '1.7.0',
    });
    const searchSpy = vi.spyOn(backend, 'search');
    const first = await store.searchEntries({
      text: 'spell',
      categories: ['spell'],
      castingTimes: ['1'],
      limit: 2,
      offset: 0,
    });
    expect(first.backend).toBe('sqlite-fts5');
    expect(first.totalMatches).toBe(5);
    expect(first.entries.map((entry) => entry.id)).toEqual(['sqlite-one-0', 'sqlite-one-1']);
    const callsAfterFirst = searchSpy.mock.calls.length;

    const second = await store.searchEntries({
      text: 'spell',
      categories: ['spell'],
      castingTimes: [' 1 ', '1'],
      limit: 2,
      offset: 2,
    });
    expect(second.totalMatches).toBe(5);
    expect(second.entries.map((entry) => entry.id)).toEqual(['sqlite-one-2', 'sqlite-one-3']);
    expect(searchSpy.mock.calls.length).toBe(callsAfterFirst);

    const other = await store.searchEntries({
      text: 'spell',
      categories: ['spell'],
      castingTimes: ['10-minutes'],
      limit: 1,
      offset: 0,
    });
    expect(other.backend).toBe('sqlite-fts5');
    expect(other.totalMatches).toBe(5);
    expect(other.entries.map((entry) => entry.id)).toEqual(['sqlite-ten-0']);
    expect(searchSpy.mock.calls.length).toBeGreaterThan(callsAfterFirst);
    expect(fixture.urls.some((url) => url.includes('/compendium/'))).toBe(false);
    store.dispose();
  });
});

describe('SQLite invalidation tracks the exact casting-time data across runs', () => {
  const exactOneToThree: CompendiumSearchQuery = {
    text: 'spell',
    categories: ['spell'],
    castingTimes: ['1-to-3'],
    sortBy: 'name-asc',
    limit: 100,
  };

  function persistentBackend() {
    const backend = createTestSqliteBackend([], { seededVersion: null });
    let seedCalls = 0;
    const originalSeed = backend.seedPack.bind(backend);
    vi.spyOn(backend, 'seedPack').mockImplementation(async (packKey, version, records) => {
      seedCalls++;
      await originalSeed(packKey, version, records);
    });
    return { backend, seedCalls: () => seedCalls };
  }

  async function runSqlite(
    fixture: SidecarFixture,
    backend: ReturnType<typeof createTestSqliteBackend>,
    query: CompendiumSearchQuery,
  ) {
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      backend,
      versionStamp: '1.7.0',
    });
    const result = await store.searchEntries(query);
    store.dispose();
    return result;
  }

  async function runMemory(fixture: SidecarFixture, query: CompendiumSearchQuery) {
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      versionStamp: '1.7.0',
    });
    const result = await store.searchEntries(query);
    store.dispose();
    return result;
  }

  async function expectParity(
    fixture: SidecarFixture,
    backend: ReturnType<typeof createTestSqliteBackend>,
    query: CompendiumSearchQuery,
  ) {
    const sqlite = await runSqlite(fixture, backend, query);
    const memory = await runMemory(fixture, query);
    expect(sqlite.backend).toBe('sqlite-fts5');
    expect(memory.backend).toBe('memory');
    expect(sqlite.totalMatches).toBe(memory.totalMatches);
    expect(sqlite.entries.map((entry) => entry.id)).toEqual(
      memory.entries.map((entry) => entry.id),
    );
    return sqlite;
  }

  it('A: seeds without a sidecar, then reseeds when a valid sidecar appears and stays stable', async () => {
    const { backend, seedCalls } = persistentBackend();
    const first = buildSidecarFixture(SPELLS, { omitSidecar: true });
    const firstResult = await expectParity(first, backend, exactOneToThree);
    expect(firstResult.totalMatches).toBe(0);
    expect(seedCalls()).toBe(1);

    const second = buildSidecarFixture(SPELLS);
    const secondResult = await expectParity(second, backend, exactOneToThree);
    expect(secondResult.totalMatches).toBe(1);
    expect(secondResult.entries.map((entry) => entry.id)).toEqual(['spell-0001']);
    expect(seedCalls()).toBe(2);

    const third = buildSidecarFixture(SPELLS);
    await expectParity(third, backend, exactOneToThree);
    expect(seedCalls()).toBe(2);
  });

  it('B: reseeds when a previously valid sidecar disappears', async () => {
    const { backend, seedCalls } = persistentBackend();
    const first = buildSidecarFixture(SPELLS);
    const firstResult = await expectParity(first, backend, exactOneToThree);
    expect(firstResult.totalMatches).toBe(1);
    expect(seedCalls()).toBe(1);

    const second = buildSidecarFixture(SPELLS, { omitSidecar: true });
    const secondResult = await expectParity(second, backend, exactOneToThree);
    expect(secondResult.totalMatches).toBe(0);
    expect(seedCalls()).toBe(2);

    const legacyQuery: CompendiumSearchQuery = {
      text: 'spell',
      categories: ['spell'],
      actionCosts: ['1'],
      sortBy: 'name-asc',
      limit: 100,
    };
    const legacy = await expectParity(second, backend, legacyQuery);
    expect(legacy.entries.map((entry) => entry.id)).toEqual(['spell-0000', 'spell-0001']);

    const third = buildSidecarFixture(SPELLS, { omitSidecar: true });
    await expectParity(third, backend, exactOneToThree);
    expect(seedCalls()).toBe(2);
  });

  it('C: reseeds when a valid sidecar is replaced by another valid exact-time mapping', async () => {
    const { backend, seedCalls } = persistentBackend();
    const first = buildSidecarFixture(SPELLS);
    const firstResult = await expectParity(first, backend, exactOneToThree);
    expect(firstResult.totalMatches).toBe(1);
    expect(seedCalls()).toBe(1);

    const changed = buildSidecarFixture(SPELLS, {
      sidecarMutation: (sidecar) => {
        const values = sidecar.values as string[];
        const entries = { ...(sidecar.entries as Record<string, number>) };
        entries['spell-0001'] = values.indexOf('2');
        return { ...sidecar, entries };
      },
    });
    const query: CompendiumSearchQuery = {
      text: 'spell',
      categories: ['spell'],
      castingTimes: ['2'],
      sortBy: 'name-asc',
      limit: 100,
    };
    const result = await expectParity(changed, backend, query);
    expect(result.entries.map((entry) => entry.id)).toEqual(['spell-0001', 'spell-0002']);
    expect(seedCalls()).toBe(2);
    const oldValue = await expectParity(changed, backend, exactOneToThree);
    expect(oldValue.totalMatches).toBe(0);

    const again = buildSidecarFixture(SPELLS, {
      sidecarMutation: (sidecar) => {
        const values = sidecar.values as string[];
        const entries = { ...(sidecar.entries as Record<string, number>) };
        entries['spell-0001'] = values.indexOf('2');
        return { ...sidecar, entries };
      },
    });
    await expectParity(again, backend, query);
    expect(seedCalls()).toBe(2);
  });

  it('D: reseeds when a stale sidecar is replaced by a valid one', async () => {
    const { backend, seedCalls } = persistentBackend();
    const stale = buildSidecarFixture(SPELLS, {
      sidecarMutation: (sidecar) => ({ ...sidecar, sourceVersion: 'stale-version' }),
    });
    const staleResult = await expectParity(stale, backend, exactOneToThree);
    expect(staleResult.totalMatches).toBe(0);
    expect(seedCalls()).toBe(1);

    const valid = buildSidecarFixture(SPELLS);
    const validResult = await expectParity(valid, backend, exactOneToThree);
    expect(validResult.totalMatches).toBe(1);
    expect(validResult.entries.map((entry) => entry.id)).toEqual(['spell-0001']);
    expect(seedCalls()).toBe(2);
  });
});
