import { describe, expect, it } from 'vitest';
import { CANVAS_LAYER_ORDER, LayerStack } from './index.js';

describe('LayerStack (15-Layer RenderGroup Z-Order)', () => {
  it('enforces exact canonical z-order and enables PixiJS v8 RenderGroup isolation on every layer', () => {
    const stack = new LayerStack();
    const ordered = stack.getOrderedLayers();

    expect(ordered.map((l) => l.name)).toEqual([
      'background',
      'tilesUnderfoot',
      'drawingsUnder',
      'grid',
      'templates',
      'auras',
      'tokens',
      'tilesOverhead',
      'drawingsOver',
      'walls',
      'lighting',
      'fog',
      'weather',
      'vfx',
      'interface',
    ]);
    expect(ordered).toHaveLength(CANVAS_LAYER_ORDER.length);

    for (let i = 0; i < ordered.length; i++) {
      const layer = ordered[i]!;
      expect(layer.container.isRenderGroup).toBe(true);
      if (i > 0) {
        expect(layer.zIndex).toBeGreaterThan(ordered[i - 1]!.zIndex);
      }
    }

    // GM-only walls layer hidden for players
    stack.applyViewerRole(false);
    expect(stack.getLayer('walls').visible).toBe(false);
    expect(stack.getLayer('tokens').visible).toBe(true);

    stack.applyViewerRole(true);
    expect(stack.getLayer('walls').visible).toBe(true);

    stack.destroy();
  });
});
