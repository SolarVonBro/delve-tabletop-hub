import { generateId, type ItemDocument } from '@delve/shared';
import { PHYSICAL_ITEM_TYPES } from '../constants/index.js';
import { ammoStackOf, isAmmoFor, isAmmoItem, subitemsOf } from './ammo.js';
import type { BulkInventoryItem, BulkValue } from './bulk.js';
import { carryPatch } from './hands.js';
import type { MaterialGrade } from './materials.js';
import { evaluateShieldRunes, type ReinforcingRune } from './runes.js';
import { findStack, isStackableWith } from './stacking.js';
import { isEquipped, isInvested } from './usage.js';
import { storedItem } from './valuation.js';

/**
 * The gear of a creature as a whole: what lies in what, what goes along with what, and how it is moved,
 * put together, copied and given away (`item/physical/document.ts`, `actor/base.ts` of `foundryvtt/pf2e`).
 * Everything works on stored items and returns new lists.
 */

type Raw = Record<string, unknown>;
type Items = readonly ItemDocument[];

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const sysOf = (item: ItemDocument): Raw => rec(item.system);
const withSystem = (item: ItemDocument, patch: Raw): ItemDocument => ({
  ...item,
  system: { ...sysOf(item), ...patch },
});

export const isPhysicalItem = (item: ItemDocument): boolean => PHYSICAL_ITEM_TYPES.has(item.type);

export const itemQuantity = (item: ItemDocument): number => {
  const value = Number(sysOf(item).quantity ?? 1);
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 1;
};

// -------------------------------------------------------------------------
// Containers
// -------------------------------------------------------------------------
/** A quiver, a bandolier or a sheath only keeps things together: what is in it stays at hand. */
export const stowsItems = (container: ItemDocument): boolean => sysOf(container).stowing !== false;

/** The container that really holds the item, or `null` when it lies loose. */
export function containerOf(items: Items, item: ItemDocument): ItemDocument | null {
  const { containerId } = sysOf(item);
  if (typeof containerId !== 'string' || containerId === item.id) return null;
  return items.find((it) => it.id === containerId && it.type === 'backpack') ?? null;
}

/** `containerId` is the item itself or lies somewhere inside it. */
export function isInsideOf(items: Items, containerId: string, itemId: string): boolean {
  const seen = new Set<string>();
  let current = items.find((it) => it.id === containerId) ?? null;
  while (current && !seen.has(current.id)) {
    if (current.id === itemId) return true;
    seen.add(current.id);
    current = containerOf(items, current);
  }
  return false;
}

export const directContents = (items: Items, containerId: string): ItemDocument[] =>
  items.filter((it) => isPhysicalItem(it) && containerOf(items, it)?.id === containerId);

/** Everything in a container, at any depth. */
export function deepContents(items: Items, containerId: string): ItemDocument[] {
  const out = new Map<string, ItemDocument>();
  const visit = (id: string): void => {
    for (const it of directContents(items, id)) {
      if (it.id === containerId || out.has(it.id)) continue;
      out.set(it.id, it);
      if (it.type === 'backpack') visit(it.id);
    }
  };
  visit(containerId);
  return [...out.values()];
}

/** The item, what lies in it, and the spells of its staves. */
export function withCompanions(items: Items, item: ItemDocument): ItemDocument[] {
  const gear = [item, ...(item.type === 'backpack' ? deepContents(items, item.id) : [])];
  const ids = new Set(gear.map((it) => it.id));
  return [
    ...gear,
    ...items.filter((it) => it.type === 'spell' && ids.has(String(sysOf(it).entryId))),
  ];
}

/** Lies in a bag, or in one that lies in a bag (`isStowed`): nobody sees it. */
export function isStowed(items: Items, item: ItemDocument): boolean {
  const seen = new Set<string>();
  for (let bag = containerOf(items, item); bag && !seen.has(bag.id);) {
    if (stowsItems(bag)) return true;
    seen.add(bag.id);
    bag = containerOf(items, bag);
  }
  return false;
}

/** Containers that things can be put away into, other than `item` itself and what is inside it. */
export const containersFor = (items: Items, item: ItemDocument): ItemDocument[] =>
  items.filter((it) => it.type === 'backpack' && !isInsideOf(items, it.id, item.id));

/** Puts an item into a container, or takes it out of any with `null` (`stowOrUnstow`). */
export function stowItem(
  items: Items,
  itemId: string,
  container: ItemDocument | null,
): ItemDocument[] {
  return items.map((it) =>
    it.id === itemId
      ? withSystem(
          it,
          carryPatch(it, container && stowsItems(container) ? 'stowed' : 'worn', {
            containerId: container?.id ?? null,
          }),
        )
      : it,
  );
}

/** What a removed container held moves into the one around it, or lies loose (`ejectContents`). */
export function ejectContents(items: Items, removed: ReadonlySet<string>): ItemDocument[] {
  return items.flatMap((item) => {
    if (removed.has(item.id) || !removed.has(String(sysOf(item).containerId))) return [];
    let holder = containerOf(items, item);
    const seen = new Set<string>();
    while (holder && removed.has(holder.id) && !seen.has(holder.id)) {
      seen.add(holder.id);
      holder = containerOf(items, holder);
    }
    const next = holder && !removed.has(holder.id) ? holder : null;
    return stowItem([item], item.id, next);
  });
}

// -------------------------------------------------------------------------
// Copies
// -------------------------------------------------------------------------
/** Lies with the other things, not in use (`getDefaultEquipStatus`). */
const PUT_DOWN: Raw = {
  carryType: 'worn',
  handsHeld: 0,
  equipped: false,
  invested: false,
  containerId: null,
};

const withoutGrants = (item: ItemDocument): ItemDocument => {
  const { grantedBy: _, itemGrants: __, ...own } = rec(rec(item.flags).pf2e);
  return { ...item, flags: { ...item.flags, pf2e: own } as ItemDocument['flags'] };
};

/** Independent copies of an item and of what goes with it; the first of `bundle` is put down. */
export function copyBundle(bundle: Items): ItemDocument[] {
  const ids = new Map(bundle.map((it) => [it.id, generateId()]));
  const now = Date.now();
  return bundle.map((source, index) => {
    const item = withoutGrants(structuredClone(storedItem(source)) as ItemDocument);
    const system = sysOf(item);
    for (const key of ['containerId', 'entryId', 'selectedAmmoId']) {
      const known = ids.get(String(system[key]));
      if (known) system[key] = known;
      else if (key === 'selectedAmmoId' && system[key]) system[key] = null;
    }
    if (index === 0 && isPhysicalItem(item)) Object.assign(system, PUT_DOWN);
    else if (system.invested === true) system.invested = false;
    const attached = subitemsOf(item);
    if (attached.length > 0) system.subitems = attached.map((it) => ({ ...it, id: generateId() }));
    return { ...item, id: ids.get(source.id)!, system, createdAt: now, updatedAt: now };
  });
}

/** A copy of the item right after it, with everything in it. */
export function duplicateItem(items: Items, itemId: string): ItemDocument[] | null {
  const item = items.find((it) => it.id === itemId);
  if (!item) return null;
  const { containerId, carryType } = sysOf(item);
  const [copy, ...rest] = copyBundle(withCompanions(items, item));
  const place = containerId ? { containerId, carryType } : {};
  const at = items.indexOf(item);
  return [...items.slice(0, at + 1), withSystem(copy!, place), ...rest, ...items.slice(at + 1)];
}

/** What to ask before a stack changes hands (`ItemTransferDialog`); `null` for a single thing. */
export function transferQuestion(
  items: Items,
  item: ItemDocument,
  containerId: string | null = null,
): { readonly max: number; readonly stackable: boolean } | null {
  const max = itemQuantity(item);
  if (!isPhysicalItem(item) || max < 2) return null;
  const loose = withSystem(item, { ...PUT_DOWN, containerId });
  return { max, stackable: findStack(items, loose, { containerId }) !== null };
}

/**
 * Takes `quantity` pieces of an item off its owner: what the other one gets, and what stays. Without
 * `contents` a bag goes alone, and what lies in it is left to `ejectContents`.
 */
export function takeItem(
  items: Items,
  itemId: string,
  quantity = Infinity,
  { contents = true }: { readonly contents?: boolean } = {},
): {
  readonly given: ItemDocument[];
  readonly left: ItemDocument | null;
  readonly gone: string[];
} | null {
  const item = items.find((it) => it.id === itemId);
  if (!item || !isPhysicalItem(item)) return null;
  const has = itemQuantity(item);
  const taken = Math.max(0, Math.min(has, Math.trunc(Math.min(quantity, has))));
  const all = taken >= has;
  const bundle = all && contents ? withCompanions(items, item) : [item, ...spellsOf(items, item)];
  const [first, ...rest] = copyBundle(bundle);
  return {
    given: [withSystem(first!, { quantity: taken }), ...rest],
    left: all ? null : withSystem(item, { quantity: has - taken }),
    gone: all ? bundle.map((it) => it.id) : [],
  };
}

const spellsOf = (items: Items, item: ItemDocument): ItemDocument[] =>
  items.filter((it) => it.type === 'spell' && sysOf(it).entryId === item.id);

// -------------------------------------------------------------------------
// Stacks and order
// -------------------------------------------------------------------------
/** Puts the pieces of one stack onto another (`stackWith`); `null` when they are not the same. */
export function mergeStacks(items: Items, itemId: string, stackId: string): ItemDocument[] | null {
  const item = items.find((it) => it.id === itemId);
  const stack = items.find((it) => it.id === stackId);
  if (!item || !stack || item === stack || !isStackableWith(stack, item)) return null;
  const gone = new Set([item.id, ...spellsOf(items, item).map((it) => it.id)]);
  return items
    .filter((it) => !gone.has(it.id))
    .map((it) =>
      it.id === stackId ? withSystem(it, { quantity: itemQuantity(it) + itemQuantity(item) }) : it,
    );
}

/** The stack on the sheet that a given item would join. */
export const stackFor = (
  items: Items,
  item: ItemDocument,
  containerId: string | null,
): ItemDocument | null => findStack(items, item, { containerId });

export const bySort = (a: ItemDocument, b: ItemDocument): number => (a.sort ?? 0) - (b.sort ?? 0);

/** Places an item before or after another one of the same list. */
export function sortBeside(
  items: Items,
  itemId: string,
  besideId: string,
  after: boolean,
): ItemDocument[] | null {
  const item = items.find((it) => it.id === itemId);
  const beside = items.find((it) => it.id === besideId);
  if (!item || !beside || item === beside) return null;
  const holder = containerOf(items, beside)?.id;
  const list = items
    .filter((it) => isPhysicalItem(it) && it.id !== itemId && containerOf(items, it)?.id === holder)
    .sort(bySort);
  list.splice(list.indexOf(beside) + (after ? 1 : 0), 0, item);
  const sorts = new Map(list.map((it, index) => [it.id, (index + 1) * 100]));
  return items.map((it) => {
    const sort = sorts.get(it.id);
    return sort === undefined || sort === it.sort ? it : { ...it, sort };
  });
}

// -------------------------------------------------------------------------
// Attached weapons
// -------------------------------------------------------------------------
const traitsOf = (item: ItemDocument): string[] => {
  const { value } = rec(sysOf(item).traits);
  return Array.isArray(value) ? value.map(String) : [];
};

const attachTrait = (item: ItemDocument): string | undefined =>
  item.type === 'weapon' ? traitsOf(item).find((t) => t.startsWith('attached-to-')) : undefined;

/** A bayonet, a shield boss: a weapon that belongs onto another item. */
export const isAttachable = (item: ItemDocument): boolean => attachTrait(item) !== undefined;

const hasWeapon = (item: ItemDocument): boolean =>
  subitemsOf(item).some((it) => it.type === 'weapon');

/** The item can take the attachment (`acceptsSubitem`). */
export function acceptsAttachment(target: ItemDocument, attachment: ItemDocument): boolean {
  const trait = attachTrait(attachment);
  if (!trait || target.id === attachment.id || itemQuantity(target) < 1) return false;
  const system = sysOf(target);
  if (hasWeapon(target)) return false;
  if (target.type === 'shield') {
    return trait === 'attached-to-shield' && !traitsOf(target).some((t) => /^integrated/.test(t));
  }
  return (
    target.type === 'weapon' &&
    trait === 'attached-to-crossbow-or-firearm' &&
    ['crossbow', 'firearm'].includes(String(system.group)) &&
    !isAttachable(target) &&
    !traitsOf(target).includes('combination')
  );
}

/** One piece of the attachment goes onto the target. */
export function attachItem(items: Items, itemId: string, targetId: string): ItemDocument[] | null {
  const item = items.find((it) => it.id === itemId);
  const target = items.find((it) => it.id === targetId);
  if (!item || !target || itemQuantity(item) < 1 || !acceptsAttachment(target, item)) return null;
  const rest = itemQuantity(item) - 1;
  const piece = withSystem(item, {
    ...PUT_DOWN,
    quantity: 1,
    carryType: 'attached',
  });
  const own = rest > 0 ? { ...piece, id: generateId() } : piece;
  return items.flatMap((it) => {
    if (it.id === targetId) return withSystem(it, { subitems: [...subitemsOf(it), own] });
    if (it.id !== itemId) return it;
    return rest > 0 ? withSystem(it, { quantity: rest }) : [];
  });
}

/**
 * Takes an item off another one and puts it next to that one (`detach`). Ammunition and consumables join
 * an equal stack.
 */
export function detachItem(
  items: Items,
  parentId: string,
  subitemId: string,
): ItemDocument[] | null {
  const parent = items.find((it) => it.id === parentId);
  const subitem = parent && subitemsOf(parent).find((it) => it.id === subitemId);
  if (!parent || !subitem) return null;
  const holder = containerOf(items, parent);
  const loose = withSystem(subitem, { ...PUT_DOWN });
  const next = items.map((it) =>
    it.id === parentId
      ? withSystem(it, { subitems: subitemsOf(it).filter((sub) => sub.id !== subitemId) })
      : it,
  );
  const id = next.some((it) => it.id === loose.id) ? generateId() : loose.id;
  const isLoaded = isAmmoItem(subitem) || isAmmoFor(subitem, parent);
  const stack =
    isLoaded || subitem.type === 'consumable' ? findStack(next, loose, { anywhere: true }) : null;
  if (stack) {
    const quantity = itemQuantity(stack) + itemQuantity(loose);
    return next.map((it) => (it.id === stack.id ? withSystem(it, { quantity }) : it));
  }
  const added = [...next, { ...loose, id }];
  return holder ? stowItem(added, id, holder) : added;
}

/**
 * What is attached to the items, in the place of the item it is on. Loaded ammunition is left out: its
 * rules work only for the shots made with it.
 */
export function attachedItems(items: Items): ItemDocument[] {
  return items.flatMap((parent) => {
    const { carryType, handsHeld } = sysOf(parent);
    return subitemsOf(parent)
      .filter((it) => !isAmmoItem(it) && !isAmmoFor(it, parent))
      .map((it) => withSystem(it, { carryType, handsHeld, equipped: false, invested: false }));
  });
}

/** Weapons on items, as weapons that are held the way their carriers are. */
export function attachedWeapons(items: Items): ItemDocument[] {
  return items.flatMap((parent) => {
    if ((parent.type !== 'weapon' && parent.type !== 'shield') || !isEquipped(parent)) return [];
    const { carryType, handsHeld } = sysOf(parent);
    return (
      subitemsOf(parent)
        // A dart in a launcher is what is shot, not a weapon in the hand
        .filter((it) => it.type === 'weapon' && !isAmmoFor(it, parent))
        .map((it) =>
          withSystem(it, { carryType, handsHeld, equipped: true, attachedTo: parent.id }),
        )
    );
  });
}

// -------------------------------------------------------------------------
// Bulk
// -------------------------------------------------------------------------
const nextStep = (bulk: BulkValue): BulkValue => {
  if (bulk === '-') return 'L';
  return bulk === 'L' ? 1 : bulk + 1;
};

/** What the Bulk engine needs to know of a stored or prepared item. */
export function bulkItemOf(item: ItemDocument): BulkInventoryItem {
  const s = sysOf(item);
  const bulk = (s.bulk as BulkValue | undefined) ?? '-';
  const stack = ammoStackOf(item);
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    // An armor is harder to carry than to wear
    ...(item.type === 'armor'
      ? { bulk: nextStep(bulk), wornBulk: bulk }
      : { bulk, wornBulk: (s.wornBulk as BulkValue | null | undefined) ?? null }),
    equipped: isEquipped(item),
    quantity: itemQuantity(item),
    stackSize: stack?.size ?? (Number(s.stackSize) || 1),
    stackGroup: stack?.group ?? null,
    size: (s.size as BulkInventoryItem['size']) ?? 'med',
    carryType: (s.carryType as BulkInventoryItem['carryType'] | undefined) ?? 'worn',
    containerId: typeof s.containerId === 'string' ? s.containerId : null,
    invested: isInvested(item) === true,
    subitems: subitemsOf(item).map(bulkItemOf),
    ...(item.type === 'backpack'
      ? {
          isContainer: true,
          bulkCapacity: Number(s.bulkCapacity ?? 4) || 0,
          bulkReduction: Number(s.bulkReduction ?? 0) || 0,
          extradimensional: traitsOf(item).includes('extradimensional'),
          stowing: stowsItems(item),
        }
      : {}),
  };
}

export interface ObjectState {
  readonly hardness: number;
  readonly hp: number;
  readonly maxHp: number;
}

/** Hardness and Hit Points of a thing; the material and the rune of a shield change them. */
export function objectState(item: ItemDocument): ObjectState {
  const { hp, hardness, baseItem, runes, material, traits, specific } = sysOf(storedItem(item));
  const { value, max } = rec(hp);
  const base = { hardness: Number(hardness) || 0, maxHp: Number(max) || 0 };
  const state =
    item.type === 'shield'
      ? evaluateShieldRunes({
          baseHardness: base.hardness,
          baseMaxHp: base.maxHp,
          reinforcing: (rec(runes).reinforcing ?? '') as ReinforcingRune,
          traits: rec(traits).value as string[] | undefined,
          baseItem: baseItem as string | null,
          materialType: rec(material).type as string | null,
          materialGrade: rec(material).grade as MaterialGrade | null,
          specific: specific === true,
        })
      : base;
  return {
    hardness: Math.max(0, state.hardness),
    maxHp: state.maxHp,
    hp: Math.min(state.maxHp, Math.max(0, Number(value) || 0)),
  };
}

/** Damaged and not yet destroyed: it can be repaired (`isDamaged`). */
export const isDamaged = (item: ItemDocument): boolean => {
  const { hp, maxHp } = objectState(item);
  return hp > 0 && hp < maxHp;
};

/** An item of the creature, or one attached to an item of it. */
export const findGear = (items: Items, id: string): ItemDocument | undefined =>
  items.find((it) => it.id === id) ?? items.flatMap(subitemsOf).find((it) => it.id === id);

/** Another version of an item of the creature or of one attached to it; `null` takes it away. */
export function changeGear(
  items: Items,
  id: string,
  change: (item: ItemDocument) => ItemDocument | null,
): ItemDocument[] {
  const next = (list: Items): ItemDocument[] =>
    list.flatMap((it) => (it.id === id ? (change(it) ?? []) : it));
  if (items.some((it) => it.id === id)) return next(items);
  return items.map((it) =>
    subitemsOf(it).some((sub) => sub.id === id)
      ? withSystem(it, { subitems: next(subitemsOf(it)) })
      : it,
  );
}
