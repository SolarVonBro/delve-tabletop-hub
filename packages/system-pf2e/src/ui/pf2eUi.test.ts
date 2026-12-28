// @vitest-environment happy-dom
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
  type ItemDocument,
  type MessageDictionary,
} from '@delve/shared';
import {
  PluginManager,
  type CompendiumBrowserContext,
  type CompendiumBrowserFilter,
  type SheetChatCardRequest,
  type SheetContext,
  type SheetRollRequest,
} from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { createSystemPlugin } from '../bundleEntry.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from './i18n/pf2eUiMessages.js';
import { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';
import Pf2eCharacterSheet from './Pf2eCharacterSheet.vue';
import Pf2eCompendiumBrowser from './Pf2eCompendiumBrowser.vue';
import Pf2eNpcSheet from './Pf2eNpcSheet.vue';
import Pf2eItemSheet from './Pf2eItemSheet.vue';

// happy-dom replaces `import.meta.url`; tests run from the repository root.
const UI_DIR = join(process.cwd(), 'packages', 'system-pf2e', 'src', 'ui');

function walkFiles(dir: string, predicate: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, predicate));
    else if (predicate(entry.name)) out.push(full);
  }
  return out;
}

function flatKeys(obj: MessageDictionary, prefix = ''): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.push(path);
    else out.push(...flatKeys(v as MessageDictionary, path));
  }
  return out.sort();
}

function makeUi(locale: 'ru' | 'en' = 'en') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

function fighter(): ActorDocument {
  return createDocument('Actor', {
    name: 'Ilya the Wayfarer',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: { player1: OWNERSHIP_LEVELS.OWNER } },
    items: [
      createDocument('Item', {
        name: 'Longsword',
        type: 'weapon',
        system: {
          slug: 'longsword',
          category: 'martial',
          group: 'sword',
          carryType: 'held',
          damage: { dice: 1, die: 'd8', damageType: 'slashing' },
          traits: { value: ['versatile-p'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        id: 'arcane',
        name: 'Arcane Spellcasting',
        type: 'spellcastingEntry',
        system: {
          tradition: 'arcane',
          preparedType: 'prepared',
          slots: {
            '0': { value: 1, max: 1, preparedIds: ['ignition'] },
            '1': { value: 2, max: 2, preparedIds: ['barrage', 'barrage'] },
          },
        },
      }),
      createDocument('Item', {
        id: 'barrage',
        name: 'Force Barrage',
        type: 'spell',
        system: {
          entryId: 'arcane',
          slug: 'force-barrage',
          rank: 1,
          time: '1',
          damage: { 0: { formula: '1d4+1', type: 'force' } },
        },
      }),
      createDocument('Item', {
        id: 'ignition',
        name: 'Ignition',
        type: 'spell',
        system: {
          entryId: 'arcane',
          slug: 'ignition',
          rank: 1,
          isCantrip: true,
          time: '2',
          damage: { 0: { formula: '2d4', type: 'fire' } },
          traits: { value: ['attack', 'cantrip', 'fire'], rarity: 'common' },
        },
      }),
    ],
    system: {
      details: { level: 1, keyAttribute: 'str', ancestryHp: 8, classHp: 10 },
      abilities: { str: 4, dex: 2, con: 2, int: 0, wis: 1, cha: 0 },
      attributes: { hp: { value: 20, temp: 0, flatBonus: 0 }, heroPoints: { value: 1, max: 3 } },
      proficiencies: {
        perception: 2,
        saves: { fortitude: 2, reflex: 2, will: 1 },
        attacks: { unarmed: 2, simple: 2, martial: 2, advanced: 1 },
        defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 },
        skills: { athletics: 1 },
      },
    },
  });
}

/** A host double: records what the sheet asks for, applies edits like the client does. */
function makeCtx<T extends ActorDocument | ItemDocument>(
  initial: T,
  opts: { documentType: 'Actor' | 'Item'; editable?: boolean },
) {
  let doc = initial;
  const revision = ref(0);
  const rolls: SheetRollRequest[] = [];
  const cards: SheetChatCardRequest[] = [];
  const updates: Array<Record<string, unknown>> = [];
  const editable = opts.editable ?? true;
  const ctx: SheetContext<T> = {
    documentType: opts.documentType,
    getDocument: () => doc,
    getRawDocument: () => doc,
    revision,
    isGm: false,
    permission: editable ? OWNERSHIP_LEVELS.OWNER : OWNERSHIP_LEVELS.OBSERVER,
    editable,
    isLimited: false,
    locale: ref<'ru' | 'en'>('en'),
    updateDocument: (patch) => {
      updates.push(patch as Record<string, unknown>);
      doc = { ...doc, ...patch } as T;
      revision.value += 1;
    },
    addEmbeddedItem: () => undefined,
    updateEmbeddedItem: (itemId, patch) => {
      const actor = doc as ActorDocument;
      doc = {
        ...actor,
        items: actor.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
      } as T;
      revision.value += 1;
    },
    deleteEmbeddedItem: () => undefined,
    roll: (req) => rolls.push(req),
    postChatCard: (req) => cards.push(req),
    openItemSheet: () => undefined,
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => undefined,
    openCompendium: () => undefined,
    getWorldActors: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: () => undefined,
    handleDrop: () => undefined,
    getExtraTabs: () => [],
  };
  return { ctx, rolls, cards, updates };
}

const openTab = async (wrapper: ReturnType<typeof mount>, id: string): Promise<void> => {
  await wrapper.get(`[data-tab="${id}"]`).trigger('click');
  await flushPromises();
};

describe('PF2e system bundle: sheets, browser and builder through the SDK (phase 19)', () => {
  it('has the same interface keys in Russian and English, and every key used in a sheet exists', () => {
    const ru = flatKeys(pf2eUiMessagesRu);
    const en = flatKeys(pf2eUiMessagesEn);
    expect(ru).toEqual(en);
    const known = new Set(en);
    const missing: string[] = [];
    for (const filePath of walkFiles(UI_DIR, (f) => f.endsWith('.vue'))) {
      const src = readFileSync(filePath, 'utf8');
      for (const m of src.matchAll(/'(pf2e\.\w+\.[\w.-]*\w)'/g)) {
        if (!known.has(m[1]!)) missing.push(`${filePath}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('registers a sheet for all 7 actor types, the item sheet, and the compendium browser', async () => {
    const manager = new PluginManager({ coreVersion: '1.5.0' });
    await manager.installPlugin(createSystemPlugin({ systemIdOverride: 'pf2e' }));
    await manager.enablePlugin('pf2e', 'world-1');
    const reg = manager.registry;
    for (const type of ['character', 'npc', 'hazard', 'loot', 'vehicle', 'familiar', 'party']) {
      expect(reg.resolveSheet('Actor', type)?.types).toEqual([type]);
    }
    expect(reg.resolveSheet('Item', 'weapon')?.id).toBe('pf2e-ui-item');
    expect(reg.resolveSheet('Item', 'spell')?.id).toBe('pf2e-ui-item');
    expect(reg.getCompendiumBrowser()?.id).toBe('pf2e-remaster-browser');
    // Characters are made on the sheet, as in Foundry
    expect(reg.getCharacterBuilder()).toBeNull();

    await manager.disablePlugin('pf2e', 'world-1');
    expect(reg.resolveSheet('Actor', 'character')).toBeNull();
    expect(reg.getCompendiumBrowser()).toBeNull();
  });

  it('character sheet: a Strike rolls to chat with the modifier breakdown, MAP and damage', async () => {
    const { ctx, rolls } = makeCtx(fighter(), { documentType: 'Actor' });
    const wrapper = mount(Pf2eCharacterSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi()] },
    });
    await flushPromises();
    await openTab(wrapper, 'actions');

    const strikeRows = wrapper.findAll('[data-testid="pf2e-strike-row"]');
    expect(strikeRows.length).toBeGreaterThan(0);
    expect(wrapper.text()).toContain('Longsword');

    await wrapper.get('[data-testid="pf2e-strike-roll-1"]').trigger('click');
    const first = rolls.at(-1)!;
    expect(first.kind).toBe('attack');
    expect(first.check).toMatchObject({ action: 'strike', variant: 'melee' });
    expect(first.check).not.toHaveProperty('map');
    expect(first.formula).toMatch(/^1d20 [+-] \d+$/);
    expect(first.damageFormula).toBeTruthy();
    expect(first.modifiers?.length).toBeGreaterThan(0);
    const sum = (first.modifiers ?? [])
      .filter((m) => !m.suppressed)
      .reduce((acc, m) => acc + m.modifier, 0);
    expect(Number(first.formula.replace(/^1d20 ([+-]) (\d+)$/, '$1$2'))).toBe(sum);

    // Second attack carries the multiple attack penalty as its own line.
    await strikeRows[0]!.get('[data-testid="pf2e-strike-roll-2"]').trigger('click');
    const second = rolls.at(-1)!;
    expect(
      second.modifiers?.some((m) => m.slug === 'multiple-attack-penalty' && m.modifier === -5),
    ).toBe(true);
    expect(second.check).toMatchObject({ action: 'strike', item: first.check?.item, map: 1 });
    wrapper.unmount();
  });

  it('character sheet: a spell spends its slot; only the card of an attack spell offers the attack', async () => {
    const { ctx, rolls, cards } = makeCtx(fighter(), { documentType: 'Actor' });
    const wrapper = mount(Pf2eCharacterSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi()] },
    });
    await flushPromises();
    await openTab(wrapper, 'spellcasting');
    const rowOf = (name: string) =>
      wrapper
        .findAll('[data-testid="pf2e-spell-row"]')
        .find((row) => row.text().includes(name))
        ?.find('[data-testid="pf2e-cast-spell-btn"]');

    // Force Barrage has no `attack` trait: a card with its damage, never a spell attack roll.
    await rowOf('Force Barrage')!.trigger('click');
    expect(rolls).toHaveLength(0);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.title).toContain('Force Barrage');
    expect(cards[0]!.damageFormula).toBe('{(1d4 + 1)[force]}');
    expect(cards[0]!.actions ?? []).toHaveLength(0);
    const entry = (ctx.getDocument() as ActorDocument).items.find(
      (i) => i.type === 'spellcastingEntry',
    )!;
    expect((entry.system['slots'] as Record<string, { value: number }>)['1']!.value).toBe(1);

    // Ignition is an attack cantrip: its card rolls the attack and the damage, no slot is spent.
    await rowOf('Ignition')!.trigger('click');
    expect(rolls).toHaveLength(0);
    expect(cards[1]!.title).toContain('Ignition');
    expect(cards[1]!.damageFormula).toBe('{2d4[fire]}');
    expect(cards[1]!.actions!.map((a) => a.actionId)).toEqual(
      [0, 1, 2].map((step) => expect.stringContaining(`card:spell-attack:${step}:`)),
    );
    const after = (ctx.getDocument() as ActorDocument).items.find(
      (i) => i.type === 'spellcastingEntry',
    )!;
    expect((after.system['slots'] as Record<string, { value: number }>)['1']!.value).toBe(1);
    wrapper.unmount();
  });

  it('read-only viewers get no edit controls on the character sheet', async () => {
    const { ctx, updates } = makeCtx(fighter(), { documentType: 'Actor', editable: false });
    const wrapper = mount(Pf2eCharacterSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi()] },
    });
    await flushPromises();
    expect(wrapper.find('[data-testid="pf2e-manage-tabs"]').exists()).toBe(false);
    for (const id of wrapper.findAll('[data-tab]').map((tab) => tab.attributes('data-tab')!)) {
      await openTab(wrapper, id);
      for (const input of wrapper.findAll('input')) await input.setValue('5');
    }
    expect(updates).toEqual([]);
    wrapper.unmount();
  });

  it('NPC sheet rolls its strikes and saves with modifiers', async () => {
    const npc = createDocument('Actor', {
      name: 'Bridge Warden',
      type: 'npc',
      items: [
        createDocument('Item', {
          name: 'Halberd',
          type: 'melee',
          system: {
            bonus: 10,
            damageRolls: [{ damage: '1d10+4', damageType: 'piercing' }],
            traits: { value: ['reach'], rarity: 'common' },
          },
        }),
      ],
      system: {
        details: { level: 2 },
        attributes: {
          ac: 18,
          hp: { value: 30, max: 30, temp: 0, details: '' },
          perception: 8,
          saves: { fortitude: 9, reflex: 7, will: 6, details: '' },
        },
      },
    });
    const { ctx, rolls } = makeCtx(npc, { documentType: 'Actor' });
    const wrapper = mount(Pf2eNpcSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi()] },
    });
    await flushPromises();
    expect(wrapper.text()).toContain('Halberd');
    const buttons = wrapper.findAll('button').filter((b) => /\+10/.test(b.text()));
    expect(buttons.length).toBeGreaterThan(0);
    await buttons[0]!.trigger('click');
    expect(rolls.at(-1)!.formula).toBe('1d20 + 10');
    expect(rolls.at(-1)!.damageFormula).toContain('1d10');
    wrapper.unmount();
  });

  it('item sheet edits go through updateDocument', async () => {
    const sword = createDocument('Item', {
      name: 'Longsword',
      type: 'weapon',
      system: {
        category: 'martial',
        damage: { dice: 1, die: 'd8', damageType: 'slashing' },
      },
    });
    const { ctx, updates } = makeCtx(sword, { documentType: 'Item' });
    const wrapper = mount(Pf2eItemSheet as Component, {
      props: { ctx },
      global: { plugins: [makeUi('ru')] },
    });
    await flushPromises();
    const nameInput = wrapper.find('input');
    await nameInput.setValue('Длинный меч +1');
    await nameInput.trigger('change');
    expect(updates.length).toBeGreaterThan(0);
    wrapper.unmount();
  });

  it('compendium store loads lazily and seeds a full-text backend once per version', async () => {
    const seeded: string[] = [];
    let stored: unknown[] = [];
    const backend = {
      backend: 'sqlite-fts5' as const,
      getSeededVersion: async () => seeded.at(-1) ?? null,
      seedPack: async (_k: string, v: string, records: readonly unknown[]) => {
        seeded.push(v);
        stored = [...records];
      },
      search: async (_k: string, q: { text?: string }) =>
        (stored as Array<{ name: string; altName?: string; payload: Record<string, unknown> }>)
          .filter((r) =>
            `${r.name} ${r.altName ?? ''}`.toLowerCase().includes((q.text ?? '').toLowerCase()),
          )
          .map((r) => ({ ...r, id: String(r.payload['id']), type: 'x' })),
      count: async () => stored.length,
    };
    const store = new LazyPf2eCompendiumStore({ backend, versionStamp: '1.5.0' });
    expect(store.isLoaded()).toBe(false);
    const first = await store.ensureLoaded();
    expect(first.backend).toBe('sqlite-fts5');
    expect(first.count).toBeGreaterThan(0);
    await store.ensureLoaded();
    // The stamp names the content, search schema and exact casting-time data: record changes reseed FTS.
    expect(seeded).toHaveLength(1);
    expect(seeded[0]).toMatch(/^1\.5\.0\+core\+search-v3\+ct:index:[0-9a-f]{32}$/);

    const anyName = (stored[0] as { altName: string }).altName.split(' ')[0]!;
    const res = await store.searchEntries({ text: anyName, limit: 10 });
    expect(res.backend).toBe('sqlite-fts5');
    expect(res.entries.length).toBeGreaterThan(0);

    const inst = await store.instantiateEntry(res.entries[0]!.id, 'en');
    expect(inst?.doc.name).toBeTruthy();
  });

  it('the bundle shares the host storage adapter type without importing client code', () => {
    // Guard: the system's UI imports only Vue, @delve/ui, @delve/shared, @delve/sdk and its own modules.
    const offenders: string[] = [];
    for (const filePath of walkFiles(
      UI_DIR,
      (f) => /\.(vue|ts)$/.test(f) && !/\.test(kit)?\.ts$/.test(f),
    )) {
      const src = readFileSync(filePath, 'utf8');
      for (const m of src.matchAll(/from '([^']+)'/g)) {
        const spec = m[1]!;
        if (
          spec.startsWith('.') ||
          ['vue', '@delve/ui', '@delve/shared', '@delve/sdk'].includes(spec)
        )
          continue;
        // The code editor is a file of its own, read when it is opened: nothing else may bring it in
        if (
          /[\\/]codeMirror\.ts$/.test(filePath) &&
          /^(codemirror|@codemirror\/|@lezer\/)/.test(spec)
        )
          continue;
        offenders.push(`${filePath}: ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
    expect(new MemoryStorageAdapter().backend).toBe('memory');
  });

  it('6-tab PF2e Compendium Browser filters by tab/facets, deep-links reactively, posts to chat and imports', async () => {
    const store = new LazyPf2eCompendiumStore();
    const importedActors: ActorDocument[] = [];
    const importedItems: ItemDocument[] = [];
    const spawnedActors: ActorDocument[] = [];
    const chatCards: SheetChatCardRequest[] = [];
    const filterRequest = ref<CompendiumBrowserFilter | null>(null);

    const ctx: CompendiumBrowserContext = {
      locale: ref<'ru' | 'en'>('ru'),
      isGm: true,
      initialTab: 'spells',
      filterRequest,
      importActor: (a) => importedActors.push(a),
      importItem: (i) => importedItems.push(i),
      spawnActorOnScene: (a) => spawnedActors.push(a),
      postChatCard: (c) => chatCards.push(c),
      close: () => undefined,
    };

    const wrapper = mount(Pf2eCompendiumBrowser as Component, {
      props: { ctx, store },
      global: { plugins: [makeUi('ru')] },
    });
    await flushPromises();

    // All 7 tabs render (6 main Foundry tabs + Other)
    for (const tabId of [
      'actions',
      'bestiary',
      'equipment',
      'feats',
      'hazards',
      'spells',
      'other',
    ]) {
      expect(wrapper.find(`[data-testid="pf2e-browser-tab-${tabId}"]`).exists()).toBe(true);
    }

    // Spells tab shows spells including Fireball / Огненный шар
    expect(wrapper.text()).toContain('Огненный шар');

    // Send selected entry to Chat
    await wrapper.get('[data-testid="pf2e-compendium-to-chat"]').trigger('click');
    await flushPromises();
    expect(chatCards).toHaveLength(1);
    expect(chatCards[0]!.img).toContain('systems/pf2e/icons/');

    // Import selected spell to world
    await wrapper.get('[data-testid="pf2e-compendium-import"]').trigger('click');
    await flushPromises();
    expect(importedItems).toHaveLength(1);
    expect(importedItems[0]!.type).toBe('spell');

    // Reactive deep-link jumps directly to Bestiary and spawns an NPC on map
    filterRequest.value = { tab: 'bestiary', filters: { maxLevel: 1 } };
    await flushPromises();
    expect(wrapper.find('[data-testid="pf2e-browser-tab-bestiary"]').classes()).toContain('active');
    const spawnBtn = wrapper.find('[data-testid="pf2e-compendium-spawn"]');
    expect(spawnBtn.exists()).toBe(true);
    await spawnBtn.trigger('click');
    await flushPromises();
    expect(importedActors).toHaveLength(1);
    expect(spawnedActors).toHaveLength(1);

    // Reactive deep-link jumps to Feats pre-filtered by category/level
    filterRequest.value = { tab: 'feats', filters: { featCategory: 'general', maxLevel: 3 } };
    await flushPromises();
    expect(wrapper.find('[data-testid="pf2e-browser-tab-feats"]').classes()).toContain('active');
    expect(wrapper.findAll('[data-testid="pf2e-compendium-entry"]').length).toBeGreaterThan(0);

    wrapper.unmount();
  });
});
