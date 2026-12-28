// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import type { CompendiumUuidCandidate } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import CompendiumUuidChoiceDialog from './CompendiumUuidChoiceDialog.vue';
import {
  compendiumLinkMessagesEn,
  compendiumLinkMessagesRu,
} from '../../i18n/compendiumLinkMessages';

const FEAT_A: CompendiumUuidCandidate = {
  entryId: 'fvtt-aaaa1111bbbb2222',
  documentType: 'Item',
  name: 'Блок щитом',
  altName: 'Shield Block',
  category: 'feat',
  source: 'Player Core',
  level: 1,
  icon: 'icons/feats/shield.webp',
};

const FEAT_B: CompendiumUuidCandidate = {
  entryId: 'fvtt-cccc3333dddd4444',
  documentType: 'Item',
  name: 'Блок щитом',
  altName: 'Shield Block',
  category: 'feat',
  source: 'Player Core',
  level: 1,
  icon: 'icons/feats/shield.webp',
};

function makeUi(locale: 'ru' | 'en') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', compendiumLinkMessagesRu);
  ui.i18n.registerMessages('en', compendiumLinkMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

function mountDialog(
  candidates: readonly CompendiumUuidCandidate[],
  options: {
    locale?: 'ru' | 'en';
    resolveIcon?: (icon: string, category?: string) => string | null;
  } = {},
) {
  return mount(CompendiumUuidChoiceDialog, {
    props: {
      candidates,
      ...(options.resolveIcon ? { resolveIcon: options.resolveIcon } : {}),
    },
    global: {
      plugins: [makeUi(options.locale ?? 'ru')],
      stubs: { Teleport: true },
    },
  });
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('compendium UUID choice dialog', () => {
  it('shows all available candidate data, distinguishes identical rows and picks the second one', async () => {
    const resolveIcon = vi.fn((icon: string, category?: string) => `/resolved/${category}/${icon}`);
    const wrapper = mountDialog([FEAT_A, FEAT_B], { resolveIcon });

    expect(wrapper.find('.title').text()).toBe('Выберите запись компендиума');
    expect(wrapper.find('.cucd-desc').text()).toBe('Найдено несколько подходящих записей.');
    const rows = wrapper.findAll('[data-testid="compendium-uuid-candidate"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain('Блок щитом');
    expect(rows[0]!.text()).toContain('Shield Block');
    expect(rows[0]!.text()).toContain('Предмет');
    expect(rows[0]!.text()).toContain('Player Core');
    expect(rows[0]!.text()).toContain('Уровень 1');
    expect(rows[0]!.text()).toContain('bbbb2222');
    expect(rows[1]!.text()).toContain('dddd4444');
    expect(rows[0]!.find('img').attributes('src')).toBe('/resolved/feat/icons/feats/shield.webp');
    const previewButtons = wrapper.findAll('[data-testid="compendium-uuid-preview"]');
    expect(previewButtons).toHaveLength(2);
    expect(previewButtons[0]!.attributes('aria-label')).toContain('Блок щитом');

    await previewButtons[0]!.trigger('click');
    expect(wrapper.emitted('preview')).toEqual([[FEAT_A]]);
    expect(wrapper.emitted('pick')).toBeUndefined();

    await rows[1]!.trigger('click');
    expect(wrapper.emitted('pick')).toEqual([[FEAT_B]]);
  });

  it('keeps the chooser open as a non-modal dialog so candidate previews can be inspected', () => {
    const wrapper = mountDialog([FEAT_A, FEAT_B]);
    expect(wrapper.find('.dui-dialog').attributes('aria-modal')).toBe('false');
    expect(wrapper.find('.dui-dialog-scrim').classes()).toContain('free');
    wrapper.unmount();
  });

  it('asks for explicit confirmation when only one candidate is left', async () => {
    const wrapper = mountDialog([FEAT_A]);
    expect(wrapper.find('.cucd-desc').text()).toBe(
      'Найден один подходящий кандидат. Подтвердите открытие.',
    );
    expect(wrapper.findAll('[data-testid="compendium-uuid-candidate"]')).toHaveLength(1);
    expect(wrapper.emitted('pick')).toBeUndefined();
    await wrapper.find('[data-testid="compendium-uuid-candidate"]').trigger('click');
    expect(wrapper.emitted('pick')).toEqual([[FEAT_A]]);
  });

  it('closes from cancel and Escape without picking a candidate', async () => {
    const cancelWrapper = mountDialog([FEAT_A, FEAT_B]);
    await cancelWrapper.find('[data-testid="compendium-uuid-cancel"]').trigger('click');
    expect(cancelWrapper.emitted('close')).toHaveLength(1);
    expect(cancelWrapper.emitted('pick')).toBeUndefined();
    cancelWrapper.unmount();

    const escapeWrapper = mountDialog([FEAT_A, FEAT_B]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    expect(escapeWrapper.emitted('close')).toHaveLength(1);
    expect(escapeWrapper.emitted('pick')).toBeUndefined();
    escapeWrapper.unmount();
  });

  it('renders English strings and English candidate names as primary', () => {
    const wrapper = mountDialog([FEAT_A, FEAT_B], { locale: 'en' });
    expect(wrapper.find('.title').text()).toBe('Choose a compendium entry');
    expect(wrapper.find('.cucd-desc').text()).toBe('Several matching entries were found.');
    const row = wrapper.find('[data-testid="compendium-uuid-candidate"]');
    expect(row.text()).toContain('Shield Block');
    expect(row.text()).toContain('Блок щитом');
    expect(row.text()).toContain('Item');
    expect(row.text()).toContain('Level 1');
  });

  it('omits optional metadata that is absent and uses a fallback icon', () => {
    const wrapper = mountDialog([
      {
        entryId: 'entry-actor',
        documentType: 'Actor',
        name: 'Goblin Commando',
        source: 'Bestiary',
      },
    ]);
    const row = wrapper.find('[data-testid="compendium-uuid-candidate"]');
    expect(row.text()).toContain('Goblin Commando');
    expect(row.text()).toContain('Существо');
    expect(row.text()).toContain('Bestiary');
    expect(row.text()).not.toContain('Уровень');
    expect(row.text()).not.toContain('ID:');
    expect(row.find('svg').exists()).toBe(true);
  });
});
