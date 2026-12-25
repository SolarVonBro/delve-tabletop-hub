import { describe, expect, it } from 'vitest';
import type { ActorDocument } from '@delve/shared';
import type { PreparedCheck } from '@delve/sdk';
import { setsInitiative } from '../actions/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { excludedFromInitiative, initiativeRoll } from './initiative.js';
import { prepareCheck } from './prepareCheck.js';

const effect = (name: string, ...rules: Record<string, unknown>[]) =>
  createPf2eItem('effect', name, { slug: name.toLowerCase(), rules });

const hero = (...items: ActorDocument['items']): ActorDocument => {
  const actor = createPf2eActor('character', 'Hero', {
    details: { level: 3 },
    abilities: { str: 2, dex: 2, con: 2, int: 1, wis: 1, cha: 3 },
  });
  return { ...actor, items: [...actor.items, ...items] };
};

const roll = (actor: ActorDocument, chosen?: string) => {
  const { label, check } = initiativeRoll(actor, 'en', chosen)!;
  const plan = prepareCheck({
    check: check!,
    self: { actor, token: null },
    target: { actor: null, token: null },
    distance: null,
    flanking: false,
    locale: 'en',
  } as never) as PreparedCheck;
  const applied = plan.modifiers.filter((m) => m.enabled).map((m) => `${m.label} ${m.modifier}`);
  return { label, applied, total: plan.total, type: plan.settle({ total: 15, natural: 10 }).inspect?.type };
};

describe('initiative', () => {
  it('is not for minions, eidolons and loot', () => {
    const kind = (type: Parameters<typeof createPf2eActor>[0], traits: string[] = []) =>
      excludedFromInitiative(createPf2eActor(type, 'X', { traits: { value: traits } }), 'ru');
    expect(kind('familiar', ['minion'])).toBe('Прислужник');
    expect(kind('npc', ['undead', 'eidolon'])).toBe('Эйдолон');
    expect(kind('loot')).toBe('Сундук / Торговец');
    expect(kind('npc', ['undead'])).toBeNull();
  });

  it('is a check of the chosen statistic', () => {
    const perception = roll(hero());
    expect(perception).toMatchObject({ label: 'Initiative: Perception', type: 'initiative' });
    const actor = hero();
    actor.system.attributes = { ...(actor.system.attributes as object), initiativeStatistic: 'stealth' };
    expect(roll(actor)).toEqual({ ...roll(hero(), 'stealth') });
    expect(roll(actor).label).toBe('Initiative: Stealth');
  });

  it('counts what helps initiative only, and rules that ask about it', () => {
    const watcher = effect('Watcher', { key: 'FlatModifier', selector: 'initiative', type: 'circumstance', value: 2 });
    const ambush = effect('Ambush', {
      key: 'FlatModifier',
      selector: 'stealth',
      type: 'status',
      value: 1,
      predicate: ['check:type:initiative', 'check:statistic:base:stealth'],
    });
    const plain = roll(hero(), 'stealth').total;
    expect(roll(hero(watcher, ambush), 'stealth').total).toBe(plain + 3);
    expect(roll(hero(watcher, ambush)).total).toBe(roll(hero()).total + 2);
    const sneak = prepareCheck({
      check: { action: 'statistic', statistic: 'stealth' },
      self: { actor: hero(watcher, ambush), token: null },
      target: { actor: null, token: null },
      distance: null,
      flanking: false,
      locale: 'en',
    } as never) as PreparedCheck;
    expect(sneak.total).toBe(plain);
  });

  it('deafened creatures hear less: initiative by Perception, not by Stealth', () => {
    const deaf = hero();
    deaf.system.conditions = { deafened: true };
    expect(roll(deaf).total).toBe(roll(hero()).total - 2);
    expect(roll(deaf, 'stealth').total).toBe(roll(hero(), 'stealth').total);
  });

  it('is slower in ponderous armor, and much slower without the strength for it', () => {
    const armor = (strength: number) =>
      createPf2eItem('armor', 'Fortress Plate', {
        category: 'heavy',
        equipped: true,
        strength,
        checkPenalty: -3,
        traits: { value: ['ponderous'], rarity: 'common' },
      });
    const { total } = roll(hero());
    expect(roll(hero(armor(2))).total).toBe(total - 1);
    expect(roll(hero(armor(4))).total).toBe(total - 3);
  });

  it('belongs to creatures and complex hazards', () => {
    const npc = createPf2eActor('npc', 'Ogre', { attributes: { perception: 7, initiativeStatistic: 'perception' } });
    expect(roll(npc)).toMatchObject({ label: 'Initiative: Perception', total: 7 });
    const trap = (isComplex: boolean) =>
      createPf2eActor('hazard', 'Trap', { details: { isComplex }, attributes: { stealth: { value: 9, dc: 19 } } });
    expect(roll(trap(true))).toMatchObject({ label: 'Initiative: Stealth', total: 9 });
    expect(initiativeRoll(trap(false), 'en')).toBeNull();
  });

  it('needs no button that takes the check as initiative', () => {
    const { check } = initiativeRoll(hero(), 'en')!;
    expect(setsInitiative(check!, [])).toBe(false);
    expect(setsInitiative({ action: 'statistic', statistic: 'perception' }, [])).toBe(true);
  });
});
