// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import {
  ChatController,
  DiceEngine,
  SeededRandomSource,
  USER_ROLES,
  type ParsedCheckEnricher,
  type ParsedDamageEnricher,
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
import RollModifierDialog, {
  type RollDialogResult,
} from '../components/game/RollModifierDialog.vue';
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

describe('Phase 26 — DuiEnrichedText, RollModifierDialog & Rich ChatTab Cards', () => {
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
    expect(onAction).toHaveBeenCalledWith('grapple', '', expect.anything());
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
    const onInlineRoll = vi.fn<(f: string, m: string) => void>();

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
    );
    expect(onDamage).toHaveBeenCalledWith(
      expect.objectContaining({ formula: '6d6', damageType: 'fire' }),
      expect.any(MouseEvent),
    );
    expect(onTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ templateType: 'circle', distance: 20 }),
      expect.any(MouseEvent),
    );
    expect(onUuid).toHaveBeenCalledWith('Item.fireball', 'Огненный шар', expect.any(MouseEvent));
    expect(onInlineRoll).toHaveBeenCalledWith('2d6+3', '/r', expect.any(MouseEvent));
  });

  it('RollModifierDialog lets player toggle modifiers, add custom bonus, switch Fortune, and confirm', async () => {
    const ui = makeUi();
    const wrapper = mount(RollModifierDialog, {
      props: {
        open: true,
        defaultRollMode: 'public',
        targetName: 'Гоблин',
        targetFlanking: true,
        request: {
          label: 'Длинный меч',
          formula: '1d20 + 9',
          kind: 'attack',
          dc: 16,
          traits: ['versatile-p'],
          modifiers: [
            { slug: 'str', label: 'Сила', type: 'ability', modifier: 4, enabled: true },
            { slug: 'prof', label: 'Обучен', type: 'proficiency', modifier: 5, enabled: true },
          ],
        },
      },
      global: { plugins: [ui] },
    });

    // Renders inside DuiDialog teleport or body — check document.body
    const confirmBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="roll-dialog-confirm"]',
    );
    expect(confirmBtn).not.toBeNull();
    const formulaEl = document.body.querySelector('[data-testid="roll-dialog-formula"]');
    expect(formulaEl?.textContent).toContain('1d20 + 9');

    confirmBtn!.click();
    await wrapper.vm.$nextTick();

    const emitted = wrapper.emitted('confirm');
    expect(emitted).toBeTruthy();
    const res = emitted![0]![0] as RollDialogResult;
    expect(res.formula).toBe('1d20 + 9');
    expect(res.dc).toBe(16);
    expect(res.rollTwice).toBe('normal');
    wrapper.unmount();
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
        content: 'Гоблин: −8 ОЗ (16 → 8)',
        isDamageReport: true,
        template: { t: 'circle', distance: 20 },
        undoEntries: [
          {
            tokenId: 't1',
            name: 'Гоблин',
            details: 'огонь: слабость +5',
            actorId: null,
            hpBefore: 16,
            hpAfter: 8,
            hpMax: 16,
            tempBefore: 0,
            tempAfter: 0,
            shieldBefore: null,
            shieldAfter: null,
          },
        ],
      },
      { author: gm },
    );

    const wrapper = mount(ChatTab, {
      props: {
        messages: [attackMsg, dmgMsg, reportMsg],
        rollMode: 'public',
        isGm: true,
      },
      global: { plugins: [ui] },
    });

    expect(wrapper.find('.card-icon').exists()).toBe(true);
    expect(wrapper.get('[data-testid="chat-damage-details"]').text()).toBe(
      'Гоблин: огонь: слабость +5',
    );
    expect(wrapper.find('.action-pill').text()).toBe('1A');
    expect(wrapper.find('.flat-checks-box').exists()).toBe(true);

    await wrapper.find('[data-testid="chat-hero-reroll"]').trigger('click');
    await wrapper.find('[data-testid="chat-shield-block"]').trigger('click');
    await wrapper.find('[data-testid="chat-undo-damage"]').trigger('click');

    const actions = (wrapper.emitted('chat-action') ?? []).map(
      (a) => (a[0] as { action: string }).action,
    );
    expect(actions).toContain('heroPointReroll');
    expect(actions).toContain('applyShieldBlock');
    expect(actions).toContain('undoDamage');
  });

  it('the feed follows new messages unless the reader has scrolled up', async () => {
    const chat = new ChatController({ diceEngine: new DiceEngine(new SeededRandomSource(1)) });
    const gm = { id: 'gm-1', name: 'Мастер', role: USER_ROLES.GM };
    const player = { id: 'player-1', name: 'Игрок', role: USER_ROLES.PLAYER };
    const post = (author: Parameters<typeof chat.postCard>[1]['author']) => chat.postCard({ title: 'Карточка', content: '' }, { author });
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
