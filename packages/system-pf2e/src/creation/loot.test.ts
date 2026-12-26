import { describe, expect, it } from 'vitest';
import type { ActorItemsChange, LootTransferRequest } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor } from '../actors/index.js';
import { NO_FEAT_SETTINGS } from '../feats/index.js';
import { shareCoins } from '../inventory/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { createActorLootProvider } from './loot.js';

type Raw = Record<string, unknown>;

const world = { lootsCreatures: true };
const loot = createActorLootProvider({
  prepare: (actor) => preparePf2eActor(actor),
  settings: () => NO_FEAT_SETTINGS,
  lootsCreatures: () => world.lootsCreatures,
  checksReach: (kind) => kind === 'corpses',
});

const make = (type: string, id: string, system: Raw = {}): ItemDocument =>
  createPf2eItem(type as never, id, system as never, { id }) as ItemDocument;
const gold = (gp: number): Raw => ({ coins: { pp: 0, gp, sp: 0, cp: 0 } });
const actor = (type: string, items: ItemDocument[] = [], system: Raw = {}): ActorDocument =>
  createPf2eActor(type as never, type, system as never, items);
const shop = (items: ItemDocument[], merchant: Raw = {}, coins: Raw = gold(0)): ActorDocument =>
  actor('loot', items, { lootSheetType: 'Merchant', merchant, ...coins });
const potion = (quantity: number, id = 'potion'): ItemDocument =>
  make('consumable', id, { quantity, price: { value: { gp: 4 }, per: 1 } });

function after(who: ActorDocument, change: ActorItemsChange): ActorDocument {
  const updated = new Map(change.update.map((it) => [it.id, it]));
  const kept = who.items.filter((it) => !change.remove.includes(it.id));
  return {
    ...who,
    items: [...kept.map((it) => updated.get(it.id) ?? it), ...change.create],
    system: { ...who.system, ...change.system },
  };
}
async function move(
  from: ActorDocument,
  to: ActorDocument,
  itemId: string,
  more: Partial<LootTransferRequest> = {},
): Promise<[ActorDocument, ActorDocument]> {
  const isPaid = loot.dealOf(from, to) !== null;
  const changes = await loot.transfer({ from, to, itemId, isPaid, locale: 'en', ...more });
  if (typeof changes === 'string') throw new Error(changes);
  return [after(from, changes[0]), after(to, changes[1])];
}
const things = ({ items }: ActorDocument) => items.map((it) => [it.name, it.system.quantity]);
const coins = ({ system }: ActorDocument) => system.coins;

describe('whose things are open', () => {
  const goblin = (hp: number, more: Raw = {}): ActorDocument =>
    actor('npc', [make('weapon', 'knife'), make('action', 'trick')], {
      attributes: { hp: { value: hp, max: 10, temp: 0 } },
      ...more,
    });

  it('a chest for those who may look at it, a creature when it is dead', () => {
    expect([0, 1, 2].map((access) => loot.isOpen(actor('loot'), access as never))).toEqual([
      false,
      true,
      true,
    ]);
    // Those who only look into it find it on the map, not in the list
    expect([1, 2].map((access) => loot.isListed(actor('loot'), access as never))).toEqual([
      false,
      true,
    ]);
    expect(loot.isOpen(goblin(3), 2)).toBe(false);
    expect(loot.isOpen(goblin(0), 0)).toBe(true);
    expect(loot.isOpen(goblin(0, { conditions: { dying: 1 } }), 0)).toBe(false);
    expect(loot.isOpen(goblin(5), 0, { overlayEffect: 'dead' })).toBe(true);
    expect(loot.isOpen(actor('character', [], { attributes: { hp: { value: 0 } } }), 0)).toBe(
      false,
    );
  });

  it('only gear and coins are left on a body', () => {
    expect(loot.remains(goblin(0, gold(3)))).toMatchObject({
      type: 'npc',
      system: { coins: { gp: 3 } },
      items: [{ name: 'knife' }],
    });
    expect(loot.remains(goblin(1))).toBeNull();
  });

  it('the choice for one creature goes before the setting of the world', () => {
    const marked = (lootable: boolean): ActorDocument => ({
      ...goblin(0),
      flags: { pf2e: { lootable } },
    });
    expect(loot.isOpen(marked(false), 0)).toBe(false);
    world.lootsCreatures = false;
    expect([goblin(0), marked(true)].map((it) => loot.isOpen(it, 0))).toEqual([false, true]);
    world.lootsCreatures = true;
  });
});

describe('taking and putting away', () => {
  it('a part of a stack joins the same things; a bag goes with what is in it', async () => {
    const chest = actor('loot', [
      potion(5),
      make('backpack', 'bag'),
      make('equipment', 'rope', { containerId: 'bag' }),
    ]);
    const hero = actor('character', [potion(1, 'mine')]);
    hero.items[0] = { ...potion(1), id: 'mine' };
    const [left, got] = await move(chest, hero, 'potion', { quantity: 2 });
    expect([things(left)[0], things(got)]).toEqual([['potion', 3], [['potion', 3]]]);
    const [rest, with_] = await move(chest, hero, 'bag');
    expect(things(rest)).toEqual([['potion', 5]]);
    const [, bag, rope] = with_.items;
    expect([bag!.name, rope!.system.containerId]).toEqual(['bag', bag!.id]);
  });

  it('coins are taken by kind', async () => {
    const [left, got] = await move(
      actor('loot', [], gold(7)),
      actor('character', [], gold(1)),
      'coins:gp',
      {
        quantity: 5,
      },
    );
    expect([coins(left), coins(got)]).toEqual([gold(2).coins, gold(6).coins]);
  });

  it('everything at once', async () => {
    const body = actor('npc', [potion(2), make('action', 'trick')], gold(3));
    const chest = actor('loot', [{ ...potion(1), id: 'other' }], gold(1));
    const changes = await loot.transferAll(body, chest, 'en');
    const [left, got] = [after(body, changes![0]), after(chest, changes![1])];
    expect(things(left)).toEqual([['trick', undefined]]);
    expect([things(got), coins(got)]).toEqual([[['potion', 3]], gold(4).coins]);
    expect(await loot.transferAll(actor('loot'), chest, 'en')).toBeNull();
  });
});

describe('a merchant', () => {
  it('sells at the price of the goods and gets the money', async () => {
    const [left, got] = await move(shop([potion(5)]), actor('character', [], gold(10)), 'potion', {
      quantity: 2,
    });
    expect([things(left), coins(left)]).toEqual([[['potion', 3]], gold(8).coins]);
    expect([things(got), coins(got)]).toEqual([[['potion', 2]], gold(2).coins]);
  });

  it('refuses a buyer without money and a bag that is not empty', async () => {
    const poor = actor('character', [], gold(3));
    const goods = shop([
      potion(1),
      make('backpack', 'bag'),
      make('equipment', 'rope', { containerId: 'bag' }),
    ]);
    await expect(move(goods, poor, 'potion')).rejects.toThrow('funds');
    await expect(move(goods, poor, 'bag')).rejects.toThrow('container');
    await expect(move(goods, poor, 'nothing')).rejects.toThrow('gone');
  });

  it('has terms of its own: markup, endless goods and money', async () => {
    const goods = shop([potion(1)], {
      buyMultiplier: 1.5,
      unlimitedStock: true,
      infiniteFunds: true,
    });
    const rich = actor('character', [], gold(100));
    const [left, got] = await move(goods, rich, 'potion', { quantity: 3 });
    expect([things(left), coins(left)]).toEqual([[['potion', 1]], gold(0).coins]);
    expect([things(got), coins(got)]).toEqual([[['potion', 3]], gold(82).coins]);
  });

  it('buys at half the price while it has money; a gift costs nothing', async () => {
    const hero = actor('character', [potion(2)], gold(0));
    const [left, got] = await move(hero, shop([], {}, gold(5)), 'potion');
    expect([coins(left), coins(got), things(got)]).toEqual([
      gold(4).coins,
      gold(1).coins,
      [['potion', 2]],
    ]);
    await expect(move(hero, shop([], {}, gold(3)), 'potion')).rejects.toThrow('merchantFunds');
    const [gave] = await move(hero, shop([]), 'potion', { isPaid: false });
    expect([things(gave), coins(gave)]).toEqual([[], gold(0).coins]);
  });
});

describe('questions and messages', () => {
  const hero = actor('character');
  const ask = (from: ActorDocument, to: ActorDocument, mayGive = false) =>
    loot.ask({ from, to, itemId: 'potion', locale: 'en', mayGive });

  it('asks for the number and names the price', () => {
    const buying = ask(shop([potion(3)]), hero)!;
    expect([buying.quantity, buying.max, buying.price!(2)]).toEqual([1, 3, '8 gp']);
    expect(ask(shop([potion(1)]), hero)).toBeNull();
    expect(ask(shop([potion(1)]), hero, true)).not.toBeNull();
    const taking = ask(actor('loot', [potion(3)]), hero)!;
    expect([taking.quantity, taking.price]).toEqual([3, undefined]);
  });

  it('tells who did what', () => {
    const chest = actor('loot');
    const body = actor('npc');
    const side = (who: ActorDocument, name: string, owned = false) => ({ actor: who, name, owned });
    const good = loot.good(actor('loot', [potion(3)]), 'potion')!;
    const say = (from: ReturnType<typeof side>, to: ReturnType<typeof side>, more = {}) => {
      const deal = { from, to, requester: 'Ann', good, quantity: 1, isPaid: false, ...more };
      const { content, title, speaker, actionCost } = loot.message(deal, 'en');
      return [title, content, speaker, actionCost];
    };
    const mine = side(hero, 'Amiri', true);
    expect(say(side(chest, 'Chest'), mine, { quantity: 2 })).toEqual([
      'Interact: Take item',
      'Amiri takes 2 × potion from Chest.',
      'Amiri',
      '1',
    ]);
    expect(say(mine, side(body, 'Goblin'))[1]).toBe('Amiri plants potion on Goblin.');
    expect(say(side(body, 'Goblin'), mine)[1]).toBe('Amiri loots potion off Goblin.');
    expect(say(side(chest, 'A'), side(chest, 'B')).slice(1)).toEqual([
      'Ann moves potion from A to B.',
      'Ann',
      '2',
    ]);
    const seller = side(shop([]), 'Shop');
    expect(say(seller, mine, { isPaid: true })[1]).toBe('Shop sells potion to Amiri.');
    expect(say(mine, seller)[1]).toBe('Amiri gives potion to Shop.');
    expect(say(mine, seller, { isPaid: true })[1]).toBe('Amiri sells potion to Shop.');
    const coinsGood = loot.good(actor('character', [], gold(5)), 'coins:gp')!;
    expect(say(mine, seller, { isPaid: true, good: coinsGood })[1]).toBe(
      'Amiri gives Gold Pieces to Shop.',
    );
    expect(say(seller, mine, { good: undefined })[1]).toBe(
      'Amiri reaches for their coins but comes up short!',
    );
  });
});

describe('coins for everybody', () => {
  it('each kind on its own, or the whole value', () => {
    const purse = { pp: 1, gp: 5, sp: 0, cp: 3 };
    expect(shareCoins(purse, 2)).toEqual({
      share: { pp: 0, gp: 2, sp: 0, cp: 1 },
      left: { pp: 1, gp: 1, sp: 0, cp: 1 },
    });
    const all = shareCoins(purse, 2, { exchanges: true })!;
    expect(all.share).toEqual({ pp: 0, gp: 7, sp: 5, cp: 1 });
    expect(all.left).toEqual({ pp: 0, gp: 0, sp: 0, cp: 1 });
    expect(shareCoins({ gp: 1 }, 2)).toBeNull();
    expect(shareCoins(purse, 0)).toBeNull();
  });
});
