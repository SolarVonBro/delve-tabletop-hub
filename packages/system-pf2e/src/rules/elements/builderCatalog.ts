import type { RuleElementKey } from './types.js';
import { RULE_ELEMENT_KEYS } from './types.js';

/**
 * Visual Rule Element Builder Catalog & Bidirectional Form <-> Foundry JSON Converter:
 * Powers the click-based automation constructor in UI for the PF2e Rule Elements,
 * plus 1-click curated presets (Fear Aura, Status Buff, Resistance, Persistent Poison,
 * Toggleable Stance, Sneak Attack Dice, Evasion Degree Shift, Battle Form, etc.).
 */

export type RuleBuilderFieldType =
  'text' | 'number' | 'boolean' | 'select' | 'string-list' | 'json';

export interface Pf2eRuleFieldSchema {
  readonly name: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly type: RuleBuilderFieldType;
  readonly default?: unknown;
  readonly placeholder?: string;
  readonly options?: readonly {
    readonly value: string;
    readonly labelRu: string;
    readonly labelEn: string;
  }[];
}

export interface Pf2eRuleKeyDescriptor {
  readonly key: RuleElementKey;
  readonly category: 'modifiers' | 'combat' | 'defense' | 'auras' | 'alterations' | 'forms-token';
  readonly labelRu: string;
  readonly labelEn: string;
  readonly descriptionRu: string;
  readonly fields: readonly Pf2eRuleFieldSchema[];
}

export interface Pf2eRulePresetTemplate {
  readonly id: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly descriptionRu: string;
  readonly category: Pf2eRuleKeyDescriptor['category'];
  readonly rule: Record<string, unknown>;
}

const SELECTOR_OPTIONS = [
  { value: 'all', labelRu: 'Все проверки и КС (all)', labelEn: 'All Checks & DCs' },
  { value: 'attack-roll', labelRu: 'Броски атаки (attack-roll)', labelEn: 'Attack Rolls' },
  { value: 'strike-attack-roll', labelRu: 'Удары (strike-attack-roll)', labelEn: 'Strike Attack' },
  { value: 'strike-damage', labelRu: 'Урон ударов (strike-damage)', labelEn: 'Strike Damage' },
  { value: 'ac', labelRu: 'Класс Брони (ac)', labelEn: 'Armor Class' },
  { value: 'saving-throw', labelRu: 'Все спасброски (saving-throw)', labelEn: 'All Saves' },
  { value: 'fortitude', labelRu: 'Стойкость (fortitude)', labelEn: 'Fortitude' },
  { value: 'reflex', labelRu: 'Реакция (reflex)', labelEn: 'Reflex' },
  { value: 'will', labelRu: 'Воля (will)', labelEn: 'Will' },
  { value: 'perception', labelRu: 'Внимание (perception)', labelEn: 'Perception' },
  { value: 'skill-check', labelRu: 'Все навыки (skill-check)', labelEn: 'All Skills' },
  { value: 'athletics', labelRu: 'Атлетика (athletics)', labelEn: 'Athletics' },
  { value: 'stealth', labelRu: 'Скрытность (stealth)', labelEn: 'Stealth' },
  { value: 'land-speed', labelRu: 'Пешая скорость (land-speed)', labelEn: 'Land Speed' },
] as const;

const MODIFIER_TYPE_OPTIONS = [
  { value: 'status', labelRu: 'Статус (status)', labelEn: 'Status' },
  { value: 'circumstance', labelRu: 'Обстоятельства (circumstance)', labelEn: 'Circumstance' },
  { value: 'item', labelRu: 'Предмет (item)', labelEn: 'Item' },
  { value: 'untyped', labelRu: 'Без типа (untyped)', labelEn: 'Untyped' },
] as const;

const DAMAGE_TYPE_OPTIONS = [
  { value: 'fire', labelRu: 'Огонь', labelEn: 'Fire' },
  { value: 'cold', labelRu: 'Холод', labelEn: 'Cold' },
  { value: 'electricity', labelRu: 'Электричество', labelEn: 'Electricity' },
  { value: 'acid', labelRu: 'Кислота', labelEn: 'Acid' },
  { value: 'poison', labelRu: 'Яд', labelEn: 'Poison' },
  { value: 'slashing', labelRu: 'Рубящий', labelEn: 'Slashing' },
  { value: 'piercing', labelRu: 'Колющий', labelEn: 'Piercing' },
  { value: 'bludgeoning', labelRu: 'Дробящий', labelEn: 'Bludgeoning' },
  { value: 'bleed', labelRu: 'Кровотечение', labelEn: 'Bleed' },
  { value: 'mental', labelRu: 'Психический', labelEn: 'Mental' },
  { value: 'spirit', labelRu: 'Духовный', labelEn: 'Spirit' },
  { value: 'vitality', labelRu: 'Жизненная энергия', labelEn: 'Vitality' },
  { value: 'void', labelRu: 'Пустота', labelEn: 'Void' },
  { value: 'physical', labelRu: 'Физический', labelEn: 'Physical' },
  { value: 'all-damage', labelRu: 'Весь урон', labelEn: 'All Damage' },
] as const;

/**
 * Structured field schemas for the PF2e Rule Elements.
 */
export const PF2E_RULE_KEY_DESCRIPTORS: readonly Pf2eRuleKeyDescriptor[] = [
  {
    key: 'FlatModifier',
    category: 'modifiers',
    labelRu: 'Плоский модификатор',
    labelEn: 'Flat Modifier',
    descriptionRu: 'Добавляет бонус или штраф выбранного типа к указанному селектору.',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'select',
        default: 'attack-roll',
        options: SELECTOR_OPTIONS,
      },
      {
        name: 'type',
        labelRu: 'Тип бонуса/штрафа',
        labelEn: 'Modifier Type',
        type: 'select',
        default: 'status',
        options: MODIFIER_TYPE_OPTIONS,
      },
      {
        name: 'value',
        labelRu: 'Значение (число или формула)',
        labelEn: 'Value',
        type: 'number',
        default: 1,
      },
      {
        name: 'label',
        labelRu: 'Подпись в инспекторе',
        labelEn: 'Label',
        type: 'text',
        default: 'Вдохновляющая песнь',
      },
      {
        name: 'predicate',
        labelRu: 'Предикат (опции)',
        labelEn: 'Predicate',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'AdjustModifier',
    category: 'modifiers',
    labelRu: 'Коррекция модификатора',
    labelEn: 'Adjust Modifier',
    descriptionRu: 'Изменяет или подавляет существующий модификатор (по slug/селектору).',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'select',
        default: 'all',
        options: SELECTOR_OPTIONS,
      },
      {
        name: 'slug',
        labelRu: 'Целевой slug',
        labelEn: 'Target Slug',
        type: 'text',
        default: 'condition-frightened',
      },
      {
        name: 'mode',
        labelRu: 'Режим',
        labelEn: 'Mode',
        type: 'select',
        default: 'add',
        options: [
          { value: 'add', labelRu: 'Прибавить', labelEn: 'Add' },
          { value: 'override', labelRu: 'Заменить', labelEn: 'Override' },
          { value: 'upgrade', labelRu: 'Улучшить (max)', labelEn: 'Upgrade' },
          { value: 'downgrade', labelRu: 'Снизить (min)', labelEn: 'Downgrade' },
          { value: 'suppress', labelRu: 'Подавить', labelEn: 'Suppress' },
        ],
      },
      { name: 'value', labelRu: 'Значение', labelEn: 'Value', type: 'number', default: 1 },
    ],
  },
  {
    key: 'AdjustDegreeOfSuccess',
    category: 'modifiers',
    labelRu: 'Сдвиг степени успеха',
    labelEn: 'Adjust Degree of Success',
    descriptionRu: 'Улучшает или ухудшает степень успеха (например, Уклонение / Несокрушимость).',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'select',
        default: 'reflex',
        options: SELECTOR_OPTIONS,
      },
      {
        name: 'adjustment',
        labelRu: 'Карта сдвигов (JSON)',
        labelEn: 'Adjustment Map',
        type: 'json',
        default: { success: 'one-degree-better' },
      },
      {
        name: 'predicate',
        labelRu: 'Предикат',
        labelEn: 'Predicate',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'RollTwice',
    category: 'modifiers',
    labelRu: 'Бросок дважды (Удача / Неудача)',
    labelEn: 'Roll Twice (Fortune / Misfortune)',
    descriptionRu: 'Бросает 2d20 и оставляет лучший (Fortune) или худший (Misfortune) результат.',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'select',
        default: 'attack-roll',
        options: SELECTOR_OPTIONS,
      },
      {
        name: 'keep',
        labelRu: 'Оставить',
        labelEn: 'Keep',
        type: 'select',
        default: 'higher',
        options: [
          { value: 'higher', labelRu: 'Лучший (Удача)', labelEn: 'Higher (Fortune)' },
          { value: 'lower', labelRu: 'Худший (Неудача)', labelEn: 'Lower (Misfortune)' },
        ],
      },
      {
        name: 'predicate',
        labelRu: 'Предикат',
        labelEn: 'Predicate',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'MultipleAttackPenalty',
    category: 'modifiers',
    labelRu: 'Штраф повторных атак (MAP)',
    labelEn: 'Multiple Attack Penalty',
    descriptionRu: 'Переопределяет шаг штрафа повторной атаки (например, Шквал Следопыта −3/−6).',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'text',
        default: 'strike-attack-roll',
      },
      {
        name: 'value',
        labelRu: 'Штраф 2-й атаки',
        labelEn: '2nd Attack Penalty',
        type: 'number',
        default: -3,
      },
      {
        name: 'label',
        labelRu: 'Название',
        labelEn: 'Label',
        type: 'text',
        default: 'Шквал (Flurry)',
      },
      {
        name: 'predicate',
        labelRu: 'Предикат',
        labelEn: 'Predicate',
        type: 'string-list',
        default: ['target:mark:hunt-prey'],
      },
    ],
  },
  {
    key: 'Note',
    category: 'modifiers',
    labelRu: 'Заметка к броску',
    labelEn: 'Roll Note',
    descriptionRu:
      'Добавляет пояснительный текст в карточку броска (с фильтром по степени успеха).',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'select',
        default: 'saving-throw',
        options: SELECTOR_OPTIONS,
      },
      {
        name: 'title',
        labelRu: 'Заголовок',
        labelEn: 'Title',
        type: 'text',
        default: 'Особенность',
      },
      {
        name: 'text',
        labelRu: 'Текст заметки',
        labelEn: 'Note Text',
        type: 'text',
        default: 'При критическом провале цель сбита с ног.',
      },
    ],
  },
  {
    key: 'Suboption',
    category: 'modifiers',
    labelRu: 'Подопция переключателя',
    labelEn: 'Suboption',
    descriptionRu: 'Добавляет вариант выбора к существующему RollOption.',
    fields: [
      {
        name: 'option',
        labelRu: 'Родительская опция',
        labelEn: 'Parent Option',
        type: 'text',
        default: 'stance',
      },
      { name: 'value', labelRu: 'Значение', labelEn: 'Value', type: 'text', default: 'mountain' },
      {
        name: 'label',
        labelRu: 'Название',
        labelEn: 'Label',
        type: 'text',
        default: 'Стойка Горы',
      },
    ],
  },
  {
    key: 'Strike',
    category: 'combat',
    labelRu: 'Выдача удара',
    labelEn: 'Grant Strike',
    descriptionRu: 'Добавляет безоружный, природный или импульсный удар (когти, челюсти, импульс).',
    fields: [
      {
        name: 'label',
        labelRu: 'Название удара',
        labelEn: 'Strike Label',
        type: 'text',
        default: 'Челюсти',
      },
      {
        name: 'damage',
        labelRu: 'Параметры урона (JSON)',
        labelEn: 'Damage Config',
        type: 'json',
        default: { base: { dice: 1, die: 'd8', damageType: 'piercing' } },
      },
      {
        name: 'traits',
        labelRu: 'Трейты',
        labelEn: 'Traits',
        type: 'string-list',
        default: ['unarmed', 'finesse'],
      },
    ],
  },
  {
    key: 'AdjustStrike',
    category: 'combat',
    labelRu: 'Изменение удара',
    labelEn: 'Adjust Strike',
    descriptionRu: 'Добавляет трейты/материалы или повышает кость урона подходящим ударам.',
    fields: [
      { name: 'mode', labelRu: 'Режим', labelEn: 'Mode', type: 'text', default: 'add' },
      {
        name: 'property',
        labelRu: 'Свойство',
        labelEn: 'Property',
        type: 'text',
        default: 'traits',
      },
      {
        name: 'value',
        labelRu: 'Значение',
        labelEn: 'Value',
        type: 'text',
        default: 'ghost-touch',
      },
      {
        name: 'definition',
        labelRu: 'Фильтр оружия',
        labelEn: 'Weapon Definition',
        type: 'string-list',
        default: ['item:category:unarmed'],
      },
    ],
  },
  {
    key: 'DamageDice',
    category: 'combat',
    labelRu: 'Дополнительные кости урона',
    labelEn: 'Damage Dice',
    descriptionRu: 'Добавляет кости урона (Скрытая атака, Пылающая руна, Удар праведника).',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'text',
        default: 'strike-damage',
      },
      {
        name: 'diceNumber',
        labelRu: 'Кол-во костей',
        labelEn: 'Dice Count',
        type: 'number',
        default: 1,
      },
      {
        name: 'dieSize',
        labelRu: 'Размер кости',
        labelEn: 'Die Size',
        type: 'text',
        default: 'd6',
      },
      {
        name: 'damageType',
        labelRu: 'Тип урона',
        labelEn: 'Damage Type',
        type: 'select',
        default: 'fire',
        options: DAMAGE_TYPE_OPTIONS,
      },
      {
        name: 'label',
        labelRu: 'Подпись',
        labelEn: 'Label',
        type: 'text',
        default: 'Скрытая атака',
      },
      {
        name: 'predicate',
        labelRu: 'Предикат',
        labelEn: 'Predicate',
        type: 'string-list',
        default: ['target:condition:off-guard'],
      },
    ],
  },
  {
    key: 'DamageAlteration',
    category: 'combat',
    labelRu: 'Изменение урона',
    labelEn: 'Damage Alteration',
    descriptionRu: 'Меняет тип урона или шаг кости урона (d6 → d8).',
    fields: [
      {
        name: 'selectors',
        labelRu: 'Селекторы',
        labelEn: 'Selectors',
        type: 'string-list',
        default: ['strike-damage'],
      },
      { name: 'mode', labelRu: 'Режим', labelEn: 'Mode', type: 'text', default: 'override' },
      {
        name: 'property',
        labelRu: 'Свойство',
        labelEn: 'Property',
        type: 'text',
        default: 'damage-type',
      },
      { name: 'value', labelRu: 'Значение', labelEn: 'Value', type: 'text', default: 'vitality' },
    ],
  },
  {
    key: 'CriticalSpecialization',
    category: 'combat',
    labelRu: 'Критическая специализация',
    labelEn: 'Critical Specialization',
    descriptionRu: 'Открывает эффекты критической специализации групп оружия.',
    fields: [
      {
        name: 'alternate',
        labelRu: 'Альтернативный текст',
        labelEn: 'Alternate',
        type: 'boolean',
        default: false,
      },
      { name: 'text', labelRu: 'Текст (опц.)', labelEn: 'Text', type: 'text', default: '' },
      {
        name: 'predicate',
        labelRu: 'Предикат',
        labelEn: 'Predicate',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'Immunity',
    category: 'defense',
    labelRu: 'Иммунитет',
    labelEn: 'Immunity',
    descriptionRu: 'Выдаёт полный иммунитет к типу урона или состоянию.',
    fields: [
      {
        name: 'type',
        labelRu: 'Тип иммунитета',
        labelEn: 'Type',
        type: 'select',
        default: 'fire',
        options: DAMAGE_TYPE_OPTIONS,
      },
      {
        name: 'exceptions',
        labelRu: 'Исключения',
        labelEn: 'Exceptions',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'Weakness',
    category: 'defense',
    labelRu: 'Слабость',
    labelEn: 'Weakness',
    descriptionRu: 'Добавляет слабость к типу урона или материалу (silver, cold-iron, fire).',
    fields: [
      {
        name: 'type',
        labelRu: 'Тип слабости',
        labelEn: 'Type',
        type: 'select',
        default: 'fire',
        options: DAMAGE_TYPE_OPTIONS,
      },
      { name: 'value', labelRu: 'Величина', labelEn: 'Value', type: 'number', default: 5 },
      {
        name: 'exceptions',
        labelRu: 'Исключения',
        labelEn: 'Exceptions',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'Resistance',
    category: 'defense',
    labelRu: 'Сопротивление',
    labelEn: 'Resistance',
    descriptionRu: 'Добавляет сопротивление урону с поддержкой исключений и doubleVs.',
    fields: [
      {
        name: 'type',
        labelRu: 'Тип сопротивления',
        labelEn: 'Type',
        type: 'select',
        default: 'fire',
        options: DAMAGE_TYPE_OPTIONS,
      },
      { name: 'value', labelRu: 'Величина', labelEn: 'Value', type: 'number', default: 5 },
      {
        name: 'exceptions',
        labelRu: 'Исключения',
        labelEn: 'Exceptions',
        type: 'string-list',
        default: [],
      },
      {
        name: 'doubleVs',
        labelRu: 'Удваивать против (doubleVs)',
        labelEn: 'Double Vs',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'FastHealing',
    category: 'defense',
    labelRu: 'Быстрое лечение / Регенерация',
    labelEn: 'Fast Healing / Regeneration',
    descriptionRu: 'Автоматически восстанавливает ОЗ в начале каждого хода.',
    fields: [
      {
        name: 'type',
        labelRu: 'Тип',
        labelEn: 'Type',
        type: 'select',
        default: 'fast-healing',
        options: [
          { value: 'fast-healing', labelRu: 'Быстрое лечение', labelEn: 'Fast Healing' },
          { value: 'regeneration', labelRu: 'Регенерация', labelEn: 'Regeneration' },
        ],
      },
      { name: 'value', labelRu: 'ОЗ за ход', labelEn: 'HP per Turn', type: 'number', default: 5 },
      {
        name: 'deactivatedBy',
        labelRu: 'Отключается уроном',
        labelEn: 'Deactivated By',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'TempHP',
    category: 'defense',
    labelRu: 'Временные ОЗ',
    labelEn: 'Temporary HP',
    descriptionRu: 'Выдаёт временные ОЗ (не складываются — применяется максимум).',
    fields: [
      { name: 'value', labelRu: 'Количество', labelEn: 'Amount', type: 'number', default: 10 },
      {
        name: 'events',
        labelRu: 'Когда обновлять',
        labelEn: 'Events',
        type: 'string-list',
        default: ['immediate'],
      },
    ],
  },
  {
    key: 'LoseHitPoints',
    category: 'defense',
    labelRu: 'Потеря ОЗ',
    labelEn: 'Lose Hit Points',
    descriptionRu: 'Отнимает ОЗ при появлении предмета, без броска урона и сопротивлений.',
    fields: [
      { name: 'value', labelRu: 'Количество', labelEn: 'Amount', type: 'number', default: 5 },
    ],
  },
  {
    key: 'SubstituteRoll',
    category: 'modifiers',
    labelRu: 'Замена броска',
    labelEn: 'Substitute Roll',
    descriptionRu: 'Позволяет взять указанное число вместо броска d20.',
    fields: [
      {
        name: 'selector',
        labelRu: 'Селектор',
        labelEn: 'Selector',
        type: 'text',
        default: 'skill-check',
      },
      { name: 'value', labelRu: 'Значение d20', labelEn: 'd20 value', type: 'number', default: 10 },
      {
        name: 'required',
        labelRu: 'Обязательная замена',
        labelEn: 'Required',
        type: 'boolean',
        default: false,
      },
    ],
  },
  {
    key: 'ActorTraits',
    category: 'alterations',
    labelRu: 'Черты существа',
    labelEn: 'Actor Traits',
    descriptionRu: 'Добавляет существу черты или убирает их.',
    fields: [
      {
        name: 'add',
        labelRu: 'Добавить',
        labelEn: 'Add',
        type: 'string-list',
        default: ['undead'],
      },
      { name: 'remove', labelRu: 'Убрать', labelEn: 'Remove', type: 'string-list', default: [] },
    ],
  },
  {
    key: 'DexterityModifierCap',
    category: 'defense',
    labelRu: 'Ограничение Ловкости к КБ',
    labelEn: 'Dexterity Modifier Cap',
    descriptionRu: 'Ограничивает максимальный модификатор Ловкости в расчёте КБ.',
    fields: [
      {
        name: 'value',
        labelRu: 'Макс. ЛОВ к КБ',
        labelEn: 'Max DEX Cap',
        type: 'number',
        default: 1,
      },
    ],
  },
  {
    key: 'Aura',
    category: 'auras',
    labelRu: 'Аура (визуальная + механическая)',
    labelEn: 'Aura',
    descriptionRu: 'Создаёт радиусную ауру на карте с авто-эффектами и спасбросками при входе.',
    fields: [
      {
        name: 'label',
        labelRu: 'Название ауры',
        labelEn: 'Aura Name',
        type: 'text',
        default: 'Аура страха',
      },
      {
        name: 'radius',
        labelRu: 'Радиус (футы)',
        labelEn: 'Radius (ft)',
        type: 'number',
        default: 15,
      },
      {
        name: 'traits',
        labelRu: 'Трейты',
        labelEn: 'Traits',
        type: 'string-list',
        default: ['aura', 'emotion', 'fear', 'mental'],
      },
      {
        name: 'effects',
        labelRu: 'Эффекты и спасброски (JSON)',
        labelEn: 'Effects JSON',
        type: 'json',
        default: [],
      },
      {
        name: 'appearance',
        labelRu: 'Внешний вид кольца (JSON)',
        labelEn: 'Appearance JSON',
        type: 'json',
        default: { borderColor: '#d9534f', borderStyle: 'pulse' },
      },
    ],
  },
  {
    key: 'EphemeralEffect',
    category: 'auras',
    labelRu: 'Временный эффект проверки',
    labelEn: 'Ephemeral Effect',
    descriptionRu:
      'Накладывает эффект на цель/себя строго на время одной проверки (напр. Застигнут врасплох).',
    fields: [
      {
        name: 'selectors',
        labelRu: 'Селекторы',
        labelEn: 'Selectors',
        type: 'string-list',
        default: ['strike-attack-roll'],
      },
      {
        name: 'slug',
        labelRu: 'Эффект / Состояние',
        labelEn: 'Effect Slug',
        type: 'text',
        default: 'off-guard',
      },
      {
        name: 'affects',
        labelRu: 'Цель (target / self)',
        labelEn: 'Affects',
        type: 'text',
        default: 'target',
      },
      {
        name: 'predicate',
        labelRu: 'Предикат',
        labelEn: 'Predicate',
        type: 'string-list',
        default: [],
      },
    ],
  },
  {
    key: 'GrantItem',
    category: 'auras',
    labelRu: 'Автовыдача предмета / черты',
    labelEn: 'Grant Item',
    descriptionRu: 'Автоматически выдаёт черту, эффект или предмет по slug/UUID.',
    fields: [
      {
        name: 'slug',
        labelRu: 'Slug / UUID предмета',
        labelEn: 'Item Slug / UUID',
        type: 'text',
        default: 'shield-block',
      },
      {
        name: 'allowDuplicate',
        labelRu: 'Разрешить дубликаты',
        labelEn: 'Allow Duplicate',
        type: 'boolean',
        default: false,
      },
    ],
  },
  {
    key: 'RollOption',
    category: 'auras',
    labelRu: 'Опция броска / Стойка',
    labelEn: 'Roll Option / Stance Toggle',
    descriptionRu: 'Добавляет флаг RollOption или переключаемую стойку на листе персонажа.',
    fields: [
      { name: 'domain', labelRu: 'Домен', labelEn: 'Domain', type: 'text', default: 'all' },
      {
        name: 'option',
        labelRu: 'Ключ опции',
        labelEn: 'Option Key',
        type: 'text',
        default: 'self:stance:rage',
      },
      {
        name: 'label',
        labelRu: 'Название переключателя',
        labelEn: 'Label',
        type: 'text',
        default: 'Ярость',
      },
      {
        name: 'toggleable',
        labelRu: 'Переключаемый в UI',
        labelEn: 'Toggleable',
        type: 'boolean',
        default: true,
      },
      {
        name: 'value',
        labelRu: 'Включено по умолчанию',
        labelEn: 'Default On',
        type: 'boolean',
        default: false,
      },
    ],
  },
  {
    key: 'ChoiceSet',
    category: 'auras',
    labelRu: 'Набор выбора (ChoiceSet)',
    labelEn: 'Choice Set',
    descriptionRu: 'Задаёт выбор стихии, божества, оружия или языка для остальных Rule Elements.',
    fields: [
      {
        name: 'flag',
        labelRu: 'Имя переменной (flag)',
        labelEn: 'Flag Key',
        type: 'text',
        default: 'element',
      },
      {
        name: 'prompt',
        labelRu: 'Подсказка выбора',
        labelEn: 'Prompt',
        type: 'text',
        default: 'Выберите стихию',
      },
      {
        name: 'choices',
        labelRu: 'Варианты (JSON)',
        labelEn: 'Choices JSON',
        type: 'json',
        default: [
          { label: 'Огонь', value: 'fire' },
          { label: 'Холод', value: 'cold' },
        ],
      },
    ],
  },
  {
    key: 'ActiveEffectLike',
    category: 'alterations',
    labelRu: 'Изменение поля актора',
    labelEn: 'Active Effect Like',
    descriptionRu:
      'Прямо изменяет свойство актора по dot-пути (add / override / upgrade / downgrade).',
    fields: [
      {
        name: 'path',
        labelRu: 'Путь свойства',
        labelEn: 'Property Path',
        type: 'text',
        default: 'attributes.hp.flatBonus',
      },
      { name: 'mode', labelRu: 'Режим', labelEn: 'Mode', type: 'text', default: 'add' },
      { name: 'value', labelRu: 'Значение', labelEn: 'Value', type: 'number', default: 5 },
    ],
  },
  {
    key: 'ItemAlteration',
    category: 'alterations',
    labelRu: 'Изменение предметов',
    labelEn: 'Item Alteration',
    descriptionRu: 'Модифицирует свойства встроенных предметов актора по предикату.',
    fields: [
      {
        name: 'itemType',
        labelRu: 'Тип предмета',
        labelEn: 'Item Type',
        type: 'text',
        default: 'weapon',
      },
      { name: 'mode', labelRu: 'Режим', labelEn: 'Mode', type: 'text', default: 'add' },
      {
        name: 'property',
        labelRu: 'Свойство',
        labelEn: 'Property',
        type: 'text',
        default: 'traits',
      },
      { name: 'value', labelRu: 'Значение', labelEn: 'Value', type: 'text', default: 'deadly-d8' },
    ],
  },
  {
    key: 'MartialProficiency',
    category: 'alterations',
    labelRu: 'Особое владение оружием',
    labelEn: 'Martial Proficiency',
    descriptionRu: 'Выдаёт ранг TEML для группы/трейта оружия или брони.',
    fields: [
      {
        name: 'label',
        labelRu: 'Название',
        labelEn: 'Label',
        type: 'text',
        default: 'Владение эльфийским оружием',
      },
      {
        name: 'value',
        labelRu: 'Ранг TEML (1–4)',
        labelEn: 'Rank (1-4)',
        type: 'number',
        default: 2,
      },
      {
        name: 'definition',
        labelRu: 'Критерий',
        labelEn: 'Definition',
        type: 'string-list',
        default: ['item:trait:elf'],
      },
    ],
  },
  {
    key: 'SpecialStatistic',
    category: 'alterations',
    labelRu: 'Особая статистика / КС',
    labelEn: 'Special Statistic',
    descriptionRu: 'Регистрирует КС импульсов Кинетика, ритуалов или спец-проверок.',
    fields: [
      { name: 'slug', labelRu: 'Slug', labelEn: 'Slug', type: 'text', default: 'kineticist-dc' },
      {
        name: 'label',
        labelRu: 'Название',
        labelEn: 'Label',
        type: 'text',
        default: 'КС импульсов',
      },
      {
        name: 'attribute',
        labelRu: 'Характеристика',
        labelEn: 'Attribute',
        type: 'text',
        default: 'con',
      },
      { name: 'rank', labelRu: 'Ранг TEML (1–4)', labelEn: 'Rank', type: 'number', default: 1 },
    ],
  },
  {
    key: 'SpecialResource',
    category: 'alterations',
    labelRu: 'Особый ресурс',
    labelEn: 'Special Resource',
    descriptionRu: 'Добавляет счётчик ресурса (Реагенты, Кураж, Фокус, Мифические очки).',
    fields: [
      { name: 'slug', labelRu: 'Slug', labelEn: 'Slug', type: 'text', default: 'versatile-vials' },
      {
        name: 'label',
        labelRu: 'Название',
        labelEn: 'Label',
        type: 'text',
        default: 'Универсальные фиалы',
      },
      { name: 'max', labelRu: 'Максимум', labelEn: 'Max', type: 'number', default: 4 },
    ],
  },
  {
    key: 'CraftingAbility',
    category: 'alterations',
    labelRu: 'Ремесло / Алхимия',
    labelEn: 'Crafting Ability',
    descriptionRu: 'Настраивает ежедневные слоты и партии Алхимика / Крафтера.',
    fields: [
      {
        name: 'label',
        labelRu: 'Название',
        labelEn: 'Label',
        type: 'text',
        default: 'Продвинутая алхимия',
      },
      {
        name: 'maxSlots',
        labelRu: 'Макс. слотов',
        labelEn: 'Max Slots',
        type: 'number',
        default: 4,
      },
      {
        name: 'isAlchemical',
        labelRu: 'Алхимическое',
        labelEn: 'Alchemical',
        type: 'boolean',
        default: true,
      },
    ],
  },
  {
    key: 'BattleForm',
    category: 'forms-token',
    labelRu: 'Боевая форма (Полиморф)',
    labelEn: 'Battle Form',
    descriptionRu:
      'Переопределяет КБ, временные ОЗ, размер, скорости, чувства и удары в форме зверя/дракона.',
    fields: [
      {
        name: 'label',
        labelRu: 'Название формы',
        labelEn: 'Form Name',
        type: 'text',
        default: 'Облик волка',
      },
      {
        name: 'overrides',
        labelRu: 'Параметры формы (JSON)',
        labelEn: 'Overrides JSON',
        type: 'json',
        default: { armorClass: { modifier: 18 }, tempHP: 10, size: 'lg', speeds: { land: 40 } },
      },
    ],
  },
  {
    key: 'CreatureSize',
    category: 'forms-token',
    labelRu: 'Размер существа',
    labelEn: 'Creature Size',
    descriptionRu: 'Меняет размер токена и существа (Увеличение / Уменьшение).',
    fields: [
      {
        name: 'value',
        labelRu: 'Размер (tiny/sm/med/lg/huge/grg)',
        labelEn: 'Size',
        type: 'text',
        default: 'lg',
      },
    ],
  },
  {
    key: 'BaseSpeed',
    category: 'forms-token',
    labelRu: 'Базовая скорость',
    labelEn: 'Base Speed',
    descriptionRu: 'Выдаёт скорость полёта, плавания, лазания или рытья.',
    fields: [
      {
        name: 'selector',
        labelRu: 'Тип скорости (land/fly/swim/climb/burrow)',
        labelEn: 'Speed Type',
        type: 'text',
        default: 'fly',
      },
      { name: 'value', labelRu: 'Футов', labelEn: 'Feet', type: 'number', default: 30 },
    ],
  },
  {
    key: 'Sense',
    category: 'forms-token',
    labelRu: 'Чувство (Зрение / Вибрация)',
    labelEn: 'Sense',
    descriptionRu: 'Выдаёт Тёмное зрение, Чувство вибрации, Обоняние, Истинное зрение.',
    fields: [
      {
        name: 'selector',
        labelRu: 'Тип чувства',
        labelEn: 'Sense Type',
        type: 'text',
        default: 'darkvision',
      },
      {
        name: 'acuity',
        labelRu: 'Точность (precise/imprecise/vague)',
        labelEn: 'Acuity',
        type: 'text',
        default: 'precise',
      },
      {
        name: 'range',
        labelRu: 'Дальность (футы)',
        labelEn: 'Range (ft)',
        type: 'number',
        default: 60,
      },
    ],
  },
  {
    key: 'TokenImage',
    category: 'forms-token',
    labelRu: 'Портрет токена',
    labelEn: 'Token Image',
    descriptionRu: 'Меняет изображение и масштаб токена (например, при полиморфе).',
    fields: [
      {
        name: 'value',
        labelRu: 'URL / путь изображения',
        labelEn: 'Image Path',
        type: 'text',
        default: '',
      },
      { name: 'scale', labelRu: 'Масштаб', labelEn: 'Scale', type: 'number', default: 1 },
    ],
  },
  {
    key: 'TokenName',
    category: 'forms-token',
    labelRu: 'Имя токена',
    labelEn: 'Token Name',
    descriptionRu: 'Временно меняет отображаемое имя токена.',
    fields: [
      { name: 'value', labelRu: 'Новое имя', labelEn: 'Name', type: 'text', default: 'Лютоволк' },
    ],
  },
  {
    key: 'TokenLight',
    category: 'forms-token',
    labelRu: 'Свет токена',
    labelEn: 'Token Light',
    descriptionRu: 'Привязывает динамический источник света к токену (заклинание Свет, факел).',
    fields: [
      {
        name: 'bright',
        labelRu: 'Яркий радиус (фт)',
        labelEn: 'Bright (ft)',
        type: 'number',
        default: 20,
      },
      {
        name: 'dim',
        labelRu: 'Тусклый радиус (фт)',
        labelEn: 'Dim (ft)',
        type: 'number',
        default: 40,
      },
      { name: 'color', labelRu: 'Цвет (#hex)', labelEn: 'Color', type: 'text', default: '#ffd27d' },
    ],
  },
  {
    key: 'TokenEffectIcon',
    category: 'forms-token',
    labelRu: 'Иконка эффекта на токене',
    labelEn: 'Token Effect Icon',
    descriptionRu: 'Добавляет значок эффекта на кольцо/сетку состояний токена.',
    fields: [
      { name: 'label', labelRu: 'Название', labelEn: 'Label', type: 'text', default: 'Щит веры' },
      { name: 'value', labelRu: 'Иконка', labelEn: 'Icon Path', type: 'text', default: 'shield' },
    ],
  },
  {
    key: 'TokenMark',
    category: 'forms-token',
    labelRu: 'Метка цели (Выследить добычу)',
    labelEn: 'Token Mark',
    descriptionRu:
      'Отмечает целевой токен (Hunt Prey, Exploit Vulnerability) и активирует RollOption.',
    fields: [
      {
        name: 'slug',
        labelRu: 'Slug метки',
        labelEn: 'Mark Slug',
        type: 'text',
        default: 'hunt-prey',
      },
      { name: 'label', labelRu: 'Подпись', labelEn: 'Label', type: 'text', default: 'Добыча' },
      {
        name: 'targetTokenId',
        labelRu: 'ID целевого токена',
        labelEn: 'Target Token ID',
        type: 'text',
        default: '',
      },
    ],
  },
];

/**
 * Ready-made 1-click PF2e automation templates for GMs & players (no manual JSON required!).
 */
export const PF2E_RULE_PRESET_TEMPLATES: readonly Pf2eRulePresetTemplate[] = [
  {
    id: 'preset-fear-aura-15',
    labelRu: 'Аура страха (15 фт, Воля КС 20)',
    labelEn: 'Aura of Fear (15 ft, Will DC 20)',
    descriptionRu:
      'Враги в радиусе 15 фт проходят спасбросок Воли: Провал → Испуг 1, Крит. провал → Испуг 2, Успех → иммунитет на 24 ч.',
    category: 'auras',
    rule: {
      key: 'Aura',
      slug: 'aura-of-fear',
      label: 'Аура страха',
      radius: 15,
      traits: ['aura', 'emotion', 'fear', 'mental'],
      appearance: {
        borderColor: '#d9534f',
        fillColor: '#d9534f',
        fillOpacity: 0.16,
        borderStyle: 'pulse',
      },
      effects: [
        {
          slug: 'frightened',
          affects: 'enemies',
          includesSelf: false,
          removeOnExit: false,
          events: ['enter'],
          save: {
            saveType: 'will',
            dc: 20,
            onFailure: { slug: 'frightened', value: 1 },
            onCriticalFailure: { slug: 'frightened', value: 2 },
            immunityOnSuccess: true,
            immunityDurationSeconds: 86400,
          },
        },
      ],
    },
  },
  {
    id: 'preset-status-attack-1',
    labelRu: 'Бонус статуса +1 к атаке (Благословение)',
    labelEn: '+1 Status Bonus to Attack (Bless)',
    descriptionRu: 'Даёт +1 бонус статуса ко всем броскам атаки.',
    category: 'modifiers',
    rule: {
      key: 'FlatModifier',
      slug: 'bless-attack',
      label: 'Благословение',
      selector: 'attack-roll',
      type: 'status',
      value: 1,
    },
  },
  {
    id: 'preset-fire-resistance-5',
    labelRu: 'Сопротивление огню 5',
    labelEn: 'Fire Resistance 5',
    descriptionRu: 'Снижает входящий урон огнём на 5.',
    category: 'defense',
    rule: {
      key: 'Resistance',
      type: 'fire',
      value: 5,
    },
  },
  {
    id: 'preset-persistent-poison-1d6',
    labelRu: 'Тикающий урон ядом 1d6 (DamageDice)',
    labelEn: 'Persistent Poison Damage 1d6',
    descriptionRu: 'Добавляет 1d6 тикающего урона ядом к ударам.',
    category: 'combat',
    rule: {
      key: 'DamageDice',
      slug: 'venom-strike',
      label: 'Ядовитое лезвие',
      selector: 'strike-damage',
      diceNumber: 1,
      dieSize: 'd6',
      damageType: 'poison',
      category: 'persistent',
    },
  },
  {
    id: 'preset-toggleable-stance',
    labelRu: 'Переключаемая стойка (RollOption)',
    labelEn: 'Toggleable Stance (RollOption)',
    descriptionRu: 'Добавляет кнопку стойки на листе, включающую опцию для предикатов.',
    category: 'auras',
    rule: {
      key: 'RollOption',
      domain: 'all',
      option: 'self:stance:crane',
      label: 'Стойка Журавля',
      toggleable: true,
      value: false,
    },
  },
  {
    id: 'preset-sneak-attack',
    labelRu: 'Скрытая атака (+1d6..+4d6 по уровню)',
    labelEn: 'Sneak Attack (Level-Scaled Precision Dice)',
    descriptionRu: 'Добавляет 1d6–4d6 точного урона по цели Застигнутой врасплох.',
    category: 'combat',
    rule: {
      key: 'DamageDice',
      slug: 'sneak-attack',
      label: 'Скрытая атака',
      selector: 'strike-damage',
      dieSize: 'd6',
      category: 'precision',
      diceNumber: {
        brackets: [
          { start: 1, end: 4, value: 1 },
          { start: 5, end: 10, value: 2 },
          { start: 11, end: 16, value: 3 },
          { start: 17, value: 4 },
        ],
      },
      predicate: ['target:condition:off-guard'],
    },
  },
  {
    id: 'preset-evasion-reflex',
    labelRu: 'Уклонение (Успех Реакции → Крит. успех)',
    labelEn: 'Evasion (Reflex Success → Critical Success)',
    descriptionRu: 'Любой успех спасброска Реакции становится критическим успехом.',
    category: 'modifiers',
    rule: {
      key: 'AdjustDegreeOfSuccess',
      selector: 'reflex',
      adjustment: { success: 'one-degree-better' },
    },
  },
  {
    id: 'preset-battle-form-wolf',
    labelRu: 'Боевая форма: Облик волка',
    labelEn: 'Battle Form: Wolf',
    descriptionRu: 'КБ 18, 10 вр. ОЗ, скорость 40 фт, Большой размер, удар челюстями 2d8+5.',
    category: 'forms-token',
    rule: {
      key: 'BattleForm',
      label: 'Облик волка',
      overrides: {
        armorClass: { modifier: 18 },
        tempHP: 10,
        size: 'lg',
        speeds: { land: 40 },
        senses: { scent: { acuity: 'imprecise', range: 30 } },
        strikes: {
          jaws: {
            label: 'Челюсти',
            modifier: 14,
            damage: { dice: 2, die: 'd8', damageType: 'piercing', modifier: 5 },
            traits: ['unarmed'],
          },
        },
      },
    },
  },
];

export function validateRuleElementJson(raw: unknown): { ok: boolean; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Rule Element должен быть JSON-объектом.' };
  }
  const key = (raw as Record<string, unknown>).key;
  if (typeof key !== 'string' || !(RULE_ELEMENT_KEYS as readonly string[]).includes(key)) {
    return {
      ok: false,
      error: `Неизвестный ключ Rule Element: "${String(key)}". Ожидается один из ${RULE_ELEMENT_KEYS.length} ключей PF2e.`,
    };
  }
  return { ok: true };
}
