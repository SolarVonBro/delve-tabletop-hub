import { describe, expect, it } from 'vitest';
import type { ItemDocument } from '@delve/shared';
import { createPf2eItem, type Pf2eItemType } from '../schemas/index.js';
import {
  attachItem,
  attachedWeapons,
  bulkItemOf,
  calculateInventoryBulk,
  canBeInvested,
  carryPatch,
  changeGear,
  copyBundle,
  detachItem,
  duplicateItem,
  ejectContents,
  findGear,
  isEquipped,
  isInvested,
  isStackableWith,
  mergeStacks,
  removeCoins,
  sortBeside,
  stowItem,
  subitemsOf,
  takeItem,
  transferQuestion,
  usageOf,
  withCompanions,
} from './index.js';

type Raw = Record<string, unknown>;
const make = (type: Pf2eItemType, id: string, system: Raw = {}, name = id): ItemDocument =>
  createPf2eItem(type, name, system as never, { id }) as ItemDocument;
const moved = (item: ItemDocument, ...[to, options]: [string, Raw?]): ItemDocument => ({
  ...item,
  system: { ...item.system, ...carryPatch(item, to, options) },
});
const sys = (items: readonly ItemDocument[] | null, id: string): Raw =>
  items!.find((it) => it.id === id)!.system as Raw;
const bulkOf = (items: readonly ItemDocument[], size?: 'med' | 'lg' | 'tiny') =>
  calculateInventoryBulk(items.map(bulkItemOf), {}, 0, { size });

describe('usage of an item', () => {
  it('reads slots, hands and targets', () => {
    const usage = (value: string) => usageOf(make('equipment', 'x', { usage: value }));
    expect(usage('worncloak')).toEqual({ type: 'worn', where: 'cloak' });
    expect(usage('wornboots')).toEqual({ type: 'worn', where: 'footwear' });
    expect(usage('worn')).toEqual({ type: 'worn' });
    expect(usage('held-in-two-hands')).toEqual({ type: 'held', hands: 2 });
    expect(usage('held-in-one-hand-or-free-standing')).toEqual({ type: 'worn', heldHands: 1 });
    expect(usage('affixed-to-armor')).toEqual({ type: 'worn' });
    expect(usage('')).toEqual({ type: 'worn' });
    expect(usage('implanted').type).toBe('implanted');
    expect(usageOf(make('armor', 'a')).where).toBe('armor');
    expect(usageOf(make('weapon', 'w', { hands: '2' })).hands).toBe(2);
  });

  it('is in use in its slot, in enough hands or at hand', () => {
    const cloak = make('equipment', 'cloak', { usage: 'worncloak' });
    expect(isEquipped(moved(cloak, 'worn'))).toBe(false);
    expect(isEquipped(moved(cloak, 'worn', { inSlot: true }))).toBe(true);
    expect(isEquipped(moved(cloak, 'held'))).toBe(false);
    expect(isEquipped(make('equipment', 'talisman', { usage: 'affixed-to-armor' }))).toBe(true);
    const bow = make('weapon', 'bow', { hands: '2' });
    expect(isEquipped(moved(bow, 'held', { hands: 1 }))).toBe(false);
    expect(isEquipped(moved(bow, 'held', { hands: 2 }))).toBe(true);
    expect(isEquipped(moved(make('treasure', 'gem'), 'dropped'))).toBe(false);
  });

  it('counts as invested only in its place, within reach and identified', () => {
    const traits = { value: ['invested', 'magical'], rarity: 'common' };
    const ring = make('equipment', 'ring', { usage: 'wornring', traits, invested: true });
    expect(isInvested(ring)).toBe(false);
    const worn = moved(ring, 'worn', { inSlot: true });
    expect(isInvested(worn)).toBe(true);
    expect(isInvested({ ...worn, system: { ...worn.system, identified: false } })).toBe(false);
    expect(canBeInvested(moved(ring, 'stowed', { containerId: 'bag' }))).toBe(false);
    expect(isInvested(make('equipment', 'rope'))).toBeNull();
  });
});

describe('Bulk of the gear', () => {
  it('weighs an armor and a backpack by where they are', () => {
    const armor = make('armor', 'armor', { bulk: 1 });
    expect(bulkOf([armor]).totalLightUnits).toBe(20);
    expect(bulkOf([moved(armor, 'worn', { inSlot: true })]).totalLightUnits).toBe(10);
    const pack = make('backpack', 'pack', { usage: 'wornbackpack', bulk: 'L', wornBulk: '-' });
    expect(bulkOf([pack]).totalLightUnits).toBe(1);
    expect(bulkOf([moved(pack, 'worn', { inSlot: true })]).totalLightUnits).toBe(0);
  });

  it('counts ammunition by the stack, also in a quiver that stows nothing', () => {
    const arrows = (id: string, quantity: number, extra: Raw = {}) =>
      make('consumable', id, {
        category: 'ammo',
        baseItem: 'arrows',
        bulk: 'L',
        quantity,
        ...extra,
      });
    expect(bulkOf([arrows('a', 9)]).totalLightUnits).toBe(0);
    expect(bulkOf([arrows('a', 25)]).totalLightUnits).toBe(2);
    const quiver = make('backpack', 'quiver', { stowing: false, bulk: '-', bulkCapacity: 0 });
    const mixed = [arrows('a', 5), quiver, arrows('b', 5, { containerId: 'quiver' })];
    expect(bulkOf(mixed).totalLightUnits).toBe(1);
  });

  it('takes nothing off an overfilled container', () => {
    const pack = make('backpack', 'pack', { bulk: '-', bulkCapacity: 4, bulkReduction: 2 });
    const load = (bulk: number) => make('equipment', 'load', { bulk, containerId: 'pack' });
    expect(bulkOf([pack, load(4)]).carriedBulk).toBe(2);
    const over = bulkOf([pack, load(5)]);
    expect(over.carriedBulk).toBe(5);
    expect(over.containers[0]).toMatchObject({ isOverCapacity: true, percentFull: 125 });
  });

  it('weighs items for the size of the creature', () => {
    const sword = (size?: string) => make('weapon', 'sword', { bulk: 1, size });
    expect(bulkOf([sword('lg')], 'med').totalLightUnits).toBe(20);
    expect(bulkOf([sword()], 'lg').totalLightUnits).toBe(1);
    expect(bulkOf([sword('lg')], 'lg').totalLightUnits).toBe(10);
  });

  it('leaves out what is dropped but shows its Bulk', () => {
    const bulk = bulkOf([moved(make('equipment', 'anvil', { bulk: 10 }), 'dropped')]);
    expect(bulk.totalLightUnits).toBe(0);
    expect(bulk.itemLightUnits.anvil).toBe(100);
  });
});

describe('stacks', () => {
  const torch = (id: string, system: Raw = {}) => make('equipment', id, system, 'Torch');

  it('joins equal things and nothing else', () => {
    expect(isStackableWith(torch('a', { quantity: 3 }), torch('b'))).toBe(true);
    expect(isStackableWith(torch('a'), torch('b', { level: 1 }))).toBe(false);
    expect(isStackableWith(torch('a'), torch('b', { identified: false }))).toBe(false);
    expect(isStackableWith(torch('a', { carryType: 'held' }), torch('b'))).toBe(false);
    expect(
      isStackableWith(make('backpack', 'a', {}, 'Sack'), make('backpack', 'b', {}, 'Sack')),
    ).toBe(false);
    const items = mergeStacks([torch('a', { quantity: 3 }), torch('b', { quantity: 2 })], 'b', 'a');
    expect(items).toHaveLength(1);
    expect(sys(items, 'a').quantity).toBe(5);
    expect(mergeStacks([torch('a')], 'a', 'a')).toBeNull();
  });

  it('keeps one spell for a stack of equal scrolls', () => {
    const scroll = (id: string) => make('consumable', id, { spellId: `${id}-spell` }, 'Scroll');
    const spell = (id: string) => make('spell', `${id}-spell`, { entryId: id });
    const items = mergeStacks([scroll('a'), spell('a'), scroll('b'), spell('b')], 'b', 'a')!;
    expect(items.map((it) => it.id)).toEqual(['a', 'a-spell']);
    expect(sys(items, 'a').quantity).toBe(2);
  });

  it('sorts within one list', () => {
    const items = [torch('a'), torch('b'), torch('c')];
    const order = (list: ItemDocument[] | null) =>
      [...list!].sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0)).map((it) => it.id);
    expect(order(sortBeside(items, 'c', 'a', false))).toEqual(['c', 'a', 'b']);
    expect(order(sortBeside(items, 'a', 'b', true))).toEqual(['b', 'a', 'c']);
  });
});

describe('containers, copies and transfers', () => {
  const bag = make('backpack', 'bag');
  const pouch = make('backpack', 'pouch', { containerId: 'bag', carryType: 'stowed' });
  const wand = make('consumable', 'wand', {
    containerId: 'pouch',
    carryType: 'stowed',
    spellId: 'spell',
  });
  const spell = make('spell', 'spell', { entryId: 'wand' });
  const items = [bag, pouch, wand, spell];

  it('takes everything inside along', () => {
    expect(withCompanions(items, bag).map((it) => it.id)).toEqual([
      'bag',
      'pouch',
      'wand',
      'spell',
    ]);
    const copies = copyBundle(items);
    const [b, p, w, s] = copies as [ItemDocument, ItemDocument, ItemDocument, ItemDocument];
    expect(new Set([...items, ...copies].map((it) => it.id)).size).toBe(8);
    expect(p.system.containerId).toBe(b.id);
    expect(w.system).toMatchObject({ containerId: p.id, spellId: s.id });
    expect(s.system.entryId).toBe(w.id);
  });

  it('duplicates without the marks of the original', () => {
    const ring: ItemDocument = {
      ...make('equipment', 'ring', { invested: true, equipped: true }),
      flags: { pf2e: { grantedBy: { id: 'feat' } } },
    };
    const copy = duplicateItem([ring, bag], 'ring')![1]!;
    expect(copy.system).toMatchObject({ invested: false, equipped: false });
    expect(copy.flags?.pf2e).toEqual({});
    // A copy of a thing in a container stays there with it
    const inside = duplicateItem(items, 'wand')!.filter((it) => it.type === 'consumable');
    expect(inside.map((it) => it.system.containerId)).toEqual(['pouch', 'pouch']);
    expect(duplicateItem(items, 'wand')!.filter((it) => it.type === 'spell')).toHaveLength(2);
  });

  it('gives a part of a stack or all of a container', () => {
    const torch = make('equipment', 'torch', { quantity: 5 });
    const part = takeItem([torch], 'torch', 2)!;
    expect(part.given[0]!.system.quantity).toBe(2);
    expect(part.left!.system.quantity).toBe(3);
    expect(part.gone).toEqual([]);
    const all = takeItem(items, 'bag')!;
    expect(all.given).toHaveLength(4);
    expect(all.gone).toEqual(['bag', 'pouch', 'wand', 'spell']);
    // An empty stack is handed over as it is
    expect(takeItem([make('equipment', 'none', { quantity: 0 })], 'none')!.gone).toEqual(['none']);
  });

  it('moves the contents of a removed container one level up', () => {
    const [freed] = ejectContents(items, new Set(['pouch']));
    expect(freed).toMatchObject({
      id: 'wand',
      system: { containerId: 'bag', carryType: 'stowed' },
    });
    const [loose] = ejectContents(items, new Set(['pouch', 'bag']));
    expect(loose).toMatchObject({ id: 'wand', system: { containerId: null, carryType: 'worn' } });
  });

  it('keeps things in a quiver at hand', () => {
    const quiver = make('backpack', 'quiver', { stowing: false });
    const stowed = stowItem([quiver, make('equipment', 'x')], 'x', quiver);
    expect(sys(stowed, 'x')).toMatchObject({ containerId: 'quiver', carryType: 'worn' });
  });
});

describe('attached weapons', () => {
  const boss = make('weapon', 'boss', {
    bulk: '-',
    traits: { value: ['attached-to-shield'], rarity: 'common' },
  });
  const shield = make('shield', 'shield', { carryType: 'held', handsHeld: 1 });

  it('goes onto a fitting item, strikes with it and comes off again', () => {
    expect(attachItem([boss, make('weapon', 'sword')], 'boss', 'sword')).toBeNull();
    const items = attachItem([boss, shield], 'boss', 'shield')!;
    expect(items).toHaveLength(1);
    expect(subitemsOf(items[0]!).map((it) => it.id)).toEqual(['boss']);
    expect(attachedWeapons(items)[0]!.system).toMatchObject({ carryType: 'held', equipped: true });
    expect(attachItem([...items, { ...boss, id: 'boss-2' }], 'boss-2', 'shield')).toBeNull();
    const off = detachItem(items, 'shield', 'boss')!;
    expect(off.map((it) => it.id)).toEqual(['shield', 'boss']);
    expect(sys(off, 'boss').carryType).toBe('worn');
  });

  it('is changed and removed where it is, and a copy of its carrier has one of its own', () => {
    const items = attachItem([boss, shield], 'boss', 'shield')!;
    expect(findGear(items, 'boss')?.type).toBe('weapon');
    const renamed = changeGear(items, 'boss', (it) => ({ ...it, name: 'Spike' }));
    expect(subitemsOf(renamed[0]!)[0]!.name).toBe('Spike');
    expect(subitemsOf(changeGear(items, 'boss', () => null)[0]!)).toEqual([]);
    const ids = duplicateItem(items, 'shield')!.map((it) => subitemsOf(it)[0]!.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('a stack that changes hands', () => {
  it('asks how many, and whether to join the same things', () => {
    const potions = make('consumable', 'mine', { slug: 'potion', quantity: 3 }, 'Potion');
    const theirs = { ...potions, id: 'theirs' };
    expect(transferQuestion([], potions)).toEqual({ max: 3, stackable: false });
    expect(transferQuestion([theirs], potions)).toEqual({ max: 3, stackable: true });
    expect(transferQuestion([], make('equipment', 'rope'))).toBeNull();
  });
});

describe('paying with coins', () => {
  it('takes exact coins, then whole ones, then gives change', () => {
    expect(removeCoins({ gp: 5, sp: 3 }, { gp: 2, sp: 1 })).toEqual({ pp: 0, gp: 3, sp: 2, cp: 0 });
    expect(removeCoins({ sp: 30 }, { gp: 2 })).toEqual({ pp: 0, gp: 0, sp: 10, cp: 0 });
    expect(removeCoins({ gp: 1 }, { cp: 1 })).toEqual({ pp: 0, gp: 0, sp: 9, cp: 9 });
    expect(removeCoins({ pp: 1 }, { sp: 5 })).toEqual({ pp: 0, gp: 9, sp: 5, cp: 0 });
    expect(removeCoins({ gp: 1 }, { gp: 2 })).toBeNull();
    expect(removeCoins({ sp: 30 }, { gp: 2 }, { byValue: false })).toBeNull();
  });
});
