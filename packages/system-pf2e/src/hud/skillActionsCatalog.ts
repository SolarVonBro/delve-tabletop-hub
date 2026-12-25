/**
 * Complete PF2e Remaster Skill Actions & Extra Actions catalog matching Foundry VTT's
 * `reonZ/pf2e-hud` (`src/hud/sidebar/skills/constants.ts` and `src/hud/sidebar/extras/action.ts`).
 *
 * Every action carries its icon, action glyph (`1`/`2`/`3`/`R`/`F`/`P`), RU/EN localized labels, MAP or sub-action variants,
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
  readonly subVariants?: ReadonlyArray<{
    readonly slug: string;
    readonly labelRu: string;
    readonly labelEn: string;
  }>;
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

/**
 * A picture of its own for every action, as in the module. The module takes most of them from the icons
 * of the Foundry core, which are not free; these come from the open set of `foundryvtt/pf2e`.
 */
const ACTION_IMAGES = {
  'administer-first-aid': 'spells/healing-plaster',
  aid: 'spells/inspire-competence',
  'arrest-a-fall': 'spells/feather-fall',
  'avoid-notice': 'spells/face-in-the-crowd',
  balance: 'spells/agile-feet',
  'bon-mot': 'spells/biting-words',
  'borrow-arcane-spell': 'spells/magics-vessel',
  climb: 'spells/spider-climb',
  coerce: 'spells/dominate',
  'command-an-animal': 'spells/animal-messenger',
  'conceal-an-object': 'spells/invisible-item',
  'cover-tracks': 'spells/erase-trail',
  craft: 'equipment/adventuring-gear/artisan-tools',
  'create-a-diversion': 'spells/distracting-chatter',
  'create-forgery': 'spells/imprint-message',
  'decipher-writing': 'spells/comprehend-language',
  demoralize: 'conditions/frightened',
  'disable-device': 'spells/community-repair',
  disarm: 'spells/dancing-blade',
  'earn-income': 'spells/appearance-of-wealth',
  escape: 'spells/freedom-of-movement',
  feint: 'conditions/off-guard',
  'force-open': 'equipment/adventuring-gear/crowbar',
  'gather-information': 'spells/contact-friends',
  'grab-an-edge': 'spells/mage-hand',
  grapple: 'conditions/grabbed',
  hide: 'conditions/hidden',
  'high-jump': 'spells/jump',
  'identify-alchemy': 'equipment/adventuring-gear/alchemists-tools',
  'identify-magic': 'equipment/adventuring-gear/magnifying-glass',
  impersonate: 'spells/illusory-disguise',
  'learn-a-spell': 'equipment/adventuring-gear/writing-set',
  lie: 'spells/glibness',
  'long-jump': 'spells/longstrider',
  'make-an-impression': 'spells/charm',
  'maneuver-in-flight': 'spells/fly',
  'palm-an-object': 'spells/item-facade',
  perform: 'spells/lingering-composition',
  'pick-a-lock': 'equipment/adventuring-gear/thieves-tools',
  'point-out': 'spells/guiding-star',
  'recall-knowledge': 'spells/brain-drain',
  repair: 'equipment/adventuring-gear/repair-kit',
  reposition: 'spells/telekinetic-maneuver',
  request: 'spells/charming-words',
  seek: 'spells/far-sight',
  'sense-direction': 'spells/know-direction',
  'sense-motive': 'spells/discern-lies',
  shove: 'spells/hydraulic-push',
  sneak: 'conditions/undetected',
  squeeze: 'spells/shrink',
  steal: 'spells/efficient-apport',
  subsist: 'spells/create-food',
  swim: 'spells/feet-to-fins',
  track: 'spells/ephemeral-tracking',
  'treat-disease': 'spells/remove-disease',
  'treat-poison': 'spells/extract-poison',
  'treat-wounds': 'spells/delay-affliction',
  trip: 'conditions/clumsy',
  'tumble-through': 'spells/ki-rush',
} as const;

const actionImage = (key: keyof typeof ACTION_IMAGES): string =>
  `./systems/pf2e/icons/${ACTION_IMAGES[key]}.webp`;

const RECALL_KNOWLEDGE: Pf2eSkillActionDef = {
  key: 'recall-knowledge',
  secret: true,
  labelRu: 'Вспомнить знания',
  labelEn: 'Recall Knowledge',
  actionGlyph: '1',
  img: actionImage('recall-knowledge'),
};

const DECIPHER_WRITING: Pf2eSkillActionDef = {
  key: 'decipher-writing',
  secret: true,
  labelRu: 'Расшифровать текст',
  labelEn: 'Decipher Writing',
  actionGlyph: 'P',
  img: actionImage('decipher-writing'),
  requireTrained: true,
};

const IDENTIFY_MAGIC: Pf2eSkillActionDef = {
  key: 'identify-magic',
  secret: true,
  labelRu: 'Опознать магию',
  labelEn: 'Identify Magic',
  actionGlyph: 'P',
  img: actionImage('identify-magic'),
  requireTrained: true,
};

const LEARN_A_SPELL: Pf2eSkillActionDef = {
  key: 'learn-a-spell',
  labelRu: 'Выучить заклинание',
  labelEn: 'Learn a Spell',
  actionGlyph: 'P',
  img: actionImage('learn-a-spell'),
  requireTrained: true,
};

const SUBSIST: Pf2eSkillActionDef = {
  key: 'subsist',
  labelRu: 'Самообеспечение',
  labelEn: 'Subsist',
  actionGlyph: 'P',
  img: actionImage('subsist'),
};

const DISABLE_DEVICE: Pf2eSkillActionDef = {
  key: 'disable-device',
  labelRu: 'Обезвредить устройство',
  labelEn: 'Disable a Device',
  actionGlyph: '2',
  img: actionImage('disable-device'),
  requireTrained: true,
};

/**
 * Full 17-group PF2e Remaster Skill Actions tree (Perception + all 16 Skills).
 */
export const PF2E_SKILL_ACTION_GROUPS: readonly Pf2eSkillActionGroupDef[] = [
  {
    statistic: 'perception',
    actions: [
      {
        key: 'seek',
        secret: true,
        labelRu: 'Поиск',
        labelEn: 'Seek',
        actionGlyph: '1',
        img: actionImage('seek'),
      },
      {
        key: 'sense-motive',
        secret: true,
        labelRu: 'Проницательность',
        labelEn: 'Sense Motive',
        actionGlyph: '1',
        img: actionImage('sense-motive'),
      },
    ],
  },
  {
    statistic: 'acrobatics',
    actions: [
      {
        key: 'balance',
        labelRu: 'Удержание равновесия',
        labelEn: 'Balance',
        actionGlyph: '1',
        img: actionImage('balance'),
      },
      {
        key: 'tumble-through',
        labelRu: 'Проскочить',
        labelEn: 'Tumble Through',
        actionGlyph: '1',
        img: actionImage('tumble-through'),
      },
      {
        key: 'maneuver-in-flight',
        labelRu: 'Маневрирование в полёте',
        labelEn: 'Maneuver in Flight',
        actionGlyph: '1',
        img: actionImage('maneuver-in-flight'),
        requireTrained: true,
      },
      {
        key: 'squeeze',
        labelRu: 'Протиснуться',
        labelEn: 'Squeeze',
        actionGlyph: 'P',
        img: actionImage('squeeze'),
        requireTrained: true,
      },
    ],
  },
  {
    statistic: 'arcana',
    actions: [
      {
        key: 'borrow-arcane-spell',
        labelRu: 'Заимствовать заклинание',
        labelEn: 'Borrow an Arcane Spell',
        actionGlyph: 'P',
        img: actionImage('borrow-arcane-spell'),
        requireTrained: true,
      },
      RECALL_KNOWLEDGE,
      DECIPHER_WRITING,
      IDENTIFY_MAGIC,
      LEARN_A_SPELL,
    ],
  },
  {
    statistic: 'athletics',
    actions: [
      {
        key: 'climb',
        labelRu: 'Карабкаться',
        labelEn: 'Climb',
        actionGlyph: '1',
        img: actionImage('climb'),
      },
      {
        key: 'force-open',
        labelRu: 'Выбить силой',
        labelEn: 'Force Open',
        actionGlyph: '1',
        img: actionImage('force-open'),
        mapAgile: false,
      },
      {
        key: 'grapple',
        labelRu: 'Захват',
        labelEn: 'Grapple',
        actionGlyph: '1',
        img: actionImage('grapple'),
        mapAgile: true,
      },
      {
        key: 'high-jump',
        dc: 30,
        labelRu: 'Прыжок в высоту',
        labelEn: 'High Jump',
        actionGlyph: '2',
        img: actionImage('high-jump'),
      },
      {
        key: 'long-jump',
        dc: 15,
        labelRu: 'Прыжок в длину',
        labelEn: 'Long Jump',
        actionGlyph: '2',
        img: actionImage('long-jump'),
      },
      {
        key: 'reposition',
        labelRu: 'Перемещение',
        labelEn: 'Reposition',
        actionGlyph: '1',
        img: actionImage('reposition'),
        mapAgile: true,
      },
      {
        key: 'shove',
        labelRu: 'Толкнуть',
        labelEn: 'Shove',
        actionGlyph: '1',
        img: actionImage('shove'),
        mapAgile: true,
      },
      {
        key: 'swim',
        labelRu: 'Плыть',
        labelEn: 'Swim',
        actionGlyph: '1',
        img: actionImage('swim'),
      },
      {
        key: 'trip',
        labelRu: 'Сбить с ног',
        labelEn: 'Trip',
        actionGlyph: '1',
        img: actionImage('trip'),
        mapAgile: true,
      },
      {
        key: 'disarm',
        labelRu: 'Обезоружить',
        labelEn: 'Disarm',
        actionGlyph: '1',
        img: actionImage('disarm'),
        requireTrained: true,
        mapAgile: true,
      },
    ],
  },
  {
    statistic: 'crafting',
    actions: [
      {
        key: 'repair',
        labelRu: 'Починка',
        labelEn: 'Repair',
        actionGlyph: 'P',
        img: './systems/pf2e/icons/actions/repair/unknown-item.webp',
      },
      {
        key: 'craft',
        labelRu: 'Создание предмета',
        labelEn: 'Craft',
        actionGlyph: 'P',
        img: './systems/pf2e/icons/actions/craft/unknown-item.webp',
        requireTrained: true,
      },
      {
        key: 'identify-alchemy',
        secret: true,
        labelRu: 'Опознание алхимии',
        labelEn: 'Identify Alchemy',
        actionGlyph: 'P',
        img: actionImage('identify-alchemy'),
        requireTrained: true,
      },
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
        img: actionImage('create-a-diversion'),
        subVariants: [
          { slug: 'distracting-words', labelRu: 'Слова', labelEn: 'Words' },
          { slug: 'gesture', labelRu: 'Жест', labelEn: 'Gesture' },
          { slug: 'trick', labelRu: 'Трюк', labelEn: 'Trick' },
        ],
      },
      {
        key: 'impersonate',
        secret: true,
        labelRu: 'Выдать себя',
        labelEn: 'Impersonate',
        actionGlyph: 'P',
        img: actionImage('impersonate'),
      },
      {
        key: 'lie',
        secret: true,
        labelRu: 'Ложь',
        labelEn: 'Lie',
        actionGlyph: 'P',
        img: actionImage('lie'),
      },
      {
        key: 'feint',
        labelRu: 'Финт',
        labelEn: 'Feint',
        actionGlyph: '1',
        img: actionImage('feint'),
        requireTrained: true,
      },
    ],
  },
  {
    statistic: 'diplomacy',
    actions: [
      {
        key: 'bon-mot',
        labelRu: 'Острота',
        labelEn: 'Bon Mot',
        actionGlyph: '1',
        img: actionImage('bon-mot'),
        requireFeat: 'bon-mot',
      },
      {
        key: 'gather-information',
        secret: true,
        labelRu: 'Сбор сведений',
        labelEn: 'Gather Information',
        actionGlyph: 'P',
        img: actionImage('gather-information'),
      },
      {
        key: 'make-an-impression',
        labelRu: 'Произвести впечатление',
        labelEn: 'Make an Impression',
        actionGlyph: 'P',
        img: actionImage('make-an-impression'),
      },
      {
        key: 'request',
        labelRu: 'Просьба',
        labelEn: 'Request',
        actionGlyph: '1',
        img: actionImage('request'),
      },
    ],
  },
  {
    statistic: 'intimidation',
    actions: [
      {
        key: 'coerce',
        labelRu: 'Принуждение',
        labelEn: 'Coerce',
        actionGlyph: 'P',
        img: actionImage('coerce'),
      },
      {
        key: 'demoralize',
        labelRu: 'Деморализовать',
        labelEn: 'Demoralize',
        actionGlyph: '1',
        img: actionImage('demoralize'),
      },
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
        img: actionImage('administer-first-aid'),
        subVariants: [
          { slug: 'stabilize', labelRu: 'Стабилизировать', labelEn: 'Stabilize' },
          { slug: 'stop-bleeding', labelRu: 'Ост. кровотеч.', labelEn: 'Stop Bleeding' },
        ],
      },
      {
        key: 'treat-disease',
        labelRu: 'Лечение болезни',
        labelEn: 'Treat Disease',
        actionGlyph: 'P',
        img: actionImage('treat-disease'),
        requireTrained: true,
      },
      {
        key: 'treat-poison',
        labelRu: 'Лечение яда',
        labelEn: 'Treat Poison',
        actionGlyph: '1',
        img: actionImage('treat-poison'),
        requireTrained: true,
      },
      {
        key: 'treat-wounds',
        labelRu: 'Лечить раны',
        labelEn: 'Treat Wounds',
        actionGlyph: 'P',
        img: actionImage('treat-wounds'),
        requireTrained: true,
      },
      RECALL_KNOWLEDGE,
    ],
  },
  {
    statistic: 'nature',
    actions: [
      {
        key: 'command-an-animal',
        labelRu: 'Команда животному',
        labelEn: 'Command an Animal',
        actionGlyph: '1',
        img: actionImage('command-an-animal'),
      },
      {
        key: 'treat-wounds',
        labelRu: 'Лечить раны (природная медицина)',
        labelEn: 'Treat Wounds (Natural Medicine)',
        actionGlyph: 'P',
        img: actionImage('treat-wounds'),
        requireTrained: true,
        requireFeat: 'natural-medicine',
      },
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
        img: actionImage('perform'),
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
      {
        key: 'create-forgery',
        secret: true,
        dc: 20,
        labelRu: 'Подделка',
        labelEn: 'Create Forgery',
        actionGlyph: 'P',
        img: actionImage('create-forgery'),
        requireTrained: true,
      },
      RECALL_KNOWLEDGE,
      SUBSIST,
      DECIPHER_WRITING,
    ],
  },
  {
    statistic: 'stealth',
    actions: [
      {
        key: 'avoid-notice',
        labelRu: 'Избегать обнаружения',
        labelEn: 'Avoid Notice',
        actionGlyph: 'P',
        img: actionImage('avoid-notice'),
      },
      {
        key: 'conceal-an-object',
        secret: true,
        labelRu: 'Спрятать предмет',
        labelEn: 'Conceal an Object',
        actionGlyph: '1',
        img: actionImage('conceal-an-object'),
      },
      {
        key: 'hide',
        secret: true,
        labelRu: 'Спрятаться',
        labelEn: 'Hide',
        actionGlyph: '1',
        img: actionImage('hide'),
      },
      {
        key: 'sneak',
        secret: true,
        labelRu: 'Красться',
        labelEn: 'Sneak',
        actionGlyph: '1',
        img: actionImage('sneak'),
      },
    ],
  },
  {
    statistic: 'survival',
    actions: [
      {
        key: 'sense-direction',
        secret: true,
        labelRu: 'Ориентирование',
        labelEn: 'Sense Direction',
        actionGlyph: 'P',
        img: actionImage('sense-direction'),
      },
      SUBSIST,
      {
        key: 'cover-tracks',
        labelRu: 'Замести следы',
        labelEn: 'Cover Tracks',
        actionGlyph: 'P',
        img: actionImage('cover-tracks'),
        requireTrained: true,
      },
      {
        key: 'track',
        labelRu: 'Выслеживание',
        labelEn: 'Track',
        actionGlyph: 'P',
        img: actionImage('track'),
        requireTrained: true,
      },
    ],
  },
  {
    statistic: 'thievery',
    actions: [
      {
        key: 'palm-an-object',
        labelRu: 'Утаить предмет',
        labelEn: 'Palm an Object',
        actionGlyph: '1',
        img: actionImage('palm-an-object'),
      },
      {
        key: 'steal',
        labelRu: 'Кража',
        labelEn: 'Steal',
        actionGlyph: '1',
        img: actionImage('steal'),
      },
      DISABLE_DEVICE,
      {
        key: 'pick-a-lock',
        labelRu: 'Взлом замка',
        labelEn: 'Pick a Lock',
        actionGlyph: '2',
        img: actionImage('pick-a-lock'),
        requireTrained: true,
      },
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
  {
    key: 'aid',
    labelRu: 'Помощь',
    labelEn: 'Aid',
    actionGlyph: 'R',
    img: actionImage('aid'),
    actionId: 'alternates:extra:aid',
    dc: 15,
  },
  {
    key: 'recall-knowledge',
    labelRu: 'Вспомнить знания',
    labelEn: 'Recall Knowledge',
    actionGlyph: '1',
    img: actionImage('recall-knowledge'),
    actionId: 'roll-recall-knowledge',
  },
  {
    key: 'arrest-a-fall',
    labelRu: 'Мягкое приземление',
    labelEn: 'Arrest a Fall',
    actionGlyph: 'R',
    img: actionImage('arrest-a-fall'),
    actionId: 'roll-arrest-fall',
  },
  {
    key: 'grab-an-edge',
    labelRu: 'Удержаться за край',
    labelEn: 'Grab an Edge',
    actionGlyph: 'R',
    img: actionImage('grab-an-edge'),
    actionId: 'roll-grab-edge',
  },
  {
    key: 'escape',
    labelRu: 'Освобождение',
    labelEn: 'Escape',
    actionGlyph: '1',
    img: actionImage('escape'),
    actionId: 'roll-escape',
  },
  {
    key: 'point-out',
    labelRu: 'Указать на цель',
    labelEn: 'Point Out',
    actionGlyph: '1',
    img: actionImage('point-out'),
    actionId: 'post-point-out',
  },
  {
    key: 'earn-income',
    labelRu: 'Заработать деньги',
    labelEn: 'Earn Income',
    actionGlyph: 'P',
    img: actionImage('earn-income'),
    actionId: 'earn-income',
  },
];
