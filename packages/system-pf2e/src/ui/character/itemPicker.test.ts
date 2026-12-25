import { describe, expect, it } from 'vitest';
import type { Pf2eCompendiumEntry } from '../../compendium/index.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { pickerItems } from './itemPicker.js';

const entry = (nameEn: string, more: Record<string, unknown> = {}): Pf2eCompendiumEntry =>
  ({
    id: nameEn,
    nameEn,
    nameRu: `${nameEn} (ru)`,
    rarity: 'common',
    source: 'Player Core',
    traits: [],
    system: {},
    ...more,
  }) as unknown as Pf2eCompendiumEntry;

describe('choice of an ancestry, a heritage, a class', () => {
  const dwarf = createPf2eItem('ancestry', 'Dwarf', { slug: 'dwarf' });
  const hero = createPf2eActor('character', 'Hero', {}, [dwarf]);

  it('offers the heritages of the ancestry first, then those that fit any', () => {
    const list = pickerItems(
      'heritage',
      hero,
      [
        entry('Aiuvarin'),
        entry('Forge Dwarf', { system: { ancestrySlug: 'dwarf' } }),
        entry('Skilled Human', { system: { ancestrySlug: 'human' } }),
      ],
      [],
      'en',
    );
    expect(list.map((it) => [it.name, it.versatile])).toEqual([
      ['Forge Dwarf', false],
      ['Aiuvarin', true],
    ]);
  });

  it('goes by rarity and name, with the items of the world and without eidolons', () => {
    const own = createPf2eItem('class', 'Bard of the world');
    const list = pickerItems(
      'class',
      hero,
      [
        entry('Wizard'),
        entry('Beast', { traits: ['eidolon'] }),
        entry('Alchemist', { rarity: 'rare' }),
      ],
      [own, dwarf],
      'ru',
    );
    expect(list.map((it) => [it.ref, it.otherName, it.world])).toEqual([
      [`Item.${own.id}`, '', true],
      ['Wizard', 'Wizard', false],
      ['Alchemist', 'Alchemist', false],
    ]);
  });
});
