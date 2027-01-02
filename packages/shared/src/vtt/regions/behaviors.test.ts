import { describe, expect, it } from 'vitest';
import { createDocument } from '../../documents/index.js';
import {
  adjustDarkness,
  copyRegions,
  disarmRegions,
  switchBehaviors,
  wallContours,
  withholdScripts,
} from './index.js';

describe('region behaviors', () => {
  it('makes a place lighter or darker', () => {
    expect(adjustDarkness(0.4, { mode: 'override', modifier: 1 })).toBe(1);
    expect(adjustDarkness(0.4, { mode: 'brighten', modifier: 0.5 })).toBe(0.2);
    expect(adjustDarkness(0.4, { mode: 'darken', modifier: 0.5 })).toBe(0.7);
  });

  it('switches behaviors of any region and leaves the others alone', () => {
    const region = (id: string) =>
      createDocument('Region', {
        id,
        behaviors: [createDocument('RegionBehavior', { id: `${id}-1`, type: 'pauseGame' })],
      });
    const before = [region('a'), region('b')];
    const after = switchBehaviors(before, { disable: ['b-1'], enable: ['a-1'] });
    expect(after[0]).toBe(before[0]);
    expect(after[1]!.behaviors[0]!.disabled).toBe(true);
  });

  it('copies regions with ids of their own, switches included', () => {
    const [copy] = copyRegions([
      createDocument('Region', {
        id: 'a',
        behaviors: [
          createDocument('RegionBehavior', { id: 'trap', type: 'pauseGame' }),
          createDocument('RegionBehavior', {
            id: 'switch',
            type: 'toggleBehavior',
            enable: ['trap', 'elsewhere'],
          }),
        ],
      }),
    ]);
    const [trap, toggle] = copy!.behaviors;
    expect(copy!.id).not.toBe('a');
    expect(trap!.id).not.toBe('trap');
    expect(toggle).toMatchObject({ enable: [trap!.id, 'elsewhere'] });
  });
});

describe('scripts in regions', () => {
  const region = (data: { source: string; trusted?: boolean; disabled?: boolean }) =>
    createDocument('Region', {
      id: 'r',
      behaviors: [createDocument('RegionBehavior', { id: 'b', type: 'executeScript', ...data })],
    });
  const approved = region({ source: 'api.chat("hi")', trusted: true });

  it('come from elsewhere switched off and not approved', () => {
    expect(disarmRegions([approved])[0]!.behaviors[0]).toMatchObject({
      disabled: true,
      trusted: false,
    });
  });

  it('wait for the GM when somebody without the right puts them in or changes them', () => {
    const changed = region({ source: 'api.chat("other")', trusted: true });
    expect(withholdScripts([approved], [changed])[0]!.behaviors[0]).toMatchObject({
      source: 'api.chat("other")',
      trusted: false,
    });
    expect(withholdScripts([], [approved])[0]!.behaviors[0]).toMatchObject({ trusted: false });
    // What the GM has approved may be switched off and on, and stays approved
    const off = [region({ source: 'api.chat("hi")', trusted: true, disabled: true })];
    expect(withholdScripts([approved], off)).toBe(off);
  });
});

describe('contours of walls', () => {
  const box = (x: number, y: number, size: number) =>
    [
      [x, y, x + size, y],
      [x + size, y, x + size, y + size],
      [x + size, y + size, x, y + size],
      [x, y + size, x, y],
    ] as [number, number, number, number][];
  const areas = (walls: [number, number, number, number][]) =>
    wallContours(walls)
      .map((points) => {
        let sum = 0;
        for (let i = 0; i < points.length; i += 2) {
          const [x, y] = [points[i]!, points[i + 1]!];
          const [nx, ny] = [points[(i + 2) % points.length]!, points[(i + 3) % points.length]!];
          sum += x * ny - nx * y;
        }
        return Math.abs(sum / 2);
      })
      .sort((a, b) => a - b);

  it('finds the rooms, whether their walls meet at the ends, cross or have tails', () => {
    expect(areas(box(0, 0, 100))).toEqual([10_000]);
    expect(areas([...box(0, 0, 100), [100, 50, 300, 50]])).toEqual([10_000]);
    expect(areas([...box(0, 0, 100), [50, -20, 50, 120]])).toEqual([5_000, 5_000]);
    expect(areas([...box(0, 0, 100), ...box(100, 0, 100).slice(0, 3)])).toEqual([10_000, 10_000]);
  });

  it('finds nothing where no area is closed', () => {
    expect(wallContours([])).toEqual([]);
    expect(wallContours(box(0, 0, 100).slice(0, 3))).toEqual([]);
  });
});
