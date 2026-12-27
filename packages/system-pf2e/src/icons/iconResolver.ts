import type { ConditionVisualSpec } from '@delve/sdk';
import { CONDITION_CATALOG, CONDITION_SLUGS, type ConditionSlug } from '../conditions/index.js';

export const PF2E_ICONS_BASE_PATH = './systems/pf2e/icons/';

/**
 * Thematic color fallbacks shipped directly from `foundryvtt/pf2e` `static/icons/default-icons/`.
 */
export const PF2E_CATEGORY_FALLBACK_ICONS: Readonly<Record<string, string>> = {
  weapon: 'default-icons/weapon.webp',
  armor: 'default-icons/armor.webp',
  shield: 'default-icons/shield.webp',
  equipment: 'default-icons/equipment.webp',
  rune: 'equipment/runes/fundamental-weapon-runes/weapon-potency.webp',
  consumable: 'default-icons/consumable.webp',
  ammo: 'default-icons/ammo.svg',
  book: 'default-icons/book.svg',
  backpack: 'default-icons/backpack.webp',
  treasure: 'default-icons/treasure.webp',
  spell: 'default-icons/spell.webp',
  spellcastingEntry: 'default-icons/spellcastingEntry.svg',
  feat: 'default-icons/feats.webp',
  ancestry: 'default-icons/ancestry.svg',
  heritage: 'default-icons/heritage.svg',
  background: 'default-icons/background.svg',
  class: 'default-icons/class.svg',
  kit: 'default-icons/kit.svg',
  deity: 'default-icons/deity.svg',
  action: 'default-icons/action.svg',
  condition: 'default-icons/condition.svg',
  effect: 'default-icons/effect.svg',
  affliction: 'default-icons/affliction.svg',
  lore: 'default-icons/lore.svg',
  melee: 'default-icons/melee.svg',
  campaignFeature: 'default-icons/campaignFeature.svg',
  strike: 'default-icons/weapon.webp',
  skill: 'default-icons/lore.svg',
  save: 'default-icons/shield.webp',
  perception: 'conditions/observed.webp',
  character: 'default-icons/character.svg',
  npc: 'default-icons/npc.svg',
  hazard: 'default-icons/hazard.svg',
  loot: 'default-icons/loot.svg',
  vehicle: 'default-icons/vehicle.svg',
  familiar: 'default-icons/familiar.svg',
  party: 'default-icons/party.svg',
  default: 'default-icons/mystery-man.webp',
};

/** What a condition does, in a line: Russian and English. */
const CONDITION_HINTS: Partial<Record<ConditionSlug, readonly [ru: string, en: string]>> = {
  blinded: [
    'Не видит; застанут врасплох, −4 к зрению',
    'Cannot see; off-guard, −4 to Perception checks that need sight',
  ],
  broken: [
    'Предмет повреждён до порога поломки',
    'The item is damaged down to its Broken Threshold',
  ],
  clumsy: [
    'Штраф состояния −N ко всем проверкам и КБ на Ловкость',
    '−N status penalty to Dexterity-based checks and AC',
  ],
  concealed: [
    'Плоская проверка КС 5 для попадания по цели',
    'DC 5 flat check to target it',
  ],
  confused: [
    'Застанут врасплох, атакует случайные цели',
    'Off-guard, attacks random targets',
  ],
  controlled: [
    'Действиями существа управляет другой',
    "Someone else decides the creature's actions",
  ],
  dazzled: [
    'Все цели считаются скрытыми (плоская проверка КС 5)',
    'Everything is concealed from it (DC 5 flat check)',
  ],
  deafened: [
    'Не слышит; −2 к слуху, плоская проверка КС 5 для слуховых действий',
    'Cannot hear; −2 to Perception for sound, DC 5 flat check for auditory actions',
  ],
  doomed: [
    'Снижает максимальное значение «При смерти» на N',
    'Lowers the dying value at which it dies by N',
  ],
  drained: [
    'Штраф состояния −N к Выносливости и −N×ур. к макс. ОЗ',
    '−N status penalty to Constitution-based checks; loses N × level maximum HP',
  ],
  dying: [
    'Без сознания; проверка восстановления в начале хода, гибель обычно при 4',
    'Unconscious; recovery check at the start of the turn, death usually at 4',
  ],
  encumbered: [
    'Неуклюжесть 1 и −10 фт к скорости',
    'Clumsy 1 and −10 feet to all Speeds',
  ],
  enfeebled: [
    'Штраф состояния −N к проверкам и урону на Силу',
    '−N status penalty to Strength-based checks and damage',
  ],
  fascinated: [
    '−2 к Вниманию и навыкам, нельзя использовать концентрацию',
    '−2 to Perception and skills, no concentrate actions',
  ],
  fatigued: [
    '−1 к КБ и спасброскам, нельзя исследовать',
    '−1 to AC and saving throws, no exploration activities',
  ],
  fleeing: [
    'Обязан убегать от источника',
    'Must run away from the source',
  ],
  frightened: [
    'Штраф состояния −N ко всем проверкам и КС (спадает на 1 в конце хода)',
    '−N status penalty to all checks and DCs (goes down by 1 at the end of the turn)',
  ],
  grabbed: [
    'Обездвижен и застанут врасплох; плоская проверка КС 5 для манипуляции',
    'Immobilized and off-guard; DC 5 flat check for manipulate actions',
  ],
  hidden: [
    'Плоская проверка КС 11 для попадания; цель застанута врасплох',
    'DC 11 flat check to target it; its target is off-guard',
  ],
  immobilized: [
    'Не может использовать действия с трейтом перемещения',
    'Cannot use actions with the move trait',
  ],
  invisible: [
    'Невидим (необнаружен для зрения); враги застануты врасплох',
    'Cannot be seen (undetected by sight); its enemies are off-guard',
  ],
  'off-guard': [
    'Штраф обстоятельства −2 к КБ',
    '−2 circumstance penalty to AC',
  ],
  paralyzed: [
    'Застанут врасплох, не может действовать (кроме мысленных)',
    'Off-guard, cannot act (except with its mind alone)',
  ],
  'persistent-damage': [
    'Урон в конце каждого хода + плоская проверка КС 15 для снятия',
    'Damage at the end of each turn, then a DC 15 flat check to end it',
  ],
  petrified: [
    'Обращён в камень, не может действовать',
    'Turned to stone, cannot act',
  ],
  prone: [
    'Застанут врасплох, −2 к атакам; можно укрыться от дальних атак',
    'Off-guard, −2 to attack rolls; can take cover from ranged attacks',
  ],
  quickened: [
    '+1 дополнительное действие каждый ход',
    '1 additional action each turn',
  ],
  restrained: [
    'Обездвижен и застанут врасплох; доступны только попытки освободиться',
    'Immobilized and off-guard; can only try to get free',
  ],
  sickened: [
    'Штраф состояния −N ко всем проверкам и КС; нельзя принимать внутрь',
    '−N status penalty to all checks and DCs; cannot ingest anything',
  ],
  slowed: [
    'Теряет N действий в начале своего хода',
    'Loses N actions at the start of its turn',
  ],
  stunned: [
    'Не может действовать; теряет N действий',
    'Cannot act; loses N actions',
  ],
  stupefied: [
    'Штраф состояния −N к ИНТ/МДР/ХАР и плоская проверка КС 5+N для заклинаний',
    '−N status penalty to INT, WIS and CHA checks; DC 5 + N flat check to cast spells',
  ],
  unconscious: [
    'Без сознания, ничком, −4 к КБ/Рефлексу/Вниманию',
    'Asleep or knocked out, prone, −4 to AC, Reflex and Perception',
  ],
  undetected: [
    'Позиция неизвестна; плоская проверка КС 11 по клетке',
    'Its position is unknown; pick a space, then a DC 11 flat check',
  ],
  wounded: [
    'Увеличивает значение «При смерти» при падении на N',
    'Raises the dying value by N when it is knocked out',
  ],
};

const CONDITION_COLORS: Partial<Record<ConditionSlug, string>> = {
  dying: '#d94848',
  wounded: '#e06f6f',
  doomed: '#9b6be0',
  frightened: '#d96b6b',
  'off-guard': '#e09b52',
  prone: '#d9a452',
  slowed: '#6b9ed9',
  stunned: '#e07b42',
  quickened: '#5fb878',
  sickened: '#8fbf6a',
  drained: '#a86b8f',
  enfeebled: '#c97852',
  clumsy: '#d4a652',
  stupefied: '#9e7ce0',
  invisible: '#82aee0',
  hidden: '#7a8ea8',
  concealed: '#8ca0b8',
  'persistent-damage': '#e86838',
};

/**
 * Resolves any Foundry `systems/pf2e/icons/...` (or relative/empty) icon reference into a servable
 * color icon path under `./systems/pf2e/icons/`, falling back to official category art rather than
 * grey placeholders.
 */
export function resolvePf2eIcon(
  imgPath: string | null | undefined,
  fallbackCategory?: string,
  basePath: string = PF2E_ICONS_BASE_PATH,
): string {
  const base = basePath.endsWith('/') ? basePath : `${basePath}/`;
  const raw = (imgPath ?? '').trim();

  if (raw) {
    if (
      raw.startsWith('data:') ||
      raw.startsWith('blob:') ||
      raw.startsWith('http://') ||
      raw.startsWith('https://') ||
      raw.startsWith('asset:')
    ) {
      return raw;
    }

    // Already pointing to our served systems/pf2e/icons path
    if (raw.startsWith('./systems/pf2e/icons/') || raw.startsWith('/systems/pf2e/icons/')) {
      const rel = raw.replace(/^\.?\/systems\/pf2e\/icons\//, '');
      return `${base}${rel}`;
    }

    // Standard Foundry PF2e path: `systems/pf2e/icons/...`
    const pf2eMatch = raw.match(/^\/?systems\/pf2e\/icons\/(.+)$/i);
    if (pf2eMatch && pf2eMatch[1]) {
      const rel = pf2eMatch[1];
      // Skip excluded Paizo iconic artwork paths and fall back cleanly
      if (!rel.startsWith('iconics/') && !rel.startsWith('pathfinder-society/')) {
        return `${base}${rel}`;
      }
    }

    // Bare relative path inside icons/ (e.g. `conditions/prone.webp`, `spells/fireball.webp`)
    if (
      /^(abilities|actions|ancestries|class-icons|classes|conditions|conditions-2|damage|default-icons|deities|effects|equipment|features|hazards|mdi|other|spells|unarmed-attacks|unidentified_item_icons)\//i.test(
        raw,
      )
    ) {
      return `${base}${raw}`;
    }

    // Direct asset or non-mystery Foundry core icon path (preserve custom local URLs)
    if (raw.startsWith('/') && !raw.includes('mystery-man')) {
      return raw;
    }
  }

  const cat = (fallbackCategory ?? '').trim();
  const relFallback =
    PF2E_CATEGORY_FALLBACK_ICONS[cat] ??
    PF2E_CATEGORY_FALLBACK_ICONS[cat.toLowerCase()] ??
    PF2E_CATEGORY_FALLBACK_ICONS.default!;
  return `${base}${relFallback}`;
}

/**
 * Complete list of all 42 official PF2e Remaster condition visuals with color WebP icons
 * from `foundryvtt/pf2e` `static/icons/conditions/`.
 */
export const PF2E_CONDITION_VISUALS: readonly ConditionVisualSpec[] = CONDITION_SLUGS.map(
  (slug) => {
    const spec = CONDITION_CATALOG[slug];
    return {
      slug,
      labelRu: spec.ru,
      labelEn: spec.en,
      descriptionRu: CONDITION_HINTS[slug]?.[0],
      descriptionEn: CONDITION_HINTS[slug]?.[1],
      img: `${PF2E_ICONS_BASE_PATH}conditions/${slug}.webp`,
      valued: spec.valued,
      maxValue: spec.maxValue,
      color: CONDITION_COLORS[slug] ?? '#c9b07a',
    };
  },
);

/** `CONFIG.controlIcons.defeated` of foundryvtt/pf2e: the overlay of a dead or defeated token. */
export const PF2E_DEAD_OVERLAY_VISUAL: ConditionVisualSpec = {
  slug: 'dead',
  labelRu: 'Мёртв',
  labelEn: 'Dead',
  img: `${PF2E_ICONS_BASE_PATH}conditions-2/dead.webp`,
  valued: false,
  overlayOnly: true,
};
