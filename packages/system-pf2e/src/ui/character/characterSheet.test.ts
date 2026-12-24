// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import {
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
  type ChatCardTemplateMeta,
  type ItemDocument,
} from '@delve/shared';
import type {
  CompendiumBrowserFilter,
  SheetChatCardRequest,
  SheetContext,
  SheetRollRequest,
} from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { PF2E_I18N_EN, PF2E_I18N_RU } from '../../constants/index.js';
import { prepareCharacterData, type CharacterDerivedData } from '../../actors/index.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../i18n/pf2eUiMessages.js';
import Pf2eCharacterSheet from '../Pf2eCharacterSheet.vue';
import {
  buildFeatSlotGroups,
  calculateCraftBatch,
  computeAbcAttributes,
  type AttributeBoostMatrix,
} from './characterSheetData.js';

function makeUi(locale: 'ru' | 'en' = 'en') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', PF2E_I18N_RU);
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

function fullHeroActor(): ActorDocument {
  const backpack = createDocument('Item', {
    name: 'Backpack',
    type: 'backpack',
    system: {
      slug: 'backpack',
      carryType: 'worn',
      bulkCapacity: 4,
      bulkReduction: 2,
    },
  });
  return createDocument('Actor', {
    name: 'Valeros of Andoran',
    type: 'character',
    gmNotes: 'Secret GM plot hook',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: { p1: OWNERSHIP_LEVELS.OWNER } },
    items: [
      createDocument('Item', {
        name: 'Human',
        type: 'ancestry',
        system: { slug: 'human', hp: 8, speed: 25 },
      }),
      createDocument('Item', {
        name: 'Fighter',
        type: 'class',
        system: { slug: 'fighter', hp: 10 },
      }),
      createDocument('Item', {
        name: 'Bastard Sword',
        type: 'weapon',
        system: {
          slug: 'bastard-sword',
          category: 'martial',
          group: 'sword',
          carryType: 'held',
          damage: { dice: 1, die: 'd8', damageType: 'slashing', bonus: 0, splash: 0 },
          traits: { value: ['two-hand-d12', 'versatile-p'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: 'Steel Shield',
        type: 'shield',
        system: {
          slug: 'steel-shield',
          carryType: 'held',
          equipped: true,
          acBonus: 2,
          hardness: 5,
          hp: { value: 20, max: 20 },
          brokenThreshold: 10,
          raised: false,
        },
      }),
      backpack,
      createDocument('Item', {
        name: 'Minor Healing Potion',
        type: 'consumable',
        system: {
          slug: 'minor-healing-potion',
          category: 'potion',
          carryType: 'stowed',
          containerId: backpack.id,
          quantity: 2,
          uses: { value: 1, max: 1, autoDestroy: true },
          description: 'Restores 1d8 HP.',
        },
      }),
      createDocument('Item', {
        name: 'Arcane Prepared',
        type: 'spellcastingEntry',
        system: {
          tradition: 'arcane',
          preparedType: 'prepared',
          attribute: 'int',
          proficiencyRank: 1,
          slots: {
            '3': { value: 2, max: 2, preparedIds: [] },
            '4': { value: 1, max: 1, preparedIds: [] },
          },
        },
      }),
      createDocument('Item', {
        name: 'Fireball',
        type: 'spell',
        system: {
          slug: 'fireball',
          rank: 3,
          time: '2',
          defenseSave: 'reflex',
          area: { type: 'burst', value: 20 },
          damage: { 0: { formula: '6d6', type: 'fire' } },
          heightening: { type: 'interval', interval: 1, damage: { 0: '2d6' } },
          traits: { value: ['concentrate', 'fire', 'manipulate'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: 'Shield Block',
        type: 'feat',
        system: {
          slug: 'shield-block',
          category: 'general',
          level: 1,
          actionType: 'reaction',
        },
      }),
      createDocument('Item', {
        name: 'Bless Aura',
        type: 'effect',
        system: {
          slug: 'bless',
          duration: { value: 10, unit: 'rounds', expiry: 'turn-start', sustained: false },
        },
      }),
      createDocument('Item', {
        name: 'Giant Centipede Venom',
        type: 'affliction',
        system: {
          slug: 'giant-centipede-venom',
          category: 'poison',
          saveType: 'fortitude',
          saveDC: 17,
          stage: 1,
          stages: [
            { stage: 1, duration: '1 round', damage: '1d6', description: '1d6 poison' },
            { stage: 2, duration: '1 round', damage: '1d8', description: '1d8 poison + flat-footed' },
          ],
        },
      }),
    ],
    system: {
      details: {
        level: 5,
        xp: { value: 250, max: 1000 },
        keyAttribute: 'str',
        ancestryHp: 8,
        classHp: 10,
        languages: ['Common'],
        biography: '<p>Veteran adventurer.</p>',
      },
      abilities: { str: 4, dex: 2, con: 2, int: 1, wis: 1, cha: 0 },
      attributes: {
        hp: { value: 60, temp: 0, flatBonus: 0 },
        heroPoints: { value: 2, max: 3 },
        focusPoints: { value: 0, max: 2 },
        initiativeStatistic: 'perception',
      },
      coins: { pp: 0, gp: 5, sp: 15, cp: 30 },
      proficiencies: {
        perception: 2,
        classDC: 2,
        saves: { fortitude: 2, reflex: 2, will: 1 },
        attacks: { unarmed: 2, simple: 2, martial: 2, advanced: 1 },
        defenses: { unarmored: 1, light: 1, medium: 2, heavy: 2 },
        skills: { athletics: 2, crafting: 2, intimidation: 1 },
        custom: [],
      },
    },
  });
}

function makeHostCtx(
  initial: ActorDocument,
  opts: { isGm?: boolean; editable?: boolean; settings?: Record<string, unknown> } = {},
) {
  let doc = initial;
  const revision = ref(0);
  const rolls: SheetRollRequest[] = [];
  const cards: SheetChatCardRequest[] = [];
  const compendiumCalls: Array<CompendiumBrowserFilter | undefined> = [];
  const templatesPlaced: ChatCardTemplateMeta[] = [];

  const ctx: SheetContext<ActorDocument> = {
    documentType: 'Actor',
    getDocument: () => doc,
    getRawDocument: () => doc,
    revision,
    isGm: opts.isGm ?? true,
    permission: OWNERSHIP_LEVELS.OWNER,
    editable: opts.editable ?? true,
    isLimited: false,
    locale: ref<'ru' | 'en'>('en'),
    updateDocument: (patch) => {
      doc = { ...doc, ...patch };
      revision.value += 1;
    },
    addEmbeddedItem: (item) => {
      doc = { ...doc, items: [...doc.items, item] };
      revision.value += 1;
    },
    updateEmbeddedItem: (itemId, patch) => {
      doc = {
        ...doc,
        items: doc.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
      };
      revision.value += 1;
    },
    deleteEmbeddedItem: (itemId) => {
      doc = { ...doc, items: doc.items.filter((it) => it.id !== itemId) };
      revision.value += 1;
    },
    roll: (req) => rolls.push(req),
    postChatCard: (req) => cards.push(req),
    openItemSheet: () => undefined,
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => undefined,
    openCompendium: (filter) => compendiumCalls.push(filter),
    getSystemSetting: <T = unknown>(key: string) => opts.settings?.[key] as T | undefined,
    placeTemplate: (tpl) => templatesPlaced.push(tpl),
    getWorldActors: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: () => undefined,
    handleDrop: () => undefined,
    getExtraTabs: () => [],
  };
  return { ctx, getDoc: () => doc, rolls, cards, compendiumCalls, templatesPlaced };
}

describe('Phase 28: PF2e Character Sheet Domain Helpers', () => {
  it('computes Remaster ABC boosts, partial boosts above +4, voluntary flaws and gradual boosts', () => {
    const matrix: AttributeBoostMatrix = {
      ancestry: ['str', 'con'],
      ancestryFlaws: ['cha'],
      background: ['str', 'dex'],
      class: 'str',
      free1: ['str', 'con', 'dex', 'wis'],
      level5: ['str', 'con', 'dex', 'wis'],
      level10: ['str', 'con', 'dex', 'wis'],
      level15: [],
      level20: [],
      voluntaryFlaws: ['int', 'cha'],
      voluntaryBoost: 'wis',
      manualMode: false,
    };

    // Level 1: STR +4, DEX +2, CON +2, INT -1, WIS +2 (free + voluntary), CHA -2
    const lv1 = computeAbcAttributes(matrix, 1);
    expect(lv1.modifiers).toEqual({ str: 4, dex: 2, con: 2, int: -1, wis: 2, cha: -2 });
    expect(lv1.partials.str).toBe(false);

    // Level 5: STR gets 5th boost -> partial boost at +4!
    const lv5 = computeAbcAttributes(matrix, 5);
    expect(lv5.modifiers.str).toBe(4);
    expect(lv5.partials.str).toBe(true);
    expect(lv5.modifiers.con).toBe(3);

    // Level 10: STR gets 6th boost -> completes partial into +5!
    const lv10 = computeAbcAttributes(matrix, 10);
    expect(lv10.modifiers.str).toBe(5);
    expect(lv10.partials.str).toBe(false);

    // Gradual Ability Boosts at Level 2 unlocks 1 boost from level5 row
    const lv2Grad = computeAbcAttributes(matrix, 2, { gradualAbilityBoosts: true });
    expect(lv2Grad.partials.str).toBe(true);
    expect(lv2Grad.modifiers.con).toBe(2);
  });

  it('builds structured Feat Slot Grid with Free Archetype, Rogue skill feats and Compendium deep-links', () => {
    const feats: ItemDocument[] = [
      createDocument('Item', {
        name: 'Natural Ambition',
        type: 'feat',
        system: { category: 'ancestry', level: 1 },
      }),
      createDocument('Item', {
        name: 'Sudden Charge',
        type: 'feat',
        system: { category: 'class', level: 1 },
      }),
    ];

    const groups = buildFeatSlotGroups(feats, {
      level: 5,
      classSlug: 'rogue',
      ancestrySlug: 'human',
      freeArchetype: true,
      ancestryParagon: true,
      dualClass: false,
    });

    const anc = groups.find((g) => g.id === 'ancestry')!;
    const cls = groups.find((g) => g.id === 'class')!;
    const fa = groups.find((g) => g.id === 'archetype')!;
    const skill = groups.find((g) => g.id === 'skill')!;
    const gen = groups.find((g) => g.id === 'general')!;

    // Ancestry Paragon at lv 5 -> slots at 1, 1, 3, 5
    expect(anc.slots.map((s) => s.level)).toEqual([1, 1, 3, 5]);
    expect(anc.slots[0]!.feat?.name).toBe('Natural Ambition');
    expect(anc.slots[1]!.feat).toBeNull();
    expect(anc.slots[1]!.browseFilter).toEqual({
      tab: 'feats',
      filters: { featCategory: 'ancestry', maxLevel: 1, traits: ['human'] },
    });

    expect(cls.slots.map((s) => s.level)).toEqual([1, 2, 4]);
    expect(cls.slots[0]!.feat?.name).toBe('Sudden Charge');

    // Free Archetype at lv 5 -> lv 2, 4
    expect(fa.slots.map((s) => s.level)).toEqual([2, 4]);

    // Rogue gets skill feats at EVERY level 1..5
    expect(skill.slots.map((s) => s.level)).toEqual([1, 2, 3, 4, 5]);
    expect(gen.slots.map((s) => s.level)).toEqual([3]);
  });

  it('calculates PF2e Remaster crafting DC, materials, setup days and daily discount', () => {
    const est = calculateCraftBatch({
      itemLevel: 5,
      unitPriceCp: 16000, // 160 gp
      batchSize: 1,
      hasFormula: true,
      characterLevel: 5,
      craftingRank: 2, // Expert
    });
    expect(est.dc).toBe(20);
    expect(est.materialsCp).toBe(8000);
    expect(est.setupDays).toBe(1);
    expect(est.dailyDiscountCp).toBe(100); // 1 gp/day at lv 5 Expert
    expect(est.daysForFreeRemainder).toBe(80);

    const noFormula = calculateCraftBatch({
      itemLevel: 1,
      unitPriceCp: 400,
      batchSize: 4,
      hasFormula: false,
      characterLevel: 1,
      craftingRank: 1,
    });
    expect(noFormula.setupDays).toBe(2);
    expect(noFormula.materialsCp).toBe(800);
  });

  it('applies per-weapon modes (Two-Hand die swap, Versatile damage type, Thrown DEX) during preparation', () => {
    const actor = fullHeroActor();
    const sword = actor.items.find((i) => i.name === 'Bastard Sword')!;
    const dagger = createDocument('Item', {
      name: 'Dagger',
      type: 'weapon',
      system: {
        slug: 'dagger',
        category: 'simple',
        group: 'knife',
        carryType: 'held',
        damage: { dice: 1, die: 'd4', damageType: 'piercing', bonus: 0, splash: 0 },
        traits: { value: ['agile', 'finesse', 'thrown-10'], rarity: 'common' },
      },
    });
    actor.items.push(dagger);
    (actor.system as Record<string, unknown>)['weaponModes'] = {
      [sword.id]: { twoHand: true, versatile: 'piercing', modular: null, thrown: false, ammo: null, loaded: true },
      [dagger.id]: { twoHand: false, versatile: null, modular: null, thrown: true, ammo: null, loaded: true },
    };

    const prep = prepareCharacterData(actor);
    const derived = prep.system['derived'] as CharacterDerivedData;
    const swordStrike = derived.strikes.find((s) => s.itemId === sword.id)!;
    const daggerStrike = derived.strikes.find((s) => s.itemId === dagger.id)!;
    const thrownDagger = daggerStrike.altUsages![0]!;

    expect(swordStrike.usingTwoHand).toBe(true);
    expect(swordStrike.damage.formula).toContain('1d12');
    expect(swordStrike.damage.damageType).toBe('piercing');
    expect(daggerStrike).toMatchObject({ usingThrown: false, isRanged: false });
    expect(thrownDagger).toMatchObject({ usingThrown: true, isRanged: true, range: 10 });
    expect(thrownDagger.attackAttribute).toBe('dex');
    expect(thrownDagger.traits).toContain('thrown');
  });
});

describe('Phase 28: Full 9-Tab PF2e Character Sheet Integration', () => {
  async function clickTab(wrapper: ReturnType<typeof mount>, textMatch: string) {
    const tab = wrapper.findAll('[role="tab"]').find((b) => b.text().includes(textMatch));
    expect(tab, `Tab matching "${textMatch}" should exist`).toBeTruthy();
    await tab!.trigger('click');
    await flushPromises();
  }

  it('renders all 9 tabs and handles Header XP, HP delta, Shield, Dying/Heroic Recovery and Summary', async () => {
    const { ctx, getDoc, cards } = makeHostCtx(fullHeroActor());
    const wrapper = mount(Pf2eCharacterSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();

    // Verify all 9 canonical Foundry PF2e tabs are present
    expect(wrapper.findAll('[role="tab"]').length).toBe(9);

    // +XP delta
    await wrapper.get('[data-testid="pf2e-xp-add-toggle"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-xp-delta-input"]').setValue('150');
    await wrapper.get('[data-testid="pf2e-xp-delta-apply"]').trigger('click');
    expect((getDoc().system['details'] as { xp: { value: number } }).xp.value).toBe(400);

    // HP delta (-12)
    const hpInput = wrapper.get('[data-testid="pf2e-hp-input"]');
    await hpInput.setValue('-12');
    await hpInput.trigger('change');
    expect((getDoc().system['attributes'] as { hp: { value: number } }).hp.value).toBe(48);

    // Raise Shield
    await wrapper.get('[data-testid="pf2e-shield-toggle"]').trigger('click');
    const shield = getDoc().items.find((i) => i.type === 'shield')!;
    expect(shield.system['raised']).toBe(true);

    // Dying + -> Heroic Recovery clears Dying & spends Hero Points
    await wrapper.get('[data-testid="pf2e-dying-plus"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="pf2e-recovery-check-btn"]').exists()).toBe(true);
    await wrapper.get('[data-testid="pf2e-heroic-recovery-btn"]').trigger('click');
    expect((getDoc().system['conditions'] as Record<string, unknown>)['dying']).toBeUndefined();
    expect((getDoc().system['attributes'] as { heroPoints: { value: number } }).heroPoints.value).toBe(0);

    // Send Summary to Chat
    const beforeCards = cards.length;
    await wrapper.get('[data-testid="pf2e-summary-chat-btn"]').trigger('click');
    expect(cards.length).toBe(beforeCards + 1);
    expect(cards.at(-1)!.title).toBe('Valeros of Andoran');

    wrapper.unmount();
  });

  it('exercises Character ABC Builder, Actions 2H/Basic Actions, Inventory Coins/Consumable, Spells Heighten/Template', async () => {
    const { ctx, getDoc, rolls, cards, templatesPlaced } = makeHostCtx(fullHeroActor());
    const wrapper = mount(Pf2eCharacterSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();

    // Actions tab (default): toggle 2H and roll Demoralize basic skill action
    await wrapper.get('[data-testid="pf2e-toggle-2h"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('1d12');
    await wrapper.get('[data-testid="pf2e-basic-action-demoralize"] .pf2e-roll-btn').trigger('click');
    expect(rolls.at(-1)!.label).toContain('Demoralize');

    // Tab 1: Character -> ABC Attribute Builder modal
    await clickTab(wrapper, 'Character');
    await wrapper.get('[data-testid="pf2e-open-abc-btn"]').trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="abc-ancestry-str"]').trigger('click');
    await wrapper.get('[data-testid="abc-class-str"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-abc-apply"]').trigger('click');
    await flushPromises();
    expect((getDoc().system['abilities'] as { str: number }).str).toBe(2);

    // Tab 3: Inventory -> Exchange coins & Use Consumable inside Backpack
    await clickTab(wrapper, 'Inventory');
    await wrapper.get('[data-testid="pf2e-coins-exchange-btn"]').trigger('click');
    const coins = getDoc().system['coins'] as { gp: number; sp: number; cp: number };
    expect(coins).toEqual({ pp: 0, gp: 6, sp: 8, cp: 0 });
    // Use Minor Healing Potion stored inside Backpack
    const prevCards = cards.length;
    await wrapper.get('[data-testid="pf2e-use-consumable-btn"]').trigger('click');
    expect(cards.length).toBe(prevCards + 1);
    const pot = getDoc().items.find((i) => i.name === 'Minor Healing Potion')!;
    expect(pot.system['quantity']).toBe(1);

    // Tab 4: Spells -> Prepare Spells, Heighten Fireball (3->4 => 8d6), Place Template
    await clickTab(wrapper, 'Spells');
    await wrapper.get('[data-testid="pf2e-prepare-spells-toggle"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="pf2e-prepared-panel"]').exists()).toBe(true);
    // Place template on canvas
    await wrapper.get('[data-testid="pf2e-spell-template-btn"]').trigger('click');
    expect(templatesPlaced).toHaveLength(1);
    expect(templatesPlaced[0]!.t).toBe('circle');
    expect(templatesPlaced[0]!.distance).toBe(20);
    // Heighten Fireball to rank 4 & cast -> 8d6 damage
    const heightenCombo = wrapper.get('[data-testid="pf2e-spell-heighten-select"] [role="combobox"]');
    await heightenCombo.trigger('click');
    await flushPromises();
    const r4Opt = wrapper
      .findAll('[role="option"]')
      .find((o) => o.text().trim() === 'R4');
    expect(r4Opt).toBeTruthy();
    await r4Opt!.trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-cast-spell-btn"]').trigger('click');
    expect(cards.at(-1)!.damageFormula).toBe('{8d6[fire]}');

    wrapper.unmount();
  });

  it('exercises Crafting, Proficiencies, Feats Compendium deep-links, Effects/Afflictions and Biography', async () => {
    const { ctx, getDoc, rolls, compendiumCalls } = makeHostCtx(fullHeroActor(), {
      isGm: true,
      settings: { freeArchetype: true },
    });
    const wrapper = mount(Pf2eCharacterSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();

    // Tab 5: Crafting -> Add Formula, load into calc, Roll Crafting
    await clickTab(wrapper, 'Crafting');
    await wrapper.get('[data-testid="pf2e-formula-name-input"] input').setValue('Alchemist Fire');
    await wrapper.get('[data-testid="pf2e-add-formula-btn"]').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('[data-testid="pf2e-formula-row"]')).toHaveLength(1);
    await wrapper.get('[data-testid="pf2e-use-formula-btn"]').trigger('click');
    await wrapper.get('[data-testid="pf2e-roll-crafting-btn"]').trigger('click');
    expect(rolls.at(-1)!.label).toContain('Alchemist Fire');

    // Tab 6: Proficiencies -> cycle Athletics rank & add Lore
    await clickTab(wrapper, 'Proficiencies');
    await wrapper.get('[data-testid="pf2e-skill-rank-athletics"]').trigger('click');
    expect(
      (getDoc().system['proficiencies'] as { skills: { athletics: number } }).skills.athletics,
    ).toBe(3);
    await wrapper.get('[data-testid="pf2e-add-lore-input"] input').setValue('Warfare Lore');
    await wrapper.get('[data-testid="pf2e-add-lore-btn"]').trigger('click');
    await flushPromises();
    expect(getDoc().items.some((i) => i.type === 'lore' && i.name === 'Warfare Lore')).toBe(true);

    // Tab 7: Feats -> Free Archetype group visible & empty slot magnifying glass opens filtered browser
    await clickTab(wrapper, 'Feats');
    expect(wrapper.find('[data-testid="pf2e-feat-group-archetype"]').exists()).toBe(true);
    await wrapper.get('[data-testid="pf2e-feat-slot-browse-archetype-2"]').trigger('click');
    expect(compendiumCalls.at(-1)).toEqual({
      tab: 'feats',
      filters: { featCategory: 'archetype', maxLevel: 2, traits: ['archetype'] },
    });

    // Tab 8: Effects -> Add Condition, Sustained toggle, Roll Affliction Save
    await clickTab(wrapper, 'Effects');
    await wrapper.get('[data-testid="pf2e-add-condition-btn"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="pf2e-cond-frightened"]').exists()).toBe(true);
    await wrapper.get('[data-testid="pf2e-affliction-save-btn"]').trigger('click');
    expect(rolls.at(-1)).toMatchObject({
      label: expect.stringContaining('Giant Centipede Venom'),
      kind: 'save',
      check: { action: 'affliction-save' },
    });

    // Tab 9: Biography -> GM Secret Notes visible for GM
    await clickTab(wrapper, 'Biography');
    expect(wrapper.find('[data-testid="pf2e-gm-notes-card"]').exists()).toBe(true);

    wrapper.unmount();
  });
});
