import { describe, expect, it } from 'vitest';
import {
  DoorController,
  WallBvh,
  createCircleWalls,
  createRectangleWalls,
  createWallChain,
  createWallFromPreset,
  dragSharedVertex,
  extractWallsFromUvtt,
  getEffectiveWallRestriction,
  snapWallPoint,
  splitWallSegment,
  traceWallsFromMask,
  wallAppliesAtElevation,
  wallBlocksFromSide,
  weldWallVertices,
} from './index.js';

describe('Walls, 2D BVH, Smart Wall Editor, UVTT/Mask Tracer, and DoorController', () => {
  it('configures all wall presets, elevation ranges, and one-way wall directionality accurately', () => {
    const normal = createWallFromPreset('normal', [0, 0, 100, 0]);
    const invisible = createWallFromPreset('invisible', [0, 0, 100, 0]);
    const ethereal = createWallFromPreset('ethereal', [0, 0, 100, 0]);
    const terrain = createWallFromPreset('terrain', [0, 0, 100, 0]);
    const windowWall = createWallFromPreset('window', [0, 0, 100, 0]);
    const openDoor = createWallFromPreset('door', [0, 0, 100, 0], { ds: 'open' });

    expect(getEffectiveWallRestriction(invisible, 'move', { x: 50, y: 50 })).toBe('normal');
    expect(getEffectiveWallRestriction(invisible, 'sight', { x: 50, y: 50 })).toBe('none');
    expect(getEffectiveWallRestriction(ethereal, 'move', { x: 50, y: 50 })).toBe('none');
    expect(getEffectiveWallRestriction(ethereal, 'sight', { x: 50, y: 50 })).toBe('normal');
    expect(getEffectiveWallRestriction(terrain, 'sight', { x: 50, y: 50 })).toBe('limited');
    expect(getEffectiveWallRestriction(windowWall, 'sight', { x: 50, y: 50 })).toBe('proximity');
    expect(getEffectiveWallRestriction(openDoor, 'sight', { x: 50, y: 50 })).toBe('none');

    // Elevation height boundaries (ground floor 0..10)
    const groundWall = createWallFromPreset('normal', [0, 0, 100, 0], {
      elevation: { bottom: 0, top: 10 },
    });
    expect(wallAppliesAtElevation(groundWall, 0)).toBe(true);
    expect(wallAppliesAtElevation(groundWall, 5)).toBe(true);
    expect(wallAppliesAtElevation(groundWall, 10)).toBe(false);
    expect(wallAppliesAtElevation(groundWall, -5)).toBe(false);

    // One-way wall: left blocks +Y side (cross > 0), allows -Y side (cross < 0)
    const oneWay = createWallFromPreset('normal', [0, 0, 100, 0], { dir: 'left' });
    expect(wallBlocksFromSide(oneWay, { x: 50, y: 40 })).toBe(true);
    expect(wallBlocksFromSide(oneWay, { x: 50, y: -40 })).toBe(false);
    expect(normal.dir).toBe('both');
  });

  it('performs fast BVH AABB queries, raycasts, and smooth wall-sliding movement collisions', () => {
    const walls = [
      ...createRectangleWalls({ x: 0, y: 0 }, { x: 1000, y: 1000 }),
      createWallFromPreset('normal', [500, 0, 500, 800]),
    ];
    const bvh = new WallBvh(walls);
    expect(bvh.size).toBe(5);

    const nearDivider = bvh.queryBounds({ minX: 480, minY: 200, maxX: 520, maxY: 300 });
    expect(nearDivider).toHaveLength(1);

    const hit = bvh.raycastClosest({ x: 200, y: 400 }, { x: 1, y: 0 }, 1000);
    expect(hit).not.toBeNull();
    expect(hit!.point.x).toBeCloseTo(500, 4);
    expect(hit!.point.y).toBeCloseTo(400, 4);

    // Diagonal movement into vertical wall at x=500 slides smoothly along Y without crossing x=500
    const col = bvh.checkMovementCollision({ x: 450, y: 300 }, { x: 550, y: 500 });
    expect(col.blocked).toBe(true);
    expect(col.resolvedPoint.x).toBeLessThan(500);
    expect(col.resolvedPoint.y).toBeGreaterThan(400);
  });

  it('supports magnetic vertex welding, shapes, segment splitting, shared-vertex drag, UVTT import, and mask auto-tracing', () => {
    const existing = createRectangleWalls({ x: 100, y: 100 }, { x: 300, y: 300 });
    expect(existing).toHaveLength(4);

    // Magnetic snap welds onto existing corner (300, 100)
    const snapped = snapWallPoint({ x: 307, y: 105 }, existing, { vertexSnapRadiusPx: 14 });
    expect(snapped.weldedToExisting).toBe(true);
    expect(snapped.point).toEqual({ x: 300, y: 100 });

    // Circle walls (12-gon tower)
    const tower = createCircleWalls({ x: 500, y: 500 }, 150, 12);
    expect(tower).toHaveLength(12);

    // Split segment
    const split = splitWallSegment(existing[0]!, { x: 200, y: 100 });
    expect(split).not.toBeNull();
    expect(split![0].c).toEqual([100, 100, 200, 100]);
    expect(split![1].c).toEqual([200, 100, 300, 100]);

    // Shared-vertex drag moves BOTH walls sharing corner (100, 100) together
    const dragged = dragSharedVertex(existing, { x: 100, y: 100 }, { x: 120, y: 140 });
    expect(dragged.movedCount).toBe(2);
    expect(dragged.walls[0]!.c.slice(0, 2)).toEqual([120, 140]);
    expect(dragged.walls[3]!.c.slice(2, 4)).toEqual([120, 140]);

    // Weld micro-gap vertices
    const gapped = [
      ...createWallChain([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ]),
      ...createWallChain([
        { x: 101.5, y: 0.5 },
        { x: 101.5, y: 100 },
      ]),
    ];
    const welded = weldWallVertices(gapped, 3);
    expect(welded[0]!.c[2]).toBe(welded[1]!.c[0]);
    expect(welded[0]!.c[3]).toBe(welded[1]!.c[1]);

    // UVTT (.dd2vtt) extraction
    const uvttWalls = extractWallsFromUvtt({
      resolution: { pixels_per_grid: 100, map_origin: { x: 0, y: 0 } },
      line_of_sight: [
        [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
          { x: 5, y: 5 },
        ],
      ],
      objects_line_of_sight: [
        [
          { x: 2, y: 2 },
          { x: 3, y: 2 },
        ],
      ],
      portals: [
        {
          position: { x: 3, y: 1 },
          bounds: [
            { x: 2.5, y: 1 },
            { x: 3.5, y: 1 },
          ],
          closed: true,
        },
      ],
    });
    expect(uvttWalls).toHaveLength(4); // 2 normal + 1 terrain + 1 door
    expect(uvttWalls.filter((w) => w.door === 'door')).toHaveLength(1);
    expect(uvttWalls.filter((w) => w.sight === 'limited')).toHaveLength(1);

    // B&W mask contour auto-tracer: 10x10 mask with solid 4x4 pillar in center
    const mask = new Uint8Array(10 * 10);
    for (let y = 3; y < 7; y++) {
      for (let x = 3; x < 7; x++) {
        mask[y * 10 + x] = 255;
      }
    }
    const traced = traceWallsFromMask(mask, 10, 10, { pixelScale: 50, simplifyEpsilon: 0.5 });
    expect(traced).toHaveLength(4); // Simplified cleanly to 4 walls of the 200x200 pillar!
  });

  it('animates door opening/closing, enforces secret/locked door permissions, and emits sound events', () => {
    const controller = new DoorController();
    const sounds: string[] = [];
    controller.on('door:sound', (e) => sounds.push(e.kind));

    const regularDoor = createWallFromPreset('door', [0, 0, 100, 0], {
      animation: { type: 'swing', durationMs: 400, flip: false },
    });
    const lockedDoor = createWallFromPreset('lockedDoor', [0, 100, 100, 100]);
    const secretDoor = createWallFromPreset('secretDoor', [0, 200, 100, 200]);
    controller.syncWalls([regularDoor, lockedDoor, secretDoor]);

    // Player cannot interact with closed secret door
    expect(controller.interactWithDoor(secretDoor, { isGm: false }).handled).toBe(false);
    // GM opens secret door
    const openedSecret = controller.interactWithDoor(secretDoor, { isGm: true });
    expect(openedSecret.changed).toBe(true);
    expect(openedSecret.wall?.ds).toBe('open');

    // Player clicking locked door triggers locked-knock sound without opening
    const knock = controller.interactWithDoor(lockedDoor, { isGm: false });
    expect(knock.changed).toBe(false);
    expect(knock.soundEvent).toBe('locked-knock');

    // GM unlocks locked door
    const unlocked = controller.interactWithDoor(lockedDoor, { isGm: true, toggleLock: true });
    expect(unlocked.changed).toBe(true);
    expect(unlocked.wall?.ds).toBe('closed');

    // Open regular door and step swing animation
    const openRes = controller.interactWithDoor(regularDoor, { isGm: false });
    expect(openRes.changed).toBe(true);
    expect(controller.hasActiveAnimations).toBe(true);

    expect(controller.update(200)).toBe(true);
    const midSeg = controller.getAnimatedDoorSegment(openRes.wall!);
    expect(midSeg[3]).toBeGreaterThan(20); // Swung into +Y

    expect(controller.update(250)).toBe(false);
    expect(controller.hasActiveAnimations).toBe(false);
    const endSeg = controller.getAnimatedDoorSegment(openRes.wall!);
    expect(endSeg[2]).toBeCloseTo(0, 1);
    expect(endSeg[3]).toBeCloseTo(100, 1);

    expect(sounds).toContain('locked-knock');
    expect(sounds).toContain('unlock');
    expect(sounds).toContain('open');
  });
});
