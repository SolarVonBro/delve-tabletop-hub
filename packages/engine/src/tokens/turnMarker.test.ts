import { describe, expect, it } from 'vitest';
import { DEFAULT_TURN_MARKER, resolveTurnMarker } from './turnMarker.js';

const own = { mode: 'default', animation: 'pulse', src: 'own.webp', disposition: true } as const;
const world = { ...DEFAULT_TURN_MARKER, src: 'world.webp' };

describe('turn marker', () => {
  it('is the one of the world unless the token has its own', () => {
    expect(resolveTurnMarker(own, world)).toMatchObject({ animation: 'spin', src: 'world.webp' });
    expect(resolveTurnMarker({ ...own, mode: 'custom' }, world)).toMatchObject({
      animation: 'pulse',
      src: 'own.webp',
      disposition: true,
    });
    expect(resolveTurnMarker({ ...own, mode: 'custom', src: null }, world)?.src).toBe('world.webp');
  });

  it('can be switched off for a token and for the world', () => {
    expect(resolveTurnMarker({ ...own, mode: 'disabled' }, world)).toBeNull();
    expect(resolveTurnMarker({ ...own, mode: 'custom' }, { ...world, enabled: false })).toBeNull();
  });
});
