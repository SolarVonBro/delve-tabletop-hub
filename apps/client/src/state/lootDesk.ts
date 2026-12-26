import type { ItemTransfer, TradeParty } from '@delve/networking';
import type { ActorLootProvider, LootRefusal } from '@delve/sdk';
import {
  OWNERSHIP_LEVELS,
  type ActorDocument,
  type OwnershipLevel,
  type TokenDocument,
} from '@delve/shared';
import type { ItemHolder } from './actorItems';

/**
 * Takes things from chests, shops and dead creatures for the players, and puts things there
 * (`ItemTransfer` of `foundryvtt/pf2e`). Only the side of the GM may change both creatures, so it does
 * what a player asks after checking what is theirs.
 */

export interface LootUser {
  readonly id: string;
  readonly name: string;
  /** Creature the player speaks for when neither of the two is theirs. */
  readonly character: string | null;
}

export interface LootTable {
  readonly provider: () => ActorLootProvider | null;
  readonly locale: () => 'ru' | 'en';
  readonly holder: (party: TradeParty) => ItemHolder | null;
  readonly token: (tokenId: string) => TokenDocument | null;
  readonly access: (user: LootUser, actor: ActorDocument) => OwnershipLevel;
  /** What everybody may call the creature. */
  readonly nameOf: (holder: ItemHolder) => string;
  /** After the things of a holder have changed. */
  readonly changed: (holder: ItemHolder) => void;
  readonly tell: (
    message: ReturnType<ActorLootProvider['message']>,
    user: LootUser,
    /** Creature of the player, if it is one of the two. */
    own: ItemHolder | null,
  ) => void;
}

/** `null` = done, or the table reads about it in the chat. */
export type LootAnswer = LootRefusal | 'noRights' | null;

interface Side {
  readonly holder: ItemHolder;
  readonly actor: ActorDocument;
  readonly isOwned: boolean;
  readonly isOpen: boolean;
}

export class LootDesk {
  /** Two players may reach for the same thing: one after another. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly table: LootTable) {}

  transfer(user: LootUser, transfer: ItemTransfer): Promise<LootAnswer> {
    const done = this.queue.then(() => this.move(user, transfer));
    this.queue = done.catch(() => undefined);
    return done;
  }

  /** Everything one creature carries goes to another; the GM alone may ask for that. */
  transferAll(from: TradeParty, to: TradeParty): Promise<boolean> {
    const done = this.queue.then(async () => {
      const { provider, locale, holder, changed } = this.table;
      const [giver, receiver] = [holder(from), holder(to)];
      const [source, target] = [giver?.read(), receiver?.read()];
      if (!giver || !receiver || !source || !target || giver.id === receiver.id) return false;
      const changes = await provider()?.transferAll(source, target, locale());
      if (!changes) return false;
      giver.apply(changes[0]);
      receiver.apply(changes[1]);
      changed(giver);
      changed(receiver);
      return true;
    });
    this.queue = done.catch(() => undefined);
    return done;
  }

  private side(user: LootUser, party: TradeParty): Side | null {
    const { provider, holder: holderOf, access, token: tokenOf } = this.table;
    const holder = holderOf(party);
    const actor = holder?.read();
    if (!holder || !actor) return null;
    const level = access(user, actor);
    const isOwned = level >= OWNERSHIP_LEVELS.OWNER;
    const token = party.tokenId ? tokenOf(party.tokenId) : null;
    // Nobody learns of a hidden token from what lies on it
    const isSecret = token?.hidden === true || token?.disposition === 'secret';
    const isOpen = !isSecret && provider()?.isOpen(actor, level, token) === true;
    return { holder, actor, isOwned, isOpen };
  }

  private async move(user: LootUser, transfer: ItemTransfer): Promise<LootAnswer> {
    const { locale, nameOf, changed, tell } = this.table;
    const provider = this.table.provider();
    const from = this.side(user, transfer.from);
    const to = this.side(user, transfer.to);
    if (!provider || !from || !to || from.holder.id === to.holder.id) return 'gone';
    if ([from, to].some((side) => !side.isOwned && !side.isOpen)) return 'noRights';

    const { itemId, quantity, containerId = null, newStack = false } = transfer;
    const deal = provider.dealOf(from.actor, to.actor);
    // The goods of somebody else's shop are never for nothing
    const isGift = transfer.isGift === true && (deal !== 'purchase' || from.isOwned);
    const isPaid = deal !== null && !isGift;
    const good = provider.good(from.actor, itemId);
    const changes = await provider.transfer({
      from: from.actor,
      to: to.actor,
      itemId,
      quantity,
      containerId,
      newStack,
      isPaid,
      locale: locale(),
    });

    const refusal = typeof changes === 'string' ? changes : null;
    // Whoever owns both sides sees it done; the others hear of it at the table
    const isTold = !(from.isOwned && to.isOwned) && (refusal === null || refusal === 'funds');
    if (typeof changes !== 'string') {
      from.holder.apply(changes[0]);
      to.holder.apply(changes[1]);
      changed(from.holder);
      changed(to.holder);
    }
    if (!isTold || !good) return refusal;

    const received = typeof changes === 'string' ? null : changes[1];
    const item = received?.create[0] ?? received?.update[0];
    const receiver = to.holder.id;
    const place = receiver.startsWith('token:')
      ? `Token.${receiver.slice('token:'.length)}`
      : `Actor.${receiver}`;
    const link = item && `@UUID[${place}.Item.${item.id}]{${good.name[locale()]}}`;
    const message = provider.message(
      {
        from: { actor: from.actor, name: nameOf(from.holder), owned: from.isOwned },
        to: { actor: to.actor, name: nameOf(to.holder), owned: to.isOwned },
        requester: user.character ?? user.name,
        quantity,
        isPaid,
        ...(refusal ? {} : { good: { ...good, ...(link ? { link } : {}) } }),
      },
      locale(),
    );
    // A merchant speaks of a sale, whoever clicked
    const speaker = [from, to].find((side) => nameOf(side.holder) === message.speaker);
    tell(message, user, speaker?.holder ?? null);
    return null;
  }
}
