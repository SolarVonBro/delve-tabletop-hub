import type { BilingualLabel } from '../constants/index.js';
import type { Pf2eModifierInput } from '../rules/modifiers/index.js';

/**
 * Complete catalog of all 42 official Pathfinder 2e Remaster Conditions
 * with RU+EN labels, valued/unvalued metadata, automatic dependency graphs,
 * flat-check DCs, and mechanical modifiers.
 */

export const CONDITION_SLUGS = [
  'blinded',
  'broken',
  'clumsy',
  'concealed',
  'confused',
  'controlled',
  'dazzled',
  'deafened',
  'doomed',
  'drained',
  'dying',
  'encumbered',
  'enfeebled',
  'fascinated',
  'fatigued',
  'fleeing',
  'frightened',
  'friendly',
  'grabbed',
  'helpful',
  'hidden',
  'hostile',
  'immobilized',
  'indifferent',
  'invisible',
  'observed',
  'off-guard',
  'paralyzed',
  'persistent-damage',
  'petrified',
  'prone',
  'quickened',
  'restrained',
  'sickened',
  'slowed',
  'stunned',
  'stupefied',
  'unconscious',
  'undetected',
  'unfriendly',
  'unnoticed',
  'wounded',
] as const;

export type ConditionSlug = (typeof CONDITION_SLUGS)[number];

export interface ImpliedConditionRef {
  readonly slug: ConditionSlug;
  readonly value?: number;
}

export interface ConditionSpec extends BilingualLabel {
  readonly slug: ConditionSlug;
  readonly valued: boolean;
  readonly maxValue?: number;
  /** Conditions automatically imposed while this condition is active. */
  readonly implies?: readonly ImpliedConditionRef[];
  /** Auto-decrements by 1 at end of creature's turn (e.g. Frightened). */
  readonly reducesAtTurnEnd?: boolean;
  /** Flat check DC imposed when targeting this creature (Concealed 5, Hidden/Undetected 11). */
  readonly targetFlatCheckDC?: number;
  /** Flat check DC imposed on this creature when acting (Dazzled 5, Grabbed manipulate 5). */
  readonly actorFlatCheckDC?: number;
  /** Generates PF2e modifiers for a given condition value (1 for unvalued). */
  readonly buildModifiers?: (value: number) => readonly Pf2eModifierInput[];
}

export const CONDITION_ALIASES: Readonly<Record<string, ConditionSlug>> = {
  'flat-footed': 'off-guard',
};

export function normalizeConditionSlug(raw: string): ConditionSlug | null {
  const key = raw.trim().toLowerCase();
  if (key in CONDITION_ALIASES) return CONDITION_ALIASES[key]!;
  if ((CONDITION_SLUGS as readonly string[]).includes(key)) {
    return key as ConditionSlug;
  }
  return null;
}

export const CONDITION_CATALOG: Record<ConditionSlug, ConditionSpec> = {
  blinded: {
    slug: 'blinded',
    ru: 'Ослеплён',
    en: 'Blinded',
    valued: false,
    implies: [{ slug: 'off-guard' }],
    buildModifiers: () => [
      {
        slug: 'condition-blinded-perception',
        label: 'Ослеплён (зрение)',
        labelRu: 'Ослеплён (зрение)',
        labelEn: 'Blinded (Vision)',
        selector: 'perception',
        type: 'status',
        modifier: -4,
        predicate: ['check:trait:visual'],
        source: 'condition:blinded',
      },
    ],
  },
  broken: {
    slug: 'broken',
    ru: 'Сломан',
    en: 'Broken',
    valued: false,
  },
  clumsy: {
    slug: 'clumsy',
    ru: 'Неуклюжесть',
    en: 'Clumsy',
    valued: true,
    buildModifiers: (v) => [
      {
        slug: 'condition-clumsy',
        label: `Неуклюжесть ${v}`,
        labelRu: `Неуклюжесть ${v}`,
        labelEn: `Clumsy ${v}`,
        selector: 'dex-based',
        type: 'status',
        modifier: -v,
        source: 'condition:clumsy',
      },
    ],
  },
  concealed: {
    slug: 'concealed',
    ru: 'Скрыт (туманно)',
    en: 'Concealed',
    valued: false,
    targetFlatCheckDC: 5,
  },
  confused: {
    slug: 'confused',
    ru: 'В замешательстве',
    en: 'Confused',
    valued: false,
    implies: [{ slug: 'off-guard' }],
  },
  controlled: {
    slug: 'controlled',
    ru: 'Под контролем',
    en: 'Controlled',
    valued: false,
  },
  dazzled: {
    slug: 'dazzled',
    ru: 'Ошеломлён светом',
    en: 'Dazzled',
    valued: false,
    actorFlatCheckDC: 5,
  },
  deafened: {
    slug: 'deafened',
    ru: 'Глухота',
    en: 'Deafened',
    valued: false,
    // Initiative by Perception, and skill actions that are heard
    buildModifiers: () =>
      ['perception', 'skill-check'].map((selector) => ({
        slug: `condition-deafened-${selector}`,
        label: 'Глухота',
        labelRu: 'Глухота',
        labelEn: 'Deafened',
        selector,
        type: 'status',
        modifier: -2,
        predicate: [
          {
            or: [
              { and: ['check:type:skill', 'item:trait:auditory'] },
              { and: ['check:statistic:base:perception', 'check:statistic:initiative'] },
            ],
          },
        ],
        source: 'condition:deafened',
      })),
  },
  doomed: {
    slug: 'doomed',
    ru: 'Обречённость',
    en: 'Doomed',
    valued: true,
    maxValue: 4,
  },
  drained: {
    slug: 'drained',
    ru: 'Истощение',
    en: 'Drained',
    valued: true,
    buildModifiers: (v) => [
      {
        slug: 'condition-drained',
        label: `Истощение ${v}`,
        labelRu: `Истощение ${v}`,
        labelEn: `Drained ${v}`,
        selector: 'con-based',
        type: 'status',
        modifier: -v,
        source: 'condition:drained',
      },
    ],
  },
  dying: {
    slug: 'dying',
    ru: 'При смерти',
    en: 'Dying',
    valued: true,
    maxValue: 4,
    implies: [{ slug: 'unconscious' }],
  },
  encumbered: {
    slug: 'encumbered',
    ru: 'Перегружен',
    en: 'Encumbered',
    valued: false,
    implies: [{ slug: 'clumsy', value: 1 }],
    buildModifiers: () => [
      {
        slug: 'condition-encumbered-speed',
        label: 'Перегрузка',
        labelRu: 'Перегрузка',
        labelEn: 'Encumbered',
        selector: 'speed',
        type: 'untyped',
        modifier: -10,
        source: 'condition:encumbered',
      },
    ],
  },
  enfeebled: {
    slug: 'enfeebled',
    ru: 'Ослабленность',
    en: 'Enfeebled',
    valued: true,
    buildModifiers: (v) => [
      {
        slug: 'condition-enfeebled',
        label: `Ослабленность ${v}`,
        labelRu: `Ослабленность ${v}`,
        labelEn: `Enfeebled ${v}`,
        selector: 'str-based',
        type: 'status',
        modifier: -v,
        source: 'condition:enfeebled',
      },
      {
        slug: 'condition-enfeebled-damage',
        label: `Ослабленность ${v}`,
        labelRu: `Ослабленность ${v}`,
        labelEn: `Enfeebled ${v}`,
        selector: 'strike-damage',
        type: 'status',
        modifier: -v,
        predicate: ['item:melee'],
        source: 'condition:enfeebled',
      },
    ],
  },
  fascinated: {
    slug: 'fascinated',
    ru: 'Заворожён',
    en: 'Fascinated',
    valued: false,
    buildModifiers: () => [
      {
        slug: 'condition-fascinated-perception',
        label: 'Заворожён',
        labelRu: 'Заворожён',
        labelEn: 'Fascinated',
        selector: 'perception',
        type: 'status',
        modifier: -2,
        source: 'condition:fascinated',
      },
      {
        slug: 'condition-fascinated-skills',
        label: 'Заворожён',
        labelRu: 'Заворожён',
        labelEn: 'Fascinated',
        selector: 'skill-check',
        type: 'status',
        modifier: -2,
        source: 'condition:fascinated',
      },
    ],
  },
  fatigued: {
    slug: 'fatigued',
    ru: 'Утомлён',
    en: 'Fatigued',
    valued: false,
    buildModifiers: () => [
      {
        slug: 'condition-fatigued-ac',
        label: 'Утомлён',
        labelRu: 'Утомлён',
        labelEn: 'Fatigued',
        selector: 'ac',
        type: 'status',
        modifier: -1,
        source: 'condition:fatigued',
      },
      {
        slug: 'condition-fatigued-saves',
        label: 'Утомлён',
        labelRu: 'Утомлён',
        labelEn: 'Fatigued',
        selector: 'saving-throw',
        type: 'status',
        modifier: -1,
        source: 'condition:fatigued',
      },
    ],
  },
  fleeing: {
    slug: 'fleeing',
    ru: 'Бегство',
    en: 'Fleeing',
    valued: false,
  },
  frightened: {
    slug: 'frightened',
    ru: 'Испуг',
    en: 'Frightened',
    valued: true,
    reducesAtTurnEnd: true,
    buildModifiers: (v) => [
      {
        slug: 'condition-frightened',
        label: `Испуг ${v}`,
        labelRu: `Испуг ${v}`,
        labelEn: `Frightened ${v}`,
        selector: 'all',
        type: 'status',
        modifier: -v,
        source: 'condition:frightened',
      },
    ],
  },
  friendly: {
    slug: 'friendly',
    ru: 'Дружелюбен',
    en: 'Friendly',
    valued: false,
  },
  grabbed: {
    slug: 'grabbed',
    ru: 'Схвачен',
    en: 'Grabbed',
    valued: false,
    implies: [{ slug: 'off-guard' }, { slug: 'immobilized' }],
    actorFlatCheckDC: 5,
  },
  helpful: {
    slug: 'helpful',
    ru: 'Готов помочь',
    en: 'Helpful',
    valued: false,
  },
  hidden: {
    slug: 'hidden',
    ru: 'Спрятан',
    en: 'Hidden',
    valued: false,
    targetFlatCheckDC: 11,
  },
  hostile: {
    slug: 'hostile',
    ru: 'Враждебен',
    en: 'Hostile',
    valued: false,
  },
  immobilized: {
    slug: 'immobilized',
    ru: 'Обездвижен',
    en: 'Immobilized',
    valued: false,
  },
  indifferent: {
    slug: 'indifferent',
    ru: 'Безразличен',
    en: 'Indifferent',
    valued: false,
  },
  invisible: {
    slug: 'invisible',
    ru: 'Невидим',
    en: 'Invisible',
    valued: false,
    implies: [{ slug: 'undetected' }],
    targetFlatCheckDC: 11,
  },
  observed: {
    slug: 'observed',
    ru: 'Обнаружен',
    en: 'Observed',
    valued: false,
  },
  'off-guard': {
    slug: 'off-guard',
    ru: 'Застигнут врасплох',
    en: 'Off-Guard',
    valued: false,
    buildModifiers: () => [
      {
        slug: 'condition-off-guard',
        label: 'Застигнут врасплох',
        labelRu: 'Застигнут врасплох',
        labelEn: 'Off-Guard',
        selector: 'ac',
        type: 'circumstance',
        modifier: -2,
        source: 'condition:off-guard',
      },
    ],
  },
  paralyzed: {
    slug: 'paralyzed',
    ru: 'Парализован',
    en: 'Paralyzed',
    valued: false,
    implies: [{ slug: 'off-guard' }],
  },
  'persistent-damage': {
    slug: 'persistent-damage',
    ru: 'Продолжительный урон',
    en: 'Persistent Damage',
    valued: false,
  },
  petrified: {
    slug: 'petrified',
    ru: 'Окаменевший',
    en: 'Petrified',
    valued: false,
    implies: [{ slug: 'unconscious' }],
  },
  prone: {
    slug: 'prone',
    ru: 'Ничком',
    en: 'Prone',
    valued: false,
    implies: [{ slug: 'off-guard' }],
    buildModifiers: () => [
      {
        slug: 'condition-prone-attack',
        label: 'Ничком',
        labelRu: 'Ничком',
        labelEn: 'Prone',
        selector: 'attack-roll',
        type: 'circumstance',
        modifier: -2,
        source: 'condition:prone',
      },
    ],
  },
  quickened: {
    slug: 'quickened',
    ru: 'Ускорен',
    en: 'Quickened',
    valued: false,
  },
  restrained: {
    slug: 'restrained',
    ru: 'Опутан / Скован',
    en: 'Restrained',
    valued: false,
    implies: [{ slug: 'grabbed' }, { slug: 'immobilized' }, { slug: 'off-guard' }],
  },
  sickened: {
    slug: 'sickened',
    ru: 'Тошнота',
    en: 'Sickened',
    valued: true,
    buildModifiers: (v) => [
      {
        slug: 'condition-sickened',
        label: `Тошнота ${v}`,
        labelRu: `Тошнота ${v}`,
        labelEn: `Sickened ${v}`,
        selector: 'all',
        type: 'status',
        modifier: -v,
        source: 'condition:sickened',
      },
    ],
  },
  slowed: {
    slug: 'slowed',
    ru: 'Замедлен',
    en: 'Slowed',
    valued: true,
    maxValue: 3,
  },
  stunned: {
    slug: 'stunned',
    ru: 'Оглушён',
    en: 'Stunned',
    valued: true,
  },
  stupefied: {
    slug: 'stupefied',
    ru: 'Одурманенность',
    en: 'Stupefied',
    valued: true,
    buildModifiers: (v) => [
      {
        slug: 'condition-stupefied-int',
        label: `Одурманенность ${v}`,
        labelRu: `Одурманенность ${v}`,
        labelEn: `Stupefied ${v}`,
        selector: 'int-based',
        type: 'status',
        modifier: -v,
        source: 'condition:stupefied',
      },
      {
        slug: 'condition-stupefied-wis',
        label: `Одурманенность ${v}`,
        labelRu: `Одурманенность ${v}`,
        labelEn: `Stupefied ${v}`,
        selector: 'wis-based',
        type: 'status',
        modifier: -v,
        source: 'condition:stupefied',
      },
      {
        slug: 'condition-stupefied-cha',
        label: `Одурманенность ${v}`,
        labelRu: `Одурманенность ${v}`,
        labelEn: `Stupefied ${v}`,
        selector: 'cha-based',
        type: 'status',
        modifier: -v,
        source: 'condition:stupefied',
      },
    ],
  },
  unconscious: {
    slug: 'unconscious',
    ru: 'Без сознания',
    en: 'Unconscious',
    valued: false,
    implies: [{ slug: 'blinded' }, { slug: 'off-guard' }, { slug: 'prone' }],
    buildModifiers: () => [
      {
        slug: 'condition-unconscious-ac',
        label: 'Без сознания',
        labelRu: 'Без сознания',
        labelEn: 'Unconscious',
        selector: 'ac',
        type: 'status',
        modifier: -4,
        source: 'condition:unconscious',
      },
      {
        slug: 'condition-unconscious-perception',
        label: 'Без сознания',
        labelRu: 'Без сознания',
        labelEn: 'Unconscious',
        selector: 'perception',
        type: 'status',
        modifier: -4,
        source: 'condition:unconscious',
      },
      {
        slug: 'condition-unconscious-reflex',
        label: 'Без сознания',
        labelRu: 'Без сознания',
        labelEn: 'Unconscious',
        selector: 'reflex',
        type: 'status',
        modifier: -4,
        source: 'condition:unconscious',
      },
    ],
  },
  undetected: {
    slug: 'undetected',
    ru: 'Необнаружен',
    en: 'Undetected',
    valued: false,
    targetFlatCheckDC: 11,
  },
  unfriendly: {
    slug: 'unfriendly',
    ru: 'Недружелюбен',
    en: 'Unfriendly',
    valued: false,
  },
  unnoticed: {
    slug: 'unnoticed',
    ru: 'Незамечен',
    en: 'Unnoticed',
    valued: false,
    implies: [{ slug: 'undetected' }],
    targetFlatCheckDC: 11,
  },
  wounded: {
    slug: 'wounded',
    ru: 'Ранение',
    en: 'Wounded',
    valued: true,
    maxValue: 4,
  },
};
