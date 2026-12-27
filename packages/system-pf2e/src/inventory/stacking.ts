import type { ItemDocument } from '@delve/shared';
import { coinsToCopper, type Coins } from './coins.js';
import { isEquipped } from './usage.js';
import { storedItem } from './valuation.js';

/** Equal items lie in one stack (`PhysicalItemPF2e#isStackableWith` of `foundryvtt/pf2e`). */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const sysOf = (item: ItemDocument): Raw => rec(item.system);

/** Where an item is and how it got there says nothing about what it is. */
const PLACE_FIELDS: ReadonlySet<string> = new Set([
  'quantity',
  'equipped',
  'carryType',
  'handsHeld',
  'containerId',
  'invested',
  'identification',
  'sort',
  'source',
  'publication',
  'derived',
]);

/** Fields left out by one of two equal items are as good as empty. */
const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === false ||
  value === '' ||
  (Array.isArray(value) && value.length === 0);

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => !isEmpty(v))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, v]) => [key, canonical(v)]),
  );
}

export function stackKey(anyItem: ItemDocument): string {
  const item = storedItem(anyItem);
  const { price, ...system } = sysOf(item);
  const { value, per } = rec(price);
  const own = Object.fromEntries(Object.entries(system).filter(([key]) => !PLACE_FIELDS.has(key)));
  return JSON.stringify([
    item.type,
    item.name,
    [coinsToCopper(rec(value) as Partial<Coins>), Number(per) || 1],
    canonical(own),
  ]);
}

const quantityOf = (item: ItemDocument): number => Number(sysOf(item).quantity ?? 1) || 0;
const isHeld = (item: ItemDocument): boolean => sysOf(item).carryType === 'held';

const isPartlyUsed = (item: ItemDocument): boolean => {
  const uses = rec(sysOf(item).uses);
  return (
    ['consumable', 'ammo'].includes(item.type) && Number(uses.value ?? 1) < Number(uses.max ?? 1)
  );
};

/** `item` may join `stack`. */
export function isStackableWith(stack: ItemDocument, item: ItemDocument): boolean {
  if (stack.type !== item.type || storedItem(stack).name !== storedItem(item).name) return false;
  // The contents of containers would get mixed up
  if (item.type === 'backpack' || isPartlyUsed(item)) return false;
  const system = sysOf(stack);
  if (item.type === 'weapon') {
    if (system.category === 'unarmed') return false;
    const isThrownByTheHandful = ['bomb', 'dart'].includes(String(system.group));
    if (!isThrownByTheHandful && (isEquipped(stack) || isEquipped(item))) return false;
  }
  if (['armor', 'shield'].includes(item.type) && (isEquipped(stack) || isEquipped(item))) {
    return false;
  }
  if (!system.containerId) {
    if (isHeld(stack) !== isHeld(item)) return false;
    if (isHeld(stack) && quantityOf(stack) > 0 && quantityOf(item) > 0) return false;
  }
  return stackKey(stack) === stackKey(item);
}

/** The stack an item would join in a container, or among the loose things (`findStackableItem`). */
export function findStack(
  items: readonly ItemDocument[],
  item: ItemDocument,
  {
    containerId = null,
    anywhere = false,
  }: { readonly containerId?: string | null; readonly anywhere?: boolean } = {},
): ItemDocument | null {
  const candidates = items.filter(
    (it) =>
      (anywhere || (sysOf(it).containerId ?? null) === containerId) && isStackableWith(it, item),
  );
  return candidates.find((it) => !isEquipped(it)) ?? candidates[0] ?? null;
}
