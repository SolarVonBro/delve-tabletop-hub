import {
  createDocument,
  type AmbientLightDocument,
  type PerformanceProfile,
  type SceneDocument,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';
import type { TokenResourceValue } from '../tokens/index.js';
import { createWallFromPreset } from '../walls/index.js';

export interface DemoSceneBundle {
  scene: SceneDocument;
  resourcesByTokenId: Map<string, TokenResourceValue[]>;
}

const HERO_NAMES = ['Валерос', 'Мерисиэль', 'Эзра', 'Кира', 'Фумбус', 'Амири', 'Сеони', 'Лини'];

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

export const DEFAULT_BENCHMARK_PROFILE: PerformanceProfile = 'balanced';
