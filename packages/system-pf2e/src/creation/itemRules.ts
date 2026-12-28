import type { ItemDocument } from '@delve/shared';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { itemSlugOf } from '../effects/index.js';
import { PHYSICAL_ITEM_TYPES } from '../constants/index.js';
import { storedItem } from '../inventory/index.js';

export type Raw = Record<string, unknown>;
export type Locale = 'ru' | 'en';

export const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const rec = (value: unknown): Raw => (isRecord(value) ? value : {});
export const str = (value: unknown): string => (typeof value === 'string' ? value : '');
export const pf2eFlags = (item: ItemDocument): Raw => rec(rec(item.flags).pf2e);

export const rulesOf = (item: ItemDocument): Raw[] => {
  const { rules } = rec(item.system);
  return Array.isArray(rules) ? rules.filter(isRecord) : [];
};

export const withSystem = (item: ItemDocument, system: Raw): ItemDocument =>
  ({ ...item, system: { ...item.system, ...system } }) as ItemDocument;

export const withPf2eFlags = (item: ItemDocument, flags: Raw): ItemDocument =>
  ({ ...item, flags: { ...item.flags, pf2e: { ...pf2eFlags(item), ...flags } } }) as ItemDocument;

/** A character has one of each: a new one takes the place of the old. */
export const SINGULAR_TYPES: ReadonlySet<string> = new Set([
  'ancestry',
  'background',
  'class',
  'deity',
  'heritage',
]);

const PHYSICAL = [...PHYSICAL_ITEM_TYPES, 'kit'];
const CREATURE = ['condition', 'effect', 'affliction'];

/** `allowedItemTypes` of the actor classes of `foundryvtt/pf2e`. */
const ALLOWED_TYPES: Readonly<Record<string, readonly string[]>> = {
  character: [
    ...CREATURE,
    ...PHYSICAL,
    ...SINGULAR_TYPES,
    'feat',
    'spellcastingEntry',
    'spell',
    'action',
    'lore',
  ],
  npc: [...CREATURE, ...PHYSICAL, 'spellcastingEntry', 'spell', 'action', 'melee', 'lore'],
  hazard: ['condition', 'effect', 'action', 'melee'],
  loot: PHYSICAL,
  vehicle: ['condition', 'effect', 'action', ...PHYSICAL],
  familiar: [...CREATURE, 'action'],
  party: [...PHYSICAL, 'campaignFeature'],
};

export const canHoldItem = (actorType: string, itemType: string): boolean =>
  ALLOWED_TYPES[actorType]?.includes(itemType) ?? true;

export const ITEM_TYPE_NAMES: Readonly<Record<string, Readonly<Record<Locale, string>>>> = {
  action: { ru: 'Действие', en: 'Action' },
  affliction: { ru: 'Недуг', en: 'Affliction' },
  ancestry: { ru: 'Родословная', en: 'Ancestry' },
  ammo: { ru: 'Боеприпасы', en: 'Ammunition' },
  armor: { ru: 'Доспех', en: 'Armor' },
  background: { ru: 'Предыстория', en: 'Background' },
  backpack: { ru: 'Контейнер', en: 'Container' },
  book: { ru: 'Книга', en: 'Book' },
  campaignFeature: { ru: 'Особенность кампании', en: 'Campaign feature' },
  class: { ru: 'Класс', en: 'Class' },
  condition: { ru: 'Состояние', en: 'Condition' },
  consumable: { ru: 'Расходник', en: 'Consumable' },
  deity: { ru: 'Божество', en: 'Deity' },
  effect: { ru: 'Эффект', en: 'Effect' },
  equipment: { ru: 'Снаряжение', en: 'Equipment' },
  feat: { ru: 'Черта', en: 'Feat' },
  heritage: { ru: 'Наследие', en: 'Heritage' },
  kit: { ru: 'Набор', en: 'Kit' },
  lore: { ru: 'Знание', en: 'Lore' },
  melee: { ru: 'Атака НИП', en: 'NPC attack' },
  shield: { ru: 'Щит', en: 'Shield' },
  spell: { ru: 'Заклинание', en: 'Spell' },
  spellcastingEntry: { ru: 'Раздел заклинаний', en: 'Spellcasting entry' },
  treasure: { ru: 'Сокровище', en: 'Treasure' },
  weapon: { ru: 'Оружие', en: 'Weapon' },
};

/** The entry an item document stands for: effects are built from entries. */
export function entryFromItem(anyItem: ItemDocument, id: string): Pf2eCompendiumEntry {
  const item = storedItem(anyItem);
  const { rules: __, traits, slug: ___, ...system } = rec(item.system);
  const { value, rarity } = rec(traits);
  const description = str(system.description);
  return {
    id,
    documentType: 'Item',
    category: item.type,
    slug: itemSlugOf(item),
    nameEn: item.name,
    nameRu: item.name,
    descEn: str(system.descriptionEn) || description,
    descRu: description,
    traits: Array.isArray(value) ? value.map(String) : [],
    rarity: str(rarity) || 'common',
    level: Number(system.level) || 0,
    source: str(system.source),
    img: item.img,
    rules: rulesOf(item),
    system: { ...system, traits },
  } as unknown as Pf2eCompendiumEntry;
}

interface Change {
  readonly mode: string;
  readonly property: string;
  readonly value: unknown;
}

const number = (value: unknown): number | null => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

function changed(current: unknown, { mode, value }: Change): unknown {
  const amount = number(value);
  const before = number(current) ?? 0;
  if (amount === null) return value;
  switch (mode) {
    case 'add':
      return before + amount;
    case 'subtract':
      return before - amount;
    case 'multiply':
      return Math.trunc(before * amount);
    case 'upgrade':
      return Math.max(before, amount);
    case 'downgrade':
      return Math.min(before, amount);
    default:
      return amount;
  }
}

/** One of `alterations` of a GrantItem, applied to the item it gives. */
export function alterItem(item: ItemDocument, change: Change): ItemDocument {
  const system = rec(item.system);
  const traits = rec(system.traits);
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
  const edited = (value: unknown): string[] =>
    change.mode === 'add'
      ? [...new Set([...list(value), String(change.value)])]
      : change.mode === 'subtract' || change.mode === 'remove'
        ? list(value).filter((v) => v !== String(change.value))
        : list(change.value);

  switch (change.property) {
    case 'badge-value': {
      const key = item.type === 'condition' ? 'value' : 'badge';
      const badge = rec(system[key]);
      const value = changed(badge.value, change);
      if (number(value) === null) return item;
      return withSystem(item, {
        [key]: item.type === 'condition' ? { isValued: true, value } : { ...badge, value },
      });
    }
    case 'persistent-damage':
      return withSystem(item, {
        persistent: { ...rec(system.persistent), ...rec(change.value) },
      });
    case 'other-tags':
      return withSystem(item, { traits: { ...traits, otherTags: edited(traits.otherTags) } });
    case 'traits':
      return withSystem(item, { traits: { ...traits, value: edited(traits.value) } });
    case 'rarity':
      return withSystem(item, { traits: { ...traits, rarity: String(change.value) } });
    case 'level':
      return withSystem(item, { level: changed(system.level, change) });
    case 'frequency-max':
    case 'frequency-per': {
      const frequency = { value: 1, max: 1, per: 'day', ...rec(system.frequency) };
      if (change.property === 'frequency-per') {
        return withSystem(item, { frequency: { ...frequency, per: String(change.value) } });
      }
      const max = Number(changed(frequency.max, change)) || 1;
      return withSystem(item, { frequency: { ...frequency, max, value: max } });
    }
    default:
      return item;
  }
}
