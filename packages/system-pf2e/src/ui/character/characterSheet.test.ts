// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import {
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
  type ChatCardTemplateMeta,
} from '@delve/shared';
import type {
  CompendiumBrowserFilter,
  SheetChatCardRequest,
  SheetContext,
  SheetRollRequest,
} from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { PF2E_I18N_EN, PF2E_I18N_RU } from '../../constants/index.js';
import {
  pf2eActorView,
  prepareCharacterData,
  type CharacterDerivedData,
} from '../../actors/index.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../i18n/pf2eUiMessages.js';
import Pf2eAttackPanel from './Pf2eAttackPanel.vue';
import Pf2eCharacterSheet from '../Pf2eCharacterSheet.vue';

function makeUi(locale: 'ru' | 'en' = 'en') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', PF2E_I18N_RU);
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

const ALL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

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
        system: {
          slug: 'human',
          hp: 8,
          speed: 25,
          boosts: [{ value: ALL }, { value: ALL }],
        },
      }),
      createDocument('Item', {
        name: 'Fighter',
        type: 'class',
        system: { slug: 'fighter', hp: 10, keyAbilityOptions: ['str', 'dex'] },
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
        id: 'arcane',
        name: 'Arcane Prepared',
        type: 'spellcastingEntry',
        system: {
          tradition: 'arcane',
          preparedType: 'prepared',
          attribute: 'int',
          proficiencyRank: 1,
          slots: {
            '3': { value: 2, max: 2, preparedIds: ['fireball'] },
            '4': { value: 1, max: 1, preparedIds: ['fireball'] },
          },
        },
      }),
      createDocument('Item', {
        id: 'fireball',
        name: 'Fireball',
        type: 'spell',
        system: {
          entryId: 'arcane',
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
            {
              stage: 2,
              duration: '1 round',
              damage: '1d8',
              description: '1d8 poison + flat-footed',
            },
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
        biography: {
          backstory: '<p>Veteran adventurer.</p>',
          beliefs: 'Never leave a friend',
          visibility: { backstory: true },
        },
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
  opts: {
    isGm?: boolean;
    editable?: boolean;
    limited?: boolean;
    settings?: Record<string, unknown>;
  } = {},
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
    isLimited: opts.limited ?? false,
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
      [sword.id]: { versatile: 'piercing', modular: null },
    };
    sword.system.handsHeld = 2;

    const prep = prepareCharacterData(actor);
    const derived = prep.system['derived'] as CharacterDerivedData;
    const swordStrike = derived.strikes.find((s) => s.itemId === sword.id)!;
    const daggerStrike = derived.strikes.find((s) => s.itemId === dagger.id)!;
    const thrownDagger = daggerStrike.altUsages![0]!;

    expect(swordStrike.usingTwoHand).toBe(true);
    expect(swordStrike.damage.formula).toContain('1d12');
    expect(swordStrike.damage.damageType).toBe('piercing');
    expect(daggerStrike).toMatchObject({ isRanged: false });
    expect(thrownDagger).toMatchObject({ usage: 'thrown', isRanged: true, range: 10 });
    expect(thrownDagger.attackAttribute).toBe('dex');
    expect(thrownDagger.traits).toContain('thrown');
  });
});

describe('PF2e character sheet', () => {
  async function openSheet(ctx: SheetContext<ActorDocument>) {
    const wrapper = mount(Pf2eCharacterSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    await flushPromises();
    return wrapper;
  }
  async function clickTab(wrapper: ReturnType<typeof mount>, id: string) {
    await wrapper.get(`[data-tab="${id}"]`).trigger('click');
    await flushPromises();
  }
  const tabsOf = (wrapper: ReturnType<typeof mount>) =>
    wrapper.findAll('[data-tab]').map((tab) => tab.attributes('data-tab'));

  it('keeps the numbers in the panel and the header: "+5" and "-3", dying, wounded, the shield', async () => {
    const { ctx, getDoc } = makeHostCtx(fullHeroActor());
    const wrapper = await openSheet(ctx);
    const type = async (id: string, text: string): Promise<void> => {
      const field = wrapper.get(`[data-testid="${id}"]`);
      await field.setValue(text);
      await flushPromises();
    };
    const attributes = () =>
      getDoc().system['attributes'] as {
        hp: { value: number; temp: number };
        heroPoints: { value: number };
      };
    const xp = () => (getDoc().system['details'] as { xp: { value: number; max: number } }).xp;
    const conditions = () => getDoc().system['conditions'] as Record<string, unknown>;

    await type('pf2e-xp-input', '+150');
    expect(xp()).toEqual({ value: 400, max: 1000 });
    await type('pf2e-xp-max-input', '800');
    expect(xp()).toEqual({ value: 400, max: 800 });
    await type('pf2e-hp-input', '-12');
    expect(attributes().hp.value).toBe(48);
    await type('pf2e-temp-hp-input', '7');
    expect(attributes().hp.temp).toBe(7);
    await type('pf2e-hp-input', 'nonsense');
    expect(attributes().hp.value).toBe(48);
    await type('pf2e-shield-hp', '-5');
    const shield = () => getDoc().items.find((i) => i.type === 'shield')!.system;
    expect(shield()['hp']).toMatchObject({ value: 15 });
    await wrapper.get('[data-testid="pf2e-shield-toggle"]').trigger('click');
    expect(shield()['raised']).toBe(true);

    // A left click adds a point, a right click takes one away
    await wrapper.get('[data-testid="pf2e-points"]').trigger('contextmenu');
    expect(attributes().heroPoints.value).toBe(1);
    await wrapper.get('[data-testid="pf2e-points"]').trigger('click');
    expect(attributes().heroPoints.value).toBe(2);
    await wrapper.get('[data-testid="pf2e-wounded"]').trigger('click');
    expect(conditions()['wounded']).toBe(1);

    // The recovery check and the way out for all Hero Points are for the dying only
    const recovery = () => wrapper.get('[data-testid="pf2e-recovery-check-btn"]');
    const heroic = '[data-testid="pf2e-heroic-recovery-btn"]';
    expect(recovery().attributes('disabled')).toBeDefined();
    expect(wrapper.find(heroic).exists()).toBe(false);
    await type('pf2e-hp-input', '0');
    await wrapper.get('[data-testid="pf2e-dying"]').trigger('click');
    await flushPromises();
    expect(recovery().attributes('disabled')).toBeUndefined();
    await wrapper.get(heroic).trigger('click');
    // Player Core: no longer dying, still at 0 Hit Points, Wounded does not grow
    expect(conditions()).toMatchObject({ wounded: 1, unconscious: true });
    expect(conditions()['dying']).toBeUndefined();
    expect(attributes()).toMatchObject({ hp: { value: 0 }, heroPoints: { value: 0 } });
    wrapper.unmount();
  });

  it('shows the tabs its owner chose; the society waits in the list until it is turned on', async () => {
    const { ctx, getDoc } = makeHostCtx(fullHeroActor());
    const wrapper = await openSheet(ctx);
    const all =
      'character actions inventory spellcasting crafting proficiencies feats effects biography';
    expect(tabsOf(wrapper)).toEqual(all.split(' '));
    expect(wrapper.get('[data-testid="pf2e-panel-title"]').text()).toBe('Character');

    await wrapper.get('[data-testid="pf2e-manage-tabs"]').trigger('click');
    await flushPromises();
    const box = (id: string) => wrapper.get(`[data-testid="pf2e-show-tab-${id}"] input`);
    await box('pfs').setValue(true);
    await box('character').setValue(false);
    await flushPromises();
    expect(getDoc().flags['pf2e']).toEqual({ sheetTabs: { pfs: true, character: false } });
    expect(tabsOf(wrapper)).toEqual([...all.split(' ').slice(1), 'pfs']);
    // The tab that was open is gone, so the first of the rest is shown
    expect(wrapper.get('[data-testid="pf2e-panel-title"]').text()).toBe('Actions');

    await clickTab(wrapper, 'pfs');
    await wrapper.get('[data-testid="pf2e-pfs-level-bump"] input').setValue(true);
    await flushPromises();
    expect(getDoc().system['pfs']).toMatchObject({ levelBump: true });
    wrapper.unmount();
  });

  it('keeps a boon of the society on its own tab, which it brings along', async () => {
    const actor = fullHeroActor();
    actor.items.push(
      createDocument('Item', {
        name: 'Academic Conference',
        type: 'feat',
        system: { category: 'pfsboon', level: 0 },
      }),
    );
    const { ctx, getDoc } = makeHostCtx(actor);
    const wrapper = await openSheet(ctx);
    await clickTab(wrapper, 'feats');
    expect(wrapper.text()).not.toContain('Academic Conference');
    await clickTab(wrapper, 'pfs');
    const boon = wrapper.get('[data-testid="pf2e-pfs-boon"]');
    expect(boon.text()).toContain('Academic Conference');
    await boon.get('button[aria-label="Delete"]').trigger('click');
    expect(getDoc().items.some((item) => item.name === 'Academic Conference')).toBe(false);
    wrapper.unmount();
  });

  it('adds and removes modifiers written by hand', async () => {
    const { ctx, getDoc } = makeHostCtx(fullHeroActor());
    const wrapper = await openSheet(ctx);
    const total = () => wrapper.get('[data-testid="pf2e-fortitude-modifiers"]').text();
    const before = Number(total());
    await wrapper.get('[data-testid="pf2e-fortitude-modifiers"]').trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-modifier-name"] input').setValue('Blessing');
    await wrapper.get('[data-testid="pf2e-modifier-type"] [role="combobox"]').trigger('click');
    await flushPromises();
    const status = wrapper.findAll('[role="option"]').find((o) => o.text().includes('Status'));
    await status!.trigger('click');
    await wrapper.get('[data-testid="pf2e-modifier-list"] form').trigger('submit');
    await flushPromises();
    expect(getDoc().system['customModifiers']).toMatchObject([
      { label: 'Blessing', selector: 'fortitude', type: 'status', modifier: 1 },
    ]);
    expect(Number(total())).toBe(before + 1);

    await wrapper.get('[data-testid="pf2e-modifier-remove"]').trigger('click');
    await flushPromises();
    expect(getDoc().system['customModifiers']).toEqual([]);
    expect(Number(total())).toBe(before);
    wrapper.unmount();
  });

  it('opens the sections of the biography one by one', async () => {
    const { ctx, getDoc } = makeHostCtx(fullHeroActor(), { isGm: false });
    const wrapper = await openSheet(ctx);
    await clickTab(wrapper, 'biography');
    const bio = () =>
      (getDoc().system['details'] as { biography: Record<string, unknown> }).biography;
    await wrapper.get('[data-testid="pf2e-bio-eye-personality"]').trigger('click');
    await flushPromises();
    expect(bio()['visibility']).toMatchObject({ personality: true, backstory: true });
    expect(bio()['visibility']).toMatchObject({ appearance: false, campaign: false });
    await wrapper.get('[data-testid="pf2e-bio-add-edicts"]').trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-bio-edicts"] input').setValue('Keep your word');
    await wrapper.get('[data-testid="pf2e-bio-edicts"] input').trigger('change');
    expect(bio()['edicts']).toEqual(['Keep your word']);
    // The notes of the GM are for the GM only
    expect(wrapper.find('[data-testid="pf2e-gm-notes-card"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('shows a player with limited access the open sections and the effects, nothing else', async () => {
    const actor = fullHeroActor();
    const view = pf2eActorView(actor, 'limited')!;
    const { ctx } = makeHostCtx(
      { ...actor, ...view, gmNotes: '' },
      { isGm: false, editable: false, limited: true },
    );
    const wrapper = await openSheet(ctx);
    expect(tabsOf(wrapper)).toEqual(['biography', 'effects']);
    expect(wrapper.find('[data-testid="pf2e-sidebar"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="pf2e-blurb"]').text()).toBe('Level 5 Human Fighter');
    expect(wrapper.text()).toContain('Veteran adventurer.');
    expect(wrapper.find('[data-testid="pf2e-bio-personality"]').exists()).toBe(false);
    await clickTab(wrapper, 'effects');
    expect(wrapper.text()).toContain('Bless Aura');
    wrapper.unmount();
  });

  it('takes the basic unarmed attack off the lists, but not from the character', async () => {
    const actor = fullHeroActor();
    actor.flags = { pf2e: { showBasicUnarmed: false } };
    const { strikes } = prepareCharacterData(actor).system['derived'] as CharacterDerivedData;
    expect(strikes.find((s) => s.itemId === 'unarmed-fist')?.hidden).toBe(true);
    const wrapper = await openSheet(makeHostCtx(actor).ctx);
    await clickTab(wrapper, 'actions');
    // The sword and the bash with the shield
    const rows = wrapper.findAll('[data-testid="pf2e-strike-row"]');
    expect(rows.map((row) => row.attributes('data-item-id'))).toEqual(
      expect.not.arrayContaining(['unarmed-fist']),
    );
    expect(rows).toHaveLength(2);
    wrapper.unmount();
  });

  it('lists actions by their kind, creates and looks for them, marks what is done while exploring', async () => {
    const actor = fullHeroActor();
    actor.items = actor.items.filter((it) => it.type !== 'feat' && it.type !== 'action');
    const add = (id: string, system: Record<string, unknown>, type = 'action') =>
      actor.items.push(createDocument('Item', { id, name: id, type, system }));
    add('Strike Twice', { actionType: 'action', actions: 2 });
    add('Riposte', { actionType: 'reaction', frequency: { value: 1, max: 1, per: 'PT10M' } });
    add('Just Reading', { actionType: 'passive' }, 'feat');
    add('Search', { actionType: 'passive', traits: { value: ['exploration'] } });
    add('Craft', { actionType: 'passive', traits: { value: ['downtime'] } });
    const { ctx, getDoc, compendiumCalls } = makeHostCtx(actor);
    const wrapper = await openSheet(ctx);
    await clickTab(wrapper, 'actions');
    const names = (list: string) =>
      wrapper
        .findAll(`[data-testid="pf2e-actions-${list}"] [data-testid="pf2e-action-row"]`)
        .map((row) => row.attributes('data-item-id'));
    const press = async (id: string) => {
      await wrapper.get(`[data-testid="${id}"]`).trigger('click');
      await flushPromises();
    };
    expect([names('action'), names('reaction'), names('free')]).toEqual([
      ['Strike Twice'],
      ['Riposte'],
      [],
    ]);
    expect(wrapper.text()).not.toContain('Just Reading');
    expect(wrapper.get('[data-testid="pf2e-frequency"]').text()).toBe('/ 1 per 10 minutes');

    await press('pf2e-browse-action');
    expect(compendiumCalls.at(-1)).toEqual({
      tab: 'actions',
      filters: { actionCosts: ['1', '2', '3'] },
    });
    await press('pf2e-create-reaction');
    expect(getDoc().items.at(-1)).toMatchObject({
      name: 'Reaction',
      type: 'action',
      system: { actionType: 'reaction' },
    });

    const openPart = async (index: number) => {
      await wrapper.findAll('.sub-tabs [role="radio"]')[index]!.trigger('click');
      await flushPromises();
    };
    await openPart(1);
    expect(wrapper.find('[data-testid="pf2e-actions-active"]').exists()).toBe(false);
    await press('pf2e-exploration-active');
    expect(getDoc().system.exploration).toEqual(['Search']);
    expect([names('active'), names('exploration')]).toEqual([['Search'], []]);
    await press('pf2e-clear-exploration');
    expect(getDoc().system.exploration).toEqual([]);
    await openPart(2);
    expect(names('downtime')).toEqual(['Craft']);
    await press('pf2e-browse-downtime');
    expect(compendiumCalls.at(-1)?.filters).toEqual({ traits: ['downtime'] });
    wrapper.unmount();
  });

  it('shows one attack in a window of its own', async () => {
    const { ctx, rolls } = makeHostCtx(fullHeroActor());
    const sword = ctx.getDocument()!.items.find((it) => it.name === 'Bastard Sword')!;
    const prepared = { ...ctx, getDocument: () => prepareCharacterData(ctx.getRawDocument()!) };
    const wrapper = mount(Pf2eAttackPanel as Component, {
      props: { ctx: prepared, arg: `strike:${sword.id}` },
      global: { plugins: [makeUi('en')], stubs: { teleport: true } },
    });
    // The title of the window has the name already
    expect(wrapper.find('[data-testid="pf2e-strike-name"]').exists()).toBe(false);
    await wrapper.get('[data-testid="pf2e-strike-roll-3"]').trigger('click');
    expect(rolls.at(-1)!.check).toMatchObject({ item: sword.id, map: 2 });
    await wrapper.setProps({ arg: 'strike:gone' });
    expect(wrapper.text()).toContain('no longer has this attack');
    wrapper.unmount();
  });

  it('exercises Character ABC Builder, Actions 2H/Basic Actions, Inventory Coins/Consumable, Spells Heighten/Template', async () => {
    const { ctx, getDoc, rolls, cards, templatesPlaced } = makeHostCtx(fullHeroActor());
    const wrapper = await openSheet(ctx);

    // Actions tab: put the shield away and take the sword in both hands
    await clickTab(wrapper, 'actions');
    const row = (name: string) =>
      wrapper.findAll('[data-testid="pf2e-strike-row"]').find((r) => r.text().includes(name))!;
    await row('Steel Shield').get('[data-testid="pf2e-aux-sheathe"]').trigger('click');
    await flushPromises();
    expect(row('Steel Shield').find('[data-testid="pf2e-strike-roll-1"]').exists()).toBe(false);
    await row('Bastard Sword').get('[data-testid="pf2e-aux-grip2"]').trigger('click');
    await flushPromises();
    expect(getDoc().items.find((i) => i.name === 'Bastard Sword')!.system.handsHeld).toBe(2);
    await row('Bastard Sword').get('[data-testid="pf2e-strike-roll-2"]').trigger('click');
    expect(rolls.at(-1)!.check).toMatchObject({ action: 'strike', map: 1 });
    expect(rolls.at(-1)!.damageFormula).toContain('d12');
    // There is no list of ready-made skill actions: only what the character has
    expect(wrapper.find('[data-testid^="pf2e-basic-action"]').exists()).toBe(false);

    // Tab 1: Character -> ABC Attribute Builder modal
    await clickTab(wrapper, 'character');
    await wrapper.get('[data-testid="pf2e-open-abc-btn"]').trigger('click');
    await flushPromises();
    const press = async (id: string) => {
      await wrapper.get(`[data-testid="${id}"]`).trigger('click');
      await flushPromises();
    };
    // The hero was typed in by hand: the boosts begin once that is switched off
    await wrapper.get('[data-testid="boosts-manual"] input').setValue(false);
    await flushPromises();
    await press('boost-ancestry-str');
    await press('boost-class-str');
    await press('boost-1-dex');
    expect(wrapper.get('[data-testid="boosts-total-str"]').text()).toContain('+2');
    expect(getDoc().system.abilities ?? null).toBeNull();
    const boosts = (getDoc().system.build as { attributes: { boosts: Record<string, string[]> } })
      .attributes.boosts;
    expect(boosts['1']).toEqual(['dex']);
    await press('pf2e-boosts-done');

    // Tab 3: Inventory -> Exchange coins & Use Consumable inside Backpack
    await clickTab(wrapper, 'inventory');
    await wrapper.get('[data-testid="pf2e-coins-exchange-btn"]').trigger('click');
    const coins = getDoc().system['coins'] as { gp: number; sp: number; cp: number };
    expect(coins).toEqual({ pp: 0, gp: 6, sp: 8, cp: 0 });
    // Use Minor Healing Potion stored inside Backpack: the button is under its name
    const prevCards = cards.length;
    const potion = wrapper
      .findAll('[data-testid="pf2e-item-name"]')
      .find((it) => it.text() === 'Minor Healing Potion')!;
    await potion.trigger('click');
    await wrapper.get('[data-testid="pf2e-use-consumable-btn"]').trigger('click');
    expect(cards.length).toBe(prevCards + 1);
    const pot = getDoc().items.find((i) => i.name === 'Minor Healing Potion')!;
    expect(pot.system['quantity']).toBe(1);

    // Tab 4: Spells -> the slot gives the rank: Fireball prepared at rank 4 deals 8d6
    const { system } = getDoc();
    ctx.updateDocument({
      system: { ...system, details: { ...(system.details as object), level: 7 } },
    });
    await clickTab(wrapper, 'spellcasting');
    await wrapper
      .get('[data-testid="pf2e-spell-group-4"] [data-testid="pf2e-cast-spell-btn"]')
      .trigger('click');
    expect(cards.at(-1)!.damageFormula).toBe('{8d6[fire]}');
    // The card puts its template on the canvas, the sheet does not
    expect(cards.at(-1)!.template).toMatchObject({ t: 'circle', distance: 20 });
    expect(templatesPlaced).toHaveLength(0);
    const arcane = getDoc().items.find((it) => it.id === 'arcane')!;
    expect(arcane.system).toMatchObject({ slots: { '3': { value: 2 }, '4': { value: 0 } } });

    wrapper.unmount();
  });

  it('exercises Proficiencies, Feats Compendium deep-links, Effects/Afflictions and Biography', async () => {
    const { ctx, getDoc, rolls, compendiumCalls } = makeHostCtx(fullHeroActor(), {
      isGm: true,
      settings: { freeArchetype: true },
    });
    const wrapper = await openSheet(ctx);

    // Tab 6: Proficiencies -> choose the rank of Athletics, add a lore and rename it in its row
    await clickTab(wrapper, 'proficiencies');
    await wrapper.get('[data-testid="pf2e-skill-rank-athletics"]').setValue('3');
    expect(
      (getDoc().system['proficiencies'] as { skills: { athletics: number } }).skills.athletics,
    ).toBe(3);
    const own = getDoc().items.length;
    await wrapper.get('[data-testid="pf2e-add-lore-btn"]').trigger('click');
    await flushPromises();
    const lore = getDoc().items[own]!;
    expect(lore).toMatchObject({ type: 'lore', system: { proficient: 1 } });
    await wrapper
      .get(`[data-item-id="${lore.id}"] [data-testid="pf2e-lore-name"]`)
      .setValue('Warfare Lore');
    await flushPromises();
    expect(getDoc().items[own]).toMatchObject({
      name: 'Warfare Lore',
      system: { slug: 'warfare-lore' },
    });

    // A group of weapons is added in a dialog and is deleted only after a question
    await wrapper.get('[data-testid="pf2e-add-attack-btn"]').trigger('click');
    await flushPromises();
    const field = wrapper.get('[data-testid="pf2e-attack-choice"] input');
    await field.trigger('focus');
    await field.setValue('Polearm');
    await field.trigger('keydown', { key: 'Enter' });
    await wrapper.get('form.pcp-adding').trigger('submit');
    await flushPromises();
    const custom = () => (getDoc().system['proficiencies'] as { custom: unknown[] }).custom;
    expect(custom()).toEqual([{ slug: 'weapon-group-polearm', rank: 0 }]);
    await wrapper.get('[data-testid="pf2e-attack-weapon-group-polearm"] select').setValue('2');
    expect(custom()).toEqual([{ slug: 'weapon-group-polearm', rank: 2 }]);

    // Tab 7: Feats -> Free Archetype group visible & empty slot magnifying glass opens filtered browser
    await clickTab(wrapper, 'feats');
    expect(wrapper.find('[data-testid="pf2e-feat-group-archetype"]').exists()).toBe(true);
    await wrapper.get('[data-testid="pf2e-feat-slot-browse-archetype-2"]').trigger('click');
    expect(compendiumCalls.at(-1)).toEqual({
      tab: 'feats',
      filters: {
        featCategories: ['class'],
        traits: ['dedication'],
        omitTraits: [],
        traitMode: 'or',
        maxLevel: 2,
      },
    });

    // Tab 8: Effects -> Add Condition, Sustained toggle, Roll Affliction Save
    await clickTab(wrapper, 'effects');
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
    await clickTab(wrapper, 'biography');
    expect(wrapper.find('[data-testid="pf2e-gm-notes-card"]').exists()).toBe(true);

    wrapper.unmount();
  });
});
