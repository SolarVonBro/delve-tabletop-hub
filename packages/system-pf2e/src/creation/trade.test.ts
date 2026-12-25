import { describe, expect, it } from 'vitest';
import type { ActorItemsChange, TradeOffer } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor } from '../actors/index.js';
import { NO_FEAT_SETTINGS } from '../feats/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { createActorTradeProvider } from './trade.js';

type Raw = Record<string, unknown>;

const trade = createActorTradeProvider({
  prepare: (actor) => preparePf2eActor(actor),
  settings: () => NO_FEAT_SETTINGS,
  checksReach: () => false,
});

const make = (type: string, id: string, system: Raw = {}, name = id): ItemDocument =>
  createPf2eItem(type as never, name, system as never, { id }) as ItemDocument;
const who = (items: ItemDocument[] = [], system: Raw = {}, type = 'character'): ActorDocument =>
  createPf2eActor(type as never, 'Hero', system as never, items);

function after(actor: ActorDocument, change: ActorItemsChange): ActorDocument {
  const updated = new Map(change.update.map((it) => [it.id, it]));
  return {
    ...actor,
    items: [
      ...actor.items
        .filter((it) => !change.remove.includes(it.id))
        .map((it) => updated.get(it.id) ?? it),
      ...change.create,
    ],
    system: { ...actor.system, ...change.system },
  };
}
async function exchange(a: TradeOffer, b: TradeOffer): Promise<[ActorDocument, ActorDocument]> {
  const changes = await trade.exchange([a, b], 'en');
  return [after(a.actor, changes![0]), after(b.actor, changes![1])];
}
const things = ({ items }: ActorDocument) =>
  items.map((it) => [it.name, it.system.quantity]).sort();
const named = ({ items }: ActorDocument, name: string): ItemDocument =>
  items.find((it) => it.name === name)!;

describe('who can trade', () => {
  it('allies, and those who take no side; no enemies and no things', () => {
    const hero = who();
    const npc = (alliance?: string | null): ActorDocument =>
      who([], alliance === undefined ? {} : { details: { alliance } }, 'npc');
    expect(trade.relation(hero, who())).toBe('ally');
    expect(trade.relation(hero, npc('party'))).toBe('ally');
    expect(trade.relation(hero, npc(null))).toBe('neutral');
    expect(trade.relation(hero, npc('opposition'))).toBeNull();
    expect(trade.relation(hero, npc())).toBeNull();
    expect(trade.relation(hero, who([], {}, 'loot'))).toBeNull();
  });
});

describe('goods', () => {
  it('are coins and things, those in bags put away', () => {
    const goods = trade.goods(
      who(
        [
          make('weapon', 'sword'),
          make('backpack', 'pack', { stowing: true }),
          make('equipment', 'rope', { containerId: 'pack', carryType: 'stowed' }),
          make('consumable', 'spent', { quantity: 0 }),
          make('feat', 'dodge'),
          make('spell', 'light'),
        ],
        { coins: { gp: 12, cp: 3 } },
      ),
    );
    expect(goods.map((good) => [good.id, good.quantity, good.stowed])).toEqual([
      ['coins:gp', 12, false],
      ['coins:cp', 3, false],
      ['sword', 1, false],
      ['pack', 1, false],
      ['rope', 1, true],
    ]);
    expect(goods.every((good) => good.img && good.name.ru && good.name.en)).toBe(true);
  });

  it('an unidentified thing keeps its secret', () => {
    const ring = make('equipment', 'ring', { identified: false }, 'Ring of Wizardry');
    expect(JSON.stringify(trade.goods(who([ring])))).not.toContain('Wizardry');
  });
});

describe('exchange', () => {
  it('splits stacks, joins equal ones and moves coins', async () => {
    const [a, b] = await exchange(
      {
        actor: who([make('consumable', 'p1', { quantity: 5 }, 'Potion')], { coins: { gp: 10 } }),
        marked: { p1: 2, 'coins:gp': 4 },
      },
      {
        actor: who([make('consumable', 'p2', { quantity: 1 }, 'Potion'), make('weapon', 'Axe')], {
          coins: { gp: 1, sp: 5 },
        }),
        marked: { Axe: 1, 'coins:sp': 5 },
      },
    );
    expect(things(a)).toEqual([
      ['Axe', 1],
      ['Potion', 3],
    ]);
    expect(things(b)).toEqual([['Potion', 3]]);
    expect(a.system.coins).toMatchObject({ gp: 6, sp: 5 });
    expect(b.system.coins).toMatchObject({ gp: 5, sp: 0 });
  });

  it('the same things both ways change places', async () => {
    const [a, b] = await exchange(
      { actor: who([make('weapon', 'w', {}, 'Dagger')]), marked: { w: 1 } },
      { actor: who([make('shield', 'w', {}, 'Buckler')]), marked: { w: 1 } },
    );
    expect(things(a)).toEqual([['Buckler', 1]]);
    expect(things(b)).toEqual([['Dagger', 1]]);
  });

  it('a bag goes without what is in it, unless that was offered too', async () => {
    const pack = make('backpack', 'pack', { stowing: true, carryType: 'worn' });
    const inside = { containerId: 'pack', carryType: 'stowed' };
    const bag = [pack, make('equipment', 'rope', inside), make('equipment', 'map', inside)];
    const [a, b] = await exchange(
      { actor: who(bag), marked: { pack: 1, map: 1 } },
      { actor: who(), marked: {} },
    );
    expect(things(a)).toEqual([['rope', 1]]);
    expect(named(a, 'rope').system.containerId).toBeNull();
    expect(things(b)).toEqual([
      ['map', 1],
      ['pack', 1],
    ]);
    expect(named(b, 'map').system.containerId).toBeNull();
  });

  it('a scroll takes its spell along', async () => {
    const scroll = make('consumable', 'scroll', { category: 'scroll' });
    const spell = make('spell', 'fear', { entryId: 'scroll' });
    const [a, b] = await exchange(
      { actor: who([scroll, spell]), marked: { scroll: 1 } },
      { actor: who(), marked: {} },
    );
    expect(a.items).toEqual([]);
    expect(b.items.map((it) => it.type).sort()).toEqual(['consumable', 'spell']);
    expect(named(b, 'fear').system.entryId).toBe(named(b, 'scroll').id);
  });

  it('nothing moves when there is less than was offered', async () => {
    const offers = (marked: Record<string, number>): readonly [TradeOffer, TradeOffer] => [
      { actor: who([make('weapon', 'axe')], { coins: { gp: 1 } }), marked },
      { actor: who(), marked: {} },
    ];
    expect(await trade.exchange(offers({ axe: 2 }), 'en')).toBeNull();
    expect(await trade.exchange(offers({ gone: 1 }), 'en')).toBeNull();
    expect(await trade.exchange(offers({ 'coins:gp': 2 }), 'en')).toBeNull();
  });
});

describe('the card of an encounter', () => {
  it('says who gave what; an exchange takes two actions', () => {
    const [good] = trade.goods(who([make('weapon', 'axe', {}, 'Axe')]));
    const names = { giver: 'Amiri', receiver: 'Valeros' };
    expect(trade.card({ ...names, good: good! }, 'en')).toMatchObject({
      content: 'Amiri gives Axe to Valeros.',
      actionCost: '1',
      traits: ['manipulate'],
    });
    expect(trade.card(names, 'ru')).toMatchObject({ actionCost: '2' });
  });
});
