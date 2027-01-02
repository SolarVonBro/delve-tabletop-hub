import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { isClosedLine, smoothLine } from './index.js';

describe('lines of drawings', () => {
  const corner = [0, 0, 100, 0, 100, 100];

  it('goes straight without smoothing and leaves out points that repeat', () => {
    expect(smoothLine([0, 0, 0, 0, 100, 0, 100, 100], 0, false)).toEqual({
      start: { x: 0, y: 0 },
      pieces: [
        { to: { x: 100, y: 0 }, via: [] },
        { to: { x: 100, y: 100 }, via: [] },
      ],
    });
    expect(smoothLine([5, 5, 5, 5], 1, false)).toBeNull();
  });

  it('bends a line at its corners, along the way between the neighbours', () => {
    const line = smoothLine(corner, 1, false)!;
    // Half of the way to the corner each: 0.5 * 100 / 200
    expect(line.pieces).toEqual([
      { to: { x: 100, y: 0 }, via: [{ x: 75, y: -25 }] },
      { to: { x: 100, y: 100 }, via: [{ x: 125, y: 25 }] },
    ]);
  });

  it('bends every corner of an area and comes back to the start', () => {
    const area = smoothLine([...corner, 0, 0], 0.5, true)!;
    expect(area.pieces).toHaveLength(3);
    expect(area.pieces.every(({ via }) => via.length === 2)).toBe(true);
    expect(area.pieces.at(-1)!.to).toEqual({ x: 0, y: 0 });
  });

  it('is an area with a fill or when it ends where it began', () => {
    const line = (points: number[], fillType: 'none' | 'solid') =>
      createDocument('Drawing', {
        fillType,
        shape: { type: 'polygon', width: 100, height: 100, points },
      });
    expect(isClosedLine(line(corner, 'none'))).toBe(false);
    expect(isClosedLine(line(corner, 'solid'))).toBe(true);
    expect(isClosedLine(line([...corner, 0, 0], 'none'))).toBe(true);
  });
});
