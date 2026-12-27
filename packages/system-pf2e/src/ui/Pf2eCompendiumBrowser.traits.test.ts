// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  makeDefaultBrowserEntries,
  makeFacetCatalog,
  mountCompendiumBrowser as mountBrowser,
  settle,
} from '../../tests/compendiumBrowserTestUtils.js';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';

const lastQuery = (calls: Array<Record<string, unknown>>) => calls.at(-1)!;

function suggestion(wrapper: Awaited<ReturnType<typeof mountBrowser>>['wrapper'], trait: string) {
  return wrapper.get(
    `[data-testid="pf2e-trait-suggestion"][data-trait="${trait}"] .pb-trait-main`,
  );
}

describe('PF2e Compendium Browser trait tri-state filters', () => {
  it('supports left click include, right click exclude and the visible toggle without conflicts', async () => {
    const { wrapper, searchCalls, store } = await mountBrowser();

    await suggestion(wrapper, 'fire').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: ['fire'],
      omitTraits: undefined,
    });
    expect(wrapper.find('[data-testid="pf2e-trait-included"][data-trait="fire"]').exists()).toBe(
      true,
    );

    const includedFire = wrapper.get(
      '[data-testid="pf2e-trait-included"][data-trait="fire"] .pb-trait-main',
    );
    await includedFire.trigger('contextmenu');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: undefined,
      omitTraits: ['fire'],
    });
    expect(wrapper.find('[data-testid="pf2e-trait-excluded"][data-trait="fire"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="pf2e-trait-included"][data-trait="fire"]').exists()).toBe(
      false,
    );

    // Left click on an excluded trait moves it to included.
    await wrapper
      .get('[data-testid="pf2e-trait-excluded"][data-trait="fire"] .pb-trait-main')
      .trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: ['fire'],
      omitTraits: undefined,
    });
    expect(wrapper.find('[data-testid="pf2e-trait-excluded"][data-trait="fire"]').exists()).toBe(
      false,
    );

    // Repeated left click clears inclusion.
    await wrapper
      .get('[data-testid="pf2e-trait-included"][data-trait="fire"] .pb-trait-main')
      .trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: undefined,
      omitTraits: undefined,
    });

    // Visible exclusion toggle is a normal keyboard-focusable button.
    const coldToggle = wrapper.get(
      '[data-testid="pf2e-trait-suggestion"][data-trait="cold"] [data-testid="pf2e-trait-toggle"]',
    );
    expect(coldToggle.element.tagName).toBe('BUTTON');
    expect(coldToggle.attributes('aria-pressed')).toBe('false');
    expect(coldToggle.attributes('aria-label')).toContain('Исключить трейт');
    await coldToggle.trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: undefined,
      omitTraits: ['cold'],
    });
    const excludedToggle = wrapper.get(
      '[data-testid="pf2e-trait-excluded"][data-trait="cold"] .pb-trait-toggle',
    );
    expect(excludedToggle.attributes('aria-pressed')).toBe('true');
    await excludedToggle.trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: undefined,
      omitTraits: undefined,
    });

    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('sends include/exclude lists with AND/OR mode to the existing search engine', async () => {
    const { wrapper, searchCalls, store } = await mountBrowser();

    await suggestion(wrapper, 'fire').trigger('click');
    await settle();
    await suggestion(wrapper, 'cold').trigger('click');
    await settle();
    await wrapper
      .get(
        '[data-testid="pf2e-trait-suggestion"][data-trait="attack"] [data-testid="pf2e-trait-toggle"]',
      )
      .trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: ['fire', 'cold'],
      omitTraits: ['attack'],
      traitMode: 'and',
    });

    await wrapper.get('[aria-label="Логика трейтов"] button:nth-child(2)').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: ['fire', 'cold'],
      omitTraits: ['attack'],
      traitMode: 'or',
    });

    // Moving an included trait to excluded removes it from the included list.
    await wrapper
      .get(
        '[data-testid="pf2e-trait-included"][data-trait="fire"] [data-testid="pf2e-trait-toggle"]',
      )
      .trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: ['cold'],
      omitTraits: ['attack', 'fire'],
    });
    expect(
      wrapper.find('[data-testid="pf2e-trait-included"][data-trait="fire"]').exists(),
    ).toBe(false);
    expect(wrapper.find('[data-testid="pf2e-trait-excluded"][data-trait="fire"]').exists()).toBe(
      true,
    );
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('clears all filters including exclusions on reset', async () => {
    const { wrapper, searchCalls, store } = await mountBrowser();
    await setSearchInput(wrapper, 'огненный');

    await suggestion(wrapper, 'fire').trigger('click');
    await wrapper
      .get(
        '[data-testid="pf2e-trait-suggestion"][data-trait="attack"] [data-testid="pf2e-trait-toggle"]',
      )
      .trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      text: 'огненный',
      traits: ['fire'],
      omitTraits: ['attack'],
    });

    await wrapper.get('[data-testid="pf2e-browser-reset"]').trigger('click');
    await settle();
    expect(lastQuery(searchCalls)).toMatchObject({
      text: undefined,
      traits: undefined,
      omitTraits: undefined,
      traitMode: 'and',
    });
    expect(wrapper.find('[data-testid="pf2e-trait-included"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pf2e-trait-excluded"]').exists()).toBe(false);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('applies deep-link omitTraits and never leaves a trait in both lists', async () => {
    const { wrapper, searchCalls, filterRequest, store } = await mountBrowser();
    filterRequest.value = {
      tab: 'spells',
      filters: { traits: ['fire', 'attack'], omitTraits: ['attack'] },
    };
    await settle();
    expect(wrapper.find('[data-testid="pf2e-trait-included"][data-trait="fire"]').exists()).toBe(
      true,
    );
    expect(
      wrapper.find('[data-testid="pf2e-trait-included"][data-trait="attack"]').exists(),
    ).toBe(false);
    expect(wrapper.find('[data-testid="pf2e-trait-excluded"][data-trait="attack"]').exists()).toBe(
      true,
    );
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: ['fire'],
      omitTraits: ['attack'],
    });
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('applies the same tri-state model to bestiary quick traits', async () => {
    const { wrapper, searchCalls, store } = await mountBrowser();
    await wrapper.get('[data-testid="pf2e-browser-tab-bestiary"]').trigger('click');
    await settle();
    const quick = () =>
      wrapper.get('[data-testid="pf2e-quick-trait"][data-trait="humanoid"]');

    expect(quick().attributes('data-state')).toBe('neutral');
    await quick().get('.pb-trait-main').trigger('click');
    await settle();
    expect(quick().attributes('data-state')).toBe('include');
    expect(lastQuery(searchCalls)).toMatchObject({ traits: ['humanoid'] });

    await quick().get('.pb-trait-main').trigger('contextmenu');
    await settle();
    expect(quick().attributes('data-state')).toBe('exclude');
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: undefined,
      omitTraits: ['humanoid'],
    });

    const toggle = quick().get('[data-testid="pf2e-quick-trait-toggle"]');
    expect(toggle.attributes('aria-pressed')).toBe('true');
    await toggle.trigger('click');
    await settle();
    expect(quick().attributes('data-state')).toBe('neutral');
    expect(lastQuery(searchCalls)).toMatchObject({
      traits: undefined,
      omitTraits: undefined,
    });
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it.each([
    { count: 0, visible: false },
    { count: 3, visible: true },
  ])('shows the affliction category only when data exists (count=$count)', async ({
    count,
    visible,
  }) => {
    const { wrapper, store } = await mountBrowser({
      ctx: { initialTab: 'other' },
      store: {
        getFacetCatalog: async (categories) =>
          categories
            ? makeFacetCatalog()
            : makeFacetCatalog({
                categoryCounts: { ancestry: 2, affliction: count, condition: 6 },
                totalCount: 8,
                translatedCount: 5,
              }),
      },
    });
    expect(wrapper.find('[data-testid="pf2e-browser-tab-other"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="pf2e-other-cat-affliction"]').exists()).toBe(visible);
    expect(wrapper.find('[data-testid="pf2e-other-cat-ancestry"]').exists()).toBe(true);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('keeps UUID preview working for a filtered entry', async () => {
    const entries = makeDefaultBrowserEntries();
    const { wrapper, calls, store } = await mountBrowser({
      store: {
        entries,
        searchEntries: async (query) => {
          const filtered = entries.filter(
            (entry: Pf2eCompendiumEntry) =>
              !query.traits?.length ||
              entry.traits.some((trait) => query.traits!.includes(trait)),
          );
          return { entries: filtered, totalMatches: filtered.length, backend: 'memory', elapsedMs: 1 };
        },
      },
    });
    await suggestion(wrapper, 'fire').trigger('click');
    await settle();
    const row = wrapper.get('[data-testid="pf2e-compendium-entry"]');
    expect(row.text()).toContain('Огненный шар');
    await row.trigger('dblclick');
    expect(calls.openEntryPreview).toHaveBeenCalledTimes(1);
    expect(calls.openEntryPreview).toHaveBeenCalledWith('spell-fire');
    expect(calls.importItem).not.toHaveBeenCalled();
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});

async function setSearchInput(
  wrapper: Awaited<ReturnType<typeof mountBrowser>>['wrapper'],
  value: string,
): Promise<void> {
  const input = wrapper.get('[data-testid="pf2e-browser-search"] input');
  await input.setValue(value);
  await settle();
}
