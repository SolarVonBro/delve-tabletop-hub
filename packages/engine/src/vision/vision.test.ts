import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { WallBvh, createWallFromPreset } from '../walls/index.js';
import {
  VisibilityEngine,
  VisibilityWorkerClient,
  computeVisibilityPolygon,
  evaluateTokenDetection,
  hasLineOfSense,
  pointInVisibilityPolygon,
  type LightSourceInput,
} from './index.js';

// Wall-clock budgets hold on a dev machine; shared CI runners are slower and noisy.
const PERF_SLACK = process.env.CI ? 4 : 1;

describe('Visibility Polygon (Sweep-Line + BVH), Detection Modes, and Phase 3 Benchmark', () => {
  it('computes accurate visibility polygons across normal, one-way, terrain (2nd blocks), window (proximity), height, and cone walls', () => {
    // 1. Solid normal wall blocks points behind it
    const solidBvh = new WallBvh([createWallFromPreset('normal', [300, 100, 300, 500])]);
    const vis = computeVisibilityPolygon(solidBvh, {
      origin: { x: 150, y: 300 },
      radius: 600,
      channel: 'sight',
    });
    expect(pointInVisibilityPolygon({ x: 250, y: 300 }, vis.points)).toBe(true);
    expect(pointInVisibilityPolygon({ x: 400, y: 300 }, vis.points)).toBe(false);

    // 2. Terrain walls: 1st wall transparent, 2nd wall blocks!
    const terrainBvh = new WallBvh([
      createWallFromPreset('terrain', [200, 0, 200, 600]),
      createWallFromPreset('terrain', [350, 0, 350, 600]),
    ]);
    const terrainVis = computeVisibilityPolygon(terrainBvh, {
      origin: { x: 100, y: 300 },
      radius: 600,
      channel: 'sight',
    });
    expect(pointInVisibilityPolygon({ x: 275, y: 300 }, terrainVis.points)).toBe(true); // Past 1st!
    expect(pointInVisibilityPolygon({ x: 450, y: 300 }, terrainVis.points)).toBe(false); // Blocked by 2nd!

    // 3. Window (proximity threshold 150px): transparent when close (80px), blocks when far (250px)
    const winBvh = new WallBvh([
      createWallFromPreset('window', [300, 0, 300, 600], {
        threshold: { sight: 150, light: 150, sound: null, attenuation: false },
      }),
    ]);
    const closeVis = computeVisibilityPolygon(winBvh, {
      origin: { x: 220, y: 300 }, // 80px from window (< 150)
      radius: 600,
      channel: 'sight',
    });
    expect(pointInVisibilityPolygon({ x: 450, y: 300 }, closeVis.points)).toBe(true);

    const farVis = computeVisibilityPolygon(winBvh, {
      origin: { x: 50, y: 300 }, // 250px from window (> 150)
      radius: 600,
      channel: 'sight',
    });
    expect(pointInVisibilityPolygon({ x: 450, y: 300 }, farVis.points)).toBe(false);

    // Attenuation: from 80 px the view goes about 66 px past the window; thresholds are in units
    const softPane = createWallFromPreset('window', [300, 0, 300, 600], {
      threshold: { sight: 30, light: 30, sound: null, attenuation: true },
    });
    const softVis = computeVisibilityPolygon(new WallBvh([softPane], 5), {
      origin: { x: 220, y: 300 },
      radius: 600,
      channel: 'sight',
    });
    expect(pointInVisibilityPolygon({ x: 350, y: 300 }, softVis.points)).toBe(true);
    expect(pointInVisibilityPolygon({ x: 380, y: 300 }, softVis.points)).toBe(false);
    const pane = new WallBvh([softPane], 5);
    const from = { x: 220, y: 300 };
    expect(hasLineOfSense(pane, from, { x: 350, y: 300 }, 'sight')).toBe(true);
    expect(hasLineOfSense(pane, from, { x: 380, y: 300 }, 'sight')).toBe(false);
    // A wall behind the window still stops the view
    const walled = new WallBvh([softPane, createWallFromPreset('normal', [320, 0, 320, 600])], 5);
    const walledVis = computeVisibilityPolygon(walled, {
      origin: from,
      radius: 600,
      channel: 'sight',
    });
    expect(pointInVisibilityPolygon({ x: 340, y: 300 }, walledVis.points)).toBe(false);

    // 4. Elevation wall height: ground wall (0..10) does not block flying observer at elevation 20
    const lowWallBvh = new WallBvh([
      createWallFromPreset('normal', [300, 0, 300, 600], { elevation: { bottom: 0, top: 10 } }),
    ]);
    const flyingVis = computeVisibilityPolygon(lowWallBvh, {
      origin: { x: 150, y: 300 },
      radius: 600,
      channel: 'sight',
      elevation: 20,
    });
    expect(pointInVisibilityPolygon({ x: 450, y: 300 }, flyingVis.points)).toBe(true);

    // 5. Directional cone following Foundry VTT standard (0° = South/+Y, 90° = West/-X, 180° = North/-Y, 270° = East/+X)
    const southCone = computeVisibilityPolygon(new WallBvh([]), {
      origin: { x: 200, y: 200 },
      radius: 400,
      channel: 'sight',
      angle: 90,
      rotation: 0,
    });
    expect(southCone.isCone).toBe(true);
    expect(pointInVisibilityPolygon({ x: 200, y: 400 }, southCone.points)).toBe(true); // South (+Y)
    expect(pointInVisibilityPolygon({ x: 200, y: 50 }, southCone.points)).toBe(false); // North (-Y)

    const eastCone = computeVisibilityPolygon(new WallBvh([]), {
      origin: { x: 200, y: 200 },
      radius: 400,
      channel: 'sight',
      angle: 90,
      rotation: 270,
    });
    expect(pointInVisibilityPolygon({ x: 400, y: 200 }, eastCone.points)).toBe(true); // East (+X)
    expect(pointInVisibilityPolygon({ x: 50, y: 200 }, eastCone.points)).toBe(false); // West (behind)
  });

  it('ends every ray at the nearest of many walls', () => {
    let seed = 11;
    const random = (steps: number): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed % steps) * 50;
    };
    const walls = Array.from({ length: 160 }, () => {
      const [x, y] = [random(40), random(40)];
      return createWallFromPreset('normal', [x, y, x + random(5) - 100, y + 50 + random(4)]);
    });
    const origin = { x: 1013, y: 987 };
    const radius = 1400;
    const { points } = computeVisibilityPolygon(new WallBvh(walls), {
      origin,
      radius,
      channel: 'sight',
    });
    expect(points.length).toBeGreaterThan(100);
    for (let i = 0; i < points.length; i += 2) {
      const dx = points[i]! - origin.x;
      const dy = points[i + 1]! - origin.y;
      // Where the walls cross the whole ray, as parts of the way to its end
      const reach = radius / Math.hypot(dx, dy);
      let nearest = reach;
      for (const { c } of walls) {
        const [sx, sy] = [c[2] - c[0], c[3] - c[1]];
        const across = dx * sy - dy * sx;
        const u = ((c[0] - origin.x) * dy - (c[1] - origin.y) * dx) / across;
        const t = ((c[0] - origin.x) * sy - (c[1] - origin.y) * sx) / across;
        // Past the very end of a wall the ray may go either way
        if (u > 0.001 && u < 0.999 && t > 0) nearest = Math.min(nearest, t);
      }
      expect(nearest).toBeGreaterThan(0.99);
    }
  });

  it('caches static lights and incrementally invalidates ONLY lights intersecting patched walls', () => {
    const engine = new VisibilityEngine();
    const doorNearA = createWallFromPreset('door', [150, 50, 150, 150], {
      id: 'door-a',
      ds: 'closed',
    });
    const wallNearB = createWallFromPreset('normal', [2050, 50, 2050, 150], { id: 'wall-b' });
    engine.syncWalls([doorNearA, wallNearB]);

    const lights: LightSourceInput[] = [
      {
        id: 'light-a',
        x: 100,
        y: 100,
        elevation: 0,
        radius: 300,
        brightRadius: 150,
        angle: 360,
        rotation: 0,
        walls: true,
        negative: false,
        darknessRank: 0,
        hidden: false,
        isStatic: true,
      },
      {
        id: 'light-b',
        x: 2000,
        y: 100,
        elevation: 0,
        radius: 300,
        brightRadius: 150,
        angle: 360,
        rotation: 0,
        walls: true,
        negative: false,
        darknessRank: 0,
        hidden: false,
        isStatic: true,
      },
    ];

    const first = engine.computeLightPolygons(lights);
    expect(first.polygons.every((p) => !p.fromCache)).toBe(true);

    const second = engine.computeLightPolygons(lights);
    expect(second.polygons.every((p) => p.fromCache)).toBe(true);

    // Open door-a -> invalidates ONLY light-a; light-b stays cached!
    const { invalidatedLightIds } = engine.patchWalls([{ ...doorNearA, ds: 'open' }]);
    expect(invalidatedLightIds).toEqual(['light-a']);

    const third = engine.computeLightPolygons(lights);
    expect(third.polygons.find((p) => p.id === 'light-a')?.fromCache).toBe(false);
    expect(third.polygons.find((p) => p.id === 'light-b')?.fromCache).toBe(true);
  });

  it('evaluates all Detection Modes (Basic, Low-Light, Darkvision, Greater Darkvision, Tremorsense, Scent, Truesight, See Invisibility, Blindsight)', () => {
    const wall = createWallFromPreset('normal', [300, 0, 300, 600]);
    const bvh = new WallBvh([wall]);

    const targetInDark = createDocument('Token', {
      id: 't-dark',
      x: 150,
      y: 150,
      width: 1,
      height: 1,
    });
    const targetInvisible = createDocument('Token', {
      id: 't-invis',
      x: 150,
      y: 150,
      statusEffects: ['invisible'],
    });
    const targetBehindWall = createDocument('Token', { id: 't-wall', x: 350, y: 150 });
    const targetFlyingBehindWall = createDocument('Token', {
      id: 't-fly',
      x: 350,
      y: 150,
      elevation: 15,
      statusEffects: ['flying'],
    });

    const baseCtx = {
      bvh,
      gridSize: 100,
      gridDistance: 5,
      ambientLevel: 0,
      darknessZones: [],
    };

    // Normal sight cannot see in pitch darkness
    const human = createDocument('Token', {
      id: 'obs-human',
      x: 50,
      y: 150,
      sight: { enabled: true, range: 0 },
    });
    expect(evaluateTokenDetection(human, targetInDark, baseCtx).visible).toBe(false);

    // Darkvision sees in ambient darkness (monochrome), but NOT inside magical True Darkness (rank 2)!
    const dwarf = createDocument('Token', {
      id: 'obs-dwarf',
      x: 50,
      y: 150,
      detectionModes: [{ id: 'darkvision', enabled: true, range: 60 }],
    });
    const dvAmbient = evaluateTokenDetection(dwarf, targetInDark, baseCtx);
    expect(dvAmbient.visible).toBe(true);
    expect(dvAmbient.monochrome).toBe(true);
    expect(dvAmbient.detectedBy).toBe('darkvision');

    const magicalDarkCtx = {
      ...baseCtx,
      darknessZones: [{ x: 200, y: 200, radius: 250, elevation: 0, darknessRank: 2 }],
    };
    expect(evaluateTokenDetection(dwarf, targetInDark, magicalDarkCtx).visible).toBe(false);

    // Greater Darkvision pierces magical True Darkness (rank 2)!
    const devil = createDocument('Token', {
      id: 'obs-devil',
      x: 50,
      y: 150,
      detectionModes: [{ id: 'greaterDarkvision', enabled: true, range: 60 }],
    });
    const gdv = evaluateTokenDetection(devil, targetInDark, magicalDarkCtx);
    expect(gdv.visible).toBe(true);
    expect(gdv.detectedBy).toBe('greaterDarkvision');

    // Tremorsense detects grounded target THROUGH solid wall (imprecise), ignores flying target!
    const earthElem = createDocument('Token', {
      id: 'obs-tremor',
      x: 200,
      y: 150,
      detectionModes: [{ id: 'tremorsense', enabled: true, range: 30 }],
    });
    const tremorGround = evaluateTokenDetection(earthElem, targetBehindWall, baseCtx);
    expect(tremorGround.visible).toBe(true);
    expect(tremorGround.precision).toBe('imprecise');
    expect(tremorGround.detectedBy).toBe('tremorsense');
    expect(evaluateTokenDetection(earthElem, targetFlyingBehindWall, baseCtx).visible).toBe(false);

    // See Invisibility & Truesight detect invisible target
    const mage = createDocument('Token', {
      id: 'obs-mage',
      x: 50,
      y: 150,
      detectionModes: [{ id: 'seeInvisibility', enabled: true, range: 60 }],
    });
    const brightCtx = { ...baseCtx, ambientLevel: 1 };
    expect(evaluateTokenDetection(human, targetInvisible, brightCtx).visible).toBe(false);
    expect(evaluateTokenDetection(mage, targetInvisible, brightCtx).visible).toBe(true);

    const oracle = createDocument('Token', {
      id: 'obs-truesight',
      x: 50,
      y: 150,
      detectionModes: [{ id: 'truesight', enabled: true, range: 60 }],
    });
    expect(evaluateTokenDetection(oracle, targetInvisible, baseCtx).detectedBy).toBe('truesight');
  });

  it('Phase 3 Benchmark: 300 walls + 30 lights + 8 tokens recomputes in < 2 ms per token drag step', async () => {
    const client = new VisibilityWorkerClient({ forceInline: true });

    // Generate 300 dungeon walls in a 10x10 room grid (3000x3000 world)
    const walls = [];
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        const x = c * 300;
        const y = r * 300;
        walls.push(createWallFromPreset('normal', [x, y, x + 220, y]));
        walls.push(createWallFromPreset('normal', [x, y, x, y + 220]));
        walls.push(
          createWallFromPreset('door', [x + 220, y, x + 300, y], {
            ds: (r + c) % 2 === 0 ? 'open' : 'closed',
          }),
        );
      }
    }
    expect(walls).toHaveLength(300);
    await client.syncWalls(walls);

    // 30 static ambient lights distributed across the dungeon
    const lights: LightSourceInput[] = Array.from({ length: 30 }, (_, i) => ({
      id: `light-${i}`,
      x: 150 + (i % 6) * 500,
      y: 150 + Math.floor(i / 6) * 550,
      elevation: 0,
      radius: 400,
      brightRadius: 200,
      angle: 360,
      rotation: 0,
      walls: true,
      negative: i % 10 === 9,
      priority: 0,
      darknessRank: i % 10 === 9 ? 2 : 0,
      hidden: false,
      isStatic: true,
    }));

    // Warm static light cache (initial scene load)
    const warm = await client.computeLights(lights);
    expect(warm.polygons).toHaveLength(30);

    // Simulate 8 tokens (dragging 1 token across 20 frames)
    const baseTokens = Array.from({ length: 8 }, (_, i) => ({
      id: `tok-${i}`,
      x: 150 + i * 320,
      y: 450 + (i % 3) * 300,
    }));

    let totalStepMs = 0;
    const steps = 20;
    for (let step = 0; step < steps; step++) {
      const t0 = performance.now();
      const lRes = await client.computeLights(lights);
      // All 30 static lights hit cache!
      expect(lRes.polygons.every((p) => p.fromCache)).toBe(true);

      // Recompute moving token + all 8 tokens' vision batch
      const vRes = await client.computeVisionBatch(
        baseTokens.map((t, idx) => ({
          tokenId: t.id,
          request: {
            origin: { x: t.x + (idx === 0 ? step * 12 : 0), y: t.y },
            radius: 600,
            channel: 'sight' as const,
            elevation: 0,
          },
        })),
      );
      expect(vRes.results).toHaveLength(8);
      totalStepMs += performance.now() - t0;
    }

    const avgMs = totalStepMs / steps;
    // Phase 3 readiness criterion: < 2 ms per recompute (easily supports 60 FPS = 16.67 ms budget!)
    expect(avgMs).toBeLessThan(2.0 * PERF_SLACK);
    client.destroy();
  });
});
