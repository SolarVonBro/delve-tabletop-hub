// @vitest-environment happy-dom
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createDocument, type ChatMessageDocument } from '@delve/shared';
import { createDelveUi, DuiActionGlyph, DuiOverlayRoot } from '@delve/ui';
import { phase18MessagesEn, phase18MessagesRu } from '../../../i18n/phase18Messages';
import { phase19MessagesEn, phase19MessagesRu } from '../../../i18n/phase19Messages';
import ChatCardButtons from './ChatCardButtons.vue';
import ChatDamageResult from './ChatDamageResult.vue';
import ChatMessageCard from './ChatMessageCard.vue';
import RollInspector from './RollInspector.vue';
import type { ChatCardContext } from './chatContext';

function plugins() {
  const ui = createDelveUi();
  for (const messages of [phase18MessagesRu, phase19MessagesRu])
    ui.i18n.registerMessages('ru', messages);
  for (const messages of [phase18MessagesEn, phase19MessagesEn])
    ui.i18n.registerMessages('en', messages);
  return { global: { plugins: [ui] } };
}

const message = (card: Record<string, unknown>, more: Partial<ChatMessageDocument> = {}) =>
  createDocument('ChatMessage', {
    author: 'u1',
    speaker: { scene: null, actor: 'a1', token: null, alias: 'Мира' },
    rolls: [card],
    ...more,
  });
const SPELL = {
  cardOnly: true,
  damageFormula: '{(3d8)[vitality]}',
  damageKinds: ['damage', 'healing'],
  damageRef: { source: 'spell', item: 'heal' },
  template: { shape: 'emanation', distance: 30, label: 'эманация, 30 фт.' },
  actions: [
    { label: 'Стойкость', actionId: 'save', bySelected: true, dc: 21 },
    { label: 'Атака', actionId: 'a0', row: 'attack' },
    { label: 'ШМА -5', actionId: 'a1', row: 'attack' },
    { label: 'Нейтрализация', actionId: 'counteract', after: 'damage' },
    { label: 'Другой вариант', actionId: 'variant', after: 'template' },
  ],
};
const context = (more: Partial<ChatCardContext> = {}): ChatCardContext => ({
  isGm: false,
  ...more,
});
const buttonsOf = (card: Record<string, unknown>, more?: Partial<ChatCardContext>) =>
  mount(ChatCardButtons, { props: { msg: message(card), context: context(more) }, ...plugins() });
const rowsOf = (wrapper: ReturnType<typeof buttonsOf>): string[][] =>
  wrapper.findAll('.row').map((row) => row.findAll('button').map((b) => b.text()));

afterEach(() => vi.restoreAllMocks());

describe('buttons of a card', () => {
  it('stand in the order of the reference, attacks and the area in one row', () => {
    const wrapper = buttonsOf(SPELL, { hasTemplate: () => true });
    expect(rowsOf(wrapper)).toEqual([
      ['Стойкость КС 21'],
      ['Атака', 'ШМА -5'],
      ['Бросить урон/лечение'],
      ['Нейтрализация'],
      ['Разместить: эманация, 30 фт.', ''],
      ['Другой вариант'],
    ]);
    expect(
      wrapper.get('[data-testid="chat-clear-templates"]').attributes('aria-label'),
    ).toBeTruthy();
    expect(buttonsOf(SPELL).find('[data-testid="chat-clear-templates"]').exists()).toBe(false);
  });

  it('leave only the saving throw to somebody else', () => {
    expect(rowsOf(buttonsOf(SPELL, { canUseCard: () => false }))).toEqual([['Стойкость КС 21']]);
  });

  it('answer once to a double press, each on its own', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const wrapper = buttonsOf(SPELL);
    const [first, second] = wrapper.findAll('.row')[1]!.findAll('button');
    await first!.trigger('click');
    await first!.trigger('click');
    await second!.trigger('click');
    const pressed = () =>
      wrapper
        .emitted('chat-action')!
        .map(([a]) => (a as { systemActionId: string }).systemActionId);
    expect(pressed()).toEqual(['a0', 'a1']);
    clock.mockReturnValue(1600);
    await first!.trigger('click');
    expect(pressed()).toEqual(['a0', 'a1', 'a0']);
  });

  it('does not press what is used up', async () => {
    const wrapper = buttonsOf({
      cardOnly: true,
      actions: [{ label: 'Зарядов не осталось', actionId: 'x', disabled: true }],
    });
    expect(wrapper.get('button').attributes('disabled')).toBeDefined();
  });
});

describe('a message with a card', () => {
  const cardOf = (msg: ChatMessageDocument, more?: Partial<ChatCardContext>) =>
    mount(ChatMessageCard, {
      props: { msg, context: context(more), now: Date.now() },
      ...plugins(),
    });

  it('folds the long text of a used action until it is asked for', async () => {
    const msg = message(
      { cardOnly: true, collapsed: true },
      { content: `<p>${'слово '.repeat(60)}</p>` },
    );
    const wrapper = cardOf(msg);
    await wrapper.get('[data-testid="chat-collapsed-text"]').trigger('click');
    expect(wrapper.find('[data-testid="chat-collapsed-text"]').exists()).toBe(false);
    const short = cardOf(
      message({ cardOnly: true, collapsed: true }, { content: '<p>Коротко.</p>' }),
    );
    expect(short.find('[data-testid="chat-collapsed-text"]').exists()).toBe(false);
  });

  it('shows the small print, and makes a check the initiative of its creature', async () => {
    const item = cardOf(message({ cardOnly: true, footer: ['Предмет 2', 'Цена: 6 зм'] }));
    expect(item.get('[data-testid="chat-card-footer"]').text()).toContain('Цена: 6 зм');

    const check = message({ kind: 'skill', formula: '1d20 + 7', total: 21, terms: [] });
    expect(cardOf(check).find('[data-testid="chat-set-initiative"]').exists()).toBe(false);
    const wrapper = cardOf(check, { initiativeOf: () => 'Мира' });
    await wrapper.get('[data-testid="chat-set-initiative"]').trigger('click');
    expect(wrapper.emitted('chat-action')).toEqual([
      [{ messageId: check.id, action: 'setInitiative' }],
    ]);
  });

  it('points at its creature and finds it by a double click', async () => {
    const onHover = vi.fn();
    const findSpeaker = vi.fn();
    const msg = message({ cardOnly: true });
    const wrapper = cardOf(msg, { onHover, findSpeaker });
    await wrapper.trigger('pointerenter');
    await wrapper.trigger('pointerleave');
    expect(onHover.mock.calls.map(([, inside]) => inside)).toEqual([true, false]);
    await wrapper.get('[data-testid="chat-sender"]').trigger('dblclick', { shiftKey: true });
    expect(findSpeaker).toHaveBeenCalledWith(msg, true);
  });
});

it('persistent damage waits on an attack and counts on its own roll', () => {
  const roll = {
    kind: 'damage',
    total: 4,
    formula: '1d6',
    damage: {
      total: 4,
      parts: [
        {
          type: 'fire',
          persistent: true,
          formula: '1d6',
          total: 4,
          kinds: ['damage'],
          materials: [],
          dice: [],
        },
      ],
    },
  };
  const totalOf = (more = {}): string[] =>
    mount(ChatDamageResult, {
      props: { roll: { ...roll, ...more }, kinds: { types: [], categories: [] } },
      ...plugins(),
    })
      .findAll('.roll-total')
      .map((el) => el.text());
  expect(totalOf()).toEqual([]);
  expect(totalOf({ hitsSpeaker: true })).toEqual(['4']);
});

it('draws the cost of an action', () => {
  const glyphs = (cost: string | null) => {
    const wrapper = mount(DuiActionGlyph, { props: { cost } });
    return [wrapper.findAll('svg').length, wrapper.text()];
  };
  expect(glyphs('2')).toEqual([1, '']);
  expect(glyphs('1 to 3')).toEqual([2, '–']);
  expect(glyphs('reaction')).toEqual([1, '']);
  expect(glyphs('10 minutes')).toEqual([0, '']);
  expect(glyphs(null)).toEqual([0, '']);
});

describe('the menu of a message', () => {
  const HERO = {
    id: 'hero-points',
    label: 'За Очко Героя',
    spent: '',
    icon: 'sparkles',
    payerId: 'a1',
  };
  const attack = {
    kind: 'attack',
    total: 14,
    formula: '1d20 + 7',
    terms: [],
    inspect: { type: 'attack-roll' },
  };
  async function menuOf(card: Record<string, unknown>, more: Partial<ChatCardContext> = {}) {
    const wrapper = mount(ChatMessageCard, {
      props: { msg: message(card), context: context({ viewerId: 'u1', ...more }), now: Date.now() },
      ...plugins(),
    });
    const open = async (): Promise<HTMLElement[]> => {
      await wrapper.trigger('contextmenu');
      await nextTick();
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    };
    const names = (await open()).map((item) => item.textContent.trim());
    const choose = async (name: string): Promise<void> =>
      (await open()).find((item) => item.textContent.trim() === name)!.click();
    return { wrapper, names, choose, id: wrapper.props('msg').id };
  }
  let overlay: ReturnType<typeof mount>;
  beforeEach(() => (overlay = mount(DuiOverlayRoot, { attachTo: document.body, ...plugins() })));
  afterEach(() => overlay.unmount());

  it('follows the reference: the chat first, then the roll, the damage and the rerolls', async () => {
    const { wrapper, names, choose, id } = await menuOf(attack, {
      isGm: true,
      rerollsOf: () => [HERO],
      hasSelection: () => true,
    });
    expect(names).toEqual([
      'Открыть в отдельном окне',
      'Сделать личным',
      'Удалить',
      'Изучить бросок',
      'За Очко Героя',
      'Перебросить и взять новый результат',
      'Перебросить и взять меньший результат',
      'Перебросить и взять больший результат',
    ]);
    await choose('Перебросить и взять больший результат');
    await choose('За Очко Героя');
    await choose('Изучить бросок');
    expect(wrapper.emitted('chat-action')!.map(([a]) => a)).toEqual([
      { messageId: id, action: 'reroll', keep: 'higher' },
      { messageId: id, action: 'reroll', resource: 'hero-points' },
    ]);
    expect(wrapper.emitted('command')).toEqual([[id, 'inspect']]);
  });

  it('offers a player neither the inspector nor a reroll of somebody else', async () => {
    const { names } = await menuOf(attack, { viewerId: 'u2', rerollsOf: () => null });
    expect(names).toEqual(['Открыть в отдельном окне']);
  });

  it('deals the damage of a roll to the selected creatures', async () => {
    const damage = { kind: 'damage', total: 7, formula: '1d8', damage: { total: 7, parts: [] } };
    expect((await menuOf(damage)).names).not.toContain('Нанести урон');
    const { wrapper, choose } = await menuOf(damage, { hasSelection: () => true });
    for (const name of ['Нанести урон', 'Половина урона', 'Двойной урон', 'Применить лечение'])
      await choose(name);
    expect(
      wrapper.emitted('chat-action')!.map(([a]) => (a as { multiplier: number }).multiplier),
    ).toEqual([1, 0.5, 2, -1]);
  });
});

it('a check that was rolled again shows both rolls, and the one that does not count is dimmed', () => {
  const show = (kept: 'old' | 'new') => {
    const other = { formula: '1d20 + 7', total: 9, terms: [] };
    const card = {
      kind: 'check',
      total: 20,
      formula: '1d20 + 7',
      terms: [],
      reroll: { kept, other, text: 'За Очко', icon: 'dices' },
    };
    const msg = message(card, { flavor: 'Атлетика' });
    const wrapper = mount(ChatMessageCard, {
      props: { msg, context: context(), now: 0 },
      ...plugins(),
    });
    expect(wrapper.get('[data-testid="chat-reroll-mark"]').attributes('aria-label')).toBe(
      'За Очко',
    );
    return wrapper
      .findAll('.dice-result')
      .map((dice) => [
        dice.get('.roll-total').text(),
        dice.get('.roll-formula').text(),
        dice.classes('discarded'),
      ]);
  };
  expect(show('new')).toEqual([
    ['9', '1d20 + 7', true],
    ['20', '', false],
  ]);
  expect(show('old')).toEqual([
    ['20', '1d20 + 7', false],
    ['9', '', true],
  ]);
});

it('the inspector shows and searches what stood behind a roll', async () => {
  const inspect = {
    type: 'damage-roll',
    domains: 'damage\nstrike-damage',
    options: 'target:condition:off-guard\nitem:magical',
    postRoll: 'check:total:20',
    parts: [
      {
        kind: 'dice',
        slug: 'flaming',
        label: 'Пылающая',
        value: '+1d6',
        damageType: 'fire',
        enabled: true,
      },
      {
        kind: 'modifier',
        slug: 'str',
        label: 'Сила',
        value: '+4',
        type: 'ability',
        critical: false,
        enabled: false,
      },
    ],
  };
  const partOptions = vi.fn(() => ['dice:slug:flaming']);
  const msg = message({ kind: 'damage', total: 3, inspect });
  const wrapper = mount(RollInspector, {
    props: {
      messageId: msg.id,
      getMessages: () => [msg],
      getKinds: () => ({ types: [{ value: 'fire', label: 'Огонь' }], categories: [] }),
      partOptions,
    },
    ...plugins(),
  });
  expect(wrapper.findAll('.domains li').map((li) => li.text())).toEqual([
    'damage',
    'strike-damage',
  ]);
  expect(
    wrapper
      .findAll('.part')
      .map((part) => [part.text().replace(/\s+/g, ' '), part.classes('disabled')]),
  ).toEqual([
    ['Пылающая (flaming) +1d6 Огонь', false],
    [expect.stringContaining('Сила (str)'), true],
  ]);
  expect(partOptions).toHaveBeenCalledWith(inspect.parts[0], ['damage', 'strike-damage']);
  await wrapper.get('input').setValue('MAGIC');
  expect(wrapper.findAll('.list li').map((li) => li.text())).toEqual(['item:magical']);
  expect(wrapper.get('.count').text()).toContain('1');
});
