import { createDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import {
  ambienceAt,
  ambientColor,
  ambientLightLevel,
  isGlobalLightOn,
  sceneColorMatrix,
} from './ambience.js';

const { environment, globalLight } = createDocument('Scene', { name: 'Зал' });
const NIGHT = [0.1, 0.1, 0.2] as const;
const neutral = { hue: 0, intensity: 0, luminosity: 0, saturation: 0, shadows: 0 };
const sum = (color: readonly number[]): number => color.reduce((a, b) => a + b, 0);

describe('Global light', () => {
  it('shines only within its range of darkness', () => {
    const light = { ...globalLight, enabled: true, darknessMin: 0.1, darknessMax: 0.5 };
    expect([0, 0.1, 0.5, 0.51].map((level) => isGlobalLightOn(light, level))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(isGlobalLightOn({ ...light, enabled: false }, 0.3)).toBe(false);
  });

  it('is bright by day or when told so, else dim', () => {
    const light = { ...globalLight, enabled: true };
    expect([0, 0.25, 0.4].map((level) => ambientLightLevel(light, level))).toEqual([1, 1, 0.5]);
    expect(ambientLightLevel({ ...light, bright: true }, 0.9)).toBe(1);
    expect(ambientLightLevel(globalLight, 0)).toBe(0);
  });
});

describe('Colours of the scene', () => {
  it('go from the day to the night with the darkness', () => {
    expect(ambienceAt(environment, 0).luminosity).toBe(0);
    expect(ambienceAt(environment, 1).luminosity).toBe(-0.25);
    expect(ambienceAt({ ...environment, cycle: false }, 1)).toEqual(environment.base);
  });

  it('take the shorter way round between two hues', () => {
    const between = ambienceAt(
      {
        cycle: true,
        base: { ...neutral, hue: 350, intensity: 1 },
        dark: { ...neutral, hue: 30, intensity: 1 },
      },
      0.5,
    );
    expect(between.hue).toBeCloseTo(10);
  });

  it('leave a scene by day as it is', () => {
    const color = ambientColor({ darkness: 0, globalLight: null, ambience: neutral, night: NIGHT });
    expect(color).toEqual([1, 1, 1]);
  });

  it('are lighter with the global light, most with a bright one', () => {
    const at = (light: typeof globalLight | null) =>
      sum(ambientColor({ darkness: 0.7, globalLight: light, ambience: neutral, night: NIGHT }));
    expect(at(globalLight)).toBeGreaterThan(at(null));
    expect(at({ ...globalLight, bright: true })).toBeGreaterThan(at(globalLight));
  });

  it('take on the hue as strongly as told', () => {
    const [red, green, blue] = ambientColor({
      darkness: 0,
      globalLight: null,
      ambience: { ...neutral, hue: 240, intensity: 0.5 },
      night: NIGHT,
    });
    expect([red, green, blue]).toEqual([0.5, 0.5, 1]);
  });

  it('need no filter without a change, and keep white white and black black', () => {
    const look = { saturation: 0, contrast: 0, shadows: 0 };
    expect(sceneColorMatrix(look)).toBeNull();
    const grey = sceneColorMatrix({ ...look, saturation: -1 })!;
    expect(grey).toHaveLength(20);
    // Every channel becomes the same grey
    expect(grey.slice(0, 5)).toEqual(grey.slice(5, 10));
    const row = sceneColorMatrix({ ...look, shadows: 1 })!.slice(0, 5);
    expect(sum(row)).toBeCloseTo(1);
    expect(row[4]).toBeLessThan(0);
  });
});
