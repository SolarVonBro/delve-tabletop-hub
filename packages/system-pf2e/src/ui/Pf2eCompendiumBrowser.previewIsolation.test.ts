// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { DuiEnrichedText, provideEnricherHandlers } from '@delve/ui';
import { createDocument } from '@delve/shared';
import Pf2eCompendiumBrowser from './Pf2eCompendiumBrowser.vue';
import { makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';
import {
  makeBrowserCtx,
  makeBrowserStore,
  makeBrowserUi,
  settle,
} from '../../tests/compendiumBrowserTestUtils.js';

async function mountIsolatedBrowser(locale: 'ru' | 'en' = 'ru') {
  const calls = {
    onCheck: vi.fn(),
    onDamage: vi.fn(),
    onTemplate: vi.fn(),
    onUuid: vi.fn(),
    onAction: vi.fn(),
    onInlineRoll: vi.fn(),
    onRepost: vi.fn(),
  };
  const entry = makeCompendiumEntry(0, {
    id: 'spell-test',
    category: 'spell',
    nameRu: 'Тестовое заклинание',
    nameEn: 'Test Spell',
    descRu:
      '@Damage[2d6[fire]] @Template[type:burst|distance:10] @Check[type:will|dc:20] ' +
      '@UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Fireball} [[/act grapple]] [[/r 1d6]]',
    descEn:
      '@Damage[2d6[fire]] @Template[type:burst|distance:10] @Check[type:will|dc:20] ' +
      '@UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Fireball} [[/act grapple]] [[/r 1d6]]',
    partial: false,
  });
  const { ctx, calls: ctxCalls } = makeBrowserCtx(locale, { isGm: false });
  const storeKit = makeBrowserStore({ entries: [entry] });
  storeKit.store.instantiateEntry = vi.fn(async () => ({
    kind: 'Item' as const,
    doc: createDocument('Item', { name: 'Test Spell', type: 'spell' }),
  }));
  const localItem = createDocument('Item', {
    name: 'Test Spell',
    type: 'spell',
    system: { rank: 1 },
  });
  const localSource = { actor: null, item: localItem, hasPlayerOwner: false };
  (storeKit.store as unknown as { previewSourceForEntry: () => unknown }).previewSourceForEntry =
    vi.fn(() => localSource);
  const Host = defineComponent({
    setup() {
      provideEnricherHandlers({
        ...calls,
        repostLabel: () => 'Repost',
        damageLink: (_params, _label, reader) =>
          reader.source?.item ? { label: '1d6 from local preview' } : null,
      });
      return () => h(Pf2eCompendiumBrowser, { ctx, store: storeKit.store });
    },
  });
  const wrapper = mount(Host, {
    global: { plugins: [makeBrowserUi(locale)], stubs: { teleport: true } },
  });
  await settle();
  const row = wrapper
    .findAll('[data-testid="pf2e-compendium-entry"]')
    .find(
      (candidate) =>
        candidate.text().includes('Тестовое заклинание') || candidate.text().includes('Test Spell'),
    );
  if (!row) throw new Error('Test entry row is not rendered');
  await row.trigger('click');
  await settle();
  return { wrapper, calls, ctxCalls, storeKit };
}

describe('PF2e Compendium Browser preview isolation (D2)', () => {
  it('renders the description as a passive preview and never triggers world/chat handlers', async () => {
    const { wrapper, calls, ctxCalls, storeKit } = await mountIsolatedBrowser();
    const enriched = wrapper.findComponent(DuiEnrichedText);
    expect(enriched.props('preview')).toBe(true);
    expect(enriched.props('source')).toMatchObject({ actor: null, item: { name: 'Test Spell' } });
    expect(wrapper.get('.delve-damage-btn').text()).toContain('1d6 from local preview');
    const description = wrapper.get('.pb-desc');
    expect(description.classes()).toContain('is-passive');
    expect(description.attributes('data-passive')).toBe('true');

    for (const selector of [
      '.delve-check-btn',
      '.delve-damage-btn',
      '.delve-template-btn',
      '.delve-action-btn',
      '.delve-inline-roll',
      '.delve-repost',
    ]) {
      expect(wrapper.find(selector).exists(), selector).toBe(true);
      await wrapper.get(selector).trigger('click');
    }
    expect(calls.onCheck).not.toHaveBeenCalled();
    expect(calls.onDamage).not.toHaveBeenCalled();
    expect(calls.onTemplate).not.toHaveBeenCalled();
    expect(calls.onAction).not.toHaveBeenCalled();
    expect(calls.onInlineRoll).not.toHaveBeenCalled();
    expect(calls.onRepost).not.toHaveBeenCalled();

    // UUID navigation and drag remain available in the preview.
    await wrapper.get('a.delve-uuid-link').trigger('click');
    expect(calls.onUuid).toHaveBeenCalledWith(
      'Compendium.pf2e.spells-srd.Item.Fireball',
      'Fireball',
      expect.anything(),
    );
    const data = new Map<string, string>();
    await wrapper.get('a.delve-uuid-link').trigger('dragstart', {
      dataTransfer: {
        setData: (type: string, value: string) => data.set(type, value),
        effectAllowed: '',
      },
    });
    expect(JSON.parse(data.get('application/x-delve-drag') ?? '{}')).toMatchObject({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.spells-srd.Item.Fireball',
    });

    // Explicit import and send-to-chat buttons stay operational.
    await wrapper.get('[data-testid="pf2e-compendium-import"]').trigger('click');
    await settle();
    expect(ctxCalls.importItem).toHaveBeenCalledTimes(1);
    await wrapper.get('[data-testid="pf2e-compendium-to-chat"]').trigger('click');
    await settle();
    expect(ctxCalls.postChatCard).toHaveBeenCalledTimes(1);

    wrapper.unmount();
    storeKit.store.ensureLoaded.mockClear();
  });
});
