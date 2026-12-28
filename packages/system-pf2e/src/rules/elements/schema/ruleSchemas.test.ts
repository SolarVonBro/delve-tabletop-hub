import { describe, expect, it } from 'vitest';
import {
  PF2E_RULE_KEYS,
  changedRule,
  defaultPriority,
  fieldValue,
  ruleFailures,
  settledRule,
  type RawRule,
} from './index.js';

const pathsOf = (rule: RawRule): string[] => ruleFailures(rule).map((failure) => failure.path);

describe('schemas of rule elements', () => {
  it('has a name, a priority and a form for every key', () => {
    expect(PF2E_RULE_KEYS).toHaveLength(40);
    for (const key of PF2E_RULE_KEYS) expect(defaultPriority({ key })).toBeTypeOf('number');
  });

  it('takes the priority of a value from the way it is changed', () => {
    const like = (mode: string): number => defaultPriority({ key: 'ActiveEffectLike', mode });
    expect(['multiply', 'add', 'downgrade', 'upgrade', 'override'].map(like)).toEqual([
      10, 20, 30, 40, 50,
    ]);
    expect(defaultPriority({ key: 'FlatModifier' })).toBe(100);
  });

  it('says what is wrong with a field, and with fields that do not go together', () => {
    expect(ruleFailures({ key: 'GrantItem' })).toEqual([
      { path: 'uuid', ru: 'не задано', en: 'may not be undefined' },
    ]);
    expect(pathsOf({ key: 'Aura', slug: 'a', radius: 15, effects: [{ affects: 'all' }] })).toEqual([
      'effects.0.uuid',
    ]);
    expect(pathsOf({ key: 'FlatModifier', selector: 'ac', value: 1 })).toEqual([]);
    // Only one message without a path: the fields are right, their combination is not
    expect(pathsOf({ key: 'FlatModifier', selector: 'ac' })).toEqual(['']);
  });

  it('knows nothing about an unknown key', () => {
    expect(ruleFailures({ key: 'Nothing' })).toEqual([]);
    expect(settledRule({ key: 'Nothing', a: 1 })).toEqual({ key: 'Nothing', a: 1 });
  });

  it('reads what a field that is left out means', () => {
    const aura = { key: 'Aura', slug: 'a', radius: 10 };
    expect(fieldValue(aura, 'appearance.highlight.color')).toBe('user-color');
    expect(fieldValue(aura, 'appearance.border.alpha')).toBe(0.75);
    expect(fieldValue(aura, 'mergeExisting')).toBe(true);
    expect(fieldValue({ key: 'TokenLight', value: {} }, 'value.angle')).toBe(360);
  });

  it('changes one field, keeps the others and leaves out what is the default', () => {
    const rule = { key: 'Aura', slug: 'a', radius: 10 };
    const red = changedRule(rule, { 'appearance.highlight.color': '#ff0000' });
    expect(red).toMatchObject({ appearance: { highlight: { color: '#ff0000' } } });
    expect(rule).toEqual({ key: 'Aura', slug: 'a', radius: 10 });
    expect(changedRule(red, { 'appearance.highlight.color': 'user-color' })).toEqual(rule);
    expect(changedRule(rule, { mergeExisting: false })).toEqual({ ...rule, mergeExisting: false });
    expect(changedRule({ ...rule, priority: 7 }, { priority: undefined })).toEqual(rule);
  });
});
