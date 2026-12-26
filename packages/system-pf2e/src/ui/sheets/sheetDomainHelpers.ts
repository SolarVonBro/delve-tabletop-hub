import { CORE_TRAIT_LABELS_RU } from '../../compendium/traitLabels.js';
import type { Pf2eRuleKeyDescriptor } from '../../rules/elements/index.js';

/**
 * Pure domain helpers for Phase 29 sheets:
 * - Trait tag autocomplete catalog (RU + EN)
 * - Bidirectional Visual Rule Element Builder <-> Foundry JSON helpers
 */

// ---------------------------------------------------------------------------
// 1. Trait Tag Autocomplete Suggestions (RU + EN)
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// 3. Visual Rule Element Form <-> JSON Converter
// ---------------------------------------------------------------------------
export function buildDefaultVisualRuleForm(
  descriptor: Pf2eRuleKeyDescriptor,
): Record<string, unknown> {
  const form: Record<string, unknown> = {};
  for (const field of descriptor.fields) {
    if (field.type === 'string-list') {
      form[field.name] = Array.isArray(field.default) ? (field.default as string[]).join(', ') : '';
    } else if (field.type === 'json') {
      form[field.name] =
        field.default !== undefined ? JSON.stringify(field.default, null, 2) : '{}';
    } else if (field.type === 'boolean') {
      form[field.name] = Boolean(field.default);
    } else if (field.type === 'number') {
      form[field.name] = typeof field.default === 'number' ? field.default : 0;
    } else {
      form[field.name] = field.default !== undefined ? String(field.default) : '';
    }
  }
  return form;
}

export function visualFormToRuleJson(
  descriptor: Pf2eRuleKeyDescriptor,
  form: Record<string, unknown>,
): { ok: true; rule: Record<string, unknown> } | { ok: false; error: string } {
  const rule: Record<string, unknown> = { key: descriptor.key };
  for (const field of descriptor.fields) {
    const raw = form[field.name];
    if (field.type === 'string-list') {
      const list = String(raw ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      if (list.length > 0) rule[field.name] = list;
    } else if (field.type === 'json') {
      const text = String(raw ?? '').trim();
      if (!text) continue;
      try {
        rule[field.name] = JSON.parse(text);
      } catch {
        return { ok: false, error: `Invalid JSON in field "${field.name}"` };
      }
    } else if (field.type === 'boolean') {
      rule[field.name] = Boolean(raw);
    } else if (field.type === 'number') {
      const n = Number(raw);
      if (Number.isFinite(n)) rule[field.name] = n;
    } else {
      const str = String(raw ?? '').trim();
      if (str !== '') rule[field.name] = str;
    }
  }
  return { ok: true, rule };
}

export function ruleJsonToVisualForm(
  descriptor: Pf2eRuleKeyDescriptor,
  rule: Record<string, unknown>,
): Record<string, unknown> {
  const form = buildDefaultVisualRuleForm(descriptor);
  for (const field of descriptor.fields) {
    if (!(field.name in rule)) continue;
    const val = rule[field.name];
    if (field.type === 'string-list') {
      form[field.name] = Array.isArray(val) ? val.map(String).join(', ') : String(val ?? '');
    } else if (field.type === 'json') {
      form[field.name] = typeof val === 'string' ? val : JSON.stringify(val, null, 2);
    } else if (field.type === 'boolean') {
      form[field.name] = Boolean(val);
    } else if (field.type === 'number') {
      form[field.name] = typeof val === 'number' ? val : Number(val) || 0;
    } else {
      form[field.name] = val !== null && val !== undefined ? String(val) : '';
    }
  }
  return form;
}
