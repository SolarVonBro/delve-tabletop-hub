import { describe, expect, it } from 'vitest';
import {
  CompendiumSearchCore,
  normalizeSearchPagination,
  type CompendiumSearchQuery,
} from './index.js';
import {
  makeCompendiumEntries,
  makeCompendiumEntry,
} from '../../tests/compendiumTestFixtures.js';

const PAGE_SIZE = 250;
const LARGE_TOTAL = 5205;
const largeEntries = makeCompendiumEntries(LARGE_TOTAL);

function freshLargeCore(): CompendiumSearchCore {
  return new CompendiumSearchCore(largeEntries);
}

describe('CompendiumSearchCore pagination', () => {
  it('pages a result set larger than 5000 entries without losing records', () => {
    const core = freshLargeCore();
    const base: CompendiumSearchQuery = { categories: ['feat'], sortBy: 'relevance' };

    const first = core.search({ ...base, offset: 0, limit: PAGE_SIZE });
    expect(first.totalMatches).toBe(LARGE_TOTAL);
    expect(first.entries).toHaveLength(PAGE_SIZE);
    expect(first.entries[0]?.id).toBe('test-00000');

    const middle = core.search({ ...base, offset: 250, limit: PAGE_SIZE });
    expect(middle.totalMatches).toBe(LARGE_TOTAL);
    expect(middle.entries).toHaveLength(PAGE_SIZE);
    expect(middle.entries[0]?.id).toBe('test-00250');

    const afterFiveThousand = core.search({ ...base, offset: 5000, limit: PAGE_SIZE });
    expect(afterFiveThousand.entries[0]?.id).toBe('test-05000');
    expect(afterFiveThousand.entries.length).toBe(205);
    expect(afterFiveThousand.entries.at(-1)?.id).toBe('test-05204');

    const lastPage = core.search({ ...base, offset: 5200, limit: PAGE_SIZE });
    expect(lastPage.totalMatches).toBe(LARGE_TOTAL);
    expect(lastPage.entries).toHaveLength(5);
    expect(lastPage.entries.at(-1)?.id).toBe('test-05204');

    const beyond = core.search({ ...base, offset: 6000, limit: PAGE_SIZE });
    expect(beyond.entries).toEqual([]);
    expect(beyond.totalMatches).toBe(LARGE_TOTAL);
  });

  it('returns every record exactly once across sequential pages', () => {
    const core = freshLargeCore();
    const seen = new Set<string>();
    for (let offset = 0; offset < LARGE_TOTAL + PAGE_SIZE; offset += PAGE_SIZE) {
      const page = core.search({
        categories: ['feat'],
        sortBy: 'level-desc',
        offset,
        limit: PAGE_SIZE,
      });
      expect(page.totalMatches).toBe(LARGE_TOTAL);
      for (const entry of page.entries) {
        expect(seen.has(entry.id)).toBe(false);
        seen.add(entry.id);
      }
    }
    expect(seen.size).toBe(LARGE_TOTAL);
  });

  it('keeps a stable order for equal names across pages', () => {
    const entries = makeCompendiumEntries(320, () => ({
      nameRu: 'Одинаковое имя',
      nameEn: 'Same name',
      level: 1,
    }));
    const core = new CompendiumSearchCore(entries);
    const page1 = core.search({ sortBy: 'name-asc', offset: 0, limit: 200 });
    const page2 = core.search({ sortBy: 'name-asc', offset: 200, limit: 200 });
    const ids = [...page1.entries, ...page2.entries].map((entry) => entry.id);
    expect(ids).toHaveLength(320);
    expect(new Set(ids).size).toBe(320);
    expect(ids).toEqual([...ids].sort());
  });

  it('keeps the legacy default and explicit limit semantics when offset is omitted', () => {
    const core = freshLargeCore();
    const defaulted = core.search({ categories: ['feat'] });
    expect(defaulted.entries).toHaveLength(50);
    expect(defaulted.totalMatches).toBe(LARGE_TOTAL);

    const explicit = core.search({ categories: ['feat'], limit: 17 });
    expect(explicit.entries).toHaveLength(17);
    expect(explicit.entries[0]?.id).toBe('test-00000');
    expect(explicit.totalMatches).toBe(LARGE_TOTAL);
  });

  it.each([
    [{}, { offset: 0, limit: 50 }],
    [{ offset: -3, limit: -7 }, { offset: 0, limit: 0 }],
    [{ offset: Number.NaN, limit: Number.NaN }, { offset: 0, limit: 50 }],
    [{ offset: Number.POSITIVE_INFINITY, limit: Number.POSITIVE_INFINITY }, { offset: 0, limit: 50 }],
    [{ offset: 12.9, limit: 7.8 }, { offset: 12, limit: 7 }],
  ])('normalizes pagination %j', (input, expected) => {
    expect(normalizeSearchPagination(input)).toEqual(expected);
  });

  it('normalizes bad pagination values inside search()', () => {
    const core = freshLargeCore();
    expect(core.search({ categories: ['feat'], limit: Number.NaN }).entries).toHaveLength(50);
    expect(core.search({ categories: ['feat'], limit: Number.POSITIVE_INFINITY }).entries).toHaveLength(50);
    expect(core.search({ categories: ['feat'], offset: -10, limit: 5 }).entries[0]?.id).toBe(
      'test-00000',
    );
    expect(core.search({ categories: ['feat'], offset: 10, limit: -1 }).entries).toEqual([]);
  });

  it('reuses one full result set across page requests and invalidates on data changes', () => {
    const core = new CompendiumSearchCore(makeCompendiumEntries(800));
    const query = { categories: ['feat'] as const, sortBy: 'name-asc' as const };

    core.search({ ...query, offset: 0, limit: PAGE_SIZE });
    core.search({ ...query, offset: 250, limit: PAGE_SIZE });
    core.search({ ...query, offset: 500, limit: PAGE_SIZE });
    expect(core.searchResultBuilds).toBe(1);

    core.search({ ...query, sortBy: 'level-asc', offset: 0, limit: PAGE_SIZE });
    expect(core.searchResultBuilds).toBe(2);

    // Bounded to the latest result set: alternating queries rebuilds.
    core.search({ ...query, offset: 0, limit: PAGE_SIZE });
    core.search({ ...query, sortBy: 'level-asc', offset: 0, limit: PAGE_SIZE });
    expect(core.searchResultBuilds).toBe(4);

    core.addEntries([makeCompendiumEntry(9000)]);
    core.search({ ...query, offset: 0, limit: PAGE_SIZE });
    expect(core.searchResultBuilds).toBe(5);

    core.replaceEntry(makeCompendiumEntry(0, { nameEn: 'Renamed' }));
    core.search({ ...query, offset: 0, limit: PAGE_SIZE });
    expect(core.searchResultBuilds).toBe(6);

    core.setTraitLabels({ fire: 'Огонь' });
    core.search({ ...query, offset: 0, limit: PAGE_SIZE });
    expect(core.searchResultBuilds).toBe(7);
  });
});
