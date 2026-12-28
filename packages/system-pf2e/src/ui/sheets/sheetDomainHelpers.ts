import { CORE_TRAIT_LABELS_RU } from '../../compendium/traitLabels.js';

/**
 * Pure domain helpers for Phase 29 sheets: trait tag autocomplete catalog (RU + EN)
 */

export interface TraitSuggestion {
  readonly slug: string;
  readonly labelRu: string;
  readonly labelEn: string;
}

export const TRAIT_AUTOCOMPLETE_LIST: readonly TraitSuggestion[] = Object.entries(
  CORE_TRAIT_LABELS_RU,
)
  .map(([slug, labelRu]) => ({
    slug,
    labelRu,
    labelEn: slug
      .split('-')
      .map((p) => (p ? p[0]!.toUpperCase() + p.slice(1) : ''))
      .join(' '),
  }))
  .sort((a, b) => a.slug.localeCompare(b.slug));

export function searchTraitSuggestions(
  query: string,
  existing: readonly string[],
  limit = 12,
): TraitSuggestion[] {
  const q = query.trim().toLowerCase().replace(/ё/g, 'е');
  const existingSet = new Set(existing.map((e) => e.toLowerCase()));
  return TRAIT_AUTOCOMPLETE_LIST.filter((s) => {
    if (existingSet.has(s.slug)) return false;
    if (!q) return true;
    return (
      s.slug.includes(q) ||
      s.labelEn.toLowerCase().includes(q) ||
      s.labelRu.toLowerCase().replace(/ё/g, 'е').includes(q)
    );
  }).slice(0, limit);
}
