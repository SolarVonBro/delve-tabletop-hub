import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import type { CharacterDerivedData } from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import { isAmmoLike } from '../../hud/items.js';
import { isUnidentifiedItem, publicNameOf, rec, sysOf, text } from '../../hud/shared.js';
import {
  bySort,
  containerOf,
  directContents,
  isPhysicalItem,
  subitemsOf,
} from '../../inventory/index.js';
import { createPf2eItem, type Pf2eItemType } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Sections, search and row data of the inventory tab (`CharacterSheetPF2e#prepareInventory`). */

export type SectionId =
  'weapons' | 'armor' | 'equipment' | 'consumables' | 'ammo' | 'treasure' | 'containers';

interface SectionConfig {
  readonly id: SectionId;
  readonly has: (item: ItemDocument) => boolean;
  /** Type and data of a blank item the section makes. */
  readonly blank: readonly [type: Pf2eItemType, system?: Record<string, unknown>];
  /** Categories of the compendium browser. */
  readonly browse: Readonly<Record<string, readonly string[]>>;
}

const ofType =
  (...types: string[]) =>
  (item: ItemDocument): boolean =>
    types.includes(item.type) && !isAmmoLike(item);

export const SECTIONS: readonly SectionConfig[] = [
  {
    id: 'weapons',
    has: ofType('weapon', 'shield'),
    blank: ['weapon'],
    browse: { categories: ['weapon', 'shield'] },
  },
  { id: 'armor', has: ofType('armor'), blank: ['armor'], browse: { categories: ['armor'] } },
  {
    id: 'equipment',
    has: ofType('equipment'),
    blank: ['equipment'],
    browse: { categories: ['equipment'] },
  },
  {
    id: 'consumables',
    has: ofType('consumable'),
    blank: ['consumable'],
    browse: { categories: ['consumable'] },
  },
  {
    id: 'ammo',
    has: isAmmoLike,
    blank: ['consumable', { category: 'ammo' }],
    browse: { categories: ['consumable'], consumableCategories: ['ammo'] },
  },
  {
    id: 'treasure',
    has: ofType('treasure'),
    blank: ['treasure'],
    browse: { categories: ['treasure'] },
  },
  {
    id: 'containers',
    has: ofType('backpack'),
    blank: ['backpack'],
    browse: { categories: ['backpack'] },
  },
];

export interface InventorySection {
  readonly config: SectionConfig;
  readonly items: readonly ItemDocument[];
}

/** What a player calls the item, and the GM sees behind it. */
export const nameOf = (item: ItemDocument, locale: Pf2eLocale): string =>
  publicNameOf(item, locale);

/** What the inventory takes from the prepared data: a character and an NPC both have it. */
export type GearDerived = Pick<CharacterDerivedData, 'bulk' | 'effectiveSize'>;

/** What every row needs to know of the whole. */
export interface InventoryView {
  readonly actor: ActorDocument;
  readonly derived: GearDerived;
  /** Every section shows prices, not the treasure alone (`showValueAlways`). */
  readonly priced: boolean;
  /** A chest, a shop or a dead creature: nothing there is worn, held or invested. */
  readonly isStore: boolean;
  /** Prices of a merchant are those of one piece, times this; `null` = the worth of the whole stack. */
  readonly markup: number | null;
  /** Items the search has left; `null` = there is no search. */
  readonly shown: ReadonlySet<string> | null;
  readonly contents: (containerId: string) => readonly ItemDocument[];
}

/** Matches with the containers around them and everything in them (`InventorySearch`). */
function searched(
  { items }: ActorDocument,
  query: string,
  isGm: boolean,
  locale: Pf2eLocale,
): ReadonlySet<string> | null {
  const wanted = query.trim().toLocaleLowerCase(locale);
  if (wanted.length < 2) return null;
  const shown = new Set<string>();
  const showInside = (item: ItemDocument): void => {
    if (shown.has(item.id) && item.type === 'backpack') return;
    shown.add(item.id);
    if (item.type === 'backpack') directContents(items, item.id).forEach(showInside);
  };
  const matches = (item: ItemDocument): boolean =>
    [nameOf(item, locale), ...(isGm ? [item.name] : [])].some((name) =>
      name.toLocaleLowerCase(locale).includes(wanted),
    );
  const found = items.filter(
    (it) => isPhysicalItem(it) && (matches(it) || subitemsOf(it).some(matches)),
  );
  found.forEach(showInside);
  for (const item of found) {
    const seen = new Set<string>();
    for (let it = containerOf(items, item); it && !seen.has(it.id); it = containerOf(items, it)) {
      seen.add(it.id);
      shown.add(it.id);
    }
  }
  return shown;
}

export function inventoryView(
  actor: ActorDocument,
  derived: GearDerived,
  query: string,
  { isGm, isLootable }: Pick<SheetContext<ActorDocument>, 'isGm' | 'isLootable'>,
  locale: Pf2eLocale,
): InventoryView {
  const shown = searched(actor, query, isGm, locale);
  const { lootSheetType, merchant } = actor.system;
  const isMerchant = actor.type === 'loot' && lootSheetType === 'Merchant';
  const isShown = (item: ItemDocument): boolean => shown === null || shown.has(item.id);
  return {
    actor,
    derived,
    priced:
      actor.type === 'npc' ||
      actor.type === 'loot' ||
      actor.type === 'party' ||
      actor.type === 'vehicle',
    isStore:
      actor.type === 'loot' ||
      actor.type === 'party' ||
      actor.type === 'vehicle' ||
      isLootable === true,
    markup: isMerchant ? Number(rec(merchant).buyMultiplier ?? 1) : null,
    shown,
    contents: (id) => directContents(actor.items, id).filter(isShown).sort(bySort),
  };
}

export function sectionsOf({ actor, shown }: InventoryView): InventorySection[] {
  const loose = actor.items
    .filter(
      (it) =>
        isPhysicalItem(it) &&
        containerOf(actor.items, it) === null &&
        (shown === null || shown.has(it.id)),
    )
    .sort(bySort);
  return SECTIONS.map((config) => ({ config, items: loose.filter(config.has) }));
}

export function createInSection(
  ctx: SheetContext<ActorDocument>,
  { blank: [type, system = {}] }: SectionConfig,
  name: string,
): void {
  ctx.addEmbeddedItem(createPf2eItem(type, name, system as never) as ItemDocument);
}

export const browseSection = (ctx: SheetContext<ActorDocument>, { browse }: SectionConfig): void =>
  ctx.openCompendium({ tab: 'equipment', filters: browse });

const SIZE_NAMES: Readonly<Record<string, readonly [ru: string, en: string]>> = {
  tiny: ['крошечный', 'Tiny'],
  med: ['средний', 'Medium'],
  lg: ['большой', 'Large'],
  huge: ['огромный', 'Huge'],
  grg: ['исполинский', 'Gargantuan'],
};

/** Size of an item made for a creature of another one; Small and Medium creatures use the same. */
export function otherSize(
  item: ItemDocument,
  actorSize: string | undefined,
  locale: Pf2eLocale,
): string {
  const step = (size: string): string => (!size || size === 'sm' ? 'med' : size);
  const size = step(text(sysOf(item).size));
  if (item.type === 'treasure' || size === step(actorSize ?? '')) return '';
  return SIZE_NAMES[size]?.[locale === 'ru' ? 0 : 1] ?? '';
}

/** `(3/10)` after the name of a wand or of what is used more than once. */
export function usesText(item: ItemDocument): string {
  const { uses, category } = sysOf(item);
  const { value, max } = rec(uses);
  const most = Number(max) || 0;
  if (item.type !== 'consumable' || (most < 2 && !(most === 1 && category === 'wand'))) return '';
  return `(${Number(value ?? most)}/${most})`;
}

export const rarityOf = (item: ItemDocument): string =>
  text(rec(sysOf(item).traits).rarity) || 'common';

/** Runes and the material of an item, as short marks. */
export function runeMarks(item: ItemDocument, locale: Pf2eLocale): string[] {
  const { runes, material } = sysOf(item);
  const { potency, striking, resilient, reinforcing, property } = rec(runes);
  const type = text(rec(material).type);
  return [
    Number(potency) > 0 ? `+${Number(potency)}` : '',
    ...[striking, resilient, reinforcing].map(text),
    ...(Array.isArray(property) ? property.map(String) : []),
    type ? formatTraitLabel(type, locale) : '',
  ].filter(Boolean);
}

/** The viewer may know what the item is. */
export const isKnown = (item: ItemDocument, isGm: boolean): boolean =>
  isGm || !isUnidentifiedItem(item);
