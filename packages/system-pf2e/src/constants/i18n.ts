import type { MessageDictionary } from '@delve/shared';
import { LANGUAGE_LABELS } from './languages.js';

/** Languages that may be the common one of a campaign. */
const commonLanguages = (locale: 'ru' | 'en'): Record<string, string> =>
  Object.fromEntries(
    Object.entries(LANGUAGE_LABELS)
      .filter(([slug]) => slug !== 'common')
      .map(([slug, label]) => [slug, label[locale]]),
  );

export const PF2E_I18N_RU: MessageDictionary = {
  pf2e: {
    settings: {
      proficiencyWithoutLevel: {
        name: 'Мастерство без уровня (Proficiency Without Level)',
        hint: 'Убирает уровень из бонусов мастерства и КС: слабые существа остаются опасными дольше.',
      },
      automaticBonusProgression: {
        name: 'Автоматическая прогрессия бонусов (ABP)',
        hint: 'Руны потенции, удара, защиты и стойкости заменяются бонусами по уровню персонажа.',
      },
      freeArchetype: {
        name: 'Свободный архетип (Free Archetype)',
        hint: 'Дополнительная черта архетипа на каждом чётном уровне.',
      },
      gradualAbilityBoosts: {
        name: 'Постепенное повышение характеристик',
        hint: 'Повышения характеристик даются по одному на уровнях вместо четырёх сразу.',
      },
      stamina: {
        name: 'Выносливость (Stamina)',
        hint: 'Очки выносливости и решимости отдельно от очков здоровья.',
      },
      dualClass: {
        name: 'Двойной класс (Dual Class)',
        hint: 'Персонаж берёт два класса и объединяет их владения.',
      },
      ancestryParagon: {
        name: 'Образец родословной (Ancestry Paragon)',
        hint: 'Две черты родословной на 1 уровне и по одной на каждом следующем нечётном: 11 к 20 уровню.',
      },
      minimumRulesUI: {
        name: 'Доступ к правилам предметов (Rule Elements)',
        hint: 'Минимальная роль, с которой в листах предметов видна вкладка правил.',
        choices: { '1': 'Игрок', '2': 'Доверенный игрок', '3': 'Помощник мастера', '4': 'Мастер' },
      },
      mythic: {
        name: 'Мифические правила (Mythic)',
        hint: 'Персонажи получают мифические призвания, черты и предназначения, а мифические очки заменяют очки героизма. При альтернативном развитии мифический ранг растёт отдельно от уровня.',
        choices: {
          disabled: 'Выключены',
          enabled: 'Включены',
          'variant-tiers': 'Альтернативное мифическое развитие',
        },
      },
      campaignFeats: {
        name: 'Черты кампании',
        hint: 'Добавляет на листы персонажей раздел для черт, которые даёт кампания.',
      },
      commonLanguage: {
        name: 'Общий язык кампании',
        hint: 'Язык, который в этих краях называют общим. Персонажу, который знает общий, он не считается ещё одним языком.',
        choices: { none: 'Не задан', ...commonLanguages('ru') },
      },
      metagameShowDcs: {
        name: 'Показывать КС игрокам',
        hint: 'Карточки бросков показывают игрокам КС и КБ существ, которыми не владеют игроки.',
      },
      metagameShowResults: {
        name: 'Показывать исход проверок',
        hint: 'Игроки видят степень успеха проверок: критический успех, успех, провал или критический провал.',
      },
      metagameShowBreakdowns: {
        name: 'Показывать разбор бросков',
        hint: 'Игроки видят модификаторы и формулы бросков существ, которыми управляет мастер.',
      },
      metagameSecretChecks: {
        name: 'Показывать тайные проверки',
        hint: 'Игроки видят в чате броски с признаком «Тайное».',
      },
      metagameSecretDamage: {
        name: 'Скрывать полученный урон',
        hint: 'Сообщения о полученном уроне и лечении токенов, которыми не владеют игроки, видит только мастер.',
      },
      metagameSecretCondition: {
        name: 'Скрывать изменения состояний',
        hint: 'Сообщения об изменении состояний НИП и других существ, которыми не владеют игроки, видит только мастер.',
      },
      showPartyStats: {
        name: 'Показывать статистику отряда игрокам',
        hint: 'Если включено, игроки видят вкладку «Обзор», а также общую казну, вес и сводки участников отряда.',
      },
      activeParty: {
        name: 'Активный отряд',
        hint: 'ID активного отряда мира.',
      },
      automateActionResults: {
        name: 'Применять результаты действий',
        hint: 'Захват, Деморализация, Финт и другие действия сразу накладывают состояния и эффекты на цель. Без настройки мастер применяет их кнопкой в чате.',
      },
      rulesBasedVision: {
        name: 'Зрение по правилам PF2e (RBV)',
        hint: 'Автоматически синхронизирует чувства существа (тёмное зрение, слепота, вибрация) с обзором токена.',
      },
      tokensAutoscale: {
        name: 'Автомасштаб маленьких токенов (0.8×)',
        hint: 'Токены малого размера (Small) автоматически масштабируются до 0.8.',
      },
      identifyMagicModifier: {
        name: 'Опознание магии: чужая традиция',
        hint: 'Насколько выше КС опознания магического предмета для навыка, не связанного с его традицией.',
        choices: { '0': '0', '2': '+2', '5': '+5', '10': '+10' },
      },
      partyVision: {
        name: 'Общее зрение партии',
        hint: 'Игроки видят карту глазами всех союзных токенов партии.',
      },
      iwr: {
        name: 'Иммунитеты, слабости и сопротивления',
        hint: 'Урон, который наносят существу, пересчитывается с учётом его иммунитетов, слабостей и сопротивлений.',
      },
      removeExpiredEffects: {
        name: 'Удалять истёкшие эффекты',
        hint: 'Истёкшие эффекты снимаются с актёров автоматически (мастер должен быть в игре).',
      },
      flankingDetection: {
        name: 'Автоопределение фланкирования',
        hint: 'Автоматически определяет фланкирование и штраф −2 к КБ цели.',
      },
      encumbrance: {
        name: 'Перегрузка',
        hint: 'Существо, которое несёт больше своего предела, автоматически получает состояние «Перегружен».',
      },
      critRule: {
        name: 'Правило критического урона',
        hint: 'Что удваивает критическое попадание.',
        choices: { doubledamage: 'Удвоение урона', doubledice: 'Удвоение количества костей урона' },
      },
      automaticFlatChecks: {
        name: 'Плоские проверки перед атакой',
        hint: 'Атака по скрытой или невидимой цели сначала бросает плоскую проверку: при провале атака промахивается. Когда выключено, плоскую проверку бросают вручную.',
      },
      lootableNPCs: {
        name: 'Обыск погибших НИП',
        hint: 'После гибели НИП игроки могут забирать их вещи.',
      },
      reachEnforcement: {
        name: 'Проверка зоны досягаемости',
        hint: 'Ограничить взаимодействие игроков с объектами на карте их зоной досягаемости.',
        choices: {
          corpses: 'Трупы',
          doors: 'Двери',
          loot: 'Сокровища',
          merchants: 'Торговцы и обмен',
        },
      },
      statusEffectShowCombatMessage: {
        name: 'Показывать состояния в бою',
        hint: 'Отправлять в чат состояния участника боя каждый ход.',
      },
      turnAutomation: {
        name: 'Помощь с ходами',
        hint: 'В начале хода списывает «Ошеломлён», считает доступные действия и бросает проверку восстановления при смерти. В конце хода уменьшает «Напуган» на 1.',
      },
      deathIcon: {
        name: 'Иконка смерти',
        hint: 'Чем отмечать мёртвых существ на карте. Пусто: череп из системы.',
      },
      actorsDeadAtZero: {
        name: 'Смерть при 0 ОЗ',
        hint: 'Помечает существо поверженным, когда урон опускает его ОЗ до 0. Персонажи игроков погибают так только от эффекта смерти или огромного урона.',
        choices: {
          neither: 'Никого',
          npcsOnly: 'Только NPC',
          both: 'NPC и персонажей игроков',
        },
      },
      tokenSetsNameVisibility: {
        name: 'Имя видно, только если его показывает токен',
        hint: 'Если игроки не видят имя над токеном, оно скрыто от них и в трекере боя, и в чате.',
      },
      showEffectPanel: {
        name: 'Панель эффектов (справа сверху)',
        hint: 'Показывать вертикальную панель активных состояний, недугов и эффектов.',
      },
      distanceDisplay: {
        name: 'Линия дистанции при наведении',
        hint: 'Когда показывать дистанцию и линию до наведённого токена.',
        choices: { always: 'Всегда', encounters: 'Только в бою', never: 'Никогда' },
      },
    },
    systemName: 'Pathfinder 2e Remaster',
    actorTypes: {
      character: 'Персонаж',
      npc: 'Существо / NPC',
      hazard: 'Опасность / Ловушка',
      loot: 'Сундук / Торговец',
      vehicle: 'Транспорт',
      familiar: 'Фамильяр',
      party: 'Партия',
    },
    itemTypes: {
      weapon: 'Оружие',
      armor: 'Броня',
      shield: 'Щит',
      equipment: 'Снаряжение',
      consumable: 'Расходник',
      ammo: 'Боеприпасы',
      book: 'Книга',
      backpack: 'Контейнер / Рюкзак',
      treasure: 'Сокровище / Монеты',
      kit: 'Набор',
      spell: 'Заклинание',
      spellcastingEntry: 'Источник магии',
      feat: 'Черта',
      ancestry: 'Родословная',
      heritage: 'Наследие',
      background: 'Предыстория',
      class: 'Класс',
      deity: 'Божество',
      action: 'Действие',
      condition: 'Состояние',
      effect: 'Эффект',
      affliction: 'Недуг (Болезнь / Яд / Проклятие)',
      lore: 'Знание',
      melee: 'Удар существа',
      campaignFeature: 'Особенность кампании',
    },
    attributes: {
      str: 'Сила',
      dex: 'Ловкость',
      con: 'Выносливость',
      int: 'Интеллект',
      wis: 'Мудрость',
      cha: 'Харизма',
    },
    saves: {
      fortitude: 'Стойкость',
      reflex: 'Реакция',
      will: 'Воля',
    },
    stats: {
      ac: 'Класс Брони',
      perception: 'Внимание',
      hp: 'ОЗ',
      classDc: 'КС класса',
      bulk: 'Нагрузка',
      encumbered: 'Перегружен',
      invested: 'Вложенные предметы',
    },
    modifierTypes: {
      ability: 'Характеристика',
      proficiency: 'Мастерство',
      status: 'Статус',
      circumstance: 'Обстоятельства',
      item: 'Предмет',
      untyped: 'Без типа',
    },
    suppression: {
      disabled: 'Отключён вручную',
      predicateFailed: 'Предикат не выполнен',
      stackingBonus: 'Перебит большим бонусом того же типа',
      stackingPenalty: 'Перебит большим штрафом того же типа',
    },
    inspector: {
      title: 'Инспектор броска PF2e',
      total: 'Итого',
      applied: 'Применено',
      suppressed: 'Подавлено',
      options: 'Активные опции (RollOptions)',
    },
  },
};

export const PF2E_I18N_EN: MessageDictionary = {
  pf2e: {
    settings: {
      proficiencyWithoutLevel: {
        name: 'Proficiency Without Level',
        hint: 'Removes level from proficiency bonuses and DCs: weaker creatures stay dangerous for longer.',
      },
      automaticBonusProgression: {
        name: 'Automatic Bonus Progression',
        hint: 'Potency, striking, resilient and armor runes are replaced by level-based bonuses.',
      },
      freeArchetype: {
        name: 'Free Archetype',
        hint: 'An extra archetype feat at every even level.',
      },
      gradualAbilityBoosts: {
        name: 'Gradual Ability Boosts',
        hint: 'Ability boosts arrive one per level instead of four at once.',
      },
      stamina: {
        name: 'Stamina',
        hint: 'Stamina and Resolve Points separate from Hit Points.',
      },
      dualClass: {
        name: 'Dual Class',
        hint: 'A character takes two classes and merges their proficiencies.',
      },
      ancestryParagon: {
        name: 'Ancestry Paragon',
        hint: 'Two ancestry feats at 1st level and one at every odd level after it: 11 by 20th level.',
      },
      minimumRulesUI: {
        name: 'Minimum Rule Elements Access Role',
        hint: 'The minimum role required to see and utilize the rule elements panel on item sheets.',
        choices: { '1': 'Player', '2': 'Trusted Player', '3': 'Assistant GM', '4': 'Game Master' },
      },
      mythic: {
        name: 'Mythic Rules',
        hint: 'Characters get mythic callings, feats and destinies, and Mythic Points take the place of Hero Points. With the alternate progression the mythic tier grows apart from the level.',
        choices: {
          disabled: 'Disabled',
          enabled: 'Enabled',
          'variant-tiers': 'Alternate Mythic Progression',
        },
      },
      campaignFeats: {
        name: 'Campaign Feats',
        hint: 'Adds a section to all character sheets for the feats of the campaign.',
      },
      commonLanguage: {
        name: 'Common Language of the Campaign',
        hint: 'The language that people of the region call Common. For a character who knows Common it does not count as one more language.',
        choices: { none: 'Not set', ...commonLanguages('en') },
      },
      metagameShowDcs: {
        name: 'Show DCs to players',
        hint: 'Roll cards show players the DC and the AC of creatures that no player owns.',
      },
      metagameShowResults: {
        name: 'Show Check Outcomes',
        hint: 'Players can see the degree of success of checks: critical success, success, failure or critical failure.',
      },
      metagameShowBreakdowns: {
        name: 'Show Roll Breakdowns',
        hint: 'Players can see the modifiers and formulas of rolls made by creatures of the GM.',
      },
      metagameSecretChecks: {
        name: 'Show Secret Checks',
        hint: 'Players can see rolls with the Secret trait in chat.',
      },
      metagameSecretDamage: {
        name: 'Hide Damage-Taken Message',
        hint: 'Only the GM can see the damage and healing taken messages of tokens not owned by a player.',
      },
      metagameSecretCondition: {
        name: 'Hide Condition Update Message',
        hint: 'Only the GM can see the condition update messages for NPCs and other non-player-owned actors.',
      },
      showPartyStats: {
        name: 'Show Party Stats to Players',
        hint: 'When enabled, players can view the Overview tab and member statistics, wealth, and bulk on the party sheet.',
      },
      activeParty: {
        name: 'Active Party',
        hint: 'ID of the active party in this world.',
      },
      automateActionResults: {
        name: 'Apply Action Results',
        hint: 'Grapple, Demoralize, Feint and other actions put conditions and effects on the target at once. When off, the GM applies them with a button in the chat.',
      },
      rulesBasedVision: {
        name: 'Rules-Based Vision (RBV)',
        hint: 'Automatically syncs creature senses (darkvision, blinded, tremorsense) to token sight.',
      },
      tokensAutoscale: {
        name: 'Autoscale Small Tokens (0.8×)',
        hint: 'Small creatures automatically scale to 0.8× on the grid.',
      },
      identifyMagicModifier: {
        name: 'Identify Magic Skill Modifier',
        hint: 'How much harder it is to identify a magic item with a skill that does not match its tradition.',
        choices: { '0': '0', '2': '+2', '5': '+5', '10': '+10' },
      },
      partyVision: {
        name: 'Shared Party Vision',
        hint: 'Players see through all friendly party tokens.',
      },
      iwr: {
        name: 'Immunities, Weaknesses, & Resistances',
        hint: "When applying damage to an actor, adjust its value according to the actor's immunities, weaknesses, and resistances.",
      },
      removeExpiredEffects: {
        name: 'Remove Expired Effects',
        hint: 'Expired effects are automatically removed from actors (requires a GM to be logged in).',
      },
      flankingDetection: {
        name: 'Automatic Flanking Detection',
        hint: 'Automatically evaluates flanking geometry and Off-Guard (−2 AC).',
      },
      encumbrance: {
        name: 'Encumbrance',
        hint: 'Automatically apply the Encumbered condition to creatures carrying more than their respective limits.',
      },
      critRule: {
        name: 'Critical Damage Rule',
        hint: 'What a critical hit doubles.',
        choices: { doubledamage: 'Double the damage', doubledice: 'Double the number of dice' },
      },
      automaticFlatChecks: {
        name: 'Flat Checks Before an Attack',
        hint: 'An attack against a concealed or hidden target rolls the flat check first and misses when it fails. When off, the flat check is rolled by hand.',
      },
      lootableNPCs: {
        name: 'Lootable NPCs',
        hint: 'Upon their demise, NPCs become lootable by players.',
      },
      reachEnforcement: {
        name: 'Reach Enforcement',
        hint: 'Enforce reach when players attempt to interact with certain objects on the canvas.',
        choices: { corpses: 'Corpses', doors: 'Doors', loot: 'Loot', merchants: 'Traders' },
      },
      statusEffectShowCombatMessage: {
        name: 'Show Conditions during Encounters',
        hint: "Each turn of an encounter, send a chat message containing the conditions of the turn's participant.",
      },
      turnAutomation: {
        name: 'Turn Assistance',
        hint: 'At the start of a turn, spends Stunned, counts the available actions and rolls the recovery check of a dying creature. At the end of a turn, lowers Frightened by 1.',
      },
      deathIcon: {
        name: 'Death Icon',
        hint: 'The overlay icon that marks dead creatures. Empty: the skull of the system.',
      },
      actorsDeadAtZero: {
        name: 'Dead at 0 HP',
        hint: 'Marks a creature defeated when damage brings it to 0 HP. Player characters die this way only from a death effect or massive damage.',
        choices: {
          neither: 'Nobody',
          npcsOnly: 'NPCs Only',
          both: 'NPCs and Player Characters',
        },
      },
      tokenSetsNameVisibility: {
        name: 'Token Sets Name Visibility',
        hint: 'A name players cannot see above the token is hidden from them in the combat tracker and the chat too.',
      },
      showEffectPanel: {
        name: 'Show Effects Panel (Top-Right)',
        hint: 'Show the vertical active Afflictions, Conditions, and Effects panel.',
      },
      distanceDisplay: {
        name: 'Hover Distance Display',
        hint: 'When to display distance line and label to a hovered token.',
        choices: { always: 'Always', encounters: 'Encounters only', never: 'Never' },
      },
    },
    systemName: 'Pathfinder 2e Remaster',
    actorTypes: {
      character: 'Character',
      npc: 'Creature / NPC',
      hazard: 'Hazard',
      loot: 'Loot / Merchant',
      vehicle: 'Vehicle',
      familiar: 'Familiar',
      party: 'Party',
    },
    itemTypes: {
      weapon: 'Weapon',
      armor: 'Armor',
      shield: 'Shield',
      equipment: 'Equipment',
      consumable: 'Consumable',
      ammo: 'Ammunition',
      book: 'Book',
      backpack: 'Container / Backpack',
      treasure: 'Treasure / Coins',
      kit: 'Kit',
      spell: 'Spell',
      spellcastingEntry: 'Spellcasting Entry',
      feat: 'Feat',
      ancestry: 'Ancestry',
      heritage: 'Heritage',
      background: 'Background',
      class: 'Class',
      deity: 'Deity',
      action: 'Action',
      condition: 'Condition',
      effect: 'Effect',
      affliction: 'Affliction',
      lore: 'Lore',
      melee: 'Creature Strike',
      campaignFeature: 'Campaign Feature',
    },
    attributes: {
      str: 'Strength',
      dex: 'Dexterity',
      con: 'Constitution',
      int: 'Intelligence',
      wis: 'Wisdom',
      cha: 'Charisma',
    },
    saves: {
      fortitude: 'Fortitude',
      reflex: 'Reflex',
      will: 'Will',
    },
    stats: {
      ac: 'Armor Class',
      perception: 'Perception',
      hp: 'HP',
      classDc: 'Class DC',
      bulk: 'Bulk',
      encumbered: 'Encumbered',
      invested: 'Invested Items',
    },
    modifierTypes: {
      ability: 'Attribute',
      proficiency: 'Proficiency',
      status: 'Status',
      circumstance: 'Circumstance',
      item: 'Item',
      untyped: 'Untyped',
    },
    suppression: {
      disabled: 'Disabled',
      predicateFailed: 'Predicate not met',
      stackingBonus: 'Superseded by higher bonus of same type',
      stackingPenalty: 'Superseded by worse penalty of same type',
    },
    inspector: {
      title: 'PF2e Roll Inspector',
      total: 'Total',
      applied: 'Applied',
      suppressed: 'Suppressed',
      options: 'Active RollOptions',
    },
  },
};
