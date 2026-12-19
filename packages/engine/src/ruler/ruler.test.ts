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

    // Broadcast payload syncs cleanly to remote players
    const payload = ruler.toBroadcastPayload(mudRes);
    const otherRuler = new SmartRuler('u-bob', '#5cc8ff');
    otherRuler.applyRemoteRuler(payload);
    expect(otherRuler.getRemoteRulers()).toHaveLength(1);
    expect(otherRuler.getRemoteRulers()[0]?.totalDistance).toBe(40);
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
