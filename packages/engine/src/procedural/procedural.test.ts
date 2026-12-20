import { afterEach, describe, expect, it } from 'vitest';
import { fbm, paintMap, valueNoise, type MapPlan } from './mapPainter.js';
import {
  isAssetSrc,
  resolveEngineAssetUrl,
  setEngineAssetResolver,
} from '../assets/textureLoader.js';

const plan: MapPlan = {
  width: 120,
  height: 80,
  seed: 7,
  base: 'grass',
  shapes: [
    { kind: 'rect', material: 'water', x: 80, y: 0, w: 40, h: 80 },
    { kind: 'rect', material: 'wall', x: 10, y: 10, w: 30, h: 12 },
    { kind: 'circle', material: 'barrel', x: 60, y: 60, r: 8 },
    {
      kind: 'path',
      material: 'dirt',
      width: 10,
      points: [
        [0, 70],
        [50, 70],
      ],
    },
  ],
};

function px(buf: Uint8ClampedArray, x: number, y: number): [number, number, number, number] {
  const i = (y * plan.width + x) * 4;
  return [buf[i]!, buf[i + 1]!, buf[i + 2]!, buf[i + 3]!];
}

describe('procedural map painter', () => {
  it('noise stays in [0, 1] and is deterministic', () => {
    for (let i = 0; i < 200; i++) {
      const v = valueNoise(i * 0.37, i * 0.11, 3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(fbm(i * 0.5, i * 0.2, 9)).toBeCloseTo(fbm(i * 0.5, i * 0.2, 9), 12);
    }
  });

  it('paints an opaque RGBA buffer, the same for the same seed', () => {
    const a = paintMap(plan);
    const b = paintMap(plan);
    expect(a.length).toBe(plan.width * plan.height * 4);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(px(a, 3, 3)[3]).toBe(255);
    const other = paintMap({ ...plan, seed: 8 });
    expect(Buffer.from(a).equals(Buffer.from(other))).toBe(false);
  });

  it('puts each material where the plan says', () => {
    const buf = paintMap(plan);
    const [wr, , wb] = px(buf, 100, 40);
    expect(wb).toBeGreaterThan(wr); // water is blue
    const [gr, gg, gb] = px(buf, 60, 20);
    expect(gg).toBeGreaterThan(gr); // grass is green
    expect(gg).toBeGreaterThan(gb);
    const [sr, sg, sb] = px(buf, 25, 16);
    expect(Math.max(sr, sg, sb) - Math.min(sr, sg, sb)).toBeLessThan(30); // stone wall is grey
    const [dr, , db] = px(buf, 20, 70);
    expect(dr).toBeGreaterThan(db); // dirt road is brown
  });

  it('darkens the ground south-east of shadow casters', () => {
    const lit = paintMap({ ...plan, shapes: [] });
    const shaded = paintMap({
      ...plan,
      shapes: [{ kind: 'rect', material: 'crate', x: 20, y: 20, w: 20, h: 20 }],
    });
    const at = (b: Uint8ClampedArray) =>
      px(b, 48, 48)
        .slice(0, 3)
        .reduce((s, v) => s + v, 0);
    expect(at(shaded)).toBeLessThan(at(lit));
  });
});

describe('engine asset resolver', () => {
  afterEach(() => setEngineAssetResolver(null));

  it('passes plain URLs through and resolves asset: references via the app shell', async () => {
    expect(isAssetSrc('asset:abc')).toBe(true);
    expect(await resolveEngineAssetUrl('https://example.test/a.webp')).toBe(
      'https://example.test/a.webp',
    );
    expect(await resolveEngineAssetUrl('asset:abc')).toBeNull();
    setEngineAssetResolver(async (src) => `blob:${src.slice(6)}`);
    expect(await resolveEngineAssetUrl('asset:abc')).toBe('blob:abc');
    expect(await resolveEngineAssetUrl('')).toBeNull();
  });
});
