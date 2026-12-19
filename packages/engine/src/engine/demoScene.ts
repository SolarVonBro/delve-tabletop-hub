import {
  createDocument,
  type PerformanceProfile,
  type SceneDocument,
  type TokenDocument,
} from '@delve/shared';
import type { TokenResourceValue } from '../tokens/index.js';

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

  const scene = createDocument('Scene', {
    id: 'bench-scene-8k',
    name: 'Цитадель Дезремона (8192×8192)',
    active: true,
    width: 8192,
    height: 8192,
    padding: 0.25,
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
    tokens,
  });

  return { scene, resourcesByTokenId };
}

export const DEFAULT_BENCHMARK_PROFILE: PerformanceProfile = 'balanced';
