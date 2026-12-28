import type { ItemDocument } from '@delve/shared';
import { createPf2eItem } from '../schemas/index.js';

/** The effect Raise a Shield of the compendium in short, for a world without it. */
export const raisedShieldEffect = (name = 'Effect: Raise a Shield'): ItemDocument =>
  createPf2eItem('effect', name, {
    slug: 'effect-raise-a-shield',
    duration: { value: 1, unit: 'rounds', expiry: 'turn-start', sustained: false },
    rules: [
      {
        key: 'ActiveEffectLike',
        mode: 'override',
        path: 'system.attributes.shield.raised',
        value: true,
        predicate: [
          'self:shield:equipped',
          { nor: ['self:shield:broken', 'self:shield:destroyed'] },
        ],
      },
    ],
  });
