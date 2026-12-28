import type { ItemDocument } from '@delve/shared';
import { WEAPON_GROUP_LABELS, type WeaponGroup } from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';

/**
 * Physical item mystification & identification (`PhysicalItemPF2e#getMystifiedData`,
 * `generateUnidentifiedName`, `getUnidentifiedPlaceholderImage` of `foundryvtt/pf2e`).
 */

export type IdentificationStatus = 'identified' | 'unidentified';
export type IdentificationLocale = 'ru' | 'en';

export interface UnidentifiedData {
  readonly name: string;
  readonly img: string;
  readonly description: string;
}

export interface IdentificationState {
  readonly status: IdentificationStatus;
  readonly unidentified: UnidentifiedData;
}

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

function itemTraits(item: ItemDocument): Set<string> {
  const raw = rec(item.system).traits;
  const list = Array.isArray(raw) ? raw : rec(raw).value;
  return new Set(Array.isArray(list) ? list.map((t) => String(t).toLowerCase()) : []);
}

/** Reads canonical `identification` state while honoring legacy `identified` / `unidentified` flags. */
export function readIdentification(item: ItemDocument): IdentificationState {
  const sys = rec(item.system);
  const rawId = rec(sys.identification);
  const rawUnid = rec(rawId.unidentified);
  const rawDesc = str(rawUnid.description) || str(rec(rec(rawUnid.data).description).value);

  const status: IdentificationStatus =
    rawId.status === 'unidentified' || sys.unidentified === true || sys.identified === false
      ? 'unidentified'
      : 'identified';

  return {
    status,
    unidentified: {
      name: str(rawUnid.name),
      img: str(rawUnid.img),
      description: rawDesc,
    },
  };
}

/** True when the item is mystified (unidentified) under any storage format. */
export function isItemUnidentified(item: ItemDocument): boolean {
  return readIdentification(item).status === 'unidentified';
}

/** Canonical Foundry placeholder artwork (`getUnidentifiedPlaceholderImage` in `item/identification.ts`). */
export function getDefaultUnidentifiedImg(item: ItemDocument): string {
  const sys = rec(item.system);
  const traits = itemTraits(item);
  const iconName = ((): string => {
    if (item.type === 'weapon') {
      if (traits.has('bomb')) return 'alchemical_bomb';
      if (traits.has('staff')) return 'staves';
      if (traits.has('artifact')) return 'artifact';
      return 'weapon';
    }
    if (item.type === 'armor') return 'armor';
    if (item.type === 'shield') return 'shields';
    if (item.type === 'ammo') return 'ammunition';
    if (item.type === 'consumable') {
      switch (str(sys.category)) {
        case 'oil':
          return 'oils';
        case 'scroll':
          return 'infernal-contracts';
        case 'talisman':
          return 'talisman';
        case 'elixir':
        case 'mutagen':
          return 'alchemical_elixir';
        case 'poison':
          return 'alchemical_poison';
        case 'toolkit':
          return 'alchemical_tool';
        case 'wand':
          return 'wands';
        case 'potion':
          return 'potions';
        case 'drug':
          return 'drugs';
        default:
          return traits.has('drug') ? 'drugs' : 'other-consumables';
      }
    }
    if (item.type === 'equipment' && traits.has('precious')) return 'material-chunk';
    return 'adventuring_gear';
  })();

  return resolvePf2eIcon(`unidentified_item_icons/${iconName}.webp`, item.type);
}

const ARMOR_GROUP_NOUNS: Readonly<Record<string, { ru: string; en: string }>> = {
  ceramic: { ru: 'керамическая броня', en: 'Ceramic' },
  chain: { ru: 'кольчуга', en: 'Chain' },
  cloth: { ru: 'тканевая броня', en: 'Cloth' },
  composite: { ru: 'композитная броня', en: 'Composite' },
  leather: { ru: 'кожаная броня', en: 'Leather' },
  plate: { ru: 'латы', en: 'Plate' },
  skeletal: { ru: 'костяная броня', en: 'Skeletal' },
  wood: { ru: 'деревянная броня', en: 'Wood' },
};

const CONSUMABLE_NOUNS: Readonly<Record<string, { ru: string; en: string }>> = {
  catalyst: { ru: 'катализатор', en: 'Catalyst' },
  drug: { ru: 'наркотик', en: 'Drug' },
  elixir: { ru: 'эликсир', en: 'Elixir' },
  fulu: { ru: 'фулу', en: 'Fulu' },
  gadget: { ru: 'устройство', en: 'Gadget' },
  mutagen: { ru: 'мутаген', en: 'Mutagen' },
  oil: { ru: 'масло', en: 'Oil' },
  other: { ru: 'расходник', en: 'Consumable' },
  poison: { ru: 'яд', en: 'Poison' },
  potion: { ru: 'зелье', en: 'Potion' },
  scroll: { ru: 'свиток', en: 'Scroll' },
  snare: { ru: 'ловушка', en: 'Snare' },
  talisman: { ru: 'талисман', en: 'Talisman' },
  toolkit: { ru: 'набор инструментов', en: 'Toolkit' },
  wand: { ru: 'жезл', en: 'Wand' },
};

const ITEM_TYPE_NOUNS: Readonly<Record<string, { ru: string; en: string }>> = {
  weapon: { ru: 'оружие', en: 'Weapon' },
  armor: { ru: 'броня', en: 'Armor' },
  shield: { ru: 'щит', en: 'Shield' },
  equipment: { ru: 'предмет', en: 'Item' },
  consumable: { ru: 'расходник', en: 'Consumable' },
  ammo: { ru: 'боеприпас', en: 'Ammunition' },
  backpack: { ru: 'контейнер', en: 'Container' },
  treasure: { ru: 'сокровище', en: 'Treasure' },
  book: { ru: 'книга', en: 'Book' },
};

function formatSlugTitle(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join(' ');
}

/**
 * Generates the Foundry-standard default unidentified name (`Unusual Sword`, `Unusual Potion`,
 * `Необычный предмет (Меч)` / `Необычное снаряжение`).
 */
export function getDefaultUnidentifiedName(
  item: ItemDocument,
  locale: IdentificationLocale,
  options?: { readonly typeOnly?: boolean },
): string {
  const sys = rec(item.system);
  const noun = ((): string => {
    if (item.type === 'weapon') {
      const group = str(sys.group) as WeaponGroup;
      if (group && group in WEAPON_GROUP_LABELS) return WEAPON_GROUP_LABELS[group][locale];
      if (locale === 'en' && str(sys.baseItem)) return formatSlugTitle(str(sys.baseItem));
      return ITEM_TYPE_NOUNS.weapon![locale];
    }
    if (item.type === 'armor') {
      const group = str(sys.group);
      if (group && group in ARMOR_GROUP_NOUNS) return ARMOR_GROUP_NOUNS[group]![locale];
      if (locale === 'en' && str(sys.baseItem)) return formatSlugTitle(str(sys.baseItem));
      return ITEM_TYPE_NOUNS.armor![locale];
    }
    if (item.type === 'consumable') {
      const cat = str(sys.category);
      if (cat && cat in CONSUMABLE_NOUNS) return CONSUMABLE_NOUNS[cat]![locale];
      return ITEM_TYPE_NOUNS.consumable![locale];
    }
    return ITEM_TYPE_NOUNS[item.type]?.[locale] ?? (locale === 'ru' ? 'предмет' : 'Item');
  })();

  if (options?.typeOnly) return noun;
  return locale === 'ru' ? `Необычный предмет (${noun.toLowerCase()})` : `Unusual ${noun}`;
}

export function getDefaultUnidentifiedDescription(
  item: ItemDocument,
  locale: IdentificationLocale,
): string {
  const noun = getDefaultUnidentifiedName(item, locale, { typeOnly: true }).toLowerCase();
  return locale === 'ru'
    ? `<p>Природа этого предмета (${noun}) неясна.</p>`
    : `<p>The nature of this ${noun} is unclear.</p>`;
}

/** Resolved mystified display data (custom overrides falling back to Foundry defaults). */
export function getMystifiedDisplay(
  item: ItemDocument,
  locale: IdentificationLocale,
): UnidentifiedData {
  const state = readIdentification(item);
  const custom = state.unidentified;
  return {
    name: custom.name.trim() || getDefaultUnidentifiedName(item, locale),
    img: custom.img.trim()
      ? resolvePf2eIcon(custom.img.trim(), item.type)
      : getDefaultUnidentifiedImg(item),
    description: custom.description.trim() || getDefaultUnidentifiedDescription(item, locale),
  };
}

/** The description of an unknown item as plain text: a player reads it in place of the sheet. */
export const mystifiedText = (item: ItemDocument, locale: IdentificationLocale): string =>
  getMystifiedDisplay(item, locale)
    .description.replace(/<[^>]*>|&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Produces a complete, mutually-consistent system patch updating `identified`, `unidentified`,
 * and canonical `identification` together so toggling from any UI never drifts.
 */
export function setIdentificationPatch(
  item: ItemDocument,
  status: IdentificationStatus,
  custom?: Partial<UnidentifiedData>,
): Record<string, unknown> {
  const prev = readIdentification(item);
  const nextUnidentified: UnidentifiedData = {
    name: custom?.name !== undefined ? custom.name : prev.unidentified.name,
    img: custom?.img !== undefined ? custom.img : prev.unidentified.img,
    description:
      custom?.description !== undefined ? custom.description : prev.unidentified.description,
  };
  return {
    identified: status === 'identified',
    unidentified: status === 'unidentified',
    identification: {
      status,
      unidentified: nextUnidentified,
    },
  };
}
