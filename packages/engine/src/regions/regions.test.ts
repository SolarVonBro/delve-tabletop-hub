import { describe, expect, it } from 'vitest';
import {
  createDocument,
  switchBehaviors,
  type RegionBehaviorDocument,
  type RegionDocument,
  type RegionEvent,
  type SceneDocument,
  type TokenDocument,
} from '@delve/shared';
import { RegionEngine, RegionWatch, landingPlace, pointInRegion, type TokenPath } from './index.js';

const GRID = { size: 100, distance: 5 };
const behavior = (data: Parameters<typeof createDocument<'RegionBehavior'>>[1]) =>
  createDocument('RegionBehavior', data);
/** Answers to everything, so that a test sees all events. */
const ear = (id = 'ear'): RegionBehaviorDocument =>
  behavior({ id, type: 'custom', handlerId: 'test.ear' });

const room = (behaviors: RegionBehaviorDocument[], data: Partial<RegionDocument> = {}) =>
  createDocument('Region', {
    id: 'room',
    shapes: [{ type: 'rectangle', x: 300, y: 0, width: 300, height: 300 }],
    behaviors,
    ...data,
  });
const sceneOf = (data: Partial<SceneDocument>): SceneDocument =>
  createDocument('Scene', { id: 's', grid: GRID, ...data });
const hero = (x: number, y = 100, data: Partial<TokenDocument> = {}): TokenDocument =>
  createDocument('Token', { id: 'hero', x, y, ...data });

/** What happens when a scene turns into another, as `event` or `event:behavior`. */
function between(
  before: SceneDocument,
  after: SceneDocument,
  paths: Record<string, TokenPath> = {},
): string[] {
  const watch = new RegionWatch();
  watch.remember(before);
  const heard = watch.change(structuredClone(after), new Map(Object.entries(paths)));
  return heard.map(({ event, behavior: { id } }) => (id === 'ear' ? event : `${event}:${id}`));
}

describe('places', () => {
  it('evaluates composite shapes with boolean hole subtraction and elevation ranges', () => {
    const donut = createDocument('Region', {
      elevation: { bottom: 0, top: 10 },
      shapes: [
        { type: 'rectangle', x: 0, y: 0, width: 400, height: 400, hole: false },
        { type: 'ellipse', x: 200, y: 200, radiusX: 80, radiusY: 80, hole: true },
      ],
    });
    expect(pointInRegion({ x: 50, y: 50 }, 0, donut)).toBe(true);
    expect(pointInRegion({ x: 200, y: 200 }, 0, donut)).toBe(false);
    expect(pointInRegion({ x: 50, y: 50 }, 10, donut)).toBe(false); // that is the floor above
  });

  it('knows the cost of every way of moving, the darkness and the shelter of a place', () => {
    const engine = new RegionEngine([
      room([
        behavior({ type: 'movementCost', difficulties: { walk: 2, swim: null } }),
        behavior({ type: 'darkness', mode: 'darken', modifier: 0.5 }),
        behavior({ type: 'suppressWeather' }),
      ]),
      room([behavior({ type: 'movementCost', difficulties: { walk: 3 }, disabled: true })]),
    ]);
    const inside = { x: 350, y: 50 };
    expect(engine.getMovementDifficultyAt(inside, 0, 'walk')).toBe(2);
    expect(engine.getMovementDifficultyAt(inside, 0, 'fly')).toBe(1);
    expect(engine.getMovementDifficultyAt(inside, 0, 'swim')).toBe(Infinity);
    expect(engine.getMovementDifficultyAt({ x: 50, y: 50 }, 0, 'walk')).toBe(1);
    expect(engine.getDarknessAt(inside, 0, 0.5)).toBe(0.75);
    expect(engine.getDarknessAt({ x: 50, y: 50 }, 0, 0.5)).toBe(0.5);
    expect(engine.isWeatherSuppressedAt(inside)).toBe(true);
  });
});

describe('what happens in regions', () => {
  const regions = [room([ear()])];

  it('tells walking in, about and out, and walking through', () => {
    const at = (x: number) => sceneOf({ regions, tokens: [hero(x)] });
    const walked = { hero: {} };
    expect(between(at(0), at(300), walked)).toEqual([
      'tokenEnter',
      'tokenMoveIn',
      'tokenAnimateIn',
    ]);
    expect(between(at(300), at(500), walked)).toEqual(['tokenMoveWithin']);
    expect(between(at(500), at(800), walked)).toEqual([
      'tokenMoveWithin',
      'tokenExit',
      'tokenMoveOut',
      'tokenAnimateOut',
    ]);
    const through = between(at(0), at(900), walked);
    expect(through.filter((event) => !event.includes('Animate'))).toEqual([
      'tokenEnter',
      'tokenMoveIn',
      'tokenMoveWithin',
      'tokenExit',
      'tokenMoveOut',
    ]);
    expect(between(at(0), at(0), walked)).toEqual([]);
  });

  it('follows the corners of the path', () => {
    const at = (x: number) => sceneOf({ regions, tokens: [hero(x)] });
    const around = {
      hero: {
        waypoints: [
          { x: 0, y: 500, elevation: 0 },
          { x: 900, y: 500, elevation: 0 },
        ],
      },
    };
    expect(between(at(0), at(900), around)).toEqual([]);
  });

  it('marks tokens that were put there', () => {
    const watch = new RegionWatch();
    watch.remember(sceneOf({ regions, tokens: [hero(0)] }));
    const heard = watch.change(sceneOf({ regions, tokens: [hero(400)] }));
    expect(heard.find(({ event }) => event === 'tokenMoveIn')).toMatchObject({ forced: true });
    // Nobody walked through what lies between
    expect(
      watch.change(sceneOf({ regions, tokens: [hero(900)] })).map(({ event }) => event),
    ).toEqual(['tokenExit', 'tokenMoveOut', 'tokenAnimateOut']);
  });

  it('notices tokens that appear, vanish and change their height', () => {
    const empty = sceneOf({ regions });
    const full = sceneOf({ regions, tokens: [hero(400)] });
    expect(between(empty, full)).toEqual(['tokenEnter']);
    expect(between(full, empty)).toEqual(['tokenExit']);
    const low = [room([ear()], { elevation: { bottom: 0, top: 10 } })];
    const at = (elevation: number) =>
      sceneOf({ regions: low, tokens: [hero(400, 100, { elevation })] });
    expect(between(at(0), at(10))).toContain('tokenExit');
  });

  it('notices changes of the region and of its behaviors', () => {
    const tokens = [hero(400)];
    const scene = sceneOf({ regions, tokens });
    const moved = [
      room([ear()], { shapes: [{ type: 'rectangle', x: 900, y: 0, width: 9, height: 9 }] }),
    ];
    expect(between(scene, sceneOf({ tokens, regions: moved }))).toEqual([
      'regionBoundary',
      'tokenExit',
    ]);
    const off = switchBehaviors(regions, { disable: ['ear'] });
    expect(between(scene, sceneOf({ tokens, regions: off }))).toEqual([
      'behaviorDeactivated',
      'tokenExit',
    ]);
    expect(between(sceneOf({ tokens, regions: off }), scene)).toEqual([
      'behaviorActivated',
      'tokenEnter',
    ]);
    expect(between(scene, sceneOf({ tokens }))).toEqual(['behaviorDeactivated', 'tokenExit']);
  });

  it('counts a token in when the door in front of it opens', () => {
    const wall = (ds: 'open' | 'closed') => [
      createDocument('Wall', { id: 'door', c: [400, 0, 400, 300], door: 'door', ds }),
    ];
    const limited = [room([ear()], { restriction: { enabled: true, type: 'move', priority: 0 } })];
    // The middle of the region is behind the door for who stands in its first column
    const at = (ds: 'open' | 'closed') =>
      sceneOf({ regions: limited, tokens: [hero(300)], walls: wall(ds) });
    expect(between(at('closed'), at('open'))).toEqual(['tokenEnter']);
    expect(between(at('open'), at('closed'))).toEqual(['tokenExit']);
  });

  it('asks only the behaviors that answer to the event', () => {
    const on = (id: string, events: RegionEvent[]) =>
      behavior({ id, type: 'notify', message: id, events });
    const list = [
      room([
        on('enter', ['tokenEnter']),
        on('turn', ['tokenTurnStart']),
        behavior({ id: 'effect', type: 'applyEffect', effects: ['Item.1'] }),
        behavior({ id: 'pause', type: 'pauseGame' }),
        behavior({ id: 'off', type: 'pauseGame', disabled: true }),
      ]),
    ];
    const at = (x: number) => sceneOf({ regions: list, tokens: [hero(x)] });
    expect(between(at(0), at(300), { hero: {} })).toEqual([
      'tokenEnter:enter',
      'tokenEnter:effect',
      'tokenMoveIn:pause',
    ]);
    expect(between(at(300), at(0), { hero: {} })).toEqual(['tokenExit:effect']);
  });
});

describe('stops on the way', () => {
  const path = [
    { x: 0, y: 100, elevation: 0 },
    { x: 200, y: 100, elevation: 0 },
    { x: 900, y: 100, elevation: 0 },
  ];
  const stop = (
    behaviors: RegionBehaviorDocument[],
    mover = { action: 'walk' as const, isGm: false },
  ) =>
    new RegionWatch().stopOnTheWay(sceneOf({ regions: [room(behaviors)] }), hero(0), path, mover);

  it('ends the move on the first space of a region that does something with the token', () => {
    const teleport = behavior({
      type: 'teleport',
      destinations: [{ sceneId: 's', regionId: 'other' }],
    });
    expect(stop([teleport])).toEqual({
      x: 300,
      y: 100,
      elevation: 0,
      waypoints: [{ x: 200, y: 100, elevation: 0 }],
    });
    expect(stop([behavior({ type: 'teleport' })])).toBeNull(); // leads nowhere
    expect(stop([behavior({ type: 'notify', message: 'hi' })])).toBeNull();
    expect(stop([behavior({ type: 'pauseGame' })])?.x).toBe(300);
    expect(stop([behavior({ type: 'pauseGame' })], { action: 'walk', isGm: true })).toBeNull();
    expect(stop([behavior({ type: 'elevation', targetElevation: 0 })])).toBeNull();
    expect(stop([behavior({ type: 'elevation', targetElevation: 10 })])?.x).toBe(300);
  });

  it('ends the move before a region that nobody passes this way', () => {
    const wallOfWater = behavior({ type: 'movementCost', difficulties: { walk: null } });
    expect(stop([wallOfWater])).toMatchObject({ x: 200, y: 100 });
    const inside = new RegionWatch().stopOnTheWay(
      sceneOf({ regions: [room([wallOfWater])] }),
      hero(400),
      [
        { x: 400, y: 100, elevation: 0 },
        { x: 900, y: 100, elevation: 0 },
      ],
      { action: 'walk', isGm: false },
    );
    expect(inside).toBeNull(); // who is in there gets out
  });
});

describe('where a token arrives', () => {
  const from = room([]);
  const far = createDocument('Region', {
    id: 'far',
    elevation: { bottom: 20, top: 30 },
    shapes: [{ type: 'rectangle', x: 1000, y: 1000, width: 300, height: 300 }],
  });
  const land = (data: Partial<Parameters<typeof landingPlace>[3]>, tokens: TokenDocument[] = []) =>
    landingPlace(far, { ...sceneOf({}), tokens }, hero(300, 0), {
      placement: 'center',
      snap: true,
      from,
      ...data,
    });

  it('stands in the middle, as before or anywhere, at the height of the region', () => {
    expect(land({})).toEqual({ x: 1100, y: 1100, elevation: 20 });
    expect(land({ placement: 'relative' })).toEqual({ x: 1000, y: 1000, elevation: 20 });
    expect(land({ placement: 'random', random: () => 0.99 })).toMatchObject({ x: 1200, y: 1200 });
    expect(land({ snap: false })).toMatchObject({ x: 1100, y: 1100 });
  });

  it('leaves the places of others alone while there are free ones', () => {
    const other = hero(1100, 1100, { id: 'other', elevation: 20 });
    expect(land({}, [other])).not.toMatchObject({ x: 1100, y: 1100 });
    const big = createDocument('Token', {
      id: 'crowd',
      x: 1000,
      y: 1000,
      width: 3,
      height: 3,
      elevation: 20,
    });
    expect(land({}, [big])).toMatchObject({ x: 1100, y: 1100 });
  });
});
