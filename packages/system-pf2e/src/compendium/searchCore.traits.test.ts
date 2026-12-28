import { describe, expect, it } from 'vitest';
import { CompendiumSearchCore, matchesEntryQuery, type Pf2eCompendiumEntry } from './index.js';
import { makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';

const entries: Pf2eCompendiumEntry[] = [
  makeCompendiumEntry(1, { id: 'fire-attack', traits: ['fire', 'attack'] }),
  makeCompendiumEntry(2, { id: 'fire-only', traits: ['fire'] }),
  makeCompendiumEntry(3, { id: 'cold-only', traits: ['cold'] }),
  makeCompendiumEntry(4, { id: 'cold-attack', traits: ['cold', 'attack'] }),
  makeCompendiumEntry(5, { id: 'water-only', traits: ['water'] }),
  makeCompendiumEntry(6, { id: 'fire-cold', traits: ['fire', 'cold'] }),
  makeCompendiumEntry(7, { id: 'fire-cold-attack', traits: ['fire', 'cold', 'attack'] }),
];
const core = new CompendiumSearchCore(entries);
const ids = (query: Parameters<CompendiumSearchCore['search']>[0]) =>
  core.search(query).entries.map((entry) => entry.id).sort();

describe('CompendiumSearchCore trait exclusion semantics', () => {
  it('excludes a single omitted trait regardless of AND/OR', () => {
    expect(ids({ omitTraits: ['attack'] })).toEqual([
      'cold-only',
      'fire-cold',
      'fire-only',
      'water-only',
    ]);
    expect(ids({ traits: ['fire', 'cold'], traitMode: 'or', omitTraits: ['attack'] })).toEqual([
      'cold-only',
      'fire-cold',
      'fire-only',
    ]);
  });

  it('excludes several omitted traits together', () => {
    expect(ids({ omitTraits: ['attack', 'water'] })).toEqual([
      'cold-only',
      'fire-cold',
      'fire-only',
    ]);
  });

  it('applies AND inclusion and exclusion together', () => {
    expect(ids({ traits: ['fire', 'cold'], traitMode: 'and', omitTraits: ['attack'] })).toEqual([
      'fire-cold',
    ]);
  });

  it('applies OR inclusion and exclusion together', () => {
    expect(ids({ traits: ['fire', 'cold'], traitMode: 'or', omitTraits: ['attack'] })).toEqual([
      'cold-only',
      'fire-cold',
      'fire-only',
    ]);
  });

  it('supports exclusion-only queries without an include list', () => {
    expect(ids({ omitTraits: ['fire', 'cold'] })).toEqual(['water-only']);
    const result = core.search({ omitTraits: ['attack'], limit: 100 });
    expect(result.totalMatches).toBe(4);
    for (const entry of result.entries) {
      expect(entry.traits).not.toContain('attack');
    }
  });

  it('keeps matchesEntryQuery consistent with the shared facet matcher', () => {
    const query = {
      traits: ['fire', 'cold'],
      traitMode: 'or' as const,
      omitTraits: ['attack'],
    };
    expect(matchesEntryQuery(entries[0]!, query)).toBe(false);
    expect(matchesEntryQuery(entries[1]!, query)).toBe(true);
    expect(matchesEntryQuery(entries[2]!, query)).toBe(true);
    expect(matchesEntryQuery(entries[3]!, query)).toBe(false);
    expect(matchesEntryQuery(entries[4]!, query)).toBe(false);
    expect(matchesEntryQuery(entries[5]!, query)).toBe(true);
    expect(matchesEntryQuery(entries[6]!, query)).toBe(false);
  });
});
