import { describe, expect, it } from 'vitest';
import {
  CryptoRandomSource,
  DiceEngine,
  DiceError,
  SeededRandomSource,
  SequenceRandomSource,
  parseRollCommand,
  rollDice,
  type EvaluatedDieTerm,
  type EvaluatedPoolTerm,
} from './index.js';

describe('DiceEngine (RNG, Foundry + RU Syntax, Modifiers, Pools, Flavors, Math)', () => {
  it('supports cryptographically strong RNG and deterministic seeded RNG', () => {
    const cryptoRng = new CryptoRandomSource();
    for (let i = 0; i < 300; i++) {
      const v = cryptoRng.nextInt(1, 20);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(20);
    }

    const r1 = rollDice('4d6kh3 + 2', { seed: 'delve-seed-42' });
    const r2 = rollDice('4d6kh3 + 2', { seed: 'delve-seed-42' });
    expect(r1.total).toBe(r2.total);
    expect(r1.terms).toEqual(r2.terms);
    expect(r1.isDeterministic).toBe(true);
    expect(r1.seed).toBe('delve-seed-42');

    const numRng1 = new SeededRandomSource(123456);
    const numRng2 = new SeededRandomSource(123456);
    expect(Array.from({ length: 10 }, () => numRng1.nextInt(1, 100))).toEqual(
      Array.from({ length: 10 }, () => numRng2.nextInt(1, 100)),
    );
  });

  it('supports basic dice, implicit counts, percentile, Fate/Fudge, and Russian notation', () => {
    const resBasic = rollDice('2d6 + 3', { rng: new SequenceRandomSource([4, 5]) });
    expect(resBasic.total).toBe(12);

    const resRu = rollDice('2к6 + к20', { rng: new SequenceRandomSource([3, 6, 17]) });
    expect(resRu.total).toBe(26);

    const resPct = rollDice('d% + к%', { rng: new SequenceRandomSource([42, 8]) });
    expect(resPct.total).toBe(50);

    const resFate = rollDice('4dF', { rng: new SequenceRandomSource([-1, 0, 1, 1]) });
    expect(resFate.total).toBe(1);

    const resFateRu = rollDice('4кФ', { rng: new SequenceRandomSource([1, 1, 0, -1]) });
    expect(resFateRu.total).toBe(1);

    const resDynamic = rollDice('(@spell.rank)d6', {
      data: { spell: { rank: 3 } },
      rng: new SequenceRandomSource([2, 4, 6]),
    });
    expect(resDynamic.total).toBe(12);
  });

  it('evaluates keep/drop modifiers (kh, kl, k, dh, dl, d) accurately', () => {
    const seq = () => new SequenceRandomSource([2, 6, 1, 5]);
    expect(rollDice('4d6kh3', { rng: seq() }).total).toBe(13); // 6+5+2
    expect(rollDice('4d6kl2', { rng: seq() }).total).toBe(3); // 1+2
    expect(rollDice('4d6k2', { rng: seq() }).total).toBe(11); // 6+5
    expect(rollDice('4d6dh1', { rng: seq() }).total).toBe(8); // 1+2+5
    expect(rollDice('4d6dl1', { rng: seq() }).total).toBe(13); // 2+5+6
    expect(rollDice('4d6d2', { rng: seq() }).total).toBe(11); // 5+6

    const res = rollDice('4d6kh3', { rng: seq() });
    const dieTerm = res.terms[0] as EvaluatedDieTerm;
    expect(dieTerm.results.filter((d) => d.discarded)).toHaveLength(1);
    expect(dieTerm.results.find((d) => d.discarded)?.value).toBe(1);
  });

  it('evaluates reroll modifiers (r, ro, rr) accurately', () => {
    // Recursive reroll: 1 -> 1 -> 4, plus 5 = 9
    const rRes = rollDice('2d6r1', { rng: new SequenceRandomSource([1, 5, 1, 4]) });
    expect(rRes.total).toBe(9);
    const rTerm = rRes.terms[0] as EvaluatedDieTerm;
    expect(rTerm.results.filter((d) => d.rerolled)).toHaveLength(2);

    // Reroll once: 1 -> 1 (stops!), plus 5 = 6
    const roRes = rollDice('2d6ro1', { rng: new SequenceRandomSource([1, 5, 1, 6]) });
    expect(roRes.total).toBe(6);
    const roTerm = roRes.terms[0] as EvaluatedDieTerm;
    expect(roTerm.results.filter((d) => d.rerolled)).toHaveLength(1);

    // Recursive reroll with comparator <=2
    const rrRes = rollDice('2d6rr<=2', { rng: new SequenceRandomSource([2, 4, 1, 5]) });
    expect(rrRes.total).toBe(9);
  });

  it('evaluates exploding (!), compounding (!!), and penetrating (!p) dice', () => {
    // Standard explode: 6 -> 6 -> 3, plus 4 => 6+6+3+4 = 19
    const exp = rollDice('2d6!', { rng: new SequenceRandomSource([6, 4, 6, 3]) });
    expect(exp.total).toBe(19);
    const expTerm = exp.terms[0] as EvaluatedDieTerm;
    expect(expTerm.results).toHaveLength(4);
    expect(expTerm.results[0]?.exploded).toBe(true);

    // Compounding explode: single die value accumulates 6 + 6 + 2 = 14
    const comp = rollDice('1d6!!', { rng: new SequenceRandomSource([6, 6, 2]) });
    expect(comp.total).toBe(14);
    const compTerm = comp.terms[0] as EvaluatedDieTerm;
    expect(compTerm.results).toHaveLength(1);
    expect(compTerm.results[0]?.compounded).toBe(true);
    expect(compTerm.results[0]?.value).toBe(14);

    // Penetrating explode: 6 -> (6-1=5, still triggers on raw 6!) -> (4-1=3) => 6 + 5 + 3 = 14
    const pen = rollDice('1d6!p', { rng: new SequenceRandomSource([6, 6, 4]) });
    expect(pen.total).toBe(14);
    const penTerm = pen.terms[0] as EvaluatedDieTerm;
    expect(penTerm.results).toHaveLength(3);
    expect(penTerm.results[1]?.penetrated).toBe(true);
    expect(penTerm.results[1]?.value).toBe(5);
    expect(penTerm.results[2]?.value).toBe(3);
  });

  it('evaluates min/max clamping, count successes/failures (cs/cf), even/odd, and margin of success (ms)', () => {
    // min / max clamping
    const clamped = rollDice('4d6min2max5', { rng: new SequenceRandomSource([1, 2, 5, 6]) });
    expect(clamped.total).toBe(2 + 2 + 5 + 5);

    // Count successes & deduct failures: [1, 3, 5, 6] with cs>=5cf1 => -1 + 0 + 1 + 1 = 1
    const csCf = rollDice('4d6cs>=5cf1', { rng: new SequenceRandomSource([1, 3, 5, 6]) });
    expect(csCf.total).toBe(1);
    const csTerm = csCf.terms[0] as EvaluatedDieTerm;
    expect(csTerm.isCountMode).toBe(true);

    // even / odd
    expect(rollDice('4d6even', { rng: new SequenceRandomSource([1, 2, 4, 5]) }).total).toBe(2);
    expect(rollDice('4d6odd', { rng: new SequenceRandomSource([1, 2, 4, 5]) }).total).toBe(2);

    // Margin of success (roll-over and roll-under)
    expect(rollDice('1d20ms>=15', { rng: new SequenceRandomSource([18]) }).total).toBe(3);
    expect(rollDice('1d20ms>=15', { rng: new SequenceRandomSource([12]) }).total).toBe(-3);
    expect(rollDice('1d100ms<=50', { rng: new SequenceRandomSource([35]) }).total).toBe(15);
  });

  it('evaluates dice pools with pool-level modifiers', () => {
    // {4d6kh3, 3d6}kh1: [2,5,6,1]->13 vs [3,4,2]->9 => keeps 13
    const pool = rollDice('{4d6kh3, 3d6}kh1', {
      rng: new SequenceRandomSource([2, 5, 6, 1, 3, 4, 2]),
    });
    expect(pool.total).toBe(13);
    const poolTerm = pool.terms[0] as EvaluatedPoolTerm;
    expect(poolTerm.entries).toHaveLength(2);
    expect(poolTerm.entries[0]?.active).toBe(true);
    expect(poolTerm.entries[1]?.discarded).toBe(true);

    // Pool counting successes
    const poolCs = rollDice('{2d6, 2d6, 2d6}cs>=8', {
      rng: new SequenceRandomSource([4, 5, 2, 3, 5, 5]),
    });
    expect(poolCs.total).toBe(2); // 9 (>=8), 5 (<8), 10 (>=8)

    // Pool kl, dh, dl, cf, even, odd, ms
    expect(rollDice('{1d6, 1d6, 1d6}kl2', { rng: new SequenceRandomSource([5, 2, 4]) }).total).toBe(
      6,
    );
    expect(rollDice('{1d6, 1d6, 1d6}dh1', { rng: new SequenceRandomSource([5, 2, 4]) }).total).toBe(
      6,
    );
    expect(rollDice('{1d6, 1d6, 1d6}dl1', { rng: new SequenceRandomSource([5, 2, 4]) }).total).toBe(
      9,
    );
    expect(
      rollDice('{1d6, 1d6, 1d6}cs>=5cf<=2', { rng: new SequenceRandomSource([6, 1, 3]) }).total,
    ).toBe(0);
    expect(
      rollDice('{1d6, 1d6, 1d6}even', { rng: new SequenceRandomSource([2, 3, 4]) }).total,
    ).toBe(2);
    expect(rollDice('{1d6, 1d6, 1d6}odd', { rng: new SequenceRandomSource([2, 3, 5]) }).total).toBe(
      2,
    );
    expect(rollDice('{1d6, 1d6}ms>=5', { rng: new SequenceRandomSource([4, 5]) }).total).toBe(4);
    expect(() => rollDice('{1d6, 1d6}!')).toThrow(DiceError);
  });

  it('tracks named flavor tags (EN + RU) across additions, subtractions, and grouped terms', () => {
    const res = rollDice('2d6[fire] + 4[fire] + 1d4[slashing, silver] - 1[fire]', {
      rng: new SequenceRandomSource([3, 5, 4]),
    });
    expect(res.total).toBe(15);
    expect(res.flavors).toEqual([
      { flavor: 'fire', total: 11 },
      { flavor: 'slashing', total: 4 },
      { flavor: 'silver', total: 4 },
    ]);

    const ruFlavors = rollDice('(2к6 + 3)[огонь]', { rng: new SequenceRandomSource([4, 2]) });
    expect(ruFlavors.total).toBe(9);
    expect(ruFlavors.flavors).toEqual([{ flavor: 'огонь', total: 9 }]);
  });

  it('evaluates math functions, @variables, comparisons, logical ops, and ternaries safely', () => {
    const data = {
      actor: { level: 7, isRaging: true },
      abilities: { str: { mod: 4 } },
    };

    const res = rollDice(
      'floor(@actor.level / 2) + max(@abilities.str.mod, 2) + (@actor.isRaging ? 4 : 0) + abs(-3) + ceil(1.2) + round(2.6) + min(10, 5)',
      { data },
    );
    // 3 + 4 + 4 + 3 + 2 + 3 + 5 = 24
    expect(res.total).toBe(24);

    expect(rollDice('clamp(25, 0, 10) + pow(2, 3) + sqrt(16)').total).toBe(10 + 8 + 4);
    expect(rollDice('(1d6 != 2) ? 10 : 0', { rng: new SequenceRandomSource([5]) }).total).toBe(10);
    expect(rollDice('2 ^ 3 + 10 % 4 + trunc(3.9) + sign(-5)').total).toBe(8 + 2 + 3 - 1);
    expect(rollDice('(!0 && (3 >= 3 || 1 > 5)) ? 7 : 0').total).toBe(7);

    // Multiplication scaling of flavored damage (e.g., PF2e critical hit x2)
    const critDmg = rollDice('(2d6[fire]) * 2', { rng: new SequenceRandomSource([4, 3]) });
    expect(critDmg.total).toBe(14);
    expect(critDmg.flavors).toEqual([{ flavor: 'fire', total: 14 }]);

    // Strict variables and prototype-pollution guard
    expect(() => rollDice('@missing.val', { strictVariables: true })).toThrow(DiceError);
    expect(rollDice('@missing.val').total).toBe(0);
    expect(() => rollDice('@__proto__.polluted')).toThrow(DiceError);
  });

  it('parses EN & RU slash commands, roll modes, flavor comments, and inline rolls', () => {
    expect(parseRollCommand('/б 2к6[огонь] + 3 # Огненный шар')).toEqual({
      mode: 'public',
      formula: '2к6[огонь] + 3',
      flavor: 'Огненный шар',
      isRollCommand: true,
    });
    expect(parseRollCommand('/гм 1к20+7 # Скрытность')).toEqual({
      mode: 'gmroll',
      formula: '1к20+7',
      flavor: 'Скрытность',
      isRollCommand: true,
    });
    expect(parseRollCommand('/слепой 1к20+4 # Вспоминание знаний').mode).toBe('blindroll');
    expect(parseRollCommand('/себе 1d100').mode).toBe('selfroll');
    expect(parseRollCommand('/blindroll 1d20').mode).toBe('blindroll');

    const engine = new DiceEngine(new SequenceRandomSource([6, 4, 15]));
    const inline = engine.evaluateInlineRolls('Урон огнём [[/r 2d6+3]], проверка [[1к20+5]].');
    expect(inline.text).toBe('Урон огнём 13, проверка 20.');
    expect(inline.rolls).toHaveLength(2);
  });

  it('enforces safety limits and throws structured DiceError codes', () => {
    const engine = new DiceEngine();
    expect(engine.validate('2d6 + 3').valid).toBe(true);
    expect(engine.validate('2d6 + ').valid).toBe(false);

    expect(() => engine.roll('')).toThrow(DiceError);
    expect(() => engine.roll('1d1!')).toThrow(/matches every possible face/);
    expect(() => engine.roll('1d6r<=6')).toThrow(/matches every possible face/);
    expect(() => engine.roll('5000d6')).toThrow(/exceeds limit/);
    expect(() => engine.roll('10 / 0')).toThrow(/Division by zero/);
    expect(() => engine.roll('unknownFn(5)')).toThrow(/Unknown math function/);
  });
});
