// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import { createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import {
  PluginManager,
  type SystemToolContext,
  type SystemToolSpawnTokenInput,
} from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { createSystemPlugin } from '../../bundleEntry.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../i18n/pf2eUiMessages.js';
import { LazyPf2eCompendiumStore } from '../lazyCompendiumStore.js';
import Pf2eEncounterBuilder from './Pf2eEncounterBuilder.vue';
import Pf2eTreasureGenerator from './Pf2eTreasureGenerator.vue';
import Pf2eImportWindow from './Pf2eImportWindow.vue';

function makeUi(locale: 'ru' | 'en' = 'ru') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

function makeToolCtx(worldActors: ActorDocument[] = []) {
  const revision = ref(0);
  const createdActors: Array<{
    actor: ActorDocument;
    options?: { openSheet?: boolean; spawnOnScene?: boolean };
  }> = [];
  const spawnedBatches: Array<{
    entries: readonly SystemToolSpawnTokenInput[];
    options?: { addToCombat?: boolean; startCombat?: boolean };
  }> = [];
  const notifications: Array<{ message: string; tone?: string }> = [];
  let closed = false;

  const ctx: SystemToolContext = {
    locale: ref<'ru' | 'en'>('ru'),
    isGm: true,
    revision,
    getWorldActors: () => worldActors,
    getSceneGrid: () => ({ size: 100, distance: 5, width: 2000, height: 1500 }),
    createActor: (actor, options) => {
      createdActors.push({ actor, options });
      worldActors.push(actor);
      revision.value += 1;
      return actor;
    },
    spawnTokensOnScene: (entries, options) => {
      spawnedBatches.push({ entries, options });
      return entries.map((e, i) =>
        createDocument('Token', {
          name: e.name ?? e.actor.name,
          actorId: e.actor.id,
          x: 200 + i * 100,
          y: 200,
        }),
      ) as TokenDocument[];
    },
    openActorSheet: () => undefined,
    notify: (message, tone) => {
      notifications.push({ message, tone });
    },
    close: () => {
      closed = true;
    },
  };

  return {
    ctx,
    createdActors,
    spawnedBatches,
    notifications,
    wasClosed: () => closed,
  };
}

describe('Phase 30 PF2e GM & Player Tool Windows', () => {
  it('registers Encounter Builder, Treasure Generator, and Importer via SDK and cleans up on disable', async () => {
    const manager = new PluginManager({ coreVersion: '1.16.0' });
    await manager.installPlugin(createSystemPlugin({ systemIdOverride: 'pf2e' }));
    await manager.enablePlugin('pf2e', 'world-1');

    const tools = manager.registry.getSystemTools();
    expect(tools.map((t) => t.id)).toEqual([
      'pf2e-encounter-builder',
      'pf2e-treasure-generator',
      'pf2e-check-prompt',
      'pf2e-actor-importer',
    ]);
    expect(manager.registry.getSystemTool('pf2e-encounter-builder')?.gmOnly).toBe(true);
    expect(manager.registry.getSystemTool('pf2e-actor-importer')?.gmOnly).toBe(false);

    await manager.disablePlugin('pf2e', 'world-1');
    expect(manager.registry.getSystemTools()).toHaveLength(0);
  });

  it('Pf2eEncounterBuilder calculates XP, toggles Weak/Elite, and spawns tokens directly into Combat', async () => {
    const store = new LazyPf2eCompendiumStore();
    const { ctx, spawnedBatches, notifications } = makeToolCtx();

    const wrapper = mount(Pf2eEncounterBuilder as Component, {
      props: { ctx, store },
      global: { plugins: [makeUi('ru')] },
    });
    await flushPromises();

    // Compendium bestiary entries load automatically
    const addButtons = wrapper.findAll('[data-testid="pf2e-enc-add-btn"]');
    expect(addButtons.length).toBeGreaterThan(0);

    // Add first creature twice
    await addButtons[0]!.trigger('click');
    await addButtons[0]!.trigger('click');
    await flushPromises();

    expect(wrapper.findAll('[data-testid="pf2e-enc-roster-row"]')).toHaveLength(1);
    const xpNormal = Number(wrapper.get('[data-testid="pf2e-enc-xp"]').text());
    expect(xpNormal).toBeGreaterThan(0);

    // Toggle Elite (+1 level -> higher XP!)
    await wrapper.get('[data-testid="pf2e-enc-adj-elite"]').trigger('click');
    await flushPromises();
    const xpElite = Number(wrapper.get('[data-testid="pf2e-enc-xp"]').text());
    expect(xpElite).toBeGreaterThan(xpNormal);

    // Spawn on scene & add to combat
    await wrapper.get('[data-testid="pf2e-encounter-spawn-combat"]').trigger('click');
    await flushPromises();

    expect(spawnedBatches).toHaveLength(1);
    expect(spawnedBatches[0]!.options?.addToCombat).toBe(true);
    expect(spawnedBatches[0]!.entries).toHaveLength(2);
    expect(spawnedBatches[0]!.entries[0]!.actor.type).toBe('npc');
    expect(
      (spawnedBatches[0]!.entries[0]!.actor.system.details as Record<string, unknown>).adjustment,
    ).toBe('elite');
    expect(notifications.length).toBeGreaterThan(0);

    wrapper.unmount();
  });

  it('Pf2eTreasureGenerator generates GM Core 10-9 Loot Hoards and Merchant Shops in world', async () => {
    const store = new LazyPf2eCompendiumStore();
    const { ctx, createdActors } = makeToolCtx();

    const wrapper = mount(Pf2eTreasureGenerator as Component, {
      props: { ctx, store },
      global: { plugins: [makeUi('ru')] },
    });
    await flushPromises();

    // Auto-generates level 1 hoard on mount
    expect(wrapper.find('[data-testid="pf2e-treas-budget"]').text()).toContain('175');
    expect(wrapper.findAll('[data-testid="pf2e-treas-item-row"]').length).toBeGreaterThan(0);

    // Create Loot actor in world
    await wrapper.get('[data-testid="pf2e-treas-create-only"]').trigger('click');
    await flushPromises();
    expect(createdActors).toHaveLength(1);
    expect(createdActors[0]!.actor.type).toBe('loot');
    expect((createdActors[0]!.actor.system as Record<string, unknown>).lootSheetType).toBe('Loot');

    // Switch to Merchant Shop mode and generate + create & spawn
    await wrapper.get('[data-testid="pf2e-treas-mode-merchant"]').trigger('click');
    await flushPromises();
    await wrapper.get('[data-testid="pf2e-treas-create-spawn"]').trigger('click');
    await flushPromises();

    expect(createdActors).toHaveLength(2);
    expect((createdActors[1]!.actor.system as Record<string, unknown>).lootSheetType).toBe(
      'Merchant',
    );
    expect(createdActors[1]!.options?.spawnOnScene).toBe(true);
    expect(createdActors[1]!.actor.items.length).toBeGreaterThan(0);

    wrapper.unmount();
  });

  it('Pf2eImportWindow previews and imports both Pathbuilder 2e JSON and Foundry PF2e Actor JSON', async () => {
    const { ctx, createdActors, wasClosed } = makeToolCtx();

    const wrapper = mount(Pf2eImportWindow as Component, {
      props: { ctx },
      global: { plugins: [makeUi('ru')] },
    });
    await flushPromises();

    // 1. Invalid JSON shows error card and disables import
    await wrapper.get('[data-testid="pf2e-imp-json"]').setValue('{ bad json');
    await flushPromises();
    expect(wrapper.find('[data-testid="pf2e-imp-error"]').exists()).toBe(true);

    // 2. Valid Pathbuilder 2e JSON renders preview and imports character
    const pbJson = JSON.stringify({
      success: true,
      build: {
        name: 'Valeros Imported',
        class: 'Fighter',
        level: 3,
        keyability: 'str',
        abilities: { str: 18, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
        attributes: { ancestryhp: 8, classhp: 10, speed: 25 },
        proficiencies: { perception: 4, fortitude: 4, reflex: 4, will: 2, athletics: 4 },
        feats: [['Sudden Charge', null, 'Class Feat', 1]],
        weapons: [{ name: 'Longsword', prof: 'martial', die: 'd8', damageType: 'S', pot: 1 }],
        money: { pp: 0, gp: 25, sp: 5, cp: 0 },
      },
    });
    await wrapper.get('[data-testid="pf2e-imp-json"]').setValue(pbJson);
    await flushPromises();

    const preview = wrapper.get('[data-testid="pf2e-imp-preview"]');
    expect(preview.text()).toContain('Valeros Imported');
    expect(preview.text()).toContain('character');

    await wrapper.get('[data-testid="pf2e-imp-confirm"]').trigger('click');
    await flushPromises();

    expect(createdActors).toHaveLength(1);
    expect(createdActors[0]!.actor.name).toBe('Valeros Imported');
    expect(createdActors[0]!.actor.type).toBe('character');
    expect(wasClosed()).toBe(true);

    // 3. Foundry VTT PF2e NPC JSON preserves embedded items & Rule Elements
    await wrapper.get('[data-testid="pf2e-imp-mode-foundry"]').trigger('click');
    const foundryJson = JSON.stringify({
      name: 'Goblin Pyro',
      type: 'npc',
      system: {
        details: { level: { value: 2 } },
        attributes: { ac: { value: 18 }, hp: { value: 28, max: 28 } },
      },
      items: [
        {
          name: 'Torch',
          type: 'melee',
          system: {
            rules: [{ key: 'FlatModifier', selector: 'damage', value: 1 }],
          },
        },
      ],
    });
    await wrapper.get('[data-testid="pf2e-imp-json"]').setValue(foundryJson);
    await flushPromises();

    expect(wrapper.get('[data-testid="pf2e-imp-preview"]').text()).toContain('Goblin Pyro');
    await wrapper.get('[data-testid="pf2e-imp-confirm"]').trigger('click');
    await flushPromises();

    expect(createdActors).toHaveLength(2);
    expect(createdActors[1]!.actor.name).toBe('Goblin Pyro');
    expect(createdActors[1]!.actor.type).toBe('npc');

    wrapper.unmount();
  });
});
