// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import type {
  CompendiumBrowserContext,
  CompendiumBrowserFilter,
  SheetChatCardRequest,
} from '@delve/sdk';
import { createDocument } from '@delve/shared';
import { createDelveUi } from '@delve/ui';
import { PF2E_I18N_EN, PF2E_I18N_RU } from '../constants/index.js';
import { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from './i18n/pf2eUiMessages.js';
import Pf2eCompendiumBrowser from './Pf2eCompendiumBrowser.vue';

function makeUi(locale: 'ru' | 'en' = 'ru') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', PF2E_I18N_RU);
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

function makeBrowserCtx(locale: 'ru' | 'en' = 'ru', withPreview = true) {
  const calls = {
    importActor: vi.fn(),
    importItem: vi.fn(),
    spawnActorOnScene: vi.fn(),
    postChatCard: vi.fn<(req: SheetChatCardRequest) => void>(),
    openActorSheet: vi.fn(),
    openItemSheet: vi.fn(),
    close: vi.fn(),
    openEntryPreview: vi.fn<(entryId: string) => void>(),
  };
  const ctx: CompendiumBrowserContext = {
    locale: ref<'ru' | 'en'>(locale),
    isGm: true,
    initialTab: 'spells',
    filterRequest: ref<CompendiumBrowserFilter | null>(null),
    importActor: calls.importActor,
    importItem: calls.importItem,
    spawnActorOnScene: calls.spawnActorOnScene,
    postChatCard: calls.postChatCard,
    openActorSheet: calls.openActorSheet,
    openItemSheet: calls.openItemSheet,
    close: calls.close,
    ...(withPreview ? { openEntryPreview: calls.openEntryPreview } : {}),
  };
  return { ctx, calls };
}

function fakeDataTransfer() {
  const store = new Map<string, string>();
  return {
    data: store,
    effectAllowed: 'all',
    dropEffect: 'copy',
    setData(format: string, value: string) {
      store.set(format, value);
    },
    getData(format: string) {
      return store.get(format) ?? '';
    },
  };
}

async function mountBrowser(locale: 'ru' | 'en', withPreview: boolean) {
  const store = new LazyPf2eCompendiumStore();
  const { ctx, calls } = makeBrowserCtx(locale, withPreview);
  const ui = makeUi(locale);
  const wrapper = mount(Pf2eCompendiumBrowser, {
    props: { ctx, store },
    global: { plugins: [ui], stubs: { teleport: true } },
  });
  await flushPromises();
  await flushPromises();
  return { wrapper, store, ctx, calls, ui };
}

function fireballRow(wrapper: Awaited<ReturnType<typeof mountBrowser>>['wrapper']) {
  const row = wrapper
    .findAll('[data-testid="pf2e-compendium-entry"]')
    .find((r) => r.text().includes('Огненный шар') || r.text().includes('Fireball'));
  if (!row) throw new Error('Fireball row is not rendered');
  return row;
}

describe('PF2e Compendium Browser preview entry point', () => {
  it('keeps single click selection, opens on double click, button click and never imports from them', async () => {
    const { wrapper, calls, store } = await mountBrowser('ru', true);
    const row = fireballRow(wrapper);

    // Single click selects the row and keeps the description panel, without opening a sheet.
    await row.trigger('click');
    await flushPromises();
    expect(calls.openEntryPreview).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Огненный шар');
    expect(wrapper.text()).toContain('Огонь');

    await row.trigger('dblclick');
    expect(calls.openEntryPreview).toHaveBeenCalledTimes(1);
    expect(calls.openEntryPreview).toHaveBeenLastCalledWith('core-spell-fireball');
    expect(calls.importItem).not.toHaveBeenCalled();
    expect(calls.importActor).not.toHaveBeenCalled();
    expect(calls.spawnActorOnScene).not.toHaveBeenCalled();

    // Compact open button is present and calls the same preview callback without selecting/importing.
    const openButton = row.get('[data-testid="pf2e-compendium-open-sheet"]');
    expect(openButton.attributes('aria-label')).toBe('Открыть полный лист документа (только просмотр)');
    await openButton.trigger('click');
    expect(calls.openEntryPreview).toHaveBeenCalledTimes(2);
    expect(calls.openEntryPreview).toHaveBeenLastCalledWith('core-spell-fireball');
    expect(calls.importItem).not.toHaveBeenCalled();

    // Nested row action buttons keep their own behavior and never trigger an unintended preview.
    const importButton = row.get('[aria-label="Импортировать в мир"]');
    await importButton.trigger('click');
    await flushPromises();
    expect(calls.importItem).toHaveBeenCalledTimes(1);
    expect(calls.importItem.mock.calls[0]![0].type).toBe('spell');
    await importButton.trigger('dblclick');
    await flushPromises();
    expect(calls.openEntryPreview).toHaveBeenCalledTimes(2);
    const chatButton = row.get('[aria-label="В чат"]');
    await chatButton.trigger('click');
    await flushPromises();
    expect(calls.postChatCard).toHaveBeenCalledTimes(1);
    await chatButton.trigger('dblclick');
    expect(calls.openEntryPreview).toHaveBeenCalledTimes(2);

    // Drag payload still carries the real entry id.
    const dt = fakeDataTransfer();
    await row.trigger('dragstart', { dataTransfer: dt });
    const dragged = JSON.parse(dt.getData('application/x-delve-drag')) as {
      kind: string;
      id: string;
      documentType: string;
    };
    expect(dragged).toMatchObject({
      kind: 'CompendiumEntry',
      id: 'core-spell-fireball',
      documentType: 'Item',
    });
    expect(calls.openEntryPreview).toHaveBeenCalledTimes(2);
    wrapper.unmount();
    store.dispose();
  });

  it('hides the open button when the callback is absent and still allows normal import/chat', async () => {
    const { wrapper, calls, store } = await mountBrowser('ru', false);
    const row = fireballRow(wrapper);
    expect(wrapper.find('[data-testid="pf2e-compendium-open-sheet"]').exists()).toBe(false);
    await row.trigger('click');
    await row.trigger('dblclick');
    expect(calls.openEntryPreview).not.toHaveBeenCalled();
    await row.get('[aria-label="Импортировать в мир"]').trigger('click');
    await flushPromises();
    expect(calls.importItem).toHaveBeenCalledTimes(1);
    await row.get('[aria-label="В чат"]').trigger('click');
    await flushPromises();
    expect(calls.postChatCard).toHaveBeenCalledTimes(1);
    wrapper.unmount();
    store.dispose();
  });

  it('localizes the open-sheet tooltip in English and keeps actor spawn working', async () => {
    const { wrapper, calls, store } = await mountBrowser('en', true);
    const originalInstantiate = store.instantiateEntry.bind(store);
    vi.spyOn(store, 'instantiateEntry').mockImplementation(async (entryId, locale) => {
      if (entryId === 'core-npc-goblin-warrior') {
        return {
          kind: 'Actor',
          doc: createDocument('Actor', { name: 'Goblin Warrior', type: 'npc' }),
        };
      }
      return originalInstantiate(entryId, locale);
    });
    const row = fireballRow(wrapper);
    expect(row.get('[data-testid="pf2e-compendium-open-sheet"]').attributes('aria-label')).toBe(
      'Open the full document sheet (read-only)',
    );
    const bestiary = wrapper.get('[data-testid="pf2e-browser-tab-bestiary"]');
    await bestiary.trigger('click');
    await flushPromises();
    await flushPromises();
    const actorRow = wrapper
      .findAll('[data-testid="pf2e-compendium-entry"]')
      .find((r) => r.text().includes('Goblin Warrior') || r.text().includes('Goblin'));
    expect(actorRow).toBeTruthy();
    if (actorRow) {
      const spawn = actorRow.get('[aria-label="To Map"]');
      await spawn.trigger('click');
      await flushPromises();
      expect(calls.importActor).toHaveBeenCalledTimes(1);
      expect(calls.spawnActorOnScene).toHaveBeenCalledTimes(1);
      await spawn.trigger('dblclick');
      await flushPromises();
      expect(calls.openEntryPreview).not.toHaveBeenCalled();
    }
    wrapper.unmount();
    store.dispose();
  });
});
