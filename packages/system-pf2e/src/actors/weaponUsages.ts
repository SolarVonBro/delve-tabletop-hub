import type { ItemDocument, StrikeUsage } from '@delve/shared';
import { DAMAGE_TYPES, type DamageType } from '../constants/index.js';
import { handsHeld, storedItem } from '../inventory/index.js';
import type { DamageDieSize } from '../rules/elements/index.js';
import { prepareAgain, type PreparedItemDerived } from './prepareItem.js';

/**
 * Ways to attack with one item: `altUsages` of `foundryvtt/pf2e` (`item/weapon/document.ts`),
 * the attack with a shield (`item/shield/document.ts`), grips and modular weapons.
 */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const isDamageType = (value: unknown): value is DamageType =>
  (DAMAGE_TYPES as readonly unknown[]).includes(value);

const SHORT_TYPES: Readonly<Record<string, DamageType>> = {
  b: 'bludgeoning',
  p: 'piercing',
  s: 'slashing',
};
/** `versatile-p`, `versatile-fire`. */
export function versatileTypeOf(trait: string): DamageType | null {
  const slug = /^versatile-([a-z]+)$/i.exec(trait)?.[1]?.toLowerCase();
  const type = slug && (SHORT_TYPES[slug] ?? slug);
  return isDamageType(type) ? type : null;
}

export const isThrownUsage = (usage: StrikeUsage | undefined): boolean =>
  usage === 'thrown' || usage === 'melee-thrown';

/** Key of `system.weaponModes`: the melee usage of a combination weapon has modes of its own. */
export const weaponModeKey = (itemId: string, usage?: StrikeUsage): string =>
  usage?.startsWith('melee') ? `${itemId}:melee` : itemId;

/** A combination weapon in melee; `null` for any other weapon. */
export function meleeUsageOf(weapon: ItemDocument): ItemDocument | null {
  const melee = rec(rec(weapon.system).meleeUsage);
  const damage = rec(melee.damage);
  if (typeof damage.die !== 'string') return null;
  return prepareAgain(weapon, (stored) => ({
    ...stored,
    system: {
      ...stored.system,
      damage: {
        ...rec(stored.system.damage),
        dice: 1,
        die: damage.die,
        ...(isDamageType(damage.type) ? { damageType: damage.type } : {}),
      },
      group: typeof melee.group === 'string' ? melee.group : null,
      range: null,
      reload: '-',
      ammo: null,
      meleeUsage: null,
      traits: { ...rec(stored.system.traits), value: strings(melee.traits) },
    },
  }));
}

/** Traits of shields that their attacks have as well. */
const SHIELD_WEAPON_TRAITS = new Set([
  'alchemical',
  'artifact',
  'divine',
  'earth',
  'electricity',
  'extradimensional',
  'force',
  'holy',
  'intelligent',
  'magical',
  'mythic',
  'plant',
  'primal',
  'void',
  'wood',
]);

/** The attack with a shield, with the weapon that is built into it (`generateWeapon`). */
export function shieldWeapon(shield: ItemDocument): ItemDocument | null {
  const { derived } = shield.system as { derived?: PreparedItemDerived };
  const state = derived?.shield;
  const { integrated, traits, ...system } = rec(storedItem(shield).system);
  if (system.carryType === 'stowed' || !state || state.isBroken || state.isDestroyed) return null;
  const own = strings(rec(traits).value);
  const weaponTraits = own.filter((trait) => SHIELD_WEAPON_TRAITS.has(trait));
  const thrown = own.map((trait) => /^shield-throw-(\d+)$/.exec(trait)?.[1]).find(Boolean);
  if (thrown) weaponTraits.push(`thrown-${thrown}`);

  // "integrated-1d6-s-versatile-p"
  const built = own
    .map((trait) => /^integrated-(\d)(d\d+)-([bps])(?:-(versatile-[a-z]+))?$/.exec(trait))
    .find(Boolean);
  if (built?.[4]) weaponTraits.push(built[4]);
  const runes = rec(rec(integrated).runes);
  return prepareAgain(shield, (stored) => ({
    ...stored,
    // Its attack is called like the shield itself
    name: shield.name,
    type: 'weapon',
    system: {
      ...system,
      category: 'martial',
      group: 'shield',
      hands: '1',
      range: null,
      reload: '-',
      damage: {
        dice: built ? Number(built[1]) : 1,
        die: built?.[2] ?? 'd4',
        damageType: (built && SHORT_TYPES[built[3]!]) ?? 'bludgeoning',
        persistent: null,
      },
      bonusDamage: { value: 0 },
      splashDamage: { value: 0 },
      traits: { ...rec(traits), value: weaponTraits.sort() },
      runes: {
        potency: built ? Number(runes.potency) || 0 : 0,
        striking: built && typeof runes.striking === 'string' ? runes.striking : '',
        property: built ? strings(runes.property) : [],
      },
      rules: [],
    },
  }));
}

export interface ModularOption {
  readonly damageType: DamageType;
  readonly traits: readonly string[];
}

const PHYSICAL: readonly DamageType[] = ['bludgeoning', 'piercing', 'slashing'];

/** Forms of a modular weapon: all physical damage types, unless it lists its own. */
export function modularOptions(weapon: ItemDocument, traits: readonly string[]): ModularOption[] {
  if (!traits.includes('modular')) return [];
  const own = (weapon.system as { modular?: unknown }).modular;
  const listed = (Array.isArray(own) ? own : []).flatMap((raw): ModularOption[] => {
    const { damageType, traits: added } = rec(raw);
    return isDamageType(damageType) ? [{ damageType, traits: strings(added) }] : [];
  });
  return listed.length > 0 ? listed : PHYSICAL.map((damageType) => ({ damageType, traits: [] }));
}

export interface GripResult {
  readonly die: DamageDieSize | null;
  readonly traits: readonly string[];
  /** Die of the two-hand trait, whether it is used or not. */
  readonly twoHandDie: DamageDieSize | null;
  readonly usingTwoHand: boolean;
}

const dieOf = (traits: readonly string[], name: string): DamageDieSize | null =>
  (traits.map((t) => new RegExp(`^${name}-(d\\d+)$`).exec(t)?.[1]).find(Boolean) as
    DamageDieSize | undefined) ?? null;
const faces = (die: DamageDieSize | null): number => Number(die?.slice(1) ?? 0);

/** What the hands on a weapon change: the two-hand, jousting and fatal aim traits. */
export function gripOf(
  weapon: ItemDocument,
  die: DamageDieSize | null,
  traits: readonly string[],
  isRanged: boolean,
): GripResult {
  const held = handsHeld(weapon);
  const twoHandDie = dieOf(traits, 'two-hand');
  const usingTwoHand = held === 2 && die !== null && faces(twoHandDie) > faces(die);
  const jousting = held === 1 && die !== null ? dieOf(traits, 'jousting') : null;
  const aimed = held === 2 && isRanged ? dieOf(traits, 'fatal-aim') : null;
  return {
    die: usingTwoHand ? twoHandDie : (jousting ?? die),
    traits: aimed ? [...traits.filter((t) => !t.startsWith('fatal-')), `fatal-${aimed}`] : traits,
    twoHandDie,
    usingTwoHand,
  };
}
