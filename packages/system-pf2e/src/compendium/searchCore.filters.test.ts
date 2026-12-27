import { describe, expect, it } from 'vitest';
import { makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';
import {
  CompendiumSearchCore,
  PF2E_CORE_COMPENDIUM_ENTRIES,
  compendiumSearchCacheKey,
  matchesEntryQuery,
  normalizeSourceSelection,
  type CompendiumSearchQuery,
  type Pf2eCompendiumEntry,
} from './index.js';

function ids(core: CompendiumSearchCore, query: CompendiumSearchQuery): string[] {
  return core.search({ ...query, limit: 1000 }).entries.map((entry) => entry.id);
}

const sourceEntries: Pf2eCompendiumEntry[] = [
  makeCompendiumEntry(0, {
    id: 'pc-a',
    source: 'Player Core',
    nameEn: 'A',
  }),
  makeCompendiumEntry(1, {
    id: 'pc-b',
    source: '  PLAYER CORE  ',
    nameEn: 'B',
  }),
  makeCompendiumEntry(2, {
    id: 'pc2-a',
    source: 'Player Core 2',
    nameEn: 'C',
  }),
  makeCompendiumEntry(3, {
    id: 'ppc-a',
    source: 'Pathfinder Player Core',
    nameEn: 'D',
  }),
];

describe('Compendium source selection', () => {
  it('normalizes sources and prefers sources over legacy source without mutating input', () => {
    expect(normalizeSourceSelection({})).toBeNull();
    expect(normalizeSourceSelection({ sources: [] })).toBeNull();
    expect(normalizeSourceSelection({ source: '   ' })).toBeNull();

    expect(
      [...(normalizeSourceSelection({ source: 'Player Core' }) ?? [])],
    ).toEqual(['player core']);

    const input = [' Player Core ', 'player core', '', 'PLAYER CORE 2'];
    const snapshot = [...input];
    const normalized = normalizeSourceSelection({ sources: input });
    expect(normalized ? [...normalized].sort() : []).toEqual(['player core', 'player core 2']);
    expect(input).toEqual(snapshot);

    expect(
      [
        ...(normalizeSourceSelection({
          source: 'Player Core 2',
          sources: ['Player Core'],
        }) ?? []),
      ],
    ).toEqual(['player core']);
    expect(normalizeSourceSelection({ source: 'Player Core 2', sources: [] })).toBeNull();
  });

  it('matches multiple selected sources with exact normalized OR semantics', () => {
    const core = new CompendiumSearchCore(sourceEntries);
    expect(ids(core, { sources: ['Player Core'] })).toEqual(['pc-a', 'pc-b']);
    expect(ids(core, { sources: ['  player core  '] })).toEqual(['pc-a', 'pc-b']);
    expect(ids(core, { sources: ['Player Core', 'Player Core 2'] })).toEqual([
      'pc-a',
      'pc-b',
      'pc2-a',
    ]);
    expect(ids(core, { sources: ['Player Core 2'] })).toEqual(['pc2-a']);
    expect(ids(core, { sources: ['Pathfinder Player Core'] })).toEqual(['ppc-a']);
    expect(ids(core, { sources: ['Player'] })).toEqual([]);
    expect(ids(core, { sources: [] })).toEqual(['pc-a', 'pc-b', 'pc2-a', 'ppc-a']);
  });

  it('keeps duplicate and reordered sources equivalent and supports legacy source', () => {
    const core = new CompendiumSearchCore(sourceEntries);
    const first = ids(core, { sources: ['Player Core', 'Player Core 2'] });
    const reordered = ids(core, {
      sources: [' player core 2 ', 'PLAYER CORE', 'Player Core 2'],
    });
    expect(reordered).toEqual(first);

    expect(ids(core, { source: 'Player Core' })).toEqual(['pc-a', 'pc-b']);
    expect(ids(core, { source: 'Player' })).toEqual([]);
    expect(
      ids(core, { source: 'Player Core 2', sources: ['Player Core'] }),
    ).toEqual(['pc-a', 'pc-b']);
    expect(
      ids(core, { source: 'Player Core 2', sources: [] }),
    ).toEqual(['pc-a', 'pc-b', 'pc2-a', 'ppc-a']);
  });

  it('combines sources with level, rarity, traits and omitted traits through AND', () => {
    const entries: Pf2eCompendiumEntry[] = [
      makeCompendiumEntry(0, {
        id: 'a-rare-2',
        source: 'Book A',
        rarity: 'rare',
        level: 2,
        traits: ['fire'],
      }),
      makeCompendiumEntry(1, {
        id: 'b-rare-4',
        source: 'Book B',
        rarity: 'rare',
        level: 4,
        traits: ['fire'],
      }),
      makeCompendiumEntry(2, {
        id: 'a-common-2',
        source: 'Book A',
        rarity: 'common',
        level: 2,
        traits: ['fire'],
      }),
      makeCompendiumEntry(3, {
        id: 'c-rare-2',
        source: 'Book C',
        rarity: 'rare',
        level: 2,
        traits: ['fire'],
      }),
      makeCompendiumEntry(4, {
        id: 'b-rare-8',
        source: 'Book B',
        rarity: 'rare',
        level: 8,
        traits: ['fire'],
      }),
      makeCompendiumEntry(5, {
        id: 'b-rare-cold',
        source: 'Book B',
        rarity: 'rare',
        level: 3,
        traits: ['fire', 'cold'],
      }),
    ];
    const query: CompendiumSearchQuery = {
      sources: ['Book A', 'Book B'],
      rarities: ['rare'],
      minLevel: 1,
      maxLevel: 5,
      traits: ['fire'],
      omitTraits: ['cold'],
    };
    const core = new CompendiumSearchCore(entries);
    expect(ids(core, query)).toEqual(['a-rare-2', 'b-rare-4']);
    expect(entries.filter((entry) => matchesEntryQuery(entry, query)).map((entry) => entry.id)).toEqual(
      ['a-rare-2', 'b-rare-4'],
    );
  });

  it('produces stable source cache keys and does not mutate arrays', () => {
    const input = ['Player Core 2', 'Player Core'];
    const snapshot = [...input];
    const key = compendiumSearchCacheKey({ sources: input, text: 'fire' });
    expect(input).toEqual(snapshot);

    expect(
      compendiumSearchCacheKey({
        sources: [' player core ', 'PLAYER CORE 2', 'Player Core 2'],
        text: 'fire',
      }),
    ).toBe(key);
    expect(compendiumSearchCacheKey({ sources: ['Player Core'], text: 'fire' })).not.toBe(key);
    expect(compendiumSearchCacheKey({ sources: [] })).toBe(compendiumSearchCacheKey({}));
    expect(compendiumSearchCacheKey({ source: 'Player Core' })).toBe(
      compendiumSearchCacheKey({ sources: [' player core '] }),
    );
  });

  it('uses the bundled core dataset as fallback with the same source semantics', () => {
    const core = new CompendiumSearchCore(PF2E_CORE_COMPENDIUM_ENTRIES);
    const playerCore = new Set(
      PF2E_CORE_COMPENDIUM_ENTRIES.filter((entry) => entry.source === 'Player Core').map(
        (entry) => entry.id,
      ),
    );
    const result = core.search({ sources: ['PLAYER CORE'], limit: 1000 });
    expect(result.totalMatches).toBe(playerCore.size);
    expect(result.entries.every((entry) => playerCore.has(entry.id))).toBe(true);
  });
});

describe('Compendium action category and skill multi-filters', () => {
  const entries: Pf2eCompendiumEntry[] = [
    makeCompendiumEntry(0, {
      id: 'off-1',
      category: 'action',
      source: 'Book A',
      facets: {
        actionCost: '1',
        actionCategory: 'offensive',
        skills: ['athletics'],
        hasRu: true,
      },
    }),
    makeCompendiumEntry(1, {
      id: 'def-1',
      category: 'action',
      source: 'Book A',
      facets: {
        actionCost: '1',
        actionCategory: 'defensive',
        skills: ['acrobatics'],
        hasRu: true,
      },
    }),
    makeCompendiumEntry(2, {
      id: 'off-2',
      category: 'action',
      source: 'Book B',
      facets: {
        actionCost: '2',
        actionCategory: 'offensive',
        skills: ['stealth'],
        hasRu: true,
      },
    }),
    makeCompendiumEntry(3, {
      id: 'no-skill',
      category: 'action',
      source: 'Book B',
      facets: {
        actionCost: '1',
        actionCategory: 'interaction',
        hasRu: true,
      },
    }),
    makeCompendiumEntry(4, {
      id: 'feat-skill',
      category: 'feat',
      source: 'Book A',
      facets: {
        featCategory: 'skill',
        skills: ['medicine', 'religion'],
        hasRu: true,
      },
    }),
    makeCompendiumEntry(5, {
      id: 'feat-no-skill',
      category: 'feat',
      source: 'Book A',
      facets: {
        featCategory: 'general',
        hasRu: true,
      },
    }),
  ];
  const core = new CompendiumSearchCore(entries);

  it('uses OR inside action categories and skills and AND with action cost and other filters', () => {
    expect(ids(core, { categories: ['action'], actionCategories: ['offensive', 'defensive'] })).toEqual([
      'off-1',
      'def-1',
      'off-2',
    ]);
    expect(
      ids(core, {
        categories: ['action'],
        actionCategories: ['offensive', 'defensive'],
        actionCosts: ['1'],
      }),
    ).toEqual(['off-1', 'def-1']);
    expect(ids(core, { categories: ['action'], skills: ['athletics', 'stealth'] })).toEqual([
      'off-1',
      'off-2',
    ]);
    expect(
      ids(core, {
        categories: ['action'],
        actionCategories: ['offensive', 'defensive'],
        skills: ['athletics', 'acrobatics'],
        actionCosts: ['1'],
        sources: ['Book A'],
      }),
    ).toEqual(['off-1', 'def-1']);
  });

  it('matches feat skills through structured facets and never invents skills when data is absent', () => {
    expect(
      ids(core, {
        categories: ['feat'],
        featCategories: ['skill'],
        skills: ['medicine', 'acrobatics'],
      }),
    ).toEqual(['feat-skill']);
    expect(ids(core, { categories: ['feat'], skills: ['medicine'] })).toEqual(['feat-skill']);
    expect(ids(core, { categories: ['feat'], skills: ['athletics'] })).toEqual([]);
    expect(ids(core, { categories: ['feat'], skills: [] })).toEqual(['feat-skill', 'feat-no-skill']);
    expect(ids(core, { categories: ['action'], skills: ['medicine'] })).toEqual([]);
    expect(matchesEntryQuery(entries[3]!, { skills: ['stealth'] })).toBe(false);
    expect(matchesEntryQuery(entries[4]!, { skills: ['religion', 'stealth'] })).toBe(true);
  });

  it('keeps multi-category and multi-skill queries stable in the search cache key', () => {
    const key = compendiumSearchCacheKey({
      actionCategories: ['offensive', 'defensive'],
      skills: ['athletics', 'stealth'],
    });
    expect(
      compendiumSearchCacheKey({
        actionCategories: ['offensive', 'defensive'],
        skills: ['athletics', 'stealth'],
      }),
    ).toBe(key);
    expect(
      compendiumSearchCacheKey({
        actionCategories: ['offensive'],
        skills: ['athletics', 'stealth'],
      }),
    ).not.toBe(key);
  });
});
