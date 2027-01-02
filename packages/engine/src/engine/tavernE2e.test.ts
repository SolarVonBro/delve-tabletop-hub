import { describe, expect, it } from 'vitest';
import { LevelManager } from '../levels/index.js';
import { RegionEngine, RegionWatch, tokensInRegion, wallTest } from '../regions/index.js';
import { SmartRuler } from '../ruler/index.js';
import { WallBvh } from '../walls/index.js';
import { createMultiStoryTavernScene } from './demoScene.js';

const standing = ({ x, y, elevation }: { x: number; y: number; elevation: number }) => ({
  rect: { x, y, width: 100, height: 100 },
  elevation,
  radiusPx: 50,
});

describe('Phase 4 Readiness E2E: Multi-Story Tavern (2 Floors + Roof + Stairs Region + Difficult Terrain)', () => {
  it('runs the complete 2-story tavern workflow out of the box without any external modules', () => {
    const { scene, journalsById } = createMultiStoryTavernScene();
    const levels = new LevelManager(scene.levels);
    const regions = new RegionEngine(scene.regions);
    const bvh = new WallBvh(scene.walls);
    const ruler = new SmartRuler('u-alice', '#5fb878');

    levels.setActiveLevel('lvl-floor1');

    const hero = structuredClone(scene.tokens.find((t) => t.id === 'tavern-hero')!);
    expect(hero.elevation).toBe(0);

    // 1. Hero starts outside in mud courtyard -> Roof is opaque & mud region is Difficult Terrain x2
    const roofOutside = levels
      .evaluateTiles(scene.tiles, {
        tokens: [standing(hero)],
        activeLevel: null,
        isGm: false,
      })
      .find((t) => t.tile.id === 'tile-tavern-roof')!;
    expect(roofOutside.occluded).toBe(false);
    expect(roofOutside.visible).toBe(true);
    expect(regions.getMovementDifficultyAt({ x: 850, y: 1250 }, 0)).toBe(2);

    // Smart Drag Ruler across courtyard mud doubles cell cost (3 squares = 30ft -> 2 actions!)
    ruler.start({ x: 550, y: 1250 }, 0, hero.id);
    ruler.updateDestination({ x: 850, y: 1250 });
    const mudPath = ruler.measure({
      grid: scene.grid,
      speed: 25,
      getTerrainCostMultiplier: (pt, elev) => regions.getMovementDifficultyAt(pt, elev),
    });
    expect(mudPath.totalDistance).toBe(30);
    expect(mudPath.hasDifficultTerrain).toBe(true);
    expect(mudPath.actionsRequired).toBe(2);

    // 2. Hero steps inside Floor 1 -> Overhead Roof auto-occludes AND indoor weather suppression applies
    hero.x = 800;
    hero.y = 900;
    const roofInside = levels
      .evaluateTiles(scene.tiles, {
        tokens: [standing(hero)],
        activeLevel: null,
        isGm: false,
      })
      .find((t) => t.tile.id === 'tile-tavern-roof')!;
    expect(roofInside.occluded).toBe(true);
    expect(roofInside.visible).toBe(false);
    expect(regions.isWeatherSuppressedAt({ x: hero.x + 50, y: hero.y + 50 }, 0)).toBe(true);

    // 3. Hero steps onto Stairwell UP region (1100..1300, 500..700) -> auto-elevated to Floor 2 (+10ft)!
    const watch = new RegionWatch();
    watch.remember({ ...scene, tokens: [structuredClone(hero)] });
    hero.x = 1100;
    hero.y = 500;
    const onStairs = watch.change({ ...scene, tokens: [hero] }, new Map([[hero.id, {}]]));
    const climb = onStairs.map(({ behavior }) => behavior).find(({ type }) => type === 'elevation');
    expect(climb).toMatchObject({ targetElevation: 10, mode: 'set' });
    expect(onStairs.some(({ behavior }) => behavior.type === 'notify')).toBe(true);

    hero.elevation = 10;
    expect(levels.syncActiveLevelToElevation(hero.elevation)?.id).toBe('lvl-floor2');

    // 4. On Floor 2, hero sees Floor 2 sniper AND Floor 1 bandit through open east atrium,
    //    while barkeep underneath Floor 2's solid west deck is occluded!
    const visibleFromF2 = levels.filterTokensForViewer(scene.tokens, 10, scene.grid.size, {
      isGm: false,
      overheadTiles: scene.tiles,
    });
    expect(visibleFromF2.some((t) => t.id === 'tavern-sniper-f2')).toBe(true);
    expect(visibleFromF2.some((t) => t.id === 'tavern-bandit-f1')).toBe(true);
    expect(visibleFromF2.some((t) => t.id === 'tavern-barkeep')).toBe(false);

    // 5. A cone of 15 feet finds the bandit on Floor 1
    const cone = scene.regions.find((region) => region.id === 'region-cone-demo')!;
    const coneHits = tokensInRegion(cone, scene.tokens, scene.grid, wallTest(bvh));
    expect(coneHits.some((t) => t.id === 'tavern-bandit-f1')).toBe(true);
    expect(journalsById?.size).toBe(1);
  });
});
