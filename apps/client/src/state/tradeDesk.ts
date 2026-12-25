import type {
  TradeAct,
  TradeEvent,
  TradeGoodView,
  TradeNote,
  TradeNoteKey,
  TradeParty,
} from '@delve/networking';
import type { ActorTradeProvider, TradeGood } from '@delve/sdk';
import { generateId, type ActorDocument } from '@delve/shared';
import type { ItemHolder } from './actorItems';

/**
 * Trades between users (`TradeDialog` of `foundryvtt/pf2e`). There the two clients talk to each other and
 * each changes its own actor; here the host keeps the trade, checks every step and moves the things of
 * both sides at once, so nobody can offer what they do not have or keep what they have given.
 */

export interface TradeUser {
  readonly id: string;
  readonly name: string;
  readonly isGm: boolean;
  readonly online: boolean;
  readonly characterId: string | null;
}

export interface TradeSide {
  readonly userId: string;
  readonly holder: ItemHolder;
}

/** What has changed hands, for the chat. */
export interface TradeResult {
  readonly initiator: TradeSide;
  readonly giver: TradeSide;
  readonly receiver: TradeSide;
  /** Absent when both sides gave something. */
  readonly good?: TradeGood;
}

export interface TradeTable {
  readonly provider: () => ActorTradeProvider | null;
  readonly locale: () => 'ru' | 'en';
  readonly users: () => readonly TradeUser[];
  readonly holder: (party: TradeParty) => ItemHolder | null;
  readonly owns: (userId: string, actor: ActorDocument) => boolean;
  /** Name of the creature as this user may know it. */
  readonly nameFor: (userId: string, holder: ItemHolder) => string;
  readonly inReach: (a: ItemHolder, b: ItemHolder) => boolean;
  readonly send: (userId: string, event: TradeEvent) => void;
  /** After the things of a holder have changed. */
  readonly changed: (holder: ItemHolder) => void;
  readonly concluded: (result: TradeResult) => void;
}

/** A request nobody answers is over after this time. */
export const REQUEST_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 5;

type Marks = Record<string, number>;

interface Side extends TradeSide {
  marked: Marks;
  accepted: boolean;
  /** Grows with every change of `marked`. */
  revision: number;
  /** What this user was told last: all of it, and the goods of the other side. */
  told: string;
  toldGoods: string;
}

interface Trade {
  readonly id: string;
  /** The one who asked goes first. */
  readonly sides: readonly [Side, Side];
  readonly itemId: string | null;
  /** Pieces of the item that are a present; 0 = a trade. */
  readonly gift: number;
  stage: 'asked' | 'open' | 'closing';
  timer: ReturnType<typeof setTimeout> | null;
}

export const partyOf = ({ id }: ItemHolder): TradeParty =>
  id.startsWith('token:') ? { tokenId: id.slice('token:'.length) } : { actorId: id };

const isSame = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

const gearOf = (actor: ActorDocument | null): unknown => actor && [actor.items, actor.system.coins];

const hasMarks = (side: Side): boolean => Object.keys(side.marked).length > 0;

const sameMarks = (a: Marks, b: Marks): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([id, count]) => b[id] === count);

/** Offered pieces that there really are. */
function clampMarks(marked: Marks, goods: readonly TradeGood[]): Marks {
  return Object.fromEntries(
    goods
      .map(({ id, quantity }) => [id, Math.min(marked[id] ?? 0, quantity)] as const)
      .filter(([, count]) => count > 0),
  );
}

export class TradeDesk {
  private readonly trades = new Map<string, Trade>();

  constructor(private readonly table: TradeTable) {}

  /** One step of a user; the answer is what to tell them, `null` when there is nothing to say. */
  act(userId: string, act: TradeAct): TradeNote | null | Promise<TradeNote | null> {
    this.refresh();
    if (act.kind === 'request') return this.request(userId, act);
    const trade = this.trades.get(act.tradeId);
    const at = trade?.sides.findIndex((side) => side.userId === userId) ?? -1;
    if (!trade || at < 0) {
      // An answer to a request that is over, or the end of a trade that is over
      return act.kind === 'abort' || act.kind === 'answer' ? null : note('notTrading');
    }
    const [mine, theirs] = at === 0 ? trade.sides : ([...trade.sides].reverse() as [Side, Side]);
    switch (act.kind) {
      case 'answer':
        return at === 1 && trade.stage === 'asked' ? this.answer(trade, act.accepted) : null;
      case 'update':
        return trade.stage === 'open' ? this.update(trade, mine, theirs, act) : null;
      case 'abort':
        if (trade.stage !== 'closing') this.abort(trade, mine, theirs);
        return null;
      case 'sync':
        if (trade.stage === 'open') this.show(trade, mine, theirs, true);
        return null;
    }
  }

  /** Something at the table has changed: users, rights, or what the creatures carry. */
  refresh(): void {
    for (const trade of [...this.trades.values()]) {
      if (trade.stage === 'closing') continue;
      const gone = trade.sides.find(({ userId }) => !this.user(userId)?.online);
      if (gone) {
        this.end(trade, () => note('loggedOut', { user: this.userName(gone) }));
        continue;
      }
      const lost = trade.sides.find(({ userId, holder }) => {
        const actor = holder.read();
        return !actor || !this.table.owns(userId, actor);
      });
      if (lost) {
        this.end(trade, () => note('unavailable', { user: this.userName(lost) }));
        continue;
      }
      if (trade.stage !== 'open') continue;
      const [a, b] = trade.sides;
      this.trim(a, b);
      this.trim(b, a);
      this.show(trade, a, b);
      this.show(trade, b, a);
    }
  }

  dispose(): void {
    for (const trade of this.trades.values()) if (trade.timer) clearTimeout(trade.timer);
    this.trades.clear();
  }

  // -------------------------------------------------------------------------
  // Steps
  // -------------------------------------------------------------------------
  private request(
    userId: string,
    { self, trader, itemId, gift = 0 }: Extract<TradeAct, { kind: 'request' }>,
  ): TradeNote | null {
    const { table } = this;
    const provider = table.provider();
    if (this.tradeOf(userId)) return note('busy');
    const own = table.holder(self);
    const other = table.holder(trader);
    const [ownActor, otherActor] = [own?.read(), other?.read()];
    const partner = otherActor && this.partnerFor(userId, otherActor);
    const name = other ? table.nameFor(userId, other) : '';
    if (
      !provider ||
      !own ||
      !other ||
      !ownActor ||
      !otherActor ||
      !partner ||
      own.id === other.id ||
      !table.owns(userId, ownActor) ||
      !provider.relation(ownActor, otherActor)
    ) {
      return note('impossible', { trader: name });
    }
    const item = itemId ? provider.goods(ownActor).find((good) => good.id === itemId) : undefined;
    if (itemId && (!item || gift > item.quantity)) return note('impossible', { trader: name });
    if (provider.checksReach() && !table.inReach(own, other)) {
      return note('outOfReach', { self: ownActor.name, trader: name });
    }
    if (this.tradeOf(partner.id)) return note('engaged', { user: partner.name });

    const side = (id: string, holder: ItemHolder): Side => ({
      userId: id,
      holder,
      marked: {},
      accepted: false,
      revision: 0,
      told: '',
      toldGoods: '',
    });
    const trade: Trade = {
      id: generateId(),
      sides: [side(userId, own), side(partner.id, other)],
      itemId: item?.id ?? null,
      gift: item ? gift : 0,
      stage: 'asked',
      timer: setTimeout(() => this.expire(trade), REQUEST_TIMEOUT_MS),
    };
    this.trades.set(trade.id, trade);
    table.send(partner.id, {
      kind: 'ask',
      tradeId: trade.id,
      self: otherActor.name,
      trader: table.nameFor(partner.id, own),
      user: this.userName(trade.sides[0]),
      ...(item && gift > 0 ? { gift: { ...viewOf(item, true), quantity: gift } } : {}),
    });
    return null;
  }

  private answer(trade: Trade, accepted: boolean): null | Promise<null> {
    const [asker, asked] = trade.sides;
    if (!accepted) {
      this.forget(trade);
      this.table.send(asker.userId, {
        kind: 'end',
        tradeId: trade.id,
        note: note(trade.gift > 0 ? 'giftDeclined' : 'requestDeclined', {
          trader: this.table.nameFor(asker.userId, asked.holder),
          user: this.userName(asked),
        }),
      });
      return null;
    }
    if (trade.timer) clearTimeout(trade.timer);
    trade.timer = null;
    const offered = this.goods(asker).find((good) => good.id === trade.itemId);
    if (offered) asker.marked = { [offered.id]: trade.gift || offered.quantity };
    if (trade.gift > 0) return this.conclude(trade);
    trade.stage = 'open';
    this.show(trade, asker, asked);
    this.show(trade, asked, asker);
    return null;
  }

  private update(
    trade: Trade,
    mine: Side,
    theirs: Side,
    { marked, accepted, seen }: Extract<TradeAct, { kind: 'update' }>,
  ): TradeNote | null | Promise<TradeNote | null> {
    if (marked) {
      const next = clampMarks(marked, this.goods(mine));
      const isChanged = !sameMarks(next, mine.marked);
      // What the other side has agreed to stays as it was
      if (isChanged && theirs.accepted) {
        this.show(trade, mine, theirs, true);
        return null;
      }
      if (isChanged) {
        mine.marked = next;
        mine.revision += 1;
      }
    }
    if (accepted && seen !== theirs.revision) {
      this.show(trade, theirs, mine);
      this.show(trade, mine, theirs, true);
      return note('changed');
    }
    if (accepted !== undefined) mine.accepted = accepted;
    if (mine.accepted && theirs.accepted) return this.conclude(trade);
    this.show(trade, theirs, mine);
    return null;
  }

  private abort(trade: Trade, mine: Side, theirs: Side): void {
    this.forget(trade);
    this.table.send(theirs.userId, {
      kind: 'end',
      tradeId: trade.id,
      note: note('aborted', { user: this.userName(mine) }),
    });
  }

  private expire(trade: Trade): void {
    const [asker] = trade.sides;
    this.end(trade, (side, other) =>
      side === asker
        ? note('requestExpired', { user: this.userName(other) })
        : note('requestMissed', {
            trader: this.table.nameFor(side.userId, other.holder),
            user: this.userName(other),
          }),
    );
  }

  /** Moves the things of both sides at once. */
  private async conclude(trade: Trade): Promise<null> {
    const { table } = this;
    const provider = table.provider();
    const [a, b] = trade.sides;
    trade.stage = 'closing';
    if (!hasMarks(a) && !hasMarks(b)) {
      this.end(trade, (side, other) =>
        trade.gift > 0
          ? note('impossible', { trader: table.nameFor(side.userId, other.holder) })
          : note('noItems'),
      );
      return null;
    }
    const given = [a, b].map((side) => this.goods(side).find((good) => side.marked[good.id]));
    for (let attempt = 0; provider && attempt < MAX_ATTEMPTS; attempt += 1) {
      const [own, other] = [a.holder.read(), b.holder.read()];
      const changes =
        own &&
        other &&
        (await provider
          .exchange(
            [
              { actor: own, marked: a.marked },
              { actor: other, marked: b.marked },
            ],
            table.locale(),
          )
          .catch(() => null));
      if (!changes) break;
      // Somebody has drunk a potion in the meantime: the change is about the past
      const isPast = [own, other].some(
        (actor, i) => !isSame(gearOf(actor), gearOf(trade.sides[i]!.holder.read())),
      );
      if (isPast) continue;
      trade.sides.forEach(({ holder }, i) => holder.apply(changes[i]!));
      trade.sides.forEach(({ holder }) => table.changed(holder));
      this.end(trade, (side, partner) => {
        const names = {
          self: side.holder.read()?.name ?? '',
          trader: table.nameFor(side.userId, partner.holder),
        };
        if (trade.gift === 0) return note('finished', names);
        return note(side === a ? 'giftAccepted' : 'giftReceived', names);
      });
      const isMutual = hasMarks(a) && hasMarks(b);
      const isFromAsker = hasMarks(a);
      table.concluded({
        initiator: a,
        giver: isFromAsker ? a : b,
        receiver: isFromAsker ? b : a,
        ...(isMutual ? {} : { good: given.find(Boolean) }),
      });
      return null;
    }
    this.end(trade, (side, other) =>
      note('impossible', { trader: table.nameFor(side.userId, other.holder) }),
    );
    return null;
  }

  // -------------------------------------------------------------------------
  // What the sides know
  // -------------------------------------------------------------------------
  /** Tells `to` how the trade stands now; says nothing twice unless `force` is set. */
  private show(trade: Trade, to: Side, from: Side, force = false): void {
    const { table } = this;
    const [viewer, actor] = [to.holder.read(), from.holder.read()];
    if (!viewer || !actor) return;
    const isGm = this.user(to.userId)?.isGm === true;
    const isAlly = table.provider()?.relation(viewer, actor) === 'ally';
    const goods = this.goods(from).flatMap((good) => {
      const shown = isGm || (isAlly && !good.stowed);
      return shown || from.marked[good.id] ? [viewOf(good, shown)] : [];
    });
    const stock = JSON.stringify(goods);
    const state = JSON.stringify([to.marked, to.accepted, from.revision, from.accepted]);
    const told = `${state}${stock}`;
    if (!force && told === to.told) return;
    const isNews = force || stock !== to.toldGoods;
    to.told = told;
    to.toldGoods = stock;
    table.send(to.userId, {
      kind: 'view',
      view: {
        tradeId: trade.id,
        self: { party: partyOf(to.holder), marked: to.marked, accepted: to.accepted },
        trader: {
          actorId: actor.id,
          name: table.nameFor(to.userId, from.holder),
          user: this.userName(from),
          img: actor.img ?? '',
          marked: from.marked,
          accepted: from.accepted,
          revision: from.revision,
          ...(isNews ? { goods } : {}),
        },
      },
    });
  }

  private goods(side: Side): readonly TradeGood[] {
    const actor = side.holder.read();
    return (actor && this.table.provider()?.goods(actor)) ?? [];
  }

  /** Offered things may be used up: the other side has agreed to something else then. */
  private trim(side: Side, other: Side): void {
    const next = clampMarks(side.marked, this.goods(side));
    if (sameMarks(next, side.marked)) return;
    side.marked = next;
    side.revision += 1;
    other.accepted = false;
  }

  private end(trade: Trade, noteFor: (side: Side, other: Side) => TradeNote): void {
    const [a, b] = trade.sides;
    const notes = [noteFor(a, b), noteFor(b, a)];
    this.forget(trade);
    trade.sides.forEach(({ userId }, i) =>
      this.table.send(userId, { kind: 'end', tradeId: trade.id, note: notes[i]! }),
    );
  }

  private forget(trade: Trade): void {
    if (trade.timer) clearTimeout(trade.timer);
    this.trades.delete(trade.id);
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------
  private user(id: string): TradeUser | undefined {
    return this.table.users().find((user) => user.id === id);
  }

  private userName({ userId }: TradeSide): string {
    return this.user(userId)?.name ?? '';
  }

  private tradeOf(userId: string): Trade | undefined {
    return [...this.trades.values()].find((trade) =>
      trade.sides.some((side) => side.userId === userId),
    );
  }

  /** Who answers for the creature: the player it is assigned to, another player, the GM. */
  private partnerFor(userId: string, actor: ActorDocument): TradeUser | undefined {
    const owners = this.table
      .users()
      .filter((user) => user.online && user.id !== userId && this.table.owns(user.id, actor))
      .sort((a, b) => Number(a.isGm) - Number(b.isGm));
    return owners.find((user) => user.characterId === actor.id) ?? owners[0];
  }
}

const note = (key: TradeNoteKey, params: Record<string, string> = {}): TradeNote => ({
  key,
  params,
});

const viewOf = ({ id, name, img, quantity }: TradeGood, shown: boolean): TradeGoodView => ({
  id,
  name: { ...name },
  img,
  quantity,
  shown,
});
