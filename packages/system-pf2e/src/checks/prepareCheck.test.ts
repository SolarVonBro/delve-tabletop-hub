import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import {
  createDocument,
  type ActorDocument,
  type RollCheckRef,
  type RollEdits,
  type TokenDocument,
} from '@delve/shared';
import type { CheckPrepareInput, PreparedCheck } from '@delve/sdk';
import {
  livePreparation,
  preparePf2eActor,
  setLivePreparation,
  UNARMED_STRIKE_ID,
} from '../actors/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { prepareCheck } from './prepareCheck.js';
import { stackModifiers } from './stacking.js';

type Rule = Record<string, unknown>;

const effect = (name: string, ...rules: Rule[]) =>
  createPf2eItem('effect', name, { slug: name.toLowerCase().replace(/\W+/g, '-'), rules });

const withItems = (actor: ActorDocument, ...items: ActorDocument['items']): ActorDocument => ({
  ...actor,
  items: [...actor.items, ...items],
});

const sword = createPf2eItem('weapon', 'Sword', {
  category: 'martial',
  group: 'sword',
  carryType: 'held',
  damage: { dice: 1, die: 'd8', damageType: 'slashing' },
});
const bow = createPf2eItem('weapon', 'Bow', {
  category: 'martial',
  group: 'bow',
  range: 60,
  carryType: 'held',
  damage: { dice: 1, die: 'd6', damageType: 'piercing' },
});
const hero = withItems(
  createPf2eActor('character', 'Hero', {
    details: { level: 3 },
    abilities: { str: 4, dex: 2, con: 2, int: 1, wis: 1, cha: 3 },
  }),
  sword,
  bow,
);
const ogre = (level = 3): ActorDocument =>
  createPf2eActor('npc', 'Ogre', {
    details: { level },
    attributes: {
      ac: 19,
      hp: { value: 50, max: 50 },
      saves: { fortitude: 12, reflex: 6, will: 6 },
    },
    traits: { value: ['giant', 'humanoid'], rarity: 'common' },
  });

const place = (
  actor: ActorDocument,
  x: number,
  side: TokenDocument['disposition'],
): TokenDocument =>
  createDocument('Token', {
    actorId: actor.id,
    name: actor.name,
    actorLink: true,
    disposition: side,
    x,
    y: 0,
    width: 1,
    height: 1,
  });

interface Setup {
  readonly self?: ActorDocument;
  readonly target?: ActorDocument | null;
  /** Squares between the two. */
  readonly squares?: number;
  readonly ally?: boolean;
  readonly edits?: RollEdits;
  readonly settings?: Record<string, unknown>;
}

function inputOf(
  check: RollCheckRef,
  setup: Setup,
  more: Partial<CheckPrepareInput>,
): CheckPrepareInput {
  const { self = hero, target = ogre(), squares = 1, ally, edits, settings = {} } = setup;
  const own = place(self, 0, 'friendly');
  const theirs = target && place(target, squares * 100, 'hostile');
  const friend = createPf2eActor('character', 'Friend');
  const friendToken = place(friend, (squares + 1) * 100, 'friendly');
  const actors = new Map([
    [own.id, preparePf2eActor(self, livePreparation())],
    [friendToken.id, preparePf2eActor(friend)],
    ...(target && theirs
      ? [[theirs.id, preparePf2eActor(target, livePreparation())] as const]
      : []),
  ]);
  return {
    check,
    edits,
    self: { token: own, actor: actors.get(own.id)!, source: self },
    target: {
      token: theirs,
      actor: theirs ? actors.get(theirs.id)! : null,
      source: target,
    },
    scene: {
      tokens: [own, ...(theirs ? [theirs] : []), ...(ally ? [friendToken] : [])],
      gridSize: 100,
      gridDistance: 5,
      actorOf: (token) => actors.get(token.id) ?? null,
    },
    locale: 'en',
    getSetting: (key) => settings[key],
    ...more,
  };
}

function prepare(
  check: RollCheckRef,
  setup: Setup = {},
  more: Partial<CheckPrepareInput> = {},
): PreparedCheck {
  const done = prepareCheck(inputOf(check, setup, more));
  if (!done || 'pending' in done) throw new Error('not prepared');
  return done;
}

const strike = (patch: Partial<RollCheckRef> = {}): RollCheckRef => ({
  action: 'strike',
  item: sword.id,
  ...patch,
});
const bySlug = (check: PreparedCheck, slug: string) => check.modifiers.find((m) => m.slug === slug);

beforeEach(() => pf2eEffectLibrary.setSource(null));

describe('a strike', () => {
  it('goes against the AC of the target and hides it from the players', () => {
    const check = prepare(strike());
    expect(check).toMatchObject({
      dc: 19,
      dcHidden: true,
      flanking: false,
      dcInfo: { label: 'AC' },
    });
    expect(check.traits).toEqual(['attack']);
    expect(prepare(strike(), {}, { targetHasPlayerOwner: true }).dcHidden).toBe(false);
    expect(prepare(strike(), { target: null }).dc).toBeUndefined();
  });

  it('keeps an explicitly GM-only text link DC hidden even when its source is player-owned', () => {
    const hidden = prepare(
      { action: 'will', statistic: 'will' },
      {},
      {
        targetHasPlayerOwner: true,
        link: {
          params: { type: 'will', dc: '37', showdc: 'gm' },
          actor: hero,
          token: null,
          item: null,
          hasPlayerOwner: true,
        },
      },
    );
    expect(hidden).toMatchObject({ dc: 37, dcHidden: true });
    const publicCheck = prepare(
      { action: 'will', statistic: 'will' },
      {},
      {
        targetHasPlayerOwner: true,
        link: {
          params: { type: 'will', dc: '15', showdc: 'all' },
          actor: hero,
          token: null,
          item: null,
          hasPlayerOwner: true,
        },
      },
    );
    expect(publicCheck).toMatchObject({ dc: 15, dcHidden: false });
  });

  it('counts rules about the target, its traits and the distance', () => {
    const self = withItems(
      hero,
      effect(
        'Giant Bane',
        {
          key: 'FlatModifier',
          selector: 'strike-attack-roll',
          type: 'status',
          value: 2,
          predicate: ['target:trait:giant'],
        },
        {
          key: 'FlatModifier',
          selector: 'strike-attack-roll',
          type: 'circumstance',
          value: 1,
          predicate: ['target:enemy', { lte: ['target:distance', 5] }],
        },
      ),
    );
    const plain = prepare(strike()).total;
    expect(prepare(strike(), { self }).total).toBe(plain + 3);
    expect(prepare(strike(), { self, squares: 4 }).total).toBe(plain + 2);
    expect(prepare(strike(), { self, target: null }).total).toBe(plain);
  });

  it('counts rules of the target about its attacker', () => {
    const target = withItems(
      ogre(),
      effect('Wary', {
        key: 'FlatModifier',
        selector: 'ac',
        type: 'circumstance',
        value: 1,
        predicate: ['origin:type:character'],
      }),
    );
    expect(prepare(strike(), { target }).dc).toBe(20);
  });

  it('finds a flanked target off-guard and says so', () => {
    const check = prepare(strike(), { ally: true });
    expect(check).toMatchObject({
      dc: 17,
      flanking: true,
      dcInfo: {
        label: 'AC',
        preadjusted: 19,
        circumstances: [{ label: 'Off-Guard (Flanked)', value: -2 }],
      },
    });
    // A bow does not flank
    expect(prepare(strike({ item: bow.id }), { ally: true })).toMatchObject({
      dc: 19,
      flanking: false,
    });
  });

  it('takes -2 for every range increment after the first, but not more than -12', () => {
    const penalty = (squares: number) =>
      bySlug(prepare(strike({ item: bow.id }), { squares }), 'range-penalty')?.modifier;
    expect(penalty(12)).toBeUndefined();
    expect(penalty(13)).toBe(-2);
    expect(penalty(100)).toBe(-12);
  });

  it('takes the least multiple attack penalty', () => {
    const map = (step: 1 | 2, self = hero) =>
      bySlug(prepare(strike({ map: step }), { self }), 'multiple-attack-penalty')?.modifier;
    expect([map(1), map(2)]).toEqual([-5, -10]);
    const flurry = withItems(
      hero,
      effect('Flurry', { key: 'MultipleAttackPenalty', selector: 'attack', value: -3 }),
    );
    expect([map(1, flurry), map(2, flurry)]).toEqual([-3, -6]);
    expect(prepare(strike()).modifiers.some((m) => m.slug === 'multiple-attack-penalty')).toBe(
      false,
    );
  });

  it('gives the target an effect for the time of the roll', () => {
    const self = withItems(
      hero,
      effect('Surprise Attack', {
        key: 'EphemeralEffect',
        selectors: ['strike-attack-roll'],
        affects: 'target',
        uuid: 'Compendium.pf2e.conditionitems.Item.Off-Guard',
      }),
    );
    expect(prepare(strike(), { self })).toMatchObject({ dc: 17, flanking: false });
  });

  it('surprises a slower target, but only in the first round and out of hiding', () => {
    const target = ogre();
    const rank = 'participant:initiative:rank';
    const self = withItems(
      hero,
      effect('Surprise Attack', {
        key: 'EphemeralEffect',
        predicate: [
          'encounter:round:1',
          { lt: [`self:${rank}`, `target:${rank}`] },
          {
            or: [
              'self:participant:initiative:stat:deception',
              'self:participant:initiative:stat:stealth',
            ],
          },
        ],
        selectors: ['strike-attack-roll'],
        uuid: 'Compendium.pf2e.conditionitems.Item.Off-Guard',
      }),
    );
    const dcIn = (round: number, theirs: number, statistic = 'stealth'): unknown => {
      const fighter = (actor: ActorDocument, initiative: number, stat: string) => ({
        ...{ tokenId: null, actorId: actor.id, linked: true, initiative, statistic: stat },
      });
      setLivePreparation(() => ({
        encounter: {
          round,
          turn: 0,
          combatants: [fighter(self, 18, statistic), fighter(target, theirs, 'perception')],
        },
      }));
      return prepare(strike(), { self, target }).dc;
    };
    expect(dcIn(1, 12)).toBe(17);
    expect(dcIn(2, 12)).toBe(19);
    expect(dcIn(1, 20)).toBe(19);
    expect(dcIn(1, 12, 'perception')).toBe(19);
    setLivePreparation(() => ({}));
  });

  it('uses the penalties of the spell attack of an NPC too', () => {
    const caster = (conditions = {}): ActorDocument =>
      createPf2eActor('npc', 'Mage', {
        attributes: { ac: 15, hp: { value: 20, max: 20 }, spellAttack: 11, spellDC: 19 },
        conditions,
      });
    const cast = (self: ActorDocument) =>
      prepare({ action: 'spell-attack', item: 'none' }, { self });
    expect(cast(caster())).toMatchObject({ total: 11, dc: 19, traits: ['attack'] });
    expect(cast(caster({ frightened: 2 })).total).toBe(9);
  });
});

describe('modifiers in the dialog', () => {
  const self = withItems(
    hero,
    effect(
      'Aid',
      { key: 'FlatModifier', selector: 'athletics', type: 'circumstance', value: 2, slug: 'aid' },
      { key: 'FlatModifier', selector: 'athletics', type: 'circumstance', value: 1, slug: 'tools' },
      {
        key: 'FlatModifier',
        selector: 'athletics',
        type: 'status',
        value: 3,
        slug: 'on-ice',
        predicate: ['terrain:ice'],
      },
      {
        key: 'FlatModifier',
        selector: 'athletics',
        type: 'status',
        value: 5,
        slug: 'secret-one',
        predicate: ['never'],
        hideIfDisabled: true,
      },
    ),
  );
  const check: RollCheckRef = { action: 'statistic', statistic: 'athletics' };
  const setup = (edits?: RollEdits): Setup => ({ self, target: null, edits });

  it('are offered with the reason why they do not count', () => {
    const { modifiers } = prepare(check, setup());
    const row = (slug: string) => modifiers.find((m) => m.slug === slug);
    expect(row('aid')).toMatchObject({ enabled: true, ignored: false });
    expect(row('tools')).toMatchObject({ enabled: false, ignored: false });
    expect(row('on-ice')).toMatchObject({ enabled: false, ignored: true });
    expect(row('on-ice')?.hidden).toBeUndefined();
    expect(row('secret-one')?.hidden).toBe(true);
  });

  it('can be switched and added, and the stacking is counted again', () => {
    const plain = prepare(check, setup());
    expect(prepare(check, setup({ off: ['aid'] })).total).toBe(plain.total - 1);
    expect(prepare(check, setup({ on: ['on-ice'] })).total).toBe(plain.total + 3);
    const added = prepare(
      check,
      setup({ added: [{ label: 'Rope', value: 4, type: 'circumstance' }] }),
    );
    expect(added.total).toBe(plain.total + 2);
    expect(bySlug(added, 'aid')?.enabled).toBe(false);
    // The dialog counts the same way without the host
    const rows = stackModifiers(
      plain.modifiers.map((m) => (m.slug === 'aid' ? { ...m, ignored: true } : m)),
    );
    expect(rows.find((m) => m.slug === 'tools')?.enabled).toBe(true);
  });
});

describe('fortune, misfortune and substitutions', () => {
  const twice = (keep: 'higher' | 'lower'): Rule => ({
    key: 'RollTwice',
    selector: 'athletics',
    keep,
  });
  const assurance: Rule = {
    key: 'SubstituteRoll',
    selector: 'athletics',
    slug: 'assurance',
    label: 'Assurance',
    value: 10,
  };
  const check: RollCheckRef = { action: 'statistic', statistic: 'athletics' };
  const rolled = (rules: Rule[], edits?: RollEdits, reroll = false) =>
    prepare(
      check,
      { self: withItems(hero, effect('Luck', ...rules)), target: null, edits },
      { reroll },
    );

  it('roll twice once and never on a reroll', () => {
    const { total } = rolled([]);
    expect(rolled([twice('higher')])).toMatchObject({
      formula: `2d20kh1 + ${total}`,
      tags: ['Fortune'],
    });
    expect(rolled([twice('lower')]).formula).toBe(`2d20kl1 + ${total}`);
    expect(rolled([twice('higher'), twice('lower')]).formula).toBe(`1d20 + ${total}`);
    expect(rolled([twice('higher')], undefined, true).formula).toBe(`1d20 + ${total}`);
    expect(rolled([twice('higher')], { rollTwice: 'normal' }).formula).toBe(`1d20 + ${total}`);
  });

  it('put a number in the place of the die when the roller wants it', () => {
    const { total } = rolled([]);
    expect(rolled([assurance])).toMatchObject({
      formula: `1d20 + ${total}`,
      substitutions: [{ slug: 'assurance', value: 10, selected: false, required: false }],
    });
    expect(rolled([assurance], { substitution: 'assurance' })).toMatchObject({
      formula: `10 + ${total}`,
      tags: ['Fortune (Assurance)'],
    });
    expect(rolled([{ ...assurance, required: true }], { substitution: null }).formula).toBe(
      `10 + ${total}`,
    );
    // Fortune and misfortune cancel each other
    expect(rolled([assurance, twice('lower')], { substitution: 'assurance' })).toMatchObject({
      formula: `1d20 + ${total}`,
      tags: ['Fortune', 'Misfortune'],
    });
  });

  it('end the effect that gave them', () => {
    const spent = (check2: PreparedCheck) =>
      check2.settle({ total: 20, natural: 10 }).spentItems?.length;
    expect(spent(rolled([twice('higher')]))).toBe(1);
    expect(spent(rolled([twice('higher')], { rollTwice: 'normal' }))).toBe(0);
    expect(spent(rolled([{ ...assurance, removeAfterRoll: 'if-enabled' }]))).toBe(0);
    expect(
      spent(
        rolled([{ ...assurance, removeAfterRoll: 'if-enabled' }], { substitution: 'assurance' }),
      ),
    ).toBe(1);
    expect(spent(rolled([twice('higher')], undefined, true))).toBe(0);
  });
});

describe('the result', () => {
  const settle = (check: PreparedCheck, total: number, natural = 10) =>
    check.settle({ total, natural });

  it('is changed by one rule only, and names it', () => {
    const better = (label: string, adjustment: Rule): Rule => ({
      key: 'AdjustDegreeOfSuccess',
      selector: 'strike-attack-roll',
      label,
      adjustment,
    });
    const self = withItems(
      hero,
      effect(
        'Steady',
        better('Steady Hand', { failure: 'one-degree-better' }),
        better('Sure Hand', { success: 'one-degree-better' }),
      ),
    );
    const check = prepare(strike(), { self });
    expect(settle(check, 15)).toMatchObject({
      degree: 'success',
      unadjusted: 'failure',
      adjustedBy: 'Steady Hand',
    });
    expect(settle(check, 20)).toMatchObject({ degree: 'criticalSuccess', unadjusted: 'success' });
    expect(settle(check, 5)).toMatchObject({ degree: 'criticalFailure' });
    expect(settle(check, 5).adjustedBy).toBeUndefined();
    expect(settle(check, 19, 1)).toMatchObject({ unadjusted: 'failure' });
  });

  it('of an incapacitating effect is better for creatures above its level', () => {
    const save = (rank: number) =>
      prepare(
        {
          action: 'statistic',
          statistic: 'will',
          card: { messageId: 'm', actionId: `card:save:will:${rank}` },
        },
        { self: hero, target: ogre() },
        { dc: 20, traits: ['incapacitation', 'mental'] },
      );
    expect(settle(save(1), 12)).toMatchObject({
      degree: 'success',
      unadjusted: 'failure',
      adjustedBy: 'Incapacitation',
    });
    expect(settle(save(2), 12)).toMatchObject({ degree: 'failure' });
  });

  it('comes with the notes of that result', () => {
    const note = (text: string, more: Rule = {}): Rule => ({
      key: 'Note',
      selector: 'strike-attack-roll',
      text,
      ...more,
    });
    const self = withItems(
      hero,
      effect(
        'Notes',
        note('Always'),
        note('On a hit', { outcome: ['success'], title: 'Hit' }),
        note('Only on 20', { predicate: ['check:total:natural:20'] }),
        note('For the GM', { visibility: 'gm' }),
      ),
    );
    const texts = (setup: Setup, natural: number) =>
      settle(prepare(strike(), { self, ...setup }), 20, natural).notes?.map((n) => n.text);
    expect(texts({}, 10)).toEqual(['Always', 'On a hit', 'For the GM']);
    expect(texts({}, 20)).toEqual(['Always', 'Only on 20', 'For the GM']);
    // Without a DC, or when the world hides results, every note is shown
    expect(texts({ target: null }, 10)).toContain('On a hit');
    expect(texts({ settings: { metagameShowResults: false } }, 20)).toContain('On a hit');
  });

  it('has flat checks only when the world makes them automatic', () => {
    const self = { ...hero, system: { ...hero.system, conditions: { dazzled: true } } };
    expect(settle(prepare(strike(), { self }), 20).flatChecks).toBeUndefined();
    const on = prepare(strike(), { self, settings: { automaticFlatChecks: true } });
    expect(settle(on, 20).flatChecks).toMatchObject([{ dc: 5 }]);
  });
});

it('leaves a roll it does not know to the caller', () => {
  expect(prepareCheck(inputOf({ action: 'strike', item: 'gone' }, {}, {}))).toBeNull();
  expect(prepareCheck(inputOf({ action: 'craft' }, {}, {}))).toBeNull();
  expect(prepare({ action: 'strike', item: UNARMED_STRIKE_ID }).itemTraits).toContain('agile');
});

it('prepares both creatures fast enough for a click', () => {
  const started = performance.now();
  for (let i = 0; i < 20; i++) prepare(strike(), { ally: true });
  expect((performance.now() - started) / 20).toBeLessThan(60);
});

describe('a familiar', () => {
  it('has every skill of its master and attacks with its level alone', () => {
    const master = createPf2eActor('character', 'Master', {
      details: { level: 5 },
      abilities: { str: 0, dex: 0, con: 0, int: 4, wis: 0, cha: 0 },
    });
    const owl = createPf2eActor('familiar', 'Owl', { master: { id: master.id, ability: 'int' } });
    setLivePreparation(() => ({ worldActors: [master] }));
    onTestFinished(() => setLivePreparation(() => ({})));
    const actor = preparePf2eActor(owl, { worldActors: [master] });
    const roll = (statistic: string) => {
      const input = inputOf({ action: 'statistic', statistic }, { self: owl, target: null }, {});
      const done = prepareCheck({ ...input, self: { ...input.self, actor } });
      if (!done || 'pending' in done) throw new Error('not prepared');
      return done;
    };
    expect(roll('acrobatics').modifiers.reduce((sum, m) => sum + m.modifier, 0)).toBe(9);
    expect(roll('attack-roll').modifiers.reduce((sum, m) => sum + m.modifier, 0)).toBe(5);
  });
});
