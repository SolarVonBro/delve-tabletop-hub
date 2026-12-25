// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import {
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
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
import { PF2E_ITEM_TYPES, createPf2eItem } from '../../schemas/index.js';
import { PF2E_RULE_KEY_DESCRIPTORS } from '../../rules/elements/index.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../i18n/pf2eUiMessages.js';
import Pf2eNpcSheet from '../Pf2eNpcSheet.vue';
import Pf2eItemSheet from '../Pf2eItemSheet.vue';
import Pf2eHazardSheet from '../Pf2eHazardSheet.vue';
import Pf2eLootSheet from '../Pf2eLootSheet.vue';
import Pf2eVehicleSheet from '../Pf2eVehicleSheet.vue';
import Pf2eFamiliarSheet from '../Pf2eFamiliarSheet.vue';
import Pf2ePartySheet from '../Pf2ePartySheet.vue';
import {
  buildDefaultVisualRuleForm,
  computeNpcRecallKnowledge,
  ruleJsonToVisualForm,
  searchTraitSuggestions,
  visualFormToRuleJson,
} from './sheetDomainHelpers.js';

function makeUi(locale: 'ru' | 'en' = 'en') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', PF2E_I18N_RU);
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

function makeCtx<T extends ActorDocument | ItemDocument>(
  initial: T,
  opts: {
    documentType: 'Actor' | 'Item';
    worldActors?: ActorDocument[];
    isGm?: boolean;
    editable?: boolean;
  },
) {
  let doc = initial;
  const world = opts.worldActors ? [...opts.worldActors] : [];
  const revision = ref(0);
  const rolls: SheetRollRequest[] = [];
  const cards: SheetChatCardRequest[] = [];
  const spawnedActorIds: string[] = [];
  const openedActorIds: string[] = [];
  const compendiumCalls: Array<CompendiumBrowserFilter | undefined> = [];

  const ctx: SheetContext<T> = {
    documentType: opts.documentType,
    getDocument: () => doc,
    getRawDocument: () => doc,
    revision,
    isGm: opts.isGm ?? true,
    permission: OWNERSHIP_LEVELS.OWNER,
    editable: opts.editable ?? true,
    isLimited: false,
    locale: ref<'ru' | 'en'>('en'),
    updateDocument: (patch) => {
      doc = { ...doc, ...patch } as T;
      revision.value += 1;
    },
    addEmbeddedItem: (item) => {
      const a = doc as ActorDocument;
      doc = { ...a, items: [...a.items, item] } as T;
      revision.value += 1;
    },
    updateEmbeddedItem: (itemId, patch) => {
      const a = doc as ActorDocument;
      doc = {
        ...a,
        items: a.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
      } as T;
      revision.value += 1;
    },
    deleteEmbeddedItem: (itemId) => {
      const a = doc as ActorDocument;
      doc = { ...a, items: a.items.filter((it) => it.id !== itemId) } as T;
      revision.value += 1;
    },
    roll: (req) => rolls.push(req),
    postChatCard: (req) => cards.push(req),
    openItemSheet: () => undefined,
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => undefined,
    openCompendium: (filter) => compendiumCalls.push(filter),
    spawnActorToken: (id) => spawnedActorIds.push(id),
    openActorSheet: (id) => openedActorIds.push(id),
    getWorldActors: () => world,
    updateWorldActor: (id, patch) => {
      const idx = world.findIndex((a) => a.id === id);
      if (idx >= 0) world[idx] = { ...world[idx]!, ...patch };
      revision.value += 1;
    },
    getWorldUsers: () => [],
    assignCharacterToUser: () => undefined,
    handleDrop: () => undefined,
    getExtraTabs: () => [],
  };

  return {
    ctx,
    getDoc: () => doc,
    world,
    rolls,
    cards,
    spawnedActorIds,
    openedActorIds,
    compendiumCalls,
  };
}

describe('Phase 29: Domain Helpers (Recall Knowledge, Trait Autocomplete, Visual Rule Builder)', () => {
  it('detects Recall Knowledge skills & Standard/Unspecific/Specific Lore DCs from creature traits and rarity', () => {
    const dragon = computeNpcRecallKnowledge({
      level: 10,
      rarity: 'uncommon',
      traits: ['dragon', 'fire'],
    });
    expect(dragon.skills.map((s) => s.slug)).toEqual(['arcana']);
    // Lv 10 DC = 27 + Uncommon (+2) = 29; Unspecific = 27; Specific = 24
    expect(dragon.standardDc).toBe(29);
    expect(dragon.unspecificLoreDc).toBe(27);
    expect(dragon.specificLoreDc).toBe(24);

    const undeadBeast = computeNpcRecallKnowledge({
      level: 3,
      rarity: 'common',
      traits: ['undead', 'beast'],
    });
    expect(undeadBeast.skills.map((s) => s.slug).sort()).toEqual(['arcana', 'nature', 'religion']);
    expect(undeadBeast.standardDc).toBe(18);
  });

  it('searches RU and EN trait suggestions excluding already applied traits', () => {
    const ruHits = searchTraitSuggestions('огон', []);
    expect(ruHits.some((h) => h.slug === 'fire')).toBe(true);
    const filtered = searchTraitSuggestions('огон', ['fire']);
    expect(filtered.some((h) => h.slug === 'fire')).toBe(false);
  });

  it('round-trips Visual Rule Builder forms to and from Foundry Rule Element JSON', () => {
    const flatDesc = PF2E_RULE_KEY_DESCRIPTORS.find((d) => d.key === 'FlatModifier')!;
    const form = buildDefaultVisualRuleForm(flatDesc);
    form['selector'] = 'ac';
    form['value'] = 2;
    form['type'] = 'circumstance';
    form['predicate'] = 'self:shield:raised';
    const built = visualFormToRuleJson(flatDesc, form);
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.rule).toMatchObject({
        key: 'FlatModifier',
        selector: 'ac',
        value: 2,
        type: 'circumstance',
        predicate: ['self:shield:raised'],
      });
      const parsedBack = ruleJsonToVisualForm(flatDesc, built.rule);
      expect(parsedBack['selector']).toBe('ac');
      expect(parsedBack['predicate']).toBe('self:shield:raised');
    }
  });
});

describe('Phase 29: Remaster NPC Sheet & All 23 Item Types', () => {
  it('NPC sheet renders 5 tabs, Recall Knowledge blind roll, Attack Effects, Weak/Elite and Loot transfer', async () => {
    const lootChest = createDocument('Actor', {
      name: 'Treasure Chest',
      type: 'loot',
      items: [],
      system: { lootSheetType: 'Loot', coins: { pp: 0, gp: 0, sp: 0, cp: 0 } },
    });
    const npc = createDocument('Actor', {
      name: 'Cave Troll',
      type: 'npc',
      gmNotes: 'Vulnerable to fire',
      items: [
        createPf2eItem('melee', 'Claw', {
          bonus: 14,
          damageRolls: [{ damage: '2d8+6', damageType: 'slashing' }],
          attackEffects: ['Grab', 'Knockdown'],
        }),
        createPf2eItem('weapon', 'Crude Club', {
          quantity: 1,
          price: { value: { pp: 0, gp: 2, sp: 0, cp: 0 }, per: 1 },
        }),
      ],
      system: {
        details: { level: 5, adjustment: 'normal', publicNotes: 'Regenerates HP.' },
        traits: { value: ['giant', 'troll'], rarity: 'common', size: 'lg' },
        attributes: {
          ac: 20,
          hp: { value: 90, max: 90, temp: 0, details: '' },
          perception: 11,
          saves: { fortitude: 14, reflex: 10, will: 9, details: '' },
        },
        skills: { athletics: 15 },
        coins: { pp: 0, gp: 12, sp: 0, cp: 0 },
      },
    });

    const { ctx, getDoc, world, rolls, cards } = makeCtx(npc, {
      documentType: 'Actor',
      worldActors: [lootChest],
    });
    const wrapper = mount(Pf2eNpcSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();

    // 5 tabs present
    expect(wrapper.findAll('[role="tab"]').length).toBe(5);

    // Recall Knowledge blindroll
    await wrapper.get('[data-testid="pf2e-npc-rk-roll"]').trigger('click');
    expect(cards.at(-1)!.rollMode).toBe('blindroll');
    expect(cards.at(-1)!.subtitle).toContain('DC 20');

    // Attack Effect button: Grab lets the creature Grapple
    const effBtns = wrapper.findAll('[data-testid="pf2e-npc-attack-effect"]');
    expect(effBtns.length).toBe(2);
    await effBtns[0]!.trigger('click');
    expect(rolls.at(-1)!.check).toMatchObject({ action: 'grapple' });

    // Elite adjustment bumps effective level 5 -> 6
    const eliteBtn = wrapper
      .findAll('[data-testid="pf2e-npc-adjustment"] button')
      .find((b) => b.text().includes('Elite'));
    await eliteBtn!.trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="pf2e-npc-level-pill"]').text()).toContain('6');

    // Transfer all loot to Treasure Chest
    const invTab = wrapper.findAll('[role="tab"]').find((b) => b.text().includes('Inventory'))!;
    await invTab.trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-npc-loot-target"] [role="combobox"]').trigger('click');
    await flushPromises();
    const chestOpt = wrapper
      .findAll('[role="option"]')
      .find((o) => o.text().includes('Treasure Chest'))!;
    await chestOpt.trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-npc-transfer-all-btn"]').trigger('click');
    expect(world[0]!.items.some((i) => i.name === 'Crude Club')).toBe(true);
    expect(getDoc().items.some((i) => i.name === 'Crude Club')).toBe(false);

    wrapper.unmount();
  });

  it('Item sheet renders a dedicated Details form for ALL 23 PF2e item types + Trait autocomplete + Visual Rule Builder', async () => {
    // 1. Verify every single one of the 23 item types renders its own dedicated Details form!
    for (const itemType of PF2E_ITEM_TYPES) {
      const doc = createPf2eItem(itemType, `Test ${itemType}`);
      const { ctx } = makeCtx(doc, { documentType: 'Item' });
      const wrapper = mount(Pf2eItemSheet as Component, {
        props: { ctx },
        global: { plugins: [makeUi('en')], stubs: { teleport: true } },
      });
      await flushPromises();
      const detailsTab = wrapper.findAll('[role="tab"]').find((b) => b.text().includes('Details'))!;
      await detailsTab.trigger('click');
      await flushPromises();
      expect(
        wrapper.find(`[data-testid="pf2e-item-form-${itemType}"]`).exists(),
        `Missing dedicated Details form for item type "${itemType}"`,
      ).toBe(true);
      wrapper.unmount();
    }

    // 2. Verify Trait Tag Autocomplete, Visual Rule Builder, GM Secret Notes & To Chat
    const sword = createPf2eItem('weapon', 'Flaming Longsword', {
      traits: { value: ['versatile-p'], rarity: 'uncommon' },
    });
    sword.gmNotes = 'Cursed blade';
    const { ctx, getDoc, cards } = makeCtx(sword, { documentType: 'Item', isGm: true });
    const wrapper = mount(Pf2eItemSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();

    // GM secret notes visible
    expect(wrapper.find('[data-testid="pf2e-item-gm-notes"]').exists()).toBe(true);

    // Add trait via autocomplete suggestion
    await wrapper.get('[data-testid="pf2e-item-trait-input"] input').setValue('fire');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-trait-suggestion"]').trigger('click');
    await flushPromises();
    expect((getDoc().system['traits'] as { value: string[] }).value).toContain('fire');

    // Visual Rule Builder adds a valid FlatModifier rule without raw JSON
    const rulesTab = wrapper.findAll('[role="tab"]').find((b) => b.text().includes('Rules'))!;
    await rulesTab.trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-rule-visual-save"]').trigger('click');
    await flushPromises();
    expect((getDoc().system['rules'] as unknown[]).length).toBe(1);

    // Send to chat
    await wrapper.get('[data-testid="pf2e-item-to-chat"]').trigger('click');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.title).toBe('Flaming Longsword');

    wrapper.unmount();
  });
});

describe('Phase 29: Hazard, Loot/Merchant, Vehicle, Familiar & Party Sheets', () => {
  it('Hazard sheet adds Disable Check and rolls Stealth', async () => {
    const hazard = createDocument('Actor', {
      name: 'Scythe Blades',
      type: 'hazard',
      items: [],
      system: {
        details: { level: 1, isComplex: false, disable: 'DC 17 Thievery' },
        attributes: {
          ac: 16,
          hardness: 6,
          hp: { value: 24, max: 24 },
          stealth: { value: 7, dc: 17 },
        },
      },
    });
    const { ctx, getDoc } = makeCtx(hazard, { documentType: 'Actor' });
    const wrapper = mount(Pf2eHazardSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-hazard-add-disable"]').trigger('click');
    await flushPromises();
    expect((getDoc().system['details'] as { disableChecks: unknown[] }).disableChecks).toHaveLength(
      1,
    );
    wrapper.unmount();
  });

  it('Loot/Merchant sheet collects defeated NPC loot, buys with coin change-making and sells back', async () => {
    const hero = createDocument('Actor', {
      name: 'Merisiel',
      type: 'character',
      items: [
        createPf2eItem('weapon', 'Dagger', {
          quantity: 1,
          price: { value: { pp: 0, gp: 2, sp: 0, cp: 0 }, per: 1 },
        }),
      ],
      system: { coins: { pp: 0, gp: 10, sp: 0, cp: 0 } },
    });
    const defeatedGoblin = createDocument('Actor', {
      name: 'Fallen Goblin',
      type: 'npc',
      items: [
        createPf2eItem('weapon', 'Dogslicer', {
          quantity: 1,
          price: { value: { pp: 0, gp: 1, sp: 0, cp: 0 }, per: 1 },
        }),
      ],
      system: {
        attributes: { hp: { value: 0, max: 6 } },
        coins: { pp: 0, gp: 4, sp: 0, cp: 0 },
      },
    });
    const shop = createDocument('Actor', {
      name: 'Otari Market',
      type: 'loot',
      items: [
        createPf2eItem('consumable', 'Healing Potion', {
          quantity: 2,
          price: { value: { pp: 0, gp: 4, sp: 0, cp: 0 }, per: 1 },
        }),
      ],
      system: {
        lootSheetType: 'Loot',
        coins: { pp: 0, gp: 20, sp: 0, cp: 0 },
        merchant: {
          buyMultiplier: 1,
          sellMultiplier: 0.5,
          unlimitedStock: false,
          infiniteFunds: false,
        },
      },
    });

    const { ctx, getDoc, world } = makeCtx(shop, {
      documentType: 'Actor',
      worldActors: [hero, defeatedGoblin],
    });
    const wrapper = mount(Pf2eLootSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();

    // Collect defeated NPC loot
    await wrapper.get('[data-testid="pf2e-collect-defeated-btn"]').trigger('click');
    await flushPromises();
    expect(getDoc().items.some((i) => i.name === 'Dogslicer')).toBe(true);
    expect((getDoc().system['coins'] as { gp: number }).gp).toBe(24);

    // Switch to Merchant mode & Buy Healing Potion (4 gp) for Merisiel (10 -> 6 gp)
    const merchBtn = wrapper
      .findAll('[data-testid="pf2e-loot-mode"] button')
      .find((b) => b.text().includes('Merchant'))!;
    await merchBtn.trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-loot-transfer-btn"]').trigger('click');
    await flushPromises();
    expect((world[0]!.system['coins'] as { gp: number }).gp).toBe(6);
    expect(world[0]!.items.some((i) => i.name === 'Healing Potion')).toBe(true);

    // Sell Dagger (2 gp * 50% = 1 gp) back to merchant (6 -> 7 gp)
    await wrapper.get('[data-testid="pf2e-loot-sell-toggle"]').trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-loot-sell-btn"]').trigger('click');
    await flushPromises();
    expect((world[0]!.system['coins'] as { gp: number }).gp).toBe(7);

    wrapper.unmount();
  });

  it('Vehicle, Familiar & Party sheets handle crew roster, master inheritance and batch scene token transfer', async () => {
    const hero = createDocument('Actor', {
      name: 'Ezren',
      type: 'character',
      items: [
        createDocument('Item', { id: 'detect', name: 'Detect Magic', type: 'action', system: {} }),
      ],
      system: {
        details: { level: 4, xp: { value: 0, max: 1000 }, languages: ['Common', 'Elvish'] },
        abilities: { str: 0, dex: 1, con: 1, int: 4, wis: 2, cha: 0 },
        attributes: { hp: { value: 30, temp: 0, flatBonus: 0 } },
        exploration: ['detect'],
        coins: { pp: 0, gp: 50, sp: 0, cp: 0 },
      },
    });

    // Vehicle collision roll
    const wagon = createDocument('Actor', {
      name: 'War Wagon',
      type: 'vehicle',
      items: [],
      system: { details: { level: 2, collisionDamage: '3d8', collisionDC: 18 } },
    });
    const vHost = makeCtx(wagon, { documentType: 'Actor', worldActors: [hero] });
    const vWrap = mount(Pf2eVehicleSheet as Component, {
      props: { ctx: vHost.ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    await vWrap.get('[data-testid="pf2e-vehicle-collision-btn"]').trigger('click');
    expect(vHost.rolls.at(-1)!.formula).toBe('{(3d8)[bludgeoning]}');
    vWrap.unmount();

    // Familiar master inheritance + open master sheet + browse abilities
    const owl = createDocument('Actor', {
      name: 'Hoot',
      type: 'familiar',
      items: [],
      system: { master: { id: hero.id, ability: 'int' }, details: { abilities: ['Flier'] } },
    });
    const fHost = makeCtx(owl, { documentType: 'Actor', worldActors: [hero] });
    const fWrap = mount(Pf2eFamiliarSheet as Component, {
      props: { ctx: fHost.ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    expect(fWrap.text()).toContain('Ezren');
    await fWrap.get('[data-testid="pf2e-familiar-master-btn"]').trigger('click');
    expect(fHost.openedActorIds).toEqual([hero.id]);
    await fWrap.get('[data-testid="pf2e-familiar-browse-btn"]').trigger('click');
    expect(fHost.compendiumCalls.at(-1)).toEqual({ tab: 'other', category: 'familiar' });
    fWrap.unmount();

    // Party overview, XP award & Transfer all tokens to scene
    const party = createDocument('Actor', {
      name: 'Wayfinders',
      type: 'party',
      items: [],
      system: {
        details: { memberIds: [hero.id] },
        coins: { pp: 0, gp: 100, sp: 0, cp: 0 },
      },
    });
    const pHost = makeCtx(party, { documentType: 'Actor', worldActors: [hero] });
    const pWrap = mount(Pf2ePartySheet as Component, {
      props: { ctx: pHost.ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    expect(pWrap.text()).toContain('Detect Magic');
    expect(pWrap.text()).toContain('Elvish');
    await pWrap.get('[data-testid="pf2e-party-transfer-scene-btn"]').trigger('click');
    expect(pHost.spawnedActorIds).toEqual([hero.id]);
    await pWrap.get('[data-testid="pf2e-party-award-xp"]').trigger('click');
    expect((pHost.world[0]!.system['details'] as { xp: { value: number } }).xp.value).toBe(80);
    pWrap.unmount();
  });
});
