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
import Pf2eVehicleSheet from '../Pf2eVehicleSheet.vue';
import Pf2eFamiliarSheet from '../Pf2eFamiliarSheet.vue';
import Pf2ePartySheet from '../Pf2ePartySheet.vue';
import {
  buildDefaultVisualRuleForm,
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
  it('NPC sheet renders 5 tabs, Attack Effects, Weak/Elite and the inventory', async () => {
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
        skills: { athletics: { base: 15 } },
        coins: { pp: 0, gp: 12, sp: 0, cp: 0 },
      },
    });

    const { ctx, rolls } = makeCtx(npc, { documentType: 'Actor' });
    const wrapper = mount(Pf2eNpcSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();

    // 5 tabs present
    expect(wrapper.findAll('[role="tab"]').length).toBe(5);

    // Attack Effect button: Grab lets the creature Grapple
    const effBtns = wrapper.findAll('[data-testid="pf2e-npc-attack-effect"]');
    expect(effBtns.length).toBe(2);
    await effBtns[0]!.trigger('click');
    expect(rolls.at(-1)!.check).toMatchObject({ action: 'grapple' });

    // Elite adjustment bumps effective level 5 -> 6
    await wrapper.get('[data-testid="pf2e-npc-elite"]').trigger('click');
    await flushPromises();
    const level = wrapper.get('[data-testid="pf2e-npc-level"]').element as HTMLInputElement;
    expect(level.value).toBe('6');

    const invTab = wrapper.findAll('[role="tab"]').find((b) => b.text().includes('Inventory'))!;
    await invTab.trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="pf2e-inv-item"]').text()).toContain('Crude Club');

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
    const traitInput = wrapper.get('[data-testid="pf2e-item-trait-input"] input');
    await traitInput.trigger('focus');
    await traitInput.setValue('fire');
    await flushPromises();
    await wrapper
      .findAll('.dui-option')
      .find((it) => it.text() === 'Fire')!
      .trigger('click');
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

describe('Phase 29: Hazard, Vehicle, Familiar & Party Sheets', () => {
  it('Hazard sheet unlocks edit mode, updates Stealth DC, and adds actions', async () => {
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
          stealth: { value: 7, details: '(trained)' },
        },
      },
    });
    const { ctx, getDoc } = makeCtx(hazard, { documentType: 'Actor' });
    const wrapper = mount(Pf2eHazardSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    expect(wrapper.get('[data-testid="pf2e-hazard-stealth-dc"]').text()).toBe('17');
    expect(wrapper.find('[data-testid="pf2e-hazard-add-action"]').exists()).toBe(false);

    // Unlock edit mode via lock button
    await wrapper.get('[data-testid="pf2e-hazard-lock"]').trigger('click');
    await flushPromises();
    const dcInput = wrapper.get('[data-testid="pf2e-hazard-stealth-dc-input"]');
    await dcInput.setValue('20');
    await dcInput.trigger('change');
    await flushPromises();
    expect(
      (getDoc().system['attributes'] as { stealth: { value: number | null } }).stealth.value,
    ).toBe(10);

    await wrapper.get('[data-testid="pf2e-hazard-add-action"]').trigger('click');
    await flushPromises();
    expect(getDoc().items).toHaveLength(1);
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

    // Vehicle 5-tab V1 sheet: text crew/passengers, broken -2, actions, cargo, description, effects & collision/piloting rolls
    const wagonAction = createDocument('Item', {
      id: 'veh-act-1',
      name: 'Ramming Speed',
      type: 'action',
      system: { actionType: 'action', actions: 2, description: '<p>Full speed ahead.</p>' },
    });
    const wagonCargo = createDocument('Item', {
      id: 'veh-cargo-1',
      name: 'Ammo Crate',
      type: 'equipment',
      system: { quantity: 1, bulk: 1, price: { value: { gp: 5 }, per: 1 } },
    });
    const wagon = createDocument('Actor', {
      name: 'War Wagon',
      type: 'vehicle',
      items: [wagonAction, wagonCargo],
      system: {
        details: {
          level: 2,
          crew: '1 pilot, 2 gunners',
          passengers: '6 soldiers',
          pilotingCheck: 'Driving Lore (DC 18)',
          collisionDamage: '3d8',
          collisionDC: 18,
          space: { long: 20, wide: 10, high: 10 },
          price: 450,
          description: '<p>Armored siege wagon.</p>',
          publication: { title: 'GM Core', authors: '', license: 'ORC', remaster: true },
        },
        attributes: { ac: 16, fortitude: 10, hardness: 8, hp: { value: 20, max: 40 } },
      },
    });
    const vHost = makeCtx(wagon, { documentType: 'Actor', worldActors: [hero] });
    const vWrap = mount(Pf2eVehicleSheet as Component, {
      props: { ctx: vHost.ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    // Broken at 20/40 HP -> Broken badge + AC 14 (-2) + Fortitude +8 (-2)
    expect(vWrap.find('[data-testid="pf2e-vehicle-broken"]').exists()).toBe(true);
    expect((vWrap.get('[data-testid="pf2e-vehicle-ac"]').element as HTMLInputElement).value).toBe(
      '14',
    );
    expect(
      (vWrap.get('[data-testid="pf2e-vehicle-fortitude"]').element as HTMLInputElement).value,
    ).toBe('+8');
    // Text crew & passengers preserved (А15, Г3) and NO whole-sheet To Chat button (Г3)
    expect(
      (vWrap.get('[data-testid="pf2e-vehicle-crew"] input').element as HTMLInputElement).value,
    ).toBe('1 pilot, 2 gunners');
    expect(
      (vWrap.get('[data-testid="pf2e-vehicle-passengers"] input').element as HTMLInputElement)
        .value,
    ).toBe('6 soldiers');
    expect(vWrap.text()).not.toContain('To Chat');
    // Collision & Piloting buttons work (Г2)
    await vWrap.get('[data-testid="pf2e-vehicle-collision-btn"]').trigger('click');
    expect(vHost.rolls.at(-1)!.formula).toBe('{(3d8)[bludgeoning]}');
    await vWrap.get('[data-testid="pf2e-vehicle-piloting-btn"]').trigger('click');
    expect(vHost.cards.at(-1)!.content).toContain('@Check[type:piloting|dc:18]');
    // Switch across Actions, Cargo (Inventory), Description, Effects tabs
    await vWrap.get('[data-testid="pf2e-vehicle-tab-actions"]').trigger('click');
    await flushPromises();
    expect(vWrap.text()).toContain('Ramming Speed');
    await vWrap.get('[data-testid="pf2e-vehicle-tab-inventory"]').trigger('click');
    await flushPromises();
    expect(vWrap.text()).toContain('Ammo Crate');
    await vWrap.get('[data-testid="pf2e-vehicle-tab-description"]').trigger('click');
    await flushPromises();
    expect(vWrap.text()).toContain('Armored siege wagon');
    expect(vWrap.find('[data-testid="pf2e-vehicle-publication"]').exists()).toBe(true);
    await vWrap.get('[data-testid="pf2e-vehicle-tab-effects"]').trigger('click');
    await flushPromises();
    expect(vWrap.find('[data-testid="pf2e-conditions"]').exists()).toBe(true);
    expect(vWrap.find('[data-testid="pf2e-effects"]').exists()).toBe(true);
    vWrap.unmount();

    // Familiar master inheritance, abilities, rolls, dying, browse & limited view
    const heroWithFamiliar = {
      ...hero,
      items: [
        ...hero.items,
        createDocument('Item', {
          name: 'Enhanced Familiar',
          type: 'feat',
          system: {
            category: 'class',
            rules: [
              {
                key: 'ActiveEffectLike',
                mode: 'upgrade',
                path: 'system.attributes.familiarAbilities.value',
                priority: 9,
                value: 4,
              },
            ],
          },
        }),
      ],
    };
    const flierAction = createDocument('Item', {
      name: 'Flier',
      type: 'action',
      system: {
        category: 'familiar',
        actionType: 'passive',
        description: '<p>Your familiar gains a fly Speed of 25 feet.</p>',
        rules: [{ key: 'BaseSpeed', selector: 'fly', value: 25 }],
      },
    });
    const darkvisionAction = createDocument('Item', {
      name: 'Darkvision',
      type: 'action',
      system: {
        category: 'familiar',
        actionType: 'passive',
        rules: [{ key: 'Sense', selector: 'darkvision' }],
      },
    });
    const luminousAction = createDocument('Item', {
      name: 'Luminous',
      type: 'action',
      system: {
        category: 'familiar',
        actionType: 'passive',
        rules: [{ key: 'RollOption', option: 'luminous', toggleable: true }],
      },
    });
    const blessEffect = createDocument('Item', {
      name: 'Bless',
      type: 'effect',
      system: { description: '<p>+1 status to attacks.</p>' },
    });
    const owl = createDocument('Actor', {
      name: 'Hoot',
      type: 'familiar',
      items: [flierAction, darkvisionAction, luminousAction, blessEffect],
      system: {
        master: { id: hero.id, ability: 'int' },
        details: { creature: 'Snowy Owl' },
        conditions: { dying: 1 },
      },
    });
    const fHost = makeCtx(owl, { documentType: 'Actor', worldActors: [heroWithFamiliar] });
    const fWrap = mount(Pf2eFamiliarSheet as Component, {
      props: { ctx: fHost.ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    expect(fWrap.text()).toContain('Ezren');
    expect(fWrap.get('[data-testid="pf2e-familiar-level"]').text()).toContain('4');
    expect(fWrap.get('[data-testid="pf2e-familiar-size"]').text()).toBe('Tiny');
    expect(fWrap.get('[data-testid="pf2e-familiar-ability-total"]').text()).toContain('3 of 4');
    expect(fWrap.find('[data-testid="pf2e-familiar-speed-fly"]').text()).toContain('25');
    expect(fWrap.find('[data-testid="pf2e-familiar-sense-darkvision"]').exists()).toBe(true);
    expect(fWrap.find('[data-testid="pf2e-familiar-toggles"]').exists()).toBe(true);
    expect(fWrap.find('[data-testid="pf2e-familiar-recovery-btn"]').exists()).toBe(true);
    await fWrap.get('[data-testid="pf2e-familiar-stealth"]').trigger('click');
    expect(fHost.rolls.at(-1)!.formula).toBe('1d20 + 8');
    await fWrap.get('[data-testid="pf2e-familiar-master-btn"]').trigger('click');
    expect(fHost.openedActorIds).toEqual([hero.id]);
    await fWrap.get('[data-testid="pf2e-familiar-browse-btn"]').trigger('click');
    expect(fHost.compendiumCalls.at(-1)).toEqual({
      tab: 'actions',
      filters: { actionCategory: 'familiar' },
    });
    fWrap.unmount();

    // Limited view hides skills, defenses, details & abilities, keeping portrait, header, conditions & effects
    const limitedHost = makeCtx(owl, { documentType: 'Actor', worldActors: [heroWithFamiliar] });
    const limitedCtx = Object.create(limitedHost.ctx, {
      isLimited: { get: () => true, enumerable: true },
      editable: { get: () => false, enumerable: true },
      isGm: { get: () => false, enumerable: true },
    });
    const lWrap = mount(Pf2eFamiliarSheet as Component, {
      props: { ctx: limitedCtx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    expect(lWrap.find('[data-testid="pf2e-familiar-skills"]').exists()).toBe(false);
    expect(lWrap.find('[data-testid="pf2e-familiar-header-details"]').exists()).toBe(false);
    expect(lWrap.find('[data-testid="pf2e-familiar-details"]').exists()).toBe(false);
    expect(lWrap.find('[data-testid="pf2e-familiar-abilities"]').exists()).toBe(false);
    expect(lWrap.get('[data-testid="pf2e-familiar-master-name"]').text()).toBe('Ezren');
    expect(lWrap.find('[data-testid="pf2e-conditions"]').exists()).toBe(true);
    expect(lWrap.find('[data-testid="pf2e-effects"]').text()).toContain('Bless');
    lWrap.unmount();

    // Party 3-tab sheet: Overview (PC + NPC + Familiar, Languages/Skills/RK, Secret Perception, XP),
    // Exploration (Travel/Hexploration, activities, clear), Stash (Total, member drop, full inventory),
    // and restricted player view when showPartyStats is false.
    const guideNpc = createDocument('Actor', {
      name: 'Guide',
      type: 'npc',
      system: {
        details: { level: 2, blurb: 'Mountain scout', languages: ['common', 'dwarven'] },
        attributes: { ac: 17, hp: { value: 28, max: 28 }, perception: 9, speed: { land: 25 } },
      },
    });
    const party = createDocument('Actor', {
      name: 'Wayfinders',
      type: 'party',
      items: [
        createDocument('Item', {
          name: 'Rope',
          type: 'equipment',
          system: { quantity: 1, bulk: 'L', price: { value: { sp: 5 } } },
        }),
      ],
      system: {
        details: { memberIds: [hero.id, guideNpc.id, owl.id], active: true },
        coins: { pp: 0, gp: 100, sp: 0, cp: 0 },
      },
    });
    let showPartyStats = true;
    const shownTabs: (string | undefined)[] = [];
    const actorRolls: { id: string; rollMode?: string }[] = [];
    let spawnedParty = 0;
    const pHost = makeCtx(party, {
      documentType: 'Actor',
      worldActors: [hero, guideNpc, owl],
    });
    const partyCtx = Object.create(pHost.ctx, {
      getSystemSetting: {
        value: (key: string) => (key === 'showPartyStats' ? showPartyStats : undefined),
      },
      setSystemSetting: {
        value: (key: string, val: unknown) => {
          if (key === 'showPartyStats') showPartyStats = Boolean(val);
        },
      },
      showSheetToPlayers: {
        value: (tab?: string) => shownTabs.push(tab),
      },
      spawnTokenOnScene: {
        value: () => {
          spawnedParty += 1;
        },
      },
      rollActor: {
        value: (id: string, req: { rollMode?: string }) =>
          actorRolls.push({ id, rollMode: req.rollMode }),
      },
    });
    const pWrap = mount(Pf2ePartySheet as Component, {
      props: { ctx: partyCtx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    // Overview shows all 3 creature types + localized languages (Common (2), Dwarven, Elvish)
    expect(pWrap.findAll('[data-testid="pf2e-party-member-card"]')).toHaveLength(3);
    expect(pWrap.get('[data-testid="pf2e-party-languages"]').text()).toContain('Common (2)');
    expect(pWrap.get('[data-testid="pf2e-party-languages"]').text()).toContain('Elvish');
    expect(pWrap.get('[data-testid="pf2e-party-languages"]').text()).toContain('Dwarven');
    // GM clicks secret Perception roll on first member
    await pWrap.findAll('[data-testid="pf2e-party-member-perception"]')[0]!.trigger('click');
    expect(actorRolls.at(-1)?.rollMode).toBe('gmroll');
    // Spawn Party Token + Show Players + Award XP
    await pWrap.get('[data-testid="pf2e-party-spawn-token"]').trigger('click');
    expect(spawnedParty).toBe(1);
    await pWrap.get('[data-testid="pf2e-party-show-players"]').trigger('click');
    expect(shownTabs).toEqual(['overview']);
    await pWrap.get('[data-testid="pf2e-party-award-xp"]').trigger('click');
    expect((pHost.world[0]!.system['details'] as { xp: { value: number } }).xp.value).toBe(80);

    // Exploration tab shows Travel speed, Detect Magic activity, and Clear Exploration
    await pWrap.get('[data-testid="pf2e-party-tab-exploration"]').trigger('click');
    await flushPromises();
    expect(pWrap.get('[data-testid="pf2e-party-travel-box"]').text()).toContain('25 ft');
    expect(pWrap.text()).toContain('Detect Magic');
    await pWrap.get('[data-testid="pf2e-party-clear-exploration"]').trigger('click');
    expect(pHost.world[0]!.system['exploration']).toEqual([]);

    // Stash tab shows Party Total & full inventory (Rope) & Distribute Coins
    await pWrap.get('[data-testid="pf2e-party-tab-inventory"]').trigger('click');
    await flushPromises();
    expect(pWrap.find('[data-testid="pf2e-party-stash-total"]').exists()).toBe(true);
    expect(pWrap.text()).toContain('Rope');
    expect(pWrap.find('[data-testid="pf2e-party-distribute-coins"]').exists()).toBe(true);

    // Toggle showPartyStats OFF and mount as non-GM player -> Overview tab hidden, defaults to Exploration
    await pWrap.get('[data-testid="pf2e-party-visibility-toggle"]').trigger('click');
    expect(showPartyStats).toBe(false);
    pWrap.unmount();

    const playerPartyCtx = Object.create(partyCtx, {
      isGm: { get: () => false, enumerable: true },
      editable: { get: () => false, enumerable: true },
    });
    const plWrap = mount(Pf2ePartySheet as Component, {
      props: { ctx: playerPartyCtx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    expect(plWrap.find('[data-testid="pf2e-party-tab-overview"]').exists()).toBe(false);
    expect(plWrap.find('[data-testid="pf2e-party-exploration"]').exists()).toBe(true);
    await plWrap.get('[data-testid="pf2e-party-tab-inventory"]').trigger('click');
    await flushPromises();
    expect(plWrap.find('[data-testid="pf2e-party-stash-total"]').exists()).toBe(false);
    plWrap.unmount();
  });
});
