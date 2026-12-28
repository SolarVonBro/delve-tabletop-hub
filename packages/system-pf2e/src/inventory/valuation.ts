import type { ItemDocument } from '@delve/shared';
import {
  BASE_ARMORS,
  BASE_SHIELDS,
  BASE_WEAPONS,
  type ChoiceList,
  type Rarity,
} from '../constants/index.js';
import { ARMOR_PROPERTY_RUNES } from './armorPropertyRunes.js';
import { parseBulkToLightUnits, type BulkValue } from './bulk.js';
import { coinsToCopper, copperToCoins, normalizeCoins, type Coins } from './coins.js';
import { getMaterialSpec, materialValuation } from './materials.js';
import {
  propertyRuneSlots,
  REINFORCING_RUNE_TABLE,
  RESILIENT_RUNE_SPECS,
  runeValuations,
  STRIKING_RUNE_SPECS,
} from './runes.js';
import { WEAPON_PROPERTY_RUNES } from './weaponPropertyRunes.js';

/**
 * Level, rarity, price and name of an item as its runes, its precious material, its size and its state
 * make them (`item/physical/helpers.ts` of `foundryvtt/pf2e`). A document keeps what the item is without
 * them.
 */

type Raw = Record<string, unknown>;
type Locale = 'ru' | 'en';

const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const sysOf = (item: ItemDocument): Raw => rec(item.system);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** What preparation changes in an item; `derived.source` of a prepared item keeps the stored values. */
export interface ItemSource {
  readonly name: string;
  readonly level: unknown;
  readonly price: unknown;
  readonly traits: unknown;
  /** Of feats: their traits decide about them, too. */
  readonly category?: unknown;
  readonly onlyLevel1?: unknown;
  readonly maxTakable?: unknown;
}

/** The item as it is stored: a prepared one without what preparation added. */
export function storedItem(item: ItemDocument): ItemDocument {
  const { derived, ...system } = sysOf(item);
  if (derived === undefined) return item;
  const source = rec(derived).source as ItemSource | undefined;
  if (!source) return { ...item, system };
  const { name, ...own } = source;
  return { ...item, name, system: { ...system, ...own } };
}

const RUNIC: ReadonlySet<string> = new Set(['weapon', 'armor', 'shield']);
const RARITY_ORDER: readonly string[] = ['common', 'uncommon', 'rare', 'unique'];
const MAGICAL: ReadonlySet<string> = new Set(['magical', 'arcane', 'divine', 'occult', 'primal']);
const SIZE_SCALE: Readonly<Record<string, number>> = { lg: 2, huge: 4, grg: 8 };

export interface ItemValuation {
  readonly level: number;
  readonly rarity: Rarity;
  readonly price: Coins;
}

/** `computeLevelRarityPrice` */
export function valuationOf(anyItem: ItemDocument): ItemValuation {
  const item = storedItem(anyItem);
  const system = sysOf(item);
  const traits = rec(system.traits);
  const own = strings(traits.value);
  const level = Number(system.level) || 0;
  const rarity = (text(traits.rarity) || 'common') as Rarity;
  const price = rec(system.price);
  const stored = normalizeCoins(rec(price.value) as Partial<Coins>);
  if (item.type === 'treasure') return { level, rarity, price: stored };

  const isRunic = RUNIC.has(item.type);
  const { type, grade } = rec(system.material);
  const material = materialValuation(
    item.type,
    text(system.baseItem),
    type as string | null,
    grade as string | null,
  );
  const runes = isRunic ? runeValuations(item.type, system) : [];
  const isSpecific = system.specific === true;
  const isMagical = own.some((trait) => MAGICAL.has(trait)) || runes.length > 0;

  let copper = system.temporary === true || own.includes('infused') ? 0 : coinsToCopper(stored);
  if (!isSpecific && (runes.length > 0 || material)) {
    const bulk = Math.floor(parseBulkToLightUnits(system.bulk as BulkValue | null) / 10);
    // An armor is one step heavier in the hands; the price of a shield does not depend on its Bulk
    const steps = item.type === 'shield' ? 0 : item.type === 'armor' ? bulk + 1 : Math.max(bulk, 1);
    const ofMaterial = (material?.price ?? 0) * (1 + steps / 10);
    const reinforcing =
      item.type === 'shield'
        ? (REINFORCING_RUNE_TABLE[
            rec(system.runes).reinforcing as keyof typeof REINFORCING_RUNE_TABLE
          ]?.price ?? 0)
        : 0;
    const ofRunes = runes.reduce((sum, value) => sum + value.price, 0) - reinforcing;
    // The price of runes and materials covers the item itself
    if (ofRunes + ofMaterial > 0) copper = Math.round((ofRunes + ofMaterial) * 100);
    copper += reinforcing * 100;
  }
  const isShoddy = [...strings(traits.otherTags), ...strings(system.otherTags)].includes('shoddy');
  if (isShoddy) copper = Math.floor(copper / 2);
  if (price.sizeSensitive !== false && !isMagical) copper *= SIZE_SCALE[text(system.size)] ?? 1;

  const isChanged = copper !== coinsToCopper(stored);
  const total = isChanged ? copperToCoins(copper) : stored;
  if (isSpecific || (!isMagical && !material)) return { level, rarity, price: total };
  const parts = [...runes, ...(material ? [material] : [])];
  return {
    level: Math.max(level, ...parts.map((part) => part.level)),
    rarity: parts.reduce<Rarity>(
      (most, part) =>
        RARITY_ORDER.indexOf(part.rarity) > RARITY_ORDER.indexOf(most) ? part.rarity : most,
      rarity,
    ),
    price: total,
  };
}

/** What so many pieces cost (`Coins.fromPrice`): a price may be that of several at once. */
export function priceInCopper(item: ItemDocument, quantity: number): number {
  const per = Math.max(1, Number(rec(sysOf(item).price).per) || 1);
  // 2.8 comes out of the multiplication as 2.7999
  return Math.floor(Number(((coinsToCopper(valuationOf(item).price) * quantity) / per).toFixed(4)));
}

/**
 * The value of a stack with everything attached to it (`assetValue`); the price of a specific item
 * covers its attachments already.
 */
export function assetValue(item: ItemDocument, quantity?: number): number {
  const system = sysOf(item);
  const count = quantity ?? Math.max(0, Math.trunc(Number(system.quantity ?? 1)) || 0);
  const own = priceInCopper(item, count);
  if (system.specific === true || !Array.isArray(system.subitems)) return own;
  return (system.subitems as ItemDocument[]).reduce((sum, sub) => sum + assetValue(sub), own);
}

const labelsOf = (
  list: ChoiceList,
): ReadonlyMap<string, { readonly ru: string; readonly en: string }> =>
  new Map(list.map((entry) => [entry.value, entry]));
const SHIELD_LABELS = labelsOf(BASE_SHIELDS);
const BASE_LABELS: Readonly<Record<string, ReturnType<typeof labelsOf>>> = {
  weapon: new Map([...labelsOf(BASE_WEAPONS), ...SHIELD_LABELS]),
  armor: labelsOf(BASE_ARMORS),
  shield: SHIELD_LABELS,
};
/** Their base names a material already. */
const PLAIN_BASES: ReadonlySet<string> = new Set(['hide-armor', 'steel-shield', 'wooden-shield']);
const TYPE_NAMES: Readonly<Record<string, { readonly ru: string; readonly en: string }>> = {
  armor: { ru: 'Броня', en: 'Armor' },
  shield: { ru: 'Щит', en: 'Shield' },
};

/** The name of the base item in one of the languages, or `null` for an item without one. */
export const baseItemLabel = (
  type: string,
  baseItem: string | null | undefined,
  locale: Locale,
): string | null => BASE_LABELS[type]?.get(baseItem ?? '')?.[locale] ?? null;

const isSameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase().replaceAll('ё', 'е') === b.trim().toLowerCase().replaceAll('ё', 'е');

/**
 * "+1 Striking Flaming Longsword": the name of an item that is still called like its base item
 * (`generateItemName`). An item with a name of its own keeps it.
 */
export function generatedName(
  anyItem: ItemDocument,
  /** With Automatic Bonus Progression there are no fundamental runes. */
  automaticPotency: number | null = null,
): string {
  const item = storedItem(anyItem);
  const system = sysOf(item);
  if (!RUNIC.has(item.type) || system.specific === true) return item.name;
  const baseItem = text(system.baseItem);
  const locale = (['ru', 'en'] as const).find((lang) => {
    const label = baseItemLabel(item.type, baseItem, lang);
    return label !== null && isSameName(label, item.name);
  });
  if (!locale) return item.name;

  const runes = rec(system.runes);
  const material = getMaterialSpec(rec(system.material).type as string | null);
  const hasFundamental =
    automaticPotency === null && !strings(rec(system.traits).value).includes('consumable');
  const potency = hasFundamental ? Number(runes.potency) || 0 : 0;
  const second =
    STRIKING_RUNE_SPECS[runes.striking as keyof typeof STRIKING_RUNE_SPECS] ??
    RESILIENT_RUNE_SPECS[runes.resilient as keyof typeof RESILIENT_RUNE_SPECS];
  const catalog = item.type === 'armor' ? ARMOR_PROPERTY_RUNES : WEAPON_PROPERTY_RUNES;
  const property = strings(runes.property)
    .slice(0, propertyRuneSlots(automaticPotency ?? potency, material?.slug))
    .slice(0, 4);
  const parts = [
    potency > 0 ? `+${potency}` : '',
    REINFORCING_RUNE_TABLE[runes.reinforcing as keyof typeof REINFORCING_RUNE_TABLE]?.[locale],
    hasFundamental ? second?.[locale] : '',
    ...property.map((slug) => catalog[slug]?.[locale]),
    material?.[locale],
  ].filter(Boolean);
  if (parts.length === 0) return item.name;
  const base = material && PLAIN_BASES.has(baseItem) ? TYPE_NAMES[item.type]?.[locale] : null;
  return [...parts, base ?? item.name].join(' ');
}
