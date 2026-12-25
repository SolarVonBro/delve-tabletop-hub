// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createDelveUi, DuiNumberField } from '@delve/ui';
import { iwrTypeName } from '../damage/iwr.js';
import { IWR_TYPES } from '../damage/iwrLabels.js';
import { formatIwrList } from '../hud/statBlock.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from './i18n/pf2eUiMessages.js';
import Pf2eIwrEditor from './Pf2eIwrEditor.vue';

const stored = {
  immunities: [{ type: 'poison', exceptions: [] }],
  weaknesses: [{ type: 'fire', value: 3, exceptions: [] }],
  resistances: [
    { type: 'physical', value: 5, exceptions: ['silver'], doubleVs: [] },
    { type: 'physical', value: 2, exceptions: [], doubleVs: [] },
  ],
};

function editor(props: Record<string, unknown> = {}) {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  const wrapper = mount(Pf2eIwrEditor, {
    props: { stored, prepared: stored, editable: true, locale: 'ru', ...props },
    global: { plugins: [ui] },
  });
  const chip = (text: string) =>
    wrapper.findAll('.pf2e-cond-chip').find((c) => c.text().includes(text))!;
  return { wrapper, chip };
}

describe('immunities, weaknesses and resistances on a sheet', () => {
  it('every type the editor offers has a name in both languages', () => {
    for (const type of new Set(Object.values(IWR_TYPES).flat())) {
      expect(iwrTypeName(type, 'ru'), type).toMatch(/[а-я]/);
      expect(iwrTypeName(type, 'en'), type).toBeTruthy();
    }
    expect(IWR_TYPES.immunities).toHaveLength(105);
    for (const types of Object.values(IWR_TYPES)) expect(new Set(types).size).toBe(types.length);
  });

  it('are named with their exceptions, on the sheet and in the HUD', () => {
    const { chip } = editor();
    expect(chip('физический 5').text()).toContain('кроме серебро');
    expect(formatIwrList(stored, 'ru')).toMatchObject({
      immunities: ['яд'],
      weaknesses: ['огонь 3'],
      resistances: ['физический 5 (кроме серебро)', 'физический 2'],
    });
    expect(formatIwrList({ immunities: [] }, 'ru')).toBeNull();
  });

  it('one of two entries of a type is removed alone', async () => {
    const { wrapper, chip } = editor();
    await chip('физический 2').findAll('button').at(-1)!.trigger('click');
    expect(wrapper.emitted('change')).toEqual([
      [{ ...stored, resistances: [stored.resistances[0]] }],
    ]);
  });

  it('an entry is changed in its place and keeps what was not touched', async () => {
    const { wrapper, chip } = editor();
    await chip('физический 5').get('.name').trigger('click');
    expect(wrapper.get('[data-testid="iwr-exceptions"]').text()).toContain('серебро');
    await wrapper.getComponent(DuiNumberField).vm.$emit('update:modelValue', 8);
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('change')![0]).toEqual([
      { ...stored, resistances: [{ ...stored.resistances[0], value: 8 }, stored.resistances[1]] },
    ]);
  });

  it('what a rule gives names its source and cannot be changed here', () => {
    const prepared = {
      ...stored,
      resistances: [...stored.resistances, { type: 'cold', value: 4, source: 'Мантия зимы' }],
    };
    const { chip } = editor({ prepared });
    expect(chip('холод 4').attributes('title')).toBe('Мантия зимы');
    expect(chip('холод 4').findAll('button')).toHaveLength(0);
    expect(editor({ editable: false }).wrapper.find('form').exists()).toBe(false);
  });
});
