import { describe, expect, it } from 'vitest';
import type { GameClock } from '@delve/sdk';
import type { ActorDocument, DegreeOfSuccess, ItemDocument } from '@delve/shared';
import { resolveCheckOutcome } from '../actions/checkOutcome.js';
import { actorChangeEffects, preparePf2eActor } from '../actors/index.js';
import { freshAffliction, statusOf, trackEffects, withStatus } from '../effects/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { PF2E_COMBAT_AUTOMATION } from './liveAutomation.js';
import { afflictionSaveRoll, stageAfterSave, stageDamageRoll } from './afflictions.js';

const hit = (formula: string, damageType = 'poison', category: string | null = null) => ({
  formula,
  damageType,
  category,
});
const ROUND = { value: 1, unit: 'rounds' };
const STAGES = [
  { damage: [hit('1d6')], duration: ROUND },
  {
    damage: [hit('1d8')],
    conditions: [{ slug: 'off-guard' }, { slug: 'drained', value: 2 }],
    duration: ROUND,
  },
  {
    damage: [hit('2d6'), hit('1d4', 'cold')],
    conditions: [
      { slug: 'clumsy', value: 2 },
      { slug: 'sickened', value: 1, linked: false },
      { slug: 'drained', value: 1 },
    ],
    duration: { value: 1, unit: 'days' },
  },
];

const venom = ({
  stage = 2,
  onset = false,
  ...system
}: Record<string, unknown> = {}): ItemDocument =>
  createPf2eItem('affliction', 'Centipede Venom', {
    traits: { value: ['poison'], rarity: 'common' },
    save: { type: 'fortitude', value: 17 },
    stages: STAGES,
    status: { stage, onset },
    ...system,
  } as never);

const hero = (items: ItemDocument[] = [], system: Record<string, unknown> = {}): ActorDocument => {
  const actor = createPf2eActor('character', 'Hero', system as never);
  return { ...actor, items };
};
const VIRULENT = { traits: { value: ['poison', 'virulent'], rarity: 'common' } };

const save = (item: ItemDocument, degree: DegreeOfSuccess) =>
  resolveCheckOutcome({
    check: afflictionSaveRoll(item, 'en').check!,
    actor: hero([item]),
    token: null,
    targetActor: null,
    targetToken: null,
    locale: 'en',
    total: 10,
    degree,
  });

describe('Saving throws against an affliction', () => {
  it('are asked for by its card and by the HUD', () => {
    const item = venom();
    expect(afflictionSaveRoll(item, 'ru')).toMatchObject({
      label: 'Centipede Venom: Стойкость',
      kind: 'save',
      dc: 17,
      check: { action: 'affliction-save', statistic: 'fortitude', item: item.id },
    });
    const act = (id: string) => PF2E_TOKEN_HUD_PROVIDER.onHudAction(hero([item]), id, 'en');
    expect(act(`affliction-save:${item.id}`)).toMatchObject({
      rollRequest: { check: { action: 'affliction-save' } },
    });
    const card = act(`effect-to-chat:${item.id}`)?.chatCard;
    expect(card).toMatchObject({ title: 'Centipede Venom', subtitle: 'Stage 2' });
    const [button] = card?.actions ?? [];
    expect(button).toMatchObject({ label: 'Fortitude save', dc: 17 });
    expect(act(button!.actionId!)).toMatchObject({
      rollRequest: { check: { action: 'affliction-save' } },
    });
  });

  it.each([
    ['criticalSuccess', 0],
    ['success', 1],
    ['failure', 3],
    ['criticalFailure', 3],
  ] as const)('a %s leads from stage 2 to %i', (degree, stage) => {
    expect(stageAfterSave(venom(), degree).stage).toBe(stage);
  });

  it('take two successes in a row, or a critical one, against a virulent affliction', () => {
    const once = withStatus(venom(VIRULENT), { progress: 1 });
    expect(stageAfterSave(venom(VIRULENT), 'success')).toEqual({ stage: 2, successes: 1 });
    expect(stageAfterSave(once, 'success').stage).toBe(1);
    expect(stageAfterSave(venom(VIRULENT), 'criticalSuccess').stage).toBe(1);
    expect(stageAfterSave(once, 'failure')).toEqual({ stage: 3, successes: 0 });
    expect(save(venom(VIRULENT), 'success')?.lines).toEqual([
      'The stage stays: 2 (one more success in a row is needed)',
    ]);
  });

  it('move the affliction to another stage, repeat the last one or end it', () => {
    const item = venom();
    const moved = save(item, 'failure');
    expect(moved?.lines).toEqual(['Stage: 2 → 3']);
    const [change] = moved!.changes;
    expect(change).toMatchObject({ who: 'self', removeItemIds: [item.id] });
    expect(statusOf(change!.addItems![0]!)).toMatchObject({ stage: 3, repeats: 0, entered: null });

    expect(save(item, 'criticalSuccess')).toEqual({
      changes: [{ who: 'self', removeItemIds: [item.id] }],
      lines: ['The affliction is over: Centipede Venom'],
    });
    const again = save(venom({ stage: 3 }), 'failure');
    expect(again?.lines).toEqual(['Stage 3 repeats']);
    expect(statusOf(again!.changes[0]!.addItems![0]!)).toMatchObject({ stage: 3, repeats: 1 });
  });

  it('decide during the onset whether the affliction takes hold, and at which stage', () => {
    const item = freshAffliction(venom({ stage: 1 }));
    const waiting = {
      ...item,
      system: { ...item.system, onset: { value: 1, unit: 'minutes' }, status: { onset: true } },
    } as ItemDocument;
    expect(stageAfterSave(waiting, 'success').stage).toBe(0);
    expect(stageAfterSave(waiting, 'failure').stage).toBe(1);
    const worse = save(waiting, 'criticalFailure');
    expect(statusOf(worse!.changes[0]!.addItems![0]!)).toMatchObject({ stage: 2, onset: true });
  });

  it('hide the name of an affliction nobody has identified', () => {
    const item = venom({ unidentified: true });
    expect(afflictionSaveRoll(item, 'en').label).toBe('Unidentified Affliction: Fortitude');
    expect(save(item, 'criticalSuccess')?.lines).toEqual([
      'The affliction is over: Unidentified Affliction',
    ]);
  });
});

describe('Stages of an affliction', () => {
  const enter = (before: ActorDocument, after: ActorDocument) =>
    actorChangeEffects(before, after, (actor) => preparePf2eActor(actor), 'en');

  it('deal their damage and leave the conditions that outlast them', () => {
    const got = enter(hero(), hero([venom()]));
    expect(got?.rolls).toMatchObject([
      {
        label: 'Centipede Venom - Stage 2',
        kind: 'damage',
        damageType: 'poison',
        hitsSpeaker: true,
      },
    ]);
    expect(got?.rolls?.[0]?.formula).toContain('1d8');
    // Off-guard lasts as long as the stage and is not written down
    expect(got?.conditions).toEqual({ drained: 2 });
    expect(statusOf(got!.items![0]!).applied).toEqual({ drained: 2 });
  });

  it('lower what the affliction itself has done, not what came from elsewhere', () => {
    const worse = withStatus(venom({ stage: 3 }), { applied: { drained: 2 } });
    const before = (drained: number) => hero([venom()], { conditions: { drained } });
    const after = (drained: number, more = {}) =>
      hero([{ ...worse, id: before(0).items[0]!.id }], { conditions: { drained, ...more } });
    const at = (drained: number, more = {}) => {
      const now = after(drained, more);
      return enter({ ...now, items: [{ ...venom(), id: now.items[0]!.id }] }, now)?.conditions;
    };
    expect(at(2)).toEqual({ drained: 1, sickened: 1 });
    expect(at(3, { sickened: 2 })).toEqual({ drained: 3, sickened: 2 });
  });

  it('say nothing while nothing moves, during the onset and to the immune', () => {
    const item = venom();
    expect(enter(hero([item]), hero([withStatus(item, { progress: 1 })]))).toBeNull();
    const waiting = venom({ stage: 2, onset: true });
    waiting.system.onset = { value: 1, unit: 'hours' };
    (waiting.system.status as Record<string, unknown>).onset = true;
    expect(enter(hero(), hero([waiting]))).toBeNull();
    const iwr = { immunities: [{ type: 'drained' }], weaknesses: [], resistances: [] };
    const immune = hero([item], { attributes: { iwr } });
    expect(enter({ ...immune, items: [] }, immune)?.conditions).toBeUndefined();
  });

  it('repeat the damage of the last stage', () => {
    const item = venom({ stage: 3 });
    const got = enter(hero([item]), hero([withStatus(item, { repeats: 1 })]));
    expect(got?.rolls).toHaveLength(1);
    expect(got?.rolls?.[0]?.formula).toMatch(/2d6.*poison.*1d4.*cold/);
  });

  it('keep their conditions on the creature while they last', () => {
    const prepared = (item: ItemDocument) => {
      const { linkedConditions, rollOptions } = preparePf2eActor(hero([item])).system.derived as {
        linkedConditions: { slug: string; value: number | null; by: { en: string } }[];
        rollOptions: string[];
      };
      return { linkedConditions, rollOptions };
    };
    const second = prepared(venom());
    expect(second.linkedConditions).toEqual([
      { slug: 'off-guard', value: null, by: { ru: 'Centipede Venom', en: 'Centipede Venom' } },
    ]);
    expect(second.rollOptions).toEqual(
      expect.arrayContaining([
        'self:condition:off-guard',
        'self:affliction:centipede-venom',
        'self:affliction:centipede-venom:2',
      ]),
    );
    expect(prepared(venom({ stage: 3 })).linkedConditions).toMatchObject([
      { slug: 'clumsy', value: 2 },
    ]);
    expect(prepared(venom({ stage: 1 })).linkedConditions).toEqual([]);
    expect(prepared(venom({ expired: true })).linkedConditions).toEqual([]);
  });

  it('may have no damage, or damage that stays on the creature', () => {
    expect(stageDamageRoll(venom({ stages: [{}] }), 1, 'en')).toBeNull();
    const burning = venom({ stages: [{ damage: [hit('1d6', 'fire', 'persistent')] }] });
    const roll = stageDamageRoll(burning, 1, 'en');
    expect(roll?.formula).toContain('[fire,persistent]');
    expect(roll?.hitsSpeaker).toBeUndefined();
  });
});

describe('Time of an affliction', () => {
  const ORDER = [
    { tokenId: 'ogre', actorId: 'a-ogre', linked: true, initiative: 20 },
    { tokenId: 'hero', actorId: 'a-hero', linked: true, initiative: 15 },
    { tokenId: 'rogue', actorId: 'a-rogue', linked: true, initiative: 10 },
  ];
  const at = (round: number, turn: number): GameClock => ({
    worldTime: 600 + (round - 1) * 6,
    combat: { combatants: ORDER, turn },
  });
  const outside = (worldTime: number): GameClock => ({ worldTime, combat: null });
  const sick = (item: ItemDocument): ActorDocument => ({ ...hero([item]), id: 'a-hero' });
  const track = (item: ItemDocument, clock: GameClock, setting?: unknown) =>
    trackEffects({
      actor: sick(item),
      token: null,
      conditions: [],
      clock,
      getSetting: () => setting,
    });

  it('asks for a saving throw at the end of the turn, once per stage', () => {
    const begun = track(venom(), at(1, 0))!.items[0]!;
    expect(statusOf(begun).entered).toEqual({
      key: '2:0',
      value: 600,
      initiative: 15,
      saveDue: false,
    });
    expect(track(begun, at(1, 2))).toBeNull();
    expect(track(begun, at(2, 1))).toBeNull();
    const due = track(begun, at(2, 2))!;
    expect(due.savesDue.map((it) => it.id)).toEqual([begun.id]);
    expect(track(due.items[0]!, at(3, 2))).toBeNull();

    const { cards } = PF2E_COMBAT_AUTOMATION.trackEffects!({
      actor: sick(begun),
      token: null,
      conditions: [],
      clock: at(2, 2),
      locale: 'en',
    })!;
    expect(cards).toMatchObject([
      { title: 'Centipede Venom', subtitle: 'Stage 2: the time is up', actions: [{ dc: 17 }] },
    ]);
    // The new stage has its own time
    const next = track(withStatus(due.items[0]!, { stage: 3 }), at(2, 2))!.items[0]!;
    expect(statusOf(next).entered).toMatchObject({ key: '3:0', value: 606, saveDue: false });
    expect(track(next, outside(606 + 86_399))).toBeNull();
    expect(track(next, outside(606 + 86_400))?.savesDue).toHaveLength(1);
  });

  it('goes by the turns of the creature even if it began before the encounter', () => {
    const begun = track(venom(), outside(600))!.items[0]!;
    expect(statusOf(begun).entered).toMatchObject({ value: 600, initiative: null });
    expect(track(begun, at(2, 1))).toBeNull();
    expect(track(begun, at(2, 2))!.savesDue).toHaveLength(1);
  });

  it('waits for the onset and counts the longest time from the first stage', () => {
    const item = venom({
      stage: 1,
      duration: { value: 2, unit: 'days', expiry: null },
      stages: [{ duration: { value: 5, unit: 'days' } }],
    });
    item.system.onset = { value: 1, unit: 'hours' };
    item.system.status = { onset: true, stage: 1 };
    const waiting = track(item, outside(0))!.items[0]!;
    expect(statusOf(waiting)).toMatchObject({ onset: true, entered: { key: 'onset' } });
    expect(track(waiting, outside(3_599))).toBeNull();
    const hurts = track(waiting, outside(3_600))!.items[0]!;
    expect(statusOf(hurts)).toMatchObject({ onset: false, entered: { key: '1:0', value: 3_600 } });

    const end = 3_600 + 2 * 86_400;
    expect(track(hurts, outside(end - 1))).toBeNull();
    expect(track(hurts, outside(end))?.removeItemIds).toEqual([item.id]);
    // The world keeps effects that have run out
    expect(track(hurts, outside(end), false)?.items[0]?.system.expired).toBe(true);
  });

  it('measures a stage without a limit by nothing', () => {
    const begun = track(venom({ stage: 1, stages: [{}] }), outside(0))!.items[0]!;
    expect(track(begun, outside(1e9))).toBeNull();
  });
});
