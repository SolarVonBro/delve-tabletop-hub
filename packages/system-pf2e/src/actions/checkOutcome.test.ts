import { beforeAll, describe, expect, it } from 'vitest';
import { createDocument, type ActorDocument, type RollCheckRef, type TokenDocument } from '@delve/shared';
import type { CheckOutcomeInput } from '@delve/sdk';
import { preparePf2eActor } from '../actors/index.js';
import { pf2eEffectLibrary, slugRef } from '../effects/index.js';
import { getStatistic } from '../hud/stats.js';
import { createPf2eActor } from '../schemas/index.js';
import { ACTION_CHECKS, outcomeNotesOf, withResultNames } from './actionChecks.js';
import { concernsTarget, feintEffectsAgainst, resolveCheck, resolveCheckOutcome } from './checkOutcome.js';

const hero = createPf2eActor('character', 'Hero', {
  details: { level: 3 },
  abilities: { str: 4, dex: 2, con: 2, int: 1, wis: 1, cha: 3 },
});
const ogre = (system: Record<string, unknown> = {}): ActorDocument =>
  createPf2eActor('npc', 'Ogre', {
    details: { level: 3 },
    saves: { fortitude: { value: 12 }, reflex: { value: 6 }, will: { value: 6 } },
    perception: { value: 7 },
    traits: { value: ['giant', 'humanoid'], rarity: 'common' },
    ...system,
  });
const token = (actor: ActorDocument, patch: Partial<TokenDocument> = {}): TokenDocument =>
  createDocument('Token', { actorId: actor.id, name: actor.name, ...patch });

const heroToken = token(hero, { actorLink: true });
const input = (
  check: RollCheckRef,
  target: ActorDocument | null,
  patch: Partial<CheckOutcomeInput> = {},
): CheckOutcomeInput => ({
  check,
  actor: hero,
  token: heroToken,
  targetActor: target,
  targetToken: target ? token(target) : null,
  targetHasPlayerOwner: false,
  locale: 'en',
  total: 20,
  ...patch,
});
const outcome = (
  action: string,
  degree: CheckOutcomeInput['degree'],
  target: ActorDocument = ogre(),
  patch: Partial<CheckOutcomeInput> = {},
) => resolveCheckOutcome(input({ action, variant: patch.check?.variant }, target, { ...patch, check: { action, variant: patch.check?.variant }, degree }));
const conditions = (res: ReturnType<typeof resolveCheckOutcome>, who: 'self' | 'target') =>
  res?.changes.find((c) => c.who === who)?.conditions ?? {};

describe('DC of the target', () => {
  it.each([
    ['grapple', 'fortitude'],
    ['trip', 'reflex'],
    ['demoralize', 'will'],
    ['feint', 'perception'],
    ['sense-motive', 'deception'],
    ['escape', 'athletics'],
  ])('%s goes against %s', (action, statistic) => {
    const target = preparePf2eActor(ogre());
    const mod = getStatistic(target, statistic, 'en')!.mod;
    expect(resolveCheck(input({ action }, target))).toMatchObject({ dc: 10 + mod, dcHidden: true });
  });

  it('counts the conditions of the target', () => {
    const calm = resolveCheck(input({ action: 'demoralize' }, ogre()))!.dc!;
    const scared = ogre({ conditions: { frightened: 2 } });
    expect(resolveCheck(input({ action: 'demoralize' }, scared))!.dc).toBe(calm - 2);
  });

  it('shows the DC when the target belongs to a player or the world says so', () => {
    const own = input({ action: 'grapple' }, ogre(), { targetHasPlayerOwner: true });
    expect(resolveCheck(own)?.dcHidden).toBe(false);
    const shown = input({ action: 'grapple' }, ogre(), {
      getSetting: (key) => key === 'metagameShowDcs',
    });
    expect(resolveCheck(shown)?.dcHidden).toBe(false);
  });

  it('leaves actions that concern nobody else alone', () => {
    expect(resolveCheck(input({ action: 'climb' }, ogre()))).toBeNull();
    expect(resolveCheck(input({ action: 'grapple' }, null))).toBeNull();
    expect(resolveCheck(input({ action: 'grapple' }, createPf2eActor('loot', 'Chest', {})))).toBeNull();
  });

  it('changes dying after a recovery check and leaves a wound', () => {
    const roll = (dying: number, degree: CheckOutcomeInput['degree']) =>
      conditions(
        resolveCheckOutcome(
          input({ action: 'recovery-check' }, null, {
            degree,
            actor: createPf2eActor('character', 'Hero', { conditions: { dying, wounded: 1 } }),
          }),
        ),
        'self',
      );
    expect(roll(2, 'success')).toEqual({ dying: 1 });
    expect(roll(1, 'criticalFailure')).toEqual({ dying: 3 });
    expect(roll(2, 'criticalSuccess')).toEqual({ dying: null, unconscious: true, wounded: 2 });
  });

  it('stabilizes the dying only', () => {
    const check = { action: 'administer-first-aid', variant: 'stabilize' };
    const dying = createPf2eActor('character', 'Ally', { conditions: { dying: 2 } });
    expect(resolveCheck(input(check, dying))?.dc).toBe(17);
    expect(resolveCheck(input(check, ogre()))).toMatchObject({ dc: null, warning: expect.any(String) });
  });

  it('identifies creatures by their level and rarity', () => {
    const check = { action: 'recall-knowledge', statistic: 'society' };
    expect(resolveCheck(input(check, ogre()))?.dc).toBe(18);
    const rare = ogre({ traits: { value: ['humanoid'], rarity: 'rare' } });
    expect(resolveCheck(input(check, rare))?.dc).toBe(23);
    // A fitting lore is one step easier
    expect(resolveCheck(input({ ...check, statistic: 'ogre-lore' }, ogre()))?.dc).toBe(16);
  });
});

describe('Results', () => {
  it('grabs, restrains and lets go', () => {
    expect(conditions(outcome('grapple', 'success'), 'target')).toEqual({ grabbed: true });
    expect(conditions(outcome('grapple', 'criticalSuccess'), 'target')).toMatchObject({
      restrained: true,
    });
    // Somebody else's hold is not released by a failure
    const held = ogre({ conditions: { grabbed: true } });
    expect(conditions(outcome('grapple', 'failure', held), 'target')).toEqual({});
    const holds = outcome('grapple', 'success')!.changes[0]!.addItems!;
    const own = { ...held, items: [...holds] };
    const let_go = outcome('grapple', 'failure', own);
    expect(conditions(let_go, 'target')).toEqual({ grabbed: null });
    expect(let_go?.changes[0]?.removeItemIds).toEqual([holds[0]!.id]);
    // Held by two: the other one keeps the creature
    const other = {
      ...holds[0]!,
      id: 'other',
      system: { ...holds[0]!.system, context: { origin: { token: 'x', actor: 'x' } } },
    };
    const both = outcome('grapple', 'failure', { ...held, items: [...holds, other] });
    expect(conditions(both, 'target')).toEqual({});
    expect(both?.changes[0]?.removeItemIds).toEqual([holds[0]!.id]);
  });

  it('limits conditions by the turns of the one who caused them', () => {
    const [timer] = outcome('grapple', 'success')!.changes[0]!.addItems!;
    expect(timer?.system).toMatchObject({
      duration: { value: 1, unit: 'rounds', expiry: 'turn-end' },
      context: { origin: { token: heroToken.id } },
    });
    expect(timer?.flags.pf2e).toMatchObject({ timedCondition: 'grabbed' });
    const [balance] = outcome('disarm', 'criticalFailure')!.changes.find((c) => c.who === 'self')!
      .addItems!;
    expect(balance?.system.duration).toMatchObject({ value: 1, expiry: 'turn-start' });
    // Off-guard for another reason lasts as long as that reason
    const blind = createPf2eActor('character', 'Hero', { conditions: { 'off-guard': true } });
    expect(outcome('disarm', 'criticalFailure', ogre(), { actor: blind })?.changes).toEqual([]);
  });

  it('leaves what the target does after a critical failure of Grapple to the GM', () => {
    const failed = outcome('grapple', 'criticalFailure');
    expect(failed?.changes).toEqual([]);
    expect(failed?.options?.map((o) => o.id)).toEqual(['grab', 'prone']);
    const grab = outcome('grapple', 'criticalFailure', ogre(), { option: 'grab' });
    expect(conditions(grab, 'self')).toEqual({ grabbed: true });
    expect(grab?.options).toBeUndefined();
    expect(
      conditions(outcome('grapple', 'criticalFailure', ogre(), { option: 'prone' }), 'self'),
    ).toEqual({ prone: true });
    expect(outcome('grapple', 'success', ogre(), { option: 'prone' })).toBeNull();
  });

  it('raises valued conditions, but never lowers them', () => {
    expect(conditions(outcome('demoralize', 'success'), 'target')).toEqual({ frightened: 1 });
    expect(conditions(outcome('demoralize', 'criticalSuccess'), 'target')).toEqual({ frightened: 2 });
    const scared = ogre({ conditions: { frightened: 3 } });
    expect(conditions(outcome('demoralize', 'success', scared), 'target')).toEqual({});
  });

  it('respects immunities', () => {
    const golem = ogre({ attributes: { iwr: { immunities: [{ type: 'mental' }] } } });
    const res = outcome('demoralize', 'success', golem);
    expect(res?.changes).toEqual([]);
    expect(res?.lines.join()).toContain('immune');
  });

  it('trips the target, or the actor', () => {
    expect(conditions(outcome('trip', 'success'), 'target')).toEqual({ prone: true });
    expect(conditions(outcome('trip', 'criticalFailure'), 'self')).toEqual({ prone: true });
    expect(outcome('trip', 'criticalSuccess')?.rolls).toMatchObject([
      { formula: '1d6', damageType: 'bludgeoning' },
    ]);
  });

  it('makes a feinted creature off-guard against the feinting one only', () => {
    const change = outcome('feint', 'success')!.changes.find((c) => c.who === 'target')!;
    const target = { ...ogre(), items: [...(change.addItems ?? [])] };
    expect(feintEffectsAgainst(target, { token: heroToken, actor: hero })).toHaveLength(1);
    const other = createPf2eActor('character', 'Other', {});
    expect(feintEffectsAgainst(target, { token: token(other), actor: other })).toEqual([]);
    // The next melee attack uses it up, a ranged one does not
    const strike = (isMelee: boolean) => outcome('strike', 'failure', target, { isMelee });
    expect(strike(true)?.changes[0]?.removeItemIds).toEqual([target.items[0]!.id]);
    expect(strike(false)).toBeNull();
  });

  it('waits for the GM when the world does not automate results', () => {
    const res = outcome('grapple', 'success', ogre(), {
      getSetting: (key) => (key === 'automateActionResults' ? false : undefined),
    });
    expect(res?.manual).toBe(true);
  });

  it('gives the totals of one knowledge roll, and the results to the GM alone', () => {
    const roll = (target: ActorDocument | null) =>
      resolveCheckOutcome(input({ action: 'recall-knowledge' }, target, { total: 15 }))!;
    expect(roll(null).lines.length).toBeGreaterThanOrEqual(7);
    expect(roll(null).gmLines).toBeUndefined();
    const known = roll(ogre());
    expect(known.lines.join()).not.toMatch(/DC|success|failure/);
    expect(known.gmLines?.[0]).toContain('DC 18 / 20 / 23 / 28');
    expect(known.gmLines?.[1]).toMatch(/^Society: 16 \(failure \/ failure \/ failure \/ critical failure\)$/);
  });
});

describe('Effects of the compendium', () => {
  beforeAll(async () => {
    await pf2eEffectLibrary.load([slugRef('effect', 'effect-bon-mot')]);
  });

  it('heals by the chosen proficiency', () => {
    const rolls = (variant: string, degree: CheckOutcomeInput['degree']) =>
      resolveCheckOutcome({
        ...input({ action: 'treat-wounds', variant }, null),
        degree,
      })?.rolls?.map((r) => r.formula);
    expect(rolls('b10', 'success')).toEqual(['2d8 + 10']);
    expect(rolls('b13hr', 'criticalSuccess')).toEqual(['1d8', '4d10 + 13']);
    expect(rolls('b0', 'criticalFailure')).toEqual(['1d8']);
    expect(rolls('b0', 'failure')).toEqual([]);
    expect(resolveCheck(input({ action: 'treat-wounds', variant: 'b0r' }, null))?.raise).toEqual({
      success: 'criticalSuccess',
    });
  });
});

describe('Action table', () => {
  it('has both languages and no result twice', () => {
    for (const [key, def] of Object.entries(ACTION_CHECKS)) {
      const ru = outcomeNotesOf(def, 'ru');
      const en = outcomeNotesOf(def, 'en');
      expect(ru.map((n) => n.outcomes), key).toEqual(en.map((n) => n.outcomes));
      expect(ru.every((n) => /[а-яё]/i.test(n.text)), key).toBe(true);
      expect(en.some((n) => /[а-яё]/i.test(n.text)), key).toBe(false);
    }
  });

  it('counts a missing critical result as the plain one', () => {
    const notes = outcomeNotesOf(ACTION_CHECKS['tumble-through'], 'en');
    expect(notes.map((n) => n.outcomes)).toEqual([
      ['criticalSuccess', 'success'],
      ['failure', 'criticalFailure'],
    ]);
    expect(withResultNames(notes, 'en').map((n) => n.title)).toEqual(['Success', 'Failure']);
    const climb = outcomeNotesOf(ACTION_CHECKS['climb'], 'ru');
    expect(withResultNames(climb, 'ru').map((n) => n.title)).toEqual([
      'Критический успех',
      'Успех',
      'Критический провал',
    ]);
  });

  it('only an action against somebody names the target', () => {
    const concerns = (action: string): boolean => concernsTarget({ action });
    expect(['grapple', 'demoralize', 'recall-knowledge', 'treat-wounds'].every(concerns)).toBe(true);
    expect(['seek', 'climb', 'balance', 'subsist'].some(concerns)).toBe(false);
  });
});
