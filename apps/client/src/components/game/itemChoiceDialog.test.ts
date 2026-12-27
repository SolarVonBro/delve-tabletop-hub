// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { DuiCheckbox, DuiSelect, createDelveUi } from '@delve/ui';
import type { ActorItemQuestion } from '@delve/sdk';
import ItemChoiceDialog from './ItemChoiceDialog.vue';

const question: ActorItemQuestion = {
  flag: 'spellItem',
  itemName: 'Fear',
  prompt: 'What to make?',
  img: '',
  choices: [],
  form: {
    submitLabel: 'Create',
    fields: [
      {
        name: 'kind',
        label: 'Item',
        kind: 'select',
        options: [
          { value: 'scroll', label: 'Scroll' },
          { value: 'wand', label: 'Wand' },
        ],
      },
      {
        name: 'rank',
        label: 'Rank',
        kind: 'select',
        options: [
          { value: '10', label: '10', when: { kind: 'scroll' } },
          { value: '9', label: '9' },
        ],
      },
      { name: 'mystified', label: 'Unidentified', kind: 'checkbox', initial: false },
    ],
  },
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('questions with a form', () => {
  it('answers with the values of all fields at once', async () => {
    const wrapper = mount(ItemChoiceDialog, {
      props: { question },
      attachTo: document.body,
      global: { plugins: [createDelveUi()] },
    });
    expect(document.body.textContent).toContain('Unidentified');
    wrapper.findComponent(DuiSelect).vm.$emit('update:modelValue', 'wand');
    wrapper.findComponent(DuiCheckbox).vm.$emit('update:modelValue', true);
    // There is no wand of the 10th rank
    await wrapper.vm.$nextTick();
    document.querySelector<HTMLElement>('[data-testid=item-choice-submit]')!.click();
    expect(wrapper.emitted('answer')).toEqual([
      [{ kind: 'value', value: { kind: 'wand', rank: '9', mystified: true } }],
    ]);

    await wrapper.setProps({ busy: true });
    document.querySelector<HTMLElement>('[data-testid=item-choice-submit]')!.click();
    expect(wrapper.emitted('answer')).toHaveLength(1);
    wrapper.unmount();
  });
});
