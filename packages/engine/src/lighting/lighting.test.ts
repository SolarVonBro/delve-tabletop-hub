import { describe, expect, it } from 'vitest';
import { createDocument, LIGHT_ANIMATION_TYPES } from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { VisibilityEngine } from '../vision/index.js';
import {
  LIGHT_ANIMATION_IDS,
  LIGHT_SHADER_SOURCES,
  LightingLayerRenderer,
  TOKEN_LIGHT_PRESETS,
  collectActiveLightSources,
  computeDayNightState,
  computeLightHandlePositions,
  createLightUniformGroup,
  evaluateLightAnimation,
  evaluatePointIllumination,
  hasAnyAnimatedLight,
  profileToShaderQuality,
  triangulateVisibilityFan,
} from './index.js';
import { SoundLayerRenderer } from '../annotations/index.js';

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

  it('triangulates wall-clipped visibility polygons into radial UV triangle fans for circles, rooms, and cones (Phase 24)', () => {
    // Square room [100..500, 100..500] lit from off-center origin (200, 250) with dim radius 400px
    const roomPoly = new Float32Array([100, 100, 500, 100, 500, 500, 100, 500]);
    const fan = triangulateVisibilityFan(roomPoly, 200, 250, 400);
    // 1 center vertex + 4 rim vertices = 5 vertices, 4 triangles = 12 indices
    expect(fan.positions.length).toBe(10);
    expect(fan.uvs.length).toBe(10);
    expect(fan.indices.length).toBe(12);
    // Center UV is exact (0, 0)
    expect(fan.uvs[0]).toBe(0);
    expect(fan.uvs[1]).toBe(0);
    // Corner (500, 250) would have UV (0.75, 0); corner (500, 100) has exact Euclidean UV ((500-200)/400, (100-250)/400) = (0.75, -0.375)
    expect(fan.uvs[4]).toBeCloseTo(0.75, 5);
    expect(fan.uvs[5]).toBeCloseTo(-0.375, 5);

    // Directional cone starting at origin (300, 300) produces non-wrapping fan triangles
    const conePoly = new Float32Array([300, 300, 400, 200, 440, 300, 400, 400]);
    const coneFan = triangulateVisibilityFan(conePoly, 300, 300, 200);
    expect(coneFan.positions.length).toBe(8); // 1 origin + 3 rim points
    expect(coneFan.indices.length).toBe(6); // 2 triangles, no closing wrap edge
  });

  it('maps all 23 Foundry light animations to unique shader IDs, honors viewport culling for leases, and hit-tests light handles (Phase 24)', () => {
    // Every enum entry in LIGHT_ANIMATION_TYPES maps to a unique shader ID (0..23)
    const ids = LIGHT_ANIMATION_TYPES.map((type) => LIGHT_ANIMATION_IDS[type]);
    expect(ids).toHaveLength(24);
    expect(new Set(ids).size).toBe(24);
    expect(LIGHT_ANIMATION_IDS.none).toBe(0);
    expect(Math.max(...ids)).toBe(23);

    expect(profileToShaderQuality('eco')).toBe(0);
    expect(profileToShaderQuality('balanced')).toBe(1);
    expect(profileToShaderQuality('ultra')).toBe(2);

    // Viewport-aware animation lease: off-screen animated torch sleeps to 0% GPU!
    const farTorch = createDocument('AmbientLight', {
      id: 'far-torch',
      x: 3000,
      y: 3000,
      config: {
        bright: 20,
        dim: 40,
        animation: { type: 'rainbowswirl', speed: 5, intensity: 6, reverse: false },
      },
    });
    const sources = collectActiveLightSources([farTorch], [], GRID, 0.8);
    expect(
      hasAnyAnimatedLight(sources, 'balanced', { minX: 0, minY: 0, maxX: 1200, maxY: 800 }),
    ).toBe(false);
    expect(
      hasAnyAnimatedLight(sources, 'balanced', { minX: 2000, minY: 2000, maxX: 3500, maxY: 3500 }),
    ).toBe(true);
    expect(
      hasAnyAnimatedLight(sources, 'eco', { minX: 2000, minY: 2000, maxX: 3500, maxY: 3500 }),
    ).toBe(false);

    // Interactive canvas handles for dim, bright, and cone rotation
    const coneLight = createDocument('AmbientLight', {
      id: 'cone-lamp',
      x: 400,
      y: 400,
      rotation: 90,
      config: { bright: 15, dim: 30, angle: 60 },
    });
    const pos = computeLightHandlePositions(coneLight, GRID);
    expect(pos.dim.x).toBe(400 + 600);
    expect(pos.bright.y).toBe(400 + 300);
    expect(pos.rotation).not.toBeNull();

    const renderer = new LightingLayerRenderer();
    expect(
      renderer.hitTestLightHandle([coneLight], coneLight.id, pos.dim, GRID, {
        isGm: true,
        zoomIndependentScale: 1,
      })?.handle,
    ).toBe('dim');
    expect(
      renderer.hitTestLightHandle([coneLight], coneLight.id, pos.bright, GRID, {
        isGm: true,
        zoomIndependentScale: 1,
      })?.handle,
    ).toBe('bright');
    expect(
      renderer.hitTestLightHandle([coneLight], coneLight.id, pos.rotation!, GRID, {
        isGm: true,
        zoomIndependentScale: 1,
      })?.handle,
    ).toBe('rotation');
    renderer.destroy();
  });

  it('keeps shader uniforms strictly prefixed so they never collide with PixiJS MeshPipe localUniforms', () => {
    const bundle = createLightUniformGroup();
    const keys = Object.keys(bundle.uniforms.uniforms);
    const expected = [
      'uLightColor',
      'uLightRadii',
      'uLightColorMod',
      'uLightAnim',
      'uLightAnimExtra',
      'uLightCone',
    ];
    expect(keys).toEqual(expect.arrayContaining(expected));
    expect(keys).not.toContain('uColor');
    expect(keys).not.toContain('uTransformMatrix');
    expect(keys).not.toContain('uRound');
    for (const k of expected) {
      expect(LIGHT_SHADER_SOURCES.fragmentGlsl).toContain(`uniform vec4 ${k};`);
      expect(LIGHT_SHADER_SOURCES.wgsl).toContain(`${k}: vec4<f32>`);
    }
    expect(LIGHT_SHADER_SOURCES.fragmentGlsl).not.toContain('uniform vec4 uColor;');
  });

  it('hit-tests AmbientSound East-rim radius drag handle accurately on the Sounds layer', () => {
    const snd = createDocument('AmbientSound', {
      x: 500,
      y: 400,
      radius: 25,
    });
    const sr = new SoundLayerRenderer();
    const expectedX = 500 + (25 / GRID.distance) * GRID.size;
    expect(
      sr.hitTestSoundRadiusHandle([snd], snd.id, { x: expectedX, y: 400 }, GRID, {
        isGm: true,
        zoomIndependentScale: 1,
      })?.id,
    ).toBe(snd.id);
    expect(
      sr.hitTestSoundRadiusHandle([snd], snd.id, { x: 500, y: 400 }, GRID, {
        isGm: true,
        zoomIndependentScale: 1,
      }),
    ).toBeNull();
    sr.destroy();
  });
});
