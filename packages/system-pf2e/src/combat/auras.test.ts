import { describe, expect, it } from 'vitest';
import { processRuleElements } from '../rules/elements/index.js';
import { pf2eAuraToTokenAura } from './auras.js';

const FEAR = 'Compendium.pf2e.bestiary-effects.Item.Effect: Fear';
const HOPE = 'Compendium.pf2e.spell-effects.Item.Spell Effect: Bless';

const auras = (...rules: Record<string, unknown>[]) =>
  processRuleElements({
    actorLevel: 6,
    abilities: {},
    rollOptions: new Set(),
    batches: rules.map((rule, i) => ({
      source: `item:${i}`,
      itemName: 'Banner',
      rules: [{ key: 'Aura', slug: 'banner', ...rule }],
    })),
  }).auras;

describe('aura rules', () => {
  it('have the defaults of Foundry', () => {
    expect(auras({ radius: 13, traits: ['Mental', 'aura', 'emotion'] })[0]).toEqual({
      slug: 'banner',
      label: 'Banner',
      radius: 15,
      traits: ['emotion', 'mental'],
      level: null,
      effects: [],
      appearance: {
        border: { color: '#000000', alpha: 0.75 },
        highlight: { color: 'user-color', alpha: 0.25 },
        texture: null,
      },
      sources: ['item:0'],
    });
  });

  it('hold no saving throw, and enemies get their effects without the source', () => {
    const save = { type: 'will', dc: 20 };
    const [aura] = auras({ radius: 15, effects: [{ uuid: FEAR, affects: 'enemies', save }] });
    expect(aura!.effects).toEqual([
      {
        uuid: FEAR,
        affects: 'enemies',
        includesSelf: false,
        removeOnExit: true,
        events: ['enter'],
        predicate: [],
      },
    ]);
  });

  it('are off while their condition does not hold: a blessing is not handed on', () => {
    expect(auras({ radius: 15, predicate: [{ or: [] }] })).toEqual([]);
    expect(auras({ radius: 15, predicate: ['self:signature:someone-else'] })).toEqual([]);
    expect(auras({ radius: 15, predicate: [{ and: [] }] })).toHaveLength(1);
  });

  it('without a slug are named after their items, so those of two items stay apart', () => {
    const batches = ['Banner', 'Lantern'].map((itemName) => ({
      source: `item:${itemName}`,
      itemName,
      itemSlug: itemName.toLowerCase(),
      rules: [{ key: 'Aura', radius: 10 }],
    }));
    const found = processRuleElements({
      actorLevel: 1,
      abilities: {},
      rollOptions: new Set(),
      batches,
    }).auras;
    expect(found.map(({ slug, label }) => [slug, label])).toEqual([
      ['banner', 'Banner'],
      ['lantern', 'Lantern'],
    ]);
  });

  it('with the same slug become one, or the last takes the place', () => {
    const first = { radius: 10, traits: ['mental'], effects: [{ uuid: HOPE }] };
    const second = {
      radius: 30,
      traits: ['fear'],
      effects: [{ uuid: FEAR }, { uuid: HOPE, removeOnExit: false }],
    };
    const [merged, ...others] = auras(first, second);
    expect(others).toEqual([]);
    expect(merged).toMatchObject({
      radius: 30,
      traits: ['fear', 'mental'],
      effects: [{ uuid: FEAR }, { uuid: HOPE, removeOnExit: false }],
      sources: ['item:0', 'item:1'],
    });
    expect(auras(first, { ...second, mergeExisting: false })).toMatchObject([
      { traits: ['fear'], sources: ['item:1'] },
    ]);
  });

  it('are drawn in the colour of the player, with a border and a picture of their own', () => {
    const texture = { src: 'fire.webm', scale: 1.5, translation: { x: 4, y: -2 }, loop: false };
    const [aura] = auras({
      radius: 20,
      appearance: { border: null, highlight: { alpha: 0.4 }, texture },
    });
    const look = { isAlly: true, userColor: '#3366ff' };
    expect(pf2eAuraToTokenAura(aura!, look)).toMatchObject({
      color: '#3366ff',
      opacity: 0.4,
      visibility: 'all',
      look: {
        border: null,
        texture: { src: 'fire.webm', scale: 1.5, x: 4, y: -2, loop: false, playbackRate: 1 },
      },
    });
    expect(pf2eAuraToTokenAura(aura!, { isAlly: false })).toMatchObject({
      color: '#43dfdf',
      visibility: 'gm',
    });
  });
});
