import type { ItemDocument } from '@delve/shared';

/**
 * How an item is meant to be used and whether it is in use now: `item/physical/usage.ts` and
 * `item/physical/document.ts` of `foundryvtt/pf2e`.
 *
 * `system.equipped` of an item with a slot (an armor, a ring, a cloak) says that it lies in its slot;
 * for all other items the answer follows from the place where they are.
 */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const sysOf = (item: ItemDocument): Raw => rec(item.system);

export type UsageType = 'carried' | 'held' | 'worn' | 'attached' | 'installed' | 'implanted';

export interface UsageDetails {
  readonly type: UsageType;
  /** Hands of a `held` usage. */
  readonly hands?: 1 | 2;
  /** Hands in which a worn item works too. */
  readonly heldHands?: 1;
  /** Slot of a worn item, target of an attached one. */
  readonly where?: string;
}

export const WORN_SLOTS = [
  'amulet',
  'anklets',
  'armbands',
  'armor',
  'backpack',
  'barding',
  'belt',
  'beltpouch',
  'bracelet',
  'bracers',
  'circlet',
  'cloak',
  'clothing',
  'collar',
  'crown',
  'epaulet',
  'eyeglasses',
  'eyepiece',
  'footwear',
  'garment',
  'gloves',
  'headwear',
  'horseshoes',
  'mask',
  'necklace',
  'onbelt',
  'ring',
  'saddle',
  'shoes',
  'wrist',
] as const;
export type WornSlot = (typeof WORN_SLOTS)[number];

const SLOT_ALIASES: Readonly<Record<string, WornSlot>> = {
  boots: 'footwear',
  cap: 'headwear',
  cape: 'cloak',
  sandles: 'footwear',
};

const WORN_OR_HELD: ReadonlySet<string> = new Set([
  'affixed-or-held-in-one-hand',
  'held-in-one-hand-or-free-standing',
  'held-in-1-hand-hung-on-a-cord-or-attached-to-clothing',
  'wornoronehand',
]);

export function usageDetails(usage: string): UsageDetails {
  if (usage === '' || usage === 'carried') return { type: 'carried' };
  if (usage === 'implanted') return { type: 'implanted' };
  if (WORN_OR_HELD.has(usage)) return { type: 'worn', heldHands: 1 };
  if (usage === 'held-in-two-hands') return { type: 'held', hands: 2 };
  if (usage.startsWith('held-in-')) return { type: 'held', hands: 1 };
  if (usage.startsWith('attached-to-')) {
    return { type: 'attached', where: usage.slice('attached-to-'.length) };
  }
  const installed = /^installed-[io]n-(.+)$/.exec(usage);
  if (installed) return { type: 'installed', where: installed[1] };
  const slot = usage.startsWith('worn') ? usage.slice('worn'.length) : '';
  const where = SLOT_ALIASES[slot] ?? WORN_SLOTS.find((s) => s === slot);
  return where ? { type: 'worn', where } : { type: 'worn' };
}

const DEFAULT_USAGE: Readonly<Record<string, string>> = {
  armor: 'wornarmor',
  shield: 'held-in-one-hand',
  ammo: 'held-in-one-hand',
  consumable: 'held-in-one-hand',
  treasure: 'carried',
};

/** What the field "usage" of a sheet shows: an item without one is used like its type. */
export function usageSlugOf(item: ItemDocument): string {
  const { usage } = sysOf(item);
  return (typeof usage === 'string' && usage) || DEFAULT_USAGE[item.type] || 'worn';
}

/** `system.usage` of an item; the hands of a weapon are a field of their own on its sheet. */
export function usageOf(item: ItemDocument): UsageDetails {
  const { usage, hands } = sysOf(item);
  const own = typeof usage === 'string' ? usage : '';
  if (item.type === 'armor') return usageDetails('wornarmor');
  if (item.type === 'weapon') {
    if (own.startsWith('attached-to-')) return usageDetails(own);
    if (hands === '0') return usageDetails(own.startsWith('worn') ? own : 'worngloves');
    return { type: 'held', hands: hands === '2' ? 2 : 1 };
  }
  return usageDetails(own || DEFAULT_USAGE[item.type] || 'worn');
}

/** The slot the item can be worn in, if there is one. */
export const wornSlotOf = (item: ItemDocument): string | null => {
  const usage = usageOf(item);
  return usage.type === 'worn' ? (usage.where ?? null) : null;
};

/** Lies in its slot, not merely somewhere on the body. */
export const isInSlot = (item: ItemDocument): boolean => {
  const { carryType, equipped } = sysOf(item);
  return wornSlotOf(item) !== null && (carryType ?? 'worn') === 'worn' && equipped === true;
};

/** Whether the item can be used from where it is (`isEquipped`). */
export function isEquipped(item: ItemDocument): boolean {
  const { carryType: carried, handsHeld, equipped } = sysOf(item);
  const carryType = carried ?? 'worn';
  const usage = usageOf(item);
  if (carryType === 'dropped') return false;
  if (usage.type === 'carried') return true;
  const held = carryType === 'held' ? Number(handsHeld) || usage.hands || 1 : 0;
  if (usage.type === 'worn' && usage.heldHands && held) return held >= usage.heldHands;
  if (usage.type !== carryType) return false;
  if (usage.type === 'worn') return !usage.where || equipped === true;
  return usage.type !== 'held' || held >= (usage.hands ?? 1);
}

const isUnidentified = ({ identified, unidentified, identification }: Raw): boolean =>
  unidentified === true || identified === false || rec(identification).status === 'unidentified';

export const hasInvestedTrait = (item: ItemDocument): boolean => {
  const { traits, runes, derived } = sysOf(item);
  const { value } = rec(traits);
  if (Array.isArray(value) && value.includes('invested')) return true;
  // Fundamental runes make an armor magical gear; a prepared one carries the trait already
  if (item.type !== 'armor' || derived !== undefined) return false;
  const { potency, resilient } = rec(runes);
  return Number(potency) > 0 || Boolean(resilient);
};

/** `null` = the item needs no investment. */
export function isInvested(item: ItemDocument): boolean | null {
  if (!hasInvestedTrait(item)) return null;
  const system = sysOf(item);
  const mustBeWorn = ['implanted', 'worn'].includes(usageOf(item).type);
  return (
    system.invested === true &&
    (isEquipped(item) || !mustBeWorn) &&
    system.carryType !== 'stowed' &&
    system.carryType !== 'dropped' &&
    !isUnidentified(system)
  );
}

/** The gem that invests is shown: the trait is there, and the item is known and within reach. */
export const canBeInvested = (item: ItemDocument): boolean => {
  const system = sysOf(item);
  return hasInvestedTrait(item) && !isUnidentified(system) && system.carryType !== 'stowed';
};
