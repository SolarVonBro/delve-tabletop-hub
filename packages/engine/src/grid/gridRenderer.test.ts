// @vitest-environment happy-dom
import { createDocument, GRID_STYLES, type GridStyle } from '@delve/shared';
import { describe, expect, it, vi } from 'vitest';
import { GridRenderer } from './gridRenderer.js';

const { grid } = createDocument('Scene', { name: 'Hall', grid: { size: 100 } });
const view = { minX: 0, minY: 0, maxX: 200, maxY: 100 };

/** How often a shape is drawn for two cells side by side. */
function drawn(style: GridStyle, shape: 'poly' | 'rect' | 'circle' | 'moveTo', scale = 1): number {
  const renderer = new GridRenderer();
  const draw = vi.spyOn(renderer.view, shape);
  renderer.render({ ...grid, style }, 200, 100, view, scale);
  const count = draw.mock.calls.length;
  renderer.destroy();
  return count;
}

describe('the styles of the grid', () => {
  it('mark each corner once', () => {
    expect(drawn('squarePoints', 'rect')).toBe(6);
    expect(drawn('diamondPoints', 'poly')).toBe(6);
    expect(drawn('roundPoints', 'circle')).toBe(6);
  });

  it('break the lines into pieces, as many as can be told apart', () => {
    const near = drawn('dottedLines', 'poly');
    expect(near).toBeGreaterThan(drawn('dashedLines', 'poly'));
    expect(drawn('dottedLines', 'poly', 0.5)).toBeLessThan(near);
  });

  it('are plain lines on a map seen from afar', () => {
    for (const style of GRID_STYLES) expect(drawn(style, 'moveTo', 0.2)).toBeGreaterThan(0);
  });
});
