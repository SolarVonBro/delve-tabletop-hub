// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { createDelveUi } from '@delve/ui';
import { createDocument, type CombatDocument } from '@delve/shared';
import { phase18MessagesRu } from '../../i18n/phase18Messages';
import type { CombatRow } from '../../state/combatRows';
import { row } from '../sidebar/combatRow.fixture';
import CombatPanel from './CombatPanel.vue';

const combat = (more: Partial<CombatDocument> = {}): CombatDocument =>
  ({ ...createDocument('Combat', { round: 2, turn: 0, started: true }), ...more }) as CombatDocument;

const health = { value: 23, hp: 20, max: 30, temp: 3, hue: 60, status: 'Ранен', stamina: null };

function show(rows: CombatRow[], more: Record<string, unknown> = {}) {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', phase18MessagesRu);
  const wrapper = mount(CombatPanel, {
    props: {
      combat: combat(),
      rows,
      isGm: true,
      mayPing: true,
      collapsed: false,
      scaled: true,
      alternate: false,
      defeatedImg: 'skull.webp',
      ...more,
    },
    global: { plugins: [ui] },
  });
  const controls = (id: string) =>
    wrapper.findAll(`[data-combatant=${id}] [data-control]`).map((el) => el.attributes('data-control'));
  const ids = () => wrapper.findAll('[data-combatant]').map((el) => el.attributes('data-combatant'));
  const sent = () => (wrapper.emitted('action') ?? []).map(([action]) => action);
  return { wrapper, controls, ids, sent };
}

describe('combat panel', () => {
  it('gives the GM everything about a combatant', async () => {
    const orc = row('orc', {
      active: true,
      defeated: true,
      initiative: 17.4,
      nameShown: false,
      own: true,
      health,
      scale: { x: 1.5, y: 1.5 },
      img: 'orc.webp',
      targetedBy: [
        { name: 'Ann', color: '#f00', self: false },
        { name: 'GM', color: '#0f0', self: true },
      ],
    });
    const { wrapper, controls, sent } = show([orc, row('elf', { own: true, initiative: null })]);
    expect(controls('orc')).toEqual(['hidden', 'defeated', 'target', 'ping', 'name']);
    const line = wrapper.get('[data-combatant=orc]');
    expect(line.classes()).toEqual(expect.arrayContaining(['active', 'defeated']));
    expect(line.get('[data-testid=panel-initiative]').text()).toBe('17');
    expect(line.get('[data-testid=panel-health]').text()).toBe('23');
    expect(line.get('.defeated-img').attributes('src')).toBe('skull.webp');
    expect(line.get('.avatar img').attributes('style')).toContain('scale(1.5, 1.5)');
    // Who else aims at it: the viewer's own target is the lit button
    expect(line.findAll('.targets i')).toHaveLength(1);

    await line.get('[data-testid=panel-delay]').trigger('click');
    await line.get('.name').trigger('dblclick');
    const die = wrapper.get('[data-combatant=elf] [data-testid=panel-roll]');
    await die.trigger('click');
    await die.trigger('contextmenu');
    expect(sent()).toEqual([
      { type: 'act', id: 'orc', act: 'delay' },
      { type: 'sheet', id: 'orc' },
      { type: 'roll', target: { id: 'elf' }, secret: false },
      { type: 'roll-with', id: 'elf' },
    ]);
  });

  it('changes its buttons while the key is held', async () => {
    const { wrapper, controls, sent } = show([row('orc', { active: true }), row('elf')], {
      alternate: true,
    });
    expect(controls('orc')).toEqual(['delay', 'down', 'update', 'clear', 'reroll', 'remove']);
    expect(wrapper.find('[data-testid=panel-health]').exists()).toBe(false);
    await wrapper.get('[data-combatant=elf] [data-testid=panel-force-turn]').trigger('click');
    await wrapper.get('[data-testid=panel-link]').trigger('click');
    await wrapper.get('[data-testid=panel-clear-movement]').trigger('click');
    expect(sent()).toEqual([
      { type: 'turn', move: { to: 'elf' } },
      { type: 'link', linked: true },
      { type: 'clear-movement' },
    ]);
  });

  it('tells a player no more than they may know', async () => {
    const rows = [
      row('orc', { active: true, name: '', health: { ...health, value: null } }),
      row('elf', { own: true, observed: true }),
    ];
    const { wrapper, controls, sent } = show(rows, { isGm: false });
    expect(wrapper.find('header').exists()).toBe(false);
    expect(controls('orc')).toEqual(['target', 'ping', 'pan']);
    expect(wrapper.get('[data-combatant=orc] .name').text()).toBe('Неизвестно');
    expect(wrapper.get('[data-testid=panel-health]').text()).toBe('???');
    // They delay only for the one they run, and end only their own turn
    expect(wrapper.findAll('[data-testid=panel-delay]')).toHaveLength(1);
    expect(wrapper.get('[data-testid=panel-end-turn]').attributes('disabled')).toBeDefined();
    await wrapper.setProps({ rows: [row('orc'), row('elf', { own: true, active: true })] });
    await wrapper.get('[data-testid=panel-end-turn]').trigger('click');
    expect(sent()).toEqual([{ type: 'act', id: 'elf', act: 'endTurn' }]);
  });

  it('folds to the current turn and the next one', async () => {
    const rows = [row('a'), row('b', { active: true }), row('c')];
    const { wrapper, ids } = show(rows, { collapsed: true });
    expect(ids()).toEqual(['b', 'c']);
    await wrapper.setProps({ rows: [row('a'), row('b'), row('c', { active: true })] });
    expect(ids()).toEqual(['c', 'a']);
    // Somebody hidden acts
    await wrapper.setProps({ isGm: false, rows: [row('a'), row('b')] });
    expect(ids()).toEqual([]);
    expect(wrapper.get('[data-testid=panel-secret]').text()).toBe('Происходит что-то тайное');
    await wrapper.setProps({ combat: combat({ started: false, turn: null }) });
    expect(wrapper.get('[data-testid=panel-nothing]').text()).toBe('Бой не начат');
    await wrapper.setProps({ rows: [row('a'), row('b', { own: true, initiative: null })] });
    expect(ids()).toEqual(['b']);
    expect(wrapper.find('[data-testid=panel-nothing]').exists()).toBe(false);
  });
});
