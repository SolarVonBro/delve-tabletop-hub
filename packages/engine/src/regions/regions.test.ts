import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { RegionEngine, pointInRegion } from './index.js';

describe('RegionEngine (Composite Shapes + Holes + Elevation + All 10 Behaviors)', () => {
  it('evaluates composite shapes with boolean hole subtraction and elevation ranges', () => {
    const donut = createDocument('Region', {
      name: 'Ров с островом',
      elevation: { bottom: 0, top: 10 },
      shapes: [
        { type: 'rectangle', x: 0, y: 0, width: 400, height: 400, hole: false },
        { type: 'ellipse', x: 200, y: 200, radiusX: 80, radiusY: 80, hole: true },
      ],
    });

    expect(pointInRegion({ x: 50, y: 50 }, 0, donut)).toBe(true); // Inside solid rim
    expect(pointInRegion({ x: 200, y: 200 }, 0, donut)).toBe(false); // Inside subtracted hole!
    expect(pointInRegion({ x: 50, y: 50 }, 15, donut)).toBe(false); // Wrong elevation
  });

  it('executes elevation, teleport, movementCost, darkness, suppressWeather, pauseGame(once), notify, applyEffect/removeOnExit, macro, and custom behaviors', () => {
    const events: string[] = [];

    const trapRegion = createDocument('Region', {
      id: 'reg-all',
      name: 'Арена испытаний',
      elevation: { bottom: 0, top: 10 },
      shapes: [{ type: 'rectangle', x: 100, y: 100, width: 300, height: 300 }],
      behaviors: [
        createDocument('RegionBehavior', {
          id: 'b-elev',
          type: 'elevation',
          targetElevation: 10,
          mode: 'add',
          events: ['tokenEnter'],
        }),
        createDocument('RegionBehavior', {
          id: 'b-tp',
          type: 'teleport',
          destinationSceneId: 'scene-crypt',
          destinationX: 500,
          destinationY: 500,
          events: ['tokenTurnStart'],
        }),
        createDocument('RegionBehavior', {
          id: 'b-cost',
          type: 'movementCost',
          multiplier: 2,
          terrainTag: 'mud',
        }),
        createDocument('RegionBehavior', {
          id: 'b-dark',
          type: 'darkness',
          darknessLevel: 1,
          darknessRank: 3,
        }),
        createDocument('RegionBehavior', {
          id: 'b-weather',
          type: 'suppressWeather',
        }),
        createDocument('RegionBehavior', {
          id: 'b-pause',
          type: 'pauseGame',
          once: true,
          events: ['tokenEnter'],
        }),
        createDocument('RegionBehavior', {
          id: 'b-notify',
          type: 'notify',
          message: 'Сработала ловушка!',
          gmOnly: false,
          events: ['tokenEnter'],
        }),
        createDocument('RegionBehavior', {
          id: 'b-eff',
          type: 'applyEffect',
          effectUuid: 'Item.effect-frightened',
          removeOnExit: true,
          events: ['tokenEnter'],
        }),
        createDocument('RegionBehavior', {
          id: 'b-macro',
          type: 'executeMacro',
          script: 'rollTrap()',
          events: ['tokenEnter'],
        }),
        createDocument('RegionBehavior', {
          id: 'b-custom',
          type: 'custom',
          handlerId: 'pf2e.hazard',
          config: { dc: 22 },
          events: ['sceneActivate'],
        }),
      ],
    });

    const engine = new RegionEngine([trapRegion]);
    engine.on('region:pauseGame', () => events.push('pause'));
    engine.on('region:effectApplied', (e) => events.push(`eff+:${e.effectUuid}`));
    engine.on('region:effectRemoved', (e) => events.push(`eff-:${e.effectUuid}`));
    engine.on('region:teleport', (e) => events.push(`tp:${e.sceneId}`));

    // Passive spatial queries
    expect(engine.getMovementCostMultiplierAt({ x: 200, y: 200 }, 0)).toBe(2);
    expect(engine.getMovementCostMultiplierAt({ x: 50, y: 50 }, 0)).toBe(1);
    expect(engine.isWeatherSuppressedAt({ x: 200, y: 200 }, 0)).toBe(true);
    expect(engine.getLocalDarknessAt({ x: 200, y: 200 }, 0)).toEqual({ level: 1, rank: 3 });

    // Scene activate -> custom behavior
    const activateRes = engine.triggerSceneActivate();
    expect(activateRes[0]?.customRequest?.handlerId).toBe('pf2e.hazard');

    // Token enters region
    const hero = createDocument('Token', { id: 'hero-1', x: 150, y: 150, elevation: 0 });
    const enterActions = engine.evaluateTokenMovement(hero, { x: 200, y: 200 });
    expect(enterActions.some((a) => a.behaviorType === 'elevation' && a.newElevation === 10)).toBe(
      true,
    );
    expect(enterActions.some((a) => a.behaviorType === 'pauseGame')).toBe(true);
    expect(enterActions.some((a) => a.behaviorType === 'notify')).toBe(true);
    expect(enterActions.some((a) => a.behaviorType === 'executeMacro')).toBe(true);
    expect(engine.getActiveEffectsForToken('hero-1')).toEqual(['Item.effect-frightened']);

    // Turn start inside region triggers cross-scene teleport
    const turnActions = engine.triggerTokenCombatEvent('tokenTurnStart', hero, { x: 200, y: 200 });
    expect(turnActions[0]?.teleportTarget?.sceneId).toBe('scene-crypt');

    // Token exits region -> auto-removes effect
    engine.evaluateTokenMovement(hero, { x: 50, y: 50 });
    expect(engine.getActiveEffectsForToken('hero-1')).toEqual([]);

    // Re-entering does NOT fire pauseGame a second time because once: true!
    const reenterActions = engine.evaluateTokenMovement(hero, { x: 200, y: 200 });
    expect(reenterActions.some((a) => a.behaviorType === 'pauseGame')).toBe(false);
    expect(events.filter((e) => e === 'pause')).toHaveLength(1);
    expect(events).toContain('eff+:Item.effect-frightened');
    expect(events).toContain('eff-:Item.effect-frightened');
    expect(events).toContain('tp:scene-crypt');
  });
});
