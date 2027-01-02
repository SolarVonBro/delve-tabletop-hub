import type { MessageDictionary } from '@delve/shared';

/** Phase 21: file library, scene from image, interactive tours and new help articles. */
export const phase21MessagesRu: MessageDictionary = {
  files: {
    title: 'Библиотека файлов',
    pickerTitle: 'Выбор файла',
    tilesTitle: 'Браузер тайлов',
    tileSize: 'Клетка на картинке, px',
    tileHint:
      'Перетащите картинку или видео на карту. Shift — без привязки к сетке, Alt — скрыть от игроков.',
    placeTile: 'В центр карты',
    sceneFromImage: 'Сцена из изображения',
    pickFromLibrary: 'Из библиотеки',
    kindLabel: 'Тип файлов',
    kind: { all: 'Все', image: 'Картинки', audio: 'Звук', video: 'Видео' },
    search: 'Поиск по всем папкам',
    upload: 'Загрузить',
    pathLabel: 'Путь к папке',
    root: 'Библиотека',
    newFolder: 'Новая папка',
    createFolder: 'Создать папку',
    deleteFolder: 'Удалить папку (файлы перейдут на уровень выше)',
    listLabel: 'Файлы',
    previewLabel: 'Просмотр',
    showMore: 'Показать ещё {n}',
    noMatches: 'Ничего не найдено',
    emptyTitle: 'Папка пуста',
    emptyHint: 'Перетащите сюда картинки, музыку или видео либо нажмите «Загрузить».',
    selectHint: 'Выберите файл, чтобы посмотреть его и выбрать действие.',
    dropHint: 'Отпустите, чтобы загрузить в эту папку',
    name: 'Название',
    type: 'Тип',
    size: 'Размер',
    dimensions: 'Размеры',
    sizeKb: '{n} КБ',
    sizeMb: '{n} МБ',
    pick: 'Выбрать',
    createScene: 'Создать сцену',
    copyRef: 'Копировать ссылку',
    remove: 'Убрать из библиотеки',
    refCopied: 'Ссылка на файл скопирована',
    uploaded: 'Загружено файлов: {n}',
    rejected: 'Не загружены (не картинка, звук или видео, либо больше 200 МБ): {list}',
    uploadFailed: 'Не удалось загрузить: {message}',
    scene: {
      title: 'Сцена из изображения',
      previewLabel: 'Карта с наложенной сеткой',
      name: 'Название сцены',
      imageSize: 'Изображение: {w} × {h} пикселей',
      gridMode: 'Как задать сетку',
      byColumns: 'Число клеток',
      bySize: 'Размер клетки',
      columns: 'Клеток по ширине',
      squareSize: 'Размер клетки, пикс.',
      offsetX: 'Сдвиг сетки X',
      offsetY: 'Сдвиг сетки Y',
      spanSquares: 'Клеток между точками',
      measure: 'Отметить на карте',
      measureHint:
        'Щёлкните по левой границе клетки, затем по правой границе клетки, отстоящей на указанное число клеток.',
      calibrationHint:
        'Совместите золотую сетку с клетками карты: задайте число клеток или отметьте две точки на карте.',
      distance: 'Футов в клетке',
      unitsFeet: 'фт',
      result: 'Клетка {size} пикс. · {cols} × {rows} клеток',
      create: 'Создать сцену',
      created: 'Сцена «{name}» создана',
    },
  },
  tour: {
    menuTitle: 'Знакомство',
    gameTitle: 'Игровой экран',
    counter: '{name} · шаг {current} из {total}',
    skip: 'Пропустить',
    back: 'Назад',
    next: 'Далее',
    finish: 'Готово',
    steps: {
      menuWelcome: {
        title: 'Добро пожаловать в Delve Tabletop Hub',
        body: 'Это виртуальный стол для ролевых игр. За минуту покажем главное: где миры, как пригласить игроков и где искать помощь. Тур можно пропустить и повторить из раздела «Справка».',
      },
      menuWorlds: {
        title: 'Миры',
        body: 'Каждый мир — отдельная кампания со сценами, персонажами, журналом и боями. Здесь миры открываются, настраиваются и сохраняются в резервную копию.',
      },
      menuCreateWorld: {
        title: 'Создайте первый мир',
        body: 'Нажмите «Создать мир» и оставьте галочку «Стартовые материалы»: в мире появятся готовая карта, герои, противники, журнал «Как играть» и подготовленный пример боя.',
      },
      menuSystems: {
        title: 'Игровые системы',
        body: 'Pathfinder 2e Remaster уже установлена вместе с компендиумом. Другие системы и модули устанавливаются из каталога.',
      },
      menuJoin: {
        title: 'Подключиться к игре',
        body: 'Если мастер уже открыл мир, введите код комнаты или ссылку-приглашение — и вы за столом.',
      },
      menuAccount: {
        title: 'Аккаунт Delve',
        body: 'Свяжите приложение с сайтом Delve, чтобы переносить статьи, карты и персонажей из вики кампании.',
      },
      menuHelp: {
        title: 'Справка',
        body: 'Статьи с поиском работают без интернета. Отсюда же можно повторить этот тур.',
      },
      gameWelcome: {
        title: 'Игровой экран',
        body: 'Посмотрим, как устроен стол: сцены, инструменты, карта и боковая панель. Тур можно пропустить клавишей Esc.',
      },
      gameScenes: {
        title: 'Сцены',
        body: 'Вкладки сцен: щелчок показывает сцену вам, двойной щелчок открывает её настройки. Кнопки рядом создают пустую сцену или сцену из своей картинки с выравниванием сетки.',
      },
      gameLayers: {
        title: 'Слои и инструменты',
        body: 'Токены, стены, свет, звуки, заметки, плитки, рисунки и регионы. У каждого слоя свои инструменты; наведите указатель на инструмент, и карточка покажет, что он умеет.',
      },
      gameCanvas: {
        title: 'Карта',
        body: 'Перетаскивайте токены мышью: расстояние считается по правилу 5-10-5, стены и закрытые двери останавливают движение. Колесо — масштаб, правая кнопка — сдвиг карты, двойной щелчок по токену — лист персонажа.',
      },
      gameSidebar: {
        title: 'Боковая панель',
        body: 'Чат с бросками, бой, сцены, персонажи, предметы, журнал, компендиумы и настройки. Документы перетаскиваются из панели прямо на карту.',
      },
      gameCombat: {
        title: 'Бой',
        body: 'В стартовом мире пример боя уже подготовлен: откройте вкладку, нажмите «Начать бой» и ведите ходы кнопкой «След. ход».',
      },
      gameJournal: {
        title: 'Журнал',
        body: 'Журнал «Как играть в Delve Tabletop Hub» шаг за шагом проводит через тестовый бой на стартовой сцене.',
      },
      gameFiles: {
        title: 'Библиотека файлов',
        body: 'Загружайте картинки, музыку и видео, раскладывайте по папкам и выбирайте их для токенов, плиток и фона сцены. Игроки получают файлы от вас автоматически.',
      },
      gameMenu: {
        title: 'Игровое меню',
        body: 'Логотип или Esc: пригласить игроков, настройки, справка с повтором тура и выход в главное меню.',
      },
    },
  },
  app: {
    help: {
      articles: {
        firstFight: {
          title: 'Первый бой',
          tags: 'бой, инициатива, ход, урон, трекер, пример, засада',
          body: 'Откройте вкладку «Бой» на правой панели. Используйте подготовленный бой стартового мира или создайте новый кнопкой «Новый бой». Кнопка «Инициатива: все» бросает инициативу, «Начать бой» запускает первый раунд, «След. ход» передаёт ход. В свой ход у героя три действия: шаг, Удар, ещё один Удар со штрафом за множественные атаки. Урон применяется кнопками в карточке броска в чате.',
        },
        tokensAndVision: {
          title: 'Токены, зрение и туман',
          tags: 'токен, зрение, туман, стены, двери, свет, движение',
          body: 'Токен двигается перетаскиванием; путь измеряется по правилу 5-10-5. Стены и закрытые двери перекрывают движение и обзор, щелчок по двери открывает её. Каждый игрок видит только поле зрения своих токенов, исследованные области остаются под туманом. Токены без картинки получают геральдический портрет с инициалами.',
        },
        diceAndChat: {
          title: 'Броски и чат',
          tags: 'кубы, бросок, чат, r, gmroll, урон, лечение, шепот',
          body: 'Команда /r 1d20+5 бросает кубы, /gmroll — бросок, видимый только мастеру, /w Имя — личное сообщение. Щелчок по навыку, спасброску или удару на листе персонажа делает бросок с нужными модификаторами. Кнопки «Урон», «½», «×2» и «Лечение» в карточке броска применяют результат к выделенным токенам с учётом иммунитетов, слабостей и сопротивлений.',
        },
        filesAndScenes: {
          title: 'Библиотека файлов и сцены из карт',
          tags: 'файлы, картинки, музыка, видео, папки, загрузка, сцена, сетка, калибровка, фон',
          body: 'Библиотека файлов открывается кнопкой с папкой на верхней панели. Перетащите в окно картинки, музыку или видео, разложите по папкам и выбирайте файлы кнопкой «Из библиотеки» в настройках токена, плитки и сцены. Кнопка «Сцена из изображения» создаёт сцену из карты: задайте число клеток по ширине или отметьте на карте две границы клеток — сетка выровняется по рисунку. Большие карты нарезаются на тайлы в фоне, игроки получают файлы от мастера автоматически.',
        },
        sceneWindow: {
          title: 'Сцены: окно, панель и атмосфера',
          tags: 'сцена, фон, передний план, крыша, начальный вид, музыка, плейлист, погода, журнал, заметки, права, навигация, активация, слух',
          body: 'Окно сцены открывается двойным щелчком по её вкладке. «Основное» — картинки карты и переднего плана, размер, сдвиг и поворот карты, начальный вид и кому сцена видна. Передний план закрывает токены, которые стоят ниже него. «Атмосфера» — журнал, музыка и погода: музыка включается у всех, когда мастер делает сцену активной. «Правила» — зрение по правилам, дальность слуха и среда. Игрок сам открывает сцены, которые есть в панели и видны ему; сцены с замком видит только мастер. Активация переводит к сцене всех. Правая кнопка по вкладке открывает заметки сцены, заранее загружает её картинки всем за столом и убирает её из панели, а порядок вкладок меняется перетаскиванием.',
        },
        regions: {
          title: 'Регионы: ловушки, порталы и местность',
          tags: 'регион, область, ловушка, телепорт, портал, лестница, пауза, эффект, скрипт, макрос, темнота, труднопроходимая местность, событие',
          body: 'Регион — часть карты, в которой что-то происходит. Нарисуйте его на слое «Регионы», откройте двойным щелчком и добавьте поведения: пауза, сообщение, надпись над токеном, телепорт, смена этажа, эффект, темнота, труднопроходимая местность, макрос или скрипт. Поведения срабатывают, кто бы ни двигал токен, а сами скрытые регионы игрокам не отправляются. Паузу, телепорт и смену этажа вызывает только ход своими ногами, а не перенос мастером. Кнопка «Список регионов» показывает все регионы сцены и её местность, «Палитра» задаёт вид следующих регионов и меняет сразу несколько выбранных. Комнату можно обвести по выбранным стенам на вкладке «Фигуры». Скрипты и макросы работают только у мастера; в импортированных сценах они выключены, пока мастер не прочитает и не разрешит их.',
        },
        compendium: {
          title: 'Компендиум Pathfinder 2e',
          tags: 'компендиум, заклинания, черты, предметы, существа, поиск, импорт',
          body: 'Вкладка «Компендиумы» открывает браузер PF2e: заклинания, черты, снаряжение, существ и опасности на русском и английском. Поиск работает по обоим языкам. Запись перетаскивается на лист персонажа или на сцену; полные данные подгружаются частями только по мере надобности.',
        },
        gmSecrets: {
          title: 'Секреты мастера',
          tags: 'мастер, скрытый, секрет, заметки, игроки, права',
          body: 'Скрытые токены, заметки мастера, тайные броски и неисследованный туман не отправляются игрокам по сети — их нельзя подсмотреть через инструменты разработчика. Права на документы настраиваются в окне «Права доступа» каждого документа.',
        },
        starterWorld: {
          title: 'Стартовый мир',
          tags: 'старт, карта, герои, пример, постоялый двор, мост, журнал',
          body: 'Новый мир со стартовыми материалами содержит карту «Постоялый двор у Старого моста» с текстурами, стенами, дверями, светом и музыкой, трёх героев первого уровня, мастеровых персонажей, журнал «Как играть в Delve Tabletop Hub» и подготовленный бой «Засада у моста». Все персонажи и карта созданы для Delve и свободны для использования.',
        },
      },
    },
  },
};

export const phase21MessagesEn: MessageDictionary = {
  files: {
    title: 'File library',
    pickerTitle: 'Pick a file',
    tilesTitle: 'Tile Browser',
    tileSize: 'Asset Grid Size, px',
    tileHint:
      'Drag a picture or a video onto the map. Shift: no snapping, Alt: hidden from players.',
    placeTile: 'To the map centre',
    sceneFromImage: 'Scene from image',
    pickFromLibrary: 'From library',
    kindLabel: 'File type',
    kind: { all: 'All', image: 'Images', audio: 'Audio', video: 'Video' },
    search: 'Search all folders',
    upload: 'Upload',
    pathLabel: 'Folder path',
    root: 'Library',
    newFolder: 'New folder',
    createFolder: 'Create folder',
    deleteFolder: 'Delete folder (its files move up a level)',
    listLabel: 'Files',
    previewLabel: 'Preview',
    showMore: 'Show {n} more',
    noMatches: 'Nothing found',
    emptyTitle: 'This folder is empty',
    emptyHint: 'Drop images, music or video here, or press Upload.',
    selectHint: 'Select a file to preview it and pick an action.',
    dropHint: 'Drop to upload into this folder',
    name: 'Name',
    type: 'Type',
    size: 'Size',
    dimensions: 'Dimensions',
    sizeKb: '{n} KB',
    sizeMb: '{n} MB',
    pick: 'Pick',
    createScene: 'Create scene',
    copyRef: 'Copy reference',
    remove: 'Remove from library',
    refCopied: 'File reference copied',
    uploaded: 'Files uploaded: {n}',
    rejected: 'Not uploaded (not an image, audio or video, or over 200 MB): {list}',
    uploadFailed: 'Upload failed: {message}',
    scene: {
      title: 'Scene from image',
      previewLabel: 'Map with the grid overlay',
      name: 'Scene name',
      imageSize: 'Image: {w} × {h} pixels',
      gridMode: 'How to set the grid',
      byColumns: 'Square count',
      bySize: 'Square size',
      columns: 'Squares across',
      squareSize: 'Square size, px',
      offsetX: 'Grid offset X',
      offsetY: 'Grid offset Y',
      spanSquares: 'Squares between points',
      measure: 'Mark on the map',
      measureHint:
        'Click the left edge of a square, then the right edge of the square that many squares away.',
      calibrationHint:
        'Line the brass grid up with the map squares: set the square count or mark two points on the map.',
      distance: 'Feet per square',
      unitsFeet: 'ft',
      result: 'Square {size} px · {cols} × {rows} squares',
      create: 'Create scene',
      created: 'Scene "{name}" created',
    },
  },
  tour: {
    menuTitle: 'Welcome tour',
    gameTitle: 'Game screen',
    counter: '{name} · step {current} of {total}',
    skip: 'Skip',
    back: 'Back',
    next: 'Next',
    finish: 'Done',
    steps: {
      menuWelcome: {
        title: 'Welcome to Delve Tabletop Hub',
        body: 'This is a virtual tabletop for roleplaying games. In a minute we will show the essentials: where worlds live, how to invite players and where to find help. You can skip the tour and replay it from Help.',
      },
      menuWorlds: {
        title: 'Worlds',
        body: 'Each world is a campaign with its own scenes, actors, journal and encounters. Open, configure and back up worlds here.',
      },
      menuCreateWorld: {
        title: 'Create your first world',
        body: 'Press "Create world" and keep "Starter materials" checked: the world gets a ready map, heroes, foes, a "How to play" journal and a prepared example fight.',
      },
      menuSystems: {
        title: 'Game systems',
        body: 'Pathfinder 2e Remaster comes installed with its compendium. Other systems and modules install from the catalog.',
      },
      menuJoin: {
        title: 'Join a game',
        body: 'If your GM has already opened a world, enter the room code or invite link and you are at the table.',
      },
      menuAccount: {
        title: 'Delve account',
        body: 'Link the app to the Delve website to bring articles, maps and characters over from your campaign wiki.',
      },
      menuHelp: {
        title: 'Help',
        body: 'Searchable articles work offline. You can replay this tour from here too.',
      },
      gameWelcome: {
        title: 'Game screen',
        body: 'A quick look at the table: scenes, tools, the map and the sidebar. Press Esc to skip.',
      },
      gameScenes: {
        title: 'Scenes',
        body: 'Scene tabs: a click shows the scene to you, a double click opens its settings. The buttons next to them create a blank scene or a scene from your own image with grid alignment.',
      },
      gameLayers: {
        title: 'Layers and tools',
        body: 'Tokens, walls, lights, sounds, notes, tiles, drawings and regions. Each layer has its own tools; point at one, and a card shows what it can do.',
      },
      gameCanvas: {
        title: 'The map',
        body: 'Drag tokens with the mouse: distance follows the 5-10-5 rule, and walls and closed doors stop movement. Wheel to zoom, right button to pan, double-click a token for its sheet.',
      },
      gameSidebar: {
        title: 'Sidebar',
        body: 'Chat with rolls, combat, scenes, actors, items, journal, compendiums and settings. Drag documents from here straight onto the map.',
      },
      gameCombat: {
        title: 'Combat',
        body: 'The starter world has an example fight ready: open this tab, press "Start Combat" and pass turns with "Next Turn".',
      },
      gameJournal: {
        title: 'Journal',
        body: 'The "How to play Delve Tabletop Hub" journal walks you through a test fight on the starter scene step by step.',
      },
      gameFiles: {
        title: 'File library',
        body: 'Upload images, music and video, sort them into folders and pick them for tokens, tiles and scene backgrounds. Players receive the files from you automatically.',
      },
      gameMenu: {
        title: 'Game menu',
        body: 'The logo or Esc: invite players, settings, help with the tour replay, and back to the main menu.',
      },
    },
  },
  app: {
    help: {
      articles: {
        firstFight: {
          title: 'Your first fight',
          tags: 'combat, initiative, turn, damage, tracker, example, ambush',
          body: 'Open the Combat tab in the right sidebar. Use the prepared fight of the starter world or create one with "New Combat". "Roll All" rolls initiative, "Start Combat" begins the first round, "Next Turn" passes the turn. On their turn a hero has three actions: Stride, Strike, and another Strike with the multiple attack penalty. Apply damage with the buttons on the roll card in chat.',
        },
        tokensAndVision: {
          title: 'Tokens, vision and fog',
          tags: 'token, vision, fog, walls, doors, light, movement',
          body: 'Drag a token to move it; the path is measured with the 5-10-5 rule. Walls and closed doors block movement and sight; click a door to open it. Each player sees only what their tokens see, and explored areas stay under fog. Tokens without an image get a heraldic portrait with initials.',
        },
        diceAndChat: {
          title: 'Rolls and chat',
          tags: 'dice, roll, chat, r, gmroll, damage, healing, whisper',
          body: 'The /r 1d20+5 command rolls dice, /gmroll makes a roll only the GM sees, /w Name sends a private message. Clicking a skill, save or Strike on a sheet rolls with the right modifiers. The Damage, ½, ×2 and Heal buttons on the roll card apply the result to the selected tokens, respecting immunities, weaknesses and resistances.',
        },
        filesAndScenes: {
          title: 'File library and scenes from maps',
          tags: 'files, images, music, video, folders, upload, scene, grid, calibration, background',
          body: 'Open the file library with the folder button in the top bar. Drop images, music or video into the window, sort them into folders and pick files with "From library" in token, tile and scene settings. "Scene from image" turns a map into a scene: set the number of squares across or mark two square edges on the map and the grid lines up with the drawing. Large maps are sliced into tiles in the background; players get the files from the GM automatically.',
        },
        sceneWindow: {
          title: 'Scenes: window, navigation and mood',
          tags: 'scene, background, foreground, roof, initial view, music, playlist, weather, journal, notes, permissions, navigation, activate, hearing',
          body: 'Double-click the tab of a scene to open its window. "Basic" has the map and foreground images, size, offset and rotation of the map, the initial view and who may see the scene. The foreground covers the tokens that stand below it. "Ambience" has the journal, music and weather: the music starts for everybody when the GM activates the scene. "Rules" has rules-based vision, hearing range and environment. Players open on their own the scenes that are in the navigation and visible to them; only the GM sees scenes with a lock. Activation takes everybody to the scene. Right-click a tab to open the scene notes, to load its images ahead for everybody at the table or to take it out of the navigation; drag the tabs to change their order.',
        },
        regions: {
          title: 'Regions: traps, portals and terrain',
          tags: 'region, area, trap, teleport, portal, stairs, pause, effect, script, macro, darkness, difficult terrain, event',
          body: 'A region is a part of the map where something happens. Draw it on the Regions layer, double-click to open it and add behaviors: pause, message, text above the token, teleport, change of floor, effect, darkness, difficult terrain, macro or script. Behaviors work no matter who moves the token, while hidden regions themselves are never sent to players. Pause, teleport and change of floor answer only to walking, not to a token the GM puts there. "Region list" shows all regions of the scene and its terrain, "Palette" sets the look of the next regions and changes several selected ones at once. A room can be outlined by its selected walls on the Shapes tab. Scripts and macros run only on the side of the GM; in imported scenes they are off until the GM has read and allowed them.',
        },
        compendium: {
          title: 'Pathfinder 2e compendium',
          tags: 'compendium, spells, feats, items, creatures, search, import',
          body: 'The Compendiums tab opens the PF2e browser: spells, feats, equipment, creatures and hazards in English and Russian. Search covers both languages. Drag an entry onto a sheet or the scene; full data loads in parts only when needed.',
        },
        gmSecrets: {
          title: 'GM secrets',
          tags: 'gm, hidden, secret, notes, players, permissions',
          body: "Hidden tokens, GM notes, secret rolls and unexplored fog are never sent to players over the network, so developer tools cannot reveal them. Document permissions are set in each document's Ownership window.",
        },
        starterWorld: {
          title: 'The starter world',
          tags: 'starter, map, heroes, example, wayhouse, bridge, journal',
          body: 'A new world with starter materials contains the "Old Bridge Wayhouse" map with textures, walls, doors, lights and music, three level 1 heroes, non-player characters, the "How to play Delve Tabletop Hub" journal and the prepared "Ambush at the bridge" fight. All characters and the map were made for Delve and are free to use.',
        },
      },
    },
  },
};
