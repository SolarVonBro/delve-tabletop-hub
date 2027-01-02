import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { boundsInPicture, placeOfPicture } from './scenePicture.js';

const { background: plain } = createDocument('Scene', { name: 'Hall' });
const scene = (background: Partial<typeof plain> = {}) => ({
  width: 2000,
  height: 1000,
  background: { ...plain, ...background },
});
const picture = { width: 1000, height: 1000 };
const whole = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 };

describe('the picture of a scene', () => {
  it('is stretched over the scene', () => {
    const place = placeOfPicture(scene(), picture);
    expect(place).toMatchObject({ x: 1000, y: 500, scaleX: 2, scaleY: 1, rotation: 0, fits: true });
    expect(boundsInPicture(whole, place, picture)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 1000,
      maxY: 1000,
    });
  });

  it('lies where the scene has put it, and only then is cut at its edge', () => {
    const place = placeOfPicture(scene({ offsetX: 100, scaleX: 0.5, scaleY: 0.5 }), picture);
    expect(place).toMatchObject({ x: 1100, y: 500, scaleX: 1, scaleY: 0.5, fits: false });
    const { minX, maxX, minY } = boundsInPicture(whole, place, picture);
    expect([minX, maxX, minY]).toEqual([-600, 1400, -500]);
  });

  it('asks for all its tiles in view when it is turned', () => {
    const place = placeOfPicture(scene({ rotation: 90 }), { width: 2000, height: 1000 });
    expect(place.fits).toBe(false);
    const bounds = boundsInPicture(whole, place, { width: 2000, height: 1000 });
    const rounded = Object.values(bounds).map((value) => Math.round(value));
    expect(rounded).toEqual([500, -500, 1500, 1500]);
  });
});
