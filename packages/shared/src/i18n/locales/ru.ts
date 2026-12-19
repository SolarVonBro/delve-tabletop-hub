export interface PluralMessage {
  one?: string;
  few?: string;
  many?: string;
  other: string;
}

export type MessageValue = string | PluralMessage | MessageDictionary;
export interface MessageDictionary {
  [key: string]: MessageValue;
}

export const ruMessages: MessageDictionary = {
  app: {
    title: 'Delve Tabletop Hub',
    paused: 'Игра на паузе',
    loading: 'Загрузка…',
  },
  roles: {
    none: 'Гость',
    player: 'Игрок',
    trusted: 'Доверенный игрок',
    assistant: 'Помощник мастера',
    gm: 'Мастер',
  },
  ownership: {
    inherit: 'Наследовать',
    none: 'Нет доступа',
    limited: 'Ограниченный',
    observer: 'Наблюдатель',
    owner: 'Владелец',
  },
  performance: {
    ultra: 'Ультра',
    balanced: 'Сбалансированный',
    eco: 'Слабый ПК (Эко)',
  },
  documents: {
    World: 'Мир',
    User: 'Пользователь',
    Scene: 'Сцена',
    Actor: 'Актор',
    Item: 'Предмет',
    JournalEntry: 'Журнал',
    JournalPage: 'Страница журнала',
    RollTable: 'Таблица бросков',
    Cards: 'Колода карт',
    Card: 'Карта',
    Macro: 'Макрос',
    Playlist: 'Плейлист',
    PlaylistSound: 'Аудиотрек',
    Combat: 'Бой',
    Combatant: 'Участник боя',
    ChatMessage: 'Сообщение чата',
    Folder: 'Папка',
    CompendiumPack: 'Компендиум',
    AmbientLight: 'Источник света',
    AmbientSound: 'Источник звука',
    Wall: 'Стена',
    Tile: 'Тайл',
    Token: 'Токен',
    Drawing: 'Рисунок',
    MeasuredTemplate: 'Шаблон',
    Note: 'Заметка на карте',
    Region: 'Регион',
    RegionBehavior: 'Поведение региона',
    FogExploration: 'Туман войны',
    Setting: 'Настройка',
  },
  dice: {
    modes: {
      public: 'Общий бросок',
      gmroll: 'Только мастеру',
      blindroll: 'Слепой бросок мастеру',
      selfroll: 'Только себе',
    },
    blindPlaceholder: '{author} совершает слепой бросок мастеру',
    rolledSummary: '{author} бросает {formula}: {total}',
    diceCount: {
      one: '{count} кость',
      few: '{count} кости',
      many: '{count} костей',
      other: '{count} кости',
    },
    tokenCount: {
      one: '{count} токен',
      few: '{count} токена',
      many: '{count} токенов',
      other: '{count} токена',
    },
    errors: {
      EMPTY_FORMULA: 'Формула броска не может быть пустой',
      SYNTAX_ERROR: 'Синтаксическая ошибка в формуле броска',
      UNKNOWN_MODIFIER: 'Неизвестный модификатор кости',
      UNKNOWN_FUNCTION: 'Неизвестная математическая функция',
      UNKNOWN_VARIABLE: 'Переменная не найдена в данных броска',
      UNSAFE_VARIABLE: 'Недопустимый путь переменной',
      DICE_LIMIT_EXCEEDED: 'Превышен допустимый лимит количества костей',
      MODIFIER_LIMIT_EXCEEDED: 'Превышен лимит итераций модификатора (возможен бесконечный цикл)',
      DIVISION_BY_ZERO: 'Деление на ноль в формуле броска',
      INVALID_DICE: 'Некорректные параметры кости',
      NESTING_LIMIT_EXCEEDED: 'Превышена максимальная глубина вложенности формулы',
    },
  },
  history: {
    undo: 'Отменить: {label}',
    redo: 'Повторить: {label}',
    empty: 'Нет действий для отмены',
  },
  acl: {
    denied: 'Недостаточно прав для выполнения действия',
  },
};
