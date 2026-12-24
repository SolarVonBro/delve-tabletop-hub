import { createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { preparePf2eActor } from '../actors/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import {
  computeTokenDistanceFt,
  evaluateFlanking,
  type MapTokenGeometry,
} from './flankingAndCover.js';
import { PF2E_COMBAT_AUTOMATION } from './liveAutomation.js';
import { deriveActorReachFt, resolveTokenFlankingReach } from './tokenGeometry.js';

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
    expect(evaluateFlanking(west, target, [{ ...north, gangUp: [true] }]).isFlanked).toBe(true);
  });

  it('knows the other ways to gang up', () => {
    const west = (gangUp: (boolean | number | string)[]) => at('w', 1, 2, { gangUp });
    const north = at('n', 2, 1);
    const corner = at('c', 1, 1);
    const flanks = (attacker: MapTokenGeometry, ...others: MapTokenGeometry[]) =>
      evaluateFlanking(attacker, target, others).isFlanked;
    expect(flanks(west([true]), north)).toBe(true);
    // Pack Tactics: two others have to threaten the target
    expect(flanks(west([2]), north)).toBe(false);
    expect(flanks(west([2]), north, corner)).toBe(true);
    // Side by Side: the companion next to the target
    const pet = { ...north, companion: 'animal-companion' as const };
    expect(flanks(west(['animal-companion']), north)).toBe(false);
    expect(flanks(west(['animal-companion']), pet)).toBe(true);
  });

  it('is for enemies, measured between the centers of large creatures', () => {
    const east = at('e', 3, 2);
    expect(evaluateFlanking(at('w', 1, 2), { ...target, disposition: 'friendly' }, [east]).isFlanked).toBe(false);
    // Rows 1-2 and row 2: the squares would be opposite, the centers are not on one line through both sides
    const large = { widthSquares: 2, heightSquares: 2, reachFt: 10 };
    expect(evaluateFlanking(at('w', 0, 0, large), target, [at('n', 3, 1)]).isFlanked).toBe(false);
    expect(evaluateFlanking(at('w', 0, 2, large), target, [at('n', 3, 2)]).isFlanked).toBe(true);
  });

  it('leaves a creature with Deny Advantage on guard against its equals', () => {
    const wary = { ...target, offGuardable: 5 };
    const by = (level: number) => evaluateFlanking(at('w', 1, 2, { level }), wary, [at('e', 3, 2)]);
    expect(by(5)).toMatchObject({ isFlanked: true, offGuard: false, acModifier: null });
    expect(by(6)).toMatchObject({ isFlanked: true, offGuard: true });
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

  it('asks the setting, the side and the rules whether a token flanks', () => {
    const ally = createDocument('Token', { disposition: 'friendly' });
    const plain = npcWith([]);
    expect(resolveTokenFlankingReach(ally, plain)).toBe(5);
    expect(resolveTokenFlankingReach(ally, plain, () => false)).toBeNull();
    expect(resolveTokenFlankingReach({ ...ally, disposition: 'neutral' }, plain)).toBeNull();
    expect(resolveTokenFlankingReach({ ...ally, statusEffects: ['stunned:1'] }, plain)).toBeNull();

    const ruled = (path: string, mode: string, value: unknown): ActorDocument => {
      const actor = createPf2eActor('npc', 'Ruled');
      const rule = { key: 'ActiveEffectLike', path: `system.attributes.${path}`, mode, value };
      const item = createPf2eItem('effect', 'Rule', { rules: [rule] });
      return preparePf2eActor({ ...actor, items: [item] });
    };
    expect(resolveTokenFlankingReach(ally, ruled('flanking.canFlank', 'override', false))).toBeNull();
    expect(resolveTokenFlankingReach(ally, ruled('reach.base', 'add', 10))).toBe(15);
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
