// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import {
  ChatController,
  DiceEngine,
  SeededRandomSource,
  SequenceRandomSource,
  setSystemDamageVocabulary,
  USER_ROLES,
  type ParsedCheckEnricher,
  type ParsedDamageEnricher,
  type ParsedInlineRoll,
  type ParsedTemplateEnricher,
} from '@delve/shared';
import {
  createDelveUi,
  DuiEnrichedText,
  provideEnricherHandlers,
  provideEnricherOrigin,
} from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import { phase17MessagesEn, phase17MessagesRu } from '../i18n/phase17Messages';
import { phase18MessagesEn, phase18MessagesRu } from '../i18n/phase18Messages';
import { phase19MessagesEn, phase19MessagesRu } from '../i18n/phase19Messages';
import type { CheckPreview, DamagePreview } from '@delve/sdk';
import CheckDialog from '../components/game/CheckDialog.vue';
import DamageDialog from '../components/game/DamageDialog.vue';
import ChatCheckResult from '../components/sidebar/chat/ChatCheckResult.vue';
import ChatDamageButtons from '../components/sidebar/chat/ChatDamageButtons.vue';
import ChatTab from '../components/sidebar/ChatTab.vue';

function makeUi() {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', appMessagesRu);
  ui.i18n.registerMessages('en', appMessagesEn);
  ui.i18n.registerMessages('ru', phase17MessagesRu);
  ui.i18n.registerMessages('en', phase17MessagesEn);
  ui.i18n.registerMessages('ru', phase18MessagesRu);
  ui.i18n.registerMessages('en', phase18MessagesEn);
  ui.i18n.registerMessages('ru', phase19MessagesRu);
  ui.i18n.registerMessages('en', phase19MessagesEn);
  return ui;
}

describe('Phase 26 — DuiEnrichedText, CheckDialog & Rich ChatTab Cards', () => {
  it('links work in a window beside the screen and tell what document the window shows', async () => {
    const onCheck = vi.fn();
    const onAction = vi.fn();
    const Screen = defineComponent({
      setup() {
        provideEnricherHandlers({
          onCheck,
          onAction,
          actionLink: () => ({ label: 'Захват' }),
        });
        return () => null;
      },
    });
    const sheet = { documentType: 'Actor' };
    const Window = defineComponent({
      setup() {
        provideEnricherOrigin(
          () => sheet,
          () => true,
        );
        return () => h(DuiEnrichedText, { content: '[[/act grapple]] @Check[will|dc:20]' });
      },
    });
    const open = defineComponent({ setup: () => () => [h(Screen), h(Window)] });
    const wrapper = mount(open, { global: { plugins: [makeUi()] } });

    const action = wrapper.get('.delve-action-btn');
    expect(action.text()).toBe('Захват');
    await action.trigger('click');
    expect(onAction).toHaveBeenCalledWith('grapple', '', expect.anything(), sheet);
    await wrapper.get('.delve-check-btn').trigger('click');
    expect(onCheck).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'will', dc: 20 }),
      expect.anything(),
      sheet,
    );

    // The screen is closed: its handlers must not stay
    wrapper.unmount();
    const later = mount(DuiEnrichedText, {
      props: { content: '[[/act grapple]]' },
      global: { plugins: [makeUi()] },
    });
    expect(later.get('.delve-action-btn').text()).toBe('Grapple');
  });

  it('DuiEnrichedText routes @Check, @Damage, @Template, @UUID, and [[/r]] through enricher bus', async () => {
    const ui = makeUi();
    const onCheck = vi.fn<(c: ParsedCheckEnricher) => void>();
    const onDamage = vi.fn<(d: ParsedDamageEnricher) => void>();
    const onTemplate = vi.fn<(t: ParsedTemplateEnricher) => void>();
    const onUuid = vi.fn<(u: string, l: string) => void>();
    const onInlineRoll = vi.fn<(roll: ParsedInlineRoll) => void>();

    const Host = defineComponent({
      setup() {
        provideEnricherHandlers({ onCheck, onDamage, onTemplate, onUuid, onInlineRoll });
        return () =>
          h(DuiEnrichedText, {
            content:
              'Жар: @Check[type:reflex|dc:24|basic:true] · @Damage[6d6[fire]] · ' +
              '@Template[type:burst|distance:20] · @UUID[Item.fireball]{Огненный шар} · [[/r 2d6+3]]',
            isGm: true,
          });
      },
    });

    const wrapper = mount(Host, { global: { plugins: [ui] } });

    await wrapper.find('.delve-check-btn').trigger('click');
    await wrapper.find('.delve-damage-btn').trigger('click');
    await wrapper.find('.delve-template-btn').trigger('click');
    await wrapper.find('.delve-uuid-link').trigger('click');
    await wrapper.find('.delve-inline-roll').trigger('click');

    expect(onCheck).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'reflex', dc: 24, basic: true }),
      expect.any(MouseEvent),
      {},
    );
    expect(onDamage).toHaveBeenCalledWith(
      expect.objectContaining({ formula: '6d6', damageType: 'fire' }),
      expect.any(MouseEvent),
      {},
    );
    expect(onTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ shape: 'burst', distance: 20 }),
      expect.any(MouseEvent),
      {},
    );
    expect(onUuid).toHaveBeenCalledWith('Item.fireball', 'Огненный шар', expect.any(MouseEvent));
    expect(onInlineRoll).toHaveBeenCalledWith(
      { formula: '2d6+3', mode: '/r', flavor: '' },
      expect.any(MouseEvent),
      {},
    );
  });

  it('a link of the reader can be posted to the chat; its icon does not come from the text', async () => {
    const onRepost = vi.fn();
    const Host = defineComponent({
      setup() {
        provideEnricherHandlers({
          onRepost,
          repostLabel: ({ mine }) => (mine ? 'В чат' : null),
          checkLink: (params) => ({
            label: 'Воля, КС 20',
            icon: 'brain',
            name: 'Ужас',
            params: { ...params, showdc: 'gm' },
          }),
        });
        const text = (origin: object) =>
          h(DuiEnrichedText, {
            content: '<i class="delve-link-icon" data-icon="x&quot;>"></i> @Check[will|dc:20]',
            isGm: true,
            origin: { ...origin },
          });
        return () => [text({ mine: true }), text({})];
      },
    });
    const wrapper = mount(Host, { global: { plugins: [makeUi()] } });
    expect(wrapper.findAll('.delve-check-btn svg.delve-link-icon')).toHaveLength(2);
    // The text of somebody else has no such button
    const buttons = wrapper.findAll('.delve-repost');
    expect(buttons).toHaveLength(1);
    await buttons[0]!.trigger('click');
    expect(onRepost).toHaveBeenCalledTimes(1);
    const [post, origin] = onRepost.mock.calls[0]!;
    expect(post).toMatchObject([{ name: 'Ужас', hidden: true }]);
    expect(post[0].text).toMatch(/^@Check\[.*dc:20/);
    expect(origin).toEqual({ mine: true });
  });

  it('the dialog of a check asks for a new count after every change and rolls with all of them', async () => {
    const line = (slug: string, more = {}) => ({
      slug,
      label: slug,
      type: 'status',
      modifier: 2,
      enabled: true,
      ignored: false,
      ...more,
    });
    const preview: CheckPreview = {
      modifiers: [
        line('bless'),
        line('icy', { enabled: false, ignored: true }),
        line('unseen', { enabled: false, ignored: true, hidden: true }),
      ],
      total: 9,
      substitutions: [
        { slug: 'assurance', label: 'Assurance', value: 10, selected: false, required: false },
      ],
      rollTwice: 'normal',
      traits: ['attack'],
      itemTraits: [],
      flanking: true,
    };
    const wrapper = mount(CheckDialog, {
      props: {
        title: 'Длинный меч',
        preview,
        defaultRollMode: 'gmroll',
        showByDefault: true,
        targetName: 'Гоблин',
        isCheck: true,
      },
      global: { plugins: [makeUi()], stubs: { teleport: true } },
    });
    const text = () => wrapper.text();
    expect(text()).toContain('Цель: Гоблин');
    expect(text()).toContain('Фланкирование');
    expect(text()).toContain('Бросок (+9)');
    expect(text()).not.toContain('unseen');
    // The DC is no business of the roller
    expect(text()).not.toMatch(/КС|КБ/);

    const rows = wrapper.findAll('[data-testid="roll-dialog-modifier"] input');
    const last = () => wrapper.emitted('edit')!.at(-1)![0];
    await rows[0]!.setValue(false);
    expect(last()).toEqual({ off: ['bless'], on: [] });
    await rows[1]!.setValue(true);
    expect(last()).toEqual({ off: ['bless'], on: ['icy'] });
    await wrapper.get('[data-testid="roll-dialog-substitutions"] input').setValue(true);
    await wrapper.get('input[value="misfortune"]').setValue(true);
    await wrapper.get('[data-testid="roll-dialog-add-value"] input').setValue('-3');
    await wrapper.get('[data-testid="roll-dialog-add"]').trigger('click');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('confirm')).toEqual([
      [
        {
          off: ['bless'],
          on: ['icy'],
          substitution: 'assurance',
          rollTwice: 'misfortune',
          added: [{ label: 'Штраф (Обстоятельство)', value: -3, type: 'circumstance' }],
        },
        'gmroll',
      ],
    ]);
    await wrapper.setProps({ preview: { ...preview, total: 4 } });
    expect(text()).toContain('Бросок (+4)');
  });

  const KINDS = {
    types: [
      { value: 'slashing', label: 'Рубящий', icon: 'axe', color: 'physical' },
      { value: 'fire', label: 'Огонь', icon: 'flame', color: 'fire' },
      { value: 'bleed', label: 'Кровотечение', icon: 'droplet', color: 'bleed' },
    ],
    categories: [
      { value: 'persistent', label: 'Продолжительный', icon: 'hourglass' },
      { value: 'precision', label: 'Точный', icon: 'crosshair' },
      { value: 'splash', label: 'По площади', icon: 'bomb' },
    ],
  };
  const knowDamage = () =>
    setSystemDamageVocabulary({
      types: ['slashing', 'fire', 'bleed'],
      materials: [],
      persistentTypes: ['bleed'],
      healingTypes: [],
    });

  it('DamageDialog shows dice and modifiers by types and sends the changes back', async () => {
    knowDamage();
    const preview: DamagePreview = {
      name: 'Меч',
      critical: true,
      base: '(1d8 + 4)[slashing]',
      formula: '{(2 * (1d8 + 5))[slashing],1d6[persistent,fire]}',
      dice: [
        {
          slug: 'die:flaming',
          label: 'Пылающая',
          value: '1d6',
          damageType: 'fire',
          category: 'persistent',
          enabled: true,
        },
        {
          slug: 'die:secret',
          label: 'unseen',
          value: '1d6',
          damageType: null,
          category: null,
          enabled: false,
          hidden: true,
        },
      ],
      modifiers: [
        {
          slug: 'bless',
          label: 'Ярость',
          type: 'status',
          modifier: 1,
          enabled: true,
          ignored: false,
          damageType: null,
          category: null,
        },
      ],
      traits: ['attack'],
      itemTraits: [],
    };
    const wrapper = mount(DamageDialog, {
      props: {
        preview,
        kinds: KINDS,
        defaultRollMode: 'public',
        showByDefault: true,
        targetName: 'Гоблин',
      },
      global: { plugins: [makeUi()], stubs: { teleport: true } },
    });
    expect(wrapper.text()).toContain('Критический бросок урона');
    expect(wrapper.text()).toContain('Цель: Гоблин');
    expect(wrapper.text()).not.toContain('unseen');
    expect(wrapper.get('[data-testid="damage-dialog-base"]').text()).toContain('1d8 + 4');
    expect(wrapper.get('[data-testid="damage-dialog-die"]').text()).toContain('1d6');
    expect(wrapper.get('[data-testid="roll-dialog-confirm"]').text()).toMatch(
      /2 \* \(1d8 \+ 5\).*\+.*1d6/s,
    );

    await wrapper.get('[data-testid="damage-dialog-die"] input').setValue(false);
    expect(wrapper.emitted('edit')!.at(-1)).toEqual([{ off: ['die:flaming'], on: [] }]);
    await wrapper.get('[data-testid="damage-dialog-dice-count"] input').setValue('2');
    await wrapper.get('[data-testid="damage-dialog-add-dice"]').trigger('click');
    await wrapper.get('[data-testid="roll-dialog-add-value"] input').setValue('-2');
    await wrapper.get('[data-testid="roll-dialog-add"]').trigger('click');
    await wrapper.get('form').trigger('submit');
    const [edits, mode] = wrapper.emitted('confirm')![0] as [Record<string, unknown>, string];
    expect(mode).toBe('public');
    // They are copied into the message
    expect(() => structuredClone(edits)).not.toThrow();
    expect(edits).toMatchObject({
      off: ['die:flaming'],
      dice: [{ label: 'Экстра', number: 2, faces: 4, category: null }],
      added: [{ value: -2, type: 'untyped', category: null }],
    });
  });

  it('an attack card offers damage and critical damage, a damage card tells the types apart', async () => {
    knowDamage();
    const gm = { id: 'gm-1', name: 'Мастер', role: USER_ROLES.GM };
    const chat = new ChatController({
      diceEngine: new DiceEngine(new SequenceRandomSource([18, 5, 3, 6])),
    });
    const attack = chat.postStructuredRoll(
      {
        label: 'Удар мечом',
        formula: '1d20 + 9',
        kind: 'attack',
        dc: 16,
        damageFormula: '(1d8 + 4)[slashing]',
        damageRef: { source: 'strike', item: 'w1' },
      },
      { author: gm },
    );
    const damage = chat.postStructuredRoll(
      {
        label: 'Бросок урона: Меч',
        formula: '{(1d8 + 4 + 3[splash])[slashing],1d6[fire],1d4[bleed]}',
        kind: 'damage',
        damageRef: { source: 'strike', item: 'w1' },
        damageBreakdown: ['Пылающая +1d6'],
        degreeOfSuccess: 'success',
      },
      { author: gm },
    );
    // Splash damage is dealt to the others as well: a roll of its own
    expect(damage.rolls).toHaveLength(2);
    expect(damage.rolls[1]).toMatchObject({ kind: 'damage', splashOnly: true, total: 3 });

    const wrapper = mount(ChatTab, {
      props: {
        messages: [attack, damage],
        rollMode: 'public',
        isGm: true,
        canUseCard: () => true,
        damageKinds: KINDS,
      },
      global: { plugins: [makeUi()] },
    });
    const buttons = wrapper.findAll('[data-testid="chat-roll-damage"]');
    expect(buttons.map((b) => b.text())).toEqual(['Урон', 'Крит. урон']);
    await buttons[0]!.trigger('click');
    await buttons[1]!.trigger('click');
    expect(wrapper.emitted('roll-damage')).toEqual([
      [attack.id, 'success'],
      [attack.id, 'criticalSuccess'],
    ]);
    const rolls = wrapper.findAll('[data-testid="chat-damage"]');
    expect(rolls).toHaveLength(2);
    expect(rolls[0]!.get('[data-testid="chat-damage-parts"]').text().replace(/\s+/g, '')).toBe(
      '12+3+1d4',
    );
    expect(wrapper.text()).toContain('Пылающая +1d6');
    // Fire heals nobody
    expect(wrapper.find('[data-testid="chat-apply-heal"]').exists()).toBe(false);
    await rolls[0]!.get('[data-testid="chat-roll-total"]').trigger('click');
    expect(rolls[0]!.findAll('.die').map((d) => d.text())).toEqual(['5', '3']);
  });

  it('ChatTab renders rich cards with Hero Point reroll, Shield Block, Place Template, and Undo Damage', async () => {
    const ui = makeUi();
    const chat = new ChatController({ diceEngine: new DiceEngine(new SeededRandomSource(42)) });
    const gm = { id: 'gm-1', name: 'Мастер', role: USER_ROLES.GM };

    const attackMsg = chat.postStructuredRoll(
      {
        label: 'Удар мечом',
        formula: '1d20 + 9',
        kind: 'attack',
        dc: 16,
        damageFormula: '1d8 + 4',
        damageType: 'slashing',
        img: 'assets/pf2e-icons/equipment/weapons/longsword.webp',
        actionCost: '1',
        targetName: 'Гоблин',
        flanking: true,
        flatChecks: [
          {
            reasonRu: 'Цель скрыта',
            reasonEn: 'Target Concealed',
            dc: 5,
            rolled: 14,
            passed: true,
          },
        ],
      },
      { author: gm },
    );

    const dmgMsg = chat.postStructuredRoll(
      {
        label: 'Урон мечом',
        formula: '1d8 + 4',
        kind: 'damage',
        damageType: 'slashing',
      },
      { author: gm },
    );

    const reportMsg = chat.postCard(
      {
        title: 'Применение урона',
        content: '',
        template: { shape: 'burst', distance: 20 },
        damageReport: {
          tokenId: 't1',
          actorId: null,
          name: 'Гоблин',
          text: '{actor} получает 13 урона.',
          details: ['Слабость: огонь +5'],
        },
        damageUndo: { hp: 13 },
      },
      { author: gm },
    );

    const wrapper = mount(ChatTab, {
      props: {
        messages: [attackMsg, dmgMsg, reportMsg],
        rollMode: 'public',
        isGm: true,
        blockingShields: () => [],
        rerollsOf: (msg) =>
          msg.id === attackMsg.id
            ? [
                {
                  id: 'hero-points',
                  label: 'Перебросить',
                  button: 'Переброс (ОГ)',
                  spent: '',
                  icon: 'sparkles',
                  payerId: 'a',
                },
              ]
            : null,
      },
      global: { plugins: [ui] },
    });

    expect(wrapper.find('.card-icon').exists()).toBe(true);
    expect(wrapper.get('[data-testid="chat-damage-text"]').text()).toBe(
      'Гоблин получает 13 урона.',
    );
    expect(wrapper.find('[data-testid="chat-damage-details"]').exists()).toBe(false);
    await wrapper.get('[data-testid="chat-damage-info"]').trigger('click');
    expect(wrapper.get('[data-testid="chat-damage-details"]').text()).toBe('Слабость: огонь +5');
    expect(wrapper.findAll('.card-flavor .act-glyph svg')).toHaveLength(1);
    expect(wrapper.get('[data-testid="chat-check-dc"]').text()).toMatch(/КБ\s*16/);
    expect(wrapper.find('.flat-checks-box').exists()).toBe(true);

    await wrapper.find('[data-testid="chat-hero-reroll"]').trigger('click');
    await wrapper.find('[data-testid="chat-apply-half"]').trigger('click', { shiftKey: true });
    await wrapper.find('[data-testid="chat-shield-block"]').trigger('click');
    expect(wrapper.get('[data-testid="chat-shield-block"]').attributes('aria-pressed')).toBe(
      'true',
    );
    await wrapper.find('[data-testid="chat-undo-damage"]').trigger('click');

    const actions = (wrapper.emitted('chat-action') ?? []).map(
      (a) => (a[0] as { action: string }).action,
    );
    expect(wrapper.emitted('chat-action')).toContainEqual([
      { messageId: attackMsg.id, action: 'reroll', resource: 'hero-points' },
    ]);
    expect(wrapper.emitted('chat-action')).toContainEqual([
      { messageId: dmgMsg.id, action: 'applyDamage', rollIndex: 0, multiplier: 0.5, adjust: true },
    ]);
    expect(actions).toContain('undoDamage');
  });

  it('offers for damage what makes sense, and lets a creature with two shields choose', async () => {
    const part = (kinds: string[], more = {}) => ({ kinds, persistent: false, ...more });
    const buttons = (
      roll: Record<string, unknown>,
      blockingShields?: () => { id: string; name: string; hint: string }[] | null,
    ) =>
      mount(ChatDamageButtons, {
        props: { roll, blockingShields },
        global: { plugins: [makeUi()] },
      });
    const labels = (roll: Record<string, unknown>) =>
      buttons(roll)
        .findAll('button')
        .map((b) => b.text());
    expect(labels({ damage: { parts: [part(['damage'])] } })).toEqual([
      'Урон',
      'Половина',
      'Двойной',
      'Блок',
    ]);
    expect(labels({ damage: { parts: [part(['healing'])] } })).toEqual(['Лечение']);
    expect(labels({ damage: { parts: [part(['damage', 'healing'])] } })).toHaveLength(5);
    expect(labels({ damage: { parts: [part(['damage'])] }, splashOnly: true })).toEqual([
      'По площади',
      'Половина',
      'Двойной',
    ]);
    expect(labels({ damage: { parts: [part(['damage'], { persistent: true })] } })).not.toContain(
      'Блок',
    );

    const roll = { damage: { parts: [part(['damage'])] } };
    const one = buttons(roll, () => []);
    const block = one.get('[data-testid="chat-shield-block"]');
    await block.trigger('click');
    expect(block.attributes('aria-pressed')).toBe('true');
    await one.get('[data-testid="chat-apply-full"]').trigger('click');
    expect(one.emitted('apply')).toEqual([[{ multiplier: 1, adjust: false, shieldBlock: true }]]);
    expect(block.attributes('aria-pressed')).toBe('false');

    const two = buttons(roll, () => [
      { id: 'a', name: 'Стальной щит', hint: 'Твёрдость: 5' },
      { id: 'b', name: 'Баклер', hint: 'Твёрдость: 3' },
    ]);
    await two.get('[data-testid="chat-shield-block"]').trigger('click');
    await two.findAll('.option')[1]!.trigger('click');
    expect(two.find('[data-testid="chat-shields"]').exists()).toBe(false);
    await two.get('[data-testid="chat-apply-double"]').trigger('click');
    expect(two.emitted('apply')).toEqual([[{ multiplier: 2, adjust: false, shieldBlock: 'b' }]]);

    // Nobody is selected
    const none = buttons(roll, () => null);
    await none.get('[data-testid="chat-shield-block"]').trigger('click');
    expect(none.get('[data-testid="chat-shield-block"]').attributes('aria-pressed')).toBe('false');
  });

  it('a card says whom the check went against, what changed the result and what the players do not see', () => {
    const card = (roll: Record<string, unknown>, isGm: boolean) =>
      mount(ChatCheckResult, { props: { roll, isGm }, global: { plugins: [makeUi()] } });
    const roll = {
      kind: 'attack',
      total: 15,
      targetName: 'Гоблин',
      dc: 17,
      dcHidden: true,
      dcInfo: {
        label: 'КБ',
        preadjusted: 19,
        circumstances: [{ label: 'Взят в тиски', value: -2 }],
      },
      degreeOfSuccess: 'success',
      unadjustedDegree: 'failure',
      adjustedBy: 'Верная рука',
    };
    const lines = (seen: ReturnType<typeof card>) =>
      seen.findAll('.line').map((el) => el.text().replace(/\s+/g, ' '));
    const gm = card(roll, true);
    expect(lines(gm)).toEqual(['Цель: Гоблин (КБ 19 17)', 'Результат:ПромахПопаданиена -2']);
    expect(gm.get('strong.down').attributes('title')).toBe('Взят в тиски: -2');
    expect(gm.get('strong.success').attributes('title')).toBe('Верная рука');
    // The host leaves the DC out for the players
    const { dc: _dc, dcHidden: _hidden, dcInfo: _info, ...seen } = roll;
    expect(lines(card(seen, false))).toEqual(['Цель: Гоблин', 'Результат:ПромахПопадание']);
    const save = {
      kind: 'save',
      total: 12,
      dc: 20,
      degreeOfSuccess: 'failure',
      targetName: 'Лич',
      check: { card: {} },
    };
    expect(lines(card(save, true))).toEqual(['Источник: Лич (КС 20)', 'Результат:Провална -8']);
  });

  it('the feed follows new messages unless the reader has scrolled up', async () => {
    const chat = new ChatController({ diceEngine: new DiceEngine(new SeededRandomSource(1)) });
    const gm = { id: 'gm-1', name: 'Мастер', role: USER_ROLES.GM };
    const player = { id: 'player-1', name: 'Игрок', role: USER_ROLES.PLAYER };
    const post = (author: Parameters<typeof chat.postCard>[1]['author']) =>
      chat.postCard({ title: 'Карточка', content: '' }, { author });
    const wrapper = mount(ChatTab, {
      props: { messages: [post(gm)], rollMode: 'public', isGm: false, viewerId: player.id },
      global: { plugins: [makeUi()] },
    });
    // Every card is taller than half of the visible feed
    const feed = wrapper.find('.chat-feed').element as HTMLElement;
    const height = () => feed.querySelectorAll('.chat-card').length * 400;
    Object.defineProperty(feed, 'scrollHeight', { get: height });
    Object.defineProperty(feed, 'clientHeight', { value: 600 });
    const add = async (author: Parameters<typeof post>[0]) => {
      const messages = [...wrapper.props('messages'), post(author)];
      await wrapper.setProps({ messages });
      await wrapper.vm.$nextTick();
      await wrapper.find('.chat-feed').trigger('scroll');
    };

    await add(gm);
    await add(gm);
    expect(feed.scrollTop).toBe(1200);

    feed.scrollTop = 100;
    await wrapper.find('.chat-feed').trigger('scroll');
    await add(gm);
    expect(feed.scrollTop).toBe(100);
    await add(player);
    expect(feed.scrollTop).toBe(2000);
  });
});
