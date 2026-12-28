// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import { OWNERSHIP_LEVELS, type ActorDocument, type ItemDocument } from '@delve/shared';
import type {
  CompendiumBrowserFilter,
  ReceivedItem,
  SheetChatCardRequest,
  SheetContext,
  SheetRollRequest,
} from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { preparePf2eActor } from '../../actors/index.js';
import type { Pf2eCompendiumEntry } from '../../compendium/index.js';
import { pf2eEffectLibrary, removeWithGrants } from '../../effects/index.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { pf2eUiMessagesEn } from '../i18n/pf2eUiMessages.js';
import Pf2eCharacterSheet from '../Pf2eCharacterSheet.vue';
import Pf2eFormulaPicker from './Pf2eFormulaPicker.vue';
import { formulaRefOf } from './craftingSheet.js';

type Raw = Record<string, unknown>;

const uuid = (key: string): string => `Compendium.pf2e.equipment-srd.Item.${key.padEnd(16, 'A')}`;
const entry = (
  key: string,
  category: Pf2eCompendiumEntry['category'],
  level: number,
  gp: number,
  traits: string[] = [],
): Pf2eCompendiumEntry => ({
  id: `fvtt-${key.padEnd(16, 'A')}`,
  documentType: 'Item',
  category,
  slug: key,
  nameEn: key,
  nameRu: key,
  descEn: `<p>About ${key}</p>`,
  descRu: '',
  level,
  rarity: 'common',
  traits,
  source: 'Test',
  rules: [],
  system: { level, price: { value: { gp }, per: 1 } },
});
const ENTRIES = [
  entry('elixir', 'consumable', 1, 3, ['alchemical', 'consumable']),
  entry('sword', 'weapon', 0, 1),
  entry('plate', 'armor', 2, 30),
  entry('frightened', 'condition', 0, 0),
];
beforeEach(() =>
  pf2eEffectLibrary.setSource({
    listCategory: async (category: string) => ENTRIES.filter((e) => e.category === category),
    getEntries: async (ids: readonly string[]) => ENTRIES.filter((e) => ids.includes(e.id)),
    queryItems: async () => [],
  } as never),
);

const make = (type: string, id: string, system: Raw = {}): ItemDocument =>
  createPf2eItem(type as never, id, system as never, { id }) as ItemDocument;
const who = (formulas: string[], items: ItemDocument[] = [], system: Raw = {}): ActorDocument =>
  createPf2eActor(
    'character',
    'Mira',
    {
      details: { level: 3 },
      proficiencies: { skills: { crafting: 1 } },
      crafting: { formulas: formulas.map((it) => ({ uuid: uuid(it) })) },
      ...system,
    } as never,
    items,
  );
const ABILITY = make('feat', 'advanced', {
  rules: [
    {
      key: 'CraftingAbility',
      slug: 'advanced-alchemy',
      label: 'Advanced Alchemy',
      isDailyPrep: true,
      maxSlots: 3,
      craftableItems: ['item:trait:alchemical'],
    },
  ],
});

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  pf2eEffectLibrary.setSource(null);
});

async function open(
  actor: ActorDocument,
  {
    tab = 'crafting',
    isGm = false,
    editable = true,
    panel = '',
  }: { tab?: string; isGm?: boolean; editable?: boolean; panel?: string } = {},
) {
  let doc = actor;
  const revision = ref(0);
  const log = {
    cards: [] as SheetChatCardRequest[],
    rolls: [] as SheetRollRequest[],
    panels: [] as string[],
    browser: [] as (CompendiumBrowserFilter | undefined)[],
    received: [] as ReceivedItem[],
  };
  const change = (patch: Partial<ActorDocument>): void => {
    doc = { ...doc, ...patch };
    revision.value += 1;
  };
  const ctx: SheetContext<ActorDocument> = {
    documentType: 'Actor',
    getDocument: () => preparePf2eActor(doc),
    getRawDocument: () => doc,
    revision,
    isGm,
    permission: editable ? OWNERSHIP_LEVELS.OWNER : OWNERSHIP_LEVELS.OBSERVER,
    editable,
    isLimited: false,
    locale: ref<'ru' | 'en'>('en'),
    updateDocument: (patch) => change(patch as Partial<ActorDocument>),
    addEmbeddedItem: () => undefined,
    receiveItems: async (items) => void log.received.push(...items),
    updateEmbeddedItem: () => undefined,
    deleteEmbeddedItem: (id) => change({ items: removeWithGrants(doc.items, [id]) }),
    roll: (request) => log.rolls.push(request),
    postChatCard: (card) => log.cards.push(card),
    openItemSheet: () => undefined,
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => undefined,
    openCompendium: (filter) => log.browser.push(filter),
    getWorldActors: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: () => undefined,
    handleDrop: () => undefined,
    getExtraTabs: () => [],
    toggleActorPanel: (id, arg) => log.panels.push(`${id}:${arg}`),
  };
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  wrapper = mount((panel ? Pf2eFormulaPicker : Pf2eCharacterSheet) as Component, {
    props: { ctx, ...(panel ? { arg: panel } : {}) },
    global: { plugins: [ui] },
    attachTo: document.body,
  });
  await flushPromises();
  if (!panel) {
    await wrapper.get(`[data-tab="${tab}"]`).trigger('click');
    await flushPromises();
  }
  const byId = (id: string) => wrapper!.get(`[data-testid="${id}"]`);
  const all = (id: string) => wrapper!.findAll(`[data-testid="${id}"]`);
  return { log, byId, all, doc: () => doc };
}
const formulasOf = (actor: ActorDocument): string[] =>
  (actor.system.crafting as { formulas: { uuid: string }[] }).formulas.map((it) => it.uuid);
const drag = (data: Raw) => ({
  dataTransfer: {
    getData: (type: string) => (type === 'application/x-delve-drag' ? JSON.stringify(data) : ''),
  },
});

describe('known formulas', () => {
  it('stand by levels with the DC and the cost of the batch', async () => {
    const { all, byId } = await open(who(['sword', 'elixir', 'plate']));
    expect(all('pf2e-formula-name').map((it) => it.text())).toEqual(['plate', 'elixir', 'sword']);
    expect(all('pf2e-formula-cost').map((it) => it.text())).toEqual(['30 gp', '12 gp', '1 gp']);
    await all('pf2e-craft-increase')[1]!.trigger('click');
    expect(all('pf2e-formula-cost')[1]!.text()).toBe('15 gp');
    await all('pf2e-formula-name')[1]!.trigger('click');
    expect(byId('pf2e-item-text').text()).toContain('About elixir');
  });

  it('are rolled, posted and deleted from the row', async () => {
    const { log, all, doc } = await open(who(['sword', 'elixir']));
    await all('pf2e-craft-formula')[0]!.trigger('click');
    expect(log.rolls[0]).toMatchObject({ label: 'Craft: elixir (Crafting)', dc: 15 });
    await all('pf2e-formula-chat')[0]!.trigger('click');
    expect(log.cards[0]!.title).toBe('elixir');
    await all('pf2e-delete-formula')[0]!.trigger('click', { shiftKey: true });
    expect(formulasOf(doc())).toEqual([uuid('sword')]);
  });

  it('are learnt by a drop of an item, each once', async () => {
    const { byId, doc } = await open(who(['sword']));
    const card = { kind: 'CompendiumEntry', documentType: 'Item', id: ENTRIES[0]!.id };
    await byId('pf2e-formula-book').trigger('drop', drag(card));
    await flushPromises();
    await byId('pf2e-formula-book').trigger('drop', drag(card));
    await flushPromises();
    expect(formulasOf(doc())).toEqual([uuid('sword'), uuid('elixir')]);
  });

  it('are only read by an observer; free crafting is for the GM', async () => {
    const observer = await open(who(['sword']), { editable: false });
    expect(observer.all('pf2e-delete-formula')).toHaveLength(0);
    expect(observer.all('pf2e-free-crafting')).toHaveLength(0);
    expect(observer.byId('pf2e-craft-formula').attributes('disabled')).toBeDefined();
    wrapper!.unmount();
    const gm = await open(who(['sword']), { isGm: true });
    await gm.byId('pf2e-free-crafting').get('input').setValue(true);
    await gm.byId('pf2e-craft-formula').trigger('click');
    expect(gm.log.rolls).toHaveLength(0);
    expect(gm.log.received[0]!.item.name).toBe('sword');
  });
});

describe('calculator', () => {
  it('counts a formula and rolls the same check', async () => {
    const { log, all, byId } = await open(who(['elixir']));
    await all('pf2e-count-formula')[0]!.trigger('click');
    const text = byId('pf2e-craft-calculator').text();
    expect(byId('pf2e-calc-facts').text()).toContain('6 gp');
    expect(text).toContain('Alchemical items need the Alchemical Crafting feat.');
    expect(wrapper!.get('tr[data-degree="success"]').text()).toContain('5 sp');
    expect(wrapper!.get('tr[data-degree="criticalSuccess"]').text()).toContain('7 sp');
    await byId('pf2e-roll-crafting-btn').trigger('click');
    expect(log.rolls[0]).toMatchObject({ dc: 15, check: { action: 'craft' } });
  });

  it('takes an item without a formula: two days instead of one', async () => {
    const { byId } = await open(who([]));
    const card = { kind: 'CompendiumEntry', documentType: 'Item', id: ENTRIES[2]!.id };
    await byId('pf2e-craft-calculator').trigger('drop', drag(card));
    await flushPromises();
    expect(byId('pf2e-calc-facts').text()).toContain('2 (no formula)');
  });

  it('says that the item is above the level of the character', async () => {
    const { all, byId } = await open(who(['plate'], [], { details: { level: 1 } }));
    await all('pf2e-count-formula')[0]!.trigger('click');
    expect(byId('pf2e-calc-refusal').text()).toContain('above that of the character');
    expect(byId('pf2e-roll-crafting-btn').attributes('disabled')).toBeDefined();
  });
});

describe('abilities', () => {
  it('open the picker from an empty slot', async () => {
    const { log, byId } = await open(who(['elixir'], [ABILITY]));
    expect(byId('pf2e-prepare-formula').text()).toContain('3 remaining');
    await byId('pf2e-prepare-formula').trigger('click');
    expect(log.panels).toEqual(['pf2e-formula-picker:prepare:advanced-alchemy']);
  });

  it('are filled in the picker with what fits', async () => {
    const { all, byId, doc } = await open(who(['elixir', 'sword'], [ABILITY]), {
      panel: 'prepare:advanced-alchemy',
    });
    expect(all('pf2e-picker-row')).toHaveLength(1);
    await byId('pf2e-craft-increase').trigger('click');
    await byId('pf2e-craft-increase').trigger('click');
    const [rule] = doc().items[0]!.system.rules as { prepared: Raw[] }[];
    expect(rule!.prepared).toEqual([{ uuid: uuid('elixir'), quantity: 2 }]);
  });

  it('make everything for the day and take it back', async () => {
    const { byId, doc } = await open(who(['elixir'], [ABILITY]));
    const row = { kind: 'PF2eFormula', uuid: uuid('elixir') };
    await byId('pf2e-crafting-ability').trigger('drop', drag(row));
    await byId('pf2e-daily-crafting').trigger('click');
    expect(doc().items.find((it) => it.name === 'elixir')?.system.temporary).toBe(true);
    await byId('pf2e-daily-reset').trigger('click');
    await flushPromises();
    expect(doc().items.some((it) => it.name === 'elixir')).toBe(false);
  });
});

describe('the action Craft', () => {
  const card = { kind: 'CompendiumEntry', documentType: 'Item', id: ENTRIES[2]!.id };

  it('rolls for any item that is dropped into its window', async () => {
    const { log, byId } = await open(who([]), { panel: 'any?dc=30' });
    expect(byId('pf2e-formula-picker').text()).toContain('No formulas are known yet');
    await byId('pf2e-craft-drop').trigger('drop', drag(card));
    await flushPromises();
    await byId('pf2e-craft-thing').trigger('click');
    expect(log.rolls[0]).toMatchObject({ dc: 30, check: { action: 'craft' } });
    expect(log.panels).toEqual(['pf2e-craft-any:any?dc=30']);
  });

  it('serves a creature, and refuses what is not a thing', async () => {
    const npc = createPf2eActor('npc', 'Smith');
    const { log, byId } = await open(npc, { panel: 'any?' });
    expect(byId('pf2e-formula-picker').text()).not.toContain('Crafting tab');
    await byId('pf2e-craft-drop').trigger('drop', drag({ ...card, documentType: 'Actor' }));
    await flushPromises();
    expect(() => byId('pf2e-craft-thing')).toThrow();
    await byId('pf2e-craft-drop').trigger('drop', drag(card));
    await flushPromises();
    await byId('pf2e-craft-thing').trigger('click');
    expect(log.rolls[0]).toMatchObject({ check: { action: 'craft' }, actions: [] });
  });
});

describe('effects', () => {
  const counter = (more: Raw = {}) =>
    make('effect', 'charge', {
      badge: { type: 'counter', value: 2 },
      description: '<p>Text</p>',
      ...more,
    });

  it('count, post, open and hide', async () => {
    const { log, byId, doc } = await open(who([], [counter()]), { tab: 'effects', isGm: true });
    expect(byId('pf2e-effect-counter').text()).toBe('(2)');
    await byId('pf2e-effect-increase').trigger('click');
    expect(doc().items[0]!.system.badge).toMatchObject({ value: 3 });
    await byId('pf2e-effect-name').trigger('click');
    expect(byId('pf2e-effect-text').text()).toContain('Text');
    await byId('pf2e-effect-chat').trigger('click');
    expect(log.cards[0]!.title).toBe('charge');
    await byId('pf2e-effect-conceal').trigger('click');
    expect(doc().items[0]!.system.unidentified).toBe(true);
  });

  it('that the GM has hidden are not shown to the owner', async () => {
    const { all } = await open(who([], [counter({ unidentified: true }), make('effect', 'seen')]), {
      tab: 'effects',
    });
    expect(all('pf2e-effect-name').map((it) => it.text())).toEqual(['seen']);
    expect(all('pf2e-effect-conceal')).toHaveLength(0);
  });

  it('show every persistent damage with its own buttons', async () => {
    const persistentDamage = [
      { id: 'a', formula: '1d6', damageType: 'fire', dc: 15 },
      { id: 'b', formula: '2', damageType: 'bleed', dc: 10 },
    ];
    const conditions = { 'persistent-damage': true };
    const { all, log, doc } = await open(who([], [], { persistentDamage, conditions }), {
      tab: 'effects',
    });
    const rows = all('pf2e-persistent-damage');
    expect(rows).toHaveLength(2);
    const press = (i: number, id: string) =>
      rows[i]!.get(`[data-testid="pf2e-persistent-damage-${id}"]`).trigger('click');
    await press(0, 'roll');
    await press(1, 'recovery');
    expect(log.rolls).toHaveLength(2);
    expect(log.rolls[1]).toMatchObject({ dc: 10 });
    await press(1, 'edit');
    expect(log.panels).toEqual(['persistent-damage:b']);
    await press(0, 'remove');
    expect(doc().system.persistentDamage).toMatchObject([{ id: 'b' }]);
  });

  it('show the conditions with their text and the kind of an affliction', async () => {
    const plague = make('affliction', 'plague', { traits: { value: ['disease'] } });
    const { byId, doc, log } = await open(who([], [plague], { conditions: { frightened: 2 } }), {
      tab: 'effects',
    });
    const row = byId('pf2e-cond-frightened');
    await row.get('[data-testid="pf2e-effect-chat"]').trigger('click');
    // Named as on the sheet, not as in the catalogue
    expect(log.cards.at(-1)).toMatchObject({ title: 'Frightened' });
    await row.get('[data-testid="pf2e-effect-name"]').trigger('click');
    expect(row.text()).toContain('About frightened');
    await row.get('[data-testid="pf2e-effect-decrease"]').trigger('click');
    expect(doc().system.conditions).toMatchObject({ frightened: 1 });
    expect(byId('pf2e-affliction-row').text()).toContain('Disease');
    const healthy = await open(who([]), { tab: 'effects' });
    expect(() => healthy.byId('pf2e-afflictions')).toThrow();
  });
});

describe('formula references from compendium UUID links', () => {
  const actor = who([]);
  const ctx = { isGm: true, draggedItem: () => null } as unknown as SheetContext<ActorDocument>;

  it('keeps the complete UUID and pack for a potion dragged from a journal or an item description', () => {
    const journalLink = 'Compendium.pf2e.equipment-srd.Item.elixirAAAAAAAAAA';
    const descriptionLink = 'Compendium.pf2e.equipment-srd.Item.Healing Potion';
    expect(
      formulaRefOf(ctx, actor, { kind: 'CompendiumUuid', uuid: journalLink, name: 'Elixir' }),
    ).toBe(journalLink);
    expect(
      formulaRefOf(ctx, actor, {
        kind: 'CompendiumUuid',
        uuid: descriptionLink,
        name: 'Healing Potion',
      }),
    ).toBe(descriptionLink);
  });

  it('keeps the existing CompendiumEntry and world item paths', () => {
    expect(
      formulaRefOf(ctx, actor, {
        kind: 'CompendiumEntry',
        documentType: 'Item',
        id: 'fvtt-elixirAAAAAAAAAA',
      }),
    ).toBe('Compendium.pf2e.equipment-srd.Item.elixirAAAAAAAAAA');
    expect(formulaRefOf(ctx, actor, { kind: 'Item', id: 'world-potion' })).toBe(
      'Item.world-potion',
    );
  });

  it('never turns unsupported links or non-item documents into formulas', () => {
    for (const uuid of [
      'Compendium.pf2e.pathfinder-monster-core.Actor.goblin-warrior',
      'Compendium.pf2e.journals.JournalEntry.aaaaBBBBccccDDDD',
      'Compendium.pf2e.equipment-srd.JournalEntry.entry',
      'Actor.hero-1',
      'JournalEntry.log-1',
      'not-a-uuid',
    ]) {
      expect(formulaRefOf(ctx, actor, { kind: 'CompendiumUuid', uuid }), uuid).toBeNull();
    }
  });

  it('learns a UUID formula once when the same compendium link is dropped again', async () => {
    const { byId, doc } = await open(who(['sword']));
    const card = { kind: 'CompendiumUuid', uuid: uuid('elixir'), name: 'elixir' };
    await byId('pf2e-formula-book').trigger('drop', drag(card));
    await flushPromises();
    await byId('pf2e-formula-book').trigger('drop', drag(card));
    await flushPromises();
    expect(formulasOf(doc())).toEqual([uuid('sword'), uuid('elixir')]);
  });
});
