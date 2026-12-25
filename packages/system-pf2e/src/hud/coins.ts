import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudInteractionResult } from '@delve/sdk';
import {
  COIN_VALUE_IN_CP,
  addCoins,
  calculateCoinsBulk,
  coinsToCopper,
  copperToCoins,
  formatCoins,
  isCoinItem,
  isPhysicalItem,
  itemQuantity,
  normalizeCoins,
  removeCoins,
  type Coins,
} from '../inventory/index.js';
import {
  cloneActorSystem,
  isUnidentifiedItem,
  publicNameOf,
  rec,
  refuse,
  sysOf,
  type HudActionContext,
} from './shared.js';

/** Money of a creature and the treasure it is made of (`actor/inventory/index.ts`, `coin-popup`). */

export const coinsOf = (actor: ActorDocument): Coins =>
  normalizeCoins(rec(actor.system.coins) as Partial<Coins>);

/** The price of the whole stack in copper (`assetValue`). */
export function assetCopper(item: ItemDocument): number {
  const { value, per } = rec(sysOf(item).price);
  const unit = coinsToCopper(rec(value) as Partial<Coins>);
  return Math.floor((unit * itemQuantity(item)) / Math.max(1, Number(per) || 1));
}

/** Money and the price of everything the viewer knows the price of. */
export const totalWealth = (actor: ActorDocument, isGm: boolean): number =>
  coinsToCopper(coinsOf(actor)) +
  actor.items
    .filter((it) => isPhysicalItem(it) && (isGm || !isUnidentifiedItem(it)))
    .reduce((sum, it) => sum + assetCopper(it), 0);

/** Gold is what prices are given in; platinum only takes the place of many coins. */
export const inGold = (copper: number): Coins => copperToCoins(copper);

export const isSellable = (item: ItemDocument): boolean =>
  item.type === 'treasure' && !isCoinItem(item);

const withCoins = (actor: ActorDocument, coins: Coins): Record<string, unknown> => ({
  ...cloneActorSystem(actor),
  coins,
});

function sell(ctx: HudActionContext, sold: readonly ItemDocument[]): TokenHudInteractionResult {
  const { actor, locale, t } = ctx;
  const gain = copperToCoins(sold.reduce((sum, it) => sum + assetCopper(it), 0));
  const ids = new Set(sold.map((it) => it.id));
  const what = sold.length === 1 ? `: ${publicNameOf(sold[0]!, locale)}` : '';
  return {
    actorItemsPatch: actor.items.filter((it) => !ids.has(it.id)),
    actorSystemPatch: withCoins(actor, addCoins(coinsOf(actor), gain)),
    message: t(
      `Продано${what}. Получено: ${formatCoins(gain, 'ru')}`,
      `Sold${what} for ${formatCoins(gain, 'en')}`,
    ),
  };
}

const amountOf = (params: URLSearchParams): Coins =>
  normalizeCoins(
    Object.fromEntries(
      Object.keys(COIN_VALUE_IN_CP).map((key) => [key, Number(params.get(key)) || 0]),
    ),
  );

/** Returns `undefined` when the action belongs to another module. */
export function handleCoinAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const match = /^(sell-item|sell-treasure|coins-add|coins-remove|coins-exchange)(?::(.*))?$/.exec(
    actionId,
  );
  if (!match) return undefined;
  const [, verb, arg = ''] = match;
  const { actor, t } = ctx;
  const own = coinsOf(actor);
  switch (verb) {
    case 'sell-item': {
      const item = actor.items.find((it) => it.id === arg && isSellable(it));
      return item ? sell(ctx, [item]) : null;
    }
    case 'sell-treasure': {
      const treasure = actor.items.filter(isSellable);
      return treasure.length > 0 ? sell(ctx, treasure) : null;
    }
    case 'coins-add':
      return {
        actorSystemPatch: withCoins(actor, addCoins(own, amountOf(new URLSearchParams(arg)))),
      };
    case 'coins-remove': {
      const params = new URLSearchParams(arg);
      const left = removeCoins(own, amountOf(params), {
        byValue: params.get('byValue') === 'true',
      });
      return left
        ? { actorSystemPatch: withCoins(actor, left) }
        : refuse(t('Недостаточно монет', 'Not enough coins'));
    }
    default: {
      const coins = exchange(own);
      if (coinsToCopper(own) === 0 || JSON.stringify(coins) === JSON.stringify(own)) return null;
      return { actorSystemPatch: withCoins(actor, coins) };
    }
  }
}

/**
 * The same money in the fewest usual coins: gold, silver, copper. Platinum is kept, and comes in when the
 * gold alone would weigh something: 1000 coins are 1 Bulk.
 */
export function exchange(coins: Coins): Coins {
  const total = coinsToCopper(coins);
  const inGp = copperToCoins(total, { usePlatinum: coins.pp > 0 });
  return calculateCoinsBulk(inGp) > 0 ? copperToCoins(total, { usePlatinum: true }) : inGp;
}
