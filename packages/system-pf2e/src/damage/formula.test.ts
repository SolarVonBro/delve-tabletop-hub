import { describe, expect, it } from 'vitest';
import { DiceEngine, SequenceRandomSource } from '@delve/shared';
import {
  PF2E_DAMAGE_VOCABULARY,
  createDamageFormula,
  parseDamageTerms,
  type BaseDamage,
  type DamageFormulaInput,
  type DamageFormulaOptions,
} from './index.js';

const sword: BaseDamage = {
  damageType: 'slashing',
  category: null,
  terms: [{ dice: { number: 1, faces: 8 }, modifier: 0 }],
};
const base = (formula: string, rest: Partial<BaseDamage> = {}): BaseDamage => ({
  ...sword,
  ...rest,
  terms: parseDamageTerms(formula)!,
});
const strength = { slug: 'str', label: 'Strength', type: 'ability', modifier: 4 };
const sneak = {
  slug: 'sneak',
  label: 'Sneak Attack',
  diceNumber: 1,
  dieSize: 'd6',
  category: 'precision',
} as const;
const flaming = {
  slug: 'flaming',
  label: 'Flaming',
  diceNumber: 1,
  dieSize: 'd6',
  damageType: 'fire',
} as const;
const deadly = { slug: 'deadly-d10', label: 'Deadly', diceNumber: 1, dieSize: 'd10', critical: true } as const;

const build = (input: DamageFormulaInput, options: DamageFormulaOptions = {}) =>
  createDamageFormula(input, { locale: 'en', ...options });
const formula = (input: DamageFormulaInput, options: DamageFormulaOptions = {}) =>
  build(input, options)?.formula ?? null;

describe('createDamageFormula', () => {
  it('sums dice and modifiers by type and tells what they come from', () => {
    const input = { base: [sword], dice: [flaming, sneak, deadly], modifiers: [strength] };
    expect(build(input)).toEqual({
      formula: '{(1d8 + 4 + 1d6[precision])[slashing],1d6[fire]}',
      breakdown: ['1d8 Slashing', 'Strength +4', 'Sneak Attack +1d6', 'Flaming +1d6 Fire'],
    });
  });

  it('doubles on a critical hit and adds what only a critical hit deals', () => {
    const input = { base: [sword], dice: [flaming, deadly], modifiers: [strength] };
    const degree = 'criticalSuccess';
    expect(formula(input, { degree })).toBe('{(2 * (1d8 + 4) + 1d10)[slashing],(2 * 1d6)[fire]}');
    expect(formula(input, { degree, critRule: 'doubledice' })).toBe(
      '{(2d8[doubled] + 2 * 4 + 1d10)[slashing],(2d6[doubled])[fire]}',
    );
    const splash = { slug: 'splash', label: 'Splash', modifier: 3, category: 'splash', critical: false } as const;
    expect(formula({ base: [sword], modifiers: [splash] }, { degree })).toBe(
      '{(2 * 1d8 + 3[splash])[slashing]}',
    );
  });

  it('deals splash damage on a miss and nothing on a critical miss', () => {
    const splash = { slug: 'splash', label: 'Splash', modifier: 2, category: 'splash', critical: false } as const;
    const input = { base: [sword], modifiers: [strength, splash] };
    expect(formula(input, { degree: 'failure' })).toBe('{(2[splash])[slashing]}');
    expect(formula({ base: [sword], modifiers: [strength] }, { degree: 'failure' })).toBeNull();
    expect(formula(input, { degree: 'criticalFailure' })).toBeNull();
  });

  it('keeps persistent damage, materials and healing apart', () => {
    const parts = [
      base('2d6', { damageType: 'fire', materials: ['silver'] }),
      base('1d6', { damageType: 'fire', category: 'persistent' }),
    ];
    expect(formula({ base: parts })).toBe('{2d6[fire,silver],1d6[fire,persistent,silver]}');
    expect(formula({ base: [base('1d8 + 8', { damageType: 'vitality' })], kinds: ['healing'] })).toBe(
      '{(1d8 + 8)[healing,vitality]}',
    );
  });

  it('grows and replaces the dice of the weapon', () => {
    const upgrade = { slug: 'up', label: '', diceNumber: 0, override: { upgrade: true } };
    const fatal = { slug: 'fatal', label: '', diceNumber: 0, critical: true, override: { dieSize: 'd12' } } as const;
    expect(formula({ base: [sword], dice: [upgrade, upgrade], maxIncreases: 1 })).toBe('{1d10[slashing]}');
    expect(formula({ base: [sword], dice: [upgrade, upgrade] })).toBe('{1d12[slashing]}');
    expect(formula({ base: [sword], dice: [fatal] })).toBe('{1d8[slashing]}');
    expect(formula({ base: [sword], dice: [fatal] }, { degree: 'criticalSuccess' })).toBe(
      '{(2 * 1d12)[slashing]}',
    );
    const cold = { slug: 'cold', label: '', diceNumber: 0, override: { damageType: 'cold' } } as const;
    expect(formula({ base: [sword], dice: [cold, deadly] }, { degree: 'criticalSuccess' })).toBe(
      '{(2 * 1d8 + 1d10)[cold]}',
    );
  });

  it('gives a bonus only to damage of its type and category', () => {
    const bonus = { slug: 'b', label: 'Bless', type: 'status', modifier: 1 } as const;
    expect(formula({ base: [sword], modifiers: [bonus] })).toBe('{(1d8 + 1)[slashing]}');
    expect(formula({ base: [sword], modifiers: [{ ...bonus, damageType: 'fire' }] })).toBe('{1d8[slashing]}');
    expect(formula({ base: [sword], modifiers: [{ ...bonus, modifier: -2 }] })).toBe('{(1d8 - 2)[slashing]}');
  });

  it('makes formulas the dice engine rolls by types', () => {
    const engine = new DiceEngine(new SequenceRandomSource([5, 7, 3]));
    engine.setDamageVocabulary(PF2E_DAMAGE_VOCABULARY);
    const text = formula(
      { base: [sword], dice: [flaming, deadly], modifiers: [strength] },
      { degree: 'criticalSuccess' },
    )!;
    expect(engine.roll(text).damage).toMatchObject({
      total: 31,
      parts: [
        { type: 'slashing', total: 25, undoubled: 16, formula: '2 * (1d8 + 4) + 1d10' },
        { type: 'fire', total: 6, undoubled: 3 },
      ],
    });
  });
});

describe('parseDamageTerms', () => {
  it('reads simple formulas only', () => {
    expect(parseDamageTerms('2d6 + 4')).toEqual([
      { modifier: 0, dice: { number: 2, faces: 6 } },
      { modifier: 4, dice: null },
    ]);
    expect(parseDamageTerms('1d8–1')?.at(-1)).toEqual({ modifier: -1, dice: null });
    expect(parseDamageTerms('@item.rank')).toBeNull();
  });
});
