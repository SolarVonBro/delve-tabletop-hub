import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TradeAct, TradeEvent, TradeParty, TradeView } from '@delve/networking';
import type { ActorItemsChange, ActorTradeProvider, TradeGood } from '@delve/sdk';
import { createDocument, type ActorDocument } from '@delve/shared';
import type { ItemHolder } from './actorItems';
import { REQUEST_TIMEOUT_MS, TradeDesk, type TradeResult, type TradeUser } from './tradeDesk';

type Stock = Record<string, number>;

const stockOf = (actor: ActorDocument): Stock => actor.system.stock as Stock;
const same = (a: Stock, b: Stock): Stock =>
  Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .map((key) => [key, (a[key] ?? 0) + (b[key] ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );
const minus = (a: Stock, b: Stock): Stock =>
  same(a, Object.fromEntries(Object.entries(b).map(([key, n]) => [key, -n])));

/** A table with goods that are only numbers: `bag:*` things are put away. */
function table() {
  const actors = new Map<string, ActorDocument>();
  const add = (id: string, side: string | null, stock: Stock): void =>
    void actors.set(
      id,
      createDocument('Actor', { name: id, type: 'hero', system: { side, stock } }, { id }),
    );
  add('Amiri', 'party', { sword: 1, arrow: 20, 'bag:letter': 1 });
  add('Valeros', 'party', { shield: 1, potion: 3 });
  add('Merchant', null, { rope: 5 });
  add('Goblin', 'foe', { knife: 1 });

  const users: { -readonly [K in keyof TradeUser]: TradeUser[K] }[] = [
    { id: 'gm', name: 'GM', isGm: true, online: true, characterId: null },
    { id: 'ann', name: 'Ann', isGm: false, online: true, characterId: 'Amiri' },
    { id: 'ben', name: 'Ben', isGm: false, online: true, characterId: 'Valeros' },
  ];
  const owners: Record<string, string> = { ann: 'Amiri', ben: 'Valeros' };
  const events: Record<string, TradeEvent[]> = { gm: [], ann: [], ben: [] };
  const results: TradeResult[] = [];
  const state = { reach: true, checksReach: false, duringExchange: (): void => {} };

  const provider: ActorTradeProvider = {
    relation: (a, b) =>
      b.system.side === null ? 'neutral' : a.system.side === b.system.side ? 'ally' : null,
    checksReach: () => state.checksReach,
    reach: () => 5,
    goods: (actor) =>
      Object.entries(stockOf(actor)).map(([id, quantity]): TradeGood => ({
        id,
        name: { ru: id, en: id },
        img: '',
        quantity,
        stowed: id.startsWith('bag:'),
      })),
    async exchange([a, b]) {
      await Promise.resolve();
      state.duringExchange();
      const change = (own: Stock, gives: Stock, gets: Stock): ActorItemsChange => ({
        create: [],
        update: [],
        remove: [],
        system: { stock: same(minus(own, gives), gets) },
        notices: [],
      });
      return [
        change(stockOf(a.actor), a.marked, b.marked),
        change(stockOf(b.actor), b.marked, a.marked),
      ];
    },
    card: () => ({ title: '', content: '', traits: [], img: '', actionCost: '1' }),
  };

  const setStock = (id: string, stock: Stock): void => {
    const actor = actors.get(id)!;
    // The host compares what a creature carries by its items and coins
    actors.set(id, { ...actor, system: { ...actor.system, stock, coins: { ...stock } } });
  };
  const holder = ({ actorId = '' }: TradeParty): ItemHolder | null =>
    actors.has(actorId)
      ? {
          id: actorId,
          read: () => actors.get(actorId) ?? null,
          apply: ({ system }) => setStock(actorId, system!.stock as Stock),
        }
      : null;

  const desk = new TradeDesk({
    provider: () => provider,
    locale: () => 'en',
    users: () => users,
    holder,
    owns: (userId, actor) => userId === 'gm' || owners[userId] === actor.id,
    nameFor: (_, h) => h.read()?.name ?? '',
    inReach: () => state.reach,
    send: (userId, event) => void events[userId]!.push(event),
    changed: () => {},
    concluded: (result) => void results.push(result),
  });

  const last = (user: string): TradeEvent | undefined => events[user]!.at(-1);
  const view = (user: string): TradeView => {
    const event = events[user]!.filter((e) => e.kind === 'view').at(-1);
    if (event?.kind !== 'view') throw new Error(`${user} sees no trade`);
    return event.view;
  };
  const note = (user: string): string | null | undefined => {
    const event = last(user);
    return event?.kind === 'end' ? (event.note?.key ?? null) : undefined;
  };
  const ask = (
    user: string,
    self: string,
    trader: string,
    more: Pick<Extract<TradeAct, { kind: 'request' }>, 'itemId' | 'gift'> = {},
  ) =>
    desk.act(user, {
      kind: 'request',
      self: { actorId: self },
      trader: { actorId: trader },
      ...more,
    });
  const tradeId = (user: string): string => {
    const event = events[user]!.filter((e) => e.kind === 'ask').at(-1);
    return event?.kind === 'ask' ? event.tradeId : '';
  };
  const stock = (id: string): Stock => stockOf(actors.get(id)!);
  /** Ann offers a trade to Ben, and Ben agrees to talk. */
  const open = (itemId?: string): string => {
    expect(ask('ann', 'Amiri', 'Valeros', itemId ? { itemId } : {})).toBeNull();
    const id = tradeId('ben');
    desk.act('ben', { kind: 'answer', tradeId: id, accepted: true });
    return id;
  };
  const accept = (user: string, id: string) =>
    desk.act(user, {
      kind: 'update',
      tradeId: id,
      accepted: true,
      seen: view(user).trader.revision,
    });
  return {
    desk,
    users,
    owners,
    events,
    results,
    state,
    ask,
    open,
    accept,
    view,
    note,
    last,
    stock,
    setStock,
    tradeId,
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('trade desk', () => {
  it('moves the things of both sides once both have agreed', async () => {
    const t = table();
    const id = t.open('sword');
    expect(t.view('ann').self.marked).toEqual({ sword: 1 });
    expect(t.view('ben').trader.marked).toEqual({ sword: 1 });
    t.desk.act('ben', { kind: 'update', tradeId: id, marked: { potion: 2, shield: 9, ghost: 1 } });
    expect(t.view('ann').trader.marked).toEqual({ potion: 2, shield: 1 });

    expect(await t.accept('ann', id)).toBeNull();
    expect(t.view('ben').trader.accepted).toBe(true);
    expect(t.stock('Amiri')).toHaveProperty('sword');
    expect(await t.accept('ben', id)).toBeNull();
    expect(t.stock('Amiri')).toEqual({ arrow: 20, 'bag:letter': 1, potion: 2, shield: 1 });
    expect(t.stock('Valeros')).toEqual({ potion: 1, sword: 1 });
    expect([t.note('ann'), t.note('ben')]).toEqual(['finished', 'finished']);
    expect(t.results).toHaveLength(1);
    expect(t.results[0]!.good).toBeUndefined();
  });

  it('allies see what the other one carries, but not what is put away until it is offered', () => {
    const t = table();
    const id = t.open();
    const seen = (): string[] =>
      t.view('ben').trader.goods!.map((good) => `${good.id}${good.shown ? '' : '?'}`);
    expect(seen()).toEqual(['sword', 'arrow']);
    t.desk.act('ann', { kind: 'update', tradeId: id, marked: { 'bag:letter': 1 } });
    expect(seen()).toEqual(['sword', 'arrow', 'bag:letter?']);
  });

  it('a neutral creature shows only what it offers, the GM sees everything', () => {
    const t = table();
    t.ask('ann', 'Amiri', 'Merchant');
    const id = t.tradeId('gm');
    t.desk.act('gm', { kind: 'answer', tradeId: id, accepted: true });
    expect(t.view('ann').trader.goods).toEqual([]);
    expect(t.view('gm').trader.goods!.map((good) => good.id)).toContain('bag:letter');
    t.desk.act('gm', { kind: 'update', tradeId: id, marked: { rope: 2 } });
    expect(t.view('ann').trader.goods).toMatchObject([{ id: 'rope', shown: false }]);
  });

  it('nobody can agree to an offer they have not seen, or change one that is agreed to', () => {
    const t = table();
    const id = t.open('sword');
    const { revision } = t.view('ben').trader;
    t.desk.act('ann', { kind: 'update', tradeId: id, marked: {} });
    const late = t.desk.act('ben', { kind: 'update', tradeId: id, accepted: true, seen: revision });
    expect(late).toMatchObject({ key: 'changed' });
    expect(t.view('ben').self.accepted).toBe(false);

    t.desk.act('ann', { kind: 'update', tradeId: id, marked: { sword: 1 } });
    void t.accept('ben', id);
    t.desk.act('ann', { kind: 'update', tradeId: id, marked: {} });
    expect(t.view('ann').self.marked).toEqual({ sword: 1 });
  });

  it('an offered thing that is used up leaves the offer and takes the consent away', () => {
    const t = table();
    const id = t.open('sword');
    t.desk.act('ben', { kind: 'update', tradeId: id, marked: { potion: 3 } });
    void t.accept('ann', id);
    t.setStock('Valeros', { shield: 1, potion: 1 });
    t.desk.refresh();
    expect(t.view('ann').trader.marked).toEqual({ potion: 1 });
    expect(t.view('ann').self.accepted).toBe(false);
  });

  it('counts again when something changes while the things are being moved', async () => {
    const t = table();
    const id = t.open('sword');
    let isFirst = true;
    t.state.duringExchange = () => {
      if (isFirst) t.setStock('Valeros', { shield: 1, potion: 7 });
      isFirst = false;
    };
    void t.accept('ann', id);
    await t.accept('ben', id);
    expect(t.stock('Valeros')).toEqual({ shield: 1, potion: 7, sword: 1 });
  });

  it('a present needs one consent and goes with its quantity', async () => {
    const t = table();
    t.ask('ann', 'Amiri', 'Valeros', { itemId: 'arrow', gift: 5 });
    expect(t.last('ben')).toMatchObject({ kind: 'ask', user: 'Ann', gift: { quantity: 5 } });
    const id = t.tradeId('ben');
    await t.desk.act('ben', { kind: 'answer', tradeId: id, accepted: true });
    expect([t.stock('Amiri').arrow, t.stock('Valeros').arrow]).toEqual([15, 5]);
    expect([t.note('ann'), t.note('ben')]).toEqual(['giftAccepted', 'giftReceived']);
    expect(t.results[0]).toMatchObject({ giver: { userId: 'ann' }, good: { id: 'arrow' } });

    t.ask('ann', 'Amiri', 'Valeros', { itemId: 'sword', gift: 1 });
    t.desk.act('ben', { kind: 'answer', tradeId: t.tradeId('ben'), accepted: false });
    expect(t.note('ann')).toBe('giftDeclined');
    expect(t.stock('Amiri').sword).toBe(1);
  });

  it('refuses what cannot be traded', () => {
    const t = table();
    const key = (answer: unknown): unknown => (answer as { key?: string } | null)?.key;
    expect(key(t.ask('ann', 'Amiri', 'Goblin'))).toBe('impossible');
    expect(key(t.ask('ann', 'Valeros', 'Amiri'))).toBe('impossible');
    expect(key(t.ask('ann', 'Amiri', 'Amiri'))).toBe('impossible');
    expect(key(t.ask('ann', 'Amiri', 'Valeros', { itemId: 'shield' }))).toBe('impossible');
    expect(key(t.ask('ann', 'Amiri', 'Valeros', { itemId: 'sword', gift: 2 }))).toBe('impossible');
    t.state.checksReach = true;
    t.state.reach = false;
    expect(key(t.ask('ann', 'Amiri', 'Valeros'))).toBe('outOfReach');
    t.state.reach = true;
    expect(t.ask('ann', 'Amiri', 'Valeros')).toBeNull();
    expect(key(t.ask('ann', 'Amiri', 'Valeros'))).toBe('busy');
    expect(key(t.ask('gm', 'Amiri', 'Valeros'))).toBe('engaged');
  });

  it('the player answers for their character, the GM when the player is away', () => {
    const t = table();
    t.users[2]!.online = false;
    t.ask('ann', 'Amiri', 'Valeros');
    expect(t.last('gm')).toMatchObject({ kind: 'ask', self: 'Valeros' });
    expect(t.events.ben).toEqual([]);
  });

  it('ends when nobody answers, somebody leaves, or loses the creature', () => {
    const t = table();
    t.ask('ann', 'Amiri', 'Valeros');
    vi.advanceTimersByTime(REQUEST_TIMEOUT_MS);
    expect([t.note('ann'), t.note('ben')]).toEqual(['requestExpired', 'requestMissed']);

    t.desk.act('ben', { kind: 'abort', tradeId: t.open('sword') });
    expect(t.note('ann')).toBe('aborted');

    t.open();
    t.owners.ben = '';
    t.desk.refresh();
    expect(t.note('ann')).toBe('unavailable');
    t.owners.ben = 'Valeros';

    const id = t.open();
    t.users[2]!.online = false;
    t.desk.refresh();
    expect(t.note('ann')).toBe('loggedOut');
    expect(t.desk.act('ben', { kind: 'sync', tradeId: id })).toMatchObject({ key: 'notTrading' });
  });

  it('nothing offered: the trade is over, nothing has happened', async () => {
    const t = table();
    const id = t.open();
    void t.accept('ann', id);
    await t.accept('ben', id);
    expect(t.note('ann')).toBe('noItems');
    expect(t.results).toEqual([]);
  });
});
