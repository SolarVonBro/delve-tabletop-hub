import {
  areaFlags,
  createDocument,
  type AmbientLightDocument,
  type DrawingDocument,
  type JournalEntryDocument,
  type NoteDocument,
  type PerformanceProfile,
  type RegionDocument,
  type SceneDocument,
  type TileDocument,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';
import type { TokenResourceValue } from '../tokens/index.js';
import { createWallFromPreset } from '../walls/index.js';

export interface DemoSceneBundle {
  scene: SceneDocument;
  resourcesByTokenId: Map<string, TokenResourceValue[]>;
  journalsById?: Map<string, JournalEntryDocument>;
}

const HERO_NAMES = ['Ронан', 'Мира', 'Тали', 'Брана', 'Гримбольд', 'Ярна', 'Сельва', 'Олвен'];

const FOE_NAMES = [
  'Гоблин-налётчик',
  'Орк-берсерк',
  'Скелет-страж',
  'Кровавый голем',
  'Тёмный культист',
  'Кобольд-разведчик',
  'Огр-воин',
  'Огненный элементаль',
  'Древний дракон',
  'Невидимый ассасин',
];

/**
 * Generates an 8192x8192 benchmark scene with 50 diverse tokens (Tiny 0.5x0.5 to Gargantuan 4x4,
 * dispositions, resource bars with Temp HP & Shield, status icons, elevations, and hidden GM tokens)
 * to validate Phase 2 readiness criteria.
 */
export function createBenchmark8kScene(tokenCount = 50): DemoSceneBundle {
  const tokens: TokenDocument[] = [];
  const resourcesByTokenId = new Map<string, TokenResourceValue[]>();
  const gridSize = 100;

  for (let i = 0; i < tokenCount; i++) {
    const isHero = i < 8;
    const isBoss = i === 8;
    const isTiny = !isHero && !isBoss && i % 9 === 0;
    const isLarge = !isHero && !isBoss && i % 7 === 0;
    const isHidden = !isHero && i % 13 === 0;

    const width = isBoss ? 4 : isLarge ? 2 : isTiny ? 0.5 : 1;
    const height = width;

    // Distribute tokens across the central chambers of the 8192x8192 map
    const col = 8 + (i % 10) * 5;
    const row = 8 + Math.floor(i / 10) * 6;
    const x = col * gridSize;
    const y = row * gridSize;

    const name = isHero
      ? HERO_NAMES[i]!
      : isBoss
        ? 'Древний красный дракон'
        : `${FOE_NAMES[i % FOE_NAMES.length]!} #${i - 7}`;

    const disposition = isHero
      ? ('friendly' as const)
      : isHidden
        ? ('secret' as const)
        : i % 11 === 0
          ? ('neutral' as const)
          : ('hostile' as const);

    const statusEffects: string[] = [];
    if (i % 4 === 0) statusEffects.push('frightened:2');
    if (i % 5 === 0) statusEffects.push('off-guard');
    if (isBoss) statusEffects.push('flying', 'aura-fear');

    const token = createDocument('Token', {
      id: `bench-token-${String(i + 1).padStart(2, '0')}`,
      name,
      displayName: isHero || isBoss ? 'always' : 'hover',
      x,
      y,
      elevation: isBoss ? 20 : i % 6 === 0 ? 10 : 0,
      width,
      height,
      rotation: (i * 45) % 360,
      hidden: isHidden,
      disposition,
      ring: {
        enabled: isHero || isBoss,
        ringColor: isHero ? '#c9b07a' : '#d96b6b',
        backgroundColor: '#1c1c1e',
      },
      sight: {
        enabled: isHero,
        range: isHero ? 60 : 30,
        visionMode: i === 1 ? 'darkvision' : 'basic',
      },
      detectionModes:
        i === 0
          ? [{ id: 'lowLightVision', enabled: true, range: 60 }]
          : i === 1
            ? [{ id: 'darkvision', enabled: true, range: 60 }]
            : i === 2
              ? [{ id: 'greaterDarkvision', enabled: true, range: 60 }]
              : [],
      light:
        i === 0
          ? {
              bright: 20,
              dim: 40,
              color: '#ff9d47',
              alpha: 0.55,
              animation: { type: 'torch', speed: 5, intensity: 4, reverse: false },
            }
          : undefined,
      statusEffects,
    });

    tokens.push(token);

    const maxHp = isBoss ? 360 : isHero ? 88 : 42;
    const currentHp = Math.max(5, Math.round(maxHp * (0.35 + ((i * 17) % 65) / 100)));
    resourcesByTokenId.set(token.id, [
      {
        attribute: 'hp',
        value: currentHp,
        max: maxHp,
        temp: isHero && i % 2 === 0 ? 12 : 0,
        shield: isHero && i === 0 ? 20 : 0,
        color: isHero ? '#5fb878' : '#d96b6b',
        visibility: isHero ? 'always' : 'hover',
        showValues: 'owner',
      },
    ]);
  }

  // Architectural dungeon walls, animated doors, secret door, window, and terrain cliff
  const walls: WallDocument[] = [
    // Chamber 1 perimeter (600,600 -> 2400,2000) with east doorway
    createWallFromPreset('normal', [600, 600, 2400, 600]),
    createWallFromPreset('normal', [600, 600, 600, 2000]),
    createWallFromPreset('normal', [600, 2000, 1400, 2000]),
    createWallFromPreset('window', [1400, 2000, 1700, 2000]),
    createWallFromPreset('normal', [1700, 2000, 2400, 2000]),
    createWallFromPreset('normal', [2400, 600, 2400, 1500]),
    createWallFromPreset('door', [2400, 1500, 2400, 1900]),
    createWallFromPreset('normal', [2400, 1900, 2400, 2000]),

    // Central Grand Hall (2800,1200 -> 5400,3200) with secret north door & locked east door
    createWallFromPreset('normal', [2800, 1200, 4000, 1200]),
    createWallFromPreset('secretDoor', [4000, 1200, 4300, 1200]),
    createWallFromPreset('normal', [4300, 1200, 5400, 1200]),
    createWallFromPreset('normal', [2800, 1200, 2800, 1500]),
    createWallFromPreset('door', [2800, 1500, 2800, 1900], { ds: 'open' }),
    createWallFromPreset('normal', [2800, 1900, 2800, 3200]),
    createWallFromPreset('normal', [5400, 1200, 5400, 1700]),
    createWallFromPreset('lockedDoor', [5400, 1700, 5400, 2100]),
    createWallFromPreset('normal', [5400, 2100, 5400, 3200]),
    createWallFromPreset('normal', [2800, 3200, 3600, 3200]),
    createWallFromPreset('normal', [4100, 3200, 5400, 3200]),

    // Terrain pillar ridge inside Grand Hall (allows seeing past 1st, blocks 2nd)
    createWallFromPreset('terrain', [3500, 1900, 3900, 1900]),
    createWallFromPreset('terrain', [3900, 1900, 3900, 2300]),
    createWallFromPreset('terrain', [3900, 2300, 3500, 2300]),
    createWallFromPreset('terrain', [3500, 2300, 3500, 1900]),
  ];

  // Dynamic lights + True Darkness source
  const lights: AmbientLightDocument[] = [
    createDocument('AmbientLight', {
      x: 1100,
      y: 1100,
      config: {
        bright: 25,
        dim: 50,
        color: '#ffb05c',
        alpha: 0.55,
        animation: { type: 'torch', speed: 5, intensity: 4, reverse: false },
      },
    }),
    createDocument('AmbientLight', {
      x: 3300,
      y: 1700,
      config: {
        bright: 30,
        dim: 60,
        color: '#ffe0a3',
        alpha: 0.5,
        animation: { type: 'pulse', speed: 3, intensity: 3, reverse: false },
      },
    }),
    createDocument('AmbientLight', {
      x: 4700,
      y: 2300,
      config: {
        negative: true,
        darknessRank: 2,
        bright: 25,
        dim: 25,
        color: '#06040d',
        alpha: 0.95,
        animation: { type: 'roiling', speed: 4, intensity: 4, reverse: false },
      },
    }),
  ];

  const scene = createDocument('Scene', {
    id: 'bench-scene-8k',
    name: 'Цитадель Дезремона (8192×8192)',
    active: true,
    width: 8192,
    height: 8192,
    padding: 0.25,
    darkness: 0.45,
    tokenVision: true,
    fogExploration: true,
    sharedFog: true,
    grid: {
      type: 'square',
      size: gridSize,
      distance: 5,
      units: 'фт',
      color: '#c9b07a',
      alpha: 0.22,
      offsetX: 0,
      offsetY: 0,
      thickness: 1,
      diagonals: '5-10-5',
    },
    tilePyramid: {
      tileSize: 512,
      maxLod: 4,
      width: 8192,
      height: 8192,
      format: 'webp',
      baseHash: 'procedural-8k-citadel',
    },
    walls,
    lights,
    tokens,
  });

  return { scene, resourcesByTokenId };
}

/**
 * Generates the Phase 4 Readiness Showcase: a complete Multi-Story Tavern
 * (Basement + 1st Floor + 2nd Floor + Roof, Overhead Roof with auto-occlusion,
 * Stairwell Region elevating tokens between floors, Difficult Terrain Courtyard Region x2,
 * PF2e Measured Template, Drawings, and Journal-linked Map Pins) working out of the box.
 */
export function createMultiStoryTavernScene(): DemoSceneBundle {
  const gridSize = 100;

  const tavernJournal = createDocument('JournalEntry', {
    id: 'journal-tavern',
    name: 'Таверна «Золотая Латунь»',
    pages: [
      createDocument('JournalPage', {
        id: 'page-hearth',
        type: 'text',
        name: 'Очаг и лестница',
        content:
          '<p>Тёплый зал на первом этаже. В северо-восточном углу — дубовая лестница на второй этаж, во дворе за порогом — размытая грязью дорога (труднопроходимая местность ×2).</p>',
      }),
    ],
  });

  const walls: WallDocument[] = [
    // Floor 1 exterior (400,400 -> 1400,1100), elevation 0..10
    createWallFromPreset('normal', [400, 400, 1400, 400], { elevation: { bottom: 0, top: 10 } }),
    createWallFromPreset('normal', [400, 400, 400, 1100], { elevation: { bottom: 0, top: 10 } }),
    createWallFromPreset('normal', [1400, 400, 1400, 1100], { elevation: { bottom: 0, top: 10 } }),
    createWallFromPreset('normal', [400, 1100, 800, 1100], { elevation: { bottom: 0, top: 10 } }),
    createWallFromPreset('door', [800, 1100, 1000, 1100], {
      id: 'tavern-front-door',
      elevation: { bottom: 0, top: 10 },
    }),
    createWallFromPreset('window', [1000, 1100, 1200, 1100], { elevation: { bottom: 0, top: 10 } }),
    createWallFromPreset('normal', [1200, 1100, 1400, 1100], { elevation: { bottom: 0, top: 10 } }),

    // Floor 2 exterior & inner room (400,400 -> 1400,1100), elevation 10..20
    createWallFromPreset('normal', [400, 400, 1400, 400], { elevation: { bottom: 10, top: 20 } }),
    createWallFromPreset('normal', [400, 400, 400, 1100], { elevation: { bottom: 10, top: 20 } }),
    createWallFromPreset('normal', [1400, 400, 1400, 1100], { elevation: { bottom: 10, top: 20 } }),
    createWallFromPreset('normal', [400, 1100, 1400, 1100], { elevation: { bottom: 10, top: 20 } }),
    createWallFromPreset('normal', [800, 400, 800, 800], { elevation: { bottom: 10, top: 20 } }),
    createWallFromPreset('lockedDoor', [800, 800, 800, 950], {
      id: 'tavern-f2-door',
      elevation: { bottom: 10, top: 20 },
    }),
    createWallFromPreset('normal', [800, 950, 800, 1100], { elevation: { bottom: 10, top: 20 } }),
  ];

  const tiles: TileDocument[] = [
    // Floor 2 deck over west half (leaves east half open as balcony overlooking Floor 1!)
    createDocument('Tile', {
      id: 'tile-floor2-deck',
      x: 400,
      y: 400,
      width: 500,
      height: 700,
      elevation: 10,
      overhead: true,
      texture: { tint: '#3b332b' },
      occlusion: { mode: 'fade', alpha: 0.12 },
    }),
    // Tavern Roof covering the entire building at elevation 20
    createDocument('Tile', {
      id: 'tile-tavern-roof',
      x: 380,
      y: 380,
      width: 1040,
      height: 740,
      elevation: 20,
      overhead: true,
      texture: { tint: '#4a3228' },
      restrictions: { light: true, weather: true },
      occlusion: { mode: 'roof', alpha: 0 },
    }),
  ];

  const regions: RegionDocument[] = [
    // Stairwell UP (Floor 1 -> Floor 2)
    createDocument('Region', {
      id: 'region-stairs-up',
      name: 'Лестница вверх (на 2 этаж)',
      color: '#5cc8ff',
      visibility: 'always',
      elevation: { bottom: 0, top: 10 },
      shapes: [{ type: 'rectangle', x: 1100, y: 500, width: 200, height: 200 }],
      behaviors: [
        createDocument('RegionBehavior', {
          type: 'elevation',
          name: 'Подъём на 2 этаж',
          targetElevation: 10,
          mode: 'set',
          events: ['tokenEnter'],
        }),
        createDocument('RegionBehavior', {
          type: 'notify',
          name: 'Уведомление о подъёме',
          message: 'Токен поднялся на 2 этаж таверны (+10 фт)',
          events: ['tokenEnter'],
        }),
      ],
    }),
    // Stairwell DOWN (Floor 2 -> Floor 1)
    createDocument('Region', {
      id: 'region-stairs-down',
      name: 'Лестница вниз (на 1 этаж)',
      color: '#b18aff',
      visibility: 'always',
      elevation: { bottom: 10, top: 20 },
      shapes: [{ type: 'rectangle', x: 1100, y: 700, width: 200, height: 200 }],
      behaviors: [
        createDocument('RegionBehavior', {
          type: 'elevation',
          name: 'Спуск на 1 этаж',
          targetElevation: 0,
          mode: 'set',
          events: ['tokenEnter'],
        }),
      ],
    }),
    // Courtyard Difficult Terrain (x2 movement cost for PF2e ruler & A*!)
    createDocument('Region', {
      id: 'region-difficult-mud',
      name: 'Грязь и бочки (трудн. ×2)',
      color: '#e89149',
      visibility: 'always',
      elevation: { bottom: 0, top: 10 },
      shapes: [{ type: 'rectangle', x: 400, y: 1200, width: 900, height: 300 }],
      behaviors: [
        createDocument('RegionBehavior', {
          type: 'movementCost',
          name: 'Труднопроходимая местность ×2',
          multiplier: 2,
          terrainTag: 'difficult',
        }),
      ],
    }),
    // Indoor Weather Suppression under Tavern Roof
    createDocument('Region', {
      id: 'region-indoors',
      name: 'Внутри таверны',
      color: '#79b882',
      elevation: { bottom: 0, top: 20 },
      shapes: [{ type: 'rectangle', x: 400, y: 400, width: 1000, height: 700 }],
      behaviors: [
        createDocument('RegionBehavior', {
          type: 'suppressWeather',
          name: 'Крыша защищает от дождя',
        }),
      ],
    }),
    // The area of a spell: a cone of 15 feet
    createDocument('Region', {
      id: 'region-cone-demo',
      name: 'Огненный конус',
      color: '#ff8a3d',
      visibility: 'always',
      highlightMode: 'coverage',
      displayMeasurements: true,
      elevation: { bottom: 0, top: 10 },
      shapes: [{ type: 'cone', x: 800, y: 900, radius: 300, angle: 90, rotation: 315 }],
      flags: areaFlags({ shape: 'cone' }),
    }),
  ];

  const lights: AmbientLightDocument[] = [
    createDocument('AmbientLight', {
      id: 'tavern-hearth-light',
      x: 650,
      y: 750,
      elevation: 0,
      config: {
        bright: 25,
        dim: 45,
        color: '#ff9d47',
        alpha: 0.55,
        animation: { type: 'torch', speed: 5, intensity: 4, reverse: false },
      },
    }),
    createDocument('AmbientLight', {
      id: 'tavern-f2-lamp',
      x: 600,
      y: 650,
      elevation: 10,
      config: {
        bright: 20,
        dim: 35,
        color: '#ffe0a3',
        alpha: 0.5,
      },
    }),
  ];

  const tokens: TokenDocument[] = [
    createDocument('Token', {
      id: 'tavern-hero',
      name: 'Ронан',
      displayName: 'always',
      x: 800,
      y: 1200,
      elevation: 0,
      disposition: 'friendly',
      ring: { enabled: true, ringColor: '#c9b07a', backgroundColor: '#1c1c1e' },
      sight: { enabled: true, range: 60 },
      light: { bright: 15, dim: 30, color: '#ffcf86', alpha: 0.45 },
    }),
    createDocument('Token', {
      id: 'tavern-barkeep',
      name: 'Трактирщик',
      displayName: 'always',
      x: 600,
      y: 700,
      elevation: 0,
      disposition: 'neutral',
      ring: { enabled: true, ringColor: '#79b882', backgroundColor: '#1c1c1e' },
    }),
    createDocument('Token', {
      id: 'tavern-bandit-f1',
      name: 'Разбойник (1 эт.)',
      displayName: 'hover',
      x: 1000,
      y: 800,
      elevation: 0,
      disposition: 'hostile',
    }),
    createDocument('Token', {
      id: 'tavern-sniper-f2',
      name: 'Снайпер (2 эт.)',
      displayName: 'always',
      x: 600,
      y: 600,
      elevation: 10,
      disposition: 'hostile',
    }),
  ];

  const drawings: DrawingDocument[] = [
    createDocument('Drawing', {
      id: 'drw-tavern-title',
      x: 650,
      y: 280,
      elevation: 0,
      shape: { type: 'rect', width: 500, height: 70, points: [] },
      fillType: 'solid',
      fillColor: '#242427',
      fillAlpha: 0.75,
      strokeWidth: 2,
      strokeColor: '#c9b07a',
      text: 'Таверна «Золотая Латунь»',
      fontSize: 22,
      textColor: '#c9b07a',
      overhead: true,
    }),
  ];

  const notes: NoteDocument[] = [
    createDocument('Note', {
      id: 'note-hearth',
      entryId: tavernJournal.id,
      pageId: 'page-hearth',
      x: 650,
      y: 750,
      elevation: 0,
      text: 'Очаг таверны',
      icon: 'book',
      iconTint: '#c9b07a',
      delveMarkerId: 'delve-mk-tavern-hearth',
    }),
  ];

  const resourcesByTokenId = new Map<string, TokenResourceValue[]>([
    [
      'tavern-hero',
      [
        {
          attribute: 'hp',
          value: 78,
          max: 88,
          temp: 10,
          shield: 15,
          color: '#5fb878',
          visibility: 'always',
          showValues: 'owner',
        },
      ],
    ],
    [
      'tavern-bandit-f1',
      [
        {
          attribute: 'hp',
          value: 30,
          max: 40,
          color: '#d96b6b',
          visibility: 'hover',
          showValues: 'owner',
        },
      ],
    ],
    [
      'tavern-sniper-f2',
      [
        {
          attribute: 'hp',
          value: 35,
          max: 35,
          color: '#d96b6b',
          visibility: 'hover',
          showValues: 'owner',
        },
      ],
    ],
  ]);

  const scene = createDocument('Scene', {
    id: 'scene-tavern-2f',
    name: 'Таверна «Золотая Латунь» (2 этажа)',
    active: true,
    width: 2000,
    height: 1800,
    padding: 0.2,
    darkness: 0.25,
    tokenVision: true,
    fogExploration: false,
    sharedFog: true,
    grid: {
      type: 'square',
      size: gridSize,
      distance: 5,
      units: 'фт',
      color: '#c9b07a',
      alpha: 0.22,
      offsetX: 0,
      offsetY: 0,
      thickness: 1,
      diagonals: '5-10-5',
    },
    levels: [
      {
        id: 'lvl-basement',
        name: 'Подвал (-10..0 фт)',
        bottom: -10,
        top: 0,
        visibleByDefault: true,
      },
      { id: 'lvl-floor1', name: '1 этаж (0..10 фт)', bottom: 0, top: 10, visibleByDefault: true },
      { id: 'lvl-floor2', name: '2 этаж (10..20 фт)', bottom: 10, top: 20, visibleByDefault: true },
      { id: 'lvl-roof', name: 'Крыша (20..30 фт)', bottom: 20, top: 30, visibleByDefault: true },
    ],
    walls,
    tiles,
    regions,
    lights,
    tokens,
    drawings,
    notes,
  });

  return {
    scene,
    resourcesByTokenId,
    journalsById: new Map([[tavernJournal.id, tavernJournal]]),
  };
}

export const DEFAULT_BENCHMARK_PROFILE: PerformanceProfile = 'balanced';
