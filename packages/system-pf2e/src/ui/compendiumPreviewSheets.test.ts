// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import {
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
  type ItemDocument,
} from '@delve/shared';
import {
  ExtensionRegistry,
  type SheetChatCardRequest,
  type SheetContext,
  type SheetRollRequest,
} from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { PF2E_I18N_EN, PF2E_I18N_RU } from '../constants/index.js';
import { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from './i18n/pf2eUiMessages.js';
import DocumentSheetWindow from '../../../../apps/client/src/components/windows/DocumentSheetWindow.vue';
import Pf2eItemSheet from './Pf2eItemSheet.vue';
import Pf2eNpcSheet from './Pf2eNpcSheet.vue';
import Pf2eHazardSheet from './Pf2eHazardSheet.vue';
import Pf2eVehicleSheet from './Pf2eVehicleSheet.vue';
import Pf2eFamiliarSheet from './Pf2eFamiliarSheet.vue';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { actOnSheet } from './sheetRolls.js';

function makeUi(locale: 'ru' | 'en' = 'ru') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', PF2E_I18N_RU);
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

function makeRegistry(): ExtensionRegistry {
  const registry = new ExtensionRegistry();
  registry.registerSheet('test', {
    id: 'test-item',
    documentType: 'Item',
    label: 'Item',
    isDefault: true,
    component: Pf2eItemSheet,
  });
  for (const [type, component] of [
    ['npc', Pf2eNpcSheet],
    ['hazard', Pf2eHazardSheet],
    ['vehicle', Pf2eVehicleSheet],
    ['familiar', Pf2eFamiliarSheet],
  ] as const) {
    registry.registerSheet('test', {
      id: `test-${type}`,
      documentType: 'Actor',
      types: [type],
      label: type,
      isDefault: true,
      component: component as Component,
    });
  }
  return registry;
}

function makePreviewCtx<T extends ActorDocument | ItemDocument>(
  doc: T,
  opts: { documentType: 'Actor' | 'Item'; isGm?: boolean; locale?: 'ru' | 'en' },
) {
  const rolls: SheetRollRequest[] = [];
  const cards: SheetChatCardRequest[] = [];
  const updates: unknown[] = [];
  const setupError = 'updateDocument must not be called in preview';
  const openedItems: ItemDocument[] = [];
  const compendiumCalls: unknown[] = [];
  const ctx: SheetContext<T> = {
    documentType: opts.documentType,
    getDocument: () => doc,
    getRawDocument: () => doc,
    revision: { value: 0 },
    isGm: opts.isGm ?? true,
    permission: OWNERSHIP_LEVELS.OBSERVER,
    editable: false,
    isLimited: false,
    isCompendiumPreview: true,
    locale: ref<'ru' | 'en'>(opts.locale ?? 'ru'),
    parentActorId: null,
    updateDocument: (patch) => {
      updates.push(patch);
    },
    addEmbeddedItem: (item) => updates.push(item),
    updateEmbeddedItem: () => updates.push(setupError),
    deleteEmbeddedItem: () => updates.push(setupError),
    roll: (req) => rolls.push(req),
    postChatCard: (req) => cards.push(req),
    openItemSheet: (item) => openedItems.push(item),
    openPrototypeTokenConfig: () => updates.push('prototype'),
    openOwnership: () => updates.push('ownership'),
    openCompendium: (filter) => compendiumCalls.push(filter),
    getWorldActors: () => [],
    getWorldItems: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: () => updates.push('assign'),
    handleDrop: () => updates.push('drop'),
    getExtraTabs: () => [],
  };
  return { ctx, rolls, cards, updates, openedItems, compendiumCalls };
}

async function mountPreview<T extends ActorDocument | ItemDocument>(
  doc: T,
  opts: { documentType: 'Actor' | 'Item'; isGm?: boolean; locale?: 'ru' | 'en' },
) {
  const registry = makeRegistry();
  const host = makePreviewCtx(doc, opts);
  const wrapper = mount(DocumentSheetWindow, {
    props: {
      ctx: host.ctx,
      registry,
      windowId: 'preview-window',
    },
    global: { plugins: [makeUi(opts.locale ?? 'ru')], stubs: { teleport: true } },
  });
  await flushPromises();
  return { ...host, wrapper, registry };
}

describe('PF2e item and actor sheets in read-only compendium preview', () => {
  it('renders every supported Item subtype with its real sheet, tabs and without edit/chat/ownership controls', async () => {
    const store = new LazyPf2eCompendiumStore();
    await store.ensureLoaded();
    const entries = [
      'core-spell-fireball',
      'core-wpn-longsword',
      'core-arm-breastplate',
      'core-shd-steel',
      'core-cons-healing-minor',
      'core-bp-spacious-pouch-1',
      'core-feat-toughness',
      'core-anc-human',
      'core-her-versatile',
      'core-bg-warrior',
      'core-cls-fighter',
      'core-deity-sarenrae',
      'core-aff-giant-centipede-venom',
    ];
    for (const entryId of entries) {
      const inst = await store.instantiateEntry(entryId, 'ru');
      expect(inst?.kind, entryId).toBe('Item');
      if (inst?.kind !== 'Item') continue;
      const doc = inst.doc;
      const snapshot = JSON.stringify(doc);
      const cachedSnapshot = JSON.stringify(store.compendium.getById(entryId));
      const host = await mountPreview(doc, { documentType: 'Item', isGm: true, locale: 'ru' });
      expect(host.wrapper.text(), entryId).toContain(doc.name);
      expect(host.wrapper.find('[data-testid="pf2e-item-to-chat"]').exists()).toBe(false);
      expect(host.wrapper.find('[aria-label="Права доступа"]').exists()).toBe(false);
      expect(host.wrapper.find('.pf2e-name-title').exists()).toBe(true);
      expect(host.wrapper.find('[data-testid="pf2e-item-trait-add"]').exists()).toBe(false);
      expect(host.wrapper.find('[data-testid="pf2e-rule-visual-save"]').exists()).toBe(false);

      const tabs = host.wrapper.findAll('.dui-tabs .tab');
      const physical = [
        'weapon',
        'armor',
        'shield',
        'consumable',
        'backpack',
        'equipment',
        'ammo',
        'book',
        'treasure',
        'kit',
      ].includes(doc.type);
      expect(tabs).toHaveLength(physical ? 4 : 3);
      expect(tabs[0]!.text()).toBe('Описание');
      if (physical) expect(tabs[2]!.text()).toBe('Мистификация');
      await tabs[1]!.trigger('click');
      await flushPromises();
      expect(host.wrapper.html()).toContain('pf2e-scroll');
      await tabs[physical ? 3 : 2]!.trigger('click');
      await flushPromises();
      expect(host.wrapper.findAll('[data-testid="rule-card"]').length).toBe(
        doc.system.rules?.length ?? 0,
      );
      if ((doc.system.rules?.length ?? 0) > 0) {
        // The Foundry-compatible rules UI shows the localized rule card rather than the raw key.
        expect(host.wrapper.find('[data-testid="rule-card"]').text().trim().length).toBeGreaterThan(
          0,
        );
      }

      // Read-only preview never edits or rolls; the temporary document keeps its data.
      expect(host.rolls).toEqual([]);
      expect(host.cards).toEqual([]);
      expect(host.updates).toEqual([]);
      expect(JSON.stringify(doc)).toBe(snapshot);
      expect(JSON.stringify(store.compendium.getById(entryId))).toBe(cachedSnapshot);
      host.wrapper.unmount();
    }
    store.dispose();
  });

  it('hides GM-only preview sections from a Player and keeps the public sheet readable', async () => {
    const store = new LazyPf2eCompendiumStore();
    await store.ensureLoaded();
    const inst = await store.instantiateEntry('core-spell-fireball', 'en');
    expect(inst?.kind).toBe('Item');
    if (inst?.kind !== 'Item') return;
    const host = await mountPreview(inst.doc, { documentType: 'Item', isGm: false, locale: 'en' });
    expect(host.wrapper.text()).toContain(inst.doc.name);
    expect(host.wrapper.find('[data-testid="pf2e-item-gm-notes"]').exists()).toBe(false);
    expect(host.wrapper.find('[aria-label="Ownership"]').exists()).toBe(false);
    expect(host.wrapper.find('[data-testid="pf2e-item-to-chat"]').exists()).toBe(false);
    host.wrapper.unmount();
    store.dispose();
  });

  it('never calls the global HUD automation or roll/chat callbacks from a preview action', () => {
    const actor = createDocument('Actor', { name: 'Guard', type: 'npc' });
    const host = makePreviewCtx(actor, { documentType: 'Actor' });
    const hudSpy = vi.spyOn(PF2E_TOKEN_HUD_PROVIDER, 'onHudAction');
    actOnSheet(host.ctx, 'use-action:guard');
    actOnSheet(host.ctx, 'strike-to-chat:guard');
    expect(hudSpy).not.toHaveBeenCalled();
    expect(host.rolls).toEqual([]);
    expect(host.cards).toEqual([]);
    hudSpy.mockRestore();
  });

  it('opens a NPC with its embedded Item from the temporary Actor, disables rolls and hides ownership/spawn', async () => {
    const embedded = createDocument('Item', {
      name: 'Goblin Blade',
      type: 'melee',
      system: {
        weaponType: 'melee',
        bonus: 8,
        traits: { value: ['agile', 'finesse'], rarity: 'common' },
        damageRolls: [{ damage: '1d6', damageType: 'slashing' }],
      },
    });
    const npc = createDocument('Actor', {
      name: 'Bridge Warden',
      type: 'npc',
      items: [embedded],
      system: {
        details: { level: 2, languages: ['goblin'], source: 'Monster Core' },
        traits: { value: ['goblin', 'humanoid'], rarity: 'common', size: 'sm' },
        abilities: { str: 2, dex: 3, con: 1, int: 0, wis: -1, cha: 1 },
        attributes: {
          ac: 18,
          hp: { value: 30, max: 30, temp: 0, details: '' },
          perception: 8,
          saves: { fortitude: 9, reflex: 7, will: 6, details: '' },
          speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        },
        skills: {},
      },
    });
    const host = await mountPreview(npc, { documentType: 'Actor', isGm: true, locale: 'en' });
    expect(host.wrapper.find('.pf2e-sheet').exists()).toBe(true);
    expect(host.wrapper.text()).toContain(npc.name);
    expect(host.wrapper.text()).toContain('Goblin');
    const hpInput = host.wrapper.get('[data-testid="pf2e-hp-input"]');
    expect(hpInput.attributes('disabled')).toBeDefined();
    expect((hpInput.element as HTMLInputElement).value).toBe('30');
    expect(host.wrapper.find('[data-testid="pf2e-npc-max-hp"]').exists()).toBe(true);
    expect(host.wrapper.find('[data-testid="pf2e-npc-ac"]').exists()).toBe(true);
    expect(host.wrapper.find('[aria-label="Ownership"]').exists()).toBe(false);
    expect(host.wrapper.text()).not.toContain('Place Token');

    // Embedded Item comes from the temporary Actor, not from a world collection.
    const openBtn = host.wrapper.get('[data-testid="pf2e-npc-strike-open"]');
    expect(openBtn.exists()).toBe(true);
    await openBtn.trigger('click');
    expect(host.openedItems).toHaveLength(1);
    expect(host.openedItems[0]!.id).toBe(npc.items[0]!.id);
    expect(host.openedItems[0]!.name).toBe(npc.items[0]!.name);

    const rollBtn = host.wrapper.get('[data-testid="pf2e-npc-strike-roll-1"]');
    expect(rollBtn.attributes('disabled')).toBeDefined();
    await rollBtn.trigger('click');
    expect(host.rolls).toEqual([]);
    const chatBtn = host.wrapper.get('[data-testid="pf2e-npc-strike"] .icon');
    expect(chatBtn.attributes('disabled')).toBeDefined();
    await chatBtn.trigger('click');
    expect(host.cards).toEqual([]);

    const tabs = host.wrapper.findAll('.dui-tabs .tab');
    expect(tabs.length).toBeGreaterThanOrEqual(5);
    for (const tab of tabs) {
      await tab.trigger('click');
      await flushPromises();
    }
    expect(host.updates).toEqual([]);
    expect(host.rolls).toEqual([]);
    host.wrapper.unmount();
  });

  it('opens a Hazard read-only with stats, enricher text and disabled roll/ownership controls', async () => {
    const store = new LazyPf2eCompendiumStore();
    await store.ensureLoaded();
    const inst = await store.instantiateEntry('core-haz-scythe-blades', 'en');
    expect(inst?.kind).toBe('Actor');
    if (inst?.kind !== 'Actor') return;
    const hazard = inst.doc;
    const host = await mountPreview(hazard, { documentType: 'Actor', isGm: true, locale: 'en' });
    expect(host.wrapper.find('[data-testid="pf2e-hazard-sheet"]').exists()).toBe(true);
    expect(host.wrapper.text()).toContain(hazard.name);
    expect(host.wrapper.find('[data-testid="pf2e-hazard-stealth-dc"]').exists()).toBe(true);
    expect(host.wrapper.find('[data-testid="pf2e-hazard-description"]').exists()).toBe(true);
    expect(host.wrapper.find('.delve-check-btn').exists()).toBe(true);
    expect(host.wrapper.find('[aria-label="Ownership"]').exists()).toBe(false);
    expect(
      host.wrapper.find('[data-testid="pf2e-hazard-roll-init"]').attributes('disabled'),
    ).toBeDefined();
    await host.wrapper.get('[data-testid="pf2e-hazard-roll-init"]').trigger('click');
    expect(host.rolls).toEqual([]);
    expect(host.updates).toEqual([]);
    host.wrapper.unmount();
    store.dispose();
  });

  it('opens a Vehicle read-only with tabs, stats and disabled spawn/roll controls', async () => {
    const store = new LazyPf2eCompendiumStore();
    await store.ensureLoaded();
    const inst = await store.instantiateEntry('core-veh-rowboat', 'en');
    expect(inst?.kind).toBe('Actor');
    if (inst?.kind !== 'Actor') return;
    const vehicle = inst.doc;
    const host = await mountPreview(vehicle, { documentType: 'Actor', isGm: true, locale: 'en' });
    expect(host.wrapper.find('[data-testid="pf2e-vehicle-sheet"]').exists()).toBe(true);
    expect(host.wrapper.text()).toContain(vehicle.name);
    expect(host.wrapper.find('[data-testid="pf2e-vehicle-spawn-token"]').exists()).toBe(false);
    expect(host.wrapper.find('[aria-label="Ownership"]').exists()).toBe(false);
    const collision = host.wrapper.find('[data-testid="pf2e-vehicle-collision-btn"]');
    if (collision.exists()) expect(collision.attributes('disabled')).toBeDefined();
    const piloting = host.wrapper.get('[data-testid="pf2e-vehicle-piloting-btn"]');
    expect(piloting.attributes('disabled')).toBeDefined();
    await piloting.trigger('click');
    expect(host.cards).toEqual([]);

    for (const tab of ['actions', 'inventory', 'description', 'effects', 'details']) {
      const tabBtn = host.wrapper.find(`[data-testid="pf2e-vehicle-tab-${tab}"]`);
      expect(tabBtn.exists(), tab).toBe(true);
      await tabBtn.trigger('click');
      await flushPromises();
    }
    expect(host.updates).toEqual([]);
    expect(host.rolls).toEqual([]);
    host.wrapper.unmount();
    store.dispose();
  });

  it('opens a Familiar read-only from a temporary Actor and opens its embedded effect sheet', async () => {
    const flier = createDocument('Item', {
      name: 'Flier',
      type: 'action',
      system: {
        category: 'familiar',
        actionType: 'passive',
        description:
          '<p>@Check[type:will|dc:12] @UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Fireball}</p>',
        rules: [
          {
            key: 'ActiveEffectLike',
            mode: 'add',
            path: 'system.attributes.familiarAbilities.value',
            value: 1,
          },
        ],
      },
    });
    const effect = createDocument('Item', {
      name: 'Familiar Bless',
      type: 'effect',
      system: { description: '<p>+1 status to attacks.</p>' },
    });
    const owl = createDocument('Actor', {
      name: 'Hoot',
      type: 'familiar',
      items: [flier, effect],
      system: {
        master: { id: null, ability: 'int' },
        details: { creature: 'Snowy Owl' },
        conditions: {},
      },
    });
    const host = await mountPreview(owl, { documentType: 'Actor', isGm: true, locale: 'en' });
    expect(host.wrapper.find('[data-testid="pf2e-familiar-sheet"]').exists()).toBe(true);
    expect(host.wrapper.text()).toContain('Hoot');
    expect(host.wrapper.text()).toContain('Snowy Owl');
    expect(host.wrapper.find('[aria-label="Ownership"]').exists()).toBe(false);
    expect(host.wrapper.find('[data-testid="pf2e-familiar-master-btn"]').exists()).toBe(false);
    expect(host.wrapper.get('[data-testid="pf2e-familiar-creature"]').text()).toBe('Snowy Owl');
    const masterSelect = host.wrapper.get('[data-testid="pf2e-familiar-master-select"] button');
    expect(masterSelect.attributes('disabled')).toBeDefined();

    const actionOpen = host.wrapper.get('[data-testid="pf2e-action-open-sheet"]');
    await actionOpen.trigger('click');
    expect(host.openedItems).toHaveLength(1);
    expect(host.openedItems[0]!.id).toBe(owl.items[0]!.id);
    expect(host.openedItems[0]!.name).toBe(owl.items[0]!.name);
    const actionName = host.wrapper.get('[data-testid="pf2e-action-name"]');
    await actionName.trigger('click');
    await flushPromises();
    const text = host.wrapper.find('.dui-enriched');
    expect(text.exists()).toBe(true);
    if (text.exists()) {
      expect(text.find('.delve-check-btn').exists()).toBe(true);
      expect(text.find('.delve-uuid-link').exists()).toBe(true);
    }

    const openEffect = host.wrapper.find('[data-testid="pf2e-effect-open"]');
    expect(openEffect.exists()).toBe(true);
    await openEffect.trigger('click');
    expect(host.openedItems[1]!.id).toBe(owl.items[1]!.id);
    expect(host.openedItems[1]!.name).toBe(owl.items[1]!.name);
    expect(host.rolls).toEqual([]);
    expect(host.updates).toEqual([]);
    host.wrapper.unmount();
  });
});
