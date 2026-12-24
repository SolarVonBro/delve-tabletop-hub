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

const CONDITION_HINTS_RU: Partial<Record<ConditionSlug, string>> = {
  blinded: 'Не видит; застанут врасплох, −4 к зрению',
  broken: 'Предмет повреждён до порога поломки',
  clumsy: 'Штраф состояния −N ко всем проверкам и КБ на Ловкость',
  concealed: 'Плоская проверка КС 5 для попадания по цели',
  confused: 'Застанут врасплох, атакует случайные цели',
  controlled: 'Действиями существа управляет другой',
  dazzled: 'Все цели считаются скрытыми (плоская проверка КС 5)',
  deafened: 'Не слышит; −2 к слуху, плоская проверка КС 5 для слуховых действий',
  doomed: 'Снижает максимальное значение «При смерти» на N',
  drained: 'Штраф состояния −N к Выносливости и −N×ур. к макс. ОЗ',
  dying: 'Без сознания; проверка восстановления в начале хода (4 = гибель)',
  encumbered: 'Неуклюжесть 1 и −10 фт к скорости',
  enfeebled: 'Штраф состояния −N к проверкам и урону на Силу',
  fascinated: '−2 к Вниманию и навыкам, нельзя использовать концентрацию',
  fatigued: '−1 к КБ и спасброскам, нельзя исследовать',
  fleeing: 'Обязан убегать от источника',
  frightened: 'Штраф состояния −N ко всем проверкам и КС (спадает на 1 в конце хода)',
  grabbed: 'Обездвижен и застанут врасплох; плоская проверка КС 5 для манипуляции',
  hidden: 'Плоская проверка КС 11 для попадания; цель застанута врасплох',
  immobilized: 'Не может использовать действия с трейтом перемещения',
  invisible: 'Невидим (необнаружен для зрения); враги застануты врасплох',
  'off-guard': 'Штраф обстоятельства −2 к КБ',
  paralyzed: 'Застанут врасплох, не может действовать (кроме мысленных)',
  'persistent-damage': 'Урон в конце каждого хода + плоская проверка КС 15 для снятия',
  petrified: 'Обращён в камень, не может действовать',
  prone: 'Застанут врасплох, −2 к атакам; штраф к стрельбе по цели',
  quickened: '+1 дополнительное действие каждый ход',
  restrained: 'Обездвижен и застанут врасплох; доступны только попытки освободиться',
  sickened: 'Штраф состояния −N ко всем проверкам и КС; нельзя принимать внутрь',
  slowed: 'Теряет N действий в начале своего хода',
  stunned: 'Не может действовать; теряет N действий',
  stupefied: 'Штраф состояния −N к ИНТ/МДР/ХАР и плоская проверка КС 5+N для заклинаний',
  unconscious: 'Без сознания, ничком, −4 к КБ/Рефлексу/Вниманию',
  undetected: 'Позиция неизвестна; плоская проверка КС 11 по клетке',
  wounded: 'Увеличивает значение «При смерти» при падении на N',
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
      descriptionRu: CONDITION_HINTS_RU[slug],
      descriptionEn: spec.en,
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
