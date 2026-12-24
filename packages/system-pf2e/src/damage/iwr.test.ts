import { describe, expect, it } from 'vitest';
import { DiceEngine, SequenceRandomSource, type DamageRoll } from '@delve/shared';
import {
  NO_IWR,
  PF2E_DAMAGE_VOCABULARY,
  applyIwr,
  changeIwr,
  describeApplication,
  iwrLabel,
  type IwrContext,
  type IwrProfile,
} from './index.js';

const roll = (formula: string, dice: number[] = []): DamageRoll => {
  const engine = new DiceEngine(new SequenceRandomSource(dice.length > 0 ? dice : [1]));
  engine.setDamageVocabulary(PF2E_DAMAGE_VOCABULARY);
  return engine.roll(formula).damage!;
};

const apply = (damage: DamageRoll, profile: Partial<IwrProfile>, context: Partial<IwrContext> = {}) => {
  const result = applyIwr(damage, { ...NO_IWR, ...profile }, { options: [], locale: 'en', ...context });
  return {
    total: result.finalDamage,
    list: result.applications.map((entry) => describeApplication(entry, 'en')),
    persistent: result.persistent.map((part) => part.type),
  };
};

describe('immunities, weaknesses and resistances', () => {
  it('takes every damage type on its own: immunity, the highest weakness, the highest resistance', () => {
    const mixed = roll('{14[slashing],6[fire]}');
    const profile: Partial<IwrProfile> = {
      immunities: [{ type: 'fire' }],
      weaknesses: [
        { type: 'fire', value: 10 },
        { type: 'slashing', value: 3 },
        { type: 'physical', value: 5 },
      ],
      resistances: [
        { type: 'physical', value: 2 },
        { type: 'all-damage', value: 4 },
      ],
    };
    const { total, list } = apply(mixed, profile);
    expect(total).toBe(15); // 14 + 5 − 4
    expect(list).toHaveLength(3);
    expect(list[0]).toMatch(/^Immunity: fire −6$/);
    expect(list[1]).toMatch(/^Weakness: physical.* \+5$/);
    expect(list[2]).toMatch(/^Resistance: all.* −4$/);
  });

  it('knows exceptions, materials and doubled resistances', () => {
    const skeleton = { resistances: [{ type: 'physical', value: 5, exceptions: ['bludgeoning'] }] };
    expect(apply(roll('8[bludgeoning]'), skeleton).total).toBe(8);
    expect(apply(roll('8[piercing]'), skeleton).total).toBe(3);

    const devil = {
      weaknesses: [{ type: 'silver', value: 5 }],
      resistances: [{ type: 'physical', value: 10, exceptions: ['silver'] }],
    };
    expect(apply(roll('14[slashing,silver]'), devil).total).toBe(19);
    expect(apply(roll('14[slashing]'), devil).total).toBe(4);

    const ghost = {
      resistances: [
        { type: 'all-damage', value: 5, exceptions: ['force', 'ghost-touch'], doubleVs: ['non-magical'] },
      ],
    };
    expect(apply(roll('12[slashing]'), ghost).total).toBe(2);
    expect(apply(roll('12[slashing]'), ghost, { options: ['item:magical'] }).total).toBe(7);
    expect(apply(roll('12[force]'), ghost).total).toBe(12);
    expect(
      apply(roll('12[slashing]'), ghost, { options: ['item:magical', 'item:rune:property:ghost-touch'] }).total,
    ).toBe(12);
  });

  it('takes the doubled half and precision damage away from those who are immune to them', () => {
    const crit = roll('(2 * (1d8 + 4 + 1d6[precision]))[slashing]', [5, 3]);
    expect(crit.total).toBe(24);
    const immune = { immunities: [{ type: 'critical-hits' }] };
    expect(apply(crit, immune, { critical: true }).total).toBe(12);
    // Doubled by hand after an ordinary hit
    expect(apply(crit, immune).total).toBe(24);
    expect(apply(crit, { immunities: [{ type: 'precision' }] }, { critical: true }).total).toBe(18);
    const both = { immunities: [{ type: 'critical-hits' }, { type: 'precision' }] };
    expect(apply(crit, both, { critical: true }).total).toBe(9);
    expect(
      apply(crit, { resistances: [{ type: 'critical-hits', value: 5 }] }, { critical: true }).total,
    ).toBe(19);
    expect(apply(crit, { resistances: [{ type: 'precision', value: 10 }] }).total).toBe(18);
  });

  it('counts a weakness to splash damage, and a weakness to a touch once', () => {
    const bomb = roll('{(4 + 1[splash])[fire],3[cold]}');
    expect(apply(bomb, { weaknesses: [{ type: 'splash-damage', value: 5 }] }).total).toBe(13);
    expect(apply(roll('5[fire]'), { weaknesses: [{ type: 'splash-damage', value: 5 }] }).total).toBe(5);
    const water = { weaknesses: [{ type: 'water', value: 5 }] };
    expect(apply(bomb, water, { options: ['item:trait:water'] }).total).toBe(13);
    expect(apply(bomb, water).total).toBe(8);
  });

  it('lets an attack ignore a resistance or count as another type', () => {
    const golem = { resistances: [{ type: 'physical', value: 10 }] };
    const ignored = apply(roll('8[slashing]'), golem, { bypass: { ignoredResistances: ['physical'] } });
    expect(ignored.total).toBe(8);
    expect(ignored.list[0]).toMatch(/^Resistance ignored/);

    const redirect = [{ from: 'piercing', to: 'bludgeoning' }] as const;
    const skeleton = {
      resistances: [
        { type: 'piercing', value: 5 },
        { type: 'bludgeoning', value: 2 },
      ],
    };
    expect(apply(roll('8[piercing]'), skeleton).total).toBe(3);
    const weaker = apply(roll('8[piercing]'), skeleton, { bypass: { redirect: [...redirect] } });
    expect(weaker.total).toBe(6);
    expect(weaker.list[0]).toContain('treated as bludgeoning');
    const immune = { immunities: [{ type: 'piercing' }] };
    expect(apply(roll('8[piercing]'), immune, { bypass: { redirect: [...redirect] } }).total).toBe(8);
  });

  it('leaves persistent damage for later, unless the creature is immune to it', () => {
    const burning = roll('{8[slashing],1d6[persistent,fire]}');
    const fireproof = { resistances: [{ type: 'fire', value: 5 }] };
    expect(apply(burning, fireproof)).toEqual({ total: 8, list: [], persistent: ['fire'] });
    const immune = apply(burning, { immunities: [{ type: 'fire' }] });
    expect(immune.total).toBe(8);
    expect(immune.persistent).toEqual([]);
    expect(
      apply(burning, { immunities: [{ type: 'persistent-damage' }] }).persistent,
    ).toEqual([]);
  });

  it('does not touch those the damage has no power over', () => {
    const living = (type: string): boolean => type !== 'vitality';
    const { total, list } = apply(roll('{6[vitality],2[fire]}'), {}, { affects: living });
    expect(total).toBe(2);
    expect(list).toEqual(['Unaffected by: vitality −6']);
  });

  it('never goes below zero', () => {
    expect(apply(roll('3[cold]'), { resistances: [{ type: 'cold', value: 10 }] }).total).toBe(0);
  });
});

describe('changes made by rules', () => {
  it('keeps the higher of two, removes, and tells exceptions apart', () => {
    const base = [{ type: 'fire', value: 5 }];
    expect(changeIwr(base, [{ type: 'fire', value: 3 }])).toMatchObject([{ type: 'fire', value: 5 }]);
    expect(changeIwr(base, [{ type: 'fire', value: 8 }])).toMatchObject([{ type: 'fire', value: 8 }]);
    expect(changeIwr(base, [{ type: 'fire', value: 0, mode: 'remove' }])).toEqual([]);
    expect(changeIwr(base, [{ type: 'cold', value: 2 }])).toHaveLength(2);
  });

  it('are named with their exceptions', () => {
    const text = iwrLabel({ type: 'physical', value: 5, exceptions: ['silver'] }, 'ru');
    expect(text).toContain('5');
    expect(text).toContain('кроме');
  });
});
