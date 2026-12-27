import { describe, expect, it } from 'vitest';
import {
  calculateCoinsBulk,
  calculateInventoryBulk,
  coinsToCopper,
  evaluateArmorRunes,
  evaluateShieldRunes,
  evaluateWeaponRunes,
  formatCoins,
  normalizePreciousMaterial,
  splitCoinsEvenly,
  subtractCoins,
  type BulkInventoryItem,
} from './index.js';

describe('PF2e Phase 9 — Coins, Exact Bulk/Containers, Encumbrance, Invested & Runes/Materials', () => {
  it('handles PF2e coins math: 1000 coins = 1 Bulk, automatic change-making, and fair party split', () => {
    expect(calculateCoinsBulk({ pp: 0, gp: 999, sp: 0, cp: 0 })).toBe(0);
    expect(calculateCoinsBulk({ pp: 100, gp: 400, sp: 300, cp: 200 })).toBe(1);
    expect(calculateCoinsBulk({ pp: 0, gp: 2500, sp: 0, cp: 0 })).toBe(2);

    // 1 gp - 3 sp = 7 sp (change making!)
    const sub = subtractCoins({ pp: 0, gp: 1, sp: 0, cp: 0 }, { pp: 0, gp: 0, sp: 3, cp: 0 });
    expect(sub.ok).toBe(true);
    expect(sub.remaining).toEqual({ pp: 0, gp: 0, sp: 7, cp: 0 });

    // Insufficient funds
    const fail = subtractCoins({ pp: 0, gp: 1, sp: 0, cp: 0 }, { pp: 0, gp: 2, sp: 0, cp: 0 });
    expect(fail.ok).toBe(false);
    expect(fail.shortfallCp).toBe(100);

    // Fair split of 10 gp 5 cp among 4 players: 1005 cp / 4 = 251 cp each (2 gp 5 sp 1 cp) + 1 cp remainder
    const split = splitCoinsEvenly({ pp: 0, gp: 10, sp: 0, cp: 5 }, 4);
    expect(split.shares).toHaveLength(4);
    expect(split.eachShareCp).toBe(251);
    expect(split.shares[0]).toEqual({ pp: 0, gp: 2, sp: 5, cp: 1 });
    expect(coinsToCopper(split.remainder)).toBe(1);

    expect(formatCoins({ pp: 0, gp: 12, sp: 5, cp: 0 }, 'ru')).toBe('12 зм, 5 см');
    expect(formatCoins({}, 'ru')).toBe('0 зм');
    expect(formatCoins({ pp: 0, gp: 12, sp: 5, cp: 0 }, 'en')).toBe('12 gp, 5 sp');
  });

  it('computes exact integer Light-unit Bulk (10L = 1B), worn Backpack -2B, Spacious Pouch & nesting warnings', () => {
    const items: BulkInventoryItem[] = [
      // 9 Light items = 0B + 9L (NOT 1B!)
      {
        id: 'potions',
        name: 'Зелья лечения',
        type: 'consumable',
        bulk: 'L',
        quantity: 9,
        carryType: 'worn',
        containerId: null,
      },
      // 20 arrows at 10 per L = 2L -> total loose Light = 11L = 1B 1L
      {
        id: 'arrows',
        name: 'Стрелы',
        type: 'consumable',
        bulk: 'L',
        quantity: 20,
        stackSize: 10,
        carryType: 'worn',
        containerId: null,
      },
      // Worn Backpack: wornBulk '-', capacity 4B, reduction 2B
      {
        id: 'pack',
        name: 'Рюкзак',
        type: 'backpack',
        bulk: 'L',
        wornBulk: '-',
        quantity: 1,
        carryType: 'worn',
        containerId: null,
        isContainer: true,
        bulkCapacity: 4,
        bulkReduction: 2,
        extradimensional: false,
      },
      // 3B of rations inside worn Backpack -> reduced by 2B -> 1B carried!
      {
        id: 'rations',
        name: 'Провизия и палатка',
        type: 'equipment',
        bulk: 3,
        quantity: 1,
        carryType: 'stowed',
        containerId: 'pack',
      },
      // Spacious Pouch (Type I): own bulk 1B, extradimensional capacity 25B
      {
        id: 'pouch',
        name: 'Просторный мешок I',
        type: 'backpack',
        bulk: 1,
        quantity: 1,
        carryType: 'worn',
        containerId: null,
        isContainer: true,
        bulkCapacity: 25,
        bulkReduction: 25,
        extradimensional: true,
      },
      // 18B of heavy treasure inside Spacious Pouch -> adds 0B to actor!
      {
        id: 'statue',
        name: 'Золотая статуя',
        type: 'treasure',
        bulk: 18,
        quantity: 1,
        carryType: 'stowed',
        containerId: 'pouch',
      },
      // Dropped anvil -> adds 0B!
      {
        id: 'anvil',
        name: 'Наковальня',
        type: 'equipment',
        bulk: 10,
        quantity: 1,
        carryType: 'dropped',
        containerId: null,
      },
    ];

    // Coins: 1000 gp = 1B
    const res = calculateInventoryBulk(items, { pp: 0, gp: 1000, sp: 0, cp: 0 }, 2);
    // Total light units:
    // potions (9L) + arrows (2L) + backpack (0L worn) + rations (30L - 20L = 10L) + pouch (10L) + statue (0L) + coins (10L) = 41L -> 4B 1L
    expect(res.totalLightUnits).toBe(41);
    expect(res.carriedBulk).toBe(4);
    expect(res.remainderLight).toBe(1);
    expect(res.coinsBulk).toBe(1);
    expect(res.encumberedAfter).toBe(7); // 5 + STR(2)
    expect(res.maxBulk).toBe(12); // 10 + STR(2)
    expect(res.isEncumbered).toBe(false);
    expect(res.warnings).toHaveLength(0);

    // A Backpack that is not on the back still takes 2B off; extradimensional nesting; 11 invested items
    const stowedItems: BulkInventoryItem[] = [
      { ...items[2]!, carryType: 'stowed' }, // its own L counts now
      items[3]!, // 3B - 2B
      items[4]!, // Spacious Pouch 1
      {
        id: 'pouch-2',
        name: 'Второй просторный мешок',
        type: 'backpack',
        bulk: 1,
        quantity: 1,
        carryType: 'stowed',
        containerId: 'pouch',
        isContainer: true,
        bulkCapacity: 25,
        extradimensional: true,
      },
      ...Array.from({ length: 11 }, (_, idx) => ({
        id: `ring-${idx}`,
        name: `Кольцо ${idx}`,
        type: 'equipment',
        bulk: '-' as const,
        quantity: 1,
        carryType: 'worn' as const,
        containerId: null,
        invested: true,
      })),
    ];

    const warnRes = calculateInventoryBulk(stowedItems, {}, -4); // STR -4 -> encumberedAfter = 1
    // Backpack (1L) + rations (10L) + pouch1 (10L, its contents weigh nothing) = 21L
    expect(warnRes.totalLightUnits).toBe(21);
    expect(warnRes.carriedBulk).toBe(2);
    expect(warnRes.isEncumbered).toBe(true);
    expect(warnRes.investedCount).toBe(11);
    expect(warnRes.isOverInvested).toBe(true);
    expect(warnRes.warnings.some((w) => w.code === 'extradimensional-nesting')).toBe(true);
    expect(warnRes.warnings.some((w) => w.code === 'over-encumbered')).toBe(true);
    expect(warnRes.warnings.some((w) => w.code === 'over-invested')).toBe(true);

    // Cycle detection does not hang
    const cycleRes = calculateInventoryBulk(
      [
        {
          id: 'bag-a',
          name: 'A',
          type: 'backpack',
          bulk: 'L',
          quantity: 1,
          carryType: 'worn',
          containerId: 'bag-b',
          isContainer: true,
        },
        {
          id: 'bag-b',
          name: 'B',
          type: 'backpack',
          bulk: 'L',
          quantity: 1,
          carryType: 'worn',
          containerId: 'bag-a',
          isContainer: true,
        },
      ],
      {},
      0,
    );
    expect(cycleRes.warnings.some((w) => w.code === 'container-cycle')).toBe(true);
  });

  it('evaluates runes and precious materials of weapons, armor and shields', () => {
    expect(normalizePreciousMaterial('mithral')).toBe('dawnsilver');
    expect(normalizePreciousMaterial('darkwood')).toBe('duskwood');

    // +2 Greater Striking Flaming Holy Dawnsilver weapon
    const wRunes = evaluateWeaponRunes({
      potency: 2,
      striking: 'greaterStriking',
      property: ['flaming', 'holy', 'ghostTouch'], // 3 runes > 2 slots -> overflow!
      materialType: 'mithral',
    });
    expect(wRunes.attackItemBonus).toBe(2);
    expect(wRunes.weaponDice).toBe(3);
    expect(wRunes.maxPropertySlots).toBe(2);
    expect(wRunes.propertyOverflow).toBe(true);
    expect(wRunes.activePropertyRunes).toEqual(['flaming', 'holy']);
    expect(wRunes.materials).toEqual(['silver', 'dawnsilver']);
    expect(wRunes.addedTraits).toEqual(['magical']);
    expect(wRunes.actionTraits).toEqual(['holy']);

    // High-grade Orichalcum grants +1 extra property rune slot (3 potency + 1 = 4 slots!)
    const oriRunes = evaluateWeaponRunes({
      potency: 3,
      striking: 'majorStriking',
      property: ['flaming', 'frost', 'shock', 'holy'],
      materialType: 'orichalcum',
    });
    expect(oriRunes.maxPropertySlots).toBe(4);
    expect(oriRunes.propertyOverflow).toBe(false);
    expect(oriRunes.weaponDice).toBe(4);

    // Armor: potency, resilient and property runes work while it is invested
    const suit = {
      potency: 2,
      resilient: 'greaterResilient',
      property: ['greaterShadow'],
      materialType: 'orichalcum',
    } as const;
    const worn = evaluateArmorRunes({ ...suit, invested: true });
    expect(worn).toMatchObject({ acBonusAddition: 2, resilientSaveBonus: 2 });
    expect(worn.addedTraits).toEqual(['invested', 'magical']);
    expect(worn.extraModifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ selector: 'stealth', modifier: 2 }),
        expect.objectContaining({ selector: 'initiative', modifier: 1 }),
      ]),
    );
    const idle = evaluateArmorRunes({ ...suit, invested: false });
    expect(idle).toMatchObject({ acBonusAddition: 0, resilientSaveBonus: 0 });
    expect(idle.addedTraits).toEqual(['invested', 'magical']);

    // Steel Shield (Hardness 5, HP 20) with a minor reinforcing rune
    expect(
      evaluateShieldRunes({ baseHardness: 5, baseMaxHp: 20, reinforcing: 'minor' }),
    ).toMatchObject({ hardness: 8, maxHp: 64, brokenThreshold: 32, addedTraits: ['magical'] });

    // High-base shield already above Minor cap (H12 / HP96 / BT48) must NOT be downgraded!
    const sturdyShield = evaluateShieldRunes({
      baseHardness: 12,
      baseMaxHp: 96,
      reinforcing: 'minor',
    });
    expect(sturdyShield.hardness).toBe(12);
    expect(sturdyShield.maxHp).toBe(96);
    expect(sturdyShield.brokenThreshold).toBe(48);
  });
});
