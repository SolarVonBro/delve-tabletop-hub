// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { createDelveUi } from '@delve/ui';
import { createDocument, type CombatDocument } from '@delve/shared';
import { phase18MessagesRu } from '../../i18n/phase18Messages';
import type { CombatRow } from '../../state/combatRows';
import CombatTab from './CombatTab.vue';
import { row } from './combatRow.fixture';
import { combatantMenu } from './combatantMenu';

const combat = (more: Partial<CombatDocument> = {}): CombatDocument =>
  ({ ...createDocument('Combat', { round: 2, turn: 0, started: true }), ...more }) as CombatDocument;

function show(rows: CombatRow[], isGm: boolean, activeCombat: CombatDocument | null = combat()) {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', phase18MessagesRu);
  const wrapper = mount(CombatTab, {
    props: { combats: activeCombat ? [activeCombat] : [], activeCombat, rows, isGm, mayPing: true },
    global: { plugins: [ui] },
  });
  return { wrapper, sent: () => (wrapper.emitted('action') ?? []).map(([action]) => action) };
}

describe('combat tracker', () => {
  it('gives the GM the buttons of the encounter and of every row', async () => {
    const { wrapper, sent } = show([row('orc', { active: true, nameShown: false }), row('elf')], true);
    expect(wrapper.get('[data-testid=combat-title]').text()).toBe('Раунд 2');
    const orc = wrapper.get('[data-combatant=orc]');
    expect(orc.classes()).toContain('active');
    expect(orc.findAll('[data-control]').map((el) => el.attributes('data-control'))).toEqual([
      'hidden',
      'name',
      'defeated',
      'target',
      'ping',
    ]);
    await orc.get('[data-control=hidden]').trigger('click');
    await orc.get('[data-control=target]').trigger('click', { shiftKey: true });
    await wrapper.get('[data-testid=combat-roll-npcs]').trigger('click', { ctrlKey: true });
    const input = wrapper.findAll<HTMLInputElement>('[data-testid=initiative-input]')[1]!;
    input.element.value = '+2';
    await input.trigger('change');
    expect(sent()).toEqual([
      { type: 'toggle', id: 'orc', what: 'hidden' },
      { type: 'target', id: 'orc', add: true },
      { type: 'roll', target: 'npcs', secret: true },
      { type: 'initiative', id: 'elf', text: '+2' },
    ]);
    // Until the encounter answers, the field shows the initiative there is
    expect(input.element.value).toBe('10');
  });

  it('lets a player roll, and end only their own turn', async () => {
    const own = row('elf', { own: true, initiative: null });
    const { wrapper, sent } = show([row('orc', { active: true }), own], false);
    expect(wrapper.find('[data-control=hidden]').exists()).toBe(false);
    expect(wrapper.find('[data-testid=combat-create]').exists()).toBe(false);
    expect(wrapper.find('footer').exists()).toBe(false);
    await wrapper.get('[data-testid=roll-initiative]').trigger('click');
    await wrapper.setProps({ rows: [row('orc'), row('elf', { own: true, active: true })] });
    await wrapper.get('[data-testid=combat-end-turn]').trigger('click');
    expect(sent()).toEqual([
      { type: 'roll', target: { id: 'elf' }, secret: false },
      { type: 'act', id: 'elf', act: 'endTurn' },
    ]);
  });

  it('tells the GM the threat and the award', async () => {
    const { wrapper } = show([row('orc')], true);
    expect(wrapper.find('[data-testid=combat-metrics]').exists()).toBe(false);
    const threat = { slug: 'moderate', label: 'Сложность', value: 'Средняя', color: '#f1d836', tooltip: 'Бюджет' };
    await wrapper.setProps({ metrics: { threat, award: { label: 'Награда', value: '80 ПО', tooltip: '' } } });
    expect(wrapper.get('[data-testid=combat-metrics]').text()).toMatch(/Сложность:\s*Средняя.*80 ПО/s);
  });

  it('has nothing to press in an empty encounter but the buttons of the GM', () => {
    const gm = show([], true, combat({ started: false }));
    expect(gm.wrapper.text()).toContain('В бою никого нет');
    expect(gm.wrapper.get('[data-testid=combat-start]').attributes('disabled')).toBeDefined();
    const player = show([], false, null);
    expect(player.wrapper.text()).toContain('Нет активного боя');
    expect(player.wrapper.findAll('button')).toHaveLength(0);
  });

  it('moves a dragged combatant between the rows', async () => {
    const { wrapper, sent } = show([row('a'), row('b'), row('c')], true);
    const dataTransfer = { setData: () => undefined, effectAllowed: '' };
    await wrapper.get('[data-combatant=a]').trigger('dragstart', { dataTransfer });
    // The lower half of a row (its box is empty in the test) means "after it"
    await wrapper.get('[data-combatant=b]').trigger('dragover', { clientY: 5 });
    await wrapper.get('ol').trigger('drop');
    expect(sent()).toEqual([{ type: 'drop', id: 'a', toIndex: 1 }]);
  });
});

describe('menu of a combatant', () => {
  const ids = (target: CombatRow, isGm: boolean): string[] =>
    combatantMenu(target, 0, [target], isGm, (key) => key, () => undefined).flatMap((entry) =>
      'id' in entry ? [entry.id!] : [],
    );

  it('is the whole menu for the GM and the turn for the owner', () => {
    expect(ids(row('a'), true)).toEqual(['delay', 'up', 'down', 'update', 'clear', 'reroll', 'remove']);
    expect(ids(row('a', { initiative: null }), true)).toEqual(['update', 'remove']);
    expect(ids(row('a', { own: true, delayed: true }), false)).toEqual(['join']);
    expect(ids(row('a'), false)).toEqual([]);
  });
});
