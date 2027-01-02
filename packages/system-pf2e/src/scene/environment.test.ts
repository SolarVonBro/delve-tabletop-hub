import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { preparePf2eActor } from '../actors/index.js';
import { PF2E_REGION_BEHAVIORS, placeRollOptions } from './environment.js';

const environment = (mode: string, ...environmentTypes: string[]) => ({
  type: 'environment',
  config: { mode, environmentTypes },
});
const terrain = (difficult: number) => ({
  type: 'environmentFeature',
  config: { terrain: { difficult } },
});
const forest = { environmentTypes: ['forest'] };

describe('the place a creature stands in', () => {
  it('has the environment of the scene and of its regions', () => {
    expect(placeRollOptions(null)).toEqual([]);
    expect(placeRollOptions({ scene: forest, behaviors: [environment('add', 'swamp')] })).toEqual([
      'terrain:forest',
      'terrain:swamp',
    ]);
    expect(
      placeRollOptions({ scene: forest, behaviors: [environment('remove', 'forest')] }),
    ).toEqual([]);
    expect(
      placeRollOptions({
        scene: forest,
        behaviors: [environment('remove', 'urban'), environment('override', 'urban')],
      }),
    ).toEqual(['terrain:urban']);
  });

  it('has the worst terrain of its regions', () => {
    const place = (...grades: number[]) =>
      placeRollOptions({ scene: {}, behaviors: grades.map(terrain) });
    expect(place(0)).toEqual([]);
    expect(place(0, 1)).toEqual(['self:position:difficult-terrain']);
    expect(place(2, 1)).toEqual([
      'self:position:difficult-terrain',
      'self:position:difficult-terrain:greater',
    ]);
  });

  it('decides about rules with a predicate', () => {
    const actor = createDocument('Actor', {
      id: 'ranger',
      type: 'character',
      items: [
        createDocument('Item', {
          type: 'feat',
          name: 'Woodland Ease',
          system: {
            rules: [
              {
                key: 'FlatModifier',
                selector: 'perception',
                value: 2,
                predicate: ['terrain:forest'],
              },
            ],
          },
        }),
      ],
    });
    const perception = (types: string[]): number => {
      const getPlace = () => ({ scene: { environmentTypes: types }, behaviors: [] });
      const { derived } = preparePf2eActor(structuredClone(actor), { getPlace }).system as {
        derived: { perception: { totalModifier?: number; total?: number; modifier?: number } };
      };
      const { perception: p } = derived;
      return p.totalModifier ?? p.total ?? p.modifier ?? NaN;
    };
    expect(perception(['forest']) - perception([])).toBe(2);
  });

  it('is described to the window of the region in both languages', () => {
    for (const { fields = [], isPublic } of PF2E_REGION_BEHAVIORS) {
      expect(isPublic).toBe(true);
      for (const { label, hint } of fields) {
        expect(label).toMatchObject({ ru: expect.any(String), en: expect.any(String) });
        expect(hint).toMatchObject({ ru: expect.any(String), en: expect.any(String) });
      }
    }
  });
});
