// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import type { SheetContext, SheetDropPayload } from '@delve/sdk';
import { OWNERSHIP_LEVELS, type ActorDocument, type ItemDocument } from '@delve/shared';
import { confirmDialog, createDelveUi, openMenuAt, type MenuItem } from '@delve/ui';
import { preparePf2eActor } from '../../actors/index.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../i18n/pf2eUiMessages.js';
import Pf2eCharacterSheet from '../Pf2eCharacterSheet.vue';

vi.mock('@delve/ui', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  confirmDialog: vi.fn(async () => true),
  openMenuAt: vi.fn(),
}));

type Raw = Record<string, unknown>;
const make = (type: string, id: string, system: Raw = {}, name = id): ItemDocument =>
  createPf2eItem(type as never, name, system as never, { id }) as ItemDocument;

const gear = (): ItemDocument[] => [
  make('weapon', 'sword', { bulk: 1, hands: '1' }, 'Longsword'),
  make('armor', 'mail', { bulk: 2, category: 'medium' }, 'Chain Mail'),
  make('equipment', 'rope', { bulk: 'L', quantity: 3 }, 'Rope'),
  make(
    'equipment',
    'ring',
    { usage: 'wornring', traits: { value: ['invested', 'magical'], rarity: 'rare' } },
    'Ring of Lies',
  ),
  make('backpack', 'bag', { bulkCapacity: 4, bulk: 'L' }, 'Sack'),
  make('consumable', 'potion', { containerId: 'bag', carryType: 'stowed', bulk: 'L' }, 'Potion'),
  make('consumable', 'arrows', { category: 'ammo', quantity: 20, bulk: 'L' }, 'Arrows'),
  make('treasure', 'gem', { price: { value: { gp: 10 }, per: 1 }, quantity: 2 }, 'Ruby'),
];

function setup(
  options: {
    isGm?: boolean;
    editable?: boolean;
    items?: ItemDocument[];
    dragged?: ItemDocument;
  } = {},
) {
  let doc: ActorDocument = createPf2eActor(
    'character',
    'Hero',
    { abilities: { str: 3 }, coins: { pp: 0, gp: 5, sp: 0, cp: 0 } } as never,
    options.items ?? gear(),
  );
  const revision = ref(0);
  const handleDrop = vi.fn<(payload: SheetDropPayload) => void>();
  const openCompendium = vi.fn();
  const ctx = {
    documentType: 'Actor',
    getDocument: () => (revision.value, preparePf2eActor(doc)),
    getRawDocument: () => (revision.value, doc),
    revision,
    isGm: options.isGm ?? false,
    permission: OWNERSHIP_LEVELS.OWNER,
    editable: options.editable ?? true,
    isLimited: false,
    locale: ref<'ru' | 'en'>('en'),
    updateDocument: (patch: Partial<ActorDocument>) => {
      doc = { ...doc, ...patch };
      revision.value += 1;
    },
    addEmbeddedItem: (item: ItemDocument) => {
      doc = { ...doc, items: [...doc.items, item] };
      revision.value += 1;
    },
    deleteEmbeddedItem: (id: string) => {
      doc = { ...doc, items: doc.items.filter((it) => it.id !== id) };
      revision.value += 1;
    },
    roll: vi.fn(),
    postChatCard: vi.fn(),
    openItemSheet: vi.fn(),
    openCompendium,
    getSystemSetting: () => undefined,
    getWorldActors: () => [],
    getWorldUsers: () => [],
    getExtraTabs: () => [],
    handleDrop,
    draggedItem: ({ actorId }: SheetDropPayload) =>
      actorId === 'other' ? (options.dragged ?? null) : null,
  } as unknown as SheetContext<ActorDocument>;
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  const wrapper = mount(Pf2eCharacterSheet, {
    props: { ctx },
    global: { plugins: [ui], stubs: { teleport: true } },
    attachTo: document.body,
  });
  const item = (id: string): Raw => doc.items.find((it) => it.id === id)!.system as Raw;
  return {
    wrapper,
    ctx,
    item,
    items: () => doc.items,
    coins: () => doc.system.coins,
    handleDrop,
    openCompendium,
  };
}

let mounted: VueWrapper | null = null;
afterEach(() => {
  mounted?.unmount();
  vi.clearAllMocks();
});

async function open(options?: Parameters<typeof setup>[0]) {
  const t = setup(options);
  mounted = t.wrapper as VueWrapper;
  await flushPromises();
  const tab = t.wrapper.get('[data-tab="inventory"]');
  await tab.trigger('click');
  await flushPromises();
  const row = (id: string) => t.wrapper.get(`[data-testid="pf2e-inv-item"][data-item-id="${id}"]`);
  const part = (id: string, testid: string) => row(id).find(`[data-testid="${testid}"]`);
  const press = async (id: string, testid: string, keys: Raw = {}) => {
    await part(id, testid).trigger('click', keys);
    await flushPromises();
  };
  const rows = (): string[] =>
    t.wrapper.findAll('[data-testid="pf2e-inv-item"]').map((it) => it.attributes('data-item-id')!);
  const drop = async (id: string | null, data: Raw, keys: Raw = {}) => {
    const target = id ? row(id).get('.line') : t.wrapper.get('.inventory');
    await target.trigger('drop', {
      ...keys,
      dataTransfer: { getData: () => JSON.stringify(data) },
    });
    await flushPromises();
  };
  const actorId = t.ctx.getRawDocument()!.id;
  const own = (itemId: string): Raw => ({
    kind: 'SystemAction',
    id: `pf2e-item-${itemId}`,
    actorId,
    itemId,
    actionKind: 'item',
  });
  return { ...t, row, part, press, rows, drop, own };
}

describe('inventory tab', () => {
  it('has the sections of the reference, with the contents inside containers', async () => {
    const t = await open();
    const sections = t.wrapper.findAll('[data-section]').map((it) => it.attributes('data-section'));
    expect(sections).toEqual([
      'weapons',
      'armor',
      'equipment',
      'consumables',
      'ammo',
      'treasure',
      'containers',
    ]);
    expect(t.wrapper.get('[data-section="consumables"]').findAll('li')).toHaveLength(0);
    expect(t.row('bag').find('[data-item-id="potion"]').exists()).toBe(true);
    // Only treasure has a price; of the whole stack
    expect(t.wrapper.findAll('[data-testid="pf2e-item-price"]')).toHaveLength(1);
    expect(t.part('gem', 'pf2e-item-price').text()).toBe('20 gp');
    expect(t.wrapper.get('[data-testid="pf2e-total-currency"]').text()).toBe('5 gp');
    expect(t.wrapper.get('[data-testid="pf2e-total-wealth"]').text()).toBe('25 gp');
    expect(t.part('ring', 'pf2e-item-name').attributes('data-rarity')).toBe('rare');
  });

  it('shows the real load and its limits', async () => {
    const items = [make('equipment', 'anvil', { bulk: 4 })];
    const t = await open({ items });
    const load = t.wrapper.get('[data-testid="pf2e-load"]');
    expect(load.text().replace(/\s+/g, ' ')).toContain('Bulk: 4 / Encumbered: 8');
    expect(load.text()).toContain('Maximum: 13');
    const fill = t.wrapper.get('[data-testid="pf2e-load-fill"]').attributes('style');
    // The bar is full at the first Bulk above the maximum
    expect(fill).toContain('width: 28%');
  });

  it('finds items with the containers around them', async () => {
    const t = await open();
    const field = t.wrapper.get(
      '[data-testid="pf2e-inventory-search"] input, input[data-testid="pf2e-inventory-search"]',
    );
    await field.setValue('p');
    expect(t.rows()).toHaveLength(8);
    await field.setValue('POT');
    expect(t.rows()).toEqual(['bag', 'potion']);
    await field.setValue('sack');
    expect(t.rows()).toEqual(['bag', 'potion']);
    await field.setValue('zzz');
    expect(t.rows()).toEqual([]);
    expect(t.wrapper.text()).toContain('Nothing found');
  });

  it('changes the quantity by 1, 5 and 10 and keeps an empty stack', async () => {
    const t = await open();
    await t.press('rope', 'pf2e-quantity-more', { shiftKey: true });
    expect(t.item('rope').quantity).toBe(8);
    await t.press('rope', 'pf2e-quantity-more');
    expect(t.item('rope').quantity).toBe(9);
    await t.press('rope', 'pf2e-quantity-less', { ctrlKey: true });
    expect(t.item('rope').quantity).toBe(0);
    expect(t.part('rope', 'pf2e-item-quantity').text()).toBe('0');
    // A container with something in it cannot be multiplied
    expect(t.part('bag', 'pf2e-quantity-more').element).toBe(
      t.row('potion').find('[data-testid="pf2e-quantity-more"]').element,
    );
  });

  it('carries items the way the menu says', async () => {
    const t = await open();
    const choose = async (id: string, label: string) => {
      await t.press(id, 'pf2e-carry');
      const entries = vi.mocked(openMenuAt).mock.lastCall![1] as MenuItem[];
      const entry = entries.find((it) => it.label === label);
      expect(entry, entries.map((it) => it.label).join(', ')).toBeDefined();
      entry!.onSelect!();
      await flushPromises();
    };
    await choose('sword', 'Held 2H');
    expect(t.item('sword')).toMatchObject({ carryType: 'held', handsHeld: 2 });
    expect(t.part('sword', 'pf2e-carry').text()).toBe('2');
    await choose('mail', 'Worn (Armor)');
    expect(t.item('mail')).toMatchObject({ carryType: 'worn', equipped: true });
    await choose('rope', 'Stowed');
    expect(t.item('rope')).toMatchObject({ carryType: 'stowed', containerId: 'bag' });
  });

  it('offers to invest only what can be invested', async () => {
    const t = await open();
    expect(t.wrapper.findAll('[data-testid="pf2e-invest"]')).toHaveLength(1);
    await t.press('ring', 'pf2e-invest');
    expect(t.item('ring')).toMatchObject({ invested: true, equipped: true });
    expect(t.wrapper.get('[data-testid="pf2e-invested-total"]').text()).toBe('Invested 1 / 10');
  });

  it('closes a container and shows how full it is', async () => {
    const t = await open();
    expect(t.part('bag', 'pf2e-capacity').text()).toBe('Capacity: 1L / 4');
    await t.press('bag', 'pf2e-toggle-container');
    expect(t.item('bag').collapsed).toBe(true);
    expect(t.rows()).not.toContain('potion');
  });

  it('sells treasure and removes items after a question; Shift skips it', async () => {
    const t = await open();
    await t.press('gem', 'pf2e-sell');
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(t.rows()).not.toContain('gem');
    expect(t.coins()).toMatchObject({ gp: 25 });
    vi.mocked(confirmDialog).mockResolvedValueOnce(false);
    await t.press('rope', 'pf2e-item-delete');
    expect(t.rows()).toContain('rope');
    await t.press('rope', 'pf2e-item-delete', { shiftKey: true });
    expect(confirmDialog).toHaveBeenCalledTimes(2);
    expect(t.rows()).not.toContain('rope');
  });

  it('opens, hides and removes what is attached to another item', async () => {
    const boss = createPf2eItem('weapon', 'Shield Boss', {} as never, { id: 'boss' });
    const shield = createPf2eItem('shield', 'Shield', { subitems: [boss] } as never, {
      id: 'shield',
    });
    const t = await open({ isGm: true, items: [shield as ItemDocument] });
    const attached = (): { id: string; system: Raw }[] =>
      t.item('shield').subitems as { id: string; system: Raw }[];
    await t.press('boss', 'pf2e-item-edit');
    expect(t.ctx.openItemSheet).toHaveBeenCalledWith(expect.objectContaining({ id: 'boss' }));
    await t.press('boss', 'pf2e-identify');
    expect(attached()[0]!.system).toMatchObject({ identified: false });
    await t.press('boss', 'pf2e-item-delete', { shiftKey: true });
    expect(attached()).toEqual([]);
    expect(t.rows()).toEqual(['shield']);
  });

  it('adds and removes coins', async () => {
    const t = await open();
    const type = async (unit: string, value: string) => {
      const input = t.wrapper.get(`[data-testid="pf2e-coins-${unit}"] input`);
      await input.setValue(value);
      await input.trigger('change');
      await input.trigger('blur');
    };
    await t.wrapper.get('[data-testid="pf2e-coins-add-btn"]').trigger('click');
    await flushPromises();
    await type('sp', '7');
    await t.wrapper.get('#pf2e-coins-form').trigger('submit');
    expect(t.coins()).toMatchObject({ gp: 5, sp: 7 });
    await t.wrapper.get('[data-testid="pf2e-coins-spend-btn"]').trigger('click');
    await flushPromises();
    await type('sp', '9');
    await t.wrapper.get('#pf2e-coins-form').trigger('submit');
    expect(t.coins()).toMatchObject({ gp: 4, sp: 8 });
  });

  it('makes and finds things for a section', async () => {
    const t = await open();
    const inSection = (id: string, testid: string) =>
      t.wrapper.get(`[data-section="${id}"] [data-testid="${testid}"]`);
    await inSection('ammo', 'pf2e-section-create').trigger('click');
    expect(t.items().at(-1)).toMatchObject({
      type: 'consumable',
      name: 'New Ammunition',
      system: { category: 'ammo' },
    });
    await inSection('weapons', 'pf2e-section-browse').trigger('click');
    expect(t.openCompendium).toHaveBeenCalledWith({
      tab: 'equipment',
      filters: { categories: ['weapon', 'shield'] },
    });
  });

  it('puts dragged items into containers, out of them and onto stacks', async () => {
    const t = await open({
      items: [...gear(), make('equipment', 'rope-2', { bulk: 'L' }, 'Rope')],
    });
    await t.drop('bag', t.own('rope'));
    expect(t.item('rope').containerId).toBe('bag');
    await t.drop('rope', t.own('rope-2'));
    expect(t.rows()).not.toContain('rope-2');
    expect(t.item('rope').quantity).toBe(4);
    await t.drop('ring', t.own('sword'));
    expect(t.items().find((it) => it.id === 'sword')!.sort).toBeLessThan(
      t.items().find((it) => it.id === 'ring')!.sort,
    );
    await t.drop(null, t.own('potion'));
    expect(t.item('potion')).toMatchObject({ containerId: null, carryType: 'worn' });
    // A container does not go into itself
    await t.drop('bag', t.own('bag'));
    expect(t.item('bag').containerId ?? null).toBeNull();
  });

  it('hands over to the table what another creature gives', async () => {
    const dragged = make('equipment', 'theirs', { bulk: 'L', quantity: 4 }, 'Rope');
    const t = await open({ dragged });
    const card = { ...t.own('theirs'), actorId: 'other' };
    await t.drop('bag', card);
    expect(t.handleDrop).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'other',
        itemId: 'theirs',
        targetContainerId: 'bag',
      }),
    );
    // A strike of theirs is not a thing
    await t.drop(null, { ...card, actionKind: 'strike' });
    // Neither are coins of its own purse
    await t.drop(null, t.own('coins:gp'));
    expect(t.handleDrop).toHaveBeenCalledTimes(1);
  });

  it('shows the truth about an unidentified item to the GM alone', async () => {
    const secret = { identified: false, traits: { value: ['invested'], rarity: 'rare' } };
    const items = [make('equipment', 'secret', secret, 'Cursed Idol')];
    const player = await open({ items });
    expect(player.row('secret').text()).not.toContain('Cursed Idol');
    expect(player.part('secret', 'pf2e-item-name').attributes('data-rarity')).toBeUndefined();
    expect(player.part('secret', 'pf2e-item-edit').exists()).toBe(false);
    expect(player.part('secret', 'pf2e-identify').exists()).toBe(false);
    await player.press('secret', 'pf2e-item-name');
    expect(player.row('secret').text()).toContain('remains unknown');
    player.wrapper.unmount();
    const gm = await open({ items, isGm: true });
    expect(gm.row('secret').text()).toContain('(Cursed Idol)');
    expect(gm.part('secret', 'pf2e-identify').exists()).toBe(true);
  });

  it('forwards a compendium UUID dropped on the inventory with the inventory target', async () => {
    const t = await open();
    const uuid = 'Compendium.pf2e.equipment-srd.Item.Longsword';
    await t.drop(null, { kind: 'CompendiumUuid', uuid, name: 'Длинный меч' });
    expect(t.handleDrop).toHaveBeenCalledTimes(1);
    expect(t.handleDrop).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'CompendiumUuid',
        uuid,
        name: 'Длинный меч',
        targetSlot: 'inventory',
      }),
    );
  });

  it('only shows things to those who may not change them', async () => {
    const t = await open({ editable: false });
    for (const id of [
      'pf2e-item-delete',
      'pf2e-quantity-more',
      'pf2e-sell',
      'pf2e-section-create',
    ]) {
      expect(t.wrapper.find(`[data-testid="${id}"]`).exists(), id).toBe(false);
    }
    expect(t.part('sword', 'pf2e-carry').attributes('disabled')).toBeDefined();
  });
});
