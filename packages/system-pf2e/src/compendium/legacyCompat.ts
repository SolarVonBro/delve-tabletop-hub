import { normalizeAmmoType } from '../inventory/ammoTypes.js';
import type { Pf2eCompendiumEntry, Pf2eEmbeddedItem } from './types.js';

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Legacy treasure categories that have an exact modern counterpart. */
const LEGACY_TREASURE_CATEGORY = new Map<string, string | null>([
  ['other', null],
  ['art', 'art-object'],
]);

/**
 * Legacy consumables stored as ammunition become modern `ammo` items without losing fields.
 *
 * `spellId` and `damage` have no modern `ammo` counterpart, so only empty (`null`/absent) values
 * may be dropped; unsupported variants stay untouched and are rejected by the strict schemas.
 * `craftableAs` is kept as-is for valid lists (including `[]`), and unknown structures are never
 * rewritten into `null` or an empty list.
 */
function normalizeLegacyAmmoSystem(system: Raw): Raw | null {
  if (system.spellId !== null && system.spellId !== undefined) return null;
  if (system.damage !== null && system.damage !== undefined) return null;
  const rawCraftableAs = system.craftableAs;
  let craftableAs: string[] | null;
  if (rawCraftableAs === null || rawCraftableAs === undefined) {
    craftableAs = null;
  } else if (
    Array.isArray(rawCraftableAs) &&
    rawCraftableAs.every((value) => typeof value === 'string' && value !== '')
  ) {
    craftableAs = [...(rawCraftableAs as string[])];
  } else {
    return null;
  }
  const { category: _category, spellId: _spellId, damage: _damage, ...rest } = system;
  const rawBaseItem = rest.baseItem;
  const baseItem =
    typeof rawBaseItem === 'string'
      ? normalizeAmmoType(rawBaseItem) || null
      : rawBaseItem === null || rawBaseItem === undefined
        ? null
        : rawBaseItem;
  return { ...rest, baseItem, craftableAs };
}

/** Only known legacy treasure categories are translated; unknown categories stay untouched. */
function normalizeLegacyTreasureSystem(system: Raw): Raw | null {
  if (typeof system.category !== 'string') return null;
  if (!LEGACY_TREASURE_CATEGORY.has(system.category)) return null;
  return { ...system, category: LEGACY_TREASURE_CATEGORY.get(system.category) ?? null };
}

function normalizeLegacyEmbeddedItem(item: Pf2eEmbeddedItem): Pf2eEmbeddedItem {
  // A compact reference is expanded before instantiation; unresolved compact items are skipped.
  if (item.compact) return item;
  const system = isRecord(item.system) ? item.system : null;
  if (!system) return item;
  if (item.type === 'consumable' && system.category === 'ammo') {
    const next = normalizeLegacyAmmoSystem(system);
    if (next) return { ...item, type: 'ammo', system: next };
    return item;
  }
  if (item.type === 'treasure') {
    const next = normalizeLegacyTreasureSystem(system);
    if (next) return { ...item, system: next };
  }
  return item;
}

/**
 * Pure compatibility layer for compendium entries saved by older Delve/PF2e schemas.
 *
 * Only confirmed legacy formats are converted:
 * - `Item` with `category: "consumable"` and `system.category: "ammo"` -> `ammo` item;
 * - `treasure` with `system.category: "other"` -> `null`;
 * - `treasure` with `system.category: "art"` -> `"art-object"`;
 * - the same legacy formats on expanded embedded items of actors.
 *
 * Modern entries are returned as the very same object. Changed entries are shallow-copied with
 * new system/embedded objects, so neither the stored entry nor a segment cache is mutated.
 */
export function normalizeLegacyCompendiumEntry(entry: Pf2eCompendiumEntry): Pf2eCompendiumEntry {
  let category = entry.category;
  let system: Readonly<Raw> = entry.system;
  let systemChanged = false;

  if (entry.documentType === 'Item') {
    if (category === 'consumable' && isRecord(system) && system.category === 'ammo') {
      const next = normalizeLegacyAmmoSystem(system);
      if (next) {
        category = 'ammo';
        system = next;
        systemChanged = true;
      }
    } else if (category === 'treasure' && isRecord(system)) {
      const next = normalizeLegacyTreasureSystem(system);
      if (next) {
        system = next;
        systemChanged = true;
      }
    }
  }

  let embeddedItems = entry.embeddedItems;
  if (embeddedItems && embeddedItems.length > 0) {
    let embeddedChanged = false;
    const nextItems = embeddedItems.map((item) => {
      const next = normalizeLegacyEmbeddedItem(item);
      if (next !== item) embeddedChanged = true;
      return next;
    });
    if (embeddedChanged) embeddedItems = nextItems;
  }

  if (!systemChanged && embeddedItems === entry.embeddedItems) return entry;
  return {
    ...entry,
    ...(category !== entry.category ? { category } : {}),
    system,
    ...(embeddedItems !== entry.embeddedItems ? { embeddedItems } : {}),
  };
}
