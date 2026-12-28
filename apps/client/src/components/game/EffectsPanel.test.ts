// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { TokenHudEffectBadge } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { hudMessagesEn } from '../../i18n/hudMessages';
import EffectsPanel, { type EffectsPanelCondition } from './EffectsPanel.vue';

const FRIGHTENED: EffectsPanelCondition = {
  slug: 'frightened',
  label: 'Frightened',
  img: 'f.webp',
  value: 2,
  valued: true,
  description: 'Fear',
};
const FIRE: TokenHudEffectBadge = {
  id: 'fire',
  slug: 'persistent-damage',
  label: 'Persistent 1d6 Fire',
  group: 'condition',
  rollActionId: 'persistent-damage:fire',
  decreaseActionId: 'remove-persistent:fire',
  editActionId: 'edit-persistent:fire',
  chatActionId: 'persistent-to-chat:fire',
  extraAction: { label: 'Recovery (DC 15)', actionId: 'persistent-recovery:fire' },
};
const BULK: TokenHudEffectBadge = {
  id: 'linked:encumbered',
  slug: 'encumbered',
  label: 'Encumbered',
  group: 'condition',
  locked: true,
  appliedBy: 'Bulk of the gear',
};
const VENOM: TokenHudEffectBadge = {
  id: 'venom',
  label: 'Venom',
  group: 'affliction',
  badge: 'S1',
  badgeType: 'counter',
  increaseActionId: 'increase-effect:venom',
  decreaseActionId: 'decrease-effect:venom',
  editActionId: 'edit-effect:venom',
};

function open(effects: TokenHudEffectBadge[], canEdit = true) {
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', hudMessagesEn);
  ui.i18n.setLocale('en');
  const wrapper = mount(EffectsPanel, {
    props: { actorName: 'Mira', conditions: [FRIGHTENED], effects, isGm: true, canEdit },
    global: { plugins: [ui] },
  });
  const item = async (key: string) => {
    const found = wrapper.get(`[data-effect-key="${key}"]`);
    await found.trigger('pointerenter');
    return found;
  };
  return { wrapper, item };
}

describe('EffectsPanel', () => {
  it('keeps conditions of the system next to the plain ones', () => {
    const { wrapper } = open([VENOM, FIRE, BULK, { id: 'bless', label: 'Bless' }]);
    const keys = wrapper.findAll('[data-effect-key]').map((it) => it.attributes('data-effect-key'));
    expect(keys).toEqual([
      'effect:venom',
      'condition:frightened',
      'effect:fire',
      'effect:linked:encumbered',
      'effect:bless',
    ]);
    expect(wrapper.findAll('.ep-divider')).toHaveLength(2);
  });

  it('rolls, edits and recovers from persistent damage through its own actions', async () => {
    const { wrapper, item } = open([FIRE]);
    const fire = await item('effect:fire');
    await fire.get('.ep-icon').trigger('click');
    await fire.get('.ep-icon').trigger('contextmenu');
    await fire.get('.ep-recover').trigger('click');
    await fire.get('[aria-label="Edit"]').trigger('click');
    expect(wrapper.emitted('hud-action')).toEqual([
      ['persistent-damage:fire'],
      ['remove-persistent:fire'],
      ['persistent-recovery:fire'],
      ['edit-persistent:fire'],
    ]);
  });

  it('shows the text of an effect, not its markup', async () => {
    const { item } = open([{ id: 'bless', label: 'Bless', description: '<p>Hope</p>' }]);
    expect((await item('effect:bless')).get('.ep-desc').text()).toBe('Hope');
  });

  it('offers no editing where there is nothing to edit', async () => {
    const { wrapper, item } = open([BULK, VENOM]);
    expect((await item('condition:frightened')).find('[aria-label="Edit"]').exists()).toBe(false);
    const bulk = await item('effect:linked:encumbered');
    expect(bulk.text()).toContain('Applied by: Bulk of the gear');
    expect(bulk.find('[aria-label="Edit"]').exists()).toBe(false);
    await bulk.get('.ep-icon').trigger('contextmenu');
    expect(wrapper.emitted('hud-action')).toBeUndefined();
    await (await item('effect:venom')).get('[aria-label="Edit"]').trigger('click');
    expect(wrapper.emitted('hud-action')).toEqual([['edit-effect:venom']]);
  });
});
