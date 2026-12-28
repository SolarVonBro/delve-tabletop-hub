import { describe, expect, it, vi } from 'vitest';
import {
  PF2E_CORE_COMPENDIUM_ENTRIES,
  Pf2eBilingualCompendium,
  SegmentedCompendiumRuntime,
  castingTimesDataId,
  createCompendiumRuntimeClient,
  extractEntryFacets,
  formatTraitLabel,
  handleCompendiumRequest,
  type CompendiumWorkerRequest,
  type CompendiumWorkerResponse,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';
import {
  buildSegmentedCompendiumFixture,
  createTestSqliteBackend,
  makeCompendiumEntries,
  makeCompendiumEntry,
} from '../../tests/compendiumTestFixtures.js';
import { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';

function schema1Fetch(entries: readonly Pf2eCompendiumEntry[]): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(entries), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;
}

const parityEntries: Pf2eCompendiumEntry[] = [
  makeCompendiumEntry(0, {
    id: 'parity-0',
    nameRu: 'Паритет Альфа',
    nameEn: 'Zqxparity Alpha',
    level: 2,
    traits: ['fire'],
  }),
  makeCompendiumEntry(1, {
    id: 'parity-1',
    nameRu: 'Паритет Бета',
    nameEn: 'Zqxparity Beta',
    level: 1,
    traits: ['cold'],
  }),
  makeCompendiumEntry(2, {
    id: 'parity-2',
    nameRu: 'Паритет Гамма',
    nameEn: 'Zqxparity Gamma',
    level: 3,
    traits: ['fire', 'attack'],
    category: 'weapon',
  }),
  makeCompendiumEntry(3, {
    id: 'parity-3',
    nameRu: 'Паритет Дельта',
    nameEn: 'Zqxparity Delta',
    level: 4,
    traits: ['cold'],
    category: 'armor',
  }),
  makeCompendiumEntry(4, {
    id: 'parity-4',
    nameRu: 'Паритет Эпсилон',
    nameEn: 'Zqxparity Epsilon',
    level: 5,
    traits: ['fire', 'cold'],
  }),
  makeCompendiumEntry(5, {
    id: 'parity-5',
    nameRu: 'Паритет Зета',
    nameEn: 'Zqxparity Zeta',
    level: 6,
    traits: ['water'],
  }),
];

class InProcessWorker {
  onmessage: ((ev: MessageEvent<CompendiumWorkerResponse>) => void) | null = null;
  onerror: ((ev: { preventDefault?: () => void; message?: string }) => void) | null = null;
  terminated = false;
  private readonly runtime: SegmentedCompendiumRuntime;

  constructor(fetchImpl: typeof fetch) {
    this.runtime = new SegmentedCompendiumRuntime(fetchImpl);
  }

  postMessage(message: CompendiumWorkerRequest): void {
    const req = JSON.parse(JSON.stringify(message)) as CompendiumWorkerRequest;
    queueMicrotask(() => {
      if (this.terminated) return;
      handleCompendiumRequest(this.runtime, req).then(
        (result) =>
          this.onmessage?.({
            data: { id: req.id, ok: true, result },
          } as MessageEvent<CompendiumWorkerResponse>),
        (error: unknown) =>
          this.onmessage?.({
            data: {
              id: req.id,
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            },
          } as MessageEvent<CompendiumWorkerResponse>),
      );
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('LazyPf2eCompendiumStore SQLite pagination and correctness', () => {
  it('finds and counts matches beyond the old early FTS limit', async () => {
    const entries = makeCompendiumEntries(1200, (index) => ({
      id: `goblin-${String(index).padStart(4, '0')}`,
      nameRu: `Гоблин ${index}`,
      nameEn: `Goblin ${index}`,
      traits: index === 1100 ? ['target', 'fire'] : ['fire'],
    }));
    const fixture = buildSegmentedCompendiumFixture(entries);
    const backend = createTestSqliteBackend(entries, {
      seededVersion: '1.7.0+fixture-1+search-v2',
    });
    const store = new LazyPf2eCompendiumStore({
      backend,
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      versionStamp: '1.7.0',
    });
    const result = await store.searchEntries({
      text: 'goblin',
      traits: ['target'],
      limit: 10,
    });
    expect(result.backend).toBe('sqlite-fts5');
    expect(result.totalMatches).toBe(1);
    expect(result.entries.map((entry) => entry.id)).toEqual(['goblin-1100']);
    // The full FTS candidate list was exhausted in batches, not truncated at one shortcut.
    expect(backend.searchCalls.length).toBeGreaterThan(2);

    const paged = await store.searchEntries({
      text: 'goblin',
      traits: ['fire'],
      offset: 250,
      limit: 100,
    });
    expect(paged.totalMatches).toBe(1200);
    expect(paged.entries).toHaveLength(100);
    expect(paged.entries[0]?.id).toBe('goblin-0250');
    expect(paged.entries.at(-1)?.id).toBe('goblin-0349');

    const legacyLimit = await store.searchEntries({ text: 'goblin', limit: 10 });
    expect(legacyLimit.entries).toHaveLength(10);
    expect(legacyLimit.totalMatches).toBe(1200);
    store.dispose();
  });

  it('falls back once to the shared runtime when FTS pagination cannot advance', async () => {
    const entries = [
      ...makeCompendiumEntries(600, (index) => ({ id: `stuck-${index}` })),
      makeCompendiumEntry(0, {
        id: 'fallback-0',
        nameRu: 'Уникальный Фолбэк',
        nameEn: 'Zqxfallback Unique',
      }),
    ];
    const fixture = buildSegmentedCompendiumFixture(entries);
    const backend = createTestSqliteBackend(entries, {
      seededVersion: '1.7.0+fixture-1+search-v2',
    });
    backend.search = async (_packKey, query) => {
      backend.searchCalls.push({ ...query });
      return backend.records.slice(0, 500);
    };
    const store = new LazyPf2eCompendiumStore({
      backend,
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      versionStamp: '1.7.0',
    });
    const result = await store.searchEntries({ text: 'zqxfallback' });
    expect(result.entries.map((entry) => entry.id)).toEqual(['fallback-0']);
    expect(result.backend).toBe('memory');
    expect(backend.searchCalls.length).toBeLessThanOrEqual(2);
    store.dispose();
  });

  it('does not retry a rejected FTS search endlessly and uses the fallback once', async () => {
    const entries = [
      makeCompendiumEntry(0, {
        id: 'fallback-error',
        nameRu: 'Ошибка Фолбэк',
        nameEn: 'Zqxerror Unique',
      }),
    ];
    const backend = createTestSqliteBackend(entries, { seededVersion: '1.7.0+core' });
    let attempts = 0;
    backend.search = async () => {
      attempts++;
      throw new Error('FTS unavailable');
    };
    const store = new LazyPf2eCompendiumStore({
      backend,
      compendiumUrl: 'https://fixture.test/systems/pf2e/compendium.json',
      fetchImpl: schema1Fetch(entries),
      versionStamp: '1.7.0',
    });
    const result = await store.searchEntries({ text: 'zqxerror' });
    expect(result.entries.map((entry) => entry.id)).toEqual(['fallback-error']);
    expect(result.backend).toBe('memory');
    expect(attempts).toBe(1);
    store.dispose();
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('LazyPf2eCompendiumStore SQLite index versioning and readiness', () => {
  const coreEntries = [...PF2E_CORE_COMPENDIUM_ENTRIES];
  const coreCastingTimes = new Map<string, string>();
  for (const entry of coreEntries) {
    if (entry.category !== 'spell') continue;
    const castingTime = entry.facets?.castingTime ?? extractEntryFacets(entry).castingTime;
    if (castingTime) coreCastingTimes.set(entry.id, castingTime);
  }
  const CORE_STAMP =
    `1.7.0+core+search-v3+` +
    castingTimesDataId(coreCastingTimes.size > 0 ? 'index' : 'none', coreCastingTimes);
  const sampleText = coreEntries[0]!.nameEn;

  it('reseeds the SQLite index when the stored search schema stamp is old', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: '1.7.0+core' });
    const seedSpy = vi.spyOn(backend, 'seedPack');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    await store.ensureLoaded();
    expect(seedSpy).toHaveBeenCalledTimes(1);
    expect(seedSpy.mock.calls[0]?.[1]).toBe(CORE_STAMP);
    expect(backend.records).toHaveLength(coreEntries.length);
    expect((await store.searchEntries({ text: sampleText })).backend).toBe('sqlite-fts5');
    store.dispose();
  });

  it('upgrades an old search-v2 index so slug and Russian trait labels are searchable', async () => {
    const entries = [
      makeCompendiumEntry(0, {
        id: 'slug-0',
        slug: 'zqxunique-slug',
        nameRu: 'Огненный шар',
        nameEn: 'Custom Fireball',
        traits: ['fire'],
      }),
      makeCompendiumEntry(1, {
        id: 'slug-1',
        slug: 'other-item',
        nameRu: 'Другой предмет',
        nameEn: 'Other Item',
        traits: ['cold'],
      }),
    ];
    const fixture = buildSegmentedCompendiumFixture(entries);
    const backend = createTestSqliteBackend(entries, {
      seededVersion: '1.7.0+fixture-1+search-v2+ct:none',
    });
    const seedSpy = vi.spyOn(backend, 'seedPack');
    const store = new LazyPf2eCompendiumStore({
      backend,
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      versionStamp: '1.7.0',
    });

    const state = await store.ensureLoaded();
    expect(state.content).toBe('full');
    expect(seedSpy).toHaveBeenCalledTimes(1);
    expect(seedSpy.mock.calls[0]?.[1]).toContain('+search-v3+');

    const ruTrait = formatTraitLabel('fire', 'ru');
    expect(backend.records.find((it) => it.id === 'slug-0')?.description).toContain(
      'zqxunique-slug',
    );
    expect(backend.records.find((it) => it.id === 'slug-0')?.description).toContain(ruTrait);

    const bySlug = await store.searchEntries({ text: 'zqxunique-slug', limit: 10 });
    expect(bySlug.backend).toBe('sqlite-fts5');
    expect(bySlug.entries.map((it) => it.id)).toEqual(['slug-0']);
    const byTrait = await store.searchEntries({ text: ruTrait, limit: 10 });
    expect(byTrait.backend).toBe('sqlite-fts5');
    expect(byTrait.entries.map((it) => it.id)).toContain('slug-0');
    store.dispose();
  });

  it('does not reseed when the stamp is current and the stored count is complete', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: CORE_STAMP });
    const seedSpy = vi.spyOn(backend, 'seedPack');
    const countSpy = vi.spyOn(backend, 'count');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    await store.ensureLoaded();
    expect(seedSpy).not.toHaveBeenCalled();
    expect(countSpy).toHaveBeenCalled();
    expect((await store.searchEntries({ text: sampleText })).backend).toBe('sqlite-fts5');
    store.dispose();
  });

  it('reseeds an empty index even when the stamp is current', async () => {
    const backend = createTestSqliteBackend([], { seededVersion: CORE_STAMP });
    const seedSpy = vi.spyOn(backend, 'seedPack');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    await store.ensureLoaded();
    expect(seedSpy).toHaveBeenCalledTimes(1);
    expect(backend.records).toHaveLength(coreEntries.length);
    expect((await store.searchEntries({ text: sampleText })).backend).toBe('sqlite-fts5');
    store.dispose();
  });

  it('reseeds when the stored count does not match the expected entry set', async () => {
    const backend = createTestSqliteBackend(coreEntries.slice(0, 1), {
      seededVersion: CORE_STAMP,
    });
    const seedSpy = vi.spyOn(backend, 'seedPack');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    await store.ensureLoaded();
    expect(seedSpy).toHaveBeenCalledTimes(1);
    expect(backend.records).toHaveLength(coreEntries.length);
    expect((await store.searchEntries({ text: sampleText })).backend).toBe('sqlite-fts5');
    store.dispose();
  });

  it('rejects an index whose post-seed version or count was not confirmed', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: null });
    vi.spyOn(backend, 'seedPack').mockResolvedValue();
    const searchSpy = vi.spyOn(backend, 'search');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    const result = await store.searchEntries({ text: sampleText });
    expect(result.backend).toBe('memory');
    expect(result.entries.length).toBeGreaterThan(0);
    expect(searchSpy).not.toHaveBeenCalled();
    store.dispose();
  });

  it('falls back to the runtime when seeding fails', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: '1.7.0+core' });
    vi.spyOn(backend, 'seedPack').mockRejectedValue(new Error('seed failed'));
    const searchSpy = vi.spyOn(backend, 'search');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    const state = await store.ensureLoaded();
    expect(state.content).toBe('core');
    const result = await store.searchEntries({ text: sampleText });
    expect(result.backend).toBe('memory');
    expect(result.entries.length).toBeGreaterThan(0);
    expect(searchSpy).not.toHaveBeenCalled();
    store.dispose();
  });

  it('falls back to the runtime when getSeededVersion fails', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: CORE_STAMP });
    vi.spyOn(backend, 'getSeededVersion').mockRejectedValue(new Error('version failed'));
    const searchSpy = vi.spyOn(backend, 'search');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    const result = await store.searchEntries({ text: sampleText });
    expect(result.backend).toBe('memory');
    expect(searchSpy).not.toHaveBeenCalled();
    store.dispose();
  });

  it('falls back to the runtime when count fails', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: CORE_STAMP });
    vi.spyOn(backend, 'count').mockRejectedValue(new Error('count failed'));
    const searchSpy = vi.spyOn(backend, 'search');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    const result = await store.searchEntries({ text: sampleText });
    expect(result.backend).toBe('memory');
    expect(searchSpy).not.toHaveBeenCalled();
    store.dispose();
  });

  it('does not reuse or report the SQLite cache after a failed preparation', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: '1.7.0+core' });
    vi.spyOn(backend, 'seedPack').mockRejectedValue(new Error('seed failed'));
    const searchSpy = vi.spyOn(backend, 'search');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    const first = await store.searchEntries({ text: sampleText });
    const second = await store.searchEntries({ text: sampleText });
    expect(first.backend).toBe('memory');
    expect(second.backend).toBe('memory');
    expect(second.entries.map((entry) => entry.id)).toEqual(first.entries.map((entry) => entry.id));
    expect(searchSpy).not.toHaveBeenCalled();
    store.dispose();
  });

  it('invalidates sqliteReady and the cache on dispose, even during a pending seed', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: null });
    const originalSeed = backend.seedPack.bind(backend);
    const started = deferred<void>();
    const gate = deferred<void>();
    vi.spyOn(backend, 'seedPack').mockImplementation(async (packKey, version, records) => {
      started.resolve();
      await gate.promise;
      await originalSeed(packKey, version, records);
    });
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    const loading = store.ensureLoaded();
    await started.promise;
    store.dispose();
    gate.resolve();
    await loading;

    const searchSpy = vi.spyOn(backend, 'search');
    const result = await store.searchEntries({ text: sampleText });
    expect(result.backend).toBe('memory');
    expect(searchSpy).not.toHaveBeenCalled();
  });

  it('drops a previously populated SQLite cache on dispose', async () => {
    const backend = createTestSqliteBackend(coreEntries, { seededVersion: CORE_STAMP });
    const searchSpy = vi.spyOn(backend, 'search');
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });

    const first = await store.searchEntries({ text: sampleText });
    expect(first.backend).toBe('sqlite-fts5');
    const callsAfterFirst = searchSpy.mock.calls.length;
    store.dispose();

    const second = await store.searchEntries({ text: sampleText });
    expect(second.backend).toBe('memory');
    expect(second.entries.length).toBeGreaterThan(0);
    expect(searchSpy.mock.calls.length).toBe(callsAfterFirst);
  });
});

describe('Equivalent queries across memory, inline runtime, Worker and SQLite fixture', () => {
  const queries = [
    {
      label: 'first filtered page',
      query: {
        text: 'zqxparity',
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        traits: ['fire', 'cold'],
        traitMode: 'or' as const,
        omitTraits: ['attack'],
        offset: 0,
        limit: 2,
      },
    },
    {
      label: 'middle page',
      query: {
        text: 'zqxparity',
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        traits: ['fire', 'cold'],
        traitMode: 'or' as const,
        omitTraits: ['attack'],
        offset: 2,
        limit: 2,
      },
    },
    {
      label: 'last page',
      query: {
        text: 'zqxparity',
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        traits: ['fire', 'cold'],
        traitMode: 'or' as const,
        omitTraits: ['attack'],
        offset: 4,
        limit: 2,
      },
    },
  ];

  it.each(queries)('matches composition for $label', async ({ query }) => {
    const memory = new Pf2eBilingualCompendium(parityEntries).search(query);

    const inlineFixture = buildSegmentedCompendiumFixture(parityEntries);
    const inlineRuntime = new SegmentedCompendiumRuntime(inlineFixture.fetchImpl);
    await inlineRuntime.load(inlineFixture.indexUrl);
    const inline = inlineRuntime.search(query);

    const workerFixture = buildSegmentedCompendiumFixture(parityEntries);
    const workerClient = createCompendiumRuntimeClient({
      fetchImpl: workerFixture.fetchImpl,
      workerFactory: () => new InProcessWorker(workerFixture.fetchImpl) as unknown as Worker,
    });
    await workerClient.load(workerFixture.indexUrl);
    const worker = await workerClient.search(query);
    workerClient.dispose();

    const sqliteFixture = buildSegmentedCompendiumFixture(parityEntries);
    const sqliteStore = new LazyPf2eCompendiumStore({
      backend: createTestSqliteBackend(parityEntries, {
        seededVersion: '1.7.0+fixture-1+search-v2',
      }),
      compendiumUrl: sqliteFixture.indexUrl,
      fetchImpl: sqliteFixture.fetchImpl,
      versionStamp: '1.7.0',
    });
    const sqlite = await sqliteStore.searchEntries(query);
    sqliteStore.dispose();

    expect(sqlite.backend).toBe('sqlite-fts5');
    expect(memory.entries.map((entry) => entry.id)).toEqual(
      inline.entries.map((entry) => entry.id),
    );
    expect(worker.entries.map((entry) => entry.id)).toEqual(
      memory.entries.map((entry) => entry.id),
    );
    expect(sqlite.entries.map((entry) => entry.id)).toEqual(
      memory.entries.map((entry) => entry.id),
    );
    expect(inline.totalMatches).toBe(memory.totalMatches);
    expect(worker.totalMatches).toBe(memory.totalMatches);
    expect(sqlite.totalMatches).toBe(memory.totalMatches);
  });
});

describe('Multi-source filtering across memory, inline runtime, Worker and SQLite fixture', () => {
  const sourceEntries = parityEntries.map((entry, index) => ({
    ...entry,
    source: index < 2 ? 'Player Core' : index < 4 ? 'Player Core 2' : 'Other Book',
  }));

  const cases = [
    {
      label: 'single exact source excludes neighboring book',
      query: {
        text: 'zqxparity',
        sources: ['Player Core'],
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        limit: 10,
      },
      expectedIds: ['parity-0', 'parity-1'],
      expectedTotal: 2,
    },
    {
      label: 'two sources OR with case, spaces, duplicates and reordered input',
      query: {
        text: 'zqxparity',
        sources: [' player core 2 ', 'PLAYER CORE', 'Player Core 2'],
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        limit: 10,
      },
      expectedIds: ['parity-0', 'parity-1', 'parity-3', 'parity-2'],
      expectedTotal: 4,
    },
    {
      label: 'paged source filter',
      query: {
        text: 'zqxparity',
        sources: ['Player Core', 'Player Core 2'],
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        offset: 2,
        limit: 1,
      },
      expectedIds: ['parity-3'],
      expectedTotal: 4,
    },
  ];

  it.each(cases)(
    'matches composition for $label',
    async ({ query, expectedIds, expectedTotal }) => {
      const memory = new Pf2eBilingualCompendium(sourceEntries).search(query);
      expect(memory.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(memory.totalMatches).toBe(expectedTotal);

      const inlineFixture = buildSegmentedCompendiumFixture(sourceEntries);
      const inlineRuntime = new SegmentedCompendiumRuntime(inlineFixture.fetchImpl);
      await inlineRuntime.load(inlineFixture.indexUrl);
      const inline = inlineRuntime.search(query);

      const workerFixture = buildSegmentedCompendiumFixture(sourceEntries);
      const workerClient = createCompendiumRuntimeClient({
        fetchImpl: workerFixture.fetchImpl,
        workerFactory: () => new InProcessWorker(workerFixture.fetchImpl) as unknown as Worker,
      });
      await workerClient.load(workerFixture.indexUrl);
      const worker = await workerClient.search(query);
      workerClient.dispose();

      const sqliteFixture = buildSegmentedCompendiumFixture(sourceEntries);
      const sqliteStore = new LazyPf2eCompendiumStore({
        backend: createTestSqliteBackend(sourceEntries, {
          seededVersion: '1.7.0+fixture-1+search-v2',
        }),
        compendiumUrl: sqliteFixture.indexUrl,
        fetchImpl: sqliteFixture.fetchImpl,
        versionStamp: '1.7.0',
      });
      const sqlite = await sqliteStore.searchEntries(query);
      sqliteStore.dispose();

      expect(sqlite.backend).toBe('sqlite-fts5');
      expect(inline.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(worker.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(sqlite.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(inline.totalMatches).toBe(expectedTotal);
      expect(worker.totalMatches).toBe(expectedTotal);
      expect(sqlite.totalMatches).toBe(expectedTotal);
      for (const fixture of [inlineFixture, workerFixture, sqliteFixture]) {
        expect(fixture.urls.some((url) => url.endsWith('segments-000.json'))).toBe(false);
      }
    },
  );
});

describe('Lazy compendium source cache and core fallback', () => {
  it('invalidates the SQLite cache between source sets and reuses reordered equivalents', async () => {
    const entries = parityEntries.map((entry, index) => ({
      ...entry,
      source: index < 2 ? 'Player Core' : index < 4 ? 'Player Core 2' : 'Other Book',
    }));
    const fixture = buildSegmentedCompendiumFixture(entries);
    const backend = createTestSqliteBackend(entries, {
      seededVersion: '1.7.0+fixture-1+search-v2',
    });
    const store = new LazyPf2eCompendiumStore({
      backend,
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      versionStamp: '1.7.0',
    });

    const first = await store.searchEntries({
      text: 'zqxparity',
      sources: ['Player Core', 'Player Core 2'],
      sortBy: 'name-asc',
      sortLocale: 'en',
      limit: 10,
    });
    expect(first.backend).toBe('sqlite-fts5');
    expect(first.entries.map((entry) => entry.id)).toEqual([
      'parity-0',
      'parity-1',
      'parity-3',
      'parity-2',
    ]);
    const callsAfterFirst = backend.searchCalls.length;

    const reordered = await store.searchEntries({
      text: 'zqxparity',
      sources: [' player core 2 ', 'PLAYER CORE', 'Player Core 2'],
      sortBy: 'name-asc',
      sortLocale: 'en',
      limit: 10,
    });
    expect(reordered.entries.map((entry) => entry.id)).toEqual(
      first.entries.map((entry) => entry.id),
    );
    expect(backend.searchCalls.length).toBe(callsAfterFirst);

    const other = await store.searchEntries({
      text: 'zqxparity',
      sources: ['Other Book'],
      sortBy: 'name-asc',
      sortLocale: 'en',
      limit: 10,
    });
    expect(other.entries.map((entry) => entry.id)).toEqual(['parity-4', 'parity-5']);
    expect(backend.searchCalls.length).toBeGreaterThan(callsAfterFirst);
    expect(fixture.urls.some((url) => url.endsWith('segments-000.json'))).toBe(false);
    store.dispose();
  });

  it('applies source filters in the built-in core fallback store', async () => {
    const coreEntries = [...PF2E_CORE_COMPENDIUM_ENTRIES];
    const expectedIds = coreEntries
      .filter((entry) => entry.source === 'Player Core')
      .map((entry) => entry.id);
    const store = new LazyPf2eCompendiumStore();

    const result = await store.searchEntries({
      sources: ['PLAYER CORE'],
      limit: 1000,
    });
    expect(result.backend).toBe('memory');
    expect(result.totalMatches).toBe(expectedIds.length);
    expect(result.entries.map((entry) => entry.id).sort()).toEqual([...expectedIds].sort());

    const legacy = await store.searchEntries({
      source: 'Player Core',
      limit: 1000,
    });
    expect(legacy.entries.map((entry) => entry.id).sort()).toEqual([...expectedIds].sort());
    store.dispose();
  });
});

describe('Weapon/armor multi-filters across memory, inline runtime, Worker and SQLite', () => {
  const equipmentEntries: Pf2eCompendiumEntry[] = [
    makeCompendiumEntry(0, {
      id: 'eq-w-martial-sword',
      nameRu: 'Воинский меч Zqxeq',
      nameEn: 'Martial Sword Zqxeq',
      category: 'weapon',
      level: 1,
      rarity: 'common',
      traits: ['fire'],
      source: 'Book A',
      priceCp: 100,
      facets: { hasRu: true, weaponCategory: 'martial', weaponGroup: 'sword' },
    }),
    makeCompendiumEntry(1, {
      id: 'eq-w-martial-axe',
      nameRu: 'Воинский топор Zqxeq',
      nameEn: 'Martial Axe Zqxeq',
      category: 'weapon',
      level: 2,
      rarity: 'uncommon',
      traits: ['fire', 'magical'],
      source: 'Book B',
      priceCp: 200,
      facets: { hasRu: true, weaponCategory: 'martial', weaponGroup: 'axe' },
    }),
    makeCompendiumEntry(2, {
      id: 'eq-w-simple-sword',
      nameRu: 'Простой меч Zqxeq',
      nameEn: 'Simple Sword Zqxeq',
      category: 'weapon',
      level: 0,
      rarity: 'common',
      traits: ['fire'],
      source: 'Book A',
      priceCp: 50,
      facets: { hasRu: true, weaponCategory: 'simple', weaponGroup: 'sword' },
    }),
    makeCompendiumEntry(3, {
      id: 'eq-a-light-leather',
      nameRu: 'Кожаный доспех Zqxeq',
      nameEn: 'Leather Armor Zqxeq',
      category: 'armor',
      level: 1,
      rarity: 'common',
      traits: ['fire'],
      source: 'Book A',
      priceCp: 200,
      facets: { hasRu: true, armorCategory: 'light', armorGroup: 'leather' },
    }),
    makeCompendiumEntry(4, {
      id: 'eq-a-heavy-plate',
      nameRu: 'Латный доспех Zqxeq',
      nameEn: 'Plate Armor Zqxeq',
      category: 'armor',
      level: 2,
      rarity: 'uncommon',
      traits: ['fire', 'magical'],
      source: 'Book B',
      priceCp: 300,
      facets: { hasRu: true, armorCategory: 'heavy', armorGroup: 'plate' },
    }),
    makeCompendiumEntry(5, {
      id: 'eq-a-light-cloth',
      nameRu: 'Одежда Zqxeq',
      nameEn: 'Cloth Armor Zqxeq',
      category: 'armor',
      level: 0,
      rarity: 'common',
      traits: ['cold'],
      source: 'Book A',
      priceCp: 10,
      facets: { hasRu: true, armorCategory: 'light', armorGroup: 'cloth' },
    }),
  ];

  const cases = [
    {
      label: 'multiple weapon categories + group in foundry mode (OR panel, paged)',
      query: {
        text: 'zqxeq',
        categories: ['weapon' as const, 'armor' as const],
        weaponCategories: ['martial', 'simple'],
        weaponGroups: ['sword'],
        weaponArmorFilterMode: 'foundry' as const,
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        offset: 1,
        limit: 2,
      },
      expectedIds: ['eq-w-martial-sword', 'eq-w-simple-sword'],
      expectedTotal: 3,
    },
    {
      label: 'multiple armor categories + group in foundry mode',
      query: {
        text: 'zqxeq',
        categories: ['armor' as const],
        armorCategories: ['light'],
        armorGroups: ['plate'],
        weaponArmorFilterMode: 'foundry' as const,
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        limit: 10,
      },
      expectedIds: ['eq-a-light-cloth', 'eq-a-light-leather', 'eq-a-heavy-plate'],
      expectedTotal: 3,
    },
    {
      label: 'weapon filters combined with level, price, rarity, sources, traits and text',
      query: {
        text: 'zqxeq',
        categories: ['weapon' as const],
        weaponCategories: ['martial'],
        weaponGroups: ['sword', 'axe'],
        weaponArmorFilterMode: 'foundry' as const,
        minLevel: 1,
        maxLevel: 2,
        minPriceGp: 1,
        maxPriceGp: 2,
        rarities: ['common' as const, 'uncommon' as const],
        sources: ['Book A', 'Book B'],
        traits: ['fire'],
        omitTraits: ['cold'],
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        limit: 10,
      },
      expectedIds: ['eq-w-martial-axe', 'eq-w-martial-sword'],
      expectedTotal: 2,
    },
    {
      label: 'weapon and armor panels AND to empty in foundry mode',
      query: {
        text: 'zqxeq',
        categories: ['weapon' as const, 'armor' as const],
        weaponCategories: ['martial'],
        armorCategories: ['light'],
        weaponArmorFilterMode: 'foundry' as const,
        limit: 10,
      },
      expectedIds: [],
      expectedTotal: 0,
    },
    {
      label: 'legacy category + group stays AND (unchanged consumer contract)',
      query: {
        text: 'zqxeq',
        categories: ['weapon' as const],
        weaponCategories: ['martial'],
        weaponGroups: ['axe'],
        sortBy: 'name-asc' as const,
        sortLocale: 'en' as const,
        limit: 10,
      },
      expectedIds: ['eq-w-martial-axe'],
      expectedTotal: 1,
    },
  ];

  it.each(cases)(
    'matches composition for $label without loading segments',
    async ({ query, expectedIds, expectedTotal }) => {
      const memory = new Pf2eBilingualCompendium(equipmentEntries).search(query);
      expect(memory.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(memory.totalMatches).toBe(expectedTotal);

      const inlineFixture = buildSegmentedCompendiumFixture(equipmentEntries);
      const inlineRuntime = new SegmentedCompendiumRuntime(inlineFixture.fetchImpl);
      await inlineRuntime.load(inlineFixture.indexUrl);
      const inline = inlineRuntime.search(query);

      const workerFixture = buildSegmentedCompendiumFixture(equipmentEntries);
      const workerClient = createCompendiumRuntimeClient({
        fetchImpl: workerFixture.fetchImpl,
        workerFactory: () => new InProcessWorker(workerFixture.fetchImpl) as unknown as Worker,
      });
      await workerClient.load(workerFixture.indexUrl);
      const worker = await workerClient.search(query);
      workerClient.dispose();

      const sqliteFixture = buildSegmentedCompendiumFixture(equipmentEntries);
      const sqliteStore = new LazyPf2eCompendiumStore({
        backend: createTestSqliteBackend(equipmentEntries, {
          seededVersion: '1.7.0+fixture-1+search-v2',
        }),
        compendiumUrl: sqliteFixture.indexUrl,
        fetchImpl: sqliteFixture.fetchImpl,
        versionStamp: '1.7.0',
      });
      const sqlite = await sqliteStore.searchEntries(query);
      sqliteStore.dispose();

      expect(sqlite.backend).toBe('sqlite-fts5');
      expect(inline.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(worker.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(sqlite.entries.map((entry) => entry.id)).toEqual(expectedIds);
      expect(inline.totalMatches).toBe(expectedTotal);
      expect(worker.totalMatches).toBe(expectedTotal);
      expect(sqlite.totalMatches).toBe(expectedTotal);
      for (const fixture of [inlineFixture, workerFixture, sqliteFixture]) {
        expect(fixture.urls.some((url) => url.endsWith('segments-000.json'))).toBe(false);
      }
    },
  );

  it('normalizes SQLite cache keys for order/duplicates and invalidates on mode/filter changes', async () => {
    const fixture = buildSegmentedCompendiumFixture(equipmentEntries);
    const backend = createTestSqliteBackend(equipmentEntries, {
      seededVersion: '1.7.0+fixture-1+search-v2',
    });
    const store = new LazyPf2eCompendiumStore({
      backend,
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
      versionStamp: '1.7.0',
    });
    const query = {
      text: 'zqxeq',
      categories: ['weapon'] as const,
      weaponCategories: ['martial'],
      weaponGroups: ['axe'],
      weaponArmorFilterMode: 'foundry' as const,
      sortBy: 'name-asc' as const,
      sortLocale: 'en' as const,
      limit: 10,
    };
    const foundry = await store.searchEntries(query);
    expect(foundry.entries.map((entry) => entry.id)).toEqual([
      'eq-w-martial-axe',
      'eq-w-martial-sword',
    ]);
    const callsAfterFoundry = backend.searchCalls.length;

    const reordered = await store.searchEntries({
      ...query,
      weaponCategories: ['martial', 'martial'],
      weaponGroups: ['axe', 'axe'],
    });
    expect(reordered.entries.map((entry) => entry.id)).toEqual(
      foundry.entries.map((entry) => entry.id),
    );
    expect(backend.searchCalls.length).toBe(callsAfterFoundry);

    const legacy = await store.searchEntries({ ...query, weaponArmorFilterMode: 'legacy' });
    expect(legacy.entries.map((entry) => entry.id)).toEqual(['eq-w-martial-axe']);
    expect(backend.searchCalls.length).toBeGreaterThan(callsAfterFoundry);

    const otherFilter = await store.searchEntries({
      ...query,
      weaponCategories: ['simple'],
    });
    expect(otherFilter.entries.map((entry) => entry.id)).toEqual([
      'eq-w-martial-axe',
      'eq-w-simple-sword',
    ]);
    expect(fixture.urls.some((url) => url.endsWith('segments-000.json'))).toBe(false);
    store.dispose();
  });

  it('applies foundry weapon/armor filters in the built-in core fallback and exposes catalog options', async () => {
    const store = new LazyPf2eCompendiumStore();
    const weaponResult = await store.searchEntries({
      categories: ['weapon'],
      weaponCategories: ['martial'],
      weaponGroups: ['sword'],
      weaponArmorFilterMode: 'foundry',
      limit: 1000,
    });
    expect(weaponResult.backend).toBe('memory');
    expect(weaponResult.totalMatches).toBeGreaterThan(0);
    expect(weaponResult.entries.every((entry) => entry.category === 'weapon')).toBe(true);
    expect(
      weaponResult.entries.every((entry) => {
        const facets = entry.facets ?? extractEntryFacets(entry);
        return facets.weaponCategory === 'martial' || facets.weaponGroup === 'sword';
      }),
    ).toBe(true);

    const armorResult = await store.searchEntries({
      categories: ['armor'],
      armorCategories: ['medium'],
      weaponArmorFilterMode: 'foundry',
      limit: 1000,
    });
    expect(armorResult.totalMatches).toBeGreaterThan(0);
    expect(armorResult.entries.every((entry) => entry.category === 'armor')).toBe(true);

    const catalog = await store.getFacetCatalog(['weapon', 'armor']);
    expect(catalog.weaponCategories).toEqual(['martial']);
    expect(catalog.weaponGroups).toEqual(['sword']);
    expect(catalog.armorCategories).toEqual(['medium']);
    expect(catalog.armorGroups).toEqual(['plate']);
    store.dispose();
  });
});

describe('Lazy segmented compendium filtering without segment downloads', () => {
  it('filters and paginates summaries without fetching full segments', async () => {
    const entries = makeCompendiumEntries(600, (index) => {
      const padded = String(index).padStart(4, '0');
      return {
        id: `seg-${padded}`,
        nameRu: `Сегмент ${padded}`,
        nameEn: `Segment ${padded}`,
      };
    });
    const fixture = buildSegmentedCompendiumFixture(entries);
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: fixture.indexUrl,
      fetchImpl: fixture.fetchImpl,
    });
    const state = await store.ensureLoaded();
    expect(state.content).toBe('full');
    const page = await store.searchEntries({
      text: 'segment',
      categories: ['feat'],
      sortBy: 'name-asc',
      offset: 250,
      limit: 250,
    });
    expect(page.totalMatches).toBe(600);
    expect(page.entries).toHaveLength(250);
    expect(page.entries[0]?.id).toBe('seg-0250');
    expect(fixture.urls.some((url) => url.endsWith('segments-000.json'))).toBe(false);
    store.dispose();
  });
});
