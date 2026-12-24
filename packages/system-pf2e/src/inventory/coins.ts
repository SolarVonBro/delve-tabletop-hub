/**
 * PF2e Remaster Coin & Currency Mathematics:
 * - 1 pp = 10 gp = 100 sp = 1000 cp
 * - 1000 coins (regardless of denomination) = 1 Bulk (999 coins = 0 Bulk)
 * - Exact change-making subtraction for Merchant purchases & fair Party coin splitting.
 */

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

  if (purseCp < costCp) {
    return { ok: false, remaining: p, shortfallCp: costCp - purseCp };
  }

  // Fast path: exact denominations available without making change
  if (p.pp >= c.pp && p.gp >= c.gp && p.sp >= c.sp && p.cp >= c.cp) {
    return {
      ok: true,
      remaining: {
        pp: p.pp - c.pp,
        gp: p.gp - c.gp,
        sp: p.sp - c.sp,
        cp: p.cp - c.cp,
      },
      shortfallCp: 0,
    };
  }

  // Change-making path: convert remainder preserving platinum only if purse originally held platinum
  const remainingCp = purseCp - costCp;
  const remaining = copperToCoins(remainingCp, { usePlatinum: p.pp > 0 });
  return { ok: true, remaining, shortfallCp: 0 };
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
