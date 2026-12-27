import type {
  CompendiumBackendRecord,
  CompendiumBackendSearchOptions,
  CompendiumSearchBackend,
} from '@delve/sdk';
import {
  COMPENDIUM_FORMAT,
  COMPENDIUM_SEGMENT_FORMAT,
  SEGMENTED_SCHEMA_VERSION,
  toIndexRow,
  type SegmentedCompendiumIndex,
  type CompendiumSegmentFile,
} from '../src/compendium/segmented.js';
import type { Pf2eCompendiumEntry } from '../src/compendium/types.js';

/** Builds a deterministic summary entry; override only what a test needs. */
export function makeCompendiumEntry(
  index: number,
  overrides: Partial<Pf2eCompendiumEntry> = {},
): Pf2eCompendiumEntry {
  const base: Pf2eCompendiumEntry = {
    id: `test-${String(index).padStart(5, '0')}`,
    slug: `entry-${index}`,
    documentType: 'Item',
    category: 'feat',
    nameRu: `Запись ${index}`,
    nameEn: `Entry ${index}`,
    descRu: '',
    descEn: '',
    level: index % 20,
    rarity: 'common',
    traits: ['fire'],
    source: 'Test Source',
    rules: [],
    system: {},
    partial: true,
    facets: { hasRu: true },
    ...overrides,
  };
  return base;
}

export function makeCompendiumEntries(
  count: number,
  overridesAt?: (index: number) => Partial<Pf2eCompendiumEntry>,
): Pf2eCompendiumEntry[] {
  return Array.from({ length: count }, (_, index) =>
    makeCompendiumEntry(index, overridesAt?.(index) ?? {}),
  );
}

/** Schema-3 segmented fixture: one index file and one segment file. */
export function buildSegmentedCompendiumFixture(entries: readonly Pf2eCompendiumEntry[]): {
  indexUrl: string;
  segmentUrl: string;
  urls: string[];
  fetchImpl: typeof fetch;
  index: SegmentedCompendiumIndex;
} {
  const indexUrl = 'https://fixture.test/systems/pf2e/compendium.json';
  const segmentUrl = 'https://fixture.test/systems/pf2e/segments-000.json';
  const sources = [...new Set(entries.map((entry) => entry.source))];
  const sourceIndex = new Map(sources.map((source, index) => [source, index]));
  const counts: Record<string, number> = {};
  for (const entry of entries) counts[entry.category] = (counts[entry.category] ?? 0) + 1;
  const index: SegmentedCompendiumIndex = {
    format: COMPENDIUM_FORMAT,
    schemaVersion: SEGMENTED_SCHEMA_VERSION,
    version: 'fixture-1',
    builtAt: '2026-01-01T00:00:00.000Z',
    counts,
    sources,
    segments: [
      {
        file: 'segments-000.json',
        category: 'mixed',
        count: entries.length,
        bytes: 0,
      },
    ],
    rows: entries.map((entry) => toIndexRow(entry, 0, sourceIndex.get(entry.source) ?? 0, -1)),
  };
  const segment: CompendiumSegmentFile = {
    format: COMPENDIUM_SEGMENT_FORMAT,
    schemaVersion: SEGMENTED_SCHEMA_VERSION,
    entries: [...entries],
  };
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    urls.push(url);
    const body = url === indexUrl ? index : url === segmentUrl ? segment : null;
    if (!body) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { indexUrl, segmentUrl, urls, fetchImpl, index };
}

export interface TestSqliteBackend extends CompendiumSearchBackend {
  readonly records: CompendiumBackendRecord[];
  readonly searchCalls: CompendiumBackendSearchOptions[];
}

/**
 * Storage-backed SQLite FTS5 stand-in used by tests: tokenized substring search with
 * offset/limit paging over seeded backend records. Not a real Tauri/SQLite runtime.
 */
export function createTestSqliteBackend(
  entries: readonly Pf2eCompendiumEntry[],
  options: { seededVersion?: string | null } = {},
): TestSqliteBackend {
  let records: CompendiumBackendRecord[] = entries.map((entry) => ({
    id: entry.id,
    name: entry.nameRu || entry.nameEn,
    altName: entry.nameEn || entry.nameRu,
    type: entry.category,
    description: `${entry.slug} ${entry.traits.join(' ')} ${entry.descRu} ${entry.descEn}`,
    payload: entry as unknown as Record<string, unknown>,
  }));
  let seededVersion: string | null =
    options.seededVersion === undefined ? '1.7.0+core' : options.seededVersion;
  const searchCalls: CompendiumBackendSearchOptions[] = [];
  const backend: TestSqliteBackend = {
    backend: 'sqlite-fts5',
    records,
    searchCalls,
    async getSeededVersion() {
      return seededVersion;
    },
    async seedPack(_packKey, version, nextRecords) {
      records = [...nextRecords];
      seededVersion = version;
      (backend.records as CompendiumBackendRecord[]).splice(
        0,
        backend.records.length,
        ...records,
      );
    },
    async search(_packKey, query) {
      searchCalls.push({ ...query });
      const typeFilter = query.type?.toLowerCase() ?? '';
      const tokens = (query.text ?? '')
        .toLowerCase()
        .replace(/\u0451/g, '\u0435')
        .split(/\s+/)
        .filter(Boolean);
      const matched = records.filter((record) => {
        if (typeFilter && record.type.toLowerCase() !== typeFilter) return false;
        const blob =
          `${record.name} ${record.altName ?? ''} ${record.type} ${record.description ?? ''}`.toLowerCase();
        return tokens.every((token) => blob.includes(token));
      });
      const offset = Math.max(0, query.offset ?? 0);
      const limit = query.limit ?? matched.length;
      return matched.slice(offset, offset + limit);
    },
    async count() {
      return records.length;
    },
  };
  return backend;
}
