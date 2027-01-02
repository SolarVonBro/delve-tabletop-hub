import { describe, expect, it } from 'vitest';
import { darknessAt, darknessSteps, isDarknessSynced } from './darknessSync';
import { parseWorldClock } from './worldClock';

const clock = parseWorldClock({ dawn: [6, 0], dusk: [18, 0] });
const at = (hour: number, minute = 0, day = 1): Date =>
  new Date(Date.UTC(2026, 0, day, hour, minute));

describe('The darkness and the time of day', () => {
  it('is dark by night, light at noon and between them at dawn', () => {
    expect([0, 5, 19, 23].map((hour) => darknessAt(at(hour), clock))).toEqual([1, 1, 1, 1]);
    expect(darknessAt(at(12), clock)).toBeCloseTo(0);
    expect(darknessAt(at(6), clock)).toBeCloseTo(1 - Math.sqrt(Math.sin(Math.PI / 26)), 3);
    // Before noon and after it alike
    expect(darknessAt(at(9), clock)).toBeCloseTo(darknessAt(at(15), clock));
  });

  it('follows only the scenes that want it and are not locked', () => {
    const synced = (
      syncDarkness: 'default' | 'enabled' | 'disabled',
      byDefault: boolean,
      darknessLock = false,
    ) => isDarknessSynced({ syncDarkness, darknessLock }, { syncDarkness: byDefault });
    expect([synced('default', false), synced('default', true)]).toEqual([false, true]);
    expect([synced('enabled', false), synced('disabled', true)]).toEqual([true, false]);
    expect(synced('enabled', true, true)).toBe(false);
  });

  it('goes through dawn and dusk on the way', () => {
    const levels = (from: Date, to: Date): number[] =>
      darknessSteps(from, to, clock, 1).map(({ level }) => level);
    // From night to night over a day in between
    const night = levels(at(2), at(23));
    expect(night).toHaveLength(3);
    expect(night[0]).toBeCloseTo(darknessAt(at(6), clock));
    expect(night[1]).toBeCloseTo(darknessAt(at(18), clock));
    expect(night[2]).toBe(1);
    expect(levels(at(8), at(10))).toEqual([darknessAt(at(10), clock)]);
    // Of three days only the last one shows
    expect(levels(at(12), at(12, 0, 4))).toHaveLength(3);
  });

  it('takes longer the more changes, but no more than six seconds', () => {
    const fade = (from: Date, to: Date, current: number): number =>
      darknessSteps(from, to, clock, current)[0]!.fadeMs;
    // A quarter of the difference and half of the share of the day, of six seconds
    expect(fade(at(12), at(12, 14, 1), 1)).toBeCloseTo(1_500 + (840 / 86_400) * 3_000, -1);
    expect(fade(at(0), at(0, 0, 9), 1)).toBeLessThanOrEqual(6_000);
  });

  it('jumps when time runs back, and stays when it stands', () => {
    expect(darknessSteps(at(12), at(2), clock, 0)).toEqual([{ level: 1, fadeMs: 100 }]);
    expect(darknessSteps(at(12), at(12), clock, 0)).toEqual([]);
  });
});
