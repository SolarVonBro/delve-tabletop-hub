import type { ItemDocument } from '@delve/shared';
import { isEquipped } from './usage.js';

/**
 * What a creature has in its hands: `equipped.carryType` and `equipped.handsHeld` of `foundryvtt/pf2e`
 * (`item/physical/usage.ts`, `item/weapon/document.ts`, `actor/character/document.ts`).
 */

type Raw = Record<string, unknown>;
export type Hands = 0 | 1 | 2;

const HANDS = 2;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const sysOf = (item: ItemDocument): Raw => rec(item.system);
const traitsOf = (item: ItemDocument): string[] => {
  const { value } = rec(sysOf(item).traits);
  return Array.isArray(value) ? value.map(String) : [];
};

/** Hands an item takes when it is used; `0` for what is worn: gloves, handwraps. */
export function requiredHands(item: ItemDocument): Hands {
  const { hands, usage } = sysOf(item);
  if (item.type === 'weapon') return hands === '2' ? 2 : hands === '0' ? 0 : 1;
  return usage === 'held-in-two-hands' ? 2 : 1;
}

export function handsHeld(item: ItemDocument): Hands {
  const system = sysOf(item);
  if (system.carryType !== 'held') return 0;
  const held = Number(system.handsHeld) || requiredHands(item) || 1;
  return held >= 2 ? 2 : 1;
}

/** The weapon can be used as it is held now. */
export function isWielded(weapon: ItemDocument): boolean {
  const { carryType, equipped } = sysOf(weapon);
  const needed = requiredHands(weapon);
  if (needed === 0) return carryType === 'held' || (carryType === 'worn' && equipped === true);
  const held = handsHeld(weapon);
  return held >= needed || (held === 1 && traitsOf(weapon).some((t) => /^jousting-d\d+$/.test(t)));
}

export interface HandsState {
  /** Shields and weapons with the free-hand trait leave the hand free. */
  readonly free: Hands;
  /** Nothing at all is in the hand. */
  readonly reallyFree: Hands;
}

export function handsState(items: readonly ItemDocument[]): HandsState {
  let held = 0;
  let reallyHeld = 0;
  for (const item of items) {
    const own = handsHeld(item);
    reallyHeld += own;
    if (item.type !== 'shield' && !traitsOf(item).includes('free-hand')) held += own;
  }
  return {
    free: Math.max(0, HANDS - held) as Hands,
    reallyFree: Math.max(0, HANDS - reallyHeld) as Hands,
  };
}

/** `hands-free:1`, `hands-free:but-really:0` of the rules data. */
export const handsOptions = ({ free, reallyFree }: HandsState): string[] => [
  `hands-free:${free}`,
  `hands-free:but-really:${reallyFree}`,
];

/** Whether the item may be held in two hands for a benefit (`getWeaponAuxiliaryActions`). */
export const gainsFromTwoHands = (item: ItemDocument, handsFree: Hands): boolean =>
  item.type === 'shield'
    ? handsFree > 0
    : requiredHands(item) === 2 ||
      traitsOf(item).some((t) => t.startsWith('two-hand') || t.startsWith('fatal-aim'));

/** Change of the system data that moves an item (`changeCarryType`). */
export function carryPatch(
  item: ItemDocument,
  carryType: string,
  {
    containerId = null,
    hands,
    inSlot = false,
  }: {
    readonly containerId?: string | null;
    readonly hands?: Hands;
    /** Worn where it belongs: an armor on the body, a ring on the finger. */
    readonly inSlot?: boolean;
  } = {},
): Raw {
  const isHeld = carryType === 'held';
  const handsHeld = isHeld ? hands || requiredHands(item) || 1 : 0;
  const patch: Raw = { carryType, containerId, handsHeld, equipped: inSlot };
  patch.equipped = isEquipped({ ...item, system: { ...sysOf(item), ...patch } });
  if (item.type === 'shield' && !isHeld) patch.raised = false;
  if (carryType === 'dropped' && sysOf(item).invested === true) patch.invested = false;
  return patch;
}
