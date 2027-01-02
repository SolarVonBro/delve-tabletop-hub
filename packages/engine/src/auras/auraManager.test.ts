import { createDocument, type TokenDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import type { GridConfig } from '../grid/index.js';
import { WallBvh } from '../walls/index.js';
import { AuraManager, isTokenInsideAura, type EvaluatedAura } from './auraManager.js';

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

const source = (radius: number, extra: Partial<TokenDocument> = {}): TokenDocument =>
  createDocument(
    'Token',
    {
      x: 500,
      y: 500,
      auras: [{ id: 'aura', name: 'Аура', radius, borderStyle: 'pulse', wallsBlock: true }],
      ...extra,
    },
    { id: 'src' },
  );
const target = (col: number, row: number, extra: Partial<TokenDocument> = {}): TokenDocument =>
  createDocument('Token', { x: 500 + col * 100, y: 500 + row * 100, ...extra }, { id: 'tgt' });

type Extra = Partial<Parameters<AuraManager['evaluate']>[0]>;
function evaluate(manager: AuraManager, tokens: TokenDocument[], extra: Extra = {}): EvaluatedAura {
  return manager.evaluate({ tokens, grid, viewerIsGm: true, ...extra })[0]!;
}

describe('AuraManager: PF2e area and membership', () => {
  it('covers exactly the squares within the radius', () => {
    const cells = (radius: number): Set<string> =>
      new Set(
        evaluate(new AuraManager(), [source(radius)]).squares.map(
          (sq) => `${(sq.x - 500) / 100},${(sq.y - 500) / 100}`,
        ),
      );
    // 5 ft: the token and the 8 squares around it
    expect(cells(5).size).toBe(9);
    const ten = cells(10);
    expect(ten.has('2,0')).toBe(true);
    expect(ten.has('2,1')).toBe(true);
    expect(ten.has('2,2')).toBe(false);
    expect(ten.has('3,0')).toBe(false);
  });

  it('measures tokens like squares, in height too, and ignores hidden ones', () => {
    const inside = (t: TokenDocument, src = source(10)): boolean =>
      isTokenInsideAura(src, t, src.auras[0]!, grid);
    expect(inside(target(2, 0))).toBe(true);
    expect(inside(target(3, 0))).toBe(false);
    expect(inside(target(2, 2))).toBe(false);
    expect(inside(target(1, 0, { elevation: 10 }))).toBe(true);
    expect(inside(target(1, 0, { elevation: 15 }))).toBe(false);
    expect(inside(target(1, 0, { hidden: true }))).toBe(false);
    expect(inside(target(1, 0), source(10, { hidden: true }))).toBe(false);
  });

  it('follows a door that opens although the number of walls stays the same', () => {
    const manager = new AuraManager();
    const door = createDocument('Wall', { c: [600, 0, 600, 1200], door: 'door', ds: 'closed' });
    const bvh = new WallBvh();
    const covered = (): boolean =>
      evaluate(manager, [source(10), target(1, 0)], { wallBvh: bvh }).squares.some(
        (sq) => sq.x === 600 && sq.y === 500,
      );
    bvh.rebuild([door]);
    expect(covered()).toBe(false);
    expect(isTokenInsideAura(source(10), target(1, 0), source(10).auras[0]!, grid, bvh)).toBe(
      false,
    );
    bvh.rebuild([{ ...door, ds: 'open' }]);
    expect(covered()).toBe(true);
    expect(isTokenInsideAura(source(10), target(1, 0), source(10).auras[0]!, grid, bvh)).toBe(true);
  });
});

describe('AuraManager: what the viewer sees', () => {
  it('does not draw auras of tokens the viewer does not perceive', () => {
    const seen = (ids: string[]): boolean =>
      evaluate(new AuraManager(), [source(10)], { undetectedTokenIds: new Set(ids) })
        .visibleToViewer;
    expect(seen([])).toBe(true);
    expect(seen(['src'])).toBe(false);
  });

  it('asks for animation frames only while a pulsing aura is on screen', () => {
    const manager = new AuraManager();
    evaluate(manager, [source(10)]);
    const near = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
    const away = { minX: 5000, minY: 5000, maxX: 6000, maxY: 6000 };
    expect(manager.hasPulsingAura('balanced', near)).toBe(true);
    expect(manager.hasPulsingAura('balanced', away)).toBe(false);
    expect(manager.hasPulsingAura('eco', near)).toBe(false);
  });
});

describe('AuraManager: auras of rules', () => {
  const border = { color: '#000000', alpha: 0.75 };
  const texture = { src: 'a.webp', alpha: 1, scale: 1, x: 0, y: 0, loop: true, playbackRate: 1 };
  const ruled = (visibility: 'all' | 'gm', look: object = { border, texture: null }) =>
    source(10, {
      auras: [
        {
          ...source(10).auras[0]!,
          borderStyle: 'solid',
          visibility,
          look,
        } as TokenDocument['auras'][0],
      ],
    });
  const seen = (token: TokenDocument, extra: Extra): string => {
    const { parts, visibleToViewer } = evaluate(new AuraManager(), [token], extra);
    const names = Object.entries(parts).flatMap(([name, on]) => (on ? [name] : []));
    expect(visibleToViewer).toBe(names.length > 0);
    return names.join(' ');
  };
  const src = new Set(['src']);

  it('show their border while the token is looked at or fights, squares only with both', () => {
    const ally = ruled('all');
    const player = { viewerIsGm: false };
    expect(seen(ally, player)).toBe('');
    expect(seen(ally, { ...player, controlledTokenIds: src })).toBe('border');
    expect(seen(ally, { ...player, combatantTokenIds: src })).toBe('border');
    expect(seen(ally, { ...player, hoveredTokenId: 'src' })).toBe('border label');
    expect(seen(ally, { ...player, highlightObjects: true, combatantTokenIds: src })).toBe(
      'border label squares',
    );
    expect(seen(ally, { ...player, hoveredTokenId: 'src', tokenVision: false })).toBe('');
  });

  it('of the enemy show players only their picture', () => {
    const foe = ruled('gm', { border, texture });
    const looks = { hoveredTokenId: 'src', combatantTokenIds: src };
    expect(seen(foe, { ...looks, viewerIsGm: false })).toBe('texture');
    expect(seen(foe, looks)).toBe('border label squares texture');
    expect(seen(foe, { viewerIsGm: false, undetectedTokenIds: src })).toBe('');
  });
});
