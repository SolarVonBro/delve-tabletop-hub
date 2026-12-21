import {
  ARMOR_CATEGORIES,
  ARMOR_GROUPS,
  CONSUMABLE_CATEGORIES,
  CREATURE_SIZES,
  FEAT_CATEGORIES,
  MAGIC_TRADITIONS,
  SKILL_SLUGS,
  WEAPON_CATEGORIES,
  WEAPON_GROUPS,
  type ArmorCategory,
  type ArmorGroup,
  type ConsumableCategory,
  type CreatureSize,
  type FeatCategory,
  type MagicTradition,
  type SkillSlug,
  type WeaponCategory,
  type WeaponGroup,
} from '../constants/index.js';
import type {
  CompendiumActionCost,
  CompendiumCategory,
  CompendiumSpellArea,
  CompendiumSpellCategory,
  CompendiumSpellDefense,
} from '../compendium/index.js';

export type BrowserTabId =
  | 'actions'
  | 'bestiary'
  | 'equipment'
  | 'feats'
  | 'hazards'
  | 'spells'
  | 'other';

export interface BrowserTabDefinition {
  readonly id: BrowserTabId;
  readonly icon: string;
  readonly labelKey: string;
  readonly categories: readonly CompendiumCategory[];
}

export const BROWSER_TABS: readonly BrowserTabDefinition[] = [
  { id: 'actions', icon: 'zap', labelKey: 'pf2e.browser.tabs.actions', categories: ['action'] },
  { id: 'bestiary', icon: 'skull', labelKey: 'pf2e.browser.tabs.bestiary', categories: ['npc'] },
  {
    id: 'equipment',
    icon: 'backpack',
    labelKey: 'pf2e.browser.tabs.equipment',
    categories: [
      'weapon',
      'armor',
      'shield',
      'consumable',
      'equipment',
      'backpack',
      'treasure',
      'kit',
      'rune',
    ],
  },
  { id: 'feats', icon: 'crown', labelKey: 'pf2e.browser.tabs.feats', categories: ['feat'] },
  {
    id: 'hazards',
    icon: 'triangle-alert',
    labelKey: 'pf2e.browser.tabs.hazards',
    categories: ['hazard'],
  },
  {
    id: 'spells',
    icon: 'sparkles',
    labelKey: 'pf2e.browser.tabs.spells',
    categories: ['spell'],
  },
  {
    id: 'other',
    icon: 'library',
    labelKey: 'pf2e.browser.tabs.other',
    categories: [
      'ancestry',
      'heritage',
      'background',
      'class',
      'deity',
      'effect',
      'condition',
      'affliction',
      'vehicle',
      'familiar',
      'campaignFeature',
    ],
  },
];

export const BROWSER_TAB_MAP: Readonly<Record<BrowserTabId, BrowserTabDefinition>> = Object.fromEntries(
  BROWSER_TABS.map((t) => [t.id, t]),
) as Record<BrowserTabId, BrowserTabDefinition>;

export function tabForCategory(cat: string | undefined): BrowserTabId {
  if (!cat) return 'spells';
  const lower = cat.toLowerCase();
  if (lower in BROWSER_TAB_MAP) return lower as BrowserTabId;
  for (const tab of BROWSER_TABS) {
    if ((tab.categories as readonly string[]).includes(cat)) return tab.id;
  }
  return 'other';
}

export const ACTION_COST_OPTIONS: readonly { value: CompendiumActionCost; ru: string; en: string }[] =
  [
    { value: '1', ru: '1 действ.', en: '1 Act' },
    { value: '2', ru: '2 действ.', en: '2 Act' },
    { value: '3', ru: '3 действ.', en: '3 Act' },
    { value: 'reaction', ru: 'Реакция', en: 'Reaction' },
    { value: 'free', ru: 'Свобод.', en: 'Free' },
    { value: 'passive', ru: 'Пассив.', en: 'Passive' },
  ];

export const SPELL_TIME_OPTIONS: readonly { value: CompendiumActionCost; ru: string; en: string }[] =
  [
    { value: '1', ru: '1 действ.', en: '1 Act' },
    { value: '2', ru: '2 действ.', en: '2 Act' },
    { value: '3', ru: '3 действ.', en: '3 Act' },
    { value: 'reaction', ru: 'Реакция', en: 'Reaction' },
    { value: 'free', ru: 'Свобод.', en: 'Free' },
    { value: 'exploration', ru: '1+ мин', en: '1+ min' },
  ];

export const ACTION_CATEGORY_LABELS: Readonly<Record<string, { ru: string; en: string }>> = {
  offensive: { ru: 'Наступательное', en: 'Offensive' },
  defensive: { ru: 'Защитное', en: 'Defensive' },
  interaction: { ru: 'Взаимодействие', en: 'Interaction' },
  exploration: { ru: 'Исследование', en: 'Exploration' },
  downtime: { ru: 'Простой', en: 'Downtime' },
  familiar: { ru: 'Фамильяр', en: 'Familiar' },
};

export const CREATURE_SIZE_LABELS: Readonly<Record<CreatureSize, { ru: string; en: string }>> = {
  tiny: { ru: 'Крошечный', en: 'Tiny' },
  sm: { ru: 'Маленький', en: 'Small' },
  med: { ru: 'Средний', en: 'Medium' },
  lg: { ru: 'Большой', en: 'Large' },
  huge: { ru: 'Огромный', en: 'Huge' },
  grg: { ru: 'Исполинский', en: 'Gargantuan' },
};

export const BESTIARY_QUICK_TRAITS: readonly string[] = [
  'humanoid',
  'undead',
  'beast',
  'animal',
  'dragon',
  'fiend',
  'fey',
  'construct',
  'elemental',
  'aberration',
  'celestial',
  'giant',
  'ooze',
  'plant',
];

export const FEAT_CLASS_TRAITS: readonly string[] = [
  'alchemist',
  'animist',
  'barbarian',
  'bard',
  'champion',
  'cleric',
  'druid',
  'exemplar',
  'fighter',
  'gunslinger',
  'inventor',
  'investigator',
  'kineticist',
  'magus',
  'monk',
  'oracle',
  'psychic',
  'ranger',
  'rogue',
  'sorcerer',
  'summoner',
  'swashbuckler',
  'thaumaturge',
  'witch',
  'wizard',
];

export const FEAT_ANCESTRY_TRAITS: readonly string[] = [
  'dwarf',
  'elf',
  'gnome',
  'goblin',
  'halfling',
  'human',
  'leshy',
  'orc',
  'catfolk',
  'kobold',
  'tengu',
  'ratfolk',
  'lizardfolk',
  'kitsune',
  'fetchling',
  'automaton',
];

export const WEAPON_CATEGORY_LABELS: Readonly<Record<WeaponCategory, { ru: string; en: string }>> = {
  unarmed: { ru: 'Безоружное', en: 'Unarmed' },
  simple: { ru: 'Простое', en: 'Simple' },
  martial: { ru: 'Воинское', en: 'Martial' },
  advanced: { ru: 'Продвинутое', en: 'Advanced' },
};

export const WEAPON_GROUP_LABELS: Readonly<Record<WeaponGroup, { ru: string; en: string }>> = {
  axe: { ru: 'Топор', en: 'Axe' },
  bomb: { ru: 'Бомба', en: 'Bomb' },
  bow: { ru: 'Лук', en: 'Bow' },
  brawling: { ru: 'Рукопашное', en: 'Brawling' },
  club: { ru: 'Дубина', en: 'Club' },
  crossbow: { ru: 'Арбалет', en: 'Crossbow' },
  dart: { ru: 'Дротик', en: 'Dart' },
  firearm: { ru: 'Огнестрельное', en: 'Firearm' },
  flail: { ru: 'Цеп', en: 'Flail' },
  hammer: { ru: 'Молот', en: 'Hammer' },
  knife: { ru: 'Нож', en: 'Knife' },
  pick: { ru: 'Клевец', en: 'Pick' },
  polearm: { ru: 'Древковое', en: 'Polearm' },
  shield: { ru: 'Щит', en: 'Shield' },
  sling: { ru: 'Праща', en: 'Sling' },
  spear: { ru: 'Копьё', en: 'Spear' },
  sword: { ru: 'Меч', en: 'Sword' },
};

export const ARMOR_CATEGORY_LABELS: Readonly<Record<ArmorCategory, { ru: string; en: string }>> = {
  unarmored: { ru: 'Без доспеха', en: 'Unarmored' },
  light: { ru: 'Лёгкий', en: 'Light' },
  medium: { ru: 'Средний', en: 'Medium' },
  heavy: { ru: 'Тяжёлый', en: 'Heavy' },
};

export const ARMOR_GROUP_LABELS: Readonly<Record<ArmorGroup, { ru: string; en: string }>> = {
  chain: { ru: 'Кольчужная', en: 'Chain' },
  cloth: { ru: 'Тканевая', en: 'Cloth' },
  composite: { ru: 'Композитная', en: 'Composite' },
  leather: { ru: 'Кожаная', en: 'Leather' },
  plate: { ru: 'Латная', en: 'Plate' },
  skeletal: { ru: 'Костяная', en: 'Skeletal' },
  wood: { ru: 'Деревянная', en: 'Wood' },
};

export const CONSUMABLE_CATEGORY_LABELS: Readonly<
  Record<ConsumableCategory, { ru: string; en: string }>
> = {
  ammo: { ru: 'Боеприпасы', en: 'Ammunition' },
  bomb: { ru: 'Бомба', en: 'Bomb' },
  catalyst: { ru: 'Катализатор', en: 'Catalyst' },
  drug: { ru: 'Снадобье', en: 'Drug' },
  elixir: { ru: 'Эликсир', en: 'Elixir' },
  fulu: { ru: 'Фулу', en: 'Fulu' },
  gadget: { ru: 'Гаджет', en: 'Gadget' },
  mutagen: { ru: 'Мутаген', en: 'Mutagen' },
  oil: { ru: 'Масло', en: 'Oil' },
  other: { ru: 'Прочее', en: 'Other' },
  poison: { ru: 'Яд', en: 'Poison' },
  potion: { ru: 'Зелье', en: 'Potion' },
  scroll: { ru: 'Свиток', en: 'Scroll' },
  snare: { ru: 'Силок', en: 'Snare' },
  talisman: { ru: 'Талисман', en: 'Talisman' },
  toolkit: { ru: 'Набор', en: 'Toolkit' },
  wand: { ru: 'Жезл', en: 'Wand' },
};

export const FEAT_CATEGORY_LABELS: Readonly<Record<FeatCategory, { ru: string; en: string }>> = {
  ancestry: { ru: 'Родословная', en: 'Ancestry' },
  ancestryfeature: { ru: 'Особенность родословной', en: 'Ancestry Feature' },
  class: { ru: 'Класс', en: 'Class' },
  classfeature: { ru: 'Особенность класса', en: 'Class Feature' },
  skill: { ru: 'Навык', en: 'Skill' },
  general: { ru: 'Общая', en: 'General' },
  archetype: { ru: 'Архетип', en: 'Archetype' },
  mythic: { ru: 'Мифическая', en: 'Mythic' },
  bonus: { ru: 'Бонусная', en: 'Bonus' },
  calling: { ru: 'Призвание', en: 'Calling' },
  cursebound: { ru: 'Проклятие', en: 'Cursebound' },
};

export const SPELL_CATEGORY_LABELS: Readonly<
  Record<CompendiumSpellCategory, { ru: string; en: string }>
> = {
  spell: { ru: 'Обычное', en: 'Spell' },
  cantrip: { ru: 'Заговор', en: 'Cantrip' },
  focus: { ru: 'Фокус', en: 'Focus' },
  ritual: { ru: 'Ритуал', en: 'Ritual' },
};

export const SPELL_DEFENSE_LABELS: Readonly<
  Record<Exclude<CompendiumSpellDefense, 'none'>, { ru: string; en: string }>
> = {
  ac: { ru: 'КБ (Атака)', en: 'AC (Attack)' },
  fortitude: { ru: 'Стойкость', en: 'Fortitude' },
  reflex: { ru: 'Реакция', en: 'Reflex' },
  will: { ru: 'Воля', en: 'Will' },
};

export const SPELL_AREA_LABELS: Readonly<Record<CompendiumSpellArea, { ru: string; en: string }>> =
  {
    burst: { ru: 'Взрыв', en: 'Burst' },
    cone: { ru: 'Конус', en: 'Cone' },
    emanation: { ru: 'Эманация', en: 'Emanation' },
    line: { ru: 'Линия', en: 'Line' },
    square: { ru: 'Квадрат', en: 'Square' },
  };

export const SKILL_LABELS_SIMPLE: Readonly<Record<SkillSlug, { ru: string; en: string }>> = {
  acrobatics: { ru: 'Акробатика', en: 'Acrobatics' },
  arcana: { ru: 'Аркана', en: 'Arcana' },
  athletics: { ru: 'Атлетика', en: 'Athletics' },
  crafting: { ru: 'Ремесло', en: 'Crafting' },
  deception: { ru: 'Обман', en: 'Deception' },
  diplomacy: { ru: 'Дипломатия', en: 'Diplomacy' },
  intimidation: { ru: 'Запугивание', en: 'Intimidation' },
  medicine: { ru: 'Медицина', en: 'Medicine' },
  nature: { ru: 'Природа', en: 'Nature' },
  occultism: { ru: 'Оккультизм', en: 'Occultism' },
  performance: { ru: 'Выступление', en: 'Performance' },
  religion: { ru: 'Религия', en: 'Religion' },
  society: { ru: 'Общество', en: 'Society' },
  stealth: { ru: 'Скрытность', en: 'Stealth' },
  survival: { ru: 'Выживание', en: 'Survival' },
  thievery: { ru: 'Воровство', en: 'Thievery' },
};

export const TRADITION_LIST: readonly MagicTradition[] = MAGIC_TRADITIONS;
export const SIZE_LIST: readonly CreatureSize[] = CREATURE_SIZES;
export const WEAPON_CATEGORY_LIST: readonly WeaponCategory[] = WEAPON_CATEGORIES;
export const WEAPON_GROUP_LIST: readonly WeaponGroup[] = WEAPON_GROUPS;
export const ARMOR_CATEGORY_LIST: readonly ArmorCategory[] = ARMOR_CATEGORIES;
export const ARMOR_GROUP_LIST: readonly ArmorGroup[] = ARMOR_GROUPS;
export const CONSUMABLE_CATEGORY_LIST: readonly ConsumableCategory[] = CONSUMABLE_CATEGORIES;
export const FEAT_CATEGORY_LIST: readonly FeatCategory[] = FEAT_CATEGORIES;
export const SKILL_LIST: readonly SkillSlug[] = SKILL_SLUGS;

export function formatPriceCompact(priceCp: number | undefined, locale: 'ru' | 'en'): string {
  if (!priceCp || priceCp <= 0) return '';
  if (priceCp >= 100) {
    const gp = priceCp / 100;
    const text = Number.isInteger(gp) ? String(gp) : gp.toFixed(1).replace(/\.0$/, '');
    return `${text} ${locale === 'ru' ? 'зм' : 'gp'}`;
  }
  if (priceCp >= 10) {
    const sp = priceCp / 10;
    const text = Number.isInteger(sp) ? String(sp) : sp.toFixed(1).replace(/\.0$/, '');
    return `${text} ${locale === 'ru' ? 'см' : 'sp'}`;
  }
  return `${priceCp} ${locale === 'ru' ? 'мм' : 'cp'}`;
}

export function formatActionBadge(
  cost: CompendiumActionCost | undefined,
  locale: 'ru' | 'en',
): string {
  if (!cost) return '';
  if (cost === '1') return '1A';
  if (cost === '2') return '2A';
  if (cost === '3') return '3A';
  if (cost === 'reaction') return locale === 'ru' ? 'Р' : 'R';
  if (cost === 'free') return locale === 'ru' ? 'С' : 'F';
  if (cost === 'exploration') return locale === 'ru' ? '1+м' : '1+m';
  return '';
}
