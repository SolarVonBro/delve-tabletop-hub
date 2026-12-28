import { describe, expect, it } from 'vitest';
import { settledChange } from './settledChange.js';

type Raw = Record<string, unknown>;
const traits = (...value: string[]) => ({ value, rarity: 'common' });

describe('a change of a feat', () => {
  const change = (own: Raw, patch: Raw): Raw =>
    settledChange('feat', { category: 'class', level: 1, traits: traits(), ...own }, patch);

  it('makes a feature something that is not taken', () => {
    expect(change({ maxTakable: 3, onlyLevel1: true }, { category: 'classfeature' })).toMatchObject(
      {
        maxTakable: 1,
        onlyLevel1: false,
      },
    );
  });

  it('marks a calling and unmarks it again', () => {
    const calling = change({ traits: traits('uncommon') }, { category: 'calling' });
    expect(calling.traits).toMatchObject({ value: ['calling', 'mythic', 'uncommon'] });
    const back = change({ category: 'calling', traits: traits('calling') }, { category: 'class' });
    expect(back.traits).toMatchObject({ value: [] });
  });

  it('leaves a lineage only to feats of ancestries', () => {
    const own = { category: 'ancestry', traits: traits('lineage') };
    expect(change(own, { category: 'general' }).traits).toMatchObject({ value: [] });
    expect(change(own, { maxTakable: 4 })).toMatchObject({ maxTakable: 1 });
  });

  it('counts actions only of what takes them', () => {
    expect(change({ actions: 2 }, { actionType: 'free' }).actions).toBeNull();
    expect(change({ actionType: 'action' }, { actions: 9 }).actions).toBe(3);
    expect(settledChange('spell', {}, { actions: 9 })).toEqual({ actions: 9 });
  });

  it('keeps the time of an effect together with its unit', () => {
    const time = (value: number, unit: string, expiry: string | null = null) =>
      settledChange('effect', {}, { duration: { value, unit, expiry } }).duration;
    expect(time(3, 'unlimited', 'turn-end')).toEqual({
      value: -1,
      unit: 'unlimited',
      expiry: null,
    });
    expect(time(-1, 'rounds')).toEqual({ value: 1, unit: 'rounds', expiry: 'turn-start' });
    expect(time(2, 'hours', 'turn-end')).toMatchObject({ value: 2, expiry: 'turn-end' });
    expect(time(-1, 'encounter')).toMatchObject({ value: -1, expiry: null });
  });

  it('keeps the value of a counter within its labels or its range', () => {
    const badge = (own: Record<string, unknown>) =>
      settledChange('effect', {}, { badge: { type: 'counter', value: 3, ...own } }).badge;
    expect(badge({ max: 2 })).toEqual({ type: 'counter', value: 2, max: 2 });
    expect(badge({ min: 5, max: null })).toEqual({ type: 'counter', value: 5, min: 5 });
    expect(badge({ labels: ['a', 'b'], max: 9, loop: true })).toEqual({
      type: 'counter',
      value: 2,
      labels: ['a', 'b'],
      loop: true,
    });
    expect(badge({ labels: [], loop: true })).toEqual({ type: 'counter', value: 3 });
    expect(badge({ type: 'value', max: 2 })).toMatchObject({ value: 3 });
    expect(settledChange('effect', {}, { badge: null })).toEqual({ badge: null });
  });

  it('takes the level from an activity of a kingdom', () => {
    const own = { category: 'kingdom-feat', level: 7 };
    expect(settledChange('campaignFeature', own, { category: 'kingdom-activity' }).level).toBe(1);
    expect(
      settledChange('campaignFeature', own, { category: 'army-tactic' }).level,
    ).toBeUndefined();
  });

  it('leaves an attack one range, and a thrown one that of its trait', () => {
    const own = { traits: traits(), rangeIncrement: 30, rangeMax: null, weaponType: 'ranged' };
    const none = { rangeIncrement: null, rangeMax: null, weaponType: 'melee' };
    expect(settledChange('melee', own, { rangeMax: 60 })).toMatchObject({ rangeIncrement: null });
    expect(settledChange('melee', own, { rangeIncrement: null })).toEqual(none);
    expect(settledChange('melee', own, { traits: traits('thrown-20') })).toMatchObject(none);
    expect(settledChange('melee', own, { traits: traits('agile') })).toEqual({
      traits: traits('agile'),
    });
  });
});
