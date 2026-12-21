import {
  SKILL_DEFINITIONS,
  type Rarity,
  type SkillSlug,
} from '../../constants/index.js';
import { calculateRecallKnowledgeDC } from '../../actors/dcMath.js';
import { CORE_TRAIT_LABELS_RU } from '../../compendium/traitLabels.js';
import type { Pf2eRuleKeyDescriptor } from '../../rules/elements/index.js';

/**
 * Pure domain helpers for Phase 29 sheets:
 * - NPC Recall Knowledge skill detection & Standard / Unspecific Lore / Specific Lore DCs
 * - Trait tag autocomplete catalog (RU + EN)
 * - Bidirectional Visual Rule Element Builder <-> Foundry JSON helpers
 * - Common Familiar & Master abilities catalog (PF2e Remaster Player Core)
 */

// ---------------------------------------------------------------------------
// 1. NPC Recall Knowledge Calculator (PF2e Remaster GM Core)
// ---------------------------------------------------------------------------
const TRAIT_TO_RK_SKILLS: Readonly<Record<string, readonly SkillSlug[]>> = {
  aberration: ['occultism'],
  animal: ['nature'],
  astral: ['occultism'],
  beast: ['arcana', 'nature'],
  celestial: ['religion'],
  clockwork: ['crafting', 'arcana'],
  construct: ['arcana', 'crafting'],
  dragon: ['arcana'],
  dream: ['occultism'],
  elemental: ['arcana', 'nature'],
  ethereal: ['occultism'],
  fey: ['nature'],
  fiend: ['religion'],
  fungus: ['nature'],
  giant: ['society'],
  humanoid: ['society'],
  leshy: ['nature'],
  monitor: ['religion'],
  ooze: ['occultism'],
  petitioner: ['religion'],
  plant: ['nature'],
  shade: ['religion'],
  spirit: ['occultism'],
  time: ['occultism'],
  undead: ['religion'],
};

export interface NpcRecallKnowledgeSummary {
  readonly skills: ReadonlyArray<{
    readonly slug: SkillSlug;
    readonly labelRu: string;
    readonly labelEn: string;
  }>;
  readonly standardDc: number;
  readonly unspecificLoreDc: number;
  readonly specificLoreDc: number;
}

export function computeNpcRecallKnowledge(input: {
  level: number;
  rarity: Rarity;
  traits: readonly string[];
  explicitSkills?: readonly string[];
  proficiencyWithoutLevel?: boolean;
}): NpcRecallKnowledgeSummary {
  const standardDc = calculateRecallKnowledgeDC(input.level, input.rarity, {
    proficiencyWithoutLevel: input.proficiencyWithoutLevel,
  });

  const skillSet = new Set<SkillSlug>();
  for (const raw of input.explicitSkills ?? []) {
    const clean = raw.trim().toLowerCase() as SkillSlug;
    if (clean in SKILL_DEFINITIONS) skillSet.add(clean);
  }
  for (const tr of input.traits) {
    const mapped = TRAIT_TO_RK_SKILLS[tr.trim().toLowerCase()];
    if (mapped) {
      for (const s of mapped) skillSet.add(s);
    }
  }
  if (skillSet.size === 0) {
    skillSet.add('society');
  }

  const skills = [...skillSet].map((slug) => ({
    slug,
    labelRu: SKILL_DEFINITIONS[slug].ru,
    labelEn: SKILL_DEFINITIONS[slug].en,
  }));

  return {
    skills,
    standardDc,
    unspecificLoreDc: Math.max(5, standardDc - 2),
    specificLoreDc: Math.max(5, standardDc - 5),
  };
}

// ---------------------------------------------------------------------------
// 2. Trait Tag Autocomplete Suggestions (RU + EN)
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
      form[field.name] = Array.isArray(field.default)
        ? (field.default as string[]).join(', ')
        : '';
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

// ---------------------------------------------------------------------------
// 4. Common PF2e Remaster Familiar & Master Abilities Catalog
// ---------------------------------------------------------------------------
export interface FamiliarAbilitySpec {
  readonly slug: string;
  readonly category: 'familiar' | 'master';
  readonly ru: string;
  readonly en: string;
}

export const COMMON_FAMILIAR_ABILITIES: readonly FamiliarAbilitySpec[] = [
  { slug: 'amphibious', category: 'familiar', ru: 'Амфибия', en: 'Amphibious' },
  { slug: 'burrower', category: 'familiar', ru: 'Копатель', en: 'Burrower' },
  { slug: 'climber', category: 'familiar', ru: 'Скалолаз', en: 'Climber' },
  { slug: 'darkvision', category: 'familiar', ru: 'Тёмное зрение', en: 'Darkvision' },
  { slug: 'fast-movement', category: 'familiar', ru: 'Быстрое передвижение', en: 'Fast Movement' },
  { slug: 'flier', category: 'familiar', ru: 'Летун', en: 'Flier' },
  { slug: 'independent', category: 'familiar', ru: 'Независимый', en: 'Independent' },
  { slug: 'manual-dexterity', category: 'familiar', ru: 'Ловкие лапки', en: 'Manual Dexterity' },
  { slug: 'scent', category: 'familiar', ru: 'Нюх', en: 'Scent' },
  { slug: 'skilled', category: 'familiar', ru: 'Обученный', en: 'Skilled' },
  { slug: 'speech', category: 'familiar', ru: 'Речь', en: 'Speech' },
  { slug: 'tough', category: 'familiar', ru: 'Живучий (+2 ОЗ/ур.)', en: 'Tough (+2 HP/lv)' },
  { slug: 'valet', category: 'familiar', ru: 'Камердинер', en: 'Valet' },
  { slug: 'cantrip-connection', category: 'master', ru: 'Связь заговоров', en: 'Cantrip Connection' },
  { slug: 'familiar-focus', category: 'master', ru: 'Фокус фамильяра', en: 'Familiar Focus' },
  { slug: 'lab-assistant', category: 'master', ru: 'Лабораторный помощник', en: 'Lab Assistant' },
  { slug: 'restorative-familiar', category: 'master', ru: 'Целительный фамильяр', en: 'Restorative Familiar' },
  { slug: 'share-senses', category: 'master', ru: 'Общие чувства', en: 'Share Senses' },
  { slug: 'spell-battery', category: 'master', ru: 'Накопитель заклинаний', en: 'Spell Battery' },
  { slug: 'spell-delivery', category: 'master', ru: 'Доставка заклинания', en: 'Spell Delivery' },
];
