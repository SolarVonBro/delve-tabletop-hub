import { generateId, type ItemDocument } from '@delve/shared';
import { AMMO_STACKS, AMMO_TYPES, normalizeAmmoType } from './ammoTypes.js';
import { findStack, stackKey } from './stacking.js';

/**
 * Real ammunition of ranged weapons, matching `foundryvtt/pf2e`:
 * `item/ammo/document.ts` (isAmmoFor, consume), `item/weapon/document.ts` (ammo, capacity),
 * `actor/character/helpers.ts` (getAttackAmmo) and `item/physical/document.ts` (attach, detach).
 *
 * A weapon without reload fires from the linked stack of the inventory (`selectedAmmoId`).
 * A weapon with reload, or a repeating one, fires what is loaded into it (`subitems`), the first
 * loaded item first.
 */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const sysOf = (item: ItemDocument): Raw => rec(item.system);
const int = (value: unknown, fallback: number): number => {
  const n = typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

const quantityOf = (item: ItemDocument): number => Math.max(0, int(sysOf(item).quantity, 1));
const usesOf = (item: ItemDocument): { value: number; max: number } => {
  const uses = rec(sysOf(item).uses);
  const max = Math.max(1, int(uses.max, 1));
  return { max, value: Math.max(0, Math.min(max, int(uses.value, max))) };
};

const traitsOf = (item: ItemDocument): string[] => strings(rec(sysOf(item).traits).value);

const withSystem = (item: ItemDocument, patch: Raw): ItemDocument => ({
  ...item,
  system: { ...sysOf(item), ...patch },
});

/** Ammunition of its own type; weapons that serve as ammunition are told by {@link isWeaponAmmo}. */
export const isAmmoItem = (item: ItemDocument): boolean => item.type === 'ammo';

/** A dart: a weapon that can be loaded into another one. */
export const isWeaponAmmo = (item: ItemDocument): boolean =>
  item.type === 'weapon' && sysOf(item).canBeAmmo === true;

/** The base type of an ammunition item; `null` for special ammunition that has none chosen yet. */
const ammoBaseItem = (item: ItemDocument): string | null =>
  normalizeAmmoType(str(sysOf(item).baseItem)) || null;

export function isMagazineAmmo(item: ItemDocument): boolean {
  return (
    isAmmoItem(item) &&
    (usesOf(item).max > 1 || (AMMO_TYPES[ammoBaseItem(item) ?? '']?.magazine ?? 0) > 0)
  );
}

const GROUP_AMMO: Record<string, string> = {
  bow: 'arrows',
  crossbow: 'bolts',
  sling: 'sling-bullets',
};

export interface WeaponAmmoRules {
  /** `null` accepts any ammunition that is not a magazine. */
  readonly baseType: string | null;
  /** The weapon carries its own ammunition; nothing is spent. */
  readonly builtIn: boolean;
  /** How much can be loaded; `null` for a weapon that is not loaded at all. */
  readonly capacity: number | null;
  /** Units spent by one attack. */
  readonly expend: number;
  readonly requiresReload: boolean;
  /** Actions of a full reload, 0 when unknown (reloads measured in minutes). */
  readonly reloadActions: number;
}

/** The ammunition rules of a weapon, or `null` when it uses none (melee, thrown, reload "-"). */
export function weaponAmmoRules(weapon: ItemDocument): WeaponAmmoRules | null {
  if (weapon.type !== 'weapon') return null;
  const sys = sysOf(weapon);
  const traits = traitsOf(weapon);
  const reload = typeof sys.reload === 'number' ? String(sys.reload) : str(sys.reload).trim();
  const thrown = traits.some((t) => /^thrown(-\d+)?$/.test(t));
  if (int(sys.range, 0) <= 0 || thrown || reload === '' || reload === '-') return null;

  const repeating = traits.includes('repeating');
  const requiresReload = reload !== '0' || repeating;
  const stored = sys.ammo === null || sys.ammo === undefined ? null : rec(sys.ammo);
  let baseType = stored
    ? normalizeAmmoType(str(stored.baseType)) || null
    : (GROUP_AMMO[str(sys.group)] ?? null);
  const isMagazineType = (): boolean => (AMMO_TYPES[baseType ?? '']?.magazine ?? 0) > 0;
  if (repeating && !isMagazineType()) baseType = 'magazine';

  const byTrait = traits.map((t) => /^capacity-(\d+)$/.exec(t)?.[1]).find(Boolean);
  const loadsMagazine = repeating || isMagazineType();
  const capacity = loadsMagazine
    ? 1
    : byTrait
      ? Number(byTrait)
      : traits.includes('double-barrel')
        ? 2
        : requiresReload
          ? Math.max(1, int(stored?.capacity, 1))
          : null;
  const actions = repeating ? 3 : Number(reload);
  return {
    baseType,
    builtIn: stored?.builtIn === true,
    capacity,
    expend: Math.max(1, int(sys.expend, 1)),
    requiresReload,
    reloadActions: Number.isInteger(actions) && actions > 0 ? actions : 0,
  };
}

/** Whether the ammunition fits the weapon. */
export function isAmmoFor(ammo: ItemDocument, weapon: ItemDocument): boolean {
  const rules = weaponAmmoRules(weapon);
  if (!rules || rules.builtIn || ammo.id === weapon.id) return false;
  if (isWeaponAmmo(ammo)) {
    return rules.baseType !== null && rules.baseType === str(sysOf(ammo).baseItem);
  }
  if (!isAmmoItem(ammo)) return false;
  const own = ammoBaseItem(ammo);
  const ownType = own ? AMMO_TYPES[own] : undefined;
  const wanted = rules.baseType ? AMMO_TYPES[rules.baseType] : undefined;
  const wantedBasic = wanted?.parent ?? rules.baseType;
  const magazine = isMagazineAmmo(ammo);
  if (own === null) {
    // Special ammunition whose base type is not chosen yet; it is fixed once it is loaded
    const { craftableAs: raw } = sysOf(ammo);
    if (!Array.isArray(raw) || magazine) return false;
    const craftableAs = strings(raw);
    return (
      rules.baseType === null ||
      (wanted !== undefined &&
        (craftableAs.length === 0 || (wantedBasic !== null && craftableAs.includes(wantedBasic))))
    );
  }
  return (
    own === rules.baseType ||
    (!magazine && rules.baseType === null) ||
    ((ownType?.parent ?? own) === wantedBasic && (!ownType?.weapon || !wanted?.weapon))
  );
}

export interface AmmoKind {
  readonly slug: string;
  readonly ru: string;
  readonly en: string;
  readonly group: 'ownWeapons' | 'general' | 'weaponSpecific';
}

/**
 * What special ammunition may be made as, the kinds of the weapons at hand first; `null` for
 * ammunition that is of some kind already.
 */
export function ammoKindsOf(
  ammo: ItemDocument,
  items: readonly ItemDocument[],
): readonly AmmoKind[] | null {
  const { craftableAs } = sysOf(ammo);
  if (!isAmmoItem(ammo) || !Array.isArray(craftableAs) || ammoBaseItem(ammo)) return null;
  const allowed = new Set(strings(craftableAs));
  const own = new Set(items.map((it) => weaponAmmoRules(it)?.baseType));
  const kinds = Object.values(AMMO_TYPES)
    .filter(
      (it) =>
        it.magazine === 0 &&
        (allowed.size === 0 || allowed.has(it.slug) || allowed.has(it.parent ?? '')),
    )
    .map(({ slug, ru, en, weapon }): AmmoKind => ({
      slug,
      ru,
      en,
      group: own.has(slug) ? 'ownWeapons' : weapon ? 'weaponSpecific' : 'general',
    }));
  const order = ['ownWeapons', 'general', 'weaponSpecific'];
  return kinds.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}

/** `system.stackGroup` of ammunition: how many pieces weigh as one. */
export function ammoStackOf(item: ItemDocument): { group: string; size: number } | null {
  const base = isAmmoItem(item) ? ammoBaseItem(item) : null;
  const size = AMMO_STACKS[AMMO_TYPES[base ?? '']?.stackGroup ?? ''];
  return base && size ? { group: base, size } : null;
}

/** Items attached to a weapon or a shield, in order. */
export function subitemsOf(weapon: ItemDocument): ItemDocument[] {
  const raw = sysOf(weapon).subitems;
  return Array.isArray(raw)
    ? raw.filter(
        (i): i is ItemDocument => typeof rec(i).id === 'string' && rec(i).system !== undefined,
      )
    : [];
}

const loadedOf = (weapon: ItemDocument): ItemDocument[] =>
  weaponAmmoRules(weapon)?.capacity
    ? subitemsOf(weapon).filter((i) => isAmmoItem(i) || isAmmoFor(i, weapon))
    : [];

const depletedMagazine = (item: ItemDocument): boolean =>
  isMagazineAmmo(item) && usesOf(item).value === 0;

export interface LoadedAmmo {
  readonly item: ItemDocument;
  /** Shots left in a magazine, or loaded pieces. */
  readonly quantity: number;
  readonly max: number;
}

export interface WeaponAmmoState extends WeaponAmmoRules {
  /** What the next attack spends. */
  readonly selected: ItemDocument | null;
  /** Shots available right now. */
  readonly available: number;
  /** Ammunition of the inventory that fits; stowed ammunition is out of reach for a reload. */
  readonly compatible: readonly ItemDocument[];
  readonly loaded: readonly LoadedAmmo[];
  /** Free places for loading. */
  readonly remaining: number;
}

export function weaponAmmoState(
  weapon: ItemDocument,
  items: readonly ItemDocument[],
  /** Both barrels at once take two rounds. */
  doubleBarrel = false,
): WeaponAmmoState | null {
  const own = weaponAmmoRules(weapon);
  if (!own) return null;
  const rules = doubleBarrel ? { ...own, expend: Math.max(2, own.expend) } : own;
  const compatible = items.filter((i) => isAmmoFor(i, weapon));
  const loadedItems = loadedOf(weapon);
  const allDepleted = loadedItems.length > 0 && loadedItems.every(depletedMagazine);
  const count = loadedItems.reduce((sum, i) => sum + quantityOf(i), 0);
  const remaining = allDepleted ? 1 : Math.max(0, (rules.capacity ?? 0) - count);
  const selected = rules.requiresReload
    ? (loadedItems[0] ?? null)
    : (items.find(
        (i) => i.id === sysOf(weapon).selectedAmmoId && (isAmmoItem(i) || isWeaponAmmo(i)),
      ) ?? null);
  const available = !selected
    ? 0
    : usesOf(selected).max > 1
      ? quantityOf(selected) > 0
        ? usesOf(selected).value
        : 0
      : quantityOf(selected);
  return {
    ...rules,
    compatible,
    selected,
    available,
    remaining,
    loaded: loadedItems.map((item) => {
      const uses = usesOf(item);
      return uses.max > 1
        ? { item, quantity: uses.value, max: uses.max }
        : { item, quantity: quantityOf(item), max: remaining + quantityOf(item) };
    }),
  };
}

const replaceIn = (items: readonly ItemDocument[], next: ItemDocument): ItemDocument[] =>
  items.map((i) => (i.id === next.id ? next : i));

/** Puts an item back into the inventory, onto an equal stack when there is one. */
function addToInventory(items: readonly ItemDocument[], item: ItemDocument): ItemDocument[] {
  const loose = withSystem(item, { carryType: 'worn', equipped: false, containerId: null });
  const stack = findStack(items, loose, { anywhere: true });
  if (stack) {
    return replaceIn(items, withSystem(stack, { quantity: quantityOf(stack) + quantityOf(item) }));
  }
  const id = items.some((i) => i.id === item.id) ? generateId() : item.id;
  return [...items, { ...loose, id }];
}

/** Spends the ammunition of one attack. `null` when there is not enough. */
export function consumeWeaponAmmo(
  items: readonly ItemDocument[],
  weaponId: string,
  doubleBarrel = false,
): ItemDocument[] | null {
  const weapon = items.find((i) => i.id === weaponId);
  const state = weapon ? weaponAmmoState(weapon, items, doubleBarrel) : null;
  if (!weapon || !state || state.builtIn) return [...items];
  const ammo = state.selected;
  if (!ammo || state.available < state.expend) return null;

  const attached = state.requiresReload;
  const host = attached ? subitemsOf(weapon) : items;
  const store = (next: readonly ItemDocument[], inventory = items): ItemDocument[] =>
    attached ? replaceIn(inventory, withSystem(weapon, { subitems: next })) : [...next];

  // A weapon that was shot is empty until the next one is loaded; the shot one lies where it hit
  if (isWeaponAmmo(ammo)) {
    return store(
      replaceIn(host, withSystem(ammo, { quantity: Math.max(0, quantityOf(ammo) - 1) })),
    );
  }
  const uses = usesOf(ammo);
  const rawUses = rec(sysOf(ammo).uses);
  if (uses.value > state.expend) {
    return store(
      replaceIn(host, withSystem(ammo, { uses: { ...rawUses, value: uses.value - state.expend } })),
    );
  }
  const magazine = isMagazineAmmo(ammo);
  const left = Math.max(0, quantityOf(ammo) - (uses.max > 1 ? 1 : state.expend));
  // Ammunition that is not a consumable survives the shot
  const autoDestroy = rawUses.autoDestroy !== false && traitsOf(ammo).includes('consumable');
  const rules = sysOf(ammo).rules;
  // An empty stack stays when its rules still have to reach the damage roll
  const preserved =
    (Array.isArray(rules) && rules.length > 0) ||
    (attached && state.loaded.filter((l) => quantityOf(l.item) > 0).length > 1);

  if (autoDestroy && left <= 0 && !preserved) return store(host.filter((i) => i.id !== ammo.id));
  if (attached && !magazine && !autoDestroy) {
    const spent = withSystem(ammo, { quantity: quantityOf(ammo) - left });
    const rest =
      left > 0 || preserved
        ? replaceIn(host, withSystem(ammo, { quantity: left }))
        : host.filter((i) => i.id !== ammo.id);
    return store(rest, addToInventory(items, spent));
  }
  if (attached && magazine) {
    return store(
      replaceIn(host, withSystem(ammo, { quantity: 1, uses: { ...rawUses, value: 0 } })),
    );
  }
  return store(
    replaceIn(host, withSystem(ammo, { quantity: left, uses: { ...rawUses, value: uses.max } })),
  );
}

/** Loads one unit, or as many as fit, from the inventory into the weapon. */
export function loadWeapon(
  items: readonly ItemDocument[],
  weaponId: string,
  ammoId: string,
  all = false,
): ItemDocument[] | null {
  const weapon = items.find((i) => i.id === weaponId);
  const ammo = items.find((i) => i.id === ammoId);
  const state = weapon ? weaponAmmoState(weapon, items) : null;
  if (!weapon || !ammo || !state?.capacity || !isAmmoFor(ammo, weapon)) return null;
  if (sysOf(ammo).carryType === 'stowed' || depletedMagazine(ammo)) return null;
  const amount = all ? Math.min(state.remaining, quantityOf(ammo)) : 1;
  if (state.remaining <= 0 || quantityOf(ammo) < 1 || amount < 1) return null;

  // Used-up ammunition leaves the weapon; magazines that are not destroyed return to the inventory
  const isSpent = (i: ItemDocument): boolean =>
    (isAmmoItem(i) || isAmmoFor(i, weapon)) && (quantityOf(i) === 0 || depletedMagazine(i));
  const current = subitemsOf(weapon);
  let subitems = current.filter((i) => !isSpent(i));
  let inventory = [...items];
  for (const old of current.filter(isSpent)) {
    if (isMagazineAmmo(old) && rec(sysOf(old).uses).autoDestroy === false) {
      // A consumable that is never used up is somebody's endless ammunition: it comes back full
      const { max } = usesOf(old);
      const uses = { ...rec(sysOf(old).uses), value: max };
      inventory = addToInventory(
        inventory,
        traitsOf(old).includes('consumable') ? withSystem(old, { uses }) : old,
      );
    }
  }

  const piece = withSystem(ammo, {
    quantity: amount,
    carryType: 'attached',
    equipped: false,
    containerId: null,
    ...(isAmmoItem(ammo) && !ammoBaseItem(ammo) ? { baseItem: state.baseType ?? 'arrows' } : {}),
  });
  const key = stackKey(piece);
  const same = subitems.find((i) => stackKey(i) === key && !isMagazineAmmo(i));
  subitems = same
    ? replaceIn(subitems, withSystem(same, { quantity: quantityOf(same) + amount }))
    : [
        ...subitems,
        { ...piece, id: subitems.some((i) => i.id === piece.id) ? generateId() : piece.id },
      ];

  const left = quantityOf(ammo) - amount;
  inventory =
    left > 0
      ? replaceIn(
          inventory,
          withSystem(ammo, {
            quantity: left,
            // The magazine begun goes in first
            ...(isMagazineAmmo(ammo)
              ? { uses: { ...rec(sysOf(ammo).uses), value: usesOf(ammo).max } }
              : {}),
          }),
        )
      : inventory.filter((i) => i.id !== ammo.id);
  return replaceIn(inventory, withSystem(weapon, { subitems }));
}

/** Takes loaded ammunition out of the weapon and back into the inventory. */
export function unloadWeapon(
  items: readonly ItemDocument[],
  weaponId: string,
  ammoId: string,
): ItemDocument[] | null {
  const weapon = items.find((i) => i.id === weaponId);
  const loaded = weapon && subitemsOf(weapon).find((i) => i.id === ammoId);
  if (!weapon || !loaded) return null;
  const subitems = subitemsOf(weapon).filter((i) => i.id !== ammoId);
  const inventory = replaceIn(items, withSystem(weapon, { subitems }));
  return quantityOf(loaded) > 0 ? addToInventory(inventory, loaded) : inventory;
}

/** Chooses the loaded ammunition that is fired first; empty stacks are cleared on the way. */
export function selectLoadedAmmo(
  items: readonly ItemDocument[],
  weaponId: string,
  ammoId: string,
): ItemDocument[] | null {
  const weapon = items.find((i) => i.id === weaponId);
  const chosen = weapon && loadedOf(weapon).find((i) => i.id === ammoId);
  if (!weapon || !chosen) return null;
  const rest = subitemsOf(weapon).filter(
    (i) => i.id !== ammoId && !(quantityOf(i) === 0 && (isAmmoItem(i) || isWeaponAmmo(i))),
  );
  return replaceIn(items, withSystem(weapon, { subitems: [chosen, ...rest] }));
}

/** Corrects the loaded amount by hand: shots of a magazine, pieces otherwise. */
export function setLoadedAmount(
  items: readonly ItemDocument[],
  weaponId: string,
  ammoId: string,
  amount: number,
): ItemDocument[] | null {
  const weapon = items.find((i) => i.id === weaponId);
  const state = weapon ? weaponAmmoState(weapon, items) : null;
  const entry = state?.loaded.find((l) => l.item.id === ammoId);
  if (!weapon || !entry || !Number.isFinite(amount)) return null;
  const value = Math.max(0, Math.min(entry.max, Math.trunc(amount)));
  if (value === entry.quantity) return null;
  const next =
    usesOf(entry.item).max > 1
      ? withSystem(entry.item, { uses: { ...rec(sysOf(entry.item).uses), value } })
      : withSystem(entry.item, { quantity: value });
  return replaceIn(items, withSystem(weapon, { subitems: replaceIn(subitemsOf(weapon), next) }));
}

/** Links a stack of the inventory to a weapon without reload; an empty id clears the link. */
export function linkWeaponAmmo(
  items: readonly ItemDocument[],
  weaponId: string,
  ammoId: string,
): ItemDocument[] | null {
  const weapon = items.find((i) => i.id === weaponId);
  if (!weapon) return null;
  const ammo = items.find((i) => i.id === ammoId);
  if (ammoId && !(ammo && isAmmoFor(ammo, weapon))) return null;
  return replaceIn(items, withSystem(weapon, { selectedAmmoId: ammo?.id ?? null }));
}

const isAmmoRule = ({ key, toggleable }: Raw): boolean =>
  !['GrantItem', 'ChoiceSet'].includes(str(key)) && !(key === 'RollOption' && Boolean(toggleable));

/** Rules of the ammunition in use, bound to attacks made with it. */
export function linkedAmmoRules(weapon: ItemDocument, items: readonly ItemDocument[]): Raw[] {
  const ammo = weaponAmmoState(weapon, items)?.selected;
  const rules = ammo && isAmmoItem(ammo) ? sysOf(ammo).rules : null;
  if (!ammo || !Array.isArray(rules)) return [];
  const loaded = `item:ammo:id:${ammo.id}`;
  // Ammunition cannot carry switches, choices and gifts
  if (rules.some((r) => !isAmmoRule(rec(r)))) return [];
  return rules.map((r) => {
    const rule: Raw = { label: ammo.name, ...rec(r) };
    if ('selector' in rule || 'selectors' in rule) {
      rule.predicate = [...(Array.isArray(rule.predicate) ? rule.predicate : []), loaded];
    } else if (rule.key === 'AdjustStrike') {
      rule.definition = [...(Array.isArray(rule.definition) ? rule.definition : []), loaded];
    }
    return rule;
  });
}
