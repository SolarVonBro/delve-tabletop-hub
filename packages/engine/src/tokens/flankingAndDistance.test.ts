import { createDocument, type TokenDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import type { GridConfig } from '../grid/index.js';
import {
  areTokensOnOppositeSides,
  computeTokenDistanceUnits,
  findFlankingPairs,
} from './flankingAndDistanceRenderer.js';
import { TokenManager, type TokenVisualState } from './tokenManager.js';

const grid: GridConfig = {
  type: 'square',
  size: 100,
  distance: 5,
  units: 'ft',
  color: '#ffffff',
  alpha: 1,
  offsetX: 0,
  offsetY: 0,
  thickness: 1,
  style: 'solidLines',
  diagonals: '5-10-5',
};

function place(tokens: Record<string, Partial<TokenDocument>>): Record<string, TokenVisualState> {
  const manager = new TokenManager({ grid, isGm: true, profile: 'balanced' });
  manager.setTokens(Object.entries(tokens).map(([id, t]) => createDocument('Token', t, { id })));
  return Object.fromEntries(Object.keys(tokens).map((id) => [id, manager.getVisualState(id)!]));
}

describe('PF2e token distance on the canvas', () => {
  it('measures edge to edge with 5-10-5 diagonals in 3D', () => {
    const t = place({
      a: { x: 0, y: 0 },
      b: { x: 200, y: 200 },
      c: { x: 300, y: 100 },
      up: { x: 100, y: 0, elevation: 10 },
      big: { x: 100, y: 0, width: 3, height: 3, depth: 3 },
    });
    expect(computeTokenDistanceUnits(t.a!, t.b!, grid)).toBe(15);
    expect(computeTokenDistanceUnits(t.a!, t.b!, grid, 10)).toBe(10);
    expect(computeTokenDistanceUnits(t.a!, t.c!, grid)).toBe(15);
    expect(computeTokenDistanceUnits(t.a!, t.up!, grid)).toBe(10);
    // A Huge creature is 3 squares high: a token 10 ft up is level with it
    expect(computeTokenDistanceUnits(t.up!, t.big!, grid)).toBe(0);
  });
});

describe('PF2e flanking on the canvas', () => {
  it('accepts opposite corners, rejects neighbouring sides', () => {
    const t = place({
      t: { x: 100, y: 100 },
      nw: { x: 0, y: 0 },
      se: { x: 200, y: 200 },
      w: { x: 0, y: 100 },
      n: { x: 100, y: 0 },
    });
    expect(areTokensOnOppositeSides(t.nw!, t.se!, t.t!, grid)).toBe(true);
    expect(areTokensOnOppositeSides(t.w!, t.n!, t.t!, grid)).toBe(false);
  });

  it('lists a pair once and respects reach, side and inability to flank', () => {
    const tokens = Object.values(
      place({
        t: { x: 100, y: 100, disposition: 'hostile' },
        w: { x: 0, y: 100, disposition: 'friendly' },
        e: { x: 200, y: 100, disposition: 'friendly' },
        far: { x: 300, y: 100, disposition: 'friendly' },
        foe: { x: 100, y: 0, disposition: 'hostile' },
      }),
    );
    const pairs = (reach: (id: string) => number | null, actors = ['w', 'e', 'far']): string[] =>
      findFlankingPairs({
        tokens,
        grid,
        targetIds: ['t'],
        isActor: (t) => actors.includes(t.id),
        reachOf: (t) => reach(t.id),
      }).map((p) => `${p.from.id}-${p.to.id}`);

    expect(pairs(() => 5)).toEqual(['w-e']);
    expect(pairs(() => 5, ['e'])).toEqual(['e-w']);
    expect(pairs((id) => (id === 'far' ? 10 : 5))).toEqual(['w-e', 'w-far']);
    expect(pairs((id) => (id === 'e' ? null : 5))).toEqual([]);
    expect(pairs(() => 5, [])).toEqual([]);
  });
});
