/**
 * PF2e Remaster Coin & Currency Mathematics:
 * - 1 pp = 10 gp = 100 sp = 1000 cp
 * - 1000 coins (regardless of denomination) = 1 Bulk (999 coins = 0 Bulk)
 * - Exact change-making subtraction for Merchant purchases & fair Party coin splitting.
 */

import type { ItemDocument } from '@delve/shared';

export interface Coins {
  readonly pp: number;
  readonly gp: number;
  readonly sp: number;
  readonly cp: number;
}

export const EMPTY_COINS: Coins = { pp: 0, gp: 0, sp: 0, cp: 0 };

export const COIN_VALUE_IN_CP = {
  pp: 1000,
  gp: 100,
  sp: 10,
  cp: 1,
} as const;

export function normalizeCoins(partial?: Partial<Coins> | null): Coins {
  return {
    pp: Math.max(0, Math.trunc(partial?.pp ?? 0)),
    gp: Math.max(0, Math.trunc(partial?.gp ?? 0)),
    sp: Math.max(0, Math.trunc(partial?.sp ?? 0)),
    cp: Math.max(0, Math.trunc(partial?.cp ?? 0)),
  };
}

export function coinsToCopper(coins: Partial<Coins>): number {
  const c = normalizeCoins(coins);
  return c.pp * 1000 + c.gp * 100 + c.sp * 10 + c.cp;
}

/**
 * Converts a copper value into optimal PF2e coin denominations.
 * By default prefers gold (`gp`) as the standard top trade denomination unless `usePlatinum` is true.
 */
export function copperToCoins(totalCp: number, options?: { usePlatinum?: boolean }): Coins {
  let rem = Math.max(0, Math.round(totalCp));
  let pp = 0;
  if (options?.usePlatinum) {
    pp = Math.floor(rem / 1000);
    rem %= 1000;
  }
  const gp = Math.floor(rem / 100);
  rem %= 100;
  const sp = Math.floor(rem / 10);
  const cp = rem % 10;
  return { pp, gp, sp, cp };
}

export function totalCoinCount(coins: Partial<Coins>): number {
  const c = normalizeCoins(coins);
  return c.pp + c.gp + c.sp + c.cp;
}

/**
 * PF2e Remaster rule: 1,000 coins of any combination of denominations = 1 Bulk.
 * Fewer than 1,000 coins = 0 Bulk (negligible).
 */
export function calculateCoinsBulk(coins: Partial<Coins>): number {
  return Math.floor(totalCoinCount(coins) / 1000);
}

export function addCoins(a: Partial<Coins>, b: Partial<Coins>): Coins {
  const na = normalizeCoins(a);
  const nb = normalizeCoins(b);
  return {
    pp: na.pp + nb.pp,
    gp: na.gp + nb.gp,
    sp: na.sp + nb.sp,
    cp: na.cp + nb.cp,
  };
}

/** "Gold Pieces" of the compendium: money that belongs into the purse (`isCoinage`). */
export const isCoinItem = (item: ItemDocument): boolean =>
  item.type === 'treasure' &&
  (item.system.category === 'coin' || item.system.stackGroup === 'coins');

/** What so many pieces cost (`Coins.fromPrice`): a price may be that of several at once. */
export function priceInCopper(item: ItemDocument, quantity: number): number {
  const { price } = item.system as { price?: { value?: Partial<Coins>; per?: unknown } };
  const per = Math.max(1, Number(price?.per) || 1);
  // 2.8 comes out of the multiplication as 2.7999
  return Math.floor(Number(((coinsToCopper(price?.value ?? {}) * quantity) / per).toFixed(4)));
}

/** Money that a stack of coins is. */
export function coinsOfItem(item: ItemDocument): Coins {
  const { price, quantity } = item.system as {
    price?: { value?: Partial<Coins> };
    quantity?: unknown;
  };
  const count = Math.max(0, Math.trunc(Number(quantity ?? 1)) || 0);
  const { pp, gp, sp, cp } = normalizeCoins(price?.value);
  return { pp: pp * count, gp: gp * count, sp: sp * count, cp: cp * count };
}

export function multiplyCoinsValue(coins: Partial<Coins>, multiplier: number): Coins {
  const cp = Math.round(coinsToCopper(coins) * Math.max(0, multiplier));
  return copperToCoins(cp, { usePlatinum: (coins.pp ?? 0) > 0 && cp >= 1000 });
}

export interface SubtractCoinsResult {
  readonly ok: boolean;
  readonly remaining: Coins;
  readonly shortfallCp: number;
}

/**
 * Subtracts `cost` from `purse` with automatic denomination change-making.
 * Preserves existing coin denominations if exact coins exist; otherwise breaks higher/converts cleanly.
 */
export function subtractCoins(purse: Partial<Coins>, cost: Partial<Coins>): SubtractCoinsResult {
  const p = normalizeCoins(purse);
  const c = normalizeCoins(cost);

  const purseCp = coinsToCopper(p);
  const costCp = coinsToCopper(c);

  const remaining = removeCoins(p, c);
  return remaining
    ? { ok: true, remaining, shortfallCp: 0 }
    : { ok: false, remaining: p, shortfallCp: costCp - purseCp };
}

/**
 * Pays with the coins at hand (`ActorInventory#removeCurrency`): exact coins first, then other ones whole,
 * then with change. `byValue: false` takes exactly the named coins. `null` = not enough.
 */
export function removeCoins(
  purse: Partial<Coins>,
  cost: Partial<Coins>,
  { byValue = true }: { readonly byValue?: boolean } = {},
): Coins | null {
  const own = { ...normalizeCoins(purse) };
  const wanted = normalizeCoins(cost);
  let left = coinsToCopper(wanted);
  if (left > coinsToCopper(own)) return null;
  const keys = ['pp', 'gp', 'sp', 'cp'] as const;
  for (const key of keys) {
    const paid = Math.min(wanted[key], own[key]);
    own[key] -= paid;
    left -= paid * COIN_VALUE_IN_CP[key];
  }
  if (left > 0 && !byValue) return null;
  // Whole coins of other kinds, the largest first
  for (const key of keys) {
    const paid = Math.min(own[key], Math.floor(left / COIN_VALUE_IN_CP[key]));
    own[key] -= paid;
    left -= paid * COIN_VALUE_IN_CP[key];
  }
  if (left > 0) {
    // One larger coin covers the rest; the smallest that does
    const broken = [...keys].reverse().find((key) => own[key] > 0 && COIN_VALUE_IN_CP[key] >= left);
    if (!broken) return null;
    own[broken] -= 1;
    const change = copperToCoins(COIN_VALUE_IN_CP[broken] - left);
    for (const key of keys) own[key] += change[key];
  }
  return own;
}

/**
 * An equal share for each (`DistributeCoinsDialog`). Without `exchanges` every kind of coins is divided
 * on its own, and what cannot be divided stays; with it the whole value is, in the fewest coins.
 */
export function shareCoins(
  purse: Partial<Coins>,
  count: number,
  { exchanges = false }: { readonly exchanges?: boolean } = {},
): { readonly share: Coins; readonly left: Coins } | null {
  if (count < 1) return null;
  const own = normalizeCoins(purse);
  const part = (value: number): number => Math.trunc(value / count);
  const share = exchanges
    ? copperToCoins(part(coinsToCopper(own)), { usePlatinum: true })
    : { pp: part(own.pp), gp: part(own.gp), sp: part(own.sp), cp: part(own.cp) };
  if (coinsToCopper(share) === 0) return null;
  const all = copperToCoins(coinsToCopper(share) * count, { usePlatinum: true });
  const given = exchanges
    ? all
    : { pp: share.pp * count, gp: share.gp * count, sp: share.sp * count, cp: share.cp * count };
  const left = removeCoins(own, given, { byValue: exchanges });
  return left && { share, left };
}

export interface SplitCoinsResult {
  readonly shares: readonly Coins[];
  readonly remainder: Coins;
  readonly eachShareCp: number;
}

/**
 * Splits a coin pile evenly among `recipientCount` party members, returning each equal share
 * plus any indivisible copper remainder.
 */
export function splitCoinsEvenly(coins: Partial<Coins>, recipientCount: number): SplitCoinsResult {
  const count = Math.max(1, Math.trunc(recipientCount));
  const totalCp = coinsToCopper(coins);
  const eachShareCp = Math.floor(totalCp / count);
  const remainderCp = totalCp - eachShareCp * count;

  const shareCoins = copperToCoins(eachShareCp);
  const shares: Coins[] = Array.from({ length: count }, () => ({ ...shareCoins }));

  return {
    shares,
    remainder: copperToCoins(remainderCp),
    eachShareCp,
  };
}

export function formatCoins(coins: Partial<Coins>, locale: 'ru' | 'en' = 'ru'): string {
  const c = normalizeCoins(coins);
  const units =
    locale === 'ru'
      ? { pp: 'пм', gp: 'зм', sp: 'см', cp: 'мм' }
      : { pp: 'pp', gp: 'gp', sp: 'sp', cp: 'cp' };
  const parts: string[] = [];
  if (c.pp > 0) parts.push(`${c.pp} ${units.pp}`);
  // Nothing at all is "0 gp"
  if (c.gp > 0 || c.pp + c.sp + c.cp === 0) parts.push(`${c.gp} ${units.gp}`);
  if (c.sp > 0) parts.push(`${c.sp} ${units.sp}`);
  if (c.cp > 0) parts.push(`${c.cp} ${units.cp}`);
  return parts.join(', ');
}
