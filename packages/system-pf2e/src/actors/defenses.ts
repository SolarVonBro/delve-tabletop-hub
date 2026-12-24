import type { ItemDocument } from '@delve/shared';
import { applyDotPathChange, type ActiveEffectLikeEntry } from '../rules/elements/index.js';
import type { PreparedShieldSummary } from './prepareCharacter.js';
import type { PreparedItemDerived } from './prepareItem.js';

const SHIELD_PATH = 'attributes.shield';

const rec = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const derivedOf = (item: ItemDocument): PreparedItemDerived['shield'] =>
  (item.system.derived as PreparedItemDerived | undefined)?.shield;

/** Shields in the hands of a creature that can still take a blow. */
export const readyShields = (items: readonly ItemDocument[]): ItemDocument[] =>
  items.filter((item) => {
    const { equipped, carryType } = item.system;
    if (item.type !== 'shield' || (equipped !== true && carryType !== 'held')) return false;
    const shield = derivedOf(item);
    return shield !== undefined && !shield.isBroken && !shield.isDestroyed;
  });

/** The shield a creature uses: a raised one before the others, a broken one last (`Creature#heldShield`). */
export function heldShield(items: readonly ItemDocument[]): ItemDocument | null {
  const ready = readyShields(items);
  return (
    ready.find((item) => item.system.raised === true) ??
    ready[0] ??
    items.find((item) => item.type === 'shield' && item.system.equipped === true) ??
    null
  );
}

/**
 * The shield as it is now. Rules may raise or harden it, or give one that is no item at all: the Shield
 * and Fire Shield spells.
 */
export function shieldState(
  item: ItemDocument | null,
  changes: readonly ActiveEffectLikeEntry[],
): PreparedShieldSummary | null {
  const own = item && derivedOf(item);
  const data: Record<string, unknown> = {
    attributes: {
      shield: own && {
        itemId: item.id,
        name: item.name,
        ac: Number(item.system.acBonus) || 0,
        hardness: own.effectiveHardness,
        hp: { value: Number(rec(item.system.hp).value) || 0, max: own.effectiveMaxHp },
        brokenThreshold: own.effectiveBrokenThreshold,
        raised: item.system.raised === true,
        broken: own.isBroken,
        destroyed: own.isDestroyed,
      },
    },
  };
  for (const { path, mode, value } of changes) {
    const target = path.replace(/^system\./, '');
    const whole = target === SHIELD_PATH;
    if (!whole && (!target.startsWith(`${SHIELD_PATH}.`) || !rec(data.attributes).shield)) continue;
    applyDotPathChange(data, target, mode, whole ? structuredClone(value) : value);
  }
  const shield = rec(rec(data.attributes).shield);
  if (typeof shield.hardness !== 'number') return null;
  const hp = rec(shield.hp);
  const broken = shield.broken === true;
  const destroyed = shield.destroyed === true;
  return {
    itemId: typeof shield.itemId === 'string' ? shield.itemId : '',
    name: typeof shield.name === 'string' ? shield.name : '',
    acBonus: Number(shield.ac) || 0,
    hardness: shield.hardness,
    hp: Number(hp.value) || 0,
    maxHp: Number(hp.max) || 0,
    brokenThreshold: Number(shield.brokenThreshold) || 0,
    raised: shield.raised === true && !broken && !destroyed,
    broken,
    destroyed,
  };
}
