// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DuiVirtualList } from '@delve/ui';
import type { CompendiumFacetCatalog, Pf2eCompendiumEntry } from '../compendium/index.js';
import { makeCompendiumEntries } from '../../tests/compendiumTestFixtures.js';
import {
  deferred,
  makeFacetCatalog,
  mountCompendiumBrowser,
  settle,
} from '../../tests/compendiumBrowserTestUtils.js';

const SOURCES = [
  'Monster Core',
  'Pathfinder Player Core',
  'Player Core',
  'Player Core 2',
] as const;

function sourceCatalog(): Promise<CompendiumFacetCatalog> {
  return Promise.resolve(makeFacetCatalog({ sources: [...SOURCES] }));
}

function lastQuery<T>(calls: readonly T[]): T {
  return calls.at(-1)!;
}

function sourceOption(
  wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper'],
  source: string,
) {
  return wrapper.get(`[data-testid="pf2e-source-option"][data-source="${source}"]`);
}

async function openSources(
  wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper'],
): Promise<void> {
  await wrapper.get('[data-testid="pf2e-group-source"]').trigger('click');
  await settle();
}

async function toggleSource(
  wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper'],
  source: string,
): Promise<void> {
  const input = sourceOption(wrapper, source).get('input[type="checkbox"]');
  const checked = (input.element as HTMLInputElement).checked;
  await input.setValue(!checked);
  await settle();
}

describe('PF2e Compendium Browser multi-source filter', () => {
  it('selects several sources, filters only the list, preserves selection and clears', async () => {
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: { getFacetCatalog: sourceCatalog },
    });
    await openSources(wrapper);

    expect(
      wrapper.findAll('[data-testid="pf2e-source-option"]').map((row) => row.attributes('data-source')),
    ).toEqual([...SOURCES]);
    expect(wrapper.get('[data-testid="pf2e-source-selected-count"]').text()).toContain(
      'Выбрано: 0',
    );
    expect(wrapper.find('[data-testid="pf2e-source-clear"]').exists()).toBe(false);

    await toggleSource(wrapper, 'Player Core');
    expect(lastQuery(searchCalls)).toMatchObject({ sources: ['Player Core'] });
    expect(lastQuery(searchCalls).source).toBeUndefined();
    expect(sourceOption(wrapper, 'Player Core').classes()).toContain('active');
    expect(wrapper.get('[data-testid="pf2e-source-selected-count"]').text()).toContain(
      'Выбрано: 1',
    );

    const sourceSearch = wrapper.get('[data-testid="pf2e-source-search"] input');
    await sourceSearch.setValue('core 2');
    await settle();
    expect(
      wrapper.findAll('[data-testid="pf2e-source-option"]').map((row) => row.attributes('data-source')),
    ).toEqual(['Player Core 2']);
    expect(lastQuery(searchCalls).sources).toEqual(['Player Core']);

    await toggleSource(wrapper, 'Player Core 2');
    expect(lastQuery(searchCalls).sources).toEqual(['Player Core', 'Player Core 2']);
    expect(wrapper.get('[data-testid="pf2e-source-selected-count"]').text()).toContain(
      'Выбрано: 2',
    );

    await sourceSearch.setValue('');
    await settle();
    expect(
      wrapper.findAll('[data-testid="pf2e-source-option"]').length,
    ).toBe(SOURCES.length);
    expect(sourceOption(wrapper, 'Player Core').classes()).toContain('active');
    expect(sourceOption(wrapper, 'Player Core 2').classes()).toContain('active');
    expect(lastQuery(searchCalls).sources).toEqual(['Player Core', 'Player Core 2']);

    await toggleSource(wrapper, 'Player Core');
    expect(lastQuery(searchCalls).sources).toEqual(['Player Core 2']);

    await wrapper.get('[data-testid="pf2e-source-clear"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).sources).toBeUndefined();
    expect(wrapper.get('[data-testid="pf2e-source-selected-count"]').text()).toContain(
      'Выбрано: 0',
    );
    expect(wrapper.find('[data-testid="pf2e-source-clear"]').exists()).toBe(false);

    await toggleSource(wrapper, 'Player Core');
    await sourceSearch.setValue('monster');
    await settle();
    await wrapper.get('[data-testid="pf2e-browser-reset"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).sources).toBeUndefined();
    expect(
      wrapper.findAll('[data-testid="pf2e-source-option"]').length,
    ).toBe(SOURCES.length);
    expect(wrapper.get('[data-testid="pf2e-source-selected-count"]').text()).toContain(
      'Выбрано: 0',
    );
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('restarts from offset 0, resets total/error and ignores pending pages when sources change', async () => {
    const entries = makeCompendiumEntries(500, (index) => ({
      source: index < 250 ? 'Player Core' : 'Player Core 2',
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
      store: {
        entries,
        getFacetCatalog: sourceCatalog,
        searchEntries: (query) => {
          if (query.offset === 250) return stalePage.promise;
          const selected = query.sources ?? [];
          const filtered =
            selected.length > 0
              ? entries.filter((entry) => selected.includes(entry.source))
              : entries;
          const offset = query.offset ?? 0;
          const limit = query.limit ?? 50;
          return Promise.resolve(
            resultOf(filtered.slice(offset, offset + limit), filtered.length),
          );
        },
      },
    });
    await openSources(wrapper);
    const itemsOf = () =>
      wrapper.findComponent(DuiVirtualList).props('items') as Pf2eCompendiumEntry[];
    expect(itemsOf()).toHaveLength(250);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('500');

    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();
    expect(searchCalls.some((call) => call.offset === 250)).toBe(true);
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(true);

    await toggleSource(wrapper, 'Player Core');
    expect(lastQuery(searchCalls)).toMatchObject({
      offset: 0,
      sources: ['Player Core'],
    });
    expect(itemsOf()).toHaveLength(250);
    expect(itemsOf().every((entry) => entry.source === 'Player Core')).toBe(true);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('250');
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);

    stalePage.resolve(resultOf(entries.slice(250, 500), 500));
    await settle();
    expect(itemsOf()).toHaveLength(250);
    expect(itemsOf().every((entry) => entry.source === 'Player Core')).toBe(true);
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});

describe('PF2e Compendium Browser multi-action category and skill filters', () => {
  it('selects several action categories with OR semantics and keeps action cost', async () => {
    const { wrapper, searchCalls, filterRequest, store } = await mountCompendiumBrowser({
      ctx: { initialTab: 'actions' },
      store: { getFacetCatalog: sourceCatalog },
    });

    await wrapper.get('[data-testid="pf2e-action-category-offensive"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({ actionCategories: ['offensive'] });

    await wrapper.get('[data-testid="pf2e-action-category-defensive"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      actionCategories: ['offensive', 'defensive'],
    });
    expect(wrapper.get('[data-testid="pf2e-action-category-offensive"]').attributes('aria-pressed')).toBe(
      'true',
    );

    await wrapper.get('[data-testid="pf2e-action-cost-1"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      actionCategories: ['offensive', 'defensive'],
      actionCosts: ['1'],
    });

    filterRequest.value = {
      tab: 'actions',
      filters: { actionCategory: 'familiar' },
    };
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({ actionCategories: ['familiar'] });
    expect(wrapper.get('[data-testid="pf2e-action-category-familiar"]').classes()).toContain(
      'active',
    );

    filterRequest.value = {
      tab: 'actions',
      filters: {
        actionCategories: ['offensive', 'defensive', 'interaction', 'bogus', 'offensive'],
      },
    };
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      actionCategories: ['offensive', 'defensive', 'interaction'],
    });
    expect(wrapper.find('[data-testid="pf2e-action-category-bogus"]').exists()).toBe(false);

    await wrapper.get('[data-testid="pf2e-browser-reset"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).actionCategories).toBeUndefined();
    expect(lastQuery(searchCalls).actionCosts).toBeUndefined();
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('selects several feat skills, combines them with feat categories and applies valid deep links', async () => {
    const { wrapper, searchCalls, filterRequest, store } = await mountCompendiumBrowser({
      ctx: { initialTab: 'feats' },
      store: { getFacetCatalog: sourceCatalog },
    });

    await wrapper.get('[data-testid="pf2e-skill-athletics"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({ skills: ['athletics'] });

    await wrapper.get('[data-testid="pf2e-skill-acrobatics"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({ skills: ['athletics', 'acrobatics'] });

    await wrapper.get('[data-testid="pf2e-feat-cat-general"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      featCategories: ['general'],
      skills: ['athletics', 'acrobatics'],
    });

    filterRequest.value = {
      tab: 'feats',
      filters: { skills: ['stealth', 'bogus', 'medicine', 'stealth'] },
    };
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({ skills: ['stealth', 'medicine'] });
    expect(wrapper.get('[data-testid="pf2e-skill-stealth"]').classes()).toContain('active');
    expect(wrapper.get('[data-testid="pf2e-skill-medicine"]').classes()).toContain('active');

    await wrapper.get('[data-testid="pf2e-browser-tab-actions"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).skills).toBeUndefined();
    await wrapper.get('[data-testid="pf2e-skill-athletics"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-action-category-offensive"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      skills: ['athletics'],
      actionCategories: ['offensive'],
    });

    await wrapper.get('[data-testid="pf2e-browser-reset"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).skills).toBeUndefined();
    expect(lastQuery(searchCalls).actionCategories).toBeUndefined();
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});

describe('PF2e Compendium Browser deep-link batching and async catalog safety', () => {
  it('applies source deep links before catalog load, keeps them and prefers sources over source', async () => {
    const tabCatalog = deferred<CompendiumFacetCatalog>();
    const { wrapper, searchCalls, filterRequest, store } = await mountCompendiumBrowser({
      ctx: {
        initialTab: 'spells',
        initialFilters: { source: 'Monster Core' },
      },
      store: {
        getFacetCatalog: (categories) =>
          categories ? tabCatalog.promise : Promise.resolve(makeFacetCatalog({ sources: [...SOURCES] })),
      },
    });
    await settle();
    expect(searchCalls).toHaveLength(0);

    tabCatalog.resolve(makeFacetCatalog({ sources: [...SOURCES] }));
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({ sources: ['Monster Core'] });
    expect(lastQuery(searchCalls).source).toBeUndefined();
    await openSources(wrapper);
    expect(sourceOption(wrapper, 'Monster Core').classes()).toContain('active');
    expect(wrapper.get('[data-testid="pf2e-source-selected-count"]').text()).toContain(
      'Выбрано: 1',
    );

    filterRequest.value = {
      tab: 'spells',
      filters: {
        source: 'Monster Core',
        sources: ['Pathfinder Player Core', ' player core 2 ', 'PLAYER CORE 2'],
      },
    };
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      sources: ['Pathfinder Player Core', 'player core 2'],
    });
    expect(wrapper.get('[data-testid="pf2e-source-selected-count"]').text()).toContain(
      'Выбрано: 2',
    );
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('batches deep-link filter changes into one search after loading the tab catalog', async () => {
    const entries = makeCompendiumEntries(5);
    const { wrapper, searchEntries, filterRequest, store } = await mountCompendiumBrowser({
      ctx: {
        initialTab: 'feats',
        initialFilters: {
          minLevel: 1,
          maxLevel: 3,
          rarities: ['common'],
          traits: ['fire'],
          sources: ['Player Core'],
          skills: ['athletics', 'acrobatics'],
          featCategories: ['general'],
        },
      },
      store: { entries, getFacetCatalog: sourceCatalog },
    });
    expect(searchEntries).toHaveBeenCalledTimes(1);
    expect(lastQuery(searchEntries.mock.calls.map(([query]) => query))).toMatchObject({
      minLevel: 1,
      maxLevel: 3,
      rarities: ['common'],
      traits: ['fire'],
      sources: ['Player Core'],
      skills: ['athletics', 'acrobatics'],
      featCategories: ['general'],
      offset: 0,
    });

    const callsBefore = searchEntries.mock.calls.length;
    filterRequest.value = {
      tab: 'feats',
      filters: {
        minLevel: 2,
        maxLevel: 5,
        rarities: ['rare'],
        sources: ['Player Core 2'],
        skills: ['stealth', 'medicine'],
        featCategories: ['skill'],
      },
    };
    await settle();
    expect(searchEntries.mock.calls.length).toBe(callsBefore + 1);
    expect(lastQuery(searchEntries.mock.calls.map(([query]) => query))).toMatchObject({
      minLevel: 2,
      maxLevel: 5,
      rarities: ['rare'],
      sources: ['Player Core 2'],
      skills: ['stealth', 'medicine'],
      featCategories: ['skill'],
      offset: 0,
    });
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});
