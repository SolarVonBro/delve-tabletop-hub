// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DuiVirtualList } from '@delve/ui';
import type { CompendiumFacetCatalog, Pf2eCompendiumEntry } from '../compendium/index.js';
import { makeCompendiumEntries } from '../../tests/compendiumTestFixtures.js';
import {
  makeFacetCatalog,
  mountCompendiumBrowser,
  settle,
} from '../../tests/compendiumBrowserTestUtils.js';

function lastQuery<T>(calls: readonly T[]): T {
  return calls.at(-1)!;
}

function exactCatalog(times: readonly string[]) {
  return (categories?: readonly string[]): Promise<CompendiumFacetCatalog> =>
    Promise.resolve(
      makeFacetCatalog(
        categories?.includes('spell') || categories === undefined
          ? { castingTimes: [...times] }
          : {},
      ),
    );
}

function itemsOf(wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper']) {
  return wrapper.findComponent(DuiVirtualList).props('items') as Pf2eCompendiumEntry[];
}

describe('PF2e Compendium Browser dynamic exact casting-time filter', () => {
  it('builds options only from catalog values in the required numeric order with RU/EN labels', async () => {
    const times = [
      '1-week',
      '10-minutes',
      '1',
      'free',
      '1-hour',
      '1-to-3',
      'reaction',
      '2',
      '1-minute',
      '3',
      '1-or-2',
      '2-or-3',
      '1-day',
      '2-to-2-rounds',
    ];
    const ru = await mountCompendiumBrowser({ store: { getFacetCatalog: exactCatalog(times) } });
    const options = ru.wrapper.findAll('[data-casting-time]');
    expect(options.map((button) => button.attributes('data-casting-time'))).toEqual([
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
      '10-minutes',
      '1-hour',
      '1-day',
      '1-week',
    ]);
    expect(ru.wrapper.get('[data-testid="pf2e-casting-time-free"]').text()).toBe(
      'Свободное действие',
    );
    expect(ru.wrapper.get('[data-testid="pf2e-casting-time-reaction"]').text()).toBe('Реакция');
    expect(ru.wrapper.get('[data-testid="pf2e-casting-time-1-to-3"]').text()).toBe('1–3 действия');
    expect(ru.wrapper.get('[data-testid="pf2e-casting-time-10-minutes"]').text()).toBe('10 минут');
    expect(ru.wrapper.get('[data-testid="pf2e-casting-time-1-hour"]').text()).toBe('1 час');
    expect(ru.wrapper.find('[data-testid="pf2e-spell-time-1"]').exists()).toBe(false);
    ru.wrapper.unmount();
    ru.store.ensureLoaded.mockClear();

    const en = await mountCompendiumBrowser({
      locale: 'en',
      store: { getFacetCatalog: exactCatalog(times) },
    });
    expect(en.wrapper.get('[data-testid="pf2e-casting-time-free"]').text()).toBe('Free Action');
    expect(en.wrapper.get('[data-testid="pf2e-casting-time-1-or-2"]').text()).toBe(
      '1 or 2 actions',
    );
    expect(en.wrapper.get('[data-testid="pf2e-casting-time-2-to-2-rounds"]').text()).toBe(
      '2–2 rounds',
    );
    expect(en.wrapper.get('[data-testid="pf2e-casting-time-10-minutes"]').text()).toBe(
      '10 minutes',
    );
    en.wrapper.unmount();
    en.store.ensureLoaded.mockClear();
  });

  it('does not invent options missing from the catalog', async () => {
    const { wrapper, store } = await mountCompendiumBrowser({
      store: { getFacetCatalog: exactCatalog(['1-minute', '10-minutes']) },
    });
    expect(
      wrapper
        .findAll('[data-casting-time]')
        .map((button) => button.attributes('data-casting-time')),
    ).toEqual(['1-minute', '10-minutes']);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('filters with OR before pagination, resets offset and clears the specific time filter', async () => {
    const entries = makeCompendiumEntries(500, (index) => ({
      id: `ct-${String(index).padStart(4, '0')}`,
      category: 'spell',
      facets: { hasRu: true, castingTime: index < 250 ? '1-minute' : '10-minutes' },
    }));
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        getFacetCatalog: exactCatalog(['1-minute', '10-minutes']),
        searchEntries: (query) => {
          const selected = query.castingTimes ?? [];
          const filtered =
            selected.length > 0
              ? entries.filter((entry) => selected.includes(entry.facets?.castingTime ?? ''))
              : entries;
          const offset = query.offset ?? 0;
          const limit = query.limit ?? 50;
          return Promise.resolve({
            entries: filtered.slice(offset, offset + limit),
            totalMatches: filtered.length,
            backend: 'memory' as const,
            elapsedMs: 1,
          });
        },
      },
    });
    expect(itemsOf(wrapper)).toHaveLength(250);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('500');

    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();
    expect(searchCalls.some((call) => call.offset === 250)).toBe(true);

    await wrapper.get('[data-testid="pf2e-casting-time-1-minute"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      castingTimes: ['1-minute'],
      offset: 0,
      limit: 250,
    });
    expect(lastQuery(searchCalls).actionCosts).toBeUndefined();
    expect(itemsOf(wrapper)).toHaveLength(250);
    expect(itemsOf(wrapper).every((entry) => entry.facets?.castingTime === '1-minute')).toBe(true);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('250');
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(false);

    await wrapper.get('[data-testid="pf2e-casting-time-10-minutes"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      castingTimes: ['1-minute', '10-minutes'],
      offset: 0,
    });
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('500');

    await wrapper.get('[data-testid="pf2e-casting-time-clear"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls).castingTimes).toBeUndefined();
    expect(lastQuery(searchCalls).actionCosts).toBeUndefined();
    expect(lastQuery(searchCalls).offset).toBe(0);
    expect(wrapper.find('[data-testid="pf2e-casting-time-clear"]').exists()).toBe(false);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('applies castingTimes deep links, drops invalid keys and never hides legacy actionCosts', async () => {
    const times = ['1-minute', '10-minutes', '1-to-3'];
    const first = await mountCompendiumBrowser({
      ctx: {
        initialTab: 'spells',
        initialFilters: {
          castingTimes: ['10-minutes', '1-minute', '1-minute', 'bogus'],
        },
      },
      store: { getFacetCatalog: exactCatalog(times) },
    });
    expect(lastQuery(first.searchCalls)).toMatchObject({
      castingTimes: ['1-minute', '10-minutes'],
      offset: 0,
    });
    expect(lastQuery(first.searchCalls).actionCosts).toBeUndefined();
    expect(
      first.wrapper.get('[data-testid="pf2e-casting-time-1-minute"]').attributes('aria-pressed'),
    ).toBe('true');
    expect(first.wrapper.find('[data-testid="pf2e-casting-time-bogus"]').exists()).toBe(false);

    first.filterRequest.value = { tab: 'spells', filters: { actionCosts: ['1'] } };
    await settle();
    expect(lastQuery(first.searchCalls)).toMatchObject({ actionCosts: ['1'] });
    expect(lastQuery(first.searchCalls).castingTimes).toBeUndefined();

    await first.wrapper.get('[data-testid="pf2e-casting-time-1-to-3"]').trigger('click');
    await settle();
    expect(lastQuery(first.searchCalls)).toMatchObject({ castingTimes: ['1-to-3'] });
    expect(lastQuery(first.searchCalls).actionCosts).toBeUndefined();

    await first.wrapper.get('[data-testid="pf2e-browser-reset"]').trigger('click');
    await settle();
    expect(lastQuery(first.searchCalls).castingTimes).toBeUndefined();
    expect(lastQuery(first.searchCalls).actionCosts).toBeUndefined();

    await first.wrapper.get('[data-testid="pf2e-casting-time-1-minute"]').trigger('click');
    await settle();
    expect(lastQuery(first.searchCalls).castingTimes).toEqual(['1-minute']);
    await first.wrapper.get('[data-testid="pf2e-browser-tab-feats"]').trigger('click');
    await settle();
    expect(lastQuery(first.searchCalls).castingTimes).toBeUndefined();
    expect(lastQuery(first.searchCalls).categories).toEqual(['feat']);
    await first.wrapper.get('[data-testid="pf2e-browser-tab-spells"]').trigger('click');
    await settle();
    expect(lastQuery(first.searchCalls).castingTimes).toBeUndefined();
    expect(lastQuery(first.searchCalls).categories).toEqual(['spell']);
    first.wrapper.unmount();
    first.store.ensureLoaded.mockClear();
  });

  it('does not fetch a segment for auto-selected rows on filter change, only on explicit row click', async () => {
    const entries = makeCompendiumEntries(2, (index) => ({
      id: index === 0 ? 'one-minute' : 'ten-minutes',
      category: 'spell',
      nameRu: index === 0 ? 'Минута' : 'Десять минут',
      facets: { hasRu: true, castingTime: index === 0 ? '1-minute' : '10-minutes' },
    }));
    const { wrapper, getEntry, store } = await mountCompendiumBrowser({
      store: {
        entries,
        getFacetCatalog: exactCatalog(['1-minute', '10-minutes']),
        searchEntries: (query) => {
          const selected = query.castingTimes ?? [];
          const filtered =
            selected.length > 0
              ? entries.filter((entry) => selected.includes(entry.facets?.castingTime ?? ''))
              : entries;
          return Promise.resolve({
            entries: filtered,
            totalMatches: filtered.length,
            backend: 'memory' as const,
            elapsedMs: 1,
          });
        },
        getEntry: async (id) => {
          const entry = entries.find((item) => item.id === id) ?? null;
          return entry ? { ...entry, partial: false, descRu: 'Полное описание' } : null;
        },
      },
    });
    expect(getEntry).toHaveBeenCalledTimes(1);
    expect(getEntry).toHaveBeenLastCalledWith('one-minute');

    await wrapper.get('[data-testid="pf2e-casting-time-10-minutes"]').trigger('click');
    await settle();
    expect(getEntry).toHaveBeenCalledTimes(1);
    expect(wrapper.find('.pb-preview .dui-spinner').exists()).toBe(false);

    await wrapper.get('[data-testid="pf2e-compendium-entry"]').trigger('click');
    await settle();
    expect(getEntry).toHaveBeenCalledTimes(2);
    expect(getEntry).toHaveBeenLastCalledWith('ten-minutes');
    expect(wrapper.get('.pb-preview').text()).toContain('Полное описание');
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('keeps the legacy actionCost spell filter when exact data is absent', async () => {
    const fallback = await mountCompendiumBrowser({
      ctx: { initialTab: 'spells', initialFilters: { actionCosts: ['1'] } },
      store: { getFacetCatalog: () => Promise.resolve(makeFacetCatalog()) },
    });
    expect(fallback.wrapper.find('[data-casting-time]').exists()).toBe(false);
    expect(
      fallback.wrapper.get('[data-testid="pf2e-spell-time-1"]').attributes('aria-pressed'),
    ).toBe('true');
    expect(lastQuery(fallback.searchCalls)).toMatchObject({ actionCosts: ['1'] });
    expect(lastQuery(fallback.searchCalls).castingTimes).toBeUndefined();

    await fallback.wrapper.get('[data-testid="pf2e-spell-time-2"]').trigger('click');
    await settle();
    expect(lastQuery(fallback.searchCalls)).toMatchObject({ actionCosts: ['1', '2'] });
    expect(lastQuery(fallback.searchCalls).castingTimes).toBeUndefined();

    await fallback.wrapper.get('[data-testid="pf2e-casting-time-clear"]').trigger('click');
    await settle();
    expect(lastQuery(fallback.searchCalls).actionCosts).toBeUndefined();
    expect(lastQuery(fallback.searchCalls).castingTimes).toBeUndefined();
    fallback.wrapper.unmount();
    fallback.store.ensureLoaded.mockClear();
  });
});
