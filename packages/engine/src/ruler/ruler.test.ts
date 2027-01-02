import { describe, expect, it } from 'vitest';
import type { GridConfig } from '../grid/index.js';
import { WallBvh, createWallFromPreset } from '../walls/index.js';
import { SmartRuler, findGridPath } from './index.js';

const GRID: GridConfig = {
  type: 'square',
  size: 100,
  distance: 5,
  units: 'фт',
  color: '#c9b07a',
  alpha: 0.2,
  offsetX: 0,
  offsetY: 0,
  thickness: 1,
  style: 'solidLines',
  diagonals: '5-10-5',
};

describe('A* Pathfinder & PF2e 5-10-5 Smart Drag Ruler', () => {
  it('tracks cumulative PF2e 5-10-5 diagonal parity across waypoints, action bands, difficult terrain, and elevation', () => {
    const ruler = new SmartRuler('u-alice', '#5fb878');
    // Start at (0,0) center (50,50) -> 1 diag to (150,150) [5ft] -> waypoint -> 1 diag to (250,250) [10ft] => 15ft total!
    ruler.start({ x: 50, y: 50 }, 0, 'tok-1');
    ruler.updateDestination({ x: 150, y: 150 });
    ruler.addWaypoint({ x: 150, y: 150 });
    ruler.updateDestination({ x: 250, y: 250 });

    const res = ruler.measure({ grid: GRID, speed: 25 });
    expect(res.segments[0]?.segmentDistance).toBe(5);
    expect(res.segments[1]?.segmentDistance).toBe(10); // 2nd diagonal = 10 ft!
    expect(res.totalDistance).toBe(15);
    expect(res.actionsRequired).toBe(1);
    expect(res.finalBand).toBe('action1');

    // Long move across difficult terrain x2 pushes cost into 2-3+ actions
    ruler.clear();
    ruler.start({ x: 50, y: 50 }, 0);
    ruler.updateDestination({ x: 450, y: 50 }); // 4 squares = 20ft normal, 40ft in x2 mud -> 2 actions!
    const mudRes = ruler.measure({
      grid: GRID,
      speed: 25,
      getTerrainCostMultiplier: (pt) => (pt.x >= 100 ? 2 : 1),
    });
    expect(mudRes.totalDistance).toBe(40);
    expect(mudRes.actionsRequired).toBe(2);
    expect(mudRes.finalBand).toBe('action2');
    expect(mudRes.hasDifficultTerrain).toBe(true);

    // The rules of a system may add to the way instead of multiplying it
    const added = ruler.measure({
      grid: GRID,
      speed: 25,
      getTerrainCostMultiplier: (pt) => (pt.x >= 300 ? 3 : 1),
      terrainCost: (distance, difficulty) => distance + (difficulty - 1) * 5,
    });
    expect(added.totalDistance).toBe(5 + 5 + 15 + 15);
    // A ruler that only measures counts no actions
    const plain = ruler.measure({ grid: GRID, speed: 5, plainColor: '#5cc8ff' });
    expect(plain).toMatchObject({ totalDistance: 20, actionsRequired: 0 });
    expect(plain.segments.map(({ color }) => color)).toEqual(['#5cc8ff']);
    expect(ruler.share(plain).label).toBe('20 фт');

    // The others see the same way and label
    const shared = ruler.share(mudRes);
    expect(shared).toMatchObject({ label: '40 фт · 2A', tokenId: null });
    const otherRuler = new SmartRuler();
    otherRuler.setRemoteRuler('u-ann', { ...shared, color: '#5cc8ff' });
    expect(otherRuler.getRemoteRulers()).toEqual([
      { ...shared, userId: 'u-ann', color: '#5cc8ff' },
    ]);
    expect(otherRuler.setRemoteRuler('u-ann', null)).toBe(true);
    expect(otherRuler.getRemoteRulers()).toEqual([]);
  });

  it('goes on from what the token has walked this turn', () => {
    const at = (x: number, y = 50) => ({ x, y, elevation: 0 });
    const ruler = new SmartRuler();
    // 20 ft walked and one square of being pushed, which cost nothing
    const passed = [{ ...at(50), free: true }, at(450), { ...at(550), free: true }];
    ruler.start(at(550), 0, 'tok-1', passed);
    ruler.updateDestination({ x: 750, y: 50 });
    const res = ruler.measure({ grid: GRID, speed: 25 });
    expect(res.segments.map((s) => [s.cumulativeDistance, s.passed, s.free])).toEqual([
      [20, true, false],
      [20, true, true],
      [30, false, false],
    ]);
    expect(res).toMatchObject({ totalDistance: 30, legDistance: 10, actionsRequired: 2 });
    // Others are told the drag, not where the token came from
    expect(ruler.share(res).waypoints).toHaveLength(2);

    ruler.addWaypoint({ x: 750, y: 50 });
    ruler.updateDestination({ x: 850, y: 50 });
    expect(ruler.measure({ grid: GRID, speed: 25 })).toMatchObject({
      totalDistance: 35,
      legDistance: 5,
    });

    // Moved by something nobody wrote down: the gap is free
    ruler.start(at(950), 0, 'tok-1', passed);
    ruler.updateDestination({ x: 1050, y: 50 });
    expect(ruler.measure({ grid: GRID, speed: 25 }).totalDistance).toBe(25);
    // The next drag does not remember this one
    ruler.start(at(50));
    ruler.updateDestination({ x: 150, y: 50 });
    expect(ruler.measure({ grid: GRID }).totalDistance).toBe(5);
  });

  it('routes A* path cleanly around solid walls and difficult terrain, and detects unreachable rooms', () => {
    // Vertical wall blocking x=300 from y=0 to y=300 (gap at y=300..400!)
    const wall = createWallFromPreset('normal', [300, 0, 300, 300]);
    const bvh = new WallBvh([wall]);

    const path = findGridPath(
      { x: 150, y: 150 },
      { x: 450, y: 150 },
      {
        grid: GRID,
        bvh,
        sceneWidth: 1000,
        sceneHeight: 1000,
      },
    );
    expect(path.found).toBe(true);
    // Must detour south around y=300 wall
    expect(path.cells.some((c) => c.row >= 3)).toBe(true);
    expect(path.totalDistance).toBeGreaterThan(15);

    // Sealed vault returns found=false cleanly within node budget
    const sealed = new WallBvh([
      createWallFromPreset('normal', [0, 0, 200, 0]),
      createWallFromPreset('normal', [200, 0, 200, 200]),
      createWallFromPreset('normal', [200, 200, 0, 200]),
      createWallFromPreset('normal', [0, 200, 0, 0]),
    ]);
    const trapped = findGridPath(
      { x: 50, y: 50 },
      { x: 550, y: 550 },
      {
        grid: GRID,
        bvh: sealed,
        maxExpandedNodes: 400,
      },
    );
    expect(trapped.found).toBe(false);
  });
});
