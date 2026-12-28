// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import {
  prepareCharacterData,
  type CharacterAttack,
  type CharacterDerivedData,
} from '../../actors/index.js';
import { PF2E_I18N_EN } from '../../constants/index.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { pf2eUiMessagesEn } from '../i18n/pf2eUiMessages.js';
import Pf2eAttackButtons from './Pf2eAttackButtons.vue';
import Pf2eStrikeRow from './Pf2eStrikeRow.vue';

function makeUi() {
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  return ui;
}

function sheetCtx(
  overrides: Partial<SheetContext<ActorDocument>> = {},
): SheetContext<ActorDocument> {
  return {
    documentType: 'Actor',
    getDocument: () => null,
    getRawDocument: () => null,
    revision: ref(0),
    isGm: true,
    permission: 3,
    editable: true,
    isLimited: false,
    isCompendiumPreview: false,
    locale: ref<'ru' | 'en'>('en'),
    imageUrl: (src: string) => src,
    getSystemSetting: () => undefined,
    updateDocument: () => undefined,
    addEmbeddedItem: () => undefined,
    updateEmbeddedItem: () => undefined,
    deleteEmbeddedItem: () => undefined,
    roll: () => undefined,
    postChatCard: () => undefined,
    openItemSheet: () => undefined,
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => undefined,
    openCompendium: () => undefined,
    getWorldActors: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: () => undefined,
    handleDrop: () => undefined,
    getExtraTabs: () => [],
    ...overrides,
  } as unknown as SheetContext<ActorDocument>;
}

function bombFixture(quantity: number): {
  actor: ActorDocument;
  attack: CharacterAttack;
} {
  const bomb = createPf2eItem('weapon', 'Alchemist Fire', {
    group: 'bomb',
    category: 'martial',
    carryType: 'held',
    handsHeld: 1,
    quantity,
    reload: '0',
    range: 20,
    traits: { value: ['alchemical', 'bomb', 'consumable', 'fire', 'thrown-20'], rarity: 'common' },
    damage: { dice: 1, die: 'd8', damageType: 'fire' },
  });
  const base = createPf2eActor('character', 'Hero', {}, [bomb]);
  const prepared = prepareCharacterData(base);
  const attack = (prepared.system.derived as CharacterDerivedData).attacks.find(
    (it) => it.itemId === bomb.id,
  );
  if (!attack) throw new Error('Bomb attack was not prepared');
  return { actor: prepared, attack };
}

describe('Pf2eAttackButtons action states', () => {
  it('blocks only attack rolls when the attack is disabled, keeping damage and critical damage usable', async () => {
    const wrapper = mount(Pf2eAttackButtons, {
      props: {
        attacks: ['+9', '+4'],
        damage: '1d8+4',
        critical: '2d8+8',
        testId: 'row',
        disabled: true,
      },
      global: { plugins: [makeUi()] },
    });
    for (const id of ['row-roll-1', 'row-roll-2']) {
      const button = wrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeDefined();
      expect(button.classes()).toContain('blocked');
    }
    for (const id of ['row-damage', 'row-critical']) {
      const button = wrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeUndefined();
      expect(button.classes()).not.toContain('blocked');
    }
    await wrapper.get('[data-testid="row-damage"]').trigger('click');
    await wrapper.get('[data-testid="row-critical"]').trigger('click');
    expect(wrapper.emitted('damage')).toEqual([
      [false, expect.anything()],
      [true, expect.anything()],
    ]);
    expect(wrapper.emitted('attack')).toBeUndefined();
  });

  it('blocks every action in a read-only preview', async () => {
    const wrapper = mount(Pf2eAttackButtons, {
      props: {
        attacks: ['+9', '+4'],
        damage: '1d8+4',
        critical: '2d8+8',
        testId: 'preview',
        readonly: true,
      },
      global: { plugins: [makeUi()] },
    });
    for (const id of ['preview-roll-1', 'preview-roll-2', 'preview-damage', 'preview-critical']) {
      const button = wrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeDefined();
      expect(button.classes()).toContain('blocked');
    }
  });

  it('keeps an ordinary weapon fully usable', async () => {
    const wrapper = mount(Pf2eAttackButtons, {
      props: {
        attacks: ['+9', '+4'],
        damage: '1d8+4',
        critical: '2d8+8',
        testId: 'normal',
      },
      global: { plugins: [makeUi()] },
    });
    for (const id of ['normal-roll-1', 'normal-roll-2', 'normal-damage', 'normal-critical']) {
      const button = wrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeUndefined();
      expect(button.classes()).not.toContain('blocked');
    }
    await wrapper.get('[data-testid="normal-roll-1"]').trigger('click');
    expect(wrapper.emitted('attack')?.[0]?.[0]).toBe(0);
  });
});

describe('Pf2eStrikeRow spent weapon and preview states', () => {
  it('keeps damage and critical damage available after the last bomb was spent', () => {
    const { actor, attack } = bombFixture(1);
    // The stored bomb is spent while the prepared attack row is still shown.
    const item = actor.items.find((it) => it.id === attack.itemId)!;
    item.system.quantity = 0;
    const wrapper = mount(Pf2eStrikeRow, {
      props: { ctx: sheetCtx(), actor, attack, locale: 'en' },
      global: { plugins: [makeUi()] },
    });
    const roll = wrapper.get('[data-testid="pf2e-strike-roll-1"]');
    expect(roll.attributes('disabled')).toBeDefined();
    expect(roll.classes()).toContain('blocked');
    for (const id of ['pf2e-strike-damage', 'pf2e-strike-critical']) {
      const button = wrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeUndefined();
      expect(button.classes()).not.toContain('blocked');
    }
  });

  it('blocks every strike action in a read-only compendium preview', () => {
    const { actor, attack } = bombFixture(1);
    const wrapper = mount(Pf2eStrikeRow, {
      props: {
        ctx: sheetCtx({ isCompendiumPreview: true, editable: false }),
        actor,
        attack,
        locale: 'en',
      },
      global: { plugins: [makeUi()] },
    });
    for (const id of [
      'pf2e-strike-roll-1',
      'pf2e-strike-roll-2',
      'pf2e-strike-roll-3',
      'pf2e-strike-damage',
      'pf2e-strike-critical',
    ]) {
      const button = wrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeDefined();
      expect(button.classes()).toContain('blocked');
    }
  });

  it('keeps the ordinary prepared bomb usable while it has charges', () => {
    const { actor, attack } = bombFixture(1);
    const rollSpy = vi.fn();
    const wrapper = mount(Pf2eStrikeRow, {
      props: { ctx: sheetCtx({ roll: rollSpy }), actor, attack, locale: 'en' },
      global: { plugins: [makeUi()] },
    });
    for (const id of ['pf2e-strike-roll-1', 'pf2e-strike-damage', 'pf2e-strike-critical']) {
      const button = wrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeUndefined();
      expect(button.classes()).not.toContain('blocked');
    }
  });

  it('draws a worn alchemical bomb and keeps damage after it was spent and prepared again', () => {
    const bomb = createPf2eItem('weapon', "Alchemist's Fire", {
      group: 'bomb',
      baseItem: 'alchemical-bomb',
      category: 'martial',
      carryType: 'worn',
      quantity: 1,
      reload: '-',
      range: 20,
      traits: { value: ['alchemical', 'bomb', 'consumable', 'fire', 'splash'], rarity: 'common' },
      damage: { dice: 1, die: 'd8', damageType: 'fire' },
    });
    const first = prepareCharacterData(createPf2eActor('character', 'Hero', {}, [bomb]));
    const initialAttack = (first.system.derived as CharacterDerivedData).attacks.find(
      (it) => it.itemId === bomb.id,
    );
    expect(initialAttack).toMatchObject({ ready: true });
    expect(initialAttack?.strike).not.toBeNull();
    const initialWrapper = mount(Pf2eStrikeRow, {
      props: { ctx: sheetCtx(), actor: first, attack: initialAttack!, locale: 'en' },
      global: { plugins: [makeUi()] },
    });
    expect(
      initialWrapper.get('[data-testid="pf2e-strike-roll-1"]').attributes('disabled'),
    ).toBeUndefined();
    initialWrapper.unmount();

    const stored = first.items.find((it) => it.id === bomb.id)!;
    const spentActor = prepareCharacterData({
      ...first,
      items: first.items.map((it) =>
        it.id === bomb.id ? { ...it, system: { ...it.system, quantity: 0 } } : it,
      ),
    });
    expect(stored.system.quantity).toBe(1);
    const spentAttack = (spentActor.system.derived as CharacterDerivedData).attacks.find(
      (it) => it.itemId === bomb.id,
    );
    expect(spentAttack).toMatchObject({ ready: false });
    expect(spentAttack?.strike).not.toBeNull();
    const spentWrapper = mount(Pf2eStrikeRow, {
      props: { ctx: sheetCtx(), actor: spentActor, attack: spentAttack!, locale: 'en' },
      global: { plugins: [makeUi()] },
    });
    const roll = spentWrapper.get('[data-testid="pf2e-strike-roll-1"]');
    expect(roll.attributes('disabled')).toBeDefined();
    expect(roll.classes()).toContain('blocked');
    for (const id of ['pf2e-strike-damage', 'pf2e-strike-critical']) {
      const button = spentWrapper.get(`[data-testid="${id}"]`);
      expect(button.attributes('disabled')).toBeUndefined();
      expect(button.classes()).not.toContain('blocked');
    }
    spentWrapper.unmount();
  });
});
