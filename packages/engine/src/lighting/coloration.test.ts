// @vitest-environment happy-dom
import { Container, RenderTexture, type Renderer } from 'pixi.js';
import { createDocument, type AmbientLightDocument, type PerformanceProfile } from '@delve/shared';
import { describe, expect, it, vi } from 'vitest';
import type { GridConfig } from '../grid/index.js';
import type { ComputedLightPolygon } from '../vision/index.js';
import {
  LIGHT_COLORATION_TECHNIQUES,
  LIGHT_SHADER_SOURCES,
  LightingLayerRenderer,
  collectActiveLightSources,
  colorationBlendMode,
  createBackdropLightShaderInstance,
  resolveColorationTechnique,
  type LightingRenderInput,
} from './index.js';

const GRID: GridConfig = {
  type: 'square',
  size: 100,
  distance: 5,
  units: 'ft',
  color: '#ffffff',
  alpha: 0.2,
  offsetX: 0,
  offsetY: 0,
  thickness: 1,
  style: 'solidLines',
  diagonals: '5-10-5',
};

const light = (id: string, config: Partial<AmbientLightDocument['config']>) =>
  createDocument('AmbientLight', {
    id,
    x: 400,
    y: 400,
    config: { bright: 10, dim: 20, ...config },
  });

/** The renderer with two layers under the light; there is no GPU, only the calls are recorded. */
function setup(lights: AmbientLightDocument[]) {
  const map = new Container();
  const tokens = new Container();
  const render = vi.fn();
  const view = new LightingLayerRenderer();
  const sources = collectActiveLightSources(lights, [], GRID, () => 0.8);
  const polygonsById = new Map(
    sources.map((s) => [
      s.id,
      {
        polygon: new Float32Array([0, 0, 800, 0, 800, 800, 0, 800]),
        bounds: { minX: 0, minY: 0, maxX: 800, maxY: 800 },
      } as unknown as ComputedLightPolygon,
    ]),
  );
  const frame = (extra: Partial<LightingRenderInput> = {}) => {
    render.mockClear();
    view.render({
      renderer: { render } as unknown as Renderer,
      viewportWidth: 1000,
      viewportHeight: 600,
      stageTransform: { x: 0, y: 0, scale: 1 },
      sceneWidth: 1000,
      sceneHeight: 1000,
      grid: GRID,
      visibleBounds: { minX: 0, minY: 0, maxX: 1000, maxY: 600 },
      globalDarkness: 0.8,
      globalLight: null,
      environment: createDocument('Scene', { name: 'Зал' }).environment,
      sources,
      polygonsById,
      profile: 'balanced' as PerformanceProfile,
      timeMs: 0,
      isGm: true,
      backdropLayers: [map, tokens],
      ...extra,
    });
    return render.mock.calls
      .map(([o]) => (o as { container: Container }).container)
      .filter((c) => c === map || c === tokens);
  };
  const colorMesh = (id: string) =>
    view.view.getChildByLabel(`light-color-${id}`, true) as unknown as {
      blendMode: string;
      visible: boolean;
      shader: { resources: { lightUniforms: { uniforms: Record<string, Float32Array> } } };
    };
  const technique = (id: string) =>
    Array.from(colorMesh(id).shader.resources.lightUniforms.uniforms['uLightTechnique']!);
  const renders = () => render.mock.calls.map(([o]) => o as { target: RenderTexture });
  return { map, tokens, view, frame, renders, colorMesh, technique };
}

describe('Coloration techniques', () => {
  it('has the eleven Foundry techniques 0..10 and falls back to Adaptive Luminance', () => {
    expect(LIGHT_COLORATION_TECHNIQUES.map((t) => t.id)).toEqual([...Array(11).keys()]);
    expect(resolveColorationTechnique(7)).toBe(7);
    expect(resolveColorationTechnique(42)).toBe(1);
  });

  it('takes the technique of scene lights and token lights to the shader', () => {
    const token = createDocument('Token', { light: { dim: 20, coloration: 6 } });
    const [ambient, held] = collectActiveLightSources(
      [light('a', { coloration: 4 })],
      [token],
      GRID,
      () => 0.5,
    );
    expect([ambient!.coloration, held!.coloration]).toEqual([4, 6]);

    const { frame, technique, view } = setup([light('a', { coloration: 4 })]);
    frame();
    expect(technique('a')).toEqual([4, expect.closeTo(0.8, 5), 0, 0]);
    view.destroy();
  });

  it('copies the layers under the light only for techniques that react to them', () => {
    const legacy = setup([light('a', { coloration: 0 })]);
    expect(legacy.frame()).toEqual([]);
    expect(legacy.colorMesh('a').blendMode).toBe('screen');
    legacy.view.destroy();

    const dark = setup([light('a', { coloration: 1, negative: true })]);
    expect(dark.frame()).toEqual([]);
    dark.view.destroy();

    const { map, tokens, view, frame } = setup([light('a', { coloration: 1 })]);
    expect(frame()).toEqual([map, tokens]);
    // A frame of a light animation reuses the copy; a camera move or a change of the scene does not
    expect(frame({ backdropChanged: false, timeMs: 33 })).toEqual([]);
    expect(frame({ backdropChanged: false, stageTransform: { x: 10, y: 0, scale: 1 } })).toEqual([
      map,
      tokens,
    ]);
    expect(frame({ stageTransform: { x: 10, y: 0, scale: 1 } })).toEqual([map, tokens]);
    // A change seen while no such light was in view is not lost
    frame({ sources: [], stageTransform: { x: 10, y: 0, scale: 1 } });
    view.destroy();
  });

  it('costs `eco` no extra pass, and still tells the techniques apart', () => {
    const { frame, colorMesh, technique, view } = setup([
      light('a', { coloration: 1 }),
      light('b', { coloration: 4 }),
      light('c', { coloration: 9 }),
    ]);
    expect(frame({ profile: 'balanced' })).toHaveLength(2);
    const full = colorMesh('a').shader;
    expect(colorMesh('a').blendMode).toBe('screen');

    expect(frame({ profile: 'eco' })).toEqual([]);
    expect(colorMesh('a').shader).not.toBe(full);
    expect(Object.keys(colorMesh('a').shader.resources)).not.toContain('uLightBackdropTexture');
    expect(['a', 'b', 'c'].map((id) => colorMesh(id).blendMode)).toEqual([
      'multiply',
      'multiply',
      'screen',
    ]);
    expect(technique('b')[0]).toBe(4);
    expect(frame({ profile: 'ultra' })).toHaveLength(2);
    view.destroy();
  });

  it('shows lights only where the viewer sees, and darkness everywhere', () => {
    const { frame, view } = setup([
      light('lamp', { priority: 1 }),
      light('dark', { negative: true }),
    ]);
    const parentOf = (id: string) => view.view.getChildByLabel(`light-color-${id}`, true)!.parent!;
    const sight = new Float32Array([0, 0, 200, 0, 200, 200]);
    frame({ isGm: false, seen: { open: [], lit: [{ areas: [], sight: [sight] }] } });
    expect(parentOf('lamp').mask).toBeTruthy();
    expect(parentOf('dark').mask).toBeFalsy();
    // Nothing is seen at all
    frame({ isGm: false, seen: { open: [], lit: [] } });
    expect([parentOf('lamp').visible, parentOf('dark').visible]).toEqual([false, true]);
    frame({ seen: null });
    expect([parentOf('lamp').visible, parentOf('lamp').mask ?? null]).toEqual([true, null]);
    view.destroy();
  });

  it('draws the lightmap at its new size when the window or the profile changes', () => {
    const { view, renders, frame } = setup([light('a', {})]);
    const lightmap = () => {
      const { frame: area, source } = renders().at(-1)!.target;
      return [area.width, area.height, source.width, source.height];
    };
    frame();
    expect(lightmap()).toEqual([650, 390, 650, 390]);
    frame({ profile: 'eco' });
    expect(lightmap()).toEqual([500, 300, 500, 300]);
    frame({ profile: 'eco', viewportWidth: 1400 });
    expect(lightmap()).toEqual([700, 300, 700, 300]);
    view.destroy();
  });

  it('Natural Light has no colour in daylight', () => {
    const { frame, colorMesh, view } = setup([light('a', { coloration: 10 })]);
    frame({ globalDarkness: 0 });
    expect(colorMesh('a').visible).toBe(false);
    frame({ globalDarkness: 0.6 });
    expect(colorMesh('a').visible).toBe(true);
    view.destroy();
  });

  it('matches the blend mode to what the shader writes', () => {
    const modes = (backdrop: boolean) =>
      LIGHT_COLORATION_TECHNIQUES.map((t) => colorationBlendMode(t.id, backdrop)[0]).join('');
    expect(modes(true)).toBe('ssssmmmssss');
    expect(modes(false)).toBe('smmmmmmmmsm');
  });

  it('binds the backdrop in both shader languages, and only in the backdrop variant', () => {
    const rt = RenderTexture.create({ width: 8, height: 8 });
    const { shader } = createBackdropLightShaderInstance(rt.source);
    expect(shader.resources['uLightBackdropTexture']).toBe(rt.source);
    expect(shader.gpuProgram.layout[2]).toMatchObject({
      lightUniforms: 0,
      uLightCoverTexture: 1,
      uLightCoverSampler: 2,
      uLightBackdropTexture: 3,
      uLightBackdropSampler: 4,
    });
    expect(LIGHT_SHADER_SOURCES.backdropFragmentGlsl).toContain(
      'uniform sampler2D uLightBackdropTexture;',
    );
    expect(LIGHT_SHADER_SOURCES.fragmentGlsl).not.toContain('uLightBackdropTexture');
    expect(LIGHT_SHADER_SOURCES.wgsl).not.toContain('uLightBackdropTexture');
    shader.destroy();
    rt.destroy(true);
  });
});
