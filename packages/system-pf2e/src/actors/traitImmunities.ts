import type { IwrImmunity } from '../damage/iwr.js';

/** Immunities that a trait of a creature gives by itself (`setImmunitiesFromTraits`). */
const BY_TRAIT: Readonly<Record<string, readonly string[]>> = {
  construct: [
    'bleed',
    'death-effects',
    'disease',
    'doomed',
    'drained',
    'fatigued',
    'healing',
    'nonlethal-attacks',
    'paralyzed',
    'poison',
    'sickened',
    'spirit',
    'unconscious',
    'vitality',
    'void',
  ],
  mindless: ['mental'],
  swarm: ['grabbed', 'prone', 'restrained'],
};

/** An immunity with the trait it comes from: `trait:<slug>`, told apart from names of items. */
export type TraitImmunity = IwrImmunity & { readonly source: string };
export const TRAIT_SOURCE = 'trait:';
/** An immunity given by the actor type itself (e.g. `actor:hazard` → object immunities). */
export const ACTOR_SOURCE = 'actor:';

export function traitImmunities(
  traits: readonly string[],
  written: readonly IwrImmunity[],
): TraitImmunity[] {
  const known = new Set(written.map((it) => it.type));
  return Object.entries(BY_TRAIT)
    .filter(
      ([trait]) => traits.includes(trait) && !(trait === 'construct' && traits.includes('eidolon')),
    )
    .flatMap(([trait, types]) =>
      types
        .filter((type) => !known.has(type))
        .map((type) => ({ type, exceptions: [], source: `${TRAIT_SOURCE}${trait}` })),
    );
}
