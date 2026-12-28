import { describe, expect, it } from 'vitest';
import type { ItemDocument } from '@delve/shared';
import { createPf2eItem } from '../schemas/index.js';
import { itemCard } from '../hud/itemCards.js';
import {
  addHeightenLevel,
  addVariant,
  areaLabel,
  freeRanks,
  loadSpell,
  moveHeightenLevel,
  patchHeightenLevel,
  ritualChecks,
  sortVariants,
  spellPreamble,
  spellTerms,
  startingValue,
  variantItem,
  withoutDamagePart,
  withVariantItem,
} from './index.js';

const part = (formula: string, type = 'fire') => ({
  formula,
  type,
  category: null,
  materials: [],
  kinds: ['damage'],
  applyMod: false,
});
const spell = (system: Record<string, unknown>): ItemDocument =>
  createPf2eItem('spell', 'Blast', { rank: 3, time: '2', ...system } as never);
const patched = (item: ItemDocument, system: Record<string, unknown>): ItemDocument => ({
  ...item,
  system: { ...item.system, ...system },
});

describe('variants of a spell', () => {
  const blast = spell({
    range: '60 feet',
    damage: { '0': part('6d6'), '1': part('1d6', 'cold') },
    heightening: { type: 'interval', interval: 1, damage: { '0': '2d6', '1': '1' } },
    traits: { value: ['fire'], rarity: 'common' },
    variants: [{ id: 'v', name: '', sort: 1, system: {} }],
  });

  it('keep only what differs from the spell', () => {
    const opened = variantItem(blast, 'v')!;
    expect(withVariantItem(blast, 'v', opened).system.variants).toEqual([
      { id: 'v', name: '', sort: 1, system: {} },
    ]);

    const edited = patched(opened, {
      range: 'touch',
      traits: { value: ['cold'], rarity: 'common' },
      damage: { '0': { ...part('6d6'), type: 'cold' } },
      heightening: { type: 'interval', interval: 1, damage: { '0': '2d6' } },
    });
    const saved = withVariantItem(blast, 'v', { ...edited, name: 'Cold Blast' });
    expect(saved.system.variants).toEqual([
      {
        id: 'v',
        name: 'Cold Blast',
        sort: 1,
        system: {
          range: 'touch',
          traits: ['cold'],
          damage: { '0': { type: 'cold' }, '1': null },
          heightening: { type: 'interval', interval: 1, damage: { '1': '' } },
        },
      },
    ]);
    // Opened again it is what was saved, and cast it deals its own damage
    expect(variantItem(saved, 'v')!.system).toMatchObject({ range: 'touch', rules: [] });
    const loaded = loadSpell(saved, { variantId: 'v', rank: 4 });
    expect(loaded.damage).toEqual({ '0': { ...part('8d6'), type: 'cold' } });
  });

  it('are added at the end and sorted by hand', () => {
    const two = patched(blast, { variants: addVariant(blast, 'w') });
    expect(addVariant(two, 'x').map((it) => it.id)).toEqual(['v', 'w', 'x']);
    expect(sortVariants(two, 'w', 'v').map(({ id, sort }) => [id, sort])).toEqual([
      ['w', 1],
      ['v', 2],
    ]);
  });
});

describe('heightening at fixed ranks', () => {
  const blast = spell({
    area: { value: 10, type: 'burst' },
    damage: { '0': part('6d6'), '1': part('1d6', 'cold') },
  });
  const at = (item: ItemDocument, heightening: unknown): ItemDocument =>
    patched(item, { heightening });

  it('goes on from the last rank and starts with the value before it', () => {
    const four = at(blast, addHeightenLevel(blast));
    expect(freeRanks(four)).toEqual([5, 6, 7, 8, 9, 10]);
    const big = at(four, patchHeightenLevel(four, 4, { area: { value: 30, type: 'burst' } }));
    expect(startingValue(big, 'area')).toEqual({ value: 30, type: 'burst' });
    expect(startingValue(spell({}), 'area')).toEqual({ value: 5, type: 'burst' });
    const moved = at(big, moveHeightenLevel(big, 4, 7));
    expect(loadSpell(moved, { rank: 6 }).area?.value).toBe(10);
    expect(loadSpell(moved, { rank: 7 }).area?.value).toBe(30);
    expect(patchHeightenLevel(moved, 7, { area: undefined })).toEqual({
      type: 'fixed',
      levels: { '7': {} },
    });
  });

  it('forgets a removed part, unless a rank brings it whole', () => {
    const layers = {
      type: 'fixed',
      levels: {
        '4': { damage: { '0': { formula: '8d6' }, '1': { formula: '2d6' } } },
        '5': { damage: { '1': part('3d6', 'cold') } },
      },
    };
    expect(withoutDamagePart(at(blast, layers), '1')).toMatchObject({
      damage: { '0': { formula: '6d6' } },
      heightening: {
        levels: {
          '4': { damage: { '0': { formula: '8d6' } } },
          '5': { damage: { '1': part('3d6', 'cold') } },
        },
      },
    });
  });
});

describe('what follows from the kind of a spell', () => {
  it('leaves a ritual without damage, defense and traditions', () => {
    const ritual = spell({
      isRitual: true,
      ritual: { primary: 'Religion (expert)', secondary: 'Medicine', casters: 2 },
      time: '1 day',
      cost: 'rare oils',
      traditions: ['divine'],
      defenseSave: 'will',
      damage: { '0': part('6d6') },
    });
    expect(loadSpell(ritual)).toMatchObject({ damage: {}, defenseSave: null, traditions: [] });
    expect(spellPreamble(loadSpell(ritual), 'en', { traditions: true })).toBe(
      '<p><strong>Cast</strong> 1 day; <strong>Cost</strong> rare oils; ' +
        '<strong>Secondary Casters</strong> 2</p>' +
        '<p><strong>Primary Check</strong> Religion (expert); ' +
        '<strong>Secondary Checks</strong> Medicine</p><hr />',
    );
  });

  it('makes attack spells against AC and long ones for exploration', () => {
    const attack = spell({ traits: { value: ['attack'], rarity: 'common' } });
    expect(loadSpell(attack).defensePassive).toBe('ac');
    expect(loadSpell(spell({ time: '10 minutes' })).traits).toEqual(['exploration']);
    expect(loadSpell(spell({ time: 'reaction' })).traits).toEqual([]);
  });

  it('does not roll a part without a formula', () => {
    expect(loadSpell(spell({ damage: { '0': part('') } })).damage).toEqual({});
  });
});

describe('the lines before the text of a spell', () => {
  it('speak the language of the sheet', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['touch', 'касание'],
      ['30 feet', '30 фт'],
      ['1 minute', '1 минута'],
      ['10 minutes', '10 минут'],
      ['up to 1 minute', 'до 1 минуты'],
      ['3 rounds', '3 раунда'],
      ['1 creature', '1 существо'],
      ['up to 10 creatures', 'до 10 существ'],
      ['1 willing creature', '1 согласное существо'],
      ['1 creature or object', '1 существо или предмет'],
      ['until the end of your next turn', 'до конца вашего следующего хода'],
      ['until your next daily preparations', 'до вашей следующей ежедневной подготовки'],
      ['1 mile', '1 миля'],
      ['1 willing living creature or 1 undead', '1 согласное живое существо или 1 нежить'],
      ['2 to 2 rounds', 'от 2 действий до 2 раундов'],
      // Nothing is told half in one language and half in the other
      ['1 creature whose true name you know', '1 creature whose true name you know'],
      ['1-mile radius circle centered on you', '1-mile radius circle centered on you'],
    ];
    expect(cases.map(([en]) => spellTerms(en, 'ru'))).toEqual(cases.map(([, ru]) => ru));
    expect(spellTerms('30 feet', 'en')).toBe('30 feet');
    expect(ritualChecks('Arcana (master), Nature (master), or Religion (master)', 'ru')).toBe(
      'Мистицизм (мастер), Природа (мастер) или Религия (мастер)',
    );
    expect(ritualChecks('Occultism or Warfare Lore', 'ru')).toBe('Occultism or Warfare Lore');
  });

  it('name areas, defenses and the time a spell is sustained', () => {
    expect(areaLabel({ value: 5280, type: 'emanation' }, 'en')).toBe('1-mile emanation');
    const wall = spell({
      area: { value: 20, type: 'burst' },
      heightening: { type: 'interval', interval: 1, area: 5 },
      defenseSave: 'reflex',
      basicSave: true,
      sustained: true,
      duration: '1 minute',
      target: 'a <b>foe</b>',
    });
    const html = spellPreamble(loadSpell(wall, { rank: 4 }), 'en');
    expect(html).toContain('<em title="Base: 20-foot burst">25-foot burst</em>');
    expect(html).toContain('a &lt;b&gt;foe&lt;/b&gt;');
    expect(html).toContain('<strong>Defense</strong> Basic Reflex');
    expect(html).toContain('<strong>Duration</strong> sustained for up to 1 minute');
    expect(spellPreamble(loadSpell(wall), 'ru')).toContain('поддерживаемое, до 1 минуты');
    expect(spellPreamble(loadSpell(spell({})), 'en')).toBe('');
  });

  it('come to the chat with a spell that nobody casts', () => {
    const card = itemCard(spell({ range: 'touch', traditions: ['occult', 'arcane'] }), 'en');
    expect(card.content).toContain('<strong>Traditions</strong> arcane, occult');
    expect(card.content).toContain('<strong>Range</strong> touch');
    expect(card.actionCost).toBe('2');
  });
});
