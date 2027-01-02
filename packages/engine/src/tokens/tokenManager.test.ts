import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import {
  TokenManager,
  computeHealthEstimate,
  computeStatusIconLayout,
  isVideoTokenSource,
  resolveDisplayVisibility,
  resolveTokenVideoPolicy,
  shownTokenEffects,
} from './index.js';

const SQUARE_GRID: GridConfig = {
  type: 'square',
  size: 100,
  distance: 5,
  units: 'фт',
  color: '#c9b07a',
  alpha: 0.2,
  offsetX: 0,
  offsetY: 0,
  thickness: 1,
  style: 'solidLines',
  diagonals: '5-10-5',
};

describe('TokenManager (Sizes, Selection, Group Drag, Esc Cancel, Targeting, Tweens, Video Policy)', () => {
  it('manages sizes (Tiny to Gargantuan), flip, rotation, elevation sorting, and GM/Player hidden isolation', () => {
    const mgr = new TokenManager({ grid: SQUARE_GRID, isGm: true });
    const tiny = createDocument('Token', {
      id: 't-tiny',
      name: 'Фея',
      x: 0,
      y: 0,
      width: 0.5,
      height: 0.5,
      elevation: 15,
    });
    const huge = createDocument('Token', {
      id: 't-garg',
      name: 'Дракон',
      x: 200,
      y: 200,
      width: 4,
      height: 4,
      elevation: 0,
    });
    const hidden = createDocument('Token', {
      id: 't-hid',
      name: 'Ассасин',
      x: 100,
      y: 100,
      hidden: true,
    });

    mgr.setTokens([tiny, huge, hidden]);
    expect(mgr.getVisibleTokensSorted().map((t) => t.id)).toEqual(['t-garg', 't-hid', 't-tiny']); // elevation asc

    // Player cannot see hidden tokens
    mgr.setViewerIsGm(false);
    expect(mgr.getVisibleTokensSorted().map((t) => t.id)).toEqual(['t-garg', 't-tiny']);

    // Flip & rotation
    const flipped = mgr.flipToken('t-garg', 'x')!;
    expect(flipped.texture.scaleX).toBe(-1);
    const rotated = mgr.rotateToken('t-garg', 405)!;
    expect(rotated.rotation).toBe(45);
  });

  it('supports marquee multi-selection, group drag (snapped & Shift free), and Esc rollback', () => {
    const mgr = new TokenManager({ grid: SQUARE_GRID, isGm: true });
    const t1 = createDocument('Token', { id: 't1', x: 100, y: 100, width: 1, height: 1 });
    const t2 = createDocument('Token', { id: 't2', x: 200, y: 100, width: 1, height: 1 });
    const t3 = createDocument('Token', { id: 't3', x: 800, y: 800, width: 1, height: 1 });
    mgr.setTokens([t1, t2, t3]);

    // Box marquee selects t1 & t2
    mgr.beginMarquee({ x: 50, y: 50 });
    mgr.updateMarquee({ x: 320, y: 220 });
    expect(mgr.commitMarquee().sort()).toEqual(['t1', 't2']);

    // Start group drag and then cancel with Esc -> reverts both tokens cleanly!
    expect(mgr.beginDrag('t1', { x: 150, y: 150 })).toBe(true);
    mgr.updateDrag({ x: 350, y: 250 }, false);
    expect(mgr.getVisibleTokensSorted().find((t) => t.id === 't1')?.renderX).toBe(300);
    expect(mgr.getVisibleTokensSorted().find((t) => t.id === 't2')?.renderX).toBe(400);

    const cancelled = mgr.cancelMovement();
    expect(cancelled.sort()).toEqual(['t1', 't2']);
    expect(mgr.getToken('t1')?.x).toBe(100);
    expect(mgr.getToken('t2')?.x).toBe(200);

    // Group drag with Shift free-move commits unsnapped offset
    mgr.beginDrag('t1', { x: 150, y: 150 });
    mgr.updateDrag({ x: 187, y: 173 }, true);
    const committed = mgr.commitDrag();
    expect(committed).toHaveLength(2);
    expect(mgr.getToken('t1')?.x).toBe(137);
    expect(mgr.getToken('t1')?.y).toBe(123);
    expect(mgr.getToken('t2')?.x).toBe(237);
  });

  it('interpolates smooth movement tweens and cancels mid-flight tweens on Esc', () => {
    const mgr = new TokenManager({ grid: SQUARE_GRID });
    mgr.setTokens([createDocument('Token', { id: 'hero', x: 100, y: 100 })]);

    mgr.moveToken('hero', 500, 100, { animate: true, durationMs: 200 });
    expect(mgr.hasActiveTweens).toBe(true);

    expect(mgr.updateTweens(100)).toBe(true);
    const midX = mgr.getVisibleTokensSorted()[0]!.renderX;
    expect(midX).toBeGreaterThan(250);
    expect(midX).toBeLessThan(500);

    // Escape mid-flight reverts token back to origin (100, 100)
    mgr.cancelMovement();
    expect(mgr.hasActiveTweens).toBe(false);
    expect(mgr.getToken('hero')?.x).toBe(100);
    expect(mgr.getVisibleTokensSorted()[0]!.renderX).toBe(100);

    // Completed tween finishes cleanly
    mgr.moveToken('hero', 400, 300, { animate: true, durationMs: 200 });
    expect(mgr.updateTweens(250)).toBe(false);
    expect(mgr.hasActiveTweens).toBe(false);
    expect(mgr.getVisibleTokensSorted()[0]!.renderX).toBe(400);
    expect(mgr.getVisibleTokensSorted()[0]!.renderY).toBe(300);
  });

  it('writes down movement where it is asked to, and takes back what did not happen', () => {
    const manager = new TokenManager({ grid: SQUARE_GRID });
    manager.setTokens([createDocument('Token', { id: 'a' }), createDocument('Token', { id: 'b' })]);
    manager.recordsMovement = (id) => id === 'a';
    const path = (id = 'a') => manager.getToken(id)!.movementHistory.map((p) => [p.x, p.y]);
    const { size } = SQUARE_GRID;
    manager.moveToken('a', size, 0, { animate: false });
    manager.moveToken('b', size, 0, { animate: false });
    expect(path()).toEqual([
      [0, 0],
      [size, 0],
    ]);
    expect(path('b')).toEqual([]);
    // Moved by another machine: it has been written down there
    manager.moveToken('a', size, size, { animate: false, remote: true });
    expect(path()).toHaveLength(2);
    manager.moveToken('a', size, 0, { animate: false, remote: true });

    // A wall stops the drag halfway
    manager.beginDrag('a', { x: 0, y: 0 });
    manager.updateDrag({ x: 0, y: 4 * size });
    manager.commitDrag(false, {
      stopAt: () => ({ x: size, y: 2 * size, elevation: 0, waypoints: [] }),
    });
    expect(path()).toEqual([
      [0, 0],
      [size, 0],
      [size, 2 * size],
    ]);

    // Esc on the way: the token returns, and so does what it has walked
    const moved: number[] = [];
    manager.on('tokens:moved', ({ moves }) => moved.push(moves[0]!.toY));
    manager.moveToken('a', size, 3 * size);
    manager.cancelMovement();
    expect(path()).toHaveLength(3);
    expect(moved).toEqual([3 * size, 2 * size]);
  });

  it('handles multi-user targeting, display visibility rules, grid/radial status icons, and video eco policy', () => {
    const mgr = new TokenManager({ grid: SQUARE_GRID, profile: 'ultra' });
    const webmToken = createDocument('Token', {
      id: 'boss',
      name: 'Элементаль',
      texture: { src: 'assets/fire-elemental.webm' },
      statusEffects: ['frightened:2', 'off-guard', 'burning:1d6'],
    });
    mgr.setTokens([webmToken]);

    // Video token plays in ultra/balanced and freezes to static frame in eco
    expect(isVideoTokenSource('assets/fire-elemental.webm')).toBe(true);
    expect(isVideoTokenSource('assets/goblin.webp')).toBe(false);
    expect(resolveTokenVideoPolicy('ultra')).toBe('play');
    expect(resolveTokenVideoPolicy('balanced')).toBe('play');
    expect(resolveTokenVideoPolicy('eco')).toBe('freeze-frame');
    expect(mgr.hasPlayingVideoTokens()).toBe(true);
    mgr.setProfile('eco');
    expect(mgr.hasPlayingVideoTokens()).toBe(false);

    // Multi-player targeting with per-player colors
    mgr.toggleTarget('boss', 'alice', '#5fb878', true);
    mgr.toggleTarget('boss', 'bob', '#5cc8ff', true);
    const vis = mgr.getVisibleTokensSorted()[0]!;
    expect(vis.targets).toHaveLength(2);
    expect(mgr.getTotalTargetedCount()).toBe(1);
    mgr.clearTargets('alice');
    expect(mgr.getVisibleTokensSorted()[0]!.targets).toHaveLength(1);

    // Grid & radial status icon layouts
    const gridIcons = computeStatusIconLayout(webmToken.statusEffects, 100, 100, 'grid');
    const radialIcons = computeStatusIconLayout(webmToken.statusEffects, 100, 100, 'radial');
    expect(gridIcons).toHaveLength(3);
    expect(gridIcons[0]?.count).toBe(2);
    expect(radialIcons).toHaveLength(3);
    expect(radialIcons[0]?.x).not.toBe(radialIcons[1]?.x);

    // Bar/nameplate visibility matrix
    expect(
      resolveDisplayVisibility('ownerHover', {
        isGm: false,
        isOwner: true,
        hovered: true,
        controlled: false,
      }),
    ).toBe(true);
    expect(
      resolveDisplayVisibility('ownerHover', {
        isGm: false,
        isOwner: false,
        hovered: true,
        controlled: false,
      }),
    ).toBe(false);
    expect(
      resolveDisplayVisibility('control', {
        isGm: true,
        isOwner: true,
        hovered: true,
        controlled: false,
      }),
    ).toBe(false);
    expect(
      resolveDisplayVisibility('always', {
        isGm: false,
        isOwner: false,
        hovered: false,
        controlled: false,
      }),
    ).toBe(true);
  });

  it('defaults tokens to Foundry natural art (circularMask=false), circular selection ring, sort order, ownership ACL, and Health Estimate tiers', () => {
    const tok = createDocument('Token', { id: 'tok-circle', name: 'Knight' });
    expect(tok.circularMask).toBe(false);
    expect(tok.selectionShape).toBe('circle');
    expect(tok.variants).toEqual([]);
    expect(tok.activeVariantId).toBeNull();
    expect(tok.sort).toBe(0);
    expect(tok.depth).toBe(1);
    expect(tok.displayBars).toBe('owner');
    expect(tok.bar1.attribute).toBe('attributes.hp');

    // Ownership enforcement & secret disposition isolation for non-GM players
    const mgr = new TokenManager({ grid: SQUARE_GRID, isGm: false });
    const own = createDocument('Token', { id: 'p-own', name: 'Hero', x: 0, y: 0, sort: 1 });
    const enemy = createDocument('Token', {
      id: 'p-foe',
      name: 'Goblin',
      x: 100,
      y: 0,
      disposition: 'hostile',
      sort: 2,
    });
    const secret = createDocument('Token', {
      id: 'p-sec',
      name: 'Trap',
      x: 200,
      y: 0,
      disposition: 'secret',
      sort: 3,
    });
    mgr.setTokens([enemy, own, secret]);
    mgr.setOwnerTokenIds(['p-own']);
    expect(mgr.getVisibleTokensSorted().map((t) => t.id)).toEqual(['p-own', 'p-foe', 'p-sec']);
    expect(mgr.selectToken('p-foe')).toEqual([]);
    expect(mgr.selectToken('p-sec')).toEqual([]);
    expect(mgr.selectToken('p-own')).toEqual(['p-own']);
    expect(mgr.beginDrag('p-foe', { x: 150, y: 50 })).toBe(false);
    expect(mgr.hitTestToken({ x: 250, y: 50 })).toBeNull(); // secret token invisible to non-owner hit test
    expect(mgr.toggleTarget('p-sec', 'u1')).toEqual([]);

    expect(computeHealthEstimate(100, 100, 'ru').key).toBe('uninjured');
    expect(computeHealthEstimate(85, 100, 'ru').label).toBe('Слегка ранен');
    expect(computeHealthEstimate(60, 100, 'ru').label).toBe('Ранен');
    expect(computeHealthEstimate(30, 100, 'ru').label).toBe('Тяжело ранен');
    expect(computeHealthEstimate(10, 100, 'ru').label).toBe('При смерти');
    expect(computeHealthEstimate(0, 100, 'ru').label).toBe('Без сознания');
    expect(computeHealthEstimate(85, 100, 'en').label).toBe('Barely Injured');
  });

  it('targets follow the viewer, other users and the tokens on the scene', () => {
    const mgr = new TokenManager({ grid: SQUARE_GRID });
    const [a, b] = ['a', 'b'].map((id) => createDocument('Token', { id, name: id }));
    mgr.setTokens([a!, b!]);
    const announced: string[] = [];
    mgr.on('tokens:targetsChanged', (e) => announced.push(`${e.userId}:${e.targetIds.join()}`));

    mgr.toggleTarget('a', 'local', '#ffffff', false);
    mgr.renameTargetUser('local', 'player', '#00ff00');
    expect(mgr.getTargetsForUser('local')).toEqual([]);
    expect(mgr.getTargetsForUser('player')).toEqual(['a']);

    mgr.setRemoteTargets('gm', '#ff0000', ['b', 'unknown']);
    expect(mgr.getTargetsForUser('gm')).toEqual(['b']);
    expect(announced).toEqual(['local:a']);

    // Another scene without token a
    mgr.setTokens([b!]);
    expect(mgr.getTargetsForUser('player')).toEqual([]);
    expect(announced).toEqual(['local:a', 'player:']);
    mgr.removeToken('b');
    expect(announced.at(-1)).toBe('gm:');
  });
});

describe('icons on a token', () => {
  const token = createDocument('Token', { name: 'Ogre', statusEffects: ['clumsy:1', 'prone'] });
  const icon = { slug: 'linked', img: 'clumsy.webp', badge: '2' };
  const shown = (extraEffectIcons: (typeof icon & { status?: string })[]) =>
    shownTokenEffects({ id: token.id, document: token, extraEffectIcons }, { isGm: true });

  it('shows a condition once: the one that the system tells more about', () => {
    expect(shown([{ ...icon, status: 'clumsy' }]).map((it) => [it.slug, it.valStr])).toEqual([
      ['prone', null],
      ['linked', '2'],
    ]);
    expect(shown([icon])).toHaveLength(3);
  });
});
