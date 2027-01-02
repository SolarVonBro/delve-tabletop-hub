import { normalizeCastingTime } from './castingTime.js';
import type {
  CompendiumActionCost,
  CompendiumEntryFacets,
  CompendiumSpellArea,
  CompendiumSpellCategory,
  CompendiumSpellDefense,
  Pf2eCompendiumEntry,
} from './types.js';

/**
 * Zero-dependency facet extraction & compact encoding/decoding for the 6-tab PF2e Compendium Browser.
 * Runs identically in the Web Worker, the build script, and the main UI thread.
 */

const PF2E_SKILL_SLUGS = [
  'acrobatics',
  'arcana',
  'athletics',
  'crafting',
  'deception',
  'diplomacy',
  'intimidation',
  'medicine',
  'nature',
  'occultism',
  'performance',
  'religion',
  'society',
  'stealth',
  'survival',
  'thievery',
] as const;

const SKILL_RE = new RegExp(`\\b(${PF2E_SKILL_SLUGS.join('|')})\\b`, 'gi');

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Resolves the Stealth DC of a hazard from all supported sources in one order:
 * a confirmed facet DC, then the Stealth modifier + 10, then a finished raw DC.
 */
export function resolveHazardStealthDc(facetDc: unknown, stealth: unknown): number | undefined {
  const fromFacet = finiteNumber(facetDc);
  if (fromFacet !== undefined) return Math.trunc(fromFacet);
  const source =
    stealth !== null && typeof stealth === 'object' ? (stealth as Record<string, unknown>) : {};
  const modifier = finiteNumber(source.value);
  if (modifier !== undefined) return Math.trunc(modifier) + 10;
  const fromRawDc = finiteNumber(source.dc);
  return fromRawDc === undefined ? undefined : Math.trunc(fromRawDc);
}

function normalizeActionCost(
  actionType: unknown,
  actions: unknown,
  time?: unknown,
): CompendiumActionCost | undefined {
  if (typeof time === 'string' && time.trim()) {
    const t = time.trim().toLowerCase();
    if (t === '1' || t === '2' || t === '3') return t;
    if (t === 'reaction' || t === 'r') return 'reaction';
    if (t === 'free' || t === 'f') return 'free';
    if (t === '1 to 3' || t === '1 or 2' || t === '1 to 2') return '1';
    if (t === '2 or 3') return '2';
    if (/(min|hour|day|round)/i.test(t)) return 'exploration';
  }
  const at = typeof actionType === 'string' ? actionType.toLowerCase() : '';
  if (at === 'reaction') return 'reaction';
  if (at === 'free') return 'free';
  if (at === 'passive') return 'passive';
  const n = typeof actions === 'number' ? Math.trunc(actions) : Number(actions);
  if (n === 1) return '1';
  if (n === 2) return '2';
  if (n === 3) return '3';
  if (at === 'action') return '1';
  return undefined;
}

function detectSkills(
  traits: readonly string[],
  prerequisites?: readonly string[],
  desc?: string,
): string[] | undefined {
  const found = new Set<string>();
  for (const t of traits) {
    if ((PF2E_SKILL_SLUGS as readonly string[]).includes(t)) found.add(t);
  }
  for (const p of prerequisites ?? []) {
    for (const m of p.matchAll(SKILL_RE)) {
      if (m[1]) found.add(m[1].toLowerCase());
    }
  }
  if (found.size === 0 && desc) {
    // Only inspect explicit @Check[type:skill] tags in descriptions to avoid noisy false positives.
    for (const m of desc.matchAll(/@Check\[(?:type:)?([a-z-]+)/gi)) {
      const slug = m[1]?.toLowerCase() ?? '';
      if ((PF2E_SKILL_SLUGS as readonly string[]).includes(slug)) found.add(slug);
    }
  }
  return found.size > 0 ? [...found].sort() : undefined;
}

/**
 * Extracts structured `CompendiumEntryFacets` from a full `Pf2eCompendiumEntry` (or returns its
 * existing `entry.facets` if already populated on a summary row).
 */
export function extractEntryFacets(entry: Pf2eCompendiumEntry): CompendiumEntryFacets {
  if (entry.facets && entry.partial) return entry.facets;
  const sys = (entry.system ?? {}) as Record<string, unknown>;
  const hasRu = Boolean(
    entry.facets?.hasRu ||
    (entry.nameRu && entry.nameRu !== entry.nameEn) ||
    (entry.descRu && entry.descRu.trim().length > 0),
  );
  const out: {
    actionCost?: CompendiumActionCost;
    castingTime?: string;
    actionCategory?: string;
    featCategory?: string;
    weaponCategory?: string;
    weaponGroup?: string;
    armorCategory?: string;
    armorGroup?: string;
    consumableCategory?: string;
    size?: string;
    isComplex?: boolean;
    stealthDc?: number;
    spellCategory?: CompendiumSpellCategory;
    spellDefense?: CompendiumSpellDefense;
    spellArea?: CompendiumSpellArea;
    skills?: readonly string[];
    hasRu?: boolean;
  } = { ...(hasRu ? { hasRu: true } : {}) };

  switch (entry.category) {
    case 'action': {
      const cost = normalizeActionCost(sys.actionType, sys.actions);
      if (cost) out.actionCost = cost;
      if (typeof sys.category === 'string' && sys.category) out.actionCategory = sys.category;
      const skills = detectSkills(entry.traits, undefined, entry.descEn);
      if (skills) out.skills = skills;
      break;
    }
    case 'feat':
    case 'campaignFeature': {
      if (typeof sys.category === 'string' && sys.category) out.featCategory = sys.category;
      const cost = normalizeActionCost(sys.actionType, sys.actions);
      if (cost) out.actionCost = cost;
      const prereqs = Array.isArray(sys.prerequisites)
        ? sys.prerequisites.filter((x): x is string => typeof x === 'string')
        : [];
      const skills = detectSkills(entry.traits, prereqs, undefined);
      if (skills) out.skills = skills;
      break;
    }
    case 'weapon': {
      if (typeof sys.category === 'string' && sys.category) out.weaponCategory = sys.category;
      if (typeof sys.group === 'string' && sys.group) out.weaponGroup = sys.group;
      break;
    }
    case 'armor': {
      if (typeof sys.category === 'string' && sys.category) out.armorCategory = sys.category;
      if (typeof sys.group === 'string' && sys.group) out.armorGroup = sys.group;
      break;
    }
    case 'consumable': {
      if (typeof sys.category === 'string' && sys.category) out.consumableCategory = sys.category;
      break;
    }
    case 'npc':
    case 'vehicle': {
      const traitsObj = sys.traits as Record<string, unknown> | undefined;
      if (typeof traitsObj?.size === 'string' && traitsObj.size) out.size = traitsObj.size;
      break;
    }
    case 'hazard': {
      const details = sys.details as Record<string, unknown> | undefined;
      const attrs = sys.attributes as Record<string, unknown> | undefined;
      const stealth = attrs?.stealth as Record<string, unknown> | undefined;
      const traitsObj = sys.traits as Record<string, unknown> | undefined;
      if (typeof traitsObj?.size === 'string' && traitsObj.size) out.size = traitsObj.size;
      if (typeof details?.isComplex === 'boolean') out.isComplex = details.isComplex;
      const stealthDc = resolveHazardStealthDc(entry.facets?.stealthDc, stealth);
      if (stealthDc !== undefined) out.stealthDc = stealthDc;
      break;
    }
    case 'spell': {
      const isCantrip = Boolean(sys.isCantrip) || entry.traits.includes('cantrip');
      const isFocus = Boolean(sys.isFocus) || entry.traits.includes('focus');
      const isRitual = Boolean(sys.isRitual) || entry.traits.includes('ritual');
      out.spellCategory = isRitual ? 'ritual' : isFocus ? 'focus' : isCantrip ? 'cantrip' : 'spell';
      const cost = normalizeActionCost(undefined, undefined, sys.time);
      if (cost) out.actionCost = cost;
      const castingTime = normalizeCastingTime(sys.time);
      if (castingTime) out.castingTime = castingTime;
      const save = sys.defenseSave;
      if (save === 'fortitude' || save === 'reflex' || save === 'will') {
        out.spellDefense = save;
      } else if (entry.traits.includes('attack')) {
        out.spellDefense = 'ac';
      } else {
        out.spellDefense = 'none';
      }
      const area = sys.area as { type?: unknown } | null | undefined;
      if (
        area?.type === 'burst' ||
        area?.type === 'cone' ||
        area?.type === 'emanation' ||
        area?.type === 'line' ||
        area?.type === 'square'
      ) {
        out.spellArea = area.type;
      }
      break;
    }
    default:
      break;
  }

  return out;
}

/**
 * Encodes `CompendiumEntryFacets` into a short pipe-delimited string for compact schema-3 rows.
 */
export function encodeFacets(f: CompendiumEntryFacets | undefined): string {
  if (!f) return '';
  const parts: string[] = [];
  if (f.hasRu) parts.push('ru=1');
  if (f.actionCost) parts.push(`a=${f.actionCost}`);
  if (f.castingTime) parts.push(`ct=${f.castingTime}`);
  if (f.actionCategory) parts.push(`ac=${f.actionCategory}`);
  if (f.featCategory) parts.push(`fc=${f.featCategory}`);
  if (f.weaponCategory) parts.push(`wc=${f.weaponCategory}`);
  if (f.weaponGroup) parts.push(`wg=${f.weaponGroup}`);
  if (f.armorCategory) parts.push(`rc=${f.armorCategory}`);
  if (f.armorGroup) parts.push(`rg=${f.armorGroup}`);
  if (f.consumableCategory) parts.push(`cc=${f.consumableCategory}`);
  if (f.size) parts.push(`sz=${f.size}`);
  if (f.isComplex !== undefined) parts.push(`cx=${f.isComplex ? '1' : '0'}`);
  if (f.stealthDc !== undefined) parts.push(`st=${f.stealthDc}`);
  if (f.spellCategory) parts.push(`sc=${f.spellCategory}`);
  if (f.spellDefense) parts.push(`sd=${f.spellDefense}`);
  if (f.spellArea) parts.push(`sa=${f.spellArea}`);
  if (f.skills && f.skills.length > 0) parts.push(`sk=${f.skills.join(',')}`);
  return parts.join('|');
}

/** Decodes a compact facet code from `CompendiumIndexRow[14]` back into `CompendiumEntryFacets`. */
export function decodeFacets(raw: string | undefined): CompendiumEntryFacets | undefined {
  if (!raw) return undefined;
  const out: Record<string, unknown> = {};
  for (const part of raw.split('|')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq);
    const v = part.slice(eq + 1);
    switch (k) {
      case 'ru':
        out.hasRu = v === '1';
        break;
      case 'a':
        out.actionCost = v;
        break;
      case 'ct':
        out.castingTime = v;
        break;
      case 'ac':
        out.actionCategory = v;
        break;
      case 'fc':
        out.featCategory = v;
        break;
      case 'wc':
        out.weaponCategory = v;
        break;
      case 'wg':
        out.weaponGroup = v;
        break;
      case 'rc':
        out.armorCategory = v;
        break;
      case 'rg':
        out.armorGroup = v;
        break;
      case 'cc':
        out.consumableCategory = v;
        break;
      case 'sz':
        out.size = v;
        break;
      case 'cx':
        out.isComplex = v === '1';
        break;
      case 'st': {
        const n = Number(v);
        if (Number.isFinite(n)) out.stealthDc = Math.trunc(n);
        break;
      }
      case 'sc':
        out.spellCategory = v;
        break;
      case 'sd':
        out.spellDefense = v;
        break;
      case 'sa':
        out.spellArea = v;
        break;
      case 'sk':
        out.skills = v.split(',').filter(Boolean);
        break;
    }
  }
  return Object.keys(out).length > 0 ? (out as CompendiumEntryFacets) : undefined;
}
