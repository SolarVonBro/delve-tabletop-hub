// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createDelveUi, provideEnricherHandlers } from '@delve/ui';
import Pf2eRichField from './Pf2eRichField.vue';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from './i18n/pf2eUiMessages.js';

function field(text: string, locale = 'ru') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  const wrapper = mount(Pf2eRichField, {
    props: {
      ctx: {
        editable: true,
        isGm: false,
        richTextEditor: undefined,
      },
      text,
      label: 'Description',
      name: 'description',
    },
    global: {
      plugins: [ui],
      setup() {
        provideEnricherHandlers({
          checkLink: (params) => ({
            label: params['type'] ?? 'check',
            dc: null,
            hidden: true,
          }),
        });
      },
    },
  });
  return { wrapper, locale };
}

describe('Pf2eRichField hidden checks', () => {
  it('blocks editing a rich text with a hidden check reference', async () => {
    const { wrapper } = field('@Check[type:will|dc:#j:ac:REF.0.0|showdc:gm]{Will}');
    await wrapper.get('.pencil').trigger('click');
    expect(wrapper.find('textarea').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pf2e-rich-save"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('keeps a public check field editable and emits the saved text', async () => {
    const { wrapper } = field('@Check[type:reflex|dc:15|showdc:all|jref:ic:REF.0.0]{Reflex}');
    await wrapper.get('.pencil').trigger('click');
    const textarea = wrapper.get('textarea');
    expect(textarea.exists()).toBe(true);
    await textarea.setValue('Edited text');
    await wrapper.get('[data-testid="pf2e-rich-save"]').trigger('click');
    expect(wrapper.emitted('save')?.[0]).toEqual(['Edited text']);
    wrapper.unmount();
  });

  it('has RU and EN notices for the locked field', () => {
    const ru = (pf2eUiMessagesRu['pf2e'] as Record<string, unknown>)['common'] as {
      richField: { checksLocked: string };
    };
    const en = (pf2eUiMessagesEn['pf2e'] as Record<string, unknown>)['common'] as {
      richField: { checksLocked: string };
    };
    expect(ru.richField.checksLocked.length).toBeGreaterThan(10);
    expect(en.richField.checksLocked.length).toBeGreaterThan(10);
    expect(ru.richField.checksLocked).not.toBe(en.richField.checksLocked);
  });
});
