/**
 * Complete PF2e Remaster Skill Actions & Extra Actions catalog matching Foundry VTT's
 * `reonZ/pf2e-hud` (`src/hud/sidebar/skills/constants.ts` and `src/hud/sidebar/extras/action.ts`).
 *
 * Every action carries its official Foundry PF2e icon (`./systems/pf2e/icons/actions/...`),
 * action glyph (`1`/`2`/`3`/`R`/`F`/`P`), RU/EN localized labels, MAP or sub-action variants,
 * and `requireTrained` flag.
 */

export type Pf2eActionGlyph = '1' | '2' | '3' | 'R' | 'F' | 'P';

export interface Pf2eSkillActionDef {
  readonly key: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly actionGlyph: Pf2eActionGlyph;
  readonly img: string;
  readonly requireTrained?: boolean;
  /** True for attack-trait maneuvers that take MAP (e.g. Grapple, Trip, Shove, Disarm, Reposition, Force Open). */
  readonly mapAgile?: boolean | null;
  /** Secret check: only the GM sees the result. */
  readonly secret?: boolean;
  /** Fixed DC of the action. */
  readonly dc?: number;
  /** Slug of the feat without which the action is not listed (Bon Mot, Natural Medicine). */
  readonly requireFeat?: string;
  /** Sub-action variants (e.g. Create a Diversion: Words/Gesture/Trick; Administer First Aid: Stabilize/Stop Bleeding). */
  readonly subVariants?: ReadonlyArray<{ readonly slug: string; readonly labelRu: string; readonly labelEn: string }>;
}

export interface Pf2eSkillActionGroupDef {
  readonly statistic: string;
  readonly actions: readonly Pf2eSkillActionDef[];
}

export function foundryActionIcon(glyph: Pf2eActionGlyph): string {
  switch (glyph) {
    case '1':
      return './systems/pf2e/icons/actions/OneAction.webp';
    case '2':
      return './systems/pf2e/icons/actions/TwoActions.webp';
    case '3':
      return './systems/pf2e/icons/actions/ThreeActions.webp';
    case 'R':
      return './systems/pf2e/icons/actions/Reaction.webp';
    case 'F':
      return './systems/pf2e/icons/actions/FreeAction.webp';
    default:
      return './systems/pf2e/icons/actions/Passive.webp';
  }
}

const RECALL_KNOWLEDGE: Pf2eSkillActionDef = {
  key: 'recall-knowledge', secret: true,
  labelRu: 'Вспомнить знания',
  labelEn: 'Recall Knowledge',
  actionGlyph: '1',
  img: foundryActionIcon('1'),
};

const DECIPHER_WRITING: Pf2eSkillActionDef = {
  key: 'decipher-writing', secret: true,
  labelRu: 'Расшифровать текст',
  labelEn: 'Decipher Writing',
  actionGlyph: 'P',
  img: foundryActionIcon('P'),
  requireTrained: true,
};

const IDENTIFY_MAGIC: Pf2eSkillActionDef = {
  key: 'identify-magic', secret: true,
  labelRu: 'Опознать магию',
  labelEn: 'Identify Magic',
  actionGlyph: 'P',
  img: foundryActionIcon('P'),
  requireTrained: true,
};

const LEARN_A_SPELL: Pf2eSkillActionDef = {
  key: 'learn-a-spell',
  labelRu: 'Выучить заклинание',
  labelEn: 'Learn a Spell',
  actionGlyph: 'P',
  img: foundryActionIcon('P'),
  requireTrained: true,
};

const SUBSIST: Pf2eSkillActionDef = {
  key: 'subsist',
  labelRu: 'Самообеспечение',
  labelEn: 'Subsist',
  actionGlyph: 'P',
  img: foundryActionIcon('P'),
};

const DISABLE_DEVICE: Pf2eSkillActionDef = {
  key: 'disable-device',
  labelRu: 'Обезвредить устройство',
  labelEn: 'Disable a Device',
  actionGlyph: '2',
  img: foundryActionIcon('2'),
  requireTrained: true,
};

/**
 * Full 17-group PF2e Remaster Skill Actions tree (Perception + all 16 Skills).
 */
export const PF2E_SKILL_ACTION_GROUPS: readonly Pf2eSkillActionGroupDef[] = [
  {
    statistic: 'perception',
    actions: [
      { key: 'seek', secret: true, labelRu: 'Поиск', labelEn: 'Seek', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'sense-motive', secret: true, labelRu: 'Проницательность', labelEn: 'Sense Motive', actionGlyph: '1', img: foundryActionIcon('1') },
    ],
  },
  {
    statistic: 'acrobatics',
    actions: [
      { key: 'balance', labelRu: 'Удержание равновесия', labelEn: 'Balance', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'tumble-through', labelRu: 'Проскочить', labelEn: 'Tumble Through', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'maneuver-in-flight', labelRu: 'Маневрирование в полёте', labelEn: 'Maneuver in Flight', actionGlyph: '1', img: foundryActionIcon('1'), requireTrained: true },
      { key: 'squeeze', labelRu: 'Протиснуться', labelEn: 'Squeeze', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
    ],
  },
  {
    statistic: 'arcana',
    actions: [
      { key: 'borrow-arcane-spell', labelRu: 'Заимствовать заклинание', labelEn: 'Borrow an Arcane Spell', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
      RECALL_KNOWLEDGE,
      DECIPHER_WRITING,
      IDENTIFY_MAGIC,
      LEARN_A_SPELL,
    ],
  },
  {
    statistic: 'athletics',
    actions: [
      { key: 'climb', labelRu: 'Карабкаться', labelEn: 'Climb', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'force-open', labelRu: 'Выбить силой', labelEn: 'Force Open', actionGlyph: '1', img: foundryActionIcon('1'), mapAgile: false },
      { key: 'grapple', labelRu: 'Захват', labelEn: 'Grapple', actionGlyph: '1', img: foundryActionIcon('1'), mapAgile: true },
      { key: 'high-jump', dc: 30, labelRu: 'Прыжок в высоту', labelEn: 'High Jump', actionGlyph: '2', img: foundryActionIcon('2') },
      { key: 'long-jump', dc: 15, labelRu: 'Прыжок в длину', labelEn: 'Long Jump', actionGlyph: '2', img: foundryActionIcon('2') },
      { key: 'reposition', labelRu: 'Перемещение', labelEn: 'Reposition', actionGlyph: '1', img: foundryActionIcon('1'), mapAgile: true },
      { key: 'shove', labelRu: 'Толкнуть', labelEn: 'Shove', actionGlyph: '1', img: foundryActionIcon('1'), mapAgile: true },
      { key: 'swim', labelRu: 'Плыть', labelEn: 'Swim', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'trip', labelRu: 'Сбить с ног', labelEn: 'Trip', actionGlyph: '1', img: foundryActionIcon('1'), mapAgile: true },
      { key: 'disarm', labelRu: 'Обезоружить', labelEn: 'Disarm', actionGlyph: '1', img: foundryActionIcon('1'), requireTrained: true, mapAgile: true },
    ],
  },
  {
    statistic: 'crafting',
    actions: [
      { key: 'repair', labelRu: 'Починка', labelEn: 'Repair', actionGlyph: 'P', img: './systems/pf2e/icons/actions/repair/unknown-item.webp' },
      { key: 'craft', labelRu: 'Создание предмета', labelEn: 'Craft', actionGlyph: 'P', img: './systems/pf2e/icons/actions/craft/unknown-item.webp', requireTrained: true },
      { key: 'identify-alchemy', secret: true, labelRu: 'Опознание алхимии', labelEn: 'Identify Alchemy', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
      RECALL_KNOWLEDGE,
    ],
  },
  {
    statistic: 'deception',
    actions: [
      {
        key: 'create-a-diversion',
        labelRu: 'Создать отвлечение',
        labelEn: 'Create a Diversion',
        actionGlyph: '1',
        img: foundryActionIcon('1'),
        subVariants: [
          { slug: 'distracting-words', labelRu: 'Слова', labelEn: 'Words' },
          { slug: 'gesture', labelRu: 'Жест', labelEn: 'Gesture' },
          { slug: 'trick', labelRu: 'Трюк', labelEn: 'Trick' },
        ],
      },
      { key: 'impersonate', secret: true, labelRu: 'Выдать себя', labelEn: 'Impersonate', actionGlyph: 'P', img: foundryActionIcon('P') },
      { key: 'lie', secret: true, labelRu: 'Ложь', labelEn: 'Lie', actionGlyph: 'P', img: foundryActionIcon('P') },
      { key: 'feint', labelRu: 'Финт', labelEn: 'Feint', actionGlyph: '1', img: foundryActionIcon('1'), requireTrained: true },
    ],
  },
  {
    statistic: 'diplomacy',
    actions: [
      { key: 'bon-mot', labelRu: 'Острота', labelEn: 'Bon Mot', actionGlyph: '1', img: foundryActionIcon('1'), requireFeat: 'bon-mot' },
      { key: 'gather-information', secret: true, labelRu: 'Сбор сведений', labelEn: 'Gather Information', actionGlyph: 'P', img: foundryActionIcon('P') },
      { key: 'make-an-impression', labelRu: 'Произвести впечатление', labelEn: 'Make an Impression', actionGlyph: 'P', img: foundryActionIcon('P') },
      { key: 'request', labelRu: 'Просьба', labelEn: 'Request', actionGlyph: '1', img: foundryActionIcon('1') },
    ],
  },
  {
    statistic: 'intimidation',
    actions: [
      { key: 'coerce', labelRu: 'Принуждение', labelEn: 'Coerce', actionGlyph: 'P', img: foundryActionIcon('P') },
      { key: 'demoralize', labelRu: 'Деморализовать', labelEn: 'Demoralize', actionGlyph: '1', img: foundryActionIcon('1') },
    ],
  },
  {
    statistic: 'medicine',
    actions: [
      {
        key: 'administer-first-aid',
        labelRu: 'Первая помощь',
        labelEn: 'Administer First Aid',
        actionGlyph: '2',
        img: foundryActionIcon('2'),
        subVariants: [
          { slug: 'stabilize', labelRu: 'Стабилизировать', labelEn: 'Stabilize' },
          { slug: 'stop-bleeding', labelRu: 'Ост. кровотеч.', labelEn: 'Stop Bleeding' },
        ],
      },
      { key: 'treat-disease', labelRu: 'Лечение болезни', labelEn: 'Treat Disease', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
      { key: 'treat-poison', labelRu: 'Лечение яда', labelEn: 'Treat Poison', actionGlyph: '1', img: foundryActionIcon('1'), requireTrained: true },
      { key: 'treat-wounds', labelRu: 'Лечить раны', labelEn: 'Treat Wounds', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
      RECALL_KNOWLEDGE,
    ],
  },
  {
    statistic: 'nature',
    actions: [
      { key: 'command-an-animal', labelRu: 'Команда животному', labelEn: 'Command an Animal', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'treat-wounds', labelRu: 'Лечить раны (природная медицина)', labelEn: 'Treat Wounds (Natural Medicine)', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true, requireFeat: 'natural-medicine' },
      RECALL_KNOWLEDGE,
      IDENTIFY_MAGIC,
      LEARN_A_SPELL,
    ],
  },
  {
    statistic: 'occultism',
    actions: [RECALL_KNOWLEDGE, DECIPHER_WRITING, IDENTIFY_MAGIC, LEARN_A_SPELL],
  },
  {
    statistic: 'performance',
    actions: [
      {
        key: 'perform',
        labelRu: 'Выступление',
        labelEn: 'Perform',
        actionGlyph: '1',
        img: foundryActionIcon('1'),
        subVariants: [
          { slug: 'acting', labelRu: 'Игра', labelEn: 'Acting' },
          { slug: 'comedy', labelRu: 'Комедия', labelEn: 'Comedy' },
          { slug: 'dance', labelRu: 'Танец', labelEn: 'Dance' },
          { slug: 'oratory', labelRu: 'Оратор', labelEn: 'Oratory' },
          { slug: 'singing', labelRu: 'Пение', labelEn: 'Singing' },
          { slug: 'keyboards', labelRu: 'Клавишные', labelEn: 'Keyboards' },
          { slug: 'percussion', labelRu: 'Ударные', labelEn: 'Percussion' },
          { slug: 'strings', labelRu: 'Струнные', labelEn: 'Strings' },
          { slug: 'winds', labelRu: 'Духовые', labelEn: 'Winds' },
        ],
      },
    ],
  },
  {
    statistic: 'religion',
    actions: [RECALL_KNOWLEDGE, DECIPHER_WRITING, IDENTIFY_MAGIC, LEARN_A_SPELL],
  },
  {
    statistic: 'society',
    actions: [
      { key: 'create-forgery', secret: true, dc: 20, labelRu: 'Подделка', labelEn: 'Create Forgery', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
      RECALL_KNOWLEDGE,
      SUBSIST,
      DECIPHER_WRITING,
    ],
  },
  {
    statistic: 'stealth',
    actions: [
      { key: 'avoid-notice', labelRu: 'Избегать обнаружения', labelEn: 'Avoid Notice', actionGlyph: 'P', img: foundryActionIcon('P') },
      { key: 'conceal-an-object', secret: true, labelRu: 'Спрятать предмет', labelEn: 'Conceal an Object', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'hide', secret: true, labelRu: 'Спрятаться', labelEn: 'Hide', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'sneak', secret: true, labelRu: 'Красться', labelEn: 'Sneak', actionGlyph: '1', img: foundryActionIcon('1') },
    ],
  },
  {
    statistic: 'survival',
    actions: [
      { key: 'sense-direction', secret: true, labelRu: 'Ориентирование', labelEn: 'Sense Direction', actionGlyph: 'P', img: foundryActionIcon('P') },
      SUBSIST,
      { key: 'cover-tracks', labelRu: 'Замести следы', labelEn: 'Cover Tracks', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
      { key: 'track', labelRu: 'Выслеживание', labelEn: 'Track', actionGlyph: 'P', img: foundryActionIcon('P'), requireTrained: true },
    ],
  },
  {
    statistic: 'thievery',
    actions: [
      { key: 'palm-an-object', labelRu: 'Утаить предмет', labelEn: 'Palm an Object', actionGlyph: '1', img: foundryActionIcon('1') },
      { key: 'steal', labelRu: 'Кража', labelEn: 'Steal', actionGlyph: '1', img: foundryActionIcon('1') },
      DISABLE_DEVICE,
      { key: 'pick-a-lock', labelRu: 'Взлом замка', labelEn: 'Pick a Lock', actionGlyph: '2', img: foundryActionIcon('2'), requireTrained: true },
    ],
  },
];

/** Official PF2e HUD Extras Sidebar Actions (exact `src/hud/sidebar/extras/action.ts`). */
export const PF2E_EXTRA_ACTIONS: ReadonlyArray<{
  readonly key: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly actionGlyph: Pf2eActionGlyph;
  readonly img: string;
  readonly actionId: string;
  readonly dc?: number;
}> = [
  { key: 'aid', labelRu: 'Помощь', labelEn: 'Aid', actionGlyph: 'R', img: foundryActionIcon('R'), actionId: 'alternates:extra:aid', dc: 15 },
  { key: 'recall-knowledge', labelRu: 'Вспомнить знания', labelEn: 'Recall Knowledge', actionGlyph: '1', img: foundryActionIcon('1'), actionId: 'roll-recall-knowledge' },
  { key: 'arrest-a-fall', labelRu: 'Мягкое приземление', labelEn: 'Arrest a Fall', actionGlyph: 'R', img: foundryActionIcon('R'), actionId: 'roll-arrest-fall' },
  { key: 'grab-an-edge', labelRu: 'Удержаться за край', labelEn: 'Grab an Edge', actionGlyph: 'R', img: foundryActionIcon('R'), actionId: 'roll-grab-edge' },
  { key: 'escape', labelRu: 'Освобождение', labelEn: 'Escape', actionGlyph: '1', img: foundryActionIcon('1'), actionId: 'roll-escape' },
  { key: 'point-out', labelRu: 'Указать на цель', labelEn: 'Point Out', actionGlyph: '1', img: foundryActionIcon('1'), actionId: 'post-point-out' },
  { key: 'earn-income', labelRu: 'Заработать деньги', labelEn: 'Earn Income', actionGlyph: 'P', img: foundryActionIcon('P'), actionId: 'earn-income' },
];
