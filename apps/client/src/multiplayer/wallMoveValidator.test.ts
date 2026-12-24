import { describe, expect, it } from 'vitest';
import {
  USER_ROLES,
  createDocument,
  type SceneDocument,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';
import type { MoveWaypoint } from '@delve/networking';
import { createWallMoveValidator } from './wallMoveValidator';

const PLAYER = { id: 'player', role: USER_ROLES.PLAYER };
const token = createDocument('Token', { x: 100, y: 100 });

function sceneWith(walls: WallDocument[], extra: Partial<SceneDocument> = {}): SceneDocument {
  const scene = createDocument('Scene', { name: 'Hall', tokens: [token], walls });
  return { ...scene, ...extra, grid: { ...scene.grid, size: 100 } };
}

/** A box around (200..400, 0..300): nothing inside can be walked to. */
function closedRoom(ds: WallDocument['ds'] = 'closed'): WallDocument[] {
  return [
    createDocument('Wall', { c: [200, 0, 200, 300], door: 'door', ds }),
    createDocument('Wall', { c: [200, 300, 400, 300] }),
    createDocument('Wall', { c: [400, 300, 400, 0] }),
    createDocument('Wall', { c: [400, 0, 200, 0] }),
  ];
}

describe('host wall check for player moves', () => {
  const validate = createWallMoveValidator();
  const move = (
    scene: SceneDocument,
    x: number,
    y: number,
    more: { waypoints?: MoveWaypoint[]; token?: TokenDocument } = {},
  ) =>
    validate({
      scene,
      token: more.token ?? token,
      x,
      y,
      elevation: 0,
      user: PLAYER,
      ...(more.waypoints ? { waypoints: more.waypoints } : {}),
    }).allowed;

  it('refuses a move into a closed room, also a blink; an open door lets it in', () => {
    expect(move(sceneWith(closedRoom()), 200, 100)).toBe(false);
    const blinking = { ...token, movementAction: 'blink' as const };
    expect(move(sceneWith(closedRoom()), 200, 100, { token: blinking })).toBe(false);
    expect(move(sceneWith(closedRoom('open')), 200, 100)).toBe(true);
    expect(move(sceneWith(closedRoom()), 0, 100)).toBe(true);
  });

  it('accepts a drag around a corner and checks every leg when the path is known', () => {
    const scene = sceneWith([createDocument('Wall', { c: [200, 0, 200, 300] })]);
    // The straight line crosses the wall, but there is a way around its lower end.
    expect(move(scene, 200, 100)).toBe(true);
    const around = [
      { x: 100, y: 300 },
      { x: 200, y: 300 },
    ];
    expect(move(scene, 200, 100, { waypoints: around })).toBe(true);
    expect(move(scene, 200, 100, { waypoints: [] })).toBe(false);
    expect(move(scene, 200, 100, { waypoints: [{ x: 200, y: 200 }] })).toBe(false);
  });

  it('lets a token fly over a wall it climbed above on the way', () => {
    const low = closedRoom().map((w) => ({ ...w, elevation: { bottom: null, top: 10 } }));
    const scene = sceneWith(low);
    expect(move(scene, 300, 100, { waypoints: [{ x: 0, y: 100, elevation: 15 }] })).toBe(true);
    expect(move(scene, 300, 100, { waypoints: [{ x: 0, y: 100 }] })).toBe(false);
  });

  it('lets a region teleport cross walls, but only from inside the region', () => {
    const region = createDocument('Region', {
      name: 'Portal',
      shapes: [{ type: 'rectangle', x: 100, y: 100, width: 100, height: 100 }],
      behaviors: [
        createDocument('RegionBehavior', {
          type: 'teleport',
          destinationX: 300,
          destinationY: 100,
        } as never),
      ],
    } as never);
    const scene = sceneWith(closedRoom(), { regions: [region] });
    expect(move(scene, 300, 100)).toBe(true);
    expect(move(scene, 200, 100)).toBe(false);
    expect(move(scene, 300, 100, { token: { ...token, x: 0 } })).toBe(false);
  });

  it('does not check game masters', () => {
    const result = validate({
      scene: sceneWith(closedRoom()),
      token,
      x: 300,
      y: 100,
      elevation: 0,
      user: { id: 'gm', role: USER_ROLES.ASSISTANT },
    });
    expect(result.allowed).toBe(true);
  });
});
