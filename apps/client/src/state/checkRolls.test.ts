import { describe, expect, it, vi } from 'vitest';
import {
  buildStructuredRollRecord,
  createDocument,
  DiceEngine,
  SequenceRandomSource,
  type RollEdits,
} from '@delve/shared';
import type { CheckPrepareInput,
  DamagePrepareInput,
  PreparedDamage, PreparedCheck, SheetRollRequest } from '@delve/sdk';
import type { CheckWorld } from './checkOutcomes';
import {
  cardOfRequest,
  isCheckFormula,
  plainPlan,
  planRoll,
  previewForPlayer,
  requestOfCard,
  type Eventually,
} from './checkRolls';

const row = (slug: string, modifier: number, more = {}) => ({
  slug,
  label: slug,
  type: 'untyped',
  modifier,
  enabled: true,
  ignored: false,
  ...more,
});

function makeWorld(
  prepare: (input: CheckPrepareInput) => unknown,
  settings: Record<string, unknown> = {},
  prepareDamage: (input: DamagePrepareInput) => unknown = () => null,
) {
  const hero = createDocument('Actor', { name: 'Hero', type: 'character' });
  const ogre = createDocument('Actor', { name: 'Ogre', type: 'npc' });
  const heroToken = createDocument('Token', { name: 'Hero', actorId: hero.id });
  const ogreToken = createDocument('Token', { name: 'Ogre', actorId: ogre.id });
  const tokens = [heroToken, ogreToken];
  const card = createDocument('ChatMessage', {
    author: 'gm',
    speaker: { scene: null, actor: ogre.id, token: ogreToken.id, alias: 'Ogre' },
    rolls: [{ cardOnly: true, actions: [{ label: 'Will', actionId: 'card:save:will', dc: 21, dcHidden: true }] }],
  });
  const actorOf = (id: string | null) => [hero, ogre].find((a) => a.id === id) ?? null;
  const prepareCheck = vi.fn(prepare);
  const damage = vi.fn(prepareDamage);
  const world = {
    automation: () => ({ prepareCheck, prepareDamage: damage }),
    token: (id: string) => tokens.find((tok) => tok.id === id) ?? null,
    sceneOf: () => ({ tokens, gridSize: 100, gridDistance: 5 }),
    actorOfToken: (tok: { actorId: string | null }) => actorOf(tok.actorId),
    sourceOfToken: (tok: { actorId: string | null }) => actorOf(tok.actorId),
    actor: actorOf,
    source: actorOf,
    message: (id: string) => (id === card.id ? card : null),
    hasPlayerOwner: (actor: { id: string }) => actor.id === hero.id,
    setting: (key: string) => settings[key],
    locale: () => 'en',
  } as unknown as CheckWorld;
  return {
    world,
    prepareCheck,
    prepareDamage: damage,
    card,
    ogreToken,
    hero: { token: heroToken, actor: hero },
    ogre: { token: ogreToken, actor: ogre },
  };
}

const prepared = (more: Partial<PreparedCheck> = {}): PreparedCheck => ({
  formula: '1d20 + 9',
  total: 9,
  modifiers: [row('str', 4), row('prof', 5), row('covered', 1, { enabled: false }), row('secret', 9, { enabled: false, ignored: true, hidden: true })],
  substitutions: [],
  rollTwice: 'normal',
  traits: ['attack'],
  itemTraits: ['agile'],
  tags: ['Fortune'],
  flanking: true,
  aimed: true,
  dc: 17,
  dcHidden: true,
  settle: ({ total }) => ({ degree: total >= 17 ? 'success' : 'failure' }),
  ...more,
});
const strike: SheetRollRequest = {
  label: 'Sword',
  formula: '1d20 + 1',
  kind: 'attack',
  check: { action: 'strike', item: 'w1' },
};
const now = <T>(value: Eventually<T>): T => {
  if (value instanceof Promise) throw new Error('nothing to wait for');
  return value;
};

it('tells a check from other dice', () => {
  const formulas = ['1d20 + 7', 'd20', '2d20kh1 - 1', '2d6 + 3', '1d200'];
  expect(formulas.map(isCheckFormula)).toEqual([true, true, true, false, false]);
});

describe('a roll the system knows', () => {
  it('is prepared by the system and reads like a card', () => {
    const { world, hero, ogreToken, prepareCheck } = makeWorld(() => prepared());
    const edits: RollEdits = { off: ['x'] };
    const { request } = now(planRoll(world, strike, hero, ogreToken, edits));
    expect(prepareCheck.mock.calls[0]![0]).toMatchObject({ edits, reroll: undefined, targetHasPlayerOwner: false });
    expect(prepareCheck.mock.calls[0]![0].scene?.tokens).toHaveLength(2);
    expect(request).toMatchObject({
      formula: '1d20 + 9',
      dc: 17,
      dcHidden: true,
      targetName: 'Ogre',
      targetTokenId: ogreToken.id,
      itemTraits: ['agile'],
      tags: ['Fortune'],
      flanking: true,
      breakdownHidden: false,
      resultHidden: false,
    });
    expect(request.modifiers?.map((m) => [m.slug, m.enabled, m.suppressed])).toEqual([
      ['str', true, false],
      ['prof', true, false],
      ['covered', true, true],
      ['secret', false, false],
    ]);
    const dice = new DiceEngine(new SequenceRandomSource([8]));
    const record = buildStructuredRollRecord(dice.roll(request.formula), cardOfRequest(request));
    expect(record).toMatchObject({ total: 17, degreeOfSuccess: 'success', edits });
    expect(JSON.stringify(record)).not.toContain('settle');
  });

  it('keeps the numbers of creatures of the GM to the GM', () => {
    const { world, ogre } = makeWorld(() => prepared());
    expect(now(planRoll(world, strike, ogre, null)).request.breakdownHidden).toBe(true);
    const open = makeWorld(() => prepared(), { metagameShowBreakdowns: true, metagameShowResults: false });
    expect(now(planRoll(open.world, strike, open.ogre, null)).request).toMatchObject({
      breakdownHidden: false,
      resultHidden: true,
    });
    const preview = now(previewForPlayer(world, strike, ogre, null, undefined));
    expect(preview).toMatchObject({ total: 9 });
    expect(JSON.stringify(preview)).not.toMatch(/"dc|aimed|tags/);
  });

  it('answers a card: against its creature and with its DC', () => {
    const { world, hero, card, ogre, prepareCheck } = makeWorld(() => prepared({ aimed: false }));
    const save: SheetRollRequest = {
      ...strike,
      kind: 'save',
      check: { action: 'card', statistic: 'will', card: { messageId: card.id, actionId: 'card:save:will' } },
    };
    const { request } = now(planRoll(world, save, hero, null));
    const input = prepareCheck.mock.calls[0]![0];
    expect([input.dc, input.dcHidden, input.target.actor?.id]).toEqual([21, true, ogre.actor.id]);
    expect(request.targetName).toBe('Ogre');
  });

  it('waits once for the effects of the compendium', async () => {
    let loaded = false;
    const pending = Promise.resolve().then(() => void (loaded = true));
    const { world, hero } = makeWorld(() => (loaded ? prepared() : { pending }));
    expect((await planRoll(world, strike, hero, null)).request.formula).toBe('1d20 + 9');
    const never = makeWorld(() => ({ pending: Promise.resolve() }));
    expect((await planRoll(never.world, strike, never.hero, null)).request.formula).toBe('1d20 + 1');
  });

});

describe('damage the system knows', () => {
  const request: SheetRollRequest = {
    label: 'Damage Roll: Sword',
    formula: '1d8[slashing]',
    kind: 'damage',
    damageRef: { source: 'strike', item: 'w1', outcome: 'criticalSuccess' },
  };
  const damage = (more: Partial<PreparedDamage> = {}): PreparedDamage => ({
    name: 'Sword',
    critical: true,
    base: '(1d8 + 4)[slashing]',
    formula: '{(2 * (1d8 + 4))[slashing],1d6[fire]}',
    dice: [],
    modifiers: [],
    traits: ['attack'],
    itemTraits: ['magical'],
    breakdown: ['Flaming +1d6'],
    tags: ['Critical'],
    notes: [{ text: 'Burns' }],
    bypass: { immunity: ['fire'] },
    outcome: 'criticalSuccess',
    aimed: true,
    ...more,
  });

  it('is counted by the system against the target of the attack', () => {
    const { world, hero, ogreToken, prepareDamage, prepareCheck } = makeWorld(() => null, {}, () => damage());
    const edits: RollEdits = { off: ['die:sneak'] };
    const plan = now(planRoll(world, request, hero, ogreToken, edits));
    expect(prepareCheck).not.toHaveBeenCalled();
    expect(prepareDamage.mock.calls[0]![0]).toMatchObject({ damage: request.damageRef, edits });
    expect(prepareDamage.mock.calls[0]![0].target.token?.id).toBe(ogreToken.id);
    expect(plan.damage?.critical).toBe(true);
    expect(plan.request).toMatchObject({
      formula: '{(2 * (1d8 + 4))[slashing],1d6[fire]}',
      targetTokenId: ogreToken.id,
      degreeOfSuccess: 'criticalSuccess',
      damageBreakdown: ['Flaming +1d6'],
      damageBypass: { immunity: ['fire'] },
      breakdownHidden: false,
    });
    const card = cardOfRequest(plan.request);
    expect(card).toMatchObject({ damageRef: request.damageRef, damageBreakdown: ['Flaming +1d6'], edits });
    const away = makeWorld(() => null, {}, () => damage({ aimed: false }));
    expect(now(planRoll(away.world, request, away.hero, away.ogreToken)).request.targetTokenId).toBeUndefined();
  });

  it('takes the item from the card when the speaker has used it up, but never from the card of another', () => {
    const { world, hero, ogre, prepareDamage, card } = makeWorld(() => null, {}, () => damage());
    const spell = createDocument('Item', { name: 'Fear', type: 'spell' }, { id: 'scroll-spell' });
    card.flags = { delve: { itemId: spell.id, item: spell } };
    const cast = {
      ...request,
      damageRef: { source: 'spell' as const, item: spell.id, message: card.id },
    };
    now(planRoll(world, cast, ogre, null));
    expect(prepareDamage.mock.calls[0]![0].item).toEqual(spell);
    now(planRoll(world, cast, hero, null));
    expect(prepareDamage.mock.calls[1]![0].item).toBeNull();
  });

  it('shows the player the dialog without what only the host knows', () => {
    const { world, hero, ogreToken } = makeWorld(() => null, {}, () => damage());
    const preview = now(previewForPlayer(world, request, hero, ogreToken, undefined));
    expect(preview).toMatchObject({ critical: true, base: '(1d8 + 4)[slashing]' });
    expect(JSON.stringify(preview)).not.toMatch(/bypass|outcome|aimed|Burns|breakdown/);
  });

  it('stays what the card says when the weapon is gone', () => {
    const { world, ogre } = makeWorld(() => null);
    const plan = now(planRoll(world, request, ogre, null));
    expect(plan.damage).toBeUndefined();
    expect(plan.request).toMatchObject({ formula: '1d8[slashing]', breakdownHidden: true });
  });
});

describe('a roll that carries its own numbers', () => {
  const request: SheetRollRequest = {
    label: 'Quick',
    formula: '1d20 + 8',
    kind: 'skill',
    modifiers: [
      { slug: 'a', label: 'A', type: 'item', modifier: 2, enabled: true },
      { slug: 'b', label: 'B', type: 'item', modifier: 1, enabled: false },
    ],
  };
  const plan = (edits?: RollEdits) => plainPlan({ automation: () => null }, request, edits).request.formula;

  it('changes by what the dialog switched, and keeps what no modifier explains', () => {
    expect(plan()).toBe('1d20 + 8');
    expect(plan({ off: ['a'] })).toBe('1d20 + 6');
    expect(plan({ on: ['b'] })).toBe('1d20 + 9');
    expect(plan({ added: [{ label: 'x', value: -10, type: 'untyped' }] })).toBe('1d20 - 2');
    expect(plan({ rollTwice: 'fortune' })).toBe('2d20kh1 + 8');
  });

  it('survives the way to the host', () => {
    const back = requestOfCard(cardOfRequest(request), request.formula);
    expect(back.modifiers?.map((m) => m.modifier)).toEqual([2, 1]);
    expect(plainPlan({ automation: () => null }, back).request.formula).toBe('1d20 + 8');
  });
});
