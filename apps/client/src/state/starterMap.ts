import type { MapPlan, MapShape } from '@delve/engine';

/**
 * Procedural map of the starter scene «Old Bridge Wayhouse» (1800×1200, 100 px grid).
 * The stone hall matches the scene walls exactly: hall (400,200)–(1400,1000), north door at
 * x 900–1000, south door at x 800–900, inner door at y 500–600 of the partition x = 900.
 */
export const STARTER_MAP_WIDTH = 1800;
export const STARTER_MAP_HEIGHT = 1200;

const WALL = 24;
const H = WALL / 2;

function wallH(x0: number, x1: number, y: number): MapShape {
  return { kind: 'rect', material: 'wall', x: x0 - H, y: y - H, w: x1 - x0 + WALL, h: WALL };
}

function wallV(x: number, y0: number, y1: number): MapShape {
  return { kind: 'rect', material: 'wall', x: x - H, y: y0 - H, w: WALL, h: y1 - y0 + WALL };
}

function riverBank(offset: number): [number, number][] {
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let y = -20; y <= STARTER_MAP_HEIGHT + 20; y += 40) {
    left.push([1520 - offset + Math.sin(y / 180) * 30, y]);
    right.push([1695 + offset + Math.sin(y / 200 + 1) * 25, y]);
  }
  return [...left, ...right.reverse()];
}

export function createWayhouseMapPlan(seed = 1207): MapPlan {
  const shapes: MapShape[] = [
    // River with muddy banks
    { kind: 'polygon', material: 'dirt', points: riverBank(22) },
    { kind: 'polygon', material: 'water', points: riverBank(0) },
    // Roads: from the bridge round the hall to the south door, and west out of the map
    {
      kind: 'path',
      material: 'dirt',
      width: 76,
      points: [
        [1500, 610],
        [1450, 650],
        [1445, 1070],
        [1120, 1110],
        [850, 1090],
        [850, 1010],
      ],
    },
    {
      kind: 'path',
      material: 'dirt',
      width: 64,
      points: [
        [850, 1090],
        [520, 1120],
        [0, 1145],
      ],
    },
    {
      kind: 'path',
      material: 'dirt',
      width: 48,
      points: [
        [950, 190],
        [975, 90],
        [1000, 0],
      ],
    },
    // Bridge with rails
    { kind: 'rect', material: 'bridge', x: 1470, y: 560, w: 270, h: 100 },
    { kind: 'rect', material: 'table', x: 1470, y: 552, w: 270, h: 10 },
    { kind: 'rect', material: 'table', x: 1470, y: 658, w: 270, h: 10 },
    // Hall floors
    { kind: 'rect', material: 'wood-floor', x: 400, y: 200, w: 500, h: 800 },
    { kind: 'rect', material: 'flagstone', x: 900, y: 200, w: 500, h: 800 },
    // Walls (door gaps left open)
    wallH(400, 900, 200),
    wallH(1000, 1400, 200),
    wallH(400, 800, 1000),
    wallH(900, 1400, 1000),
    wallV(400, 200, 1000),
    wallV(1400, 200, 1000),
    wallV(900, 200, 500),
    wallV(900, 600, 1000),
    // Door thresholds
    { kind: 'rect', material: 'bridge', x: 900 + H, y: 200 - H, w: 100 - WALL, h: WALL },
    { kind: 'rect', material: 'bridge', x: 800 + H, y: 1000 - H, w: 100 - WALL, h: WALL },
    { kind: 'rect', material: 'bridge', x: 900 - H, y: 500 + H, w: WALL, h: 100 - WALL },
    // Hearth room: hearth, rug, tables and benches
    { kind: 'rect', material: 'wall', x: 400, y: 520, w: 100, h: 160 },
    { kind: 'rect', material: 'hearth', x: 418, y: 545, w: 64, h: 110 },
    { kind: 'rect', material: 'rug', x: 540, y: 520, w: 200, h: 160 },
    { kind: 'rect', material: 'table', x: 560, y: 290, w: 150, h: 60 },
    { kind: 'rect', material: 'table', x: 560, y: 262, w: 150, h: 14 },
    { kind: 'rect', material: 'table', x: 560, y: 364, w: 150, h: 14 },
    { kind: 'rect', material: 'table', x: 590, y: 780, w: 150, h: 60 },
    { kind: 'rect', material: 'table', x: 590, y: 752, w: 150, h: 14 },
    { kind: 'rect', material: 'table', x: 590, y: 854, w: 150, h: 14 },
    // Storage: crates and barrels
    { kind: 'rect', material: 'crate', x: 1290, y: 225, w: 50, h: 50 },
    { kind: 'rect', material: 'crate', x: 1342, y: 225, w: 46, h: 46 },
    { kind: 'rect', material: 'crate', x: 1295, y: 280, w: 48, h: 48 },
    { kind: 'rect', material: 'crate', x: 940, y: 900, w: 50, h: 50 },
    { kind: 'circle', material: 'barrel', x: 1345, y: 940, r: 22 },
    { kind: 'circle', material: 'barrel', x: 1295, y: 948, r: 22 },
    { kind: 'circle', material: 'barrel', x: 1352, y: 888, r: 22 },
    // Trees and rocks
    { kind: 'circle', material: 'canopy', x: 150, y: 170, r: 92 },
    { kind: 'circle', material: 'canopy', x: 290, y: 430, r: 70 },
    { kind: 'circle', material: 'canopy', x: 120, y: 790, r: 86 },
    { kind: 'circle', material: 'canopy', x: 260, y: 960, r: 58 },
    { kind: 'circle', material: 'canopy', x: 1180, y: 80, r: 62 },
    { kind: 'circle', material: 'canopy', x: 1785, y: 250, r: 80 },
    { kind: 'circle', material: 'canopy', x: 1790, y: 900, r: 72 },
    { kind: 'circle', material: 'rock', x: 1462, y: 300, r: 22 },
    { kind: 'circle', material: 'rock', x: 520, y: 1160, r: 18 },
    { kind: 'circle', material: 'rock', x: 44, y: 500, r: 26 },
    { kind: 'circle', material: 'rock', x: 1240, y: 1150, r: 16 },
  ];
  return {
    width: STARTER_MAP_WIDTH,
    height: STARTER_MAP_HEIGHT,
    seed,
    base: 'grass',
    shapes,
  };
}
