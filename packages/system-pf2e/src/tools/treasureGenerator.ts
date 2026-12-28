import {
  SeededRandomSource,
  type ActorDocument,
  type ItemDocument,
  type RandomSource,
} from '@delve/shared';
import { copperToCoins, type Coins } from '../inventory/index.js';
import type { Pf2eBilingualCompendium, Pf2eCompendiumEntry } from '../compendium/index.js';
import { preparePf2eActor } from '../actors/index.js';
import { createPf2eActor } from '../schemas/index.js';

/**
 * PF2e Remaster GM Core Party Treasure & Merchant Shop Generator:
 * - Exact GM Core Table 10-9 (Party Treasure by Level 1–20): total value, permanent items,
 *   consumables, currency budget, and extra currency per additional PC above 4!
 * - Generates ready-to-drop Loot Chests AND stocked Merchant (`loot` sheetType: 'Merchant') shops!
 */

export interface LevelTreasureBudget {
  readonly level: number;
  readonly totalValueGp: number;
  readonly permanentItems: readonly { readonly itemLevel: number; readonly count: number }[];
  readonly consumables: readonly { readonly itemLevel: number; readonly count: number }[];
  readonly currencyGp: number;
  readonly currencyPerExtraPcGp: number;
}

/** Exact PF2e Remaster GM Core Party Treasure by Level Table (Levels 1–20). */
export const GM_CORE_TREASURE_BY_LEVEL: Readonly<Record<number, LevelTreasureBudget>> = {
  1: {
    level: 1,
    totalValueGp: 175,
    permanentItems: [
      { itemLevel: 2, count: 2 },
      { itemLevel: 1, count: 2 },
    ],
    consumables: [
      { itemLevel: 2, count: 2 },
      { itemLevel: 1, count: 3 },
    ],
    currencyGp: 40,
    currencyPerExtraPcGp: 10,
  },
  2: {
    level: 2,
    totalValueGp: 300,
    permanentItems: [
      { itemLevel: 3, count: 2 },
      { itemLevel: 2, count: 2 },
    ],
    consumables: [
      { itemLevel: 3, count: 2 },
      { itemLevel: 2, count: 2 },
      { itemLevel: 1, count: 2 },
    ],
    currencyGp: 70,
    currencyPerExtraPcGp: 18,
  },
  3: {
    level: 3,
    totalValueGp: 500,
    permanentItems: [
      { itemLevel: 4, count: 2 },
      { itemLevel: 3, count: 2 },
    ],
    consumables: [
      { itemLevel: 4, count: 2 },
      { itemLevel: 3, count: 2 },
      { itemLevel: 2, count: 2 },
    ],
    currencyGp: 120,
    currencyPerExtraPcGp: 30,
  },
  4: {
    level: 4,
    totalValueGp: 850,
    permanentItems: [
      { itemLevel: 5, count: 2 },
      { itemLevel: 4, count: 2 },
    ],
    consumables: [
      { itemLevel: 5, count: 2 },
      { itemLevel: 4, count: 2 },
      { itemLevel: 3, count: 2 },
    ],
    currencyGp: 200,
    currencyPerExtraPcGp: 50,
  },
  5: {
    level: 5,
    totalValueGp: 1350,
    permanentItems: [
      { itemLevel: 6, count: 2 },
      { itemLevel: 5, count: 2 },
    ],
    consumables: [
      { itemLevel: 6, count: 2 },
      { itemLevel: 5, count: 2 },
      { itemLevel: 4, count: 2 },
    ],
    currencyGp: 320,
    currencyPerExtraPcGp: 80,
  },
  6: {
    level: 6,
    totalValueGp: 2000,
    permanentItems: [
      { itemLevel: 7, count: 2 },
      { itemLevel: 6, count: 2 },
    ],
    consumables: [
      { itemLevel: 7, count: 2 },
      { itemLevel: 6, count: 2 },
      { itemLevel: 5, count: 2 },
    ],
    currencyGp: 500,
    currencyPerExtraPcGp: 125,
  },
  7: {
    level: 7,
    totalValueGp: 2900,
    permanentItems: [
      { itemLevel: 8, count: 2 },
      { itemLevel: 7, count: 2 },
    ],
    consumables: [
      { itemLevel: 8, count: 2 },
      { itemLevel: 7, count: 2 },
      { itemLevel: 6, count: 2 },
    ],
    currencyGp: 720,
    currencyPerExtraPcGp: 180,
  },
  8: {
    level: 8,
    totalValueGp: 4000,
    permanentItems: [
      { itemLevel: 9, count: 2 },
      { itemLevel: 8, count: 2 },
    ],
    consumables: [
      { itemLevel: 9, count: 2 },
      { itemLevel: 8, count: 2 },
      { itemLevel: 7, count: 2 },
    ],
    currencyGp: 1000,
    currencyPerExtraPcGp: 250,
  },
  9: {
    level: 9,
    totalValueGp: 5700,
    permanentItems: [
      { itemLevel: 10, count: 2 },
      { itemLevel: 9, count: 2 },
    ],
    consumables: [
      { itemLevel: 10, count: 2 },
      { itemLevel: 9, count: 2 },
      { itemLevel: 8, count: 2 },
    ],
    currencyGp: 1400,
    currencyPerExtraPcGp: 350,
  },
  10: {
    level: 10,
    totalValueGp: 8000,
    permanentItems: [
      { itemLevel: 11, count: 2 },
      { itemLevel: 10, count: 2 },
    ],
    consumables: [
      { itemLevel: 11, count: 2 },
      { itemLevel: 10, count: 2 },
      { itemLevel: 9, count: 2 },
    ],
    currencyGp: 2000,
    currencyPerExtraPcGp: 500,
  },
  11: {
    level: 11,
    totalValueGp: 11500,
    permanentItems: [
      { itemLevel: 12, count: 2 },
      { itemLevel: 11, count: 2 },
    ],
    consumables: [
      { itemLevel: 12, count: 2 },
      { itemLevel: 11, count: 2 },
      { itemLevel: 10, count: 2 },
    ],
    currencyGp: 2800,
    currencyPerExtraPcGp: 700,
  },
  12: {
    level: 12,
    totalValueGp: 16500,
    permanentItems: [
      { itemLevel: 13, count: 2 },
      { itemLevel: 12, count: 2 },
    ],
    consumables: [
      { itemLevel: 13, count: 2 },
      { itemLevel: 12, count: 2 },
      { itemLevel: 11, count: 2 },
    ],
    currencyGp: 4000,
    currencyPerExtraPcGp: 1000,
  },
  13: {
    level: 13,
    totalValueGp: 25000,
    permanentItems: [
      { itemLevel: 14, count: 2 },
      { itemLevel: 13, count: 2 },
    ],
    consumables: [
      { itemLevel: 14, count: 2 },
      { itemLevel: 13, count: 2 },
      { itemLevel: 12, count: 2 },
    ],
    currencyGp: 6000,
    currencyPerExtraPcGp: 1500,
  },
  14: {
    level: 14,
    totalValueGp: 36500,
    permanentItems: [
      { itemLevel: 15, count: 2 },
      { itemLevel: 14, count: 2 },
    ],
    consumables: [
      { itemLevel: 15, count: 2 },
      { itemLevel: 14, count: 2 },
      { itemLevel: 13, count: 2 },
    ],
    currencyGp: 9000,
    currencyPerExtraPcGp: 2250,
  },
  15: {
    level: 15,
    totalValueGp: 54500,
    permanentItems: [
      { itemLevel: 16, count: 2 },
      { itemLevel: 15, count: 2 },
    ],
    consumables: [
      { itemLevel: 16, count: 2 },
      { itemLevel: 15, count: 2 },
      { itemLevel: 14, count: 2 },
    ],
    currencyGp: 13000,
    currencyPerExtraPcGp: 3250,
  },
  16: {
    level: 16,
    totalValueGp: 82500,
    permanentItems: [
      { itemLevel: 17, count: 2 },
      { itemLevel: 16, count: 2 },
    ],
    consumables: [
      { itemLevel: 17, count: 2 },
      { itemLevel: 16, count: 2 },
      { itemLevel: 15, count: 2 },
    ],
    currencyGp: 20000,
    currencyPerExtraPcGp: 5000,
  },
  17: {
    level: 17,
    totalValueGp: 128000,
    permanentItems: [
      { itemLevel: 18, count: 2 },
      { itemLevel: 17, count: 2 },
    ],
    consumables: [
      { itemLevel: 18, count: 2 },
      { itemLevel: 17, count: 2 },
      { itemLevel: 16, count: 2 },
    ],
    currencyGp: 30000,
    currencyPerExtraPcGp: 7500,
  },
  18: {
    level: 18,
    totalValueGp: 208000,
    permanentItems: [
      { itemLevel: 19, count: 2 },
      { itemLevel: 18, count: 2 },
    ],
    consumables: [
      { itemLevel: 19, count: 2 },
      { itemLevel: 18, count: 2 },
      { itemLevel: 17, count: 2 },
    ],
    currencyGp: 48000,
    currencyPerExtraPcGp: 12000,
  },
  19: {
    level: 19,
    totalValueGp: 355000,
    permanentItems: [
      { itemLevel: 20, count: 2 },
      { itemLevel: 19, count: 2 },
    ],
    consumables: [
      { itemLevel: 20, count: 2 },
      { itemLevel: 19, count: 2 },
      { itemLevel: 18, count: 2 },
    ],
    currencyGp: 80000,
    currencyPerExtraPcGp: 20000,
  },
  20: {
    level: 20,
    totalValueGp: 490000,
    permanentItems: [{ itemLevel: 20, count: 4 }],
    consumables: [
      { itemLevel: 20, count: 4 },
      { itemLevel: 19, count: 2 },
    ],
    currencyGp: 140000,
    currencyPerExtraPcGp: 35000,
  },
};

export function getTreasureBudgetForLevel(partyLevel: number): LevelTreasureBudget {
  const lv = Math.max(1, Math.min(20, Math.trunc(partyLevel)));
  return GM_CORE_TREASURE_BY_LEVEL[lv]!;
}

function pickRandom<T>(pool: readonly T[], rng: RandomSource): T | null {
  if (pool.length === 0) return null;
  const idx = Math.min(pool.length - 1, Math.floor(rng.nextFloat() * pool.length));
  return pool[idx]!;
}

export interface GeneratedTreasureHoard {
  readonly budget: LevelTreasureBudget;
  readonly coins: Coins;
  readonly items: readonly ItemDocument[];
  readonly lootActor: ActorDocument;
}

/**
 * Generates a level-appropriate PF2e Treasure Hoard (Permanent items + Consumables + Coins)
 * as a ready-to-drop Loot Chest `ActorDocument`.
 */
export function generateTreasureHoard(
  partyLevel: number,
  compendium: Pf2eBilingualCompendium,
  options: {
    partySize?: number;
    name?: string;
    locale?: 'ru' | 'en';
    seed?: string | number;
    rng?: RandomSource;
  } = {},
): GeneratedTreasureHoard {
  const budget = getTreasureBudgetForLevel(partyLevel);
  const partySize = Math.max(1, Math.trunc(options.partySize ?? 4));
  const locale = options.locale ?? 'ru';
  const rng = options.rng ?? new SeededRandomSource(options.seed ?? `hoard-${partyLevel}`);

  const extraPcs = Math.max(0, partySize - 4);
  const totalGp = budget.currencyGp + extraPcs * budget.currencyPerExtraPcGp;
  const coins = copperToCoins(totalGp * 100);

  const items: ItemDocument[] = [];
  const permanentCats = ['weapon', 'armor', 'shield', 'equipment', 'backpack', 'rune'] as const;

  for (const slot of budget.permanentItems) {
    let pool = compendium.search({
      categories: [...permanentCats],
      minLevel: Math.max(0, slot.itemLevel - 1),
      maxLevel: slot.itemLevel,
      limit: 50,
    }).entries;
    if (pool.length === 0) {
      pool = compendium.search({
        categories: [...permanentCats],
        maxLevel: slot.itemLevel,
        limit: 50,
      }).entries;
    }
    for (let i = 0; i < slot.count; i++) {
      const picked = pickRandom(pool, rng);
      if (picked) items.push(compendium.instantiateDocument(picked, locale) as ItemDocument);
    }
  }

  for (const slot of budget.consumables) {
    let pool = compendium.search({
      categories: ['consumable'],
      minLevel: Math.max(0, slot.itemLevel - 1),
      maxLevel: slot.itemLevel,
      limit: 50,
    }).entries;
    if (pool.length === 0) {
      pool = compendium.search({
        categories: ['consumable'],
        maxLevel: slot.itemLevel,
        limit: 50,
      }).entries;
    }
    for (let i = 0; i < slot.count; i++) {
      const picked = pickRandom(pool, rng);
      if (picked) items.push(compendium.instantiateDocument(picked, locale) as ItemDocument);
    }
  }

  const lootActor = preparePf2eActor(
    createPf2eActor(
      'loot',
      options.name ??
        (locale === 'ru'
          ? `Сокровищница (ур. ${partyLevel})`
          : `Treasure Hoard (Lv ${partyLevel})`),
      { lootSheetType: 'Loot', coins },
      items,
    ),
  );

  return { budget, coins, items, lootActor };
}

export type MerchantSpecialty = 'general' | 'blacksmith' | 'alchemist' | 'magic' | 'tavern';

export interface CompendiumAsyncSource {
  searchEntries(query: {
    categories?: readonly Pf2eCompendiumEntry['category'][];
    minLevel?: number;
    maxLevel?: number;
    limit?: number;
  }): Promise<{ entries: readonly Pf2eCompendiumEntry[] }>;
  instantiateEntry(
    entryId: string,
    locale?: 'ru' | 'en',
  ): Promise<{ kind: 'Actor'; doc: ActorDocument } | { kind: 'Item'; doc: ItemDocument } | null>;
}

const MERCHANT_CAT_MAP: Record<MerchantSpecialty, Pf2eCompendiumEntry['category'][]> = {
  general: ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'ammo', 'backpack'],
  blacksmith: ['weapon', 'armor', 'shield'],
  alchemist: ['consumable'],
  magic: ['rune', 'consumable', 'backpack', 'equipment'],
  tavern: ['consumable', 'equipment', 'backpack'],
};

const MERCHANT_DEFAULT_NAMES: Record<MerchantSpecialty, { ru: string; en: string }> = {
  general: { ru: 'Лавка купца', en: 'General Store' },
  blacksmith: { ru: 'Кузница', en: 'Blacksmith' },
  alchemist: { ru: 'Лавка алхимика', en: 'Alchemist Shop' },
  magic: { ru: 'Магическая лавка', en: 'Magic Shop' },
  tavern: { ru: 'Таверна', en: 'Tavern' },
};

/**
 * Generates a stocked PF2e Merchant (`loot` actor with `lootSheetType: 'Merchant'`)
 * tailored to settlement/shop level and specialty!
 */
export function generateMerchantShop(
  shopLevel: number,
  specialty: MerchantSpecialty,
  compendium: Pf2eBilingualCompendium,
  options: {
    name?: string;
    stockSize?: number;
    buyMultiplier?: number;
    sellMultiplier?: number;
    locale?: 'ru' | 'en';
    seed?: string | number;
    rng?: RandomSource;
  } = {},
): ActorDocument {
  const lv = Math.max(1, Math.min(20, Math.trunc(shopLevel)));
  const locale = options.locale ?? 'ru';
  const rng = options.rng ?? new SeededRandomSource(options.seed ?? `shop-${specialty}-${lv}`);
  const stockSize = Math.max(3, Math.trunc(options.stockSize ?? 8));

  let pool = compendium.search({
    categories: MERCHANT_CAT_MAP[specialty],
    maxLevel: lv,
    limit: 100,
  }).entries;

  if (pool.length === 0) {
    pool = compendium.search({
      categories: ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'ammo', 'backpack'],
      maxLevel: lv,
      limit: 100,
    }).entries;
  }

  const items: ItemDocument[] = [];
  const usedIds = new Set<string>();
  const targetCount = Math.min(stockSize, Math.max(1, pool.length));

  for (let attempt = 0; attempt < targetCount * 4 && items.length < targetCount; attempt++) {
    const picked = pickRandom(pool, rng);
    if (!picked || usedIds.has(picked.id)) continue;
    usedIds.add(picked.id);
    items.push(compendium.instantiateDocument(picked, locale) as ItemDocument);
  }

  const budget = getTreasureBudgetForLevel(lv);
  const merchantCoins = copperToCoins(budget.currencyGp * 100);
  const baseName = MERCHANT_DEFAULT_NAMES[specialty][locale];

  return preparePf2eActor(
    createPf2eActor(
      'loot',
      options.name ?? (locale === 'ru' ? `${baseName} (ур. ${lv})` : `${baseName} (Lv ${lv})`),
      {
        lootSheetType: 'Merchant',
        coins: merchantCoins,
        merchant: {
          buyMultiplier: options.buyMultiplier ?? 1,
          sellMultiplier: options.sellMultiplier ?? 0.5,
          unlimitedStock: false,
          infiniteFunds: false,
        },
      },
      items,
    ),
  );
}

/**
 * Async variant of `generateTreasureHoard` powered by `LazyPf2eCompendiumStore`
 * (draws across all 29,000+ PF2e Remaster compendium entries off the UI thread).
 */
export async function generateTreasureHoardAsync(
  partyLevel: number,
  source: CompendiumAsyncSource,
  options: {
    partySize?: number;
    name?: string;
    locale?: 'ru' | 'en';
    seed?: string | number;
    rng?: RandomSource;
  } = {},
): Promise<GeneratedTreasureHoard> {
  const budget = getTreasureBudgetForLevel(partyLevel);
  const partySize = Math.max(1, Math.trunc(options.partySize ?? 4));
  const locale = options.locale ?? 'ru';
  const rng = options.rng ?? new SeededRandomSource(options.seed ?? `hoard-${partyLevel}`);

  const extraPcs = Math.max(0, partySize - 4);
  const totalGp = budget.currencyGp + extraPcs * budget.currencyPerExtraPcGp;
  const coins = copperToCoins(totalGp * 100);

  const items: ItemDocument[] = [];
  const permanentCats: Pf2eCompendiumEntry['category'][] = [
    'weapon',
    'armor',
    'shield',
    'equipment',
    'backpack',
    'rune',
  ];

  for (const slot of budget.permanentItems) {
    let pool = (
      await source.searchEntries({
        categories: permanentCats,
        minLevel: Math.max(0, slot.itemLevel - 1),
        maxLevel: slot.itemLevel,
        limit: 80,
      })
    ).entries;
    if (pool.length === 0) {
      pool = (
        await source.searchEntries({
          categories: permanentCats,
          maxLevel: slot.itemLevel,
          limit: 80,
        })
      ).entries;
    }
    for (let i = 0; i < slot.count; i++) {
      const picked = pickRandom(pool, rng);
      if (!picked) continue;
      const inst = await source.instantiateEntry(picked.id, locale);
      if (inst && inst.kind === 'Item') items.push(inst.doc);
    }
  }

  for (const slot of budget.consumables) {
    let pool = (
      await source.searchEntries({
        categories: ['consumable'],
        minLevel: Math.max(0, slot.itemLevel - 1),
        maxLevel: slot.itemLevel,
        limit: 80,
      })
    ).entries;
    if (pool.length === 0) {
      pool = (
        await source.searchEntries({
          categories: ['consumable'],
          maxLevel: slot.itemLevel,
          limit: 80,
        })
      ).entries;
    }
    for (let i = 0; i < slot.count; i++) {
      const picked = pickRandom(pool, rng);
      if (!picked) continue;
      const inst = await source.instantiateEntry(picked.id, locale);
      if (inst && inst.kind === 'Item') items.push(inst.doc);
    }
  }

  const lootActor = preparePf2eActor(
    createPf2eActor(
      'loot',
      options.name ??
        (locale === 'ru'
          ? `Сокровищница (ур. ${partyLevel})`
          : `Treasure Hoard (Lv ${partyLevel})`),
      { lootSheetType: 'Loot', coins },
      items,
    ),
  );

  return { budget, coins, items, lootActor };
}

/**
 * Async variant of `generateMerchantShop` powered by `LazyPf2eCompendiumStore`.
 */
export async function generateMerchantShopAsync(
  shopLevel: number,
  specialty: MerchantSpecialty,
  source: CompendiumAsyncSource,
  options: {
    name?: string;
    stockSize?: number;
    buyMultiplier?: number;
    sellMultiplier?: number;
    locale?: 'ru' | 'en';
    seed?: string | number;
    rng?: RandomSource;
  } = {},
): Promise<ActorDocument> {
  const lv = Math.max(1, Math.min(20, Math.trunc(shopLevel)));
  const locale = options.locale ?? 'ru';
  const rng = options.rng ?? new SeededRandomSource(options.seed ?? `shop-${specialty}-${lv}`);
  const stockSize = Math.max(3, Math.trunc(options.stockSize ?? 10));

  let pool = (
    await source.searchEntries({
      categories: MERCHANT_CAT_MAP[specialty],
      maxLevel: lv,
      limit: 120,
    })
  ).entries;

  if (pool.length === 0) {
    pool = (
      await source.searchEntries({
        categories: ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'ammo', 'backpack'],
        maxLevel: lv,
        limit: 120,
      })
    ).entries;
  }

  const items: ItemDocument[] = [];
  const usedIds = new Set<string>();
  const targetCount = Math.min(stockSize, Math.max(1, pool.length));

  for (let attempt = 0; attempt < targetCount * 5 && items.length < targetCount; attempt++) {
    const picked = pickRandom(pool, rng);
    if (!picked || usedIds.has(picked.id)) continue;
    usedIds.add(picked.id);
    const inst = await source.instantiateEntry(picked.id, locale);
    if (inst && inst.kind === 'Item') items.push(inst.doc);
  }

  const budget = getTreasureBudgetForLevel(lv);
  const merchantCoins = copperToCoins(budget.currencyGp * 100);
  const baseName = MERCHANT_DEFAULT_NAMES[specialty][locale];

  return preparePf2eActor(
    createPf2eActor(
      'loot',
      options.name ?? (locale === 'ru' ? `${baseName} (ур. ${lv})` : `${baseName} (Lv ${lv})`),
      {
        lootSheetType: 'Merchant',
        coins: merchantCoins,
        merchant: {
          buyMultiplier: options.buyMultiplier ?? 1,
          sellMultiplier: options.sellMultiplier ?? 0.5,
          unlimitedStock: false,
          infiniteFunds: false,
        },
      },
      items,
    ),
  );
}
