import { describe, expect, it } from 'vitest';
import { DiceEngine, SequenceRandomSource, alterDamage, type DamageVocabulary } from './index.js';

const vocabulary: DamageVocabulary = {
  types: ['fire', 'cold', 'slashing', 'bleed', 'vitality', 'untyped'],
  materials: ['silver'],
  persistentTypes: ['bleed'],
  healingTypes: ['vitality', 'void', 'untyped'],
};

function roll(formula: string, dice: number[], options = {}) {
  const engine = new DiceEngine(new SequenceRandomSource(dice.length > 0 ? dice : [1]));
  engine.setDamageVocabulary(vocabulary);
  return engine.roll(formula, options);
}

const brief = (formula: string, dice: number[], options = {}) => {
  const { damage, total } = roll(formula, dice, options);
  return [total, ...(damage?.parts ?? []).map((p) => `${p.type} ${p.formula} = ${p.total}`)];
};

describe('damage rolls', () => {
  it('counts every type on its own', () => {
    const expected = [13, 'fire 2d6 = 7', 'cold 1d6 + 4 = 6'];
    expect(brief('{2d6[fire],(1d6 + 4)[cold]}', [3, 4, 2])).toEqual(expected);
    expect(brief('2d6[fire] + 1d6[cold] + 4', [3, 4, 2])).toEqual(expected);
    expect(brief('(2d6 + 4)[slashing,silver]', [3, 4])).toEqual([11, 'slashing 2d6 + 4 = 11']);
    expect(roll('(2d6)[slashing,silver]', [3, 4]).damage!.parts[0]!.materials).toEqual(['silver']);
  });

  it('keeps persistent damage out of the total until it is dealt', () => {
    expect(brief('{1d8[slashing],1d6[persistent,fire]}', [5, 3])).toEqual([
      5,
      'slashing 1d8 = 5',
      'fire 1d6 = 0',
    ]);
    // Nor do its dice roll over the table
    expect(roll('{1d8[slashing],1d6[persistent,fire]}', [5, 3]).terms).toHaveLength(1);
    expect(roll('2[bleed]', []).damage!.parts[0]).toMatchObject({ persistent: true, total: 0 });
    expect(roll('1d6[persistent,fire]', [3], { evaluatePersistent: true }).total).toBe(3);
  });

  it('knows what a critical hit doubled, and what of it was precision and splash damage', () => {
    const doubled = roll('{(2 * (1d8 + 1d6[precision] + 4) + 1d10 + 2[splash])[slashing]}', [5, 3, 7]);
    expect(doubled.damage!.parts[0]).toMatchObject({
      total: 33,
      undoubled: 21,
      precision: 6,
      splash: 2,
    });
    const dice = roll('(2d8[doubled] + 2 * 4)[slashing]', [5, 3]);
    expect(dice.damage!.parts[0]).toMatchObject({ total: 16, undoubled: 9 });
  });

  it('tells the parts of a formula without rolling it', () => {
    const engine = new DiceEngine(new SequenceRandomSource([1]));
    engine.setDamageVocabulary(vocabulary);
    const parts = engine.damageParts('{(2d6 + 4)[slashing,silver],1d6[persistent,fire],2[bleed]}');
    expect(parts.map((p) => [p.type, p.persistent, p.formula])).toEqual([
      ['slashing', false, '2d6 + 4'],
      ['fire', true, '1d6'],
      ['bleed', true, '2'],
    ]);
    expect(engine.damageParts('(1d8 + 1d6[precision])[slashing]')[0]!.formula).toBe('1d8 + 1d6[precision]');
  });

  it('deals at least 1 damage', () => {
    const { damage, total } = roll('(1d4 - 3)[slashing]', [1]);
    expect(total).toBe(1);
    expect(damage).toMatchObject({ increasedFrom: 0, parts: [{ total: 1 }] });
  });

  it('tells damage from healing', () => {
    const kinds = (formula: string) => roll(formula, [3]).damage!.parts[0]!.kinds;
    expect(kinds('1d8[healing]')).toEqual(['healing']);
    expect(kinds('1d8[damage,healing,vitality]')).toEqual(['damage', 'healing']);
    expect(kinds('1d8[fire]')).toEqual(['damage']);
    expect(kinds('1d8')).toEqual(['damage', 'healing']);
  });

  it('leaves checks and other rolls alone', () => {
    for (const formula of ['1d20 + 5', '1d100', '{2d6,1d8}kh', '1d6 > 3', '7']) {
      expect(roll(formula, [4, 4, 4]).damage).toBeUndefined();
    }
    expect(roll('7', [], { damage: true }).damage).toMatchObject({ total: 7 });
    expect(new DiceEngine(new SequenceRandomSource([3])).roll('1d6[fire]').damage).toBeUndefined();
  });

  it('halves, doubles and adds to a finished roll', () => {
    const { damage } = roll('{1d8[slashing],1d6[fire]}', [7, 3]);
    expect(alterDamage(damage!, 0.5).parts.map((p) => p.total)).toEqual([3, 1]);
    expect(alterDamage(damage!, 2)).toMatchObject({
      total: 20,
      parts: [
        { total: 14, undoubled: 7 },
        { total: 6, undoubled: 3 },
      ],
    });
    expect(alterDamage(damage!, 1, 2).parts.map((p) => p.total)).toEqual([9, 3]);
  });
});
