import { describe, expect, it } from 'vitest';
import { makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';
import {
  CompendiumSearchCore,
  compendiumSearchCacheKey,
  matchesEntryQuery,
  matchesEntryText,
  type CompendiumSearchQuery,
  type Pf2eCompendiumEntry,
} from './index.js';

function ids(core: CompendiumSearchCore, query: CompendiumSearchQuery): string[] {
  return core.search({ ...query, limit: 1000 }).entries.map((entry) => entry.id);
}

const weaponFacets = (category?: string, group?: string) => ({
  hasRu: true,
  ...(category ? { weaponCategory: category } : {}),
  ...(group ? { weaponGroup: group } : {}),
});

const armorFacets = (category?: string, group?: string) => ({
  hasRu: true,
  ...(category ? { armorCategory: category } : {}),
  ...(group ? { armorGroup: group } : {}),
});

const entries: Pf2eCompendiumEntry[] = [
  makeCompendiumEntry(0, {
    id: 'w-martial-sword',
    category: 'weapon',
    nameEn: 'Martial Sword',
    nameRu: 'Воинский меч',
    level: 1,
    rarity: 'common',
    traits: ['fire'],
    source: 'Book A',
    priceCp: 100,
    facets: weaponFacets('martial', 'sword'),
  }),
  makeCompendiumEntry(1, {
    id: 'w-martial-axe',
    category: 'weapon',
    nameEn: 'Martial Axe',
    nameRu: 'Воинский топор',
    level: 2,
    rarity: 'uncommon',
    traits: ['fire', 'magical'],
    source: 'Book B',
    priceCp: 200,
    facets: weaponFacets('martial', 'axe'),
  }),
  makeCompendiumEntry(2, {
    id: 'w-simple-sword',
    category: 'weapon',
    nameEn: 'Simple Sword',
    nameRu: 'Простой меч',
    level: 0,
    rarity: 'common',
    traits: ['fire'],
    source: 'Book A',
    priceCp: 50,
    facets: weaponFacets('simple', 'sword'),
  }),
  makeCompendiumEntry(3, {
    id: 'w-unarmed-brawling',
    category: 'weapon',
    nameEn: 'Unarmed Strike',
    nameRu: 'Безоружный удар',
    level: 0,
    rarity: 'common',
    traits: ['cold'],
    source: 'Book A',
    priceCp: 0,
    facets: weaponFacets('unarmed', 'brawling'),
  }),
  makeCompendiumEntry(4, {
    id: 'w-simple-no-group',
    category: 'weapon',
    nameEn: 'Holy Water',
    nameRu: 'Святая вода',
    level: 1,
    rarity: 'common',
    traits: ['fire'],
    source: 'Book A',
    priceCp: 100,
    facets: weaponFacets('simple'),
  }),
  makeCompendiumEntry(5, {
    id: 'a-light-leather',
    category: 'armor',
    nameEn: 'Leather Armor',
    nameRu: 'Кожаный доспех',
    level: 1,
    rarity: 'common',
    traits: ['fire'],
    source: 'Book A',
    priceCp: 200,
    facets: armorFacets('light', 'leather'),
  }),
  makeCompendiumEntry(6, {
    id: 'a-heavy-plate',
    category: 'armor',
    nameEn: 'Plate Armor',
    nameRu: 'Латный доспех',
    level: 2,
    rarity: 'uncommon',
    traits: ['fire', 'magical'],
    source: 'Book B',
    priceCp: 300,
    facets: armorFacets('heavy', 'plate'),
  }),
  makeCompendiumEntry(7, {
    id: 'a-light-cloth',
    category: 'armor',
    nameEn: 'Explorer Clothes',
    nameRu: 'Одежда исследователя',
    level: 0,
    rarity: 'common',
    traits: ['cold'],
    source: 'Book A',
    priceCp: 10,
    facets: armorFacets('light', 'cloth'),
  }),
  makeCompendiumEntry(8, {
    id: 'a-unarmored-no-group',
    category: 'armor',
    nameEn: 'Robe',
    nameRu: 'Мантия',
    level: 1,
    rarity: 'common',
    traits: ['fire'],
    source: 'Book A',
    priceCp: 20,
    facets: armorFacets('unarmored'),
  }),
];
const core = new CompendiumSearchCore(entries);

describe('CompendiumSearchCore weapon/armor multi-filters (Foundry equipment semantics)', () => {
  it('ORs multiple weapon categories and multiple weapon groups in foundry mode', () => {
    expect(
      ids(core, {
        categories: ['weapon'],
        weaponCategories: ['martial', 'simple'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual([
      'w-martial-sword',
      'w-martial-axe',
      'w-simple-sword',
      'w-simple-no-group',
    ]);

    expect(
      ids(core, {
        categories: ['weapon'],
        weaponGroups: ['axe', 'brawling'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual(['w-martial-axe', 'w-unarmed-brawling']);
  });

  it('ORs multiple armor categories and groups and keeps missing group entries selectable by category', () => {
    expect(
      ids(core, {
        categories: ['armor'],
        armorCategories: ['light', 'heavy'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual(['a-light-leather', 'a-heavy-plate', 'a-light-cloth']);

    expect(
      ids(core, {
        categories: ['armor'],
        armorGroups: ['plate', 'cloth'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual(['a-heavy-plate', 'a-light-cloth']);

    expect(
      ids(core, {
        categories: ['armor'],
        armorCategories: ['unarmored'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual(['a-unarmored-no-group']);
  });

  it('combines category and group with OR in foundry mode, not AND', () => {
    const foundry = ids(core, {
      categories: ['weapon'],
      weaponCategories: ['martial'],
      weaponGroups: ['axe'],
      weaponArmorFilterMode: 'foundry',
    });
    const legacy = ids(core, {
      categories: ['weapon'],
      weaponCategories: ['martial'],
      weaponGroups: ['axe'],
    });
    expect(foundry).toEqual(['w-martial-sword', 'w-martial-axe']);
    expect(legacy).toEqual(['w-martial-axe']);
  });

  it('keeps the legacy Delve contract (AND category/group, AND weapon/armor) by default', () => {
    expect(
      ids(core, {
        categories: ['weapon'],
        weaponCategories: ['martial'],
        weaponGroups: ['sword'],
      }),
    ).toEqual(['w-martial-sword']);
    expect(
      ids(core, {
        categories: ['armor'],
        armorCategories: ['light'],
        armorGroups: ['leather'],
      }),
    ).toEqual(['a-light-leather']);
    expect(
      ids(core, {
        weaponArmorFilterMode: 'legacy',
        weaponCategories: ['martial'],
        weaponGroups: ['sword'],
      }),
    ).toEqual(['w-martial-sword']);
    // Legacy OR inside one list still works unchanged.
    expect(ids(core, { weaponCategories: ['martial', 'unarmed'] })).toEqual([
      'w-martial-sword',
      'w-martial-axe',
      'w-unarmed-brawling',
    ]);
  });

  it('ANDs the weapon and armor panels in foundry mode', () => {
    expect(
      ids(core, {
        weaponCategories: ['martial'],
        armorCategories: ['light'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual([]);
    expect(
      ids(core, {
        weaponGroups: ['axe'],
        armorGroups: ['plate'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual([]);
  });

  it('does not invent matches for absent category/group values', () => {
    expect(
      ids(core, {
        weaponCategories: ['bogus'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual([]);
    expect(
      ids(core, {
        armorGroups: ['bogus'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual([]);
    expect(
      ids(core, {
        weaponGroups: ['shield'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual([]);
    expect(
      ids(core, {
        armorGroups: ['skeletal'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toEqual([]);
  });

  it('combines weapon/armor filters with item types, level, price, rarity, sources, traits and text', () => {
    const query: CompendiumSearchQuery = {
      text: 'martial',
      categories: ['weapon'],
      weaponCategories: ['martial', 'simple'],
      weaponGroups: ['sword'],
      weaponArmorFilterMode: 'foundry',
      minLevel: 1,
      maxLevel: 2,
      minPriceGp: 1,
      maxPriceGp: 2,
      rarities: ['common', 'uncommon'],
      sources: ['Book A', 'Book B'],
      traits: ['fire'],
      omitTraits: ['cold'],
    };
    expect(ids(core, query)).toEqual(['w-martial-sword', 'w-martial-axe']);
    expect(
      entries
        .filter(
          (entry) => matchesEntryQuery(entry, query) && matchesEntryText(entry, query.text),
        )
        .map((entry) => entry.id),
    ).toEqual(['w-martial-sword', 'w-martial-axe']);
    expect(ids(core, { ...query, traits: ['fire', 'magical'], traitMode: 'and' })).toEqual([
      'w-martial-axe',
    ]);
    expect(ids(core, { ...query, omitTraits: ['magical'] })).toEqual(['w-martial-sword']);
    expect(ids(core, { ...query, sources: ['Book A'] })).toEqual(['w-martial-sword']);
  });

  it('paginates filtered results in foundry mode', () => {
    const query: CompendiumSearchQuery = {
      categories: ['weapon'],
      weaponCategories: ['martial', 'simple'],
      weaponArmorFilterMode: 'foundry',
      sortBy: 'name-asc',
      sortLocale: 'en',
    };
    const first = core.search({ ...query, offset: 0, limit: 2 });
    const second = core.search({ ...query, offset: 2, limit: 2 });
    expect(first.totalMatches).toBe(4);
    expect([...first.entries, ...second.entries].map((entry) => entry.id)).toHaveLength(4);
    expect(new Set([...first.entries, ...second.entries].map((entry) => entry.id)).size).toBe(4);
  });

  it('normalizes cache keys for reordered/duplicate selections and distinguishes modes', () => {
    const base = compendiumSearchCacheKey({
      weaponCategories: ['martial', 'simple'],
      weaponGroups: ['sword', 'axe'],
      armorCategories: ['light'],
      armorGroups: ['leather'],
      weaponArmorFilterMode: 'foundry',
    });
    expect(
      compendiumSearchCacheKey({
        weaponCategories: ['simple', 'martial', 'simple'],
        weaponGroups: ['axe', 'sword'],
        armorCategories: ['light'],
        armorGroups: ['leather'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).toBe(base);
    expect(compendiumSearchCacheKey({ weaponCategories: [] })).toBe(
      compendiumSearchCacheKey({}),
    );
    expect(compendiumSearchCacheKey({ weaponArmorFilterMode: 'legacy' })).toBe(
      compendiumSearchCacheKey({}),
    );
    expect(
      compendiumSearchCacheKey({
        weaponCategories: ['martial'],
        weaponArmorFilterMode: 'foundry',
      }),
    ).not.toBe(
      compendiumSearchCacheKey({
        weaponCategories: ['martial'],
        weaponArmorFilterMode: 'legacy',
      }),
    );
  });

  it('collects catalog options only from the full index and not absent values', () => {
    const catalog = core.getFacetCatalog(['weapon', 'armor']);
    expect(catalog.weaponCategories).toEqual(['martial', 'simple', 'unarmed']);
    expect(catalog.weaponGroups).toEqual(['axe', 'brawling', 'sword']);
    expect(catalog.armorCategories).toEqual(['heavy', 'light', 'unarmored']);
    expect(catalog.armorGroups).toEqual(['cloth', 'leather', 'plate']);
    expect(catalog.weaponCategories).not.toContain('advanced');
    expect(catalog.weaponGroups).not.toContain('shield');
    expect(catalog.armorGroups).not.toContain('skeletal');
  });
});
