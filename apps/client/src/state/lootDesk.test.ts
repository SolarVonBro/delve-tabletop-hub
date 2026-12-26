import { describe, expect, it, vi } from 'vitest';
import type { ActorItemsChange, ActorLootProvider } from '@delve/sdk';
import { createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import type { ItemHolder } from './actorItems';
import { LootDesk, type LootUser } from './lootDesk';

const ANN: LootUser = { id: 'ann', name: 'Ann', character: 'Amiri' };
const GM: LootUser = { id: 'gm', name: 'GM', character: null };

/** Creatures whose goods are only numbers. */
function table() {
  const actors = new Map<string, ActorDocument>();
  const add = (id: string, type: string, stock: number): void =>
    void actors.set(id, createDocument('Actor', { name: id, type, system: { stock } }, { id }));
  add('Amiri', 'hero', 0);
  add('Chest', 'chest', 1);
  add('Shop', 'shop', 5);
  add('Goblin', 'foe', 3);
  const tokens = new Map<string, TokenDocument>();
  const change = (stock: number): ActorItemsChange => ({
    create: [],
    update: [],
    remove: [],
    system: { stock },
    notices: [],
  });
  const stock = (id: string): number => Number(actors.get(id)!.system.stock);
  const transfer = vi.fn<ActorLootProvider['transfer']>(async ({ from, to, quantity = 1 }) => {
    const [a, b] = [Number(from.system.stock), Number(to.system.stock)];
    await Promise.resolve();
    return a < quantity ? 'gone' : [change(a - quantity), change(b + quantity)];
  });
  const provider: ActorLootProvider = {
    isListed: () => true,
    isOpen: (actor, access, token) =>
      actor.type === 'foe' ? token?.overlayEffect === 'dead' : actor.type !== 'hero' && access > 0,
    remains: () => null,
    checksReach: () => false,
    dealOf: (from, to) => (from.type === 'shop' ? 'purchase' : to.type === 'shop' ? 'sale' : null),
    good: () => ({
      id: 'x',
      name: { ru: 'Вещь', en: 'Thing' },
      img: '',
      quantity: 1,
      stowed: false,
    }),
    ask: () => null,
    transfer,
    transferAll: ({ system }, to) =>
      Promise.resolve(
        Number(system.stock) > 0
          ? [change(0), change(Number(system.stock) + Number(to.system.stock))]
          : null,
      ),
    message: ({ from, to, good }) => ({
      speaker: from.name,
      title: '',
      content: `${from.name}>${to.name}${good ? '' : '!'}`,
      traits: [],
      img: '',
      actionCost: '1',
    }),
  };
  const holder = (id: string): ItemHolder | null =>
    actors.has(id)
      ? {
          id,
          read: () => actors.get(id) ?? null,
          apply: ({ system }) => void actors.set(id, { ...actors.get(id)!, system: { ...system } }),
        }
      : null;
  const said: string[] = [];
  const desk = new LootDesk({
    provider: () => provider,
    locale: () => 'en',
    holder: ({ actorId, tokenId }) =>
      holder(tokenId ? (tokens.get(tokenId)?.actorId ?? '') : (actorId ?? '')),
    token: (id) => tokens.get(id) ?? null,
    access: (user, actor) =>
      user === GM || actor.id === 'Amiri' ? 3 : actor.id === 'Goblin' ? 0 : 1,
    nameOf: (it) => it.id,
    changed: () => {},
    tell: ({ content }) => void said.push(content),
  });
  const take = (user: LootUser, from: string, to: string, more = {}) =>
    desk.transfer(user, {
      from: { actorId: from },
      to: { actorId: to },
      itemId: 'x',
      quantity: 1,
      ...more,
    });
  return { desk, stock, take, said, tokens, transfer };
}

describe('taking things that are open to everybody', () => {
  it('moves a thing for a player and tells the table', async () => {
    const { take, stock, said } = table();
    expect(await take(ANN, 'Chest', 'Amiri')).toBeNull();
    expect([stock('Chest'), stock('Amiri')]).toEqual([0, 1]);
    expect(said).toEqual(['Chest>Amiri']);
  });

  it('gives the last piece to one of two players who ask at once', async () => {
    const { take, stock } = table();
    const answers = await Promise.all([take(ANN, 'Chest', 'Amiri'), take(ANN, 'Chest', 'Amiri')]);
    expect(answers).toEqual([null, 'gone']);
    expect(stock('Amiri')).toBe(1);
  });

  it('a player pays in a shop, also when they say it is a gift; the GM may give things away', async () => {
    const { take, transfer } = table();
    await take(ANN, 'Shop', 'Amiri', { isGift: true });
    expect(transfer.mock.lastCall?.[0].isPaid).toBe(true);
    await take(GM, 'Shop', 'Amiri', { isGift: true });
    expect(transfer.mock.lastCall?.[0].isPaid).toBe(false);
    await take(ANN, 'Amiri', 'Shop', { isGift: true });
    expect(transfer.mock.lastCall?.[0].isPaid).toBe(false);
  });

  it('a player takes nothing from the living or from a hidden token', async () => {
    const { take, stock, tokens } = table();
    const token = createDocument('Token', { actorId: 'Goblin' }, { id: 't' });
    tokens.set('t', token);
    const from = { from: { tokenId: 't' } };
    expect(await take(ANN, '', 'Amiri', from)).toBe('noRights');
    tokens.set('t', { ...token, overlayEffect: 'dead', hidden: true });
    expect(await take(ANN, '', 'Amiri', from)).toBe('noRights');
    tokens.set('t', { ...token, overlayEffect: 'dead' });
    expect(await take(ANN, '', 'Amiri', from)).toBeNull();
    expect(stock('Goblin')).toBe(2);
  });

  it('tells the table that the buyer is short of coins, and the GM alone in the window', async () => {
    const { take, said, transfer } = table();
    transfer.mockResolvedValue('funds');
    expect(await take(ANN, 'Shop', 'Amiri')).toBeNull();
    expect(said).toEqual(['Shop>Amiri!']);
    expect(await take(GM, 'Shop', 'Amiri')).toBe('funds');
    expect(said).toHaveLength(1);
  });

  it('empties one creature into another', async () => {
    const { desk, stock } = table();
    expect(await desk.transferAll({ actorId: 'Goblin' }, { actorId: 'Chest' })).toBe(true);
    expect([stock('Goblin'), stock('Chest')]).toEqual([0, 4]);
    expect(await desk.transferAll({ actorId: 'Goblin' }, { actorId: 'Chest' })).toBe(false);
  });
});
