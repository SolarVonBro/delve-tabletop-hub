import { describe, expect, it } from 'vitest';
import {
  Pf2eBilingualCompendium,
  SegmentedCompendiumRuntime,
  createCompendiumRuntimeClient,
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
    const backend = createTestSqliteBackend(entries, { seededVersion: '1.7.0+core' });
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.7.0' });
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
      makeCompendiumEntry(0, {
        id: 'fallback-0',
        nameRu: 'Уникальный Фолбэк',
        nameEn: 'Zqxfallback Unique',
      }),
    ];
    const backend = createTestSqliteBackend(
      makeCompendiumEntries(600, (index) => ({ id: `stuck-${index}` })),
      { seededVersion: '1.7.0+core' },
    );
    backend.search = async (_packKey, query) => {
      backend.searchCalls.push({ ...query });
      return backend.records.slice(0, 500);
    };
    const store = new LazyPf2eCompendiumStore({
      backend,
      compendiumUrl: 'https://fixture.test/systems/pf2e/compendium.json',
      fetchImpl: schema1Fetch(entries),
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

    const sqliteStore = new LazyPf2eCompendiumStore({
      backend: createTestSqliteBackend(parityEntries, { seededVersion: '1.7.0+core' }),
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
