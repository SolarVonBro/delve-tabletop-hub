import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import type {
  TradeAct,
  TradeEvent,
  TradeGoodView,
  TradeNote,
  TradeNoteKey,
  TradeParty,
  TradeView,
} from '@delve/networking';

/** The trade of this user as their windows show it; the host decides everything (`TradeDesk`). */

export type TradeRequest = Extract<TradeEvent, { kind: 'ask' }>;

export interface OpenTrade {
  readonly id: string;
  readonly self: TradeParty;
  readonly marked: Readonly<Record<string, number>>;
  readonly accepted: boolean;
  readonly trader: Omit<TradeView['trader'], 'goods'> & {
    readonly goods: readonly TradeGoodView[];
  };
}

export interface TradingOptions {
  /** `undefined` = the host has refused the command, and the user knows it. */
  readonly send: (act: TradeAct) => Promise<TradeNote | null | undefined>;
  readonly notify: (note: TradeNote) => void;
  /** A request is on its way to the other user. */
  readonly onRequested: (traderName: string) => void;
}

export interface Trading {
  /** Somebody asks this user for a trade. */
  readonly asked: ShallowRef<TradeRequest | null>;
  readonly trade: ShallowRef<OpenTrade | null>;
  /** Asks, is asked, or trades: one thing at a time. */
  readonly isBusy: ComputedRef<boolean>;
  receive(event: TradeEvent): void;
  request(act: Omit<Extract<TradeAct, { kind: 'request' }>, 'kind'>, name: string): Promise<void>;
  answer(accepted: boolean): void;
  mark(goodId: string, count: number): void;
  toggleAccepted(): void;
  /** Leaves the trade: nothing changes hands. */
  leave(): void;
  /** The connection is back: the trade may be over by now. */
  reconnected(): Promise<void>;
  /** The table is gone, and the trade with it. */
  reset(): void;
}

export function createTrading({ send, notify, onRequested }: TradingOptions): Trading {
  const asked = shallowRef<TradeRequest | null>(null);
  const trade = shallowRef<OpenTrade | null>(null);
  const isWaiting = shallowRef(false);
  /** Own changes the host has not seen yet; until then its view of them is out of date. */
  let onTheWay = 0;
  let hasMissed = false;
  /** Trade that was left while the host could not be reached. */
  let left: string | null = null;

  function show({ tradeId, self, trader }: TradeView): void {
    const known = trade.value?.id === tradeId ? trade.value : null;
    const isOwnNews = !known || onTheWay === 0;
    if (!isOwnNews) hasMissed = true;
    const { goods = known?.trader.goods ?? [], ...rest } = trader;
    trade.value = {
      id: tradeId,
      self: self.party,
      marked: isOwnNews ? self.marked : known.marked,
      accepted: isOwnNews ? self.accepted : known.accepted,
      trader: { ...rest, goods },
    };
    isWaiting.value = false;
    asked.value = null;
  }

  function receive(event: TradeEvent): void {
    if (event.kind === 'ask') {
      asked.value = event;
      return;
    }
    if (event.kind === 'view') {
      show(event.view);
      return;
    }
    if (asked.value?.tradeId === event.tradeId) asked.value = null;
    if (trade.value?.id === event.tradeId) trade.value = null;
    isWaiting.value = false;
    if (event.note) notify(event.note);
  }

  async function update(patch: Pick<OpenTrade, 'marked'> & { accepted?: boolean }): Promise<void> {
    const now = trade.value;
    if (!now) return;
    trade.value = { ...now, ...patch };
    onTheWay += 1;
    const answer = await send({
      kind: 'update',
      tradeId: now.id,
      ...patch,
      ...(patch.accepted === undefined ? {} : { seen: now.trader.revision }),
    });
    onTheWay -= 1;
    if (answer?.key === 'notTrading') over(now.id);
    else if (answer) notify(answer);
    if (onTheWay > 0 || trade.value?.id !== now.id) return;
    // What the host said in the meantime was left out: a refused change among it, perhaps
    if (hasMissed || answer !== null) await resync();
  }

  function over(tradeId: string): void {
    if (trade.value?.id !== tradeId) return;
    const { user } = trade.value.trader;
    trade.value = null;
    notify({ key: 'notTrading', params: { user } });
  }

  async function leaveTrade(tradeId: string): Promise<void> {
    left = null;
    if ((await send({ kind: 'abort', tradeId })) === undefined) left = tradeId;
  }

  async function resync(): Promise<void> {
    hasMissed = false;
    if (left) void leaveTrade(left);
    const tradeId = trade.value?.id ?? asked.value?.tradeId;
    if (!tradeId) return;
    const answer = await send({ kind: 'sync', tradeId });
    if (answer?.key !== 'notTrading') return;
    if (asked.value?.tradeId === tradeId) asked.value = null;
    over(tradeId);
  }

  return {
    asked,
    trade,
    isBusy: computed(() => isWaiting.value || asked.value !== null || trade.value !== null),
    receive,
    async request(act, name) {
      if (isWaiting.value || asked.value || trade.value) {
        notify({ key: 'busy', params: {} });
        return;
      }
      isWaiting.value = true;
      const answer = await send({ kind: 'request', ...act });
      if (answer === null) {
        if (isWaiting.value) onRequested(name);
        return;
      }
      isWaiting.value = false;
      if (answer) notify(answer);
    },
    answer(accepted) {
      const request = asked.value;
      if (!request) return;
      asked.value = null;
      void send({ kind: 'answer', tradeId: request.tradeId, accepted });
    },
    mark(goodId, count) {
      const now = trade.value;
      if (!now || now.trader.accepted || (now.marked[goodId] ?? 0) === count) return;
      const { [goodId]: _, ...others } = now.marked;
      void update({ marked: count > 0 ? { ...others, [goodId]: count } : others });
    },
    toggleAccepted() {
      const now = trade.value;
      if (now) void update({ marked: now.marked, accepted: !now.accepted });
    },
    leave() {
      const now = trade.value;
      trade.value = null;
      if (now) void leaveTrade(now.id);
    },
    async reconnected() {
      // The answer to a request may have been lost
      isWaiting.value = false;
      await resync();
    },
    reset() {
      asked.value = null;
      trade.value = null;
      isWaiting.value = false;
      left = null;
    },
  };
}

export const TRADE_NOTE_TONES: Readonly<
  Record<TradeNoteKey, 'info' | 'success' | 'warning' | 'danger'>
> = {
  aborted: 'warning',
  busy: 'warning',
  changed: 'warning',
  engaged: 'danger',
  finished: 'success',
  giftAccepted: 'success',
  giftDeclined: 'danger',
  giftReceived: 'success',
  impossible: 'warning',
  loggedOut: 'danger',
  noItems: 'info',
  notTrading: 'danger',
  outOfReach: 'danger',
  requestDeclined: 'danger',
  requestExpired: 'danger',
  requestMissed: 'warning',
  unavailable: 'danger',
};
