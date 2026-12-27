import type { ActorDocument, ItemDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import {
  preparePf2eActor,
  type CharacterDerivedData,
  type NpcDerivedData,
} from '../actors/index.js';
import type { DegreeOfSuccess } from '../constants/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { damageModifierOf } from './damageRules.js';
import { createDamageFormula } from './formula.js';
import { strikeDamage } from './strikeDamage.js';

type Rule = Record<string, unknown>;

const weapon = (system: Record<string, unknown>, name = 'Weapon'): ItemDocument =>
  createPf2eItem('weapon', name, { category: 'martial', carryType: 'held', ...system });

const effect = (...rules: Rule[]): ItemDocument => createPf2eItem('effect', 'Effect', { rules });

const withItems = (actor: ActorDocument, items: readonly ItemDocument[]): ActorDocument => ({
  ...actor,
  items: [...actor.items, ...items],
});

const hero = (...items: ItemDocument[]): ActorDocument =>
  withItems(
    createPf2eActor('character', 'Hero', {
      details: { level: 5 },
      abilities: { str: 4, dex: 2, con: 1, int: 0, wis: 0, cha: 0 },
    }),
    items,
  );

/** Formula of a Strike with the first item, as the roll makes it. */
function roll(
  actor: ActorDocument,
  degree: DegreeOfSuccess = 'success',
  options: readonly string[] = [],
  itemId = actor.items[0]!.id,
) {
  const derived = preparePf2eActor(actor).system.derived as CharacterDerivedData | NpcDerivedData;
  const strike = (derived.strikes as readonly (typeof derived.strikes)[number][]).find(
    (s) => s.itemId === itemId,
  )!;
  const parts = strikeDamage(strike.damage.source, derived.synthetics, options, { locale: 'en' });
  if (!parts) return null;
  const built = createDamageFormula(
    {
      base: parts.base,
      dice: parts.dice,
      modifiers: parts.modifiers.map((mod) => damageModifierOf(mod, 'en')),
      maxIncreases: parts.maxIncreases,
    },
    { degree, locale: 'en' },
  );
  return { formula: built?.formula ?? null, breakdown: built?.breakdown ?? [], parts, strike };
}

const slashing = { dice: 1, die: 'd8', damageType: 'slashing' };
const mastery: Rule = { key: 'CriticalSpecialization' };

describe('damage of weapon Strikes', () => {
  it('adds property runes, and their critical part only on a critical hit', () => {
    const sword = weapon({
      damage: slashing,
      group: 'sword',
      runes: { potency: 1, striking: 'striking', property: ['flaming'] },
    });
    expect(roll(hero(sword))!.formula).toBe('{(2d8 + 4)[slashing],1d6[fire]}');
    const crit = roll(hero(sword), 'criticalSuccess')!;
    expect(crit.formula).toBe('{(2 * (2d8 + 4))[slashing],(2 * 1d6)[fire],1d10[fire,persistent]}');
    expect(crit.breakdown).toContain('Flaming +1d6 Fire');
    expect(roll(hero(sword), 'failure')!.formula).toBeNull();
  });

  it('changes the die of a fatal weapon and multiplies deadly dice by the striking rune', () => {
    const pick = weapon({
      damage: { dice: 1, die: 'd6', damageType: 'piercing' },
      group: 'pick',
      traits: { value: ['fatal-d10'] },
    });
    expect(roll(hero(pick))!.formula).toBe('{(1d6 + 4)[piercing]}');
    expect(roll(hero(pick), 'criticalSuccess')!.formula).toBe('{(2 * (1d10 + 4) + 1d10)[piercing]}');
    expect(roll(hero(pick, effect(mastery)), 'criticalSuccess')!.formula).toBe(
      '{(2 * (1d10 + 4) + 1d10 + 2)[piercing]}',
    );

    const rapier = weapon({
      damage: { dice: 1, die: 'd6', damageType: 'piercing' },
      group: 'sword',
      traits: { value: ['deadly-d8'] },
      runes: { potency: 2, striking: 'greaterStriking', property: [] },
    });
    expect(roll(hero(rapier), 'criticalSuccess')!.formula).toBe('{(2 * (3d6 + 4) + 2d8)[piercing]}');
  });

  it('knows whom backstabber hurts more', () => {
    const dagger = weapon({
      damage: { dice: 1, die: 'd4', damageType: 'piercing' },
      group: 'knife',
      traits: { value: ['backstabber'] },
    });
    expect(roll(hero(dagger))!.formula).toBe('{(1d4 + 4)[piercing]}');
    expect(roll(hero(dagger), 'success', ['target:condition:off-guard'])!.formula).toBe(
      '{(1d4 + 4 + 1[precision])[piercing]}',
    );
  });

  it('offers forceful, twin and boost without applying them', () => {
    const blade = weapon({ damage: slashing, group: 'sword', traits: { value: ['forceful', 'twin'] } });
    const { parts, formula } = roll(hero(blade))!;
    expect(formula).toBe('{(1d8 + 4)[slashing]}');
    expect(parts.modifiers.filter((mod) => mod.ignored).map((mod) => [mod.slug, mod.modifier])).toEqual([
      ['forceful-second', 1],
      ['forceful-third', 2],
      ['twin-second', 1],
    ]);
  });

  it('gives the critical specialization of the group only to those who have it', () => {
    const knife = weapon({
      damage: { dice: 1, die: 'd4', damageType: 'piercing' },
      group: 'knife',
      runes: { potency: 1, striking: '', property: [] },
    });
    expect(roll(hero(knife), 'criticalSuccess')!.formula).toBe('{(2 * (1d4 + 4))[piercing]}');
    expect(roll(hero(knife, effect(mastery)), 'criticalSuccess')!.formula).toBe(
      '{(2 * (1d4 + 4))[piercing],(1d6 + 1)[bleed,persistent]}',
    );

    const sword = weapon({ damage: slashing, group: 'sword' });
    const { notes, options } = roll(hero(sword, effect(mastery)))!.parts;
    expect(notes.map((note) => note.outcomes)).toEqual([['criticalSuccess']]);
    expect(options.has('critical-specialization')).toBe(true);
    // Another effect replaces only an effect the attacker already has
    const alternate = { key: 'CriticalSpecialization', alternate: true, text: 'Alternate' };
    expect(roll(hero(sword, effect(alternate)))!.parts.notes).toEqual([]);
    expect(roll(hero(sword, effect(alternate, mastery)))!.parts.notes[0]?.en).toBe('Alternate');
  });

  it('counts bombs: a number instead of dice, persistent and splash damage', () => {
    const flask = weapon({
      damage: {
        dice: 1,
        die: null,
        damageType: 'acid',
        persistent: { number: 2, faces: 6, type: 'acid' },
      },
      splashDamage: { value: 1 },
      group: 'bomb',
      range: 20,
      traits: { value: ['bomb', 'splash'] },
    });
    const hit = roll(hero(flask))!;
    expect(hit.formula).toBe('{(1 + 1[splash])[acid],2d6[acid,persistent]}');
    expect(hit.strike.damage).toMatchObject({ dice: 0, die: null, flatBonus: 1, formula: '1' });
    expect(roll(hero(flask), 'failure')!.formula).toBe('{(1[splash])[acid]}');
    expect(roll(hero(flask), 'criticalSuccess')!.formula).toBe(
      '{(2 * 1 + 1[splash])[acid],(2 * 2d6)[acid,persistent]}',
    );
  });

  it('halves Strength for propulsive weapons and leaves it out for other ranged ones', () => {
    const arrows = { damage: { dice: 1, die: 'd6', damageType: 'piercing' }, group: 'bow', range: 60 };
    expect(roll(hero(weapon(arrows)))!.formula).toBe('{1d6[piercing]}');
    const composite = weapon({ ...arrows, traits: { value: ['propulsive'] } });
    expect(roll(hero(composite))!.formula).toBe('{(1d6 + 2)[piercing]}');
  });
});

describe('rules that change damage', () => {
  const sword = weapon({ damage: slashing, group: 'sword', traits: { value: ['deadly-d6'] } });

  it('adds dice for the right target only', () => {
    const sneak = effect({
      key: 'DamageDice',
      selector: 'strike-damage',
      slug: 'sneak-attack',
      label: 'Sneak Attack',
      category: 'precision',
      diceNumber: 2,
      dieSize: 'd6',
      predicate: ['target:condition:off-guard'],
    });
    expect(roll(hero(sword, sneak))!.formula).toBe('{(1d8 + 4)[slashing]}');
    const hit = roll(hero(sword, sneak), 'success', ['target:condition:off-guard'])!;
    expect(hit.formula).toBe('{(1d8 + 4 + 2d6[precision])[slashing]}');
    expect(hit.breakdown).toContain('Sneak Attack +2d6');
  });

  it('changes the type of the weapon together with its deadly dice', () => {
    const cold = effect({
      key: 'DamageDice',
      selector: 'strike-damage',
      override: { damageType: 'cold' },
    });
    expect(roll(hero(sword, cold), 'criticalSuccess')!.formula).toBe('{(2 * (1d8 + 4) + 1d6)[cold]}');
  });

  it('grows the die of a weapon only once', () => {
    const grow: Rule = { key: 'DamageDice', selector: 'strike-damage', override: { upgrade: true } };
    expect(roll(hero(sword, effect(grow, { ...grow })))!.formula).toBe('{(1d10 + 4)[slashing]}');
  });

  it('stacks bonuses of one type apart for persistent damage', () => {
    const bonus = (value: number, more: Rule = {}): Rule => ({
      key: 'FlatModifier',
      selector: 'strike-damage',
      slug: `bonus-${value}`,
      type: 'status',
      value,
      ...more,
    });
    const own = effect(bonus(1), bonus(2));
    expect(roll(hero(sword, own))!.formula).toBe('{(1d8 + 6)[slashing]}');
  });

  it('keeps the dice of the attacker away from a Strike with fixed numbers', () => {
    const fixed = effect(
      {
        key: 'Strike',
        slug: 'claw',
        category: 'unarmed',
        group: 'brawling',
        damage: { base: { damageType: 'slashing', dice: 2, die: 'd8', modifier: 9 } },
        attackModifier: 18,
        traits: ['agile'],
      },
      { key: 'DamageDice', selector: 'strike-damage', diceNumber: 1, dieSize: 'd6', damageType: 'fire' },
      { key: 'FlatModifier', selector: 'strike-damage', slug: 'might', type: 'status', value: 1 },
      { key: 'FlatModifier', selector: 'strike-damage', slug: 'craft', type: 'item', value: 3 },
    );
    expect(roll(hero(fixed), 'success', [], 'rule-strike-claw')!.formula).toBe('{(2d8 + 10)[slashing]}');
  });
});

describe('damage of NPC attacks', () => {
  const npc = (adjustment: string, damageRolls: Rule[], traits: string[] = [], ...items: ItemDocument[]) =>
    withItems(
      createPf2eActor('npc', 'Ogre', {
        details: { level: 3, adjustment },
        abilities: { str: 5, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
      }),
      [createPf2eItem('melee', 'Hook', { bonus: 12, damageRolls, traits: { value: traits } }), ...items],
    );
  const hook = { damage: '1d10+7', damageType: 'piercing' };

  it('takes the numbers of the stat block without adding Strength', () => {
    expect(roll(npc('normal', [hook]))!.formula).toBe('{(1d10 + 7)[piercing]}');
    expect(roll(npc('normal', [hook], ['deadly-d10']), 'criticalSuccess')!.formula).toBe(
      '{(2 * (1d10 + 7) + 1d10)[piercing]}',
    );
  });

  it('changes only the first damage of elite and weak creatures', () => {
    const fire = { damage: '1d6', damageType: 'fire' };
    expect(roll(npc('elite', [hook, fire]))!.formula).toBe('{(1d10 + 9)[piercing],1d6[fire]}');
    expect(roll(npc('weak', [hook, fire]))!.formula).toBe('{(1d10 + 5)[piercing],1d6[fire]}');
  });

  it('tells persistent, precision and splash damage apart and counts materials among the traits', () => {
    const attack = npc(
      'normal',
      [
        hook,
        { damage: '1d6', damageType: 'bleed', category: 'persistent' },
        { damage: '2d6', damageType: 'piercing', category: 'precision' },
      ],
      ['cold-iron'],
    );
    const { formula, parts, strike } = roll(attack)!;
    expect(formula).toBe('{(1d10 + 7 + 2d6[precision])[piercing,cold-iron],1d6[bleed,persistent]}');
    expect(parts.materials).toEqual(['cold-iron']);
    expect((strike as NpcDerivedData['strikes'][number]).damageRolls).toEqual([
      { damage: '1d10 + 7', damageType: 'piercing', category: null },
      { damage: '1d6', damageType: 'bleed', category: 'persistent' },
      { damage: '2d6', damageType: 'piercing', category: 'precision' },
    ]);
  });
});
