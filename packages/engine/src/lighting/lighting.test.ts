import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { VisibilityEngine } from '../vision/index.js';
import {
  TOKEN_LIGHT_PRESETS,
  collectActiveLightSources,
  computeDayNightState,
  evaluateLightAnimation,
  evaluatePointIllumination,
  hasAnyAnimatedLight,
} from './index.js';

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

describe('Dynamic Lighting, 23 Animations (Eco-Off), True Darkness Ranks, and Day/Night Cycle', () => {
  it('computes smooth Day/Night darkness curves from in-game worldTime seconds', () => {
    const noon = computeDayNightState(12 * 3600);
    expect(noon.phase).toBe('day');
    expect(noon.darknessLevel).toBe(0);

    const midnight = computeDayNightState(2 * 3600);
    expect(midnight.phase).toBe('night');
    expect(midnight.darknessLevel).toBeGreaterThan(0.85);

    const dawn = computeDayNightState(6.25 * 3600);
    expect(dawn.phase).toBe('dawn');
    expect(dawn.darknessLevel).toBeGreaterThan(0.1);
    expect(dawn.darknessLevel).toBeLessThan(0.85);

    const dusk = computeDayNightState(19.75 * 3600);
    expect(dusk.phase).toBe('dusk');
    expect(dusk.darknessLevel).toBeGreaterThan(0.1);
    expect(dusk.darknessLevel).toBeLessThan(0.85);
  });

  it('evaluates procedural light animations in ultra/balanced and disables them completely in eco', () => {
    const torchAnim = { type: 'torch' as const, speed: 5, intensity: 5, reverse: false };
    const ultraRes = evaluateLightAnimation(torchAnim, 1234, 'ultra');
    expect(ultraRes.isAnimated).toBe(true);

    const ecoRes = evaluateLightAnimation(torchAnim, 1234, 'eco');
    expect(ecoRes.isAnimated).toBe(false);
    expect(ecoRes.alphaMultiplier).toBe(1);
    expect(ecoRes.radiusMultiplier).toBe(1);

    // Verify chroma/siren/pulse/roiling animate cleanly
    expect(
      evaluateLightAnimation(
        { type: 'chroma', speed: 5, intensity: 5, reverse: false },
        2000,
        'balanced',
      ).hueShiftDeg,
    ).toBeGreaterThan(0);
    expect(
      evaluateLightAnimation(
        { type: 'pulse', speed: 5, intensity: 5, reverse: false },
        500,
        'balanced',
      ).isAnimated,
    ).toBe(true);
  });

  it('collects scene & token-attached lights and enforces PF2e True Darkness rank suppression', () => {
    const torchToken = createDocument('Token', {
      id: 'hero-torch',
      x: 150,
      y: 150,
      width: 1,
      height: 1,
      light: TOKEN_LIGHT_PRESETS.torch!.config,
    });

    const darknessRank2 = createDocument('AmbientLight', {
      id: 'dark-2',
      x: 200,
      y: 200,
      config: {
        negative: true,
        darknessRank: 2,
        bright: 20,
        dim: 20,
      },
    });

    const heightenedLightRank4 = createDocument('AmbientLight', {
      id: 'light-4',
      x: 200,
      y: 200,
      config: {
        negative: false,
        darknessRank: 4,
        bright: 15,
        dim: 30,
      },
    });

    const sourcesWithoutR4 = collectActiveLightSources([darknessRank2], [torchToken], GRID, 0.9);
    expect(sourcesWithoutR4).toHaveLength(2);
    expect(hasAnyAnimatedLight(sourcesWithoutR4, 'balanced')).toBe(true);
    expect(hasAnyAnimatedLight(sourcesWithoutR4, 'eco')).toBe(false);

    const vis = new VisibilityEngine();
    const polys1 = new Map(
      vis.computeLightPolygons(sourcesWithoutR4).polygons.map((p) => [p.id, p]),
    );

    // Darkness Rank 2 suppresses regular Torch (Rank 0) at (200, 200)!
    const stateSuppressed = evaluatePointIllumination(
      { x: 200, y: 200 },
      0,
      sourcesWithoutR4,
      polys1,
      0.9,
      false,
    );
    expect(stateSuppressed.inDarknessSource).toBe(true);
    expect(stateSuppressed.lightLevel).toBe(0);
    expect(stateSuppressed.darknessRank).toBe(2);

    // Heightened Light (Rank 4) overpowers Darkness (Rank 2)!
    const sourcesWithR4 = collectActiveLightSources(
      [darknessRank2, heightenedLightRank4],
      [torchToken],
      GRID,
      0.9,
    );
    const polys2 = new Map(vis.computeLightPolygons(sourcesWithR4).polygons.map((p) => [p.id, p]));
    const statePierced = evaluatePointIllumination(
      { x: 200, y: 200 },
      0,
      sourcesWithR4,
      polys2,
      0.9,
      false,
    );
    expect(statePierced.inDarknessSource).toBe(false);
    expect(statePierced.lightLevel).toBe(1);
  });
});
