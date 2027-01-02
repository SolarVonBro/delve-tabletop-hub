import { describe, expect, it } from 'vitest';
import { createDocument, type AmbientSoundDocument } from '../../documents/index.js';
import { hearSoundscape, type HeardSound, type SoundListener } from './audioController.js';

// A square of 100 px is 5 ft
const sound = (data: Partial<AmbientSoundDocument> = {}): AmbientSoundDocument =>
  createDocument('AmbientSound', { path: 'fire.ogg', radius: 20, x: 0, y: 0, ...data });
const at = (feet: number, elevation = 0): SoundListener => ({ x: feet * 20, y: 0, elevation });
const hear = (
  sounds: AmbientSoundDocument[],
  listeners: SoundListener[],
  { darkness = 0, blocked = false } = {},
): HeardSound[] =>
  hearSoundscape(sounds, listeners, {
    pixelsPerDistanceUnit: 20,
    darkness,
    isBlocked: () => blocked,
  });

describe('hearSoundscape', () => {
  it('fades along a cosine, or not at all without easing', () => {
    const loud = (feet: number, easing: boolean): number | undefined =>
      hear([sound({ easing, volume: 0.8 })], [at(feet)])[0]?.volume;
    expect(loud(0, true)).toBeCloseTo(0.8);
    expect(loud(10, true)).toBeCloseTo(0.4);
    expect(loud(15, false)).toBeCloseTo(0.8);
    expect(loud(21, false)).toBeUndefined();
  });

  it('is heard as the nearest listener hears it, and nothing is heard by nobody', () => {
    expect(hear([sound()], [])).toEqual([]);
    expect(hear([sound()], [at(18), at(5), at(300)])[0]?.volume).toBe(
      hear([sound()], [at(5)])[0]?.volume,
    );
  });

  it('plays a file of several sounds once, the loudest of them', () => {
    const near = sound({ x: 40 });
    const heard = hear([sound(), near, sound({ path: 'rain.ogg' })], [at(3)]);
    expect(heard.map(({ path }) => path)).toEqual(['fire.ogg', 'rain.ogg']);
    expect(heard[0]?.soundId).toBe(near.id);
  });

  it('needs a file, a radius, its range of darkness and a listener at about its height', () => {
    const listeners = [at(1)];
    expect(hear([sound({ hidden: true })], listeners)).toEqual([]);
    expect(hear([sound({ path: '' })], listeners)).toEqual([]);
    expect(hear([sound({ radius: 0 })], listeners)).toEqual([]);
    const night = sound({ darkness: { min: 0.5, max: 1 } });
    expect(hear([night], listeners)).toEqual([]);
    expect(hear([night], listeners, { darkness: 0.5 })).toHaveLength(1);
    expect(hear([sound()], [at(1, 20)])).toHaveLength(1);
    expect(hear([sound()], [at(1, 21)])).toEqual([]);
  });

  it('stops at a wall, or goes through it muffled', () => {
    const base = { type: 'reverb', intensity: 3 } as const;
    const muffled = { type: 'lowpass', intensity: 8 } as const;
    const none = { type: 'none', intensity: 5 } as const;
    const through = (effects: AmbientSoundDocument['effects'], blocked = true) =>
      hear([sound({ walls: false, effects })], [at(5)], { blocked })[0];
    expect(hear([sound({ walls: true })], [at(5)], { blocked: true })).toEqual([]);
    expect(through({ base, muffled })).toMatchObject({ muffled: true, effect: muffled });
    expect(through({ base, muffled }, false)).toMatchObject({ muffled: false, effect: base });
    expect(through({ base, muffled: none })?.effect).toEqual(base);
  });
});
