export interface RandomSource {
  readonly isDeterministic: boolean;
  readonly seed?: string | number;
  /** Returns a uniform integer in [min, max] inclusive. */
  nextInt(min: number, max: number): number;
  /** Returns a uniform float in [0, 1). */
  nextFloat(): number;
}

const UINT32_RANGE = 0x100000000; // 2^32

function hashSeedString(seed: string): number {
  // FNV-1a 32-bit hash mixed with avalanche
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Cryptographically strong RNG backed by Web Crypto `crypto.getRandomValues`
 * using rejection sampling to guarantee zero modulo bias for any die size.
 */
export class CryptoRandomSource implements RandomSource {
  public readonly isDeterministic = false;
  private readonly buf = new Uint32Array(1);

  private nextUint32(): number {
    globalThis.crypto.getRandomValues(this.buf);
    return this.buf[0]!;
  }

  nextInt(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`Invalid integer range [${min}, ${max}]`);
    }
    const span = max - min + 1;
    if (span === 1) return min;
    if (span > UINT32_RANGE) {
      throw new RangeError(`Range span ${span} exceeds 32-bit unsigned integer capacity`);
    }
    const limit = UINT32_RANGE - (UINT32_RANGE % span);
    let sample = this.nextUint32();
    while (sample >= limit) {
      sample = this.nextUint32();
    }
    return min + (sample % span);
  }

  nextFloat(): number {
    return this.nextUint32() / UINT32_RANGE;
  }
}

/**
 * Deterministic seeded PRNG (Mulberry32) for reproducible tests, replays, and simulations.
 */
export class SeededRandomSource implements RandomSource {
  public readonly isDeterministic = true;
  public readonly seed: string | number;
  private state: number;

  constructor(seed: string | number) {
    this.seed = seed;
    this.state = typeof seed === 'number' ? seed >>> 0 : hashSeedString(seed);
  }

  private nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  nextInt(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`Invalid integer range [${min}, ${max}]`);
    }
    const span = max - min + 1;
    if (span === 1) return min;
    const limit = UINT32_RANGE - (UINT32_RANGE % span);
    let sample = this.nextUint32();
    while (sample >= limit) {
      sample = this.nextUint32();
    }
    return min + (sample % span);
  }

  nextFloat(): number {
    return this.nextUint32() / UINT32_RANGE;
  }
}

/**
 * Sequence-based RNG for exact unit testing of edge cases (explosions, rerolls, criticals).
 */
export class SequenceRandomSource implements RandomSource {
  public readonly isDeterministic = true;
  private index = 0;

  constructor(private readonly values: readonly number[]) {
    if (values.length === 0) {
      throw new Error('SequenceRandomSource requires at least one value');
    }
  }

  nextInt(min: number, max: number): number {
    const raw = this.values[this.index % this.values.length]!;
    this.index += 1;
    return Math.max(min, Math.min(max, Math.trunc(raw)));
  }

  nextFloat(): number {
    const raw = this.values[this.index % this.values.length]!;
    this.index += 1;
    return Math.max(0, Math.min(0.999999999, raw));
  }
}

export const defaultCryptoRng = new CryptoRandomSource();
