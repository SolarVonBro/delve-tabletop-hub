// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DuiVirtualList } from '@delve/ui';
import type { CompendiumFacetCatalog, Pf2eCompendiumEntry } from '../compendium/index.js';
import { makeCompendiumEntries, makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';
import {
  deferred,
  makeFacetCatalog,
  mountCompendiumBrowser,
  settle,
} from '../../tests/compendiumBrowserTestUtils.js';

function lastQuery<T>(calls: readonly T[]): T {
  return calls.at(-1)!;
}

function equipmentCatalog(
  overrides: Partial<CompendiumFacetCatalog> = {},
): CompendiumFacetCatalog {
  return makeFacetCatalog({
    categoryCounts: {
      spell: 1,
      feat: 2,
      npc: 0,
      affliction: 0,
      weapon: 4,
      armor: 3,
      shield: 0,
      consumable: 2,
      equipment: 2,
      backpack: 1,
      treasure: 0,
      kit: 0,
      rune: 0,
    },
    weaponCategories: ['martial', 'simple', 'advanced'],
    weaponGroups: ['sword', 'axe', 'bow'],
    armorCategories: ['light', 'heavy'],
    armorGroups: ['leather', 'plate'],
    ...overrides,
  });
}

function catalogProvider(overrides: Partial<CompendiumFacetCatalog> = {}) {
  return () => Promise.resolve(equipmentCatalog(overrides));
}

async function openWeaponArmor(
  wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper'],
): Promise<void> {
  const existing = wrapper.find('[data-testid="pf2e-group-weaponArmor"]');
  if (existing.exists()) {
    if (existing.attributes('aria-expanded') !== 'true') {
      await existing.trigger('click');
      await settle();
    }
    return;
  }
  await wrapper.get('[data-testid="pf2e-group-weaponArmor"]').trigger('click');
  await settle();
}

function groupInput(
  wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper'],
  testId: string,
) {
  return wrapper.get(`[data-testid="${testId}"] input`);
}

function itemsOf(wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper']) {
  return wrapper.findComponent(DuiVirtualList).props('items') as Pf2eCompendiumEntry[];
}

describe('PF2e Compendium Browser weapon/armor multi-select filters', () => {
  it('renders only catalog-present options in RU/EN and searches groups locally by RU/EN names', async () => {
    const ru = await mountCompendiumBrowser({
      ctx: { initialTab: 'equipment' },
      store: {
        getFacetCatalog: catalogProvider({
          weaponCategories: ['martial', 'simple'],
          weaponGroups: ['sword', 'axe'],
          armorCategories: ['light', 'heavy'],
          armorGroups: ['leather', 'plate'],
        }),
      },
    });
    await openWeaponArmor(ru.wrapper);

    expect(
      ru.wrapper
        .findAll('[data-testid="pf2e-weapon-category-list"] button')
        .map((button) => button.attributes('data-testid')),
    ).toEqual([
      'pf2e-weapon-category-simple',
      'pf2e-weapon-category-martial',
    ]);
    expect(ru.wrapper.find('[data-testid="pf2e-weapon-category-advanced"]').exists()).toBe(false);
    expect(ru.wrapper.find('[data-testid="pf2e-weapon-group-bow"]').exists()).toBe(false);
    expect(ru.wrapper.get('[data-testid="pf2e-weapon-category-simple"]').text()).toBe('Простое');
    expect(ru.wrapper.get('[data-testid="pf2e-weapon-group-sword"]').text()).toBe('Меч');
    expect(ru.wrapper.get('[data-testid="pf2e-armor-category-light"]').text()).toBe('Лёгкий');
    expect(ru.wrapper.get('[data-testid="pf2e-armor-group-plate"]').text()).toBe('Латная');
    expect(ru.wrapper.find('[data-testid="pf2e-armor-category-medium"]').exists()).toBe(false);
    expect(ru.wrapper.find('[data-testid="pf2e-armor-group-chain"]').exists()).toBe(false);

    const callsBefore = ru.searchCalls.length;
    await groupInput(ru.wrapper, 'pf2e-weapon-group-search').setValue('топор');
    await settle();
    expect(
      ru.wrapper
        .findAll('[data-testid="pf2e-weapon-group-list"] button')
        .map((button) => button.attributes('data-testid')),
    ).toEqual(['pf2e-weapon-group-axe']);
    await groupInput(ru.wrapper, 'pf2e-weapon-group-search').setValue('SWORD');
    await settle();
    expect(
      ru.wrapper
        .findAll('[data-testid="pf2e-weapon-group-list"] button')
        .map((button) => button.attributes('data-testid')),
    ).toEqual(['pf2e-weapon-group-sword']);
    await groupInput(ru.wrapper, 'pf2e-weapon-group-search').setValue('нет такой');
    await settle();
    expect(ru.wrapper.find('[data-testid="pf2e-weapon-group-no-matches"]').exists()).toBe(true);
    expect(ru.searchCalls.length).toBe(callsBefore);

    await groupInput(ru.wrapper, 'pf2e-armor-group-search').setValue('plate');
    await settle();
    expect(
      ru.wrapper
        .findAll('[data-testid="pf2e-armor-group-list"] button')
        .map((button) => button.attributes('data-testid')),
    ).toEqual(['pf2e-armor-group-plate']);
    ru.wrapper.unmount();
    ru.store.ensureLoaded.mockClear();

    const en = await mountCompendiumBrowser({
      locale: 'en',
      ctx: { initialTab: 'equipment' },
      store: { getFacetCatalog: catalogProvider() },
    });
    await openWeaponArmor(en.wrapper);
    expect(en.wrapper.get('[data-testid="pf2e-weapon-group-sword"]').text()).toBe('Sword');
    expect(en.wrapper.get('[data-testid="pf2e-armor-category-light"]').text()).toBe('Light');
    await groupInput(en.wrapper, 'pf2e-weapon-group-search').setValue('меч');
    await settle();
    expect(
      en.wrapper
        .findAll('[data-testid="pf2e-weapon-group-list"] button')
        .map((button) => button.attributes('data-testid')),
    ).toEqual(['pf2e-weapon-group-sword']);
    en.wrapper.unmount();
    en.store.ensureLoaded.mockClear();
  });

  it('selects multiple categories/groups, shows counts and active chips, and resets sections', async () => {
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      ctx: { initialTab: 'equipment' },
      store: { getFacetCatalog: catalogProvider() },
    });
    await openWeaponArmor(wrapper);

    await wrapper.get('[data-testid="pf2e-weapon-category-martial"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      weaponCategories: ['martial'],
      weaponArmorFilterMode: 'foundry',
      offset: 0,
      limit: 250,
    });
    expect(
      wrapper.get('[data-testid="pf2e-weapon-category-martial"]').attributes('aria-pressed'),
    ).toBe('true');
    expect(wrapper.get('[data-testid="pf2e-weapon-selected-count"]').text()).toContain(
      'Выбрано: 1',
    );

    await wrapper.get('[data-testid="pf2e-weapon-category-simple"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-weapon-group-sword"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-weapon-group-axe"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      weaponCategories: ['martial', 'simple'],
      weaponGroups: ['sword', 'axe'],
      weaponArmorFilterMode: 'foundry',
    });
    expect(wrapper.get('[data-testid="pf2e-weapon-selected-count"]').text()).toContain(
      'Выбрано: 4',
    );
    expect(wrapper.find('[data-testid="pf2e-active-filters"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="pf2e-active-weaponCategory-martial"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="pf2e-active-weaponGroup-axe"]').exists()).toBe(true);

    await wrapper.get('[data-testid="pf2e-active-weaponCategory-martial"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      weaponCategories: ['simple'],
      weaponGroups: ['sword', 'axe'],
    });
    expect(wrapper.find('[data-testid="pf2e-active-weaponCategory-martial"]').exists()).toBe(
      false,
    );

    await groupInput(wrapper, 'pf2e-weapon-group-search').setValue('sword');
    await settle();
    await wrapper.get('[data-testid="pf2e-weapon-clear"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).weaponCategories).toBeUndefined();
    expect(lastQuery(searchCalls).weaponGroups).toBeUndefined();
    expect(wrapper.get('[data-testid="pf2e-weapon-selected-count"]').text()).toContain(
      'Выбрано: 0',
    );
    expect(wrapper.find('[data-testid="pf2e-active-filters"]').exists()).toBe(false);
    expect((groupInput(wrapper, 'pf2e-weapon-group-search').element as HTMLInputElement).value).toBe(
      '',
    );

    await wrapper.get('[data-testid="pf2e-armor-category-light"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-armor-group-plate"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      armorCategories: ['light'],
      armorGroups: ['plate'],
      weaponArmorFilterMode: 'foundry',
    });
    expect(wrapper.get('[data-testid="pf2e-armor-selected-count"]').text()).toContain(
      'Выбрано: 2',
    );
    await wrapper.get('[data-testid="pf2e-armor-clear"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).armorCategories).toBeUndefined();
    expect(lastQuery(searchCalls).armorGroups).toBeUndefined();

    await wrapper.get('[data-testid="pf2e-weapon-category-martial"]').trigger('click');
    await settle();
    await wrapper.get('[data-testid="pf2e-browser-reset"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).weaponCategories).toBeUndefined();
    expect(lastQuery(searchCalls).weaponGroups).toBeUndefined();
    expect(lastQuery(searchCalls).armorCategories).toBeUndefined();
    expect(lastQuery(searchCalls).armorGroups).toBeUndefined();
    expect(lastQuery(searchCalls).weaponArmorFilterMode).toBe('foundry');
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('avoids hidden mutually exclusive weapon/armor and item-type filters when switching', async () => {
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      ctx: { initialTab: 'equipment' },
      store: { getFacetCatalog: catalogProvider() },
    });
    await openWeaponArmor(wrapper);

    await wrapper.get('[data-testid="pf2e-weapon-category-martial"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).weaponCategories).toEqual(['martial']);

    await wrapper.get('[data-testid="pf2e-armor-group-plate"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).weaponCategories).toBeUndefined();
    expect(lastQuery(searchCalls).weaponGroups).toBeUndefined();
    expect(lastQuery(searchCalls).armorGroups).toEqual(['plate']);
    expect(wrapper.find('[data-testid="pf2e-active-weaponCategory-martial"]').exists()).toBe(
      false,
    );

    // Selecting armor item type excludes weapon filters; selecting a weapon filter restores it.
    await wrapper.get('[data-testid="pf2e-eq-type-armor"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).categories).toEqual(['armor']);
    await wrapper.get('[data-testid="pf2e-weapon-category-simple"]').trigger('click');
    await settle();
    const query = lastQuery(searchCalls);
    expect(query.categories).toEqual(['armor', 'weapon']);
    expect(query.weaponCategories).toEqual(['simple']);
    expect(query.armorCategories).toBeUndefined();
    expect(query.armorGroups).toBeUndefined();

    // Removing the armor item type clears stale armor-specific filters.
    await wrapper.get('[data-testid="pf2e-armor-category-light"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).armorCategories).toEqual(['light']);
    await wrapper.get('[data-testid="pf2e-eq-type-armor"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).categories).toEqual(['weapon']);
    expect(lastQuery(searchCalls).armorCategories).toBeUndefined();
    await wrapper.get('[data-testid="pf2e-eq-type-weapon"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).categories).toContain('armor');
    expect(lastQuery(searchCalls).armorCategories).toBeUndefined();

    await wrapper.get('[data-testid="pf2e-browser-tab-feats"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).weaponCategories).toBeUndefined();
    expect(lastQuery(searchCalls).armorCategories).toBeUndefined();
    expect(lastQuery(searchCalls).weaponArmorFilterMode).toBeUndefined();
    await wrapper.get('[data-testid="pf2e-browser-tab-equipment"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).weaponCategories).toBeUndefined();
    expect(lastQuery(searchCalls).armorCategories).toBeUndefined();
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('applies plural and legacy singular deep links, keeps mode, combines filters and prunes absent values after catalog load', async () => {
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      ctx: {
        initialTab: 'equipment',
        initialQuery: 'sword',
        initialFilters: {
          minLevel: 1,
          maxLevel: 5,
          rarities: ['common', 'uncommon'],
          traits: ['fire'],
          omitTraits: ['cold'],
          traitMode: 'or',
          sources: ['Book A'],
          weaponCategory: 'martial',
          weaponCategories: ['simple', 'martial', 'bogus', 'martial'],
          weaponGroup: 'sword',
          weaponGroups: ['axe', 'bogus'],
          armorCategory: 'light',
          armorCategories: ['heavy', 'bogus'],
          armorGroup: 'plate',
          armorGroups: ['plate', 'bogus'],
          weaponArmorFilterMode: 'legacy',
        },
      },
      store: { getFacetCatalog: catalogProvider() },
    });
    expect(lastQuery(searchCalls)).toMatchObject({
      text: 'sword',
      minLevel: 1,
      maxLevel: 5,
      rarities: ['common', 'uncommon'],
      traits: ['fire'],
      omitTraits: ['cold'],
      traitMode: 'or',
      sources: ['Book A'],
      weaponCategories: ['martial', 'simple'],
      weaponGroups: ['sword', 'axe'],
      armorCategories: ['light', 'heavy'],
      armorGroups: ['plate'],
      weaponArmorFilterMode: 'legacy',
      offset: 0,
    });
    await openWeaponArmor(wrapper);
    expect(wrapper.get('[data-testid="pf2e-weapon-category-martial"]').classes()).toContain(
      'active',
    );
    expect(wrapper.get('[data-testid="pf2e-weapon-category-simple"]').classes()).toContain(
      'active',
    );
    expect(wrapper.find('[data-testid="pf2e-active-weaponGroup-axe"]').exists()).toBe(true);
    wrapper.unmount();
    store.ensureLoaded.mockClear();

    const tabCatalog = deferred<CompendiumFacetCatalog>();
    const pending = await mountCompendiumBrowser({
      ctx: {
        initialTab: 'equipment',
        initialFilters: {
          weaponCategories: ['martial', 'advanced', 'missing'],
          armorGroups: ['plate', 'chain'],
        },
      },
      store: {
        getFacetCatalog: (categories) =>
          categories
            ? tabCatalog.promise
            : Promise.resolve(equipmentCatalog({ weaponCategories: ['martial'], armorGroups: ['plate'] })),
      },
    });
    await settle();
    expect(pending.searchCalls).toHaveLength(0);
    tabCatalog.resolve(
      equipmentCatalog({ weaponCategories: ['martial'], armorGroups: ['plate'] }),
    );
    await settle();
    expect(lastQuery(pending.searchCalls)).toMatchObject({
      weaponCategories: ['martial'],
      armorGroups: ['plate'],
      weaponArmorFilterMode: 'foundry',
      offset: 0,
    });
    await openWeaponArmor(pending.wrapper);
    expect(pending.wrapper.find('[data-testid="pf2e-weapon-category-advanced"]').exists()).toBe(
      false,
    );
    expect(pending.wrapper.find('[data-testid="pf2e-active-weaponCategory-advanced"]').exists()).toBe(
      false,
    );
    pending.wrapper.unmount();
    pending.store.ensureLoaded.mockClear();
  });

  it('combines equipment filters with price, rarity, sources, traits and text in the browser query', async () => {
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      ctx: {
        initialTab: 'equipment',
        initialQuery: 'sword',
        initialFilters: {
          minLevel: 1,
          maxLevel: 4,
          rarities: ['common'],
          traits: ['fire'],
          omitTraits: ['cold'],
          sources: ['Book A'],
        },
      },
      store: { getFacetCatalog: catalogProvider() },
    });
    await openWeaponArmor(wrapper);
    await wrapper.get('[data-testid="pf2e-weapon-category-martial"]').trigger('click');
    await settle();
    await wrapper.get('[data-testid="pf2e-group-priceMagic"]').trigger('click');
    await settle();
    await wrapper.get('input[placeholder="От зм"]').setValue('1');
    await wrapper.get('input[placeholder="До зм"]').setValue('25');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      text: 'sword',
      minLevel: 1,
      maxLevel: 4,
      rarities: ['common'],
      traits: ['fire'],
      omitTraits: ['cold'],
      sources: ['Book A'],
      weaponCategories: ['martial'],
      weaponArmorFilterMode: 'foundry',
      minPriceGp: 1,
      maxPriceGp: 25,
      offset: 0,
    });
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('resets pagination and ignores a stale next page when weapon filters change', async () => {
    const entries = makeCompendiumEntries(500, (index) => ({
      id: `eq-${String(index).padStart(4, '0')}`,
      category: 'weapon',
      facets: {
        hasRu: true,
        weaponCategory: index < 250 ? 'martial' : 'simple',
        weaponGroup: index < 250 ? 'sword' : 'axe',
      },
    }));
    const stalePage = deferred<{
      entries: Pf2eCompendiumEntry[];
      totalMatches: number;
      backend: 'memory';
      elapsedMs: number;
    }>();
    const resultOf = (items: Pf2eCompendiumEntry[], total = items.length) => ({
      entries: [...items],
      totalMatches: total,
      backend: 'memory' as const,
      elapsedMs: 1,
    });
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      ctx: { initialTab: 'equipment' },
      store: {
        entries,
        getFacetCatalog: catalogProvider(),
        searchEntries: (query) => {
          if (query.offset === 250) return stalePage.promise;
          const selected = query.weaponGroups ?? [];
          const filtered =
            selected.length > 0
              ? entries.filter((entry) => selected.includes(entry.facets?.weaponGroup ?? ''))
              : entries;
          return Promise.resolve(resultOf(filtered.slice(0, 250), filtered.length));
        },
      },
    });
    await openWeaponArmor(wrapper);
    expect(itemsOf(wrapper)).toHaveLength(250);
    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();
    expect(searchCalls.some((call) => call.offset === 250)).toBe(true);
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(true);

    await wrapper.get('[data-testid="pf2e-weapon-group-axe"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      weaponGroups: ['axe'],
      offset: 0,
      limit: 250,
    });
    expect(itemsOf(wrapper)).toHaveLength(250);
    expect(
      itemsOf(wrapper).every((entry) => entry.facets?.weaponGroup === 'axe'),
    ).toBe(true);
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(false);

    stalePage.resolve(resultOf(entries.slice(250, 500), 500));
    await settle();
    expect(itemsOf(wrapper)).toHaveLength(250);
    expect(
      itemsOf(wrapper).every((entry) => entry.facets?.weaponGroup === 'axe'),
    ).toBe(true);
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);

    // Retry path still works after a filtered query failure on the next page.
    let attempts = 0;
    const retryAll = makeCompendiumEntries(350, (index) => ({
      id: `retry-${String(index).padStart(3, '0')}`,
      category: 'weapon',
      facets: { hasRu: true, weaponCategory: 'martial', weaponGroup: 'sword' },
    }));
    const retryWrapper = await mountCompendiumBrowser({
      ctx: { initialTab: 'equipment' },
      store: {
        entries: retryAll,
        getFacetCatalog: catalogProvider(),
        searchEntries: (query) => {
          const offset = query.offset ?? 0;
          if (offset === 250) {
            attempts++;
            if (attempts === 1) return Promise.reject(new Error('next page failed'));
            return Promise.resolve(resultOf(retryAll.slice(250, 350), 350));
          }
          return Promise.resolve(resultOf(retryAll.slice(0, 250), 350));
        },
      },
    });
    await openWeaponArmor(retryWrapper.wrapper);
    await retryWrapper.wrapper.get('[data-testid="pf2e-weapon-category-martial"]').trigger('click');
    await settle();
    retryWrapper
      .wrapper.findComponent(DuiVirtualList)
      .vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
    await settle();
    expect(retryWrapper.wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(
      true,
    );
    await retryWrapper.wrapper
      .get('[data-testid="pf2e-browser-retry-next-page"]')
      .trigger('click');
    await settle();
    expect(retryWrapper.wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(
      false,
    );
    expect(lastQuery(retryWrapper.searchCalls)).toMatchObject({
      weaponCategories: ['martial'],
      offset: 250,
      limit: 250,
    });
    wrapper.unmount();
    store.ensureLoaded.mockClear();
    retryWrapper.wrapper.unmount();
    retryWrapper.store.ensureLoaded.mockClear();
  });

  it('does not load segments during filtered browser searches and keeps existing preview/import/drag', async () => {
    const entries = [
      makeCompendiumEntry(0, {
        id: 'weapon-sword',
        category: 'weapon',
        nameRu: 'Длинный меч',
        nameEn: 'Longsword',
        facets: { hasRu: true, weaponCategory: 'martial', weaponGroup: 'sword' },
      }),
      makeCompendiumEntry(1, {
        id: 'weapon-axe',
        category: 'weapon',
        nameRu: 'Топор',
        nameEn: 'Axe',
        facets: { hasRu: true, weaponCategory: 'martial', weaponGroup: 'axe' },
      }),
    ];
    const { wrapper, getEntry, store, calls } = await mountCompendiumBrowser({
      ctx: { initialTab: 'equipment' },
      store: {
        entries,
        getFacetCatalog: catalogProvider(),
        searchEntries: (query) => {
          const selected = query.weaponGroups ?? [];
          const filtered =
            selected.length > 0
              ? entries.filter((entry) => selected.includes(entry.facets?.weaponGroup ?? ''))
              : entries;
          return Promise.resolve({
            entries: filtered,
            totalMatches: filtered.length,
            backend: 'memory' as const,
            elapsedMs: 1,
          });
        },
      },
    });
    await openWeaponArmor(wrapper);
    const callsBefore = getEntry.mock.calls.length;
    await wrapper.get('[data-testid="pf2e-weapon-group-axe"]').trigger('click');
    await settle();
    expect(getEntry).toHaveBeenCalledTimes(callsBefore);
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['weapon-axe']);

    await wrapper.get('[data-testid="pf2e-compendium-open-sheet"]').trigger('click');
    await settle();
    expect(calls.openEntryPreview).toHaveBeenCalledWith('weapon-axe');

    (store as unknown as { instantiateEntry: () => Promise<unknown> }).instantiateEntry =
      async () => ({
        kind: 'Item',
        doc: { id: 'weapon-axe', name: 'Axe', type: 'weapon', system: {} },
      });
    await wrapper.get('[data-testid="pf2e-compendium-import"]').trigger('click');
    await settle();
    expect(calls.importItem).toHaveBeenCalled();

    const row = wrapper.get('[data-testid="pf2e-compendium-entry"]');
    const transfer = {
      data: {} as Record<string, string>,
      setData(type: string, value: string) {
        this.data[type] = value;
      },
      effectAllowed: '',
    };
    await row.trigger('dragstart', { dataTransfer: transfer });
    expect(JSON.parse(transfer.data['application/x-delve-drag'])).toMatchObject({
      kind: 'CompendiumEntry',
      id: 'weapon-axe',
      itemType: 'weapon',
    });
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});
