import {
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
  type CombatDocument,
  type FolderDocument,
  type JournalEntryDocument,
  type PlaylistDocument,
  type SceneDocument,
} from '@delve/shared';

export interface StarterWorldBundle {
  scenes: SceneDocument[];
  actors: ActorDocument[];
  journals: JournalEntryDocument[];
  folders: FolderDocument[];
  combats: CombatDocument[];
  playlists: PlaylistDocument[];
}

/**
 * Original starter materials for a newly created world (no third-party / Paizo characters).
 * Phase 21 will upgrade the scene background with a procedural textured map and heraldic portraits.
 */
export function buildStarterContent(locale: string, worldTitle: string): StarterWorldBundle {
  const isRu = locale.startsWith('ru');

  const hero1 = createDocument('Actor', {
    name: isRu ? 'Ронан из Серого Брода' : 'Ronan of Greyford',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    prototypeToken: {
      name: isRu ? 'Ронан' : 'Ronan',
      displayName: 'hover',
      actorLink: true,
      width: 1,
      height: 1,
      disposition: 'friendly',
      texture: { src: '', assetHash: null, scaleX: 1, scaleY: 1, tint: null },
      ring: {
        enabled: true,
        subjectSrc: null,
        subjectScale: 1,
        ringColor: '#c9b07a',
        backgroundColor: '#1f2a33',
        effects: 1,
      },
      bars: [
        {
          attribute: 'attributes.hp',
          color: '#7fbf8e',
          visibility: 'always',
          showValues: 'all',
        },
      ],
      sight: {
        enabled: true,
        range: 60,
        angle: 360,
        visionMode: 'basic',
        color: null,
        attenuation: 0.1,
        brightness: 0,
        saturation: 0,
        contrast: 0,
      },
      detectionModes: [],
      light: {
        negative: false,
        darknessRank: 0,
        priority: 0,
        alpha: 0.5,
        angle: 360,
        bright: 20,
        dim: 40,
        color: '#f5b864',
        attenuation: 0.5,
        luminosity: 0.5,
        saturation: 0,
        contrast: 0,
        shadows: 0,
        animation: { type: 'torch', speed: 5, intensity: 4, reverse: false },
        darkness: { min: 0, max: 1 },
      },
      auras: [],
    },
    items: [
      createDocument('Item', {
        name: isRu ? 'Длинный меч' : 'Longsword',
        type: 'weapon',
        system: {
          slug: 'longsword',
          category: 'martial',
          group: 'sword',
          carryType: 'held',
          damage: { dice: 1, die: 'd8', damageType: 'slashing', bonus: 0, splash: 0 },
          traits: { value: ['versatile-p'], rarity: 'common' },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Кольчужная рубаха' : 'Chain Shirt',
        type: 'armor',
        system: {
          slug: 'chain-shirt',
          category: 'light',
          carryType: 'worn',
          equipped: true,
          acBonus: 2,
          dexCap: 3,
        },
      }),
    ],
    system: {
      summary: isRu ? 'Воин-следопыт · Уровень 1' : 'Wayfarer Fighter · Level 1',
      hp: { value: 20, max: 20 },
      details: { level: 1, keyAttribute: 'str', ancestryHp: 8, classHp: 10 },
      abilities: { str: 4, dex: 2, con: 2, int: 0, wis: 1, cha: 0 },
      attributes: {
        hp: { value: 20, temp: 0, flatBonus: 0 },
        heroPoints: { value: 1, max: 3 },
      },
      proficiencies: {
        perception: 2,
        saves: { fortitude: 2, reflex: 2, will: 1 },
        attacks: { unarmed: 2, simple: 2, martial: 2, advanced: 1 },
        defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 },
        skills: { athletics: 1, survival: 1, intimidation: 1 },
      },
      coins: { pp: 0, gp: 15, sp: 0, cp: 0 },
    },
  });

  const hero2 = createDocument('Actor', {
    name: isRu ? 'Мира Вечерняя' : 'Mira Duskward',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    prototypeToken: {
      name: isRu ? 'Мира' : 'Mira',
      displayName: 'hover',
      actorLink: true,
      width: 1,
      height: 1,
      disposition: 'friendly',
      texture: { src: '', assetHash: null, scaleX: 1, scaleY: 1, tint: null },
      ring: {
        enabled: true,
        subjectSrc: null,
        subjectScale: 1,
        ringColor: '#82aee0',
        backgroundColor: '#242236',
        effects: 1,
      },
      bars: [
        {
          attribute: 'attributes.hp',
          color: '#7fbf8e',
          visibility: 'always',
          showValues: 'all',
        },
      ],
      sight: {
        enabled: true,
        range: 60,
        angle: 360,
        visionMode: 'lightAmplification',
        color: null,
        attenuation: 0.1,
        brightness: 0,
        saturation: 0,
        contrast: 0,
      },
      detectionModes: [],
      light: {
        negative: false,
        darknessRank: 0,
        priority: 0,
        alpha: 0.5,
        angle: 360,
        bright: 0,
        dim: 0,
        color: null,
        attenuation: 0.5,
        luminosity: 0.5,
        saturation: 0,
        contrast: 0,
        shadows: 0,
        animation: { type: 'none', speed: 5, intensity: 5, reverse: false },
        darkness: { min: 0, max: 1 },
      },
      auras: [],
    },
    items: [
      createDocument('Item', {
        name: isRu ? 'Арканная магия' : 'Arcane Spellcasting',
        type: 'spellcastingEntry',
        system: {
          tradition: 'arcane',
          preparedType: 'prepared',
          slots: {
            '1': { value: 2, max: 2, preparedIds: [] },
          },
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Электрическая дуга' : 'Electric Arc',
        type: 'spell',
        system: {
          slug: 'electric-arc',
          rank: 1,
          isCantrip: true,
          traditions: ['arcane', 'primal'],
          time: '2',
          range: '30 ft',
          defenseSave: 'reflex',
          damageFormula: '2d4',
          damageType: 'electricity',
          traits: {
            value: ['cantrip', 'concentrate', 'electricity', 'manipulate'],
            rarity: 'common',
          },
          description: isRu
            ? 'Молния бьёт до двух существ в пределах 30 футов (базовый спасбросок Реакции).'
            : 'An arc of lightning leaps between up to two targets within 30 feet (basic Reflex save).',
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Возгорание' : 'Ignition',
        type: 'spell',
        system: {
          slug: 'ignition',
          rank: 1,
          isCantrip: true,
          traditions: ['arcane', 'primal'],
          time: '2',
          range: '30 ft',
          damageFormula: '2d4',
          damageType: 'fire',
          traits: {
            value: ['attack', 'cantrip', 'concentrate', 'fire', 'manipulate'],
            rarity: 'common',
          },
          description: isRu
            ? 'Бросок атаки заклинанием против КБ цели: при попадании 2d4 урона огнём.'
            : 'Make a spell attack roll against the target’s AC: 2d4 fire damage on a hit.',
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Силовая стрела' : 'Force Barrage',
        type: 'spell',
        system: {
          slug: 'force-barrage',
          rank: 1,
          traditions: ['arcane', 'occult'],
          time: '1',
          range: '120 ft',
          damageFormula: '1d4+1',
          damageType: 'force',
          traits: { value: ['concentrate', 'force', 'manipulate'], rarity: 'common' },
          description: isRu
            ? 'Выпускает безошибочный снаряд чистой силы.'
            : 'Fires an unerring shard of force.',
        },
      }),
      createDocument('Item', {
        name: isRu ? 'Посох' : 'Staff',
        type: 'weapon',
        system: {
          slug: 'staff',
          category: 'simple',
          carryType: 'held',
          damage: { dice: 1, die: 'd4', damageType: 'bludgeoning', bonus: 0, splash: 0 },
          traits: { value: ['two-hand-d8'], rarity: 'common' },
        },
      }),
    ],
    system: {
      summary: isRu ? 'Чародейка · Уровень 1' : 'Arcanist · Level 1',
      hp: { value: 16, max: 16 },
      details: { level: 1, keyAttribute: 'int', ancestryHp: 8, classHp: 6 },
      abilities: { str: 0, dex: 2, con: 2, int: 4, wis: 1, cha: 0 },
      attributes: {
        hp: { value: 16, temp: 0, flatBonus: 0 },
        heroPoints: { value: 1, max: 3 },
      },
      proficiencies: {
        perception: 1,
        saves: { fortitude: 1, reflex: 1, will: 2 },
        skills: { arcana: 1, occultism: 1, society: 1 },
      },
      coins: { pp: 0, gp: 15, sp: 0, cp: 0 },
    },
  });

  const npcCaptain = createDocument('Actor', {
    name: isRu ? 'Капитан Корвин' : 'Captain Corvin',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    items: [
      createDocument('Item', {
        name: isRu ? 'Алебарда' : 'Halberd',
        type: 'melee',
        system: {
          bonus: 10,
          damageRolls: [{ damage: '1d10+4', damageType: 'piercing' }],
          traits: { value: ['reach'], rarity: 'common' },
        },
      }),
    ],
    system: {
      summary: isRu ? 'Страж переправы · Уровень 2' : 'Bridge Warden · Level 2',
      hp: { value: 30, max: 30 },
      details: {
        level: 2,
        blurb: isRu ? 'Опытный страж Старого моста.' : 'Veteran warden of the Old Bridge.',
      },
      attributes: {
        ac: 18,
        hp: { value: 30, max: 30, temp: 0, details: '' },
        perception: 8,
        saves: { fortitude: 9, reflex: 7, will: 6, details: '' },
      },
      skills: { athletics: 9, intimidation: 7 },
    },
  });

  const npcScout = createDocument('Actor', {
    name: isRu ? 'Ночной разведчик' : 'Night Scout',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    items: [
      createDocument('Item', {
        name: isRu ? 'Короткий меч' : 'Shortsword',
        type: 'melee',
        system: {
          bonus: 8,
          damageRolls: [{ damage: '1d6+2', damageType: 'piercing' }],
          traits: { value: ['agile', 'finesse'], rarity: 'common' },
        },
      }),
    ],
    system: {
      summary: isRu ? 'Скрытый наблюдатель · Уровень 1' : 'Shadowy Scout · Level 1',
      hp: { value: 16, max: 16 },
      details: {
        level: 1,
        blurb: isRu ? 'Таится в тенях за северной дверью.' : 'Lurks behind the north door.',
      },
      attributes: {
        ac: 17,
        hp: { value: 16, max: 16, temp: 0, details: '' },
        perception: 7,
        saves: { fortitude: 5, reflex: 9, will: 6, details: '' },
      },
      skills: { stealth: 9, acrobatics: 8 },
    },
  });

  const loreFolder = createDocument('Folder', {
    name: isRu ? 'Материалы старта' : 'Starter Materials',
    type: 'JournalEntry',
    color: '#c9b07a',
  });

  const guideJournal = createDocument('JournalEntry', {
    name: isRu ? `Добро пожаловать в «${worldTitle}»` : `Welcome to "${worldTitle}"`,
    folder: loreFolder.id,
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages: [
      createDocument('JournalPage', {
        type: 'text',
        name: isRu ? 'Как начать игру' : 'How to start playing',
        content: isRu
          ? '<p>Этот мир создан со стартовой сценой <strong>«Постоялый двор у Старого моста»</strong>. Вы можете перетаскивать токены, открывать двери щелчком и бросать кубы в чате командой <code>/r 1d20+5</code>.</p><p>Нажмите на логотип слева сверху (или клавишу <strong>Esc</strong>), чтобы открыть игровое меню, пригласить игроков по LAN или вернуться к списку миров.</p><section class="secret"><strong>Заметка мастера:</strong> За северной дверью постоялого двора притаился ночной разведчик — игроки его не видят, пока вы не раскроете токен.</section>'
          : '<p>This world includes the starter scene <strong>"Old Bridge Wayhouse"</strong>. Drag tokens across the grid, click doors to open them, and roll dice in chat with <code>/r 1d20+5</code>.</p><p>Click the top-left logo (or press <strong>Esc</strong>) to open the game menu, invite players over LAN, or return to the worlds screen.</p><section class="secret"><strong>GM Note:</strong> A hidden Night Scout waits behind the north door — players cannot see hidden tokens until you reveal them.</section>',
      }),
      createDocument('JournalPage', {
        type: 'text',
        name: isRu ? 'Зацепка для сцены' : 'Scene hook',
        title: { show: true, level: 2 },
        content: isRu
          ? '<p>Капитан Корвин просит героев проверить, кто гасит сигнальный фонарь на старом мосту после полуночи. Проверка @Check[type:perception|dc:15]{Внимание КС 15} заметит свежие следы у северного крыльца.</p>'
          : '<p>Captain Corvin asks the party to investigate who keeps extinguishing the lantern on the old bridge after midnight. A @Check[type:perception|dc:15]{Perception DC 15} check spots fresh tracks by the north porch.</p>',
      }),
    ],
  });

  const scene = createDocument('Scene', {
    name: isRu ? 'Постоялый двор у Старого моста' : 'Old Bridge Wayhouse',
    active: true,
    navigation: true,
    navOrder: 1,
    width: 1800,
    height: 1200,
    padding: 0.15,
    background: {
      src: '',
      assetHash: null,
      color: '#1f2326',
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    },
    darkness: 0.25,
    globalLight: { enabled: false, darknessMin: 0, darknessMax: 1 },
    fogExploration: true,
    sharedFog: true,
    grid: {
      type: 'square',
      size: 100,
      distance: 5,
      units: isRu ? 'фт' : 'ft',
      diagonals: '5-10-5',
      color: '#c9b07a',
      alpha: 0.16,
      thickness: 1,
      offsetX: 0,
      offsetY: 0,
    },
    walls: [
      // Outer stone hall perimeter (400,200) -> (1400,1000)
      createDocument('Wall', { c: [400, 200, 900, 200] }),
      createDocument('Wall', { c: [900, 200, 1000, 200], door: 'door', ds: 'closed' }),
      createDocument('Wall', { c: [1000, 200, 1400, 200] }),
      createDocument('Wall', { c: [1400, 200, 1400, 1000] }),
      createDocument('Wall', { c: [1400, 1000, 900, 1000] }),
      createDocument('Wall', { c: [900, 1000, 800, 1000], door: 'door', ds: 'open' }),
      createDocument('Wall', { c: [800, 1000, 400, 1000] }),
      createDocument('Wall', { c: [400, 1000, 400, 200] }),
      // Inner partition separating the hearth room and storage room
      createDocument('Wall', { c: [900, 200, 900, 500] }),
      createDocument('Wall', { c: [900, 500, 900, 600], door: 'door', ds: 'closed' }),
      createDocument('Wall', { c: [900, 600, 900, 1000] }),
    ],
    lights: [
      createDocument('AmbientLight', {
        x: 650,
        y: 600,
        config: {
          bright: 25,
          dim: 45,
          color: '#f5b864',
          alpha: 0.45,
          animation: { type: 'torch', speed: 4, intensity: 4, reverse: false },
        },
      }),
      createDocument('AmbientLight', {
        x: 1150,
        y: 550,
        config: {
          bright: 20,
          dim: 35,
          color: '#d9c28f',
          alpha: 0.35,
          animation: { type: 'none', speed: 5, intensity: 5, reverse: false },
        },
      }),
    ],
    tokens: [
      createDocument('Token', {
        name: hero1.prototypeToken.name,
        actorId: hero1.id,
        actorLink: true,
        x: 600,
        y: 700,
        disposition: 'friendly',
        ring: hero1.prototypeToken.ring,
        bars: hero1.prototypeToken.bars,
        sight: hero1.prototypeToken.sight,
        light: hero1.prototypeToken.light,
      }),
      createDocument('Token', {
        name: hero2.prototypeToken.name,
        actorId: hero2.id,
        actorLink: true,
        x: 700,
        y: 700,
        disposition: 'friendly',
        ring: hero2.prototypeToken.ring,
        bars: hero2.prototypeToken.bars,
        sight: hero2.prototypeToken.sight,
      }),
      createDocument('Token', {
        name: npcCaptain.name,
        actorId: npcCaptain.id,
        x: 600,
        y: 400,
        disposition: 'neutral',
        ring: {
          enabled: true,
          subjectSrc: null,
          subjectScale: 1,
          ringColor: '#d9c26f',
          backgroundColor: '#29261d',
          effects: 1,
        },
        bars: [
          {
            attribute: 'attributes.hp',
            color: '#d9c26f',
            visibility: 'owner',
            showValues: 'owner',
          },
        ],
      }),
      createDocument('Token', {
        name: npcScout.name,
        actorId: npcScout.id,
        x: 1100,
        y: 300,
        disposition: 'hostile',
        hidden: true,
        ring: {
          enabled: true,
          subjectSrc: null,
          subjectScale: 1,
          ringColor: '#e06f6f',
          backgroundColor: '#2e1d1d',
          effects: 1,
        },
        bars: [
          {
            attribute: 'attributes.hp',
            color: '#e06f6f',
            visibility: 'none',
            showValues: 'none',
          },
        ],
      }),
    ],
    notes: [
      createDocument('Note', {
        entryId: guideJournal.id,
        x: 650,
        y: 500,
        text: isRu ? 'Заметки о постоялом дворе' : 'Wayhouse notes',
      }),
    ],
  });

  const combat = createDocument('Combat', {
    sceneId: scene.id,
    active: true,
    started: false,
    round: 0,
    turn: 0,
    combatants: [
      createDocument('Combatant', {
        actorId: hero1.id,
        name: hero1.name,
        initiative: 18,
        isNpc: false,
      }),
      createDocument('Combatant', {
        actorId: hero2.id,
        name: hero2.name,
        initiative: 15,
        isNpc: false,
      }),
      createDocument('Combatant', {
        actorId: npcScout.id,
        name: npcScout.name,
        initiative: 13,
        isNpc: true,
        hidden: true,
      }),
    ],
  });

  const playlist = createDocument('Playlist', {
    name: isRu ? 'Атмосфера таверны' : 'Wayhouse Ambience',
    channel: 'environment',
    mode: 'sequential',
    sounds: [],
  });

  return {
    scenes: [scene],
    actors: [hero1, hero2, npcCaptain, npcScout],
    journals: [guideJournal],
    folders: [loreFolder],
    combats: [combat],
    playlists: [playlist],
  };
}
