import type { WallDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import {
  DoorController,
  WallBvh,
  createCircleWalls,
  createRectangleWalls,
  createWallChain,
  createWallFromPreset,
  doorLeaves,
  dragSharedVertex,
  extractWallsFromUvtt,
  getEffectiveWallRestriction,
  linkedWalls,
  snapWallPoint,
  splitWallSegment,
  thresholdReach,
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

    // Foundry: a wall from left to right with `LEFT` stops what comes from above, its left side
    const oneWay = createWallFromPreset('normal', [0, 0, 100, 0], { dir: 'left' });
    expect(wallBlocksFromSide(oneWay, { x: 50, y: -40 })).toBe(true);
    expect(wallBlocksFromSide(oneWay, { x: 50, y: 40 })).toBe(false);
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

  it('sets the walls of the tools as Foundry does', () => {
    const at = [0, 0, 100, 0] as [number, number, number, number];
    const channels = ({ move, sight, light, sound }: WallDocument) => [move, sight, light, sound];
    expect(channels(createWallFromPreset('terrain', at))).toEqual([
      'normal',
      'limited',
      'limited',
      'limited',
    ]);
    expect(channels(createWallFromPreset('ethereal', at))).toEqual([
      'none',
      'normal',
      'normal',
      'none',
    ]);
    const pane = createWallFromPreset('window', at, {}, 10);
    expect(channels(pane)).toEqual(['normal', 'proximity', 'proximity', 'normal']);
    expect(pane.threshold).toEqual({ light: 20, sight: 20, sound: null, attenuation: true });
  });

  it('lets through a threshold wall only from the right distance', () => {
    const wall = (
      sight: WallDocument['sight'],
      attenuation = false,
      threshold: number | null = 10,
    ) =>
      createWallFromPreset('normal', [0, 0, 100, 0], {
        sight,
        threshold: { light: null, sight: threshold, sound: null, attenuation },
      });
    // 20 px in a unit: the threshold of 10 units is 200 px
    const reach = (doc: WallDocument, away: number, radius = 0) =>
      thresholdReach(doc, 'sight', { x: 50, y: away }, 20, radius);

    expect(reach(wall('proximity'), 190)).toBe(Infinity);
    expect(reach(wall('proximity'), 210)).toBe(0);
    expect(reach(wall('distance'), 190)).toBe(0);
    expect(reach(wall('distance'), 210)).toBe(Infinity);
    // Distances count from the edge of the token
    expect(reach(wall('proximity'), 240, 50)).toBe(Infinity);
    expect(reach(wall('distance'), 160, 50)).toBe(Infinity);
    // Without a threshold such a wall is an ordinary one
    expect(reach(wall('proximity', false, null), 10)).toBe(0);

    // Attenuation: halfway to the threshold the view goes 100 px past the wall, and less from afar
    expect(reach(wall('proximity', true), 100)).toBeCloseTo(200);
    expect(reach(wall('proximity', true), 150)).toBeCloseTo(150 + 200 / 6);
    expect(reach(wall('proximity', true), 0)).toBe(Infinity);
    expect(reach(wall('distance', true), 100)).toBeCloseTo(200);
    expect(reach(wall('distance', true), 220)).toBe(Infinity);
  });

  it('finds the whole chain a wall belongs to', () => {
    const chain = createWallChain(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
      'normal',
    );
    const apart = createWallFromPreset('normal', [500, 0, 600, 0]);
    const ids = linkedWalls([...chain, apart], chain[1]!.id);
    expect(ids.sort()).toEqual(chain.map(({ id }) => id).sort());
    expect(linkedWalls([...chain, apart], apart.id)).toEqual([apart.id]);
  });

  describe('doors', () => {
    const animation = {
      type: 'swing',
      texture: 'door.svg',
      flip: false,
      double: false,
      direction: 1,
      durationMs: 400,
      strength: 1,
    } as const satisfies WallDocument['animation'];
    const makeDoor = (patch: Partial<WallDocument> = {}) =>
      createWallFromPreset('door', [0, 0, 100, 0], { doorSound: 'woodBasic', ...patch });
    const listen = (controller: DoorController) => {
      const heard: string[] = [];
      controller.on('door:sound', ({ kind }) => heard.push(kind));
      controller.on('door:requested', ({ state }) => heard.push(`ask:${state}`));
      controller.on('door:stateChanged', ({ nextState }) => heard.push(`is:${nextState}`));
      return heard;
    };

    it('open, close and lock for the GM, with a sound unless they do it silently', () => {
      const controller = new DoorController();
      const heard = listen(controller);
      const gm = { isGm: true };
      const door = makeDoor();
      const open = controller.interactWithDoor(door, gm).wall!;
      expect(open.ds).toBe('open');
      expect(controller.interactWithDoor(open, { ...gm, lock: true }).changed).toBe(false);
      const closed = controller.interactWithDoor(open, { ...gm, silent: true }).wall!;
      const locked = controller.interactWithDoor(closed, { ...gm, lock: true }).wall!;
      expect(controller.interactWithDoor(locked, gm).changed).toBe(false);
      expect(controller.interactWithDoor(locked, { ...gm, lock: true }).wall!.ds).toBe('closed');
      expect(controller.interactWithDoor(makeDoor({ door: 'secret' }), gm).wall!.ds).toBe('open');
      expect(heard).toEqual([
        'is:open',
        'open',
        'is:closed',
        'is:locked',
        'lock',
        'test',
        'is:closed',
        'unlock',
        'is:open',
        'open',
      ]);
    });

    it('wait for the host when a player uses them; secret ones stay walls', () => {
      const controller = new DoorController();
      const heard = listen(controller);
      const player = { isGm: false };
      expect(controller.interactWithDoor(makeDoor(), player).changed).toBe(false);
      controller.interactWithDoor(makeDoor({ ds: 'open' }), player);
      const secret = makeDoor({ door: 'secret', ds: 'open' });
      expect(controller.interactWithDoor(secret, player).handled).toBe(false);
      expect(controller.interactWithDoor(makeDoor(), { ...player, lock: true }).handled).toBe(
        false,
      );
      expect(heard).toEqual(['ask:open', 'ask:closed']);
    });

    it('move only when there is a picture to move', () => {
      const controller = new DoorController();
      const door = makeDoor({ animation });
      const plain = makeDoor({ animation: { ...animation, texture: null } });
      controller.syncWalls([door, plain]);
      const opened = [door, plain].map((wall) => ({ ...wall, ds: 'open' as const }));
      controller.syncWalls(opened);
      expect(controller.getDoorProgress(opened[1]!)).toBe(1);
      expect(controller.hasActiveAnimations).toBe(true);
      expect(controller.update(200)).toBe(true);
      expect(controller.getDoorProgress(opened[0]!)).toBeCloseTo(0.5);
      expect(controller.update(250)).toBe(false);
      expect(controller.getDoorProgress(opened[0]!)).toBe(1);
    });

    it('stand where their animation takes them', () => {
      const leaf = (patch: Partial<WallDocument['animation']>, progress = 1) =>
        doorLeaves(makeDoor({ animation: { ...animation, ...patch } }), progress).map(
          ({ x, y, rotation, width, scale }) =>
            [x, y, (rotation * 180) / Math.PI, width, scale].map(
              (n) => Math.round(n * 100) / 100 + 0,
            ),
        );
      expect(leaf({}, 0)).toEqual([[50, 0, 0, 100, 1]]);
      expect(leaf({})).toEqual([[0, 50, 90, 100, 1]]);
      expect(leaf({ direction: -1, strength: 0.5 })[0]![2]).toBe(-45);
      expect(leaf({ type: 'swivel' })).toEqual([[50, 0, 90, 100, 1]]);
      expect(leaf({ type: 'slide', direction: -1 })).toEqual([[-50, 0, 0, 100, 1]]);
      expect(leaf({ type: 'ascend' })).toEqual([[50, 0, 0, 100, 1.1]]);
      expect(leaf({ double: true })).toEqual([
        [0, 25, 90, 50, 1],
        [100, 25, -90, 50, 1],
      ]);
      expect(leaf({ type: 'slide', double: true })).toEqual([
        [-25, 0, 0, 50, 1],
        [125, 0, 0, 50, 1],
      ]);
    });
  });
});
