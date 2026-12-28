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

function resultOf(
  entries: readonly Pf2eCompendiumEntry[],
  totalMatches = entries.length,
) {
  return { entries: [...entries], totalMatches, backend: 'memory' as const, elapsedMs: 1 };
}

function itemsOf(wrapper: Awaited<ReturnType<typeof mountCompendiumBrowser>>['wrapper']) {
  return wrapper.findComponent(DuiVirtualList).props('items') as Pf2eCompendiumEntry[];
}

describe('PF2e Compendium Browser incremental result pages', () => {
  it('reaches entry 5001 and the last entry without duplicates, keeping selection and scroll', async () => {
    const entries = makeCompendiumEntries(5205);
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      ctx: { initialTab: 'feats' },
      store: { entries },
    });
    expect(searchCalls[0]).toMatchObject({ offset: 0, limit: 250 });
    expect(itemsOf(wrapper)).toHaveLength(250);

    await wrapper.get('[data-testid="pf2e-compendium-entry"]').trigger('click');
    await settle();
    const listEl = wrapper.findComponent(DuiVirtualList).element as HTMLElement;
    listEl.scrollTop = 777;

    for (let guard = 0; itemsOf(wrapper).length < entries.length && guard < 40; guard++) {
      const items = itemsOf(wrapper);
      wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
        start: Math.max(0, items.length - 10),
        end: items.length - 1,
        total: items.length,
      });
      await settle();
    }

    const all = itemsOf(wrapper);
    expect(all).toHaveLength(5205);
    expect(new Set(all.map((entry) => entry.id)).size).toBe(5205);
    expect(all[5000]?.id).toBe('test-05000');
    expect(all.at(-1)?.id).toBe('test-05204');
    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(1);
    expect(searchCalls.at(-1)).toMatchObject({ offset: 5000, limit: 250 });
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toContain('Запись 0');
    expect((wrapper.findComponent(DuiVirtualList).element as HTMLElement).scrollTop).toBe(777);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('deduplicates a parallel request for the same page', async () => {
    const entries = makeCompendiumEntries(500);
    const page = deferred<ReturnType<typeof resultOf>>();
    const { wrapper, searchEntries, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.offset === 250) return page.promise;
          const offset = query.offset ?? 0;
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    expect(itemsOf(wrapper)).toHaveLength(250);

    const vlist = wrapper.findComponent(DuiVirtualList);
    vlist.vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
    vlist.vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
    await settle();
    expect(searchEntries.mock.calls.filter(([query]) => query.offset === 250)).toHaveLength(1);
    expect(searchCalls.filter((query) => query.offset === 250)).toHaveLength(1);
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(true);

    page.resolve(resultOf(entries.slice(250, 500), 500));
    await settle();
    expect(itemsOf(wrapper)).toHaveLength(500);
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(false);
    expect(searchEntries.mock.calls.filter(([query]) => query.offset === 250)).toHaveLength(1);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('ignores a stale page response after the query changes', async () => {
    const entries = makeCompendiumEntries(500);
    const newEntry = makeCompendiumEntry(9000, { id: 'new-result', nameRu: 'Новый результат' });
    const stalePage = deferred<ReturnType<typeof resultOf>>();
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.text === 'new') return Promise.resolve(resultOf([newEntry]));
          if (query.offset === 250) return stalePage.promise;
          return Promise.resolve(resultOf(entries.slice(0, 250), 500));
        },
      },
    });
    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();
    expect(searchCalls.some((query) => query.offset === 250)).toBe(true);

    const input = wrapper.get('[data-testid="pf2e-browser-search"] input');
    await input.setValue('new');
    await settle();
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['new-result']);

    stalePage.resolve(resultOf(entries.slice(250, 500), 500));
    await settle();
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['new-result']);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('ignores a stale page response after switching tabs', async () => {
    const entries = makeCompendiumEntries(500);
    const featEntry = makeCompendiumEntry(9001, {
      id: 'feat-result',
      category: 'feat',
      nameRu: 'Результат черт',
    });
    const stalePage = deferred<ReturnType<typeof resultOf>>();
    const { wrapper, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.categories?.includes('feat')) return Promise.resolve(resultOf([featEntry]));
          if (query.offset === 250) return stalePage.promise;
          return Promise.resolve(resultOf(entries.slice(0, 250), 500));
        },
      },
    });
    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();
    await wrapper.get('[data-testid="pf2e-browser-tab-feats"]').trigger('click');
    await settle();
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['feat-result']);
    stalePage.resolve(resultOf(entries.slice(250, 500), 500));
    await settle();
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['feat-result']);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});

describe('PF2e Compendium Browser next-page errors and retry', () => {
  it('keeps loaded rows, total, selection and scroll on error, then retries the same offset', async () => {
    const entries = makeCompendiumEntries(500);
    let failPage = true;
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.offset === 250) {
            if (failPage) {
              failPage = false;
              return Promise.reject(new Error('second page failed'));
            }
            return Promise.resolve(resultOf(entries.slice(250, 500), 500));
          }
          const offset = query.offset ?? 0;
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    const rows = wrapper.findAll('[data-testid="pf2e-compendium-entry"]');
    await rows[1]!.trigger('click');
    await settle();
    const listEl = wrapper.findComponent(DuiVirtualList).element as HTMLElement;
    listEl.scrollTop = 777;

    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();

    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(true);
    expect(wrapper.get('[data-testid="pf2e-browser-next-page-error"]').text()).toContain(
      'Не удалось загрузить следующие записи.',
    );
    expect(wrapper.get('[data-testid="pf2e-browser-retry-next-page"]').text()).toContain(
      'Повторить',
    );
    expect(itemsOf(wrapper)).toHaveLength(250);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('500');
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toContain('Запись 1');
    expect((wrapper.findComponent(DuiVirtualList).element as HTMLElement).scrollTop).toBe(777);
    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(1);

    await wrapper.get('[data-testid="pf2e-browser-retry-next-page"]').trigger('click');
    await settle();

    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);
    expect(itemsOf(wrapper)).toHaveLength(500);
    expect(new Set(itemsOf(wrapper).map((entry) => entry.id)).size).toBe(500);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('500');
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toContain('Запись 1');
    expect((wrapper.findComponent(DuiVirtualList).element as HTMLElement).scrollTop).toBe(777);
    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(2);
    expect(searchCalls.filter((call) => call.offset === 250)[1]).toMatchObject({
      offset: 250,
      limit: 250,
    });
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('does not duplicate requests on repeated retry clicks', async () => {
    const entries = makeCompendiumEntries(500);
    const retryPage = deferred<ReturnType<typeof resultOf>>();
    let attempts = 0;
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.offset === 250) {
            attempts++;
            if (attempts === 1) return Promise.reject(new Error('second page failed'));
            return retryPage.promise;
          }
          const offset = query.offset ?? 0;
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(true);

    const retryButton = wrapper.get('[data-testid="pf2e-browser-retry-next-page"]')
      .element as HTMLButtonElement;
    retryButton.click();
    retryButton.click();
    wrapper
      .findComponent(DuiVirtualList)
      .vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
    await settle();

    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(2);
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pf2e-browser-loading-more"]').exists()).toBe(true);

    retryPage.resolve(resultOf(entries.slice(250, 500), 500));
    await settle();
    expect(itemsOf(wrapper)).toHaveLength(500);
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('stops auto-loading when a page returns only already-loaded entries', async () => {
    const entries = makeCompendiumEntries(500);
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.offset === 250) return Promise.resolve(resultOf(entries.slice(0, 250), 500));
          const offset = query.offset ?? 0;
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    const vlist = wrapper.findComponent(DuiVirtualList);
    vlist.vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
    await settle();

    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(true);
    expect(itemsOf(wrapper)).toHaveLength(250);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('500');
    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(1);

    for (let i = 0; i < 3; i++) {
      vlist.vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
      await settle();
    }
    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(1);
    expect(itemsOf(wrapper)).toHaveLength(250);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('stops auto-loading when an empty page claims remaining results', async () => {
    const entries = makeCompendiumEntries(500);
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.offset === 250) return Promise.resolve(resultOf([], 500));
          const offset = query.offset ?? 0;
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    const vlist = wrapper.findComponent(DuiVirtualList);
    vlist.vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
    await settle();

    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(true);
    expect(wrapper.get('.pb-toolbar .dui-badge').text()).toContain('500');
    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(1);

    for (let i = 0; i < 3; i++) {
      vlist.vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
      await settle();
    }
    expect(searchCalls.filter((call) => call.offset === 250)).toHaveLength(1);
    expect(itemsOf(wrapper)).toHaveLength(250);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('deduplicates ids within a new page and advances offset without skipping entries', async () => {
    const entries = makeCompendiumEntries(500);
    const { wrapper, searchCalls, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          const offset = query.offset ?? 0;
          if (offset === 250) {
            return Promise.resolve(
              resultOf([entries[250]!, ...entries.slice(250, 499)], 500),
            );
          }
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    const vlist = wrapper.findComponent(DuiVirtualList);
    vlist.vm.$emit('visible-range', { start: 240, end: 249, total: 250 });
    await settle();

    expect(itemsOf(wrapper)).toHaveLength(499);
    expect(new Set(itemsOf(wrapper).map((entry) => entry.id)).size).toBe(499);
    expect(itemsOf(wrapper).at(-1)?.id).toBe('test-00498');

    vlist.vm.$emit('visible-range', { start: 490, end: 498, total: 499 });
    await settle();

    expect(itemsOf(wrapper)).toHaveLength(500);
    expect(new Set(itemsOf(wrapper).map((entry) => entry.id)).size).toBe(500);
    expect(itemsOf(wrapper).at(-1)?.id).toBe('test-00499');
    expect(searchCalls.filter((call) => (call.offset ?? 0) > 0).map((call) => call.offset)).toEqual([
      250, 499,
    ]);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('clears a previous page error when filters change', async () => {
    const entries = makeCompendiumEntries(500);
    const fresh = makeCompendiumEntry(9000, { id: 'fresh-entry', nameRu: 'Свежий результат' });
    const { wrapper, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.text === 'fresh') return Promise.resolve(resultOf([fresh]));
          if (query.offset === 250) return Promise.reject(new Error('second page failed'));
          const offset = query.offset ?? 0;
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(true);

    const input = wrapper.get('[data-testid="pf2e-browser-search"] input');
    await input.setValue('fresh');
    await settle();

    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['fresh-entry']);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('ignores a stale rejected page when a new search has started', async () => {
    const entries = makeCompendiumEntries(500);
    const fresh = makeCompendiumEntry(9000, { id: 'fresh-entry', nameRu: 'Свежий результат' });
    const stalePage = deferred<ReturnType<typeof resultOf>>();
    const { wrapper, store } = await mountCompendiumBrowser({
      store: {
        entries,
        searchEntries: (query) => {
          if (query.text === 'fresh') return Promise.resolve(resultOf([fresh]));
          if (query.offset === 250) return stalePage.promise;
          const offset = query.offset ?? 0;
          return Promise.resolve(resultOf(entries.slice(offset, offset + 250), 500));
        },
      },
    });
    wrapper.findComponent(DuiVirtualList).vm.$emit('visible-range', {
      start: 240,
      end: 249,
      total: 250,
    });
    await settle();

    const input = wrapper.get('[data-testid="pf2e-browser-search"] input');
    await input.setValue('fresh');
    await settle();
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['fresh-entry']);

    stalePage.reject(new Error('stale page failed'));
    await settle();
    expect(wrapper.find('[data-testid="pf2e-browser-next-page-error"]').exists()).toBe(false);
    expect(itemsOf(wrapper).map((entry) => entry.id)).toEqual(['fresh-entry']);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});

describe('PF2e Compendium Browser async catalog and detail guards', () => {
  it('keeps the latest facet catalog when tabs are switched rapidly', async () => {
    const featCatalog = deferred<CompendiumFacetCatalog>();
    const bestiaryCatalog = deferred<CompendiumFacetCatalog>();
    const equipmentCatalog = deferred<CompendiumFacetCatalog>();
    const { wrapper, store } = await mountCompendiumBrowser({
      store: {
        getFacetCatalog: (categories) => {
          if (!categories) return Promise.resolve(makeFacetCatalog());
          if (categories.includes('npc')) return bestiaryCatalog.promise;
          if (categories.includes('feat')) return featCatalog.promise;
          if (categories.includes('weapon')) return equipmentCatalog.promise;
          return Promise.resolve(makeFacetCatalog());
        },
      },
    });

    await wrapper.get('[data-testid="pf2e-browser-tab-bestiary"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-browser-tab-equipment"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-browser-tab-feats"]').trigger('click');
    await settle();

    featCatalog.resolve(
      makeFacetCatalog({
        totalCount: 100,
        translatedCount: 77,
        sources: ['Feats Only'],
        traits: ['fighter'],
      }),
    );
    await settle();
    expect(wrapper.get('.pb-filter-foot').text()).toContain('77');
    expect(wrapper.get('.pb-filter-foot').text()).toContain('100');
    expect(wrapper.find('[data-testid="pf2e-trait-suggestion"][data-trait="fighter"]').exists()).toBe(
      true,
    );

    bestiaryCatalog.resolve(
      makeFacetCatalog({
        totalCount: 50,
        translatedCount: 10,
        sources: ['Bestiary Only'],
        traits: ['humanoid'],
      }),
    );
    equipmentCatalog.resolve(
      makeFacetCatalog({
        totalCount: 60,
        translatedCount: 12,
        sources: ['Equipment Only'],
        traits: ['alchemical'],
      }),
    );
    await settle();
    expect(wrapper.get('[data-testid="pf2e-browser-tab-feats"]').classes()).toContain('active');
    expect(wrapper.get('.pb-filter-foot').text()).toContain('77');
    expect(wrapper.find('[data-testid="pf2e-trait-suggestion"][data-trait="humanoid"]').exists()).toBe(
      false,
    );
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('handles a catalog error without hiding the tab or leaving loading stuck', async () => {
    const { wrapper, store } = await mountCompendiumBrowser({
      store: {
        getFacetCatalog: (categories) => {
          if (!categories) return Promise.resolve(makeFacetCatalog());
          if (categories.includes('npc')) return Promise.reject(new Error('catalog failed'));
          return Promise.resolve(makeFacetCatalog());
        },
      },
    });
    await wrapper.get('[data-testid="pf2e-browser-tab-bestiary"]').trigger('click');
    await settle();
    expect(wrapper.find('[data-testid="pf2e-browser-tab-bestiary"]').classes()).toContain(
      'active',
    );
    expect(wrapper.get('.pb-filters-col').attributes('aria-busy')).toBe('false');
    expect(wrapper.get('.pb-filter-foot').text()).toContain('0');
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('ignores results that arrive after unmount during load or search', async () => {
    const ensure = deferred<{
      count: number;
      backend: 'memory' | 'sqlite-fts5';
      content: 'full' | 'core';
      runtime: 'worker' | 'inline';
    }>();
    const first = await mountCompendiumBrowser({
      store: { ensureLoaded: () => ensure.promise },
    });
    first.wrapper.unmount();
    ensure.resolve({ count: 1, backend: 'memory', content: 'core', runtime: 'inline' });
    await settle();
    expect(first.getFacetCatalog).not.toHaveBeenCalled();
    expect(first.searchEntries.mock.calls.length).toBeLessThanOrEqual(1);

    const pendingSearch = deferred<ReturnType<typeof resultOf>>();
    const second = await mountCompendiumBrowser({
      store: { searchEntries: () => pendingSearch.promise },
    });
    const callsBeforeUnmount = second.searchEntries.mock.calls.length;
    expect(callsBeforeUnmount).toBeGreaterThan(0);
    second.wrapper.unmount();
    pendingSearch.resolve(resultOf([makeCompendiumEntry(0)]));
    await settle();
    expect(second.searchEntries).toHaveBeenCalledTimes(callsBeforeUnmount);
  });

  it('resets detailsLoading when the selected partial entry disappears', async () => {
    const partial = makeCompendiumEntry(0, {
      id: 'partial-1',
      category: 'spell',
      nameRu: 'Частичная запись',
    });
    const full = deferred<Pf2eCompendiumEntry | null>();
    const { wrapper, store } = await mountCompendiumBrowser({
      store: {
        entries: [partial],
        getEntry: () => full.promise,
        searchEntries: (query) =>
          Promise.resolve(query.text === 'empty' ? resultOf([]) : resultOf([partial])),
      },
    });
    expect(wrapper.find('.pb-preview .dui-spinner').exists()).toBe(true);
    const input = wrapper.get('[data-testid="pf2e-browser-search"] input');
    await input.setValue('empty');
    await settle();
    expect(wrapper.find('.pb-preview .dui-spinner').exists()).toBe(false);
    expect(wrapper.find('.pb-preview .pb-preview-head').exists()).toBe(false);
    full.resolve({ ...partial, partial: false });
    await settle();
    expect(wrapper.find('.pb-preview .pb-preview-head').exists()).toBe(false);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('resets detailsLoading when switching from a partial entry to a full one', async () => {
    const partial = makeCompendiumEntry(0, {
      id: 'partial-1',
      category: 'spell',
      nameRu: 'Частичная запись',
    });
    const complete = makeCompendiumEntry(1, {
      id: 'complete-1',
      category: 'spell',
      nameRu: 'Полная запись',
      partial: false,
      descRu: 'Полное описание',
    });
    const pending = deferred<Pf2eCompendiumEntry | null>();
    const { wrapper, store } = await mountCompendiumBrowser({
      store: {
        entries: [partial, complete],
        getEntry: () => pending.promise,
      },
    });
    expect(wrapper.find('.pb-preview .dui-spinner').exists()).toBe(true);
    const rows = wrapper.findAll('[data-testid="pf2e-compendium-entry"]');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    await rows[1]!.trigger('click');
    await settle();
    expect(wrapper.find('.pb-preview .dui-spinner').exists()).toBe(false);
    expect(wrapper.get('.pb-preview').text()).toContain('Полное описание');
    pending.resolve(null);
    await settle();
    expect(wrapper.get('.pb-preview').text()).toContain('Полное описание');
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});
