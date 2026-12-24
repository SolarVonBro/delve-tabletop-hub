import { describe, expect, it } from 'vitest';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import { resolveTokenHpState } from './tokenResourceSync';
import { describeTokenText, readTokenTextState, tokenTextChanges } from './tokenTexts';

const effect = (id: string, name: string, extra: Partial<ItemDocument> = {}): ItemDocument =>
  createDocument('Item', { id, name, type: 'effect', system: {}, ...extra });

function look(
  input: { hp?: number; temp?: number; level?: number; status?: string[]; items?: ItemDocument[] },
  auraConditions: string[] = [],
) {
  const actor: ActorDocument = createDocument('Actor', {
    id: 'a',
    name: 'Ezren',
    type: 'character',
    items: input.items ?? [],
    system: {
      details: { level: { value: input.level ?? 1 } },
      attributes: { hp: { value: input.hp ?? 20, max: 20, temp: input.temp ?? 0 } },
    },
  });
  const token = createDocument('Token', {
    id: 't',
    name: 'Ezren',
    actorId: 'a',
    actorLink: true,
    statusEffects: input.status ?? [],
  });
  return readTokenTextState(token, actor, resolveTokenHpState(token, actor), {
    isCondition: (slug) => slug !== 'dead',
    isAuraCondition: (slug) => auraConditions.includes(slug),
  });
}

const rules = { damaged: false, playerOwned: false, inCombat: false, showEffects: true };
const entriesOf = (...args: Parameters<typeof tokenTextChanges>) =>
  tokenTextChanges(...args).map((change) => change.entry);

describe('texts over tokens', () => {
  it('tells applied damage over anyone, other Hit Point changes only for characters of players', () => {
    const [before, after] = [look({ hp: 20, temp: 3 }), look({ hp: 15 })];
    expect(entriesOf(before, after, { ...rules, damaged: true })).toEqual([
      { kind: 'hp', amount: -8, share: 0.4 },
    ]);
    expect(entriesOf(before, after, rules)).toEqual([]);
    expect(entriesOf(before, after, { ...rules, playerOwned: true })).toEqual([
      { kind: 'hp', amount: -5, share: 0.25 },
    ]);
    // A new level changes the Hit Points without any damage
    expect(entriesOf(before, look({ hp: 15, level: 2 }), { ...rules, playerOwned: true })).toEqual([]);
  });

  it('tells conditions that come, go and change their value', () => {
    const before = look({ status: ['prone', 'frightened:2'] });
    const after = look({ status: ['frightened:1', 'sickened:1', 'dead'] });
    expect(entriesOf(before, after, rules)).toEqual([
      { kind: 'effect', added: false, name: 'prone', slug: 'prone', value: undefined },
      { kind: 'effect', added: false, name: 'frightened', slug: 'frightened', value: 1 },
      { kind: 'effect', added: true, name: 'sickened', slug: 'sickened', value: 1 },
    ]);
    expect(entriesOf(before, after, { ...rules, showEffects: false })).toEqual([]);
  });

  it('tells effects, marks unidentified ones and keeps auras quiet out of combat', () => {
    const aura = effect('x', 'Effect: Bless', { flags: { pf2e: { aura: { slug: 'bless' } } } });
    const curse = effect('c', 'Curse', { system: { unidentified: true } });
    const after = look({ items: [aura, curse], status: ['frightened:1'] }, ['frightened']);
    expect(tokenTextChanges(look({}), after, rules)).toEqual([
      { entry: expect.objectContaining({ name: 'Curse', added: true }), unidentified: true },
    ]);
    expect(entriesOf(look({}), after, { ...rules, inCombat: true })).toHaveLength(3);
  });

  it('names conditions in the language of the viewer', () => {
    const name = (): string => 'Испуг';
    expect(
      describeTokenText({ kind: 'effect', added: true, name: 'frightened', slug: 'frightened', value: 2 }, name),
    ).toMatchObject({ text: '+ Испуг 2', style: { direction: 'up' } });
    expect(describeTokenText({ kind: 'hp', amount: -4, share: 0.5 }, name)).toMatchObject({
      text: '−4',
      style: { fontSize: 32 },
    });
  });
});
