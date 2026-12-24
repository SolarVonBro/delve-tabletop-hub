import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDocument,
  type ActorDocument,
  type RollDamageRef,
  type RollEdits,
  type TokenDocument,
} from '@delve/shared';
import type { DamagePrepareInput, PreparedDamage } from '@delve/sdk';
import { preparePf2eActor } from '../actors/index.js';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { pf2eEffectLibrary, slugRef } from '../effects/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { describeDamage } from '../damage/describe.js';
import { prepareDamage } from './prepareDamage.js';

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
  runes: { potency: 1, striking: '', property: ['flaming', 'ghostTouch'] },
});
const bow = createPf2eItem('weapon', 'Bow', {
  category: 'martial',
  group: 'bow',
  range: 60,
  carryType: 'held',
  damage: { dice: 1, die: 'd6', damageType: 'piercing' },
  traits: { value: ['deadly-d10'], rarity: 'common' },
});
const entry = createPf2eItem('spellcastingEntry', 'Arcane', {
  tradition: 'arcane',
  attribute: 'int',
  preparedType: 'prepared',
});
const spell = (name: string, system: Rule) =>
  createPf2eItem('spell', name, { rank: 1, entryId: entry.id, ...system });
const fireball = spell('Fireball', {
  rank: 3,
  range: '500 feet',
  defenseSave: 'reflex',
  basicSave: true,
  area: { type: 'burst', value: 20 },
  damage: { a: { formula: '6d6', type: 'fire' } },
  heightening: { type: 'interval', interval: 1, damage: { a: '2d6' } },
});
const ray = spell('Ray', {
  traits: { value: ['attack', 'cold'], rarity: 'common' },
  range: '60 feet',
  damage: {
    a: { formula: '2d4', type: 'cold', applyMod: true },
    b: { formula: '1d4', type: 'bleed', category: 'persistent' },
  },
});
const hero = withItems(
  createPf2eActor('character', 'Hero', {
    details: { level: 5 },
    abilities: { str: 4, dex: 2, con: 3, int: 3, wis: 1, cha: 0 },
  }),
  sword,
  bow,
  entry,
  fireball,
  ray,
);
const ogre = (...traits: string[]): ActorDocument =>
  createPf2eActor('npc', 'Ogre', {
    details: { level: 3 },
    attributes: { ac: 19, hp: { value: 50, max: 50 } },
    traits: { value: ['giant', ...traits], rarity: 'common' },
  });

const place = (actor: ActorDocument, x: number, side: TokenDocument['disposition']): TokenDocument =>
  createDocument('Token', { actorId: actor.id, name: actor.name, disposition: side, x, y: 0 });

interface Setup {
  readonly self?: ActorDocument;
  readonly target?: ActorDocument | null;
  readonly edits?: RollEdits;
  readonly settings?: Record<string, unknown>;
}

function prepare(damage: RollDamageRef, setup: Setup = {}, more: Partial<DamagePrepareInput> = {}): PreparedDamage {
  const { self = hero, target = ogre(), edits, settings = {} } = setup;
  const own = place(self, 0, 'friendly');
  const theirs = target && place(target, 100, 'hostile');
  const actors = new Map([
    [own.id, preparePf2eActor(self)],
    ...(target && theirs ? [[theirs.id, preparePf2eActor(target)] as const] : []),
  ]);
  const done = prepareDamage({
    damage,
    edits,
    self: { token: own, actor: actors.get(own.id)!, source: self },
    target: { token: theirs, actor: theirs ? actors.get(theirs.id)! : null, source: target },
    scene: {
      tokens: [own, ...(theirs ? [theirs] : [])],
      gridSize: 100,
      gridDistance: 5,
      actorOf: (token) => actors.get(token.id) ?? null,
    },
    locale: 'en',
    getSetting: (key) => settings[key],
    ...more,
  });
  if (!done || 'pending' in done) throw new Error('not prepared');
  return done;
}

const strike = (patch: Partial<RollDamageRef> = {}): RollDamageRef => ({
  source: 'strike',
  item: sword.id,
  ...patch,
});

beforeEach(() => pf2eEffectLibrary.setSource?.(null));

it('describes damage for people', () => {
  expect(describeDamage('{(1d8 + 1[splash])[fire],1[fire,persistent],1d4[bleed]}', 'ru')).toBe(
    '1d8 + 1 (по площади) огонь + 1 продолжительный огонь + 1d4 кровотечение',
  );
});

describe('damage of a Strike', () => {
  it('adds the runes and the attribute, and doubles all of it on a critical hit', () => {
    const hit = prepare(strike());
    expect(hit).toMatchObject({
      name: 'Sword',
      critical: false,
      outcome: 'success',
      aimed: true,
      base: '{1d8[slashing]}',
      formula: '{(1d8 + 4)[slashing],1d6[fire]}',
      breakdown: ['1d8 Slashing', 'Strength +4', 'Flaming +1d6 Fire'],
    });
    const crit = prepare(strike({ outcome: 'criticalSuccess' }));
    expect(crit.critical).toBe(true);
    expect(crit.formula).toContain('(2 * (1d8 + 4))[slashing]');
    expect(crit.formula).toContain('(2 * 1d6)[fire]');
  });

  it('counts the rules about this very target', () => {
    const self = withItems(
      hero,
      effect('Giant Slayer', {
        key: 'FlatModifier',
        selector: 'strike-damage',
        type: 'circumstance',
        value: 2,
        predicate: ['target:trait:giant'],
      }),
    );
    expect(prepare(strike(), { self }).formula).toContain('(1d8 + 6)[slashing]');
    expect(prepare(strike(), { self, target: null }).formula).toContain('(1d8 + 4)[slashing]');
  });

  it('follows the rule of the world about critical hits', () => {
    const doubled = prepare(strike({ outcome: 'criticalSuccess' }), { settings: { critRule: 'doubledice' } });
    expect(doubled.formula).toContain('2d8[doubled]');
    expect(doubled.bypass).toMatchObject({ critRule: 'doubledice' });
  });

  it('tells the range, and critical dice only of a critical hit', () => {
    const shot = { source: 'strike', item: bow.id } as const;
    const hit = prepare(shot);
    expect(hit.tags).toContain('Range Increment 60 ft.');
    expect(hit.dice).toEqual([]);
    expect(prepare({ ...shot, outcome: 'criticalSuccess' }).dice).toMatchObject([
      { slug: 'die:deadly-d10', value: '1d10', enabled: true },
    ]);
  });

  it('marks the ghost touch rune only against incorporeal creatures', () => {
    expect(prepare(strike()).tags).not.toContain('Ghost Touch');
    expect(prepare(strike(), { target: ogre('incorporeal') }).tags).toContain('Ghost Touch');
  });

  it('has nothing to roll after a miss without splash damage', () => {
    const missed = prepare(strike({ outcome: 'failure' }));
    expect(missed.formula).toBe('');
    expect(missed.warning).toBeTruthy();
  });

  it('shows notes of the result only', () => {
    const note = (text: string, outcome: string[]): Rule => ({
      key: 'Note',
      selector: 'strike-damage',
      title: 'Note',
      text,
      outcome,
    });
    const self = withItems(hero, effect('Notes', note('on a hit', ['success']), note('on a crit', ['criticalSuccess'])));
    const texts = (outcome: RollDamageRef['outcome']) =>
      prepare(strike({ outcome }), { self }).notes.map((n) => n.text);
    expect(texts('success')).toContain('on a hit');
    expect(texts('success')).not.toContain('on a crit');
    expect(texts('criticalSuccess')).toContain('on a crit');
  });
});

describe('damage changed in the dialog', () => {
  it('switches dice and modifiers off and on again', () => {
    const off = ['die:flaming', 'str'];
    const cut = prepare(strike(), { edits: { off } });
    expect(cut.formula).toBe('{1d8[slashing]}');
    expect(cut.dice.find((d) => d.slug === 'die:flaming')).toMatchObject({ enabled: false });
    expect(cut.modifiers.find((m) => m.slug === 'str')).toMatchObject({ enabled: false, ignored: true });
  });

  it('adds dice and modifiers with types and categories', () => {
    const added = prepare(strike(), {
      edits: {
        dice: [
          { label: 'Extra', number: 2, faces: 6, damageType: 'cold' },
          { label: 'Sneak', number: 1, faces: 6, category: 'precision' },
        ],
        added: [
          { label: 'Oil', value: 3, type: 'untyped', damageType: 'acid', category: 'persistent' },
          { label: 'Bless', value: 1, type: 'status' },
        ],
      },
    });
    expect(added.formula).toContain('2d6[cold]');
    expect(added.formula).toContain('1d6[precision]');
    expect(added.formula).toContain('3[acid,persistent]');
    expect(added.formula).toContain('+ 5');
    expect(added.dice.map((d) => d.slug)).toEqual(['die:flaming', 'die:added', 'die:added-2']);
  });

  it('counts the best bonus of a type, also after an edit', () => {
    const rule = (value: number, slug: string): Rule => ({
      key: 'FlatModifier',
      selector: 'strike-damage',
      type: 'status',
      slug,
      label: slug,
      value,
    });
    const self = withItems(hero, effect('Two Songs', rule(1, 'small'), rule(2, 'large')));
    expect(prepare(strike(), { self }).formula).toContain('(1d8 + 6)');
    expect(prepare(strike(), { self, edits: { off: ['large'] } }).formula).toContain('(1d8 + 5)');
  });

  it('ignores damage types nobody has heard of', () => {
    const edits = { dice: [{ label: 'x', number: 1, faces: 7, damageType: 'nonsense', category: 'odd' }] };
    expect(prepare(strike(), { edits }).formula).toContain('1d8 + 1d6');
  });
});

describe('damage of a spell', () => {
  it('heightens the dice and knows no target', () => {
    const cast = prepare({ source: 'spell', item: fireball.id, entry: entry.id, rank: 4 });
    expect(cast).toMatchObject({ name: 'Fireball', formula: '{8d6[fire]}', aimed: false, critical: false });
    expect(cast.outcome).toBeUndefined();
    expect(cast.traits).toContain('arcane');
  });

  it('adds the spellcasting attribute where the spell says so', () => {
    const cast = prepare({ source: 'spell', item: ray.id, entry: entry.id, rank: 1 });
    expect(cast.formula).toBe('{(2d4 + 3)[cold],1d4[bleed,persistent]}');
    expect(cast).toMatchObject({ aimed: true, outcome: 'success' });
  });

  it('lets rules change spells of one kind', () => {
    const self = withItems(
      hero,
      effect('Sorcery', {
        key: 'FlatModifier',
        selector: 'spell-damage',
        type: 'status',
        value: '@spell.rank',
        predicate: ['item:trait:cold'],
      }),
    );
    const damage = { source: 'spell', entry: entry.id } as const;
    expect(prepare({ ...damage, item: ray.id, rank: 2 }, { self }).formula).toContain('(2d4 + 5)[cold]');
    expect(prepare({ ...damage, item: fireball.id, rank: 3 }, { self }).formula).toBe('{6d6[fire]}');
  });

  it('strengthens the first damage of an elite creature', () => {
    const elite = withItems(
      createPf2eActor('npc', 'Mage', { details: { level: 5, adjustment: 'elite' } }),
      { ...entry, id: 'npc-entry' },
      { ...fireball, id: 'npc-fireball' },
    );
    const damage = { source: 'spell', item: 'npc-fireball', entry: 'npc-entry', rank: 3 } as const;
    expect(prepare(damage, { self: elite }).formula).toBe('{(6d6 + 4)[fire]}');
  });

  it('knows nothing of a spell that is gone', () => {
    expect(() => prepare({ source: 'spell', item: 'nope' })).toThrow('not prepared');
  });
});

describe('damage of an elemental blast', () => {
  const kineticist = withItems(
    hero,
    createPf2eItem('class', 'Kineticist', { slug: 'kineticist' }),
    createPf2eItem('feat', 'Aerial Boomerang', { traits: { value: ['impulse', 'air'] } }),
    createPf2eItem('effect', 'Effect: Kinetic Aura', { slug: 'effect-kinetic-aura' }),
  );
  const blast = (patch: Partial<RollDamageRef>): RollDamageRef => ({
    source: 'blast',
    item: 'air',
    usage: 'ranged',
    damageType: 'electricity',
    cost: 1,
    ...patch,
  });

  it('grows with the level and takes Strength in melee, Constitution for two actions', () => {
    const formula = (patch: Partial<RollDamageRef>): string => prepare(blast(patch), { self: kineticist }).formula;
    expect(formula({})).toBe('{2d6[electricity]}');
    expect(formula({ usage: 'melee' })).toBe('{(2d6 + 4)[electricity]}');
    expect(formula({ cost: 2 })).toBe('{(2d6 + 3)[electricity]}');
    expect(formula({ damageType: 'slashing', outcome: 'criticalSuccess' })).toBe('{(2 * 2d6)[slashing]}');
  });

  it('counts the bonus of the action itself only once', () => {
    const action = createPf2eItem('action', 'Elemental Blast', {
      slug: 'elemental-blast',
      rules: [
        {
          key: 'FlatModifier',
          selector: 'elemental-blast-damage',
          slug: 'two-action-elemental-blast',
          type: 'status',
          value: '@actor.abilities.con.mod',
          predicate: ['self:action:slug:elemental-blast', 'self:action:cost:2'],
        },
      ],
    });
    const self = withItems(kineticist, action);
    expect(prepare(blast({ cost: 2 }), { self }).formula).toBe('{(2d6 + 3)[electricity]}');
  });

  it('is nothing for a creature without the element', () => {
    expect(() => prepare(blast({ item: 'fire' }), { self: kineticist })).toThrow('not prepared');
  });
});

describe('damage of a hazard', () => {
  it('goes the same way as that of a creature', () => {
    const blade = createPf2eItem('melee', 'Blade', {
      bonus: 12,
      damageRolls: [
        { damage: '2d8+5', damageType: 'slashing', category: null },
        { damage: '1d6', damageType: 'poison', category: 'persistent' },
      ],
    });
    const trap = withItems(createPf2eActor('hazard', 'Trap', { details: { level: 4 } }), blade);
    expect(prepare({ source: 'strike', item: blade.id }, { self: trap }).formula).toBe(
      '{(2d8 + 5)[slashing],1d6[poison,persistent]}',
    );
  });
});

describe('what a hit of a monster does besides damage', () => {
  const claw = createPf2eItem('melee', 'Claw', {
    bonus: 12,
    damageRolls: [{ damage: '2d6+5', damageType: 'slashing' }],
    attackEffects: ['grab', 'Numbing Venom'],
    description: 'Sharp as a razor.',
  });
  const venom = createPf2eItem('action', 'Numbing Venom', { description: 'The target goes numb.' });
  const beast = withItems(ogre(), claw, venom);
  const hit: RollDamageRef = { source: 'strike', item: claw.id };

  it('is read by the GM only', () => {
    const { notes = [] } = prepare(hit, { self: beast, target: hero });
    expect(notes).toEqual([
      { text: 'Sharp as a razor.', visibility: 'gm' },
      { title: 'Numbing Venom', text: 'The target goes numb.', visibility: 'gm' },
    ]);
  });

  it('comes from the compendium when the creature has no such ability', () => {
    const lookup = vi.spyOn(pf2eEffectLibrary, 'lookup');
    lookup.mockImplementation((ref) =>
      ref === slugRef('action', 'grab')
        ? ({ nameRu: 'Хватка', nameEn: 'Grab', descRu: '', descEn: 'Grabs.' } as Pf2eCompendiumEntry)
        : null,
    );
    const { notes = [] } = prepare(hit, { self: beast, target: hero });
    expect(notes[1]).toEqual({ title: 'Grab', text: 'Grabs.', visibility: 'gm' });

    lookup.mockReturnValue(undefined);
    const load = vi.spyOn(pf2eEffectLibrary, 'load').mockResolvedValue();
    expect(() => prepare(hit, { self: beast, target: hero })).toThrow('not prepared');
    expect(load).toHaveBeenCalledWith([slugRef('action', 'grab')]);
    vi.restoreAllMocks();
  });

  it('is not told about the Strikes of characters', () => {
    expect(prepare(strike()).notes ?? []).toEqual([]);
  });
});
