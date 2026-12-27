import { describe, expect, it } from 'vitest';
import type { ItemDocument } from '@delve/shared';
import { preparePf2eActor, preparePf2eItem, type CharacterDerivedData } from '../actors/index.js';
import { createPf2eActor, createPf2eItem, type Pf2eItemType } from '../schemas/index.js';
import {
  ammoKindsOf,
  assetValue,
  coinsToCopper,
  detachItem,
  generatedName,
  isStackableWith,
  objectState,
  storedItem,
  subitemsOf,
  valuationOf,
} from './index.js';

type Raw = Record<string, unknown>;
const make = (type: Pf2eItemType, name: string, system: Raw = {}, id = name): ItemDocument =>
  createPf2eItem(type, name, system as never, { id }) as ItemDocument;
const gp = (gold: number): Raw => ({ value: { pp: 0, gp: gold, sp: 0, cp: 0 }, per: 1 });
const sword = (system: Raw = {}, name = 'Longsword'): ItemDocument =>
  make('weapon', name, {
    baseItem: 'longsword',
    group: 'sword',
    bulk: 1,
    price: gp(1),
    ...system,
  });
const goldOf = (item: ItemDocument): number => coinsToCopper(valuationOf(item).price) / 100;

describe('level, rarity and price of an item', () => {
  it('follow its runes and its material', () => {
    const runes = { potency: 1, striking: 'striking', property: ['flaming'] };
    expect(valuationOf(sword({ runes }))).toMatchObject({ level: 8, rarity: 'common' });
    // +1 (35) + striking (65) + flaming (500): the sword itself is in the price of the runes
    expect(goldOf(sword({ runes }))).toBe(600);

    const iron = sword({ material: { type: 'cold-iron', grade: 'low' } });
    expect(valuationOf(iron).level).toBe(2);
    // 40 and a tenth of it for each Bulk
    expect(goldOf(iron)).toBe(44);
    expect(
      valuationOf(sword({ material: { type: 'adamantine', grade: 'standard' } })),
    ).toMatchObject({ level: 11, rarity: 'uncommon' });
  });

  it('are those of the item when it is a specific one or has no runes', () => {
    const own = { level: 6, price: gp(250) };
    const runes = { potency: 1, striking: 'striking', property: [] };
    expect(valuationOf(sword({ ...own, runes, specific: true })).level).toBe(6);
    expect(goldOf(sword({ ...own, runes, specific: true }))).toBe(250);
    expect(goldOf(sword())).toBe(1);
    expect(goldOf(sword({ traits: { value: [], otherTags: ['shoddy'] } }))).toBe(0.5);
    expect(goldOf(sword({ size: 'lg' }))).toBe(2);
  });

  it('adds a reinforcing rune to the price of a shield', () => {
    const shield = make('shield', 'Steel Shield', {
      baseItem: 'steel-shield',
      hardness: 5,
      hp: { value: 20, max: 20 },
      price: gp(2),
      runes: { reinforcing: 'minor' },
    });
    expect(goldOf(shield)).toBe(77);
    expect(objectState(preparePf2eItem(shield))).toMatchObject({ hardness: 8, maxHp: 64 });
  });

  it('count what is attached to it', () => {
    const boss = make('weapon', 'Shield Boss', { price: gp(3) });
    const shield = make('shield', 'Shield', { price: gp(2), subitems: [boss] });
    expect(assetValue(shield)).toBe(500);
    expect(assetValue(make('shield', 'S', { ...shield.system, specific: true }))).toBe(200);
  });
});

describe('the name of an item', () => {
  const runes = { potency: 1, striking: 'striking', property: ['flaming'] };

  it('tells its runes and its material in the language it has', () => {
    expect(generatedName(sword({ runes }))).toBe('+1 Striking Flaming Longsword');
    expect(generatedName(sword({ material: { type: 'cold-iron', grade: 'low' } }))).toBe(
      'Cold Iron Longsword',
    );
    expect(generatedName(sword({ runes }, 'Длинный меч'))).toMatch(/^\+1 Разящая .+ Длинный меч$/);
  });

  it('stays when the item has one of its own', () => {
    expect(generatedName(sword({ runes }, 'Orcbane'))).toBe('Orcbane');
    expect(generatedName(sword({ runes, specific: true }))).toBe('Longsword');
  });

  it('is never written into the document', () => {
    const prepared = preparePf2eItem(sword({ runes }));
    expect(prepared.name).toBe('+1 Striking Flaming Longsword');
    expect(prepared.system).toMatchObject({ level: 8 });
    expect(storedItem(prepared)).toMatchObject({ name: 'Longsword', system: { level: 0 } });
    // Prepared once more it does not collect the runes twice
    expect(preparePf2eItem(prepared).name).toBe(prepared.name);
  });
});

describe('runes of an armor', () => {
  const suit = (invested: boolean): ItemDocument =>
    preparePf2eItem(
      make('armor', 'Breastplate', {
        acBonus: 4,
        equipped: true,
        invested,
        runes: { potency: 1, resilient: 'resilient', property: [] },
      }),
    );

  it('work while it is invested, and it has the trait for it', () => {
    const traits = (item: ItemDocument): unknown => (item.system.traits as Raw).value;
    expect(traits(suit(false))).toEqual(expect.arrayContaining(['invested', 'magical']));
    const total = (item: ItemDocument) =>
      (item.system.derived as { armor: { totalAcBonus: number } }).armor.totalAcBonus;
    expect([total(suit(false)), total(suit(true))]).toEqual([4, 5]);
  });
});

describe('things of a character', () => {
  const hero = (items: ItemDocument[]): CharacterDerivedData =>
    preparePf2eActor(
      createPf2eActor(
        'character',
        'Hero',
        { details: { level: 5 }, abilities: { str: 4, dex: 2, con: 3 } } as never,
        items,
      ),
    ).system.derived as CharacterDerivedData;
  const held = { carryType: 'held', equipped: true, handsHeld: 1 };
  const attack = (items: ItemDocument[]): number => hero(items).strikes[0]!.attackModifier;

  it('a bomb adds its bonus to the attack', () => {
    const bomb = (value: number) =>
      make('weapon', 'Acid Flask', { ...held, group: 'bomb', range: 20, bonus: { value } });
    expect(attack([bomb(2)]) - attack([bomb(0)])).toBe(2);
  });

  it('a shoddy weapon takes two from it', () => {
    const plain = attack([sword(held)]);
    expect(attack([sword({ ...held, otherTags: ['shoddy'] })])).toBe(plain - 2);
  });

  it('the rules of what is attached to a thing work as its own', () => {
    const stone = make('equipment', 'Stone', {
      usage: 'affixed-to-armor',
      rules: [{ key: 'FlatModifier', selector: 'perception', value: 3, type: 'item' }],
    });
    const seen = (type: 'armor' | 'weapon', place: Raw) => {
      const [with_, without] = [[stone], []].map(
        (subitems) =>
          hero([make(type, 'Carrier', { ...place, subitems })]).perception.totalModifier,
      );
      return with_! - without!;
    };
    expect(seen('armor', { carryType: 'worn', equipped: true })).toBe(3);
    // What is affixed counts as worn, so it does nothing in the hands (`isEquipped`)
    expect(seen('weapon', held)).toBe(0);
  });
});

describe('special ammunition', () => {
  const rounds = make('ammo', 'Silver Crescent', { baseItem: null, craftableAs: ['rounds'] });

  it('may be of the kinds it is made as, those of own weapons first', () => {
    const gun = make('weapon', 'Dueling Pistol', {
      group: 'firearm',
      range: 60,
      reload: '1',
      ammo: { baseType: 'rounds-dueling-pistol', builtIn: false, capacity: 1 },
    });
    const kinds = ammoKindsOf(rounds, [gun])!;
    expect(kinds[0]).toMatchObject({ slug: 'rounds-dueling-pistol', group: 'ownWeapons' });
    expect(kinds[1]).toMatchObject({ slug: 'rounds', group: 'general' });
    expect(kinds.every((it) => it.slug === 'cutlery' || it.slug.startsWith('rounds'))).toBe(true);
    // Everything but magazines
    const any = ammoKindsOf(make('ammo', 'Any', { baseItem: null, craftableAs: [] }), [])!;
    expect(any.map((it) => it.slug)).toEqual(expect.arrayContaining(['arrows', 'bolts']));
    expect(any.some((it) => it.slug.includes('magazine'))).toBe(false);
  });

  it('has nothing to choose once it is of some kind', () => {
    expect(ammoKindsOf(make('ammo', 'Arrows', { baseItem: 'arrows' }), [])).toBeNull();
    expect(ammoKindsOf(sword(), [])).toBeNull();
  });
});

describe('a thing that comes off', () => {
  it('joins the same things in the inventory', () => {
    const crystal = (id: string, quantity: number, more: Raw = {}): ItemDocument =>
      make('consumable', 'Fear Gem', { category: 'talisman', quantity, ...more }, id);
    const attached = crystal('a', 1, { carryType: 'attached' });
    const items = detachItem([sword({ subitems: [attached] }), crystal('b', 2)], 'Longsword', 'a')!;
    expect(isStackableWith(crystal('x', 1), crystal('y', 1))).toBe(true);
    expect(items).toHaveLength(2);
    expect(subitemsOf(items[0]!)).toEqual([]);
    expect(items[1]!.system.quantity).toBe(3);
  });
});

describe('the armor one wears', () => {
  const inArmor = (str: number, armor: Raw, more: ItemDocument[] = []): CharacterDerivedData =>
    preparePf2eActor(
      createPf2eActor('character', 'Hero', { abilities: { str, dex: 2 } } as never, [
        make('armor', 'Armor', { acBonus: 4, equipped: true, checkPenalty: -2, ...armor }),
        ...more,
      ]),
    ).system.derived as CharacterDerivedData;
  const skill = (hero: CharacterDerivedData, slug: 'athletics' | 'stealth' | 'thievery'): number =>
    hero.skills[slug].inspector.totalModifier;
  const plain = inArmor(1, { checkPenalty: 0 });
  const penalty = (
    slug: 'athletics' | 'stealth' | 'thievery',
    ...of: [number, Raw, ItemDocument[]?]
  ) => skill(inArmor(...of), slug) - skill(inArmor(of[0], { checkPenalty: 0 }), slug);

  it('hinders those who are too weak for it, and a threshold of 0 is one too', () => {
    expect(plain.armorCheckPenalty).toBe(0);
    expect(penalty('stealth', 1, { strength: 2 })).toBe(-2);
    expect(penalty('stealth', 2, { strength: 2 })).toBe(0);
    expect(penalty('stealth', -1, { strength: 0 })).toBe(-2);
    expect(penalty('stealth', -1, { strength: null })).toBe(0);
  });

  it('has traits that lessen or keep the penalty', () => {
    const flexible = { strength: 2, traits: { value: ['flexible'] } };
    expect([penalty('athletics', 1, flexible), penalty('thievery', 1, flexible)]).toEqual([0, -2]);
    const noisy = { strength: 2, traits: { value: ['noisy'] } };
    expect([penalty('stealth', 2, noisy), penalty('thievery', 2, noisy)]).toEqual([-2, 0]);
    const seal = make('effect', 'Seal', {
      rules: [{ key: 'RollOption', option: 'armor:ignore-check-penalty' }],
    });
    expect(penalty('stealth', 1, { strength: 2 }, [seal])).toBe(0);
  });

  it('slows, and a hindering one slows even the strong', () => {
    const land = (str: number, armor: Raw) => inArmor(str, armor).speeds.land;
    const free = land(3, {});
    expect(land(1, { strength: 3, speedPenalty: -10 })).toBe(free - 10);
    expect(land(3, { strength: 3, speedPenalty: -10 })).toBe(free - 5);
    expect(land(3, { strength: 3, traits: { value: ['hindering'] } })).toBe(free - 5);
  });

  it('of the bulwark kind saves from damage by itself, not by Dexterity', () => {
    const reflex = (value: string[], extraRollOptions: string[]) => {
      const armor = make('armor', 'Plate', { dexCap: 5, equipped: true, traits: { value } });
      const hero = createPf2eActor('character', 'Hero', { abilities: { dex: 1 } } as never, [
        armor,
      ]);
      const { derived } = preparePf2eActor(hero, { extraRollOptions }).system;
      return (derived as CharacterDerivedData).saves.reflex.totalModifier;
    };
    const usual = reflex([], []);
    expect(reflex(['bulwark'], [])).toBe(usual);
    expect(reflex(['bulwark'], ['damaging-effect'])).toBe(usual - 1 + 3);
  });

  it('is known to rules by what it is', () => {
    const rule = make('feat', 'Heavy', {
      rules: [
        {
          key: 'FlatModifier',
          selector: 'perception',
          value: 1,
          predicate: ['armor:category:heavy', 'armor:group:plate', 'armor:rune:property:slick'],
        },
      ],
    });
    const perception = (armor: Raw) => inArmor(3, armor, [rule]).perception.totalModifier;
    const plate = { category: 'heavy', group: 'plate', invested: true };
    const runes = { potency: 1, property: ['slick'] };
    expect(perception({ ...plate, runes }) - perception({ ...plate, category: 'light' })).toBe(1);
  });
});
