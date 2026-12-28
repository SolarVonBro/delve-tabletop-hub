// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref, type Component } from 'vue';
import type { SheetContext } from '@delve/sdk';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import { confirmDialog, createDelveUi } from '@delve/ui';
import { preparePf2eActor } from '../../actors/index.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { pf2eUiMessagesEn } from '../i18n/pf2eUiMessages.js';
import Pf2eLootSheet from '../Pf2eLootSheet.vue';
import Pf2eNpcSheet from '../Pf2eNpcSheet.vue';

vi.mock('@delve/ui', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  confirmDialog: vi.fn(async () => true),
}));

type Raw = Record<string, unknown>;
type Ctx = SheetContext<ActorDocument>;
const make = (type: string, id: string, system: Raw = {}, name = id): ItemDocument =>
  createPf2eItem(type as never, name, system as never, { id }) as ItemDocument;
const goods = (): ItemDocument[] => [
  make('weapon', 'sword', { bulk: 1, price: { value: { gp: 1 }, per: 1 } }, 'Longsword'),
  make('ammo', 'arrows', {
    quantity: 20,
    bulk: 'L',
    price: { value: { sp: 1 }, per: 10 },
  }),
  make('backpack', 'bag', { collapsed: true }, 'Sack'),
  make('equipment', 'rope', { containerId: 'bag', carryType: 'stowed' }, 'Rope'),
];
const hero = (id: string, extra: Partial<ActorDocument> = {}): ActorDocument => ({
  ...createPf2eActor('character', id, { coins: { pp: 0, gp: 1, sp: 0, cp: 0 } } as never),
  id,
  ...extra,
});

let mounted: VueWrapper | null = null;
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.clearAllMocks();
});

const GM = { isGm: true, editable: true };
const LOOTER = { isGm: false, editable: false, isLootable: true };

async function open(actor: ActorDocument, extra: Partial<Record<keyof Ctx, unknown>> = GM) {
  let doc = actor;
  const revision = ref(0);
  const world = new Map<string, Raw>();
  const cards: Raw[] = [];
  const ctx = {
    documentType: 'Actor',
    getDocument: () => (revision.value, preparePf2eActor(doc)),
    getRawDocument: () => (revision.value, doc),
    revision,
    permission: 3,
    isLimited: false,
    locale: ref('en'),
    updateDocument: (patch: Partial<ActorDocument>) => {
      doc = { ...doc, ...patch };
      revision.value += 1;
    },
    updateWorldActor: (id: string, patch: Raw) => world.set(id, patch),
    postChatCard: (card: Raw) => cards.push(card),
    getSystemSetting: () => undefined,
    getWorldActors: () => [],
    getWorldUsers: () => [],
    getExtraTabs: () => [],
    handleDrop: vi.fn(),
    takeItem: vi.fn(),
    openItemSheet: vi.fn(),
    ...extra,
  } as unknown as Ctx;
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  const sheet = actor.type === 'npc' ? Pf2eNpcSheet : Pf2eLootSheet;
  const wrapper = mount(sheet as Component, {
    props: { ctx },
    global: { plugins: [ui], stubs: { teleport: true } },
    attachTo: document.body,
  });
  mounted = wrapper as VueWrapper;
  await flushPromises();
  const find = (testid: string) => wrapper.find(`[data-testid="${testid}"]`);
  const row = (id: string) => wrapper.get(`[data-item-id="${id}"]`);
  const press = async (testid: string): Promise<void> => {
    await find(testid).trigger('click');
    await flushPromises();
  };
  return { wrapper, ctx, find, row, press, world, cards, doc: () => doc };
}
const chest = (system: Raw = {}): ActorDocument =>
  createPf2eActor(
    'loot',
    'Chest',
    { coins: { pp: 0, gp: 7, sp: 1, cp: 0 }, ...system } as never,
    goods(),
  );
const shop = (merchant: Raw = {}): ActorDocument =>
  chest({ lootSheetType: 'Merchant', merchant: { buyMultiplier: 1.5, ...merchant } });

describe('sheet of a chest', () => {
  it('gives its things and coins to a player who does not own it', async () => {
    const t = await open(chest(), LOOTER);
    // Only sections with something in them
    expect(t.wrapper.findAll('[data-section]').map((it) => it.attributes('data-section'))).toEqual([
      'weapons',
      'ammo',
      'containers',
    ]);
    for (const testid of [
      'pf2e-split-coins',
      'pf2e-carry',
      'pf2e-quantity-more',
      'pf2e-coins-add-btn',
    ]) {
      expect(t.find(testid).exists()).toBe(false);
    }
    await t.row('sword').get('[data-testid="pf2e-item-take"]').trigger('click');
    await t.press('pf2e-take-gp');
    expect(vi.mocked(t.ctx.takeItem!).mock.calls).toEqual([['sword'], ['coins:gp']]);
    // The price is of the whole stack
    expect(t.row('arrows').get('[data-testid="pf2e-item-price"]').text()).toBe('2 sp');
    // A closed container opens for the player alone
    expect(t.wrapper.find('[data-item-id="rope"]').exists()).toBe(false);
    await t.press('pf2e-toggle-container');
    expect(t.wrapper.find('[data-item-id="rope"]').exists()).toBe(true);
  });

  it('takes what is dropped on it, and nothing when it is only looked at', async () => {
    const card = {
      kind: 'SystemAction',
      id: 'x',
      actorId: 'other',
      itemId: 'x',
      actionKind: 'item',
    };
    const dataTransfer = { getData: () => JSON.stringify(card) };
    const t = await open(chest(), LOOTER);
    await t.row('bag').get('.line').trigger('drop', { dataTransfer });
    expect(t.ctx.handleDrop).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: 'x', targetContainerId: 'bag' }),
    );
    t.wrapper.unmount();
    const viewer = await open(chest(), { isGm: false, editable: false });
    await viewer.row('bag').get('.line').trigger('drop', { dataTransfer });
    expect(viewer.ctx.handleDrop).not.toHaveBeenCalled();
    expect(viewer.find('pf2e-item-take').exists()).toBe(false);
  });

  it('shares coins between the characters of the players', async () => {
    const mine = { ownership: { default: 0, users: { ann: 3 } } } as Partial<ActorDocument>;
    const minion = createPf2eActor('character', 'Eidolon', {
      traits: { value: ['eidolon'] },
    } as never);
    const user = createDocument('User', {
      id: 'ann',
      name: 'Ann',
      active: true,
      characterId: 'Amiri',
    });
    const actors = [
      hero('Amiri', mine),
      hero('Ezren', mine),
      { ...minion, ...mine },
      hero('Nobody'),
    ];
    const t = await open(chest(), {
      ...GM,
      getWorldActors: () => actors,
      getWorldUsers: () => [user],
    });
    await t.press('pf2e-split-coins');
    const takers = () => t.wrapper.findAll('[data-testid="pf2e-share-taker"]');
    expect(takers().map((it) => it.text())).toEqual(['Amiri', 'Ezren']);
    expect(takers().map((it) => (it.get('input').element as HTMLInputElement).checked)).toEqual([
      true,
      false,
    ]);
    await takers()[1]!.get('input').setValue(true);
    await t.wrapper.get('#pf2e-share-form').trigger('submit');
    // Without an exchange the seventh gold piece and the silver one stay
    expect(t.doc().system.coins).toEqual({ pp: 0, gp: 1, sp: 1, cp: 0 });
    expect(t.world.get('Ezren')).toMatchObject({ system: { coins: { gp: 4 } } });
    expect(t.cards[0]).toMatchObject({
      content: 'Distributed 3 gp each from Chest to Amiri and Ezren.',
    });

    await t.press('pf2e-split-coins');
    await takers()[1]!.get('input').setValue(true);
    await t.find('pf2e-share-exchange').get('input').setValue(true);
    await t.wrapper.get('#pf2e-share-form').trigger('submit');
    expect(t.doc().system.coins).toEqual({ pp: 0, gp: 0, sp: 0, cp: 0 });
    expect(t.cards[1]).toMatchObject({ content: expect.stringContaining('5 sp, 5 cp each') });
  });

  it('collects from the chosen tokens and sends everything to the party', async () => {
    const lootTokens = vi.fn(async () => 1);
    const sendEverything = vi.fn(async () => true);
    const token = (id: string, isPlayerOwned: boolean) => ({
      id,
      name: id,
      img: '',
      isPlayerOwned,
    });
    const party = createPf2eActor('party', 'Heroes');
    const t = await open(chest(), {
      ...GM,
      getSelectedTokens: () => [token('orc', false), token('ann', true)],
      getWorldActors: () => [party],
      lootTokens,
      sendEverything,
    });
    await t.press('pf2e-loot-tokens');
    expect(t.wrapper.findAll('[data-testid="pf2e-loot-token"]').map((it) => it.text())).toEqual([
      'ann',
      'orc',
    ]);
    await t.wrapper.get('#pf2e-loot-tokens-form').trigger('submit');
    expect(lootTokens).toHaveBeenCalledWith(['orc']);
    await t.press('pf2e-to-stash');
    expect(confirmDialog).toHaveBeenCalled();
    expect(sendEverything).toHaveBeenCalledWith(party.id);
  });
});

describe('sheet of a merchant', () => {
  it('names the price of one piece and keeps its money to itself', async () => {
    const t = await open(shop(), LOOTER);
    expect(t.row('sword').get('[data-testid="pf2e-item-price"]').text()).toBe('1 gp, 5 sp');
    // Ammunition is priced by ten
    expect(t.row('arrows').get('[data-testid="pf2e-item-price"]').text()).toBe('1 sp, 5 cp / 10');
    expect(t.find('pf2e-purse-gp').exists()).toBe(false);
    expect(t.find('pf2e-total-bulk').exists()).toBe(false);
    expect(t.find('pf2e-merchant-terms').exists()).toBe(false);
  });

  it('has its terms and no tools of a chest', async () => {
    const t = await open(shop());
    expect(t.find('pf2e-split-coins').exists()).toBe(false);
    await t.find('pf2e-merchant-unlimitedStock').get('input, button').trigger('click');
    await flushPromises();
    expect(t.doc().system.merchant).toMatchObject({ unlimitedStock: true, buyMultiplier: 1.5 });
  });
});

describe('a dead creature', () => {
  const ogre = (): ActorDocument =>
    createPf2eActor(
      'npc',
      'Ogre',
      { attributes: { hp: { value: 0, max: 30 } }, coins: { pp: 0, gp: 2, sp: 0, cp: 0 } } as never,
      goods(),
    );

  it('shows a player only what it carries', async () => {
    const t = await open(ogre(), { ...LOOTER, isLimited: true });
    expect(t.find('pf2e-npc-body').text()).toContain('[Dead]');
    expect(t.find('pf2e-npc-sidebar').exists()).toBe(false);
    await t.row('sword').get('[data-testid="pf2e-item-take"]').trigger('click');
    expect(t.ctx.takeItem).toHaveBeenCalledWith('sword');
    // A player who may only loot still opens a carried item as a read-only sheet.
    await t.row('sword').get('[data-testid="pf2e-item-open-sheet"]').trigger('click');
    expect(t.ctx.openItemSheet).toHaveBeenCalledWith(expect.objectContaining({ id: 'sword' }));
  });

  it('has a side and may be closed to looting', async () => {
    const t = await open(ogre());
    const choose = async (testid: string, option: string): Promise<void> => {
      await t.wrapper.get(`[data-testid="${testid}"] [role="combobox"]`).trigger('click');
      await flushPromises();
      const found = t.wrapper.findAll('[role="option"]').find((it) => it.text() === option)!;
      await found.trigger('click');
      await flushPromises();
    };
    const save = async (): Promise<void> => {
      await t.wrapper.get('#pf2e-npc-config-form').trigger('submit');
      await flushPromises();
    };
    await t.press('pf2e-npc-configure');
    await choose('pf2e-npc-alliance', 'Neutral');
    await choose('pf2e-npc-lootable', 'Not Lootable');
    await save();
    expect(t.doc().system.details).toMatchObject({ alliance: null });
    expect(t.doc().flags.pf2e).toMatchObject({ lootable: false });

    await t.press('pf2e-npc-configure');
    await choose('pf2e-npc-alliance', 'Default (Opposition)');
    await choose('pf2e-npc-lootable', 'Default (Lootable)');
    await save();
    expect(t.doc().system.details).not.toHaveProperty('alliance');
    expect(t.doc().flags.pf2e).not.toHaveProperty('lootable');
  });
});
