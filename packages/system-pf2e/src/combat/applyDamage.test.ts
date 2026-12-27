import { describe, expect, it } from 'vitest';
import {
  DiceEngine,
  createDocument,
  type ActorDocument,
  type DamageRoll,
  type ItemDocument,
  type TokenDocument,
} from '@delve/shared';
import type { CheckSide, CombatDamageApplyInput, CombatDamageApplyResult } from '@delve/sdk';
import { PF2E_DAMAGE_VOCABULARY } from '../damage/index.js';
import { raisedShieldEffect } from '../effects/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { preparePf2eActor } from '../actors/index.js';
import { applyDamage, blockingShields, undoDamage } from './applyDamage.js';

const roll = (formula: string): DamageRoll => {
  const engine = new DiceEngine();
  engine.setDamageVocabulary(PF2E_DAMAGE_VOCABULARY);
  return engine.roll(formula).damage!;
};

interface Made {
  readonly actor: ActorDocument;
  readonly token: TokenDocument;
}

function make(
  type: string,
  system: Record<string, unknown> = {},
  items: ItemDocument[] = [],
  token: Partial<TokenDocument> = {},
): Made {
  const actor = { ...createPf2eActor(type as 'npc', 'Рин', system), items };
  return {
    actor,
    token: createDocument('Token', {
      name: 'Рин',
      actorId: actor.id,
      actorLink: true,
      disposition: 'friendly',
      ...token,
    }),
  };
}

const hp = (value: number, max: number, rest: Record<string, unknown> = {}) => ({
  attributes: { hp: { value, max, temp: 0 }, ...rest },
});
const side = ({ actor, token }: Made): CheckSide => ({
  token,
  actor: preparePf2eActor(actor),
  source: actor,
});

function hit(
  who: Made,
  damage: DamageRoll | number,
  rest: Partial<CombatDamageApplyInput> = {},
): CombatDamageApplyResult {
  const result = applyDamage({ target: side(who), damage, locale: 'ru', ...rest });
  if ('pending' in result) throw new Error('unexpected');
  return result;
}

const systemAfter = (result: CombatDamageApplyResult) =>
  (result.actorSystemPatch ?? result.tokenDeltaPatch?.['system']) as {
    attributes: { hp: { value: number; temp: number } };
    conditions: Record<string, unknown>;
    persistentDamage?: { id: string; damageType: string; criticalHit?: boolean }[];
  };

/** The creature with the changes written down. */
const after = (who: Made, result: CombatDamageApplyResult): Made => ({
  ...who,
  actor: {
    ...who.actor,
    system: result.actorSystemPatch ?? who.actor.system,
    items: result.actorItemsPatch ?? who.actor.items,
  },
});

const shield = (rest: Record<string, unknown> = {}) =>
  createPf2eItem('shield', 'Стальной щит', {
    hardness: 5,
    hp: { value: 20, max: 20 },
    carryType: 'held',
    ...rest,
  });

describe('damage of one creature', () => {
  it('goes through weaknesses, temporary hit points and hit points', () => {
    const who = make('npc', {
      attributes: {
        hp: { value: 30, max: 32, temp: 4 },
        iwr: { immunities: [], weaknesses: [{ type: 'fire', value: 5 }], resistances: [] },
      },
    });
    const result = hit(who, roll('10[fire]'));
    expect(result.applied).toBe(15);
    expect(result.hpAfter).toBe(30 - 11);
    expect(systemAfter(result).attributes.hp.temp).toBe(0);
    expect(result.text).toBe('{actor} получает 15 урона.');
    expect(result.details).toHaveLength(1);
    expect(result.details[0]).toContain('+5');
    // The world does without them
    expect(hit(who, roll('10[fire]'), { getSetting: () => false }).applied).toBe(10);
    expect(hit(who, 10).applied).toBe(10);
  });

  it('heals, but never past the maximum', () => {
    const who = make('character', hp(10, 32));
    const max = side(who).actor!.system.derived as { maxHp: number };
    const healed = hit(who, -5);
    expect(healed.text).toBe('{actor} исцеляет 5 урона.');
    expect(healed.hpAfter).toBe(15);
    const full = make('character', hp(max.maxHp, max.maxHp));
    expect(hit(full, -5).text).toBe('{actor} уже полностью здоров.');
  });

  it('shares the blow with a raised shield', () => {
    const item = shield();
    const who = make('character', hp(30, 30), [item, raisedShieldEffect()]);
    const result = hit(who, roll('12[slashing]'), { shieldBlock: true });
    expect(result.applied).toBe(7);
    expect(result.text).toBe(
      'Щит {actor} предотвращает 5 урона, но 7 урона проходит через щит. Щит также получает 7 урона.',
    );
    expect(result.actorItemsPatch?.[0]?.system.hp).toMatchObject({ value: 13 });
    expect(hit(who, roll('3[slashing]'), { shieldBlock: true }).text).toBe(
      '{actor} не пострадал, щит предотвращает 3 урона.',
    );
    expect(hit(who, roll('18[slashing]'), { shieldBlock: true }).text).toContain('ломается');
    expect(hit(who, roll('40[slashing]'), { shieldBlock: true }).text).toContain('уничтожается');
  });

  it('warns when the shield cannot block, and hurts in full', () => {
    const lowered = hit(make('character', hp(30, 30), [shield()]), roll('12[slashing]'), {
      shieldBlock: true,
    });
    expect(lowered.applied).toBe(12);
    expect(lowered.warnings).toEqual(['Рин не поднял свой щит.']);
    const broken = shield({ hp: { value: 8, max: 20 } });
    expect(
      hit(make('character', hp(30, 30), [broken, raisedShieldEffect()]), roll('12[slashing]'), {
        shieldBlock: true,
      }).warnings[0],
    ).toContain('сломан');
    expect(
      hit(make('character', hp(30, 30)), roll('12[slashing]'), { shieldBlock: true }).warnings,
    ).toHaveLength(1);
  });

  it('lists the shields to choose from', () => {
    const { actor } = make('character', hp(30, 30), [shield(), shield()]);
    expect(blockingShields(preparePf2eActor(actor), 'ru').map(({ hint }) => hint)).toEqual([
      'Твёрдость: 5',
      'Твёрдость: 5',
    ]);
  });

  it('blocks with the chosen shield when the creature has raised any', () => {
    const spare = shield({ hardness: 3 });
    const damage = roll('12[slashing]');
    const both = hit(
      make('character', hp(30, 30), [shield(), spare, raisedShieldEffect()]),
      damage,
      {
        shieldBlock: spare.id,
      },
    );
    expect(both).toMatchObject({ applied: 9, warnings: [] });
    const shields = both.actorItemsPatch?.filter((it) => it.type === 'shield');
    expect(shields?.map((it) => (it.system.hp as { value: number }).value)).toEqual([20, 11]);
    const none = make('character', hp(30, 30), [shield(), spare]);
    expect(hit(none, damage, { shieldBlock: spare.id }).warnings).toEqual([
      'Рин не поднял свой щит.',
    ]);
  });

  it('is weakened by the hardness of an object', () => {
    const trap = make('hazard', {
      attributes: { hp: { value: 30, max: 30, temp: 0 }, hardness: 8 },
    });
    const result = hit(trap, roll('12[slashing]'));
    expect(result.applied).toBe(4);
    expect(result.details).toEqual(['Уменьшено: твёрдость −8']);
    const adamantine = hit(trap, roll('12[slashing,adamantine]'));
    expect(adamantine.applied).toBe(8);
    expect(adamantine.details).toEqual(['Уменьшено: половина твёрдости −4']);
  });

  it('does nothing to a hazard without hit points', () => {
    const trap = make('hazard', { attributes: { hp: { value: 0, max: 0, temp: 0 }, hardness: 0 } });
    const result = hit(trap, roll('12[slashing]'));
    expect(result.text).toBe('{actor} не получает урона.');
    expect(result.undo).toBeNull();
  });

  it('knows whom vitality and void damage hurt', () => {
    const living = make('npc', hp(20, 20));
    const undead = make('npc', {
      attributes: { hp: { value: 20, max: 20, temp: 0, negativeHealing: true } },
      traits: { value: ['undead'] },
    });
    expect(hit(living, roll('6[vitality]')).applied).toBe(0);
    expect(hit(undead, roll('6[vitality]')).applied).toBe(6);
    expect(hit(living, roll('6[void]')).applied).toBe(6);
    expect(hit(undead, roll('6[void]')).applied).toBe(0);
  });

  it('starts persistent damage', () => {
    const who = make('character', hp(30, 30));
    const both = hit(who, roll('{4[slashing],1d6[persistent,fire]}'), {
      outcome: 'criticalSuccess',
    });
    expect(both.text).toBe('{actor} получает 4 урона.');
    expect(both.persistent).toEqual(['1d6 продолжительного урона (огонь)']);
    expect(systemAfter(both).persistentDamage).toMatchObject([
      { damageType: 'fire', criticalHit: true },
    ]);
    const only = hit(who, roll('1d4[bleed]'));
    expect(only.text).toMatch(/^\{actor\} начинает получать 1d4 /);
    expect(only.persistent).toEqual([]);
    expect(only.applied).toBe(0);
    expect(systemAfter(only).conditions['persistent-damage']).toBe(true);
  });
});

describe('at zero hit points', () => {
  const max = (side(make('character', hp(10, 10))).actor!.system.derived as { maxHp: number })
    .maxHp;
  const hero = (rest: Record<string, unknown> = {}) =>
    make('character', { ...hp(max, max), ...rest });

  it('a character is dying, a common enemy is dead', () => {
    const fallen = hit(hero(), roll(`${max}[slashing]`));
    expect(fallen.hpAfter).toBe(0);
    expect(systemAfter(fallen).conditions).toMatchObject({ dying: 1, unconscious: true });
    expect(
      systemAfter(hit(hero(), roll(`${max}[slashing]`), { outcome: 'criticalSuccess' })).conditions[
        'dying'
      ],
    ).toBe(2);
    const mercy = systemAfter(hit(hero(), max, { options: ['item:trait:nonlethal'] })).conditions;
    expect(mercy['dying']).toBeUndefined();
    expect(mercy['unconscious']).toBe(true);

    const goblin = make('npc', hp(6, 6), [], { actorLink: false });
    expect(systemAfter(hit(goblin, roll('10[slashing]'))).conditions).toEqual({});
    const nursed = hit(goblin, roll('10[slashing]'), {
      getSetting: (key) => (key === 'actorsDeadAtZero' ? 'neither' : undefined),
    });
    expect(systemAfter(nursed).conditions['dying']).toBe(1);
    expect(nursed.tokenDeltaPatch).toBeDefined();
  });

  it('massive damage and death effects kill at once', () => {
    const massive = hit(hero(), roll(`${max * 2}[slashing]`));
    expect(massive.instantDeath).toBe(true);
    expect(massive.text).toContain('Немедленно погибает из-за массированного урона.');
    expect(systemAfter(massive).conditions['dying']).toBeUndefined();

    const options = ['item:trait:death'];
    expect(hit(hero(), roll(`${max}[void]`), { options }).text).toContain('из-за эффекта смерти');
    expect(hit(hero(), roll('1[void]'), { options }).instantDeath).toBe(false);
    const warded = hero({
      attributes: {
        hp: { value: max, max, temp: 0 },
        iwr: { immunities: [{ type: 'death-effects' }], weaknesses: [], resistances: [] },
      },
    });
    expect(hit(warded, roll(`${max}[void]`), { options }).instantDeath).toBe(false);

    const dust = hit(hero(), roll(`${max}[force]`), {
      options: ['item:type:spell', 'item:slug:disintegrate'],
    });
    expect(dust.text).toContain('пыль');
    const zombie = make('npc', { ...hp(20, 20), traits: { value: ['undead', 'zombie'] } });
    expect(hit(zombie, roll('20[slashing]')).text).toContain('Существо уничтожено.');
  });

  it('the dead take no more', () => {
    const corpse = make('npc', hp(0, 20));
    expect(hit(corpse, roll('10[slashing]')).text).toBe('{actor} не получает урона.');
  });

  it('a troop loses its segments', () => {
    const troop = make('npc', { ...hp(30, 30), traits: { value: ['troop'] } });
    expect(hit(troop, roll('5[slashing]')).text).not.toContain('порога');
    expect(hit(troop, roll('10[slashing]')).text).toContain('осталось сегментов: 3');
    expect(hit(troop, roll('20[slashing]')).text).toContain('осталось сегментов: 2');
  });
});

describe('undo', () => {
  it('gives back the difference and keeps what happened since', () => {
    const item = shield();
    const who = make('character', { attributes: { hp: { value: 30, max: 30, temp: 3 } } }, [
      item,
      raisedShieldEffect(),
    ]);
    const result = hit(who, roll('{12[slashing],1d6[persistent,fire]}'), { shieldBlock: true });
    const hurt = after(who, result);
    // Healed by two in the meantime
    const healed = after(hurt, hit(hurt, -2));
    const undone = undoDamage({ target: side(healed), undo: result.undo!, locale: 'ru' });
    const system = undone.actorSystemPatch as ReturnType<typeof systemAfter>;
    const cap = (side(who).actor!.system.derived as { maxHp: number }).maxHp;
    expect(undone.hpAfter).toBe(Math.min(cap, result.hpAfter + 2 + 4));
    expect(system.attributes.hp.temp).toBe(3);
    expect(system.persistentDamage).toEqual([]);
    expect(system.conditions['persistent-damage']).toBeUndefined();
    expect(undone.actorItemsPatch?.[0]?.system.hp).toMatchObject({ value: 20 });
    expect(undone.message).toBe('Урон, нанесённый Рин, отменён.');
  });

  it('takes dying back with the blow', () => {
    const who = make('character', hp(5, 30));
    const result = hit(who, roll('9[slashing]'));
    expect(systemAfter(result).conditions['dying']).toBe(1);
    const undone = undoDamage({ target: side(after(who, result)), undo: result.undo! });
    const system = undone.actorSystemPatch as ReturnType<typeof systemAfter>;
    expect(undone.hpAfter).toBe(5);
    expect(system.conditions).toEqual({});
  });
});
