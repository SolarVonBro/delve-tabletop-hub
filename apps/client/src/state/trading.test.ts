import { describe, expect, it } from 'vitest';
import type { TradeAct, TradeEvent, TradeNote, TradeView } from '@delve/networking';
import { createTrading } from './trading';

type Answer = TradeNote | null | undefined;

function setup() {
  const sent: { act: TradeAct; answer: (value: Answer) => Promise<void> }[] = [];
  const notes: string[] = [];
  const requested: string[] = [];
  const trading = createTrading({
    send: (act) =>
      new Promise((resolve) =>
        sent.push({
          act,
          async answer(value) {
            resolve(value);
            await new Promise((done) => setTimeout(done));
          },
        }),
      ),
    notify: ({ key }) => void notes.push(key),
    onRequested: (name) => void requested.push(name),
  });
  return { trading, sent, notes, requested };
}

const view = (
  self: Partial<TradeView['self']> = {},
  trader: Partial<TradeView['trader']> = {},
): TradeEvent => ({
  kind: 'view',
  view: {
    tradeId: 't1',
    self: { party: { actorId: 'a' }, marked: {}, accepted: false, ...self },
    trader: {
      actorId: 'b',
      name: 'Val',
      user: 'Ben',
      img: '',
      marked: {},
      accepted: false,
      revision: 0,
      ...trader,
    },
  },
});
const GOOD = {
  id: 'potion',
  name: { ru: 'Зелье', en: 'Potion' },
  img: '',
  quantity: 3,
  shown: true,
};

describe('trade of one user', () => {
  it('one request at a time, open until the other side answers', async () => {
    const { trading, sent, notes, requested } = setup();
    const party = { self: { actorId: 'a' }, trader: { actorId: 'b' } };
    void trading.request(party, 'Val');
    expect(trading.isBusy.value).toBe(true);
    await sent[0]!.answer(null);
    expect(requested).toEqual(['Val']);
    await trading.request(party, 'Val');
    expect(notes).toEqual(['busy']);
    trading.receive({ kind: 'end', tradeId: 't1', note: { key: 'requestDeclined', params: {} } });
    expect(trading.isBusy.value).toBe(false);

    void trading.request(party, 'Val');
    await sent[1]!.answer({ key: 'impossible', params: {} });
    expect(trading.isBusy.value).toBe(false);
    expect(notes).toEqual(['busy', 'requestDeclined', 'impossible']);
  });

  it('own marks are shown at once and are not taken back by news that are older', async () => {
    const { trading, sent } = setup();
    trading.receive(view({ marked: { sword: 1 } }, { goods: [GOOD] }));
    trading.mark('arrow', 5);
    trading.receive(view({ marked: { sword: 1 } }, { marked: { potion: 1 }, revision: 1 }));
    expect(trading.trade.value).toMatchObject({
      marked: { sword: 1, arrow: 5 },
      trader: { marked: { potion: 1 }, goods: [GOOD] },
    });
    await sent[0]!.answer(null);
    // One of the news was skipped: the host is asked how things stand
    expect(sent[1]!.act).toEqual({ kind: 'sync', tradeId: 't1' });
    trading.receive(view({ marked: { sword: 1, arrow: 4 } }));
    expect(trading.trade.value!.marked).toEqual({ sword: 1, arrow: 4 });
    trading.mark('sword', 0);
    expect(trading.trade.value!.marked).toEqual({ arrow: 4 });
  });

  it('consent names the offer it is about; an agreed offer cannot be changed', () => {
    const { trading, sent } = setup();
    trading.receive(view({ marked: { sword: 1 } }, { accepted: true, revision: 7 }));
    trading.mark('sword', 0);
    expect(sent).toEqual([]);
    trading.toggleAccepted();
    expect(sent[0]!.act).toEqual({
      kind: 'update',
      tradeId: 't1',
      marked: { sword: 1 },
      accepted: true,
      seen: 7,
    });
  });

  it('after a broken connection the trade may be over', async () => {
    const { trading, sent, notes } = setup();
    trading.receive(view());
    void trading.reconnected();
    await sent[0]!.answer({ key: 'notTrading', params: {} });
    expect(trading.trade.value).toBeNull();
    expect(notes).toEqual(['notTrading']);

    trading.receive(view());
    trading.leave();
    await sent[1]!.answer(undefined);
    void trading.reconnected();
    expect(sent[2]!.act).toEqual({ kind: 'abort', tradeId: 't1' });
  });

  it('answers a request once', () => {
    const { trading, sent } = setup();
    trading.receive({ kind: 'ask', tradeId: 't1', self: 'Ami', trader: 'Val', user: 'Ben' });
    trading.answer(true);
    trading.answer(false);
    expect(sent.map(({ act }) => act)).toEqual([{ kind: 'answer', tradeId: 't1', accepted: true }]);
  });
});
