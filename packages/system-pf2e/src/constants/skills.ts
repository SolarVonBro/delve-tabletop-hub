import type { AttributeSlug, BilingualLabel } from './attributes.js';

/**
 * All 16 official Pathfinder 2e Remaster core skills with exact key attributes,
 * armor check penalty flags, and RU + EN labels.
 */
export const SKILL_SLUGS = [
  'acrobatics',
  'arcana',
  'athletics',
  'crafting',
  'deception',
  'diplomacy',
  'intimidation',
  'medicine',
  'nature',
  'occultism',
  'performance',
  'religion',
  'society',
  'stealth',
  'survival',
  'thievery',
] as const;
export type SkillSlug = (typeof SKILL_SLUGS)[number];

export interface SkillDefinition extends BilingualLabel {
  readonly slug: SkillSlug;
  readonly attribute: AttributeSlug;
  readonly armorCheckPenalty: boolean;
}

export const SKILL_DEFINITIONS: Record<SkillSlug, SkillDefinition> = {
  acrobatics: {
    slug: 'acrobatics',
    attribute: 'dex',
    armorCheckPenalty: true,
    ru: 'Акробатика',
    en: 'Acrobatics',
  },
  arcana: {
    slug: 'arcana',
    attribute: 'int',
    armorCheckPenalty: false,
    ru: 'Мистицизм',
    en: 'Arcana',
  },
  athletics: {
    slug: 'athletics',
    attribute: 'str',
    armorCheckPenalty: true,
    ru: 'Атлетика',
    en: 'Athletics',
  },
  crafting: {
    slug: 'crafting',
    attribute: 'int',
    armorCheckPenalty: false,
    ru: 'Ремесло',
    en: 'Crafting',
  },
  deception: {
    slug: 'deception',
    attribute: 'cha',
    armorCheckPenalty: false,
    ru: 'Обман',
    en: 'Deception',
  },
  diplomacy: {
    slug: 'diplomacy',
    attribute: 'cha',
    armorCheckPenalty: false,
    ru: 'Дипломатия',
    en: 'Diplomacy',
  },
  intimidation: {
    slug: 'intimidation',
    attribute: 'cha',
    armorCheckPenalty: false,
    ru: 'Запугивание',
    en: 'Intimidation',
  },
  medicine: {
    slug: 'medicine',
    attribute: 'wis',
    armorCheckPenalty: false,
    ru: 'Медицина',
    en: 'Medicine',
  },
  nature: {
    slug: 'nature',
    attribute: 'wis',
    armorCheckPenalty: false,
    ru: 'Природа',
    en: 'Nature',
  },
  occultism: {
    slug: 'occultism',
    attribute: 'int',
    armorCheckPenalty: false,
    ru: 'Оккультизм',
    en: 'Occultism',
  },
  performance: {
    slug: 'performance',
    attribute: 'cha',
    armorCheckPenalty: false,
    ru: 'Исполнение',
    en: 'Performance',
  },
  religion: {
    slug: 'religion',
    attribute: 'wis',
    armorCheckPenalty: false,
    ru: 'Религия',
    en: 'Religion',
  },
  society: {
    slug: 'society',
    attribute: 'int',
    armorCheckPenalty: false,
    ru: 'Общество',
    en: 'Society',
  },
  stealth: {
    slug: 'stealth',
    attribute: 'dex',
    armorCheckPenalty: true,
    ru: 'Скрытность',
    en: 'Stealth',
  },
  survival: {
    slug: 'survival',
    attribute: 'wis',
    armorCheckPenalty: false,
    ru: 'Выживание',
    en: 'Survival',
  },
  thievery: {
    slug: 'thievery',
    attribute: 'dex',
    armorCheckPenalty: true,
    ru: 'Воровство',
    en: 'Thievery',
  },
};

export function isCoreSkillSlug(slug: string): slug is SkillSlug {
  return Object.prototype.hasOwnProperty.call(SKILL_DEFINITIONS, slug);
}

/**
 * Generates a normalized PF2e slug for arbitrary Lore skills (supports RU & EN names).
 * Example: "Warfare Lore" -> "warfare-lore", "Знание Войны" -> "znanie-voyny-lore" / normalized slug.
 */
export function slugifyPf2e(input: string): string {
  const translitMap: Record<string, string> = {
    а: 'a',
    б: 'b',
    в: 'v',
    г: 'g',
    д: 'd',
    е: 'e',
    ё: 'e',
    ж: 'zh',
    з: 'z',
    и: 'i',
    й: 'y',
    к: 'k',
    л: 'l',
    м: 'm',
    н: 'n',
    о: 'o',
    п: 'p',
    р: 'r',
    с: 's',
    т: 't',
    у: 'u',
    ф: 'f',
    х: 'kh',
    ц: 'ts',
    ч: 'ch',
    ш: 'sh',
    щ: 'shch',
    ъ: '',
    ы: 'y',
    ь: '',
    э: 'e',
    ю: 'yu',
    я: 'ya',
  };

  let out = '';
  for (const ch of input.trim().toLowerCase()) {
    if (Object.prototype.hasOwnProperty.call(translitMap, ch)) {
      out += translitMap[ch];
    } else if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) {
      out += ch;
    } else if (ch === ' ' || ch === '_' || ch === '-' || ch === '/') {
      out += '-';
    }
  }

  return out.replace(/-+/g, '-').replace(/^-|-$/g, '') || 'custom';
}

export function slugifyLoreSkill(name: string): string {
  const base = slugifyPf2e(name);
  return base.endsWith('-lore') ? base : `${base}-lore`;
}
