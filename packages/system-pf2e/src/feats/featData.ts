import type { ItemDocument } from '@delve/shared';
import { FEATURE_CATEGORIES } from '../constants/index.js';

/** How the category, the traits and the level of a feat go together (`feat/document.ts`, `feat/helpers.ts`). */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const listed = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

export const isFeatureCategory = (category: unknown): boolean =>
  FEATURE_CATEGORIES.has(String(category));

/** Traits that follow from the category of a feat, and the category that follows from its traits. */
export function adjustedFeat(
  category: string,
  own: readonly string[],
): { readonly category: string; readonly traits: readonly string[] } {
  const traits = new Set(own);
  if (category === 'general') traits.add('general');
  if (category === 'skill') {
    traits.add('skill');
    if (!traits.has('archetype')) traits.add('general');
  }
  // Only archetype feats are dedications
  if (!traits.has('dedication')) return { category, traits: [...traits] };
  return { category: 'class', traits: [...traits.add('archetype')] };
}

/** A feat as the game uses it: what its traits and its level say wins over what is written in it. */
export function preparedFeat(system: Raw): Raw {
  const own = rec(system.traits);
  const { category, traits } = adjustedFeat(String(system.category), listed(own.value));
  const onlyLevel1 = system.onlyLevel1 === true || traits.includes('lineage');
  return {
    category,
    traits: { ...own, value: [...traits] },
    onlyLevel1,
    ...(onlyLevel1 ? { maxTakable: 1 } : {}),
  };
}

/** The `ancestry` trait of a feat stands for the ancestry of whoever has it. */
export function withOwnAncestry(item: ItemDocument, ancestry: string | null): ItemDocument {
  const own = rec(item.system.traits);
  const value = listed(own.value);
  if (item.type !== 'feat' || !value.includes('ancestry')) return item;
  const traits = value.flatMap((trait) =>
    trait !== 'ancestry' ? [trait] : ancestry && !value.includes(ancestry) ? [ancestry] : [],
  );
  return { ...item, system: { ...item.system, traits: { ...own, value: traits } } };
}

/** May name key attributes and features to suppress: a first-level class feature such as a subclass. */
export function isSubclassFeature(item: ItemDocument, granter?: ItemDocument | null): boolean {
  const { category, level, traits } = item.system;
  if (category !== 'classfeature' || level !== 1 || listed(rec(traits).value).length > 1)
    return false;
  return !granter || (granter.type === 'feat' && granter.system.category === 'classfeature');
}
