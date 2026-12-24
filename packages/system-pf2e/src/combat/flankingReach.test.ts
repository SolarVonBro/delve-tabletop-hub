import { createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { createPf2eActor } from '../schemas/index.js';
import {
  computeTokenDistanceFt,
  evaluateFlanking,
  type MapTokenGeometry,
} from './flankingAndCover.js';
import {
  PF2E_COMBAT_AUTOMATION,
  deriveActorReachFt,
  resolveTokenFlankingReach,
} from './liveAutomation.js';

const at = (
  id: string,
  col: number,
  row: number,
  extra: Partial<MapTokenGeometry> = {},
): MapTokenGeometry => ({
  id,
  x: col * 100,
  y: row * 100,
  widthSquares: 1,
  heightSquares: 1,
  disposition: 'friendly',
  ...extra,
});

describe('PF2e token distance (measureDistanceCuboid)', () => {
  it('counts squares with 5-10-5 diagonals, also in height', () => {
    const a = at('a', 0, 0);
    expect(computeTokenDistanceFt(a, at('b', 1, 0))).toBe(5);
    expect(computeTokenDistanceFt(a, at('b', 1, 1))).toBe(5);
    expect(computeTokenDistanceFt(a, at('b', 2, 2))).toBe(15);
    expect(computeTokenDistanceFt(a, at('b', 3, 1))).toBe(15);
    expect(computeTokenDistanceFt(a, at('b', 4, 2))).toBe(25);
    expect(computeTokenDistanceFt(a, at('b', 1, 0, { elevation: 10 }))).toBe(10);
    expect(computeTokenDistanceFt(a, at('b', 0, 0))).toBe(0);
  });

  it('lets a 10-foot reach cover two squares diagonally', () => {
    const a = at('a', 0, 0);
    expect(computeTokenDistanceFt(a, at('b', 2, 2), 100, 5, 10)).toBe(10);
    expect(computeTokenDistanceFt(a, at('b', 2, 2), 100, 5, 15)).toBe(15);
  });
});

describe('PF2e flanking', () => {
  const target = at('t', 2, 2, { disposition: 'hostile' });

  it('counts Gang Up of the ally as well', () => {
    const west = at('w', 1, 2);
    const north = at('n', 2, 1);
    expect(evaluateFlanking(west, target, [north]).isFlanked).toBe(false);
    expect(evaluateFlanking(west, target, [{ ...north, hasGangUp: true }]).isFlanked).toBe(true);
  });

  it('does not let a tiny creature without reach flank from the next square', () => {
    const tiny = at('w', 1, 2, { widthSquares: 0.5, heightSquares: 0.5, reachFt: 0 });
    expect(evaluateFlanking(tiny, target, [at('e', 3, 2)]).isFlanked).toBe(false);
  });
});

describe('PF2e reach', () => {
  const npcWith = (traits: string[]): ActorDocument => {
    const actor = createPf2eActor('npc', 'Страж');
    const strike = { name: 'Удар', weaponType: 'melee', traits };
    return { ...actor, system: { ...actor.system, derived: { strikes: [strike] } } };
  };
  const medium = createDocument('Token', { width: 1, height: 1 });
  const large = createDocument('Token', { width: 2, height: 2 });

  it('takes size, `reach` and `reach-N` into account', () => {
    expect(deriveActorReachFt(medium, npcWith([]))).toBe(5);
    expect(deriveActorReachFt(large, npcWith([]))).toBe(10);
    expect(deriveActorReachFt(medium, npcWith(['reach']))).toBe(10);
    expect(deriveActorReachFt(medium, npcWith(['reach-15']))).toBe(15);
  });

  it('reports that a hidden token cannot flank', () => {
    const hidden = createDocument('Token', { hidden: true });
    expect(resolveTokenFlankingReach(hidden, npcWith([]))).toBeNull();
  });
});

describe('PF2e aura automation on the live board', () => {
  const aura = {
    slug: 'bless',
    label: 'Благословение',
    radius: 15,
    traits: [],
    level: 1,
    wallsBlock: false,
    predicate: [],
    source: 'cleric',
    appearance: {},
    effects: [
      {
        slug: 'bless-bonus',
        affects: 'all',
        includesSelf: false,
        removeOnExit: true,
        events: ['enter'],
        predicate: [],
      },
    ],
  };
  const withDerived = (name: string, derived: Record<string, unknown>): ActorDocument => {
    const actor = createPf2eActor('npc', name);
    return { ...actor, system: { ...actor.system, derived } };
  };
  const source = withDerived('Жрец', { auras: [aura] });
  const other = withDerived('Воин', {});
  const src = createDocument('Token', { actorId: source.id, disposition: 'friendly' });
  const tgt = createDocument('Token', { actorId: other.id, disposition: 'friendly' });

  const run = (sceneId: string, inside: boolean, sourceToken: TokenDocument = src): string[] =>
    PF2E_COMBAT_AUTOMATION.evaluateAuras({
      sceneId,
      tokens: [sourceToken, tgt],
      getActor: (t) => (t.id === src.id ? source : other),
      isInside: () => inside,
    }).map((a) => `${a.kind}:${a.effectSlug}:${a.targetTokenId === tgt.id ? 'target' : 'source'}`);

  it('applies on entry once and removes the real effect on exit', () => {
    expect(run('s1', false)).toEqual([]);
    expect(run('s1', true)).toEqual(['apply:bless-bonus:target']);
    expect(run('s1', true)).toEqual([]);
    expect(run('s1', false)).toEqual(['remove:bless-bonus:target']);
  });

  it('removes the effect when the source is hidden', () => {
    run('s2', false);
    run('s2', true);
    expect(run('s2', true, { ...src, hidden: true })).toEqual(['remove:bless-bonus:target']);
  });

  it('does not reapply effects to tokens already standing in an aura when a scene is opened', () => {
    expect(run('s3', true)).toEqual([]);
  });
});
