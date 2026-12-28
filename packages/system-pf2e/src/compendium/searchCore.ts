import type { CompendiumUuidResolution } from '@delve/sdk';
import { normalizeCastingTimeSelection, sortCastingTimes } from './castingTime.js';
import { extractEntryFacets } from './facets.js';
import { CORE_TRAIT_LABELS_RU, formatTraitLabel } from './traitLabels.js';
import { CompendiumUuidIndex } from './uuidResolver.js';
import type {
  CompendiumCategory,
  CompendiumEntryFacets,
  CompendiumFacetCatalog,
  CompendiumSearchQuery,
  CompendiumSearchResult,
  Pf2eCompendiumEntry,
} from './types.js';

/**
 * Dependency-free bilingual (RU + EN) search & 6-tab faceted filter engine over compendium entries.
 *
 * Imports nothing from the host runtime, so the exact same code runs inside the compendium Web
 * Worker and on the main thread inside `Pf2eBilingualCompendium` / `LazyPf2eCompendiumStore`.
 */

interface IndexedRecord {
  readonly entry: Pf2eCompendiumEntry;
  readonly facets: CompendiumEntryFacets;
  readonly searchBlob: string;
  readonly nameRuLower: string;
  readonly nameEnLower: string;
  readonly sourceLower: string;
  readonly traitSet: ReadonlySet<string>;
  readonly hasRu: boolean;
}

const MAGICAL_TRAITS: ReadonlySet<string> = new Set([
  'magical',
  'arcane',
  'divine',
  'occult',
  'primal',
  'invested',
  'spellheart',
  'apex',
  'artifact',
  'cursed',
  'intelligent',
  'staff',
  'wand',
  'scroll',
  'talisman',
  'fulu',
  'grimoire',
]);

export const DEFAULT_COMPENDIUM_SEARCH_LIMIT = 50;

export function normalizeRuEn(raw: string): string {
  return raw.toLowerCase().replace(/ё/g, 'е');
}

function normalizeNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.trunc(value));
}

/** Normalizes user/runtime `offset` and `limit` (NaN, Infinity and negatives included). */
export function normalizeSearchPagination(
  query: Pick<CompendiumSearchQuery, 'offset' | 'limit'>,
  defaultLimit = DEFAULT_COMPENDIUM_SEARCH_LIMIT,
): { offset: number; limit: number } {
  return {
    offset: normalizeNonNegativeInt(query.offset, 0),
    limit: normalizeNonNegativeInt(query.limit, defaultLimit),
  };
}

function normalizeSourceValue(value: string): string {
  return value.trim().toLowerCase();
}

/** Normalized exact source filter; `sources` takes priority over legacy `source`. */
export function normalizeSourceSelection(
  query: Pick<CompendiumSearchQuery, 'source' | 'sources'>,
): ReadonlySet<string> | null {
  const values =
    query.sources !== undefined ? query.sources : query.source ? [query.source] : [];

  const normalized = values.map((value) => normalizeSourceValue(value)).filter(Boolean);

  return normalized.length > 0 ? new Set(normalized) : null;
}

function normalizedSourceCacheKey(query: Pick<CompendiumSearchQuery, 'source' | 'sources'>) {
  const selection = normalizeSourceSelection(query);
  return selection ? [...selection].sort() : null;
}

function normalizedCastingTimesCacheKey(query: Pick<CompendiumSearchQuery, 'castingTimes'>) {
  const selection = normalizeCastingTimeSelection(query.castingTimes);
  return selection.length > 0 ? selection : null;
}

function normalizedStringSelectionCacheKey(
  values: readonly string[] | undefined,
): string[] | null {
  if (!values || values.length === 0) return null;
  const unique = [...new Set(values)].sort();
  return unique.length > 0 ? unique : null;
}

function normalizedWeaponArmorModeCacheKey(
  mode: CompendiumSearchQuery['weaponArmorFilterMode'],
): 'foundry' | null {
  return mode === 'foundry' ? 'foundry' : null;
}

const SEARCH_CACHE_KEY_FIELDS: readonly (keyof CompendiumSearchQuery)[] = [
  'text',
  'categories',
  'minLevel',
  'maxLevel',
  'rarities',
  'traits',
  'traitMode',
  'omitTraits',
  'tradition',
  'traditions',
  'sources',
  'onlyTranslated',
  'sortBy',
  'sortLocale',
  'actionCosts',
  'castingTimes',
  'actionCategories',
  'skills',
  'sizes',
  'weaponCategories',
  'weaponGroups',
  'armorCategories',
  'armorGroups',
  'weaponArmorFilterMode',
  'consumableCategories',
  'equipmentMagic',
  'minPriceGp',
  'maxPriceGp',
  'featCategories',
  'hazardComplexity',
  'minStealthDc',
  'maxStealthDc',
  'spellCategories',
  'spellDefenses',
  'spellAreas',
  'spellRanks',
];

/** Cache key for the full ordered result set: every query field except pagination. */
export function compendiumSearchCacheKey(query: CompendiumSearchQuery): string {
  const parts: unknown[] = [];
  for (const field of SEARCH_CACHE_KEY_FIELDS) {
    let value: unknown;
    if (field === 'sources') value = normalizedSourceCacheKey(query);
    else if (field === 'castingTimes') value = normalizedCastingTimesCacheKey(query);
    else if (field === 'weaponCategories') {
      value = normalizedStringSelectionCacheKey(query.weaponCategories);
    } else if (field === 'weaponGroups') {
      value = normalizedStringSelectionCacheKey(query.weaponGroups);
    } else if (field === 'armorCategories') {
      value = normalizedStringSelectionCacheKey(query.armorCategories);
    } else if (field === 'armorGroups') {
      value = normalizedStringSelectionCacheKey(query.armorGroups);
    } else if (field === 'weaponArmorFilterMode') {
      value = normalizedWeaponArmorModeCacheKey(query.weaponArmorFilterMode);
    } else value = query[field];
    parts.push(value === undefined ? null : value);
  }
  return JSON.stringify(parts);
}

export function tokenizeQuery(raw: string): string[] {
  return normalizeRuEn(raw)
    .trim()
    .split(/[\s,;:()[\]/]+/)
    .filter((t) => t.length > 0);
}

export function entryHasRussian(entry: Pf2eCompendiumEntry): boolean {
  if (entry.facets?.hasRu) return true;
  if (entry.nameRu && entry.nameRu !== entry.nameEn) return true;
  if (entry.descRu && entry.descRu.trim().length > 0) return true;
  return false;
}

/**
 * Shared facet matcher used by both `CompendiumSearchCore` (Worker/memory) and the desktop
 * SQLite FTS5 post-filter path in `LazyPf2eCompendiumStore`.
 */
export function matchesCompendiumFacets(
  entry: Pf2eCompendiumEntry,
  facets: CompendiumEntryFacets,
  traitSet: ReadonlySet<string>,
  sourceLower: string,
  hasRu: boolean,
  query: CompendiumSearchQuery,
  compiled?: {
    catFilter: ReadonlySet<string> | null;
    rarityFilter: ReadonlySet<string> | null;
    requiredTraits: readonly string[];
    omittedTraits: readonly string[];
    sourceFilters: ReadonlySet<string> | null;
    traditionsFilter: readonly string[] | null;
    actionCosts: ReadonlySet<string> | null;
    castingTimes: ReadonlySet<string> | null;
    actionCategories: ReadonlySet<string> | null;
    skills: ReadonlySet<string> | null;
    sizes: ReadonlySet<string> | null;
    weaponCategories: ReadonlySet<string> | null;
    weaponGroups: ReadonlySet<string> | null;
    armorCategories: ReadonlySet<string> | null;
    armorGroups: ReadonlySet<string> | null;
    weaponArmorFilterMode: 'legacy' | 'foundry';
    consumableCategories: ReadonlySet<string> | null;
    featCategories: ReadonlySet<string> | null;
    spellCategories: ReadonlySet<string> | null;
    spellDefenses: ReadonlySet<string> | null;
    spellAreas: ReadonlySet<string> | null;
    spellRanks: ReadonlySet<number> | null;
  },
): boolean {
  const catFilter =
    compiled !== undefined
      ? compiled.catFilter
      : query.categories?.length
        ? new Set<string>(query.categories)
        : null;
  if (catFilter && !catFilter.has(entry.category)) return false;

  if (query.onlyTranslated && !hasRu) return false;

  if (query.minLevel !== undefined && entry.level < query.minLevel) return false;
  if (query.maxLevel !== undefined && entry.level > query.maxLevel) return false;

  const rarityFilter =
    compiled !== undefined
      ? compiled.rarityFilter
      : query.rarities?.length
        ? new Set<string>(query.rarities)
        : null;
  if (rarityFilter && !rarityFilter.has(entry.rarity)) return false;

  const traditionsFilter =
    compiled !== undefined
      ? compiled.traditionsFilter
      : query.traditions?.length
        ? query.traditions
        : query.tradition
          ? [query.tradition]
          : null;
  if (traditionsFilter) {
    if (!entry.traditions || entry.traditions.length === 0) return false;
    if (!traditionsFilter.some((tr) => entry.traditions!.includes(tr as never))) return false;
  }

  const sourceFilters =
    compiled !== undefined ? compiled.sourceFilters : normalizeSourceSelection(query);
  if (sourceFilters && !sourceFilters.has(sourceLower)) return false;

  const requiredTraits =
    compiled !== undefined
      ? compiled.requiredTraits
      : (query.traits ?? []).map((t) => normalizeRuEn(t));
  if (requiredTraits.length > 0) {
    if (query.traitMode === 'or') {
      if (!requiredTraits.some((rt) => traitSet.has(rt))) return false;
    } else if (!requiredTraits.every((rt) => traitSet.has(rt))) {
      return false;
    }
  }

  const omittedTraits =
    compiled !== undefined
      ? compiled.omittedTraits
      : (query.omitTraits ?? []).map((t) => normalizeRuEn(t));
  if (omittedTraits.some((it) => traitSet.has(it))) return false;

  // Action cost (Actions, Feats, Spells)
  const actionCosts =
    compiled !== undefined
      ? compiled.actionCosts
      : query.actionCosts?.length
        ? new Set<string>(query.actionCosts)
        : null;
  if (actionCosts && (!facets.actionCost || !actionCosts.has(facets.actionCost))) return false;

  // Exact spell casting time (distinct from the legacy actionCost bucket)
  const castingTimes =
    compiled !== undefined
      ? compiled.castingTimes
      : (() => {
          const selected = normalizeCastingTimeSelection(query.castingTimes);
          return selected.length > 0 ? new Set<string>(selected) : null;
        })();
  if (castingTimes && (!facets.castingTime || !castingTimes.has(facets.castingTime))) {
    return false;
  }

  // Action category
  const actionCategories =
    compiled !== undefined
      ? compiled.actionCategories
      : query.actionCategories?.length
        ? new Set<string>(query.actionCategories)
        : null;
  if (
    actionCategories &&
    (!facets.actionCategory || !actionCategories.has(facets.actionCategory))
  ) {
    return false;
  }

  // Skills (Actions / Feats)
  const skills =
    compiled !== undefined
      ? compiled.skills
      : query.skills?.length
        ? new Set<string>(query.skills)
        : null;
  if (skills) {
    const entrySkills = facets.skills;
    if (!entrySkills || !entrySkills.some((sk) => skills.has(sk))) return false;
  }

  // Creature / Vehicle / Hazard Size
  const sizes =
    compiled !== undefined
      ? compiled.sizes
      : query.sizes?.length
        ? new Set<string>(query.sizes)
        : null;
  if (sizes && (!facets.size || !sizes.has(facets.size))) return false;

  // Equipment: Weapon / Armor / Consumable / Magic / Price
  const weaponCategories =
    compiled !== undefined
      ? compiled.weaponCategories
      : query.weaponCategories?.length
        ? new Set<string>(query.weaponCategories)
        : null;
  const weaponGroups =
    compiled !== undefined
      ? compiled.weaponGroups
      : query.weaponGroups?.length
        ? new Set<string>(query.weaponGroups)
        : null;
  const armorCategories =
    compiled !== undefined
      ? compiled.armorCategories
      : query.armorCategories?.length
        ? new Set<string>(query.armorCategories)
        : null;
  const armorGroups =
    compiled !== undefined
      ? compiled.armorGroups
      : query.armorGroups?.length
        ? new Set<string>(query.armorGroups)
        : null;
  const weaponArmorFilterMode: 'legacy' | 'foundry' =
    compiled !== undefined
      ? compiled.weaponArmorFilterMode
      : query.weaponArmorFilterMode === 'foundry'
        ? 'foundry'
        : 'legacy';

  if (weaponArmorFilterMode === 'foundry') {
    // PF2e equipment tab: all selected categories and groups of one panel are OR-ed together.
    const hasWeaponCategories = Boolean(weaponCategories && weaponCategories.size > 0);
    const hasWeaponGroups = Boolean(weaponGroups && weaponGroups.size > 0);
    if (hasWeaponCategories || hasWeaponGroups) {
      const matchesCategory = Boolean(
        facets.weaponCategory && weaponCategories?.has(facets.weaponCategory),
      );
      const matchesGroup = Boolean(facets.weaponGroup && weaponGroups?.has(facets.weaponGroup));
      if (!matchesCategory && !matchesGroup) return false;
    }

    const hasArmorCategories = Boolean(armorCategories && armorCategories.size > 0);
    const hasArmorGroups = Boolean(armorGroups && armorGroups.size > 0);
    if (hasArmorCategories || hasArmorGroups) {
      const matchesCategory = Boolean(
        facets.armorCategory && armorCategories?.has(facets.armorCategory),
      );
      const matchesGroup = Boolean(facets.armorGroup && armorGroups?.has(facets.armorGroup));
      if (!matchesCategory && !matchesGroup) return false;
    }
  } else {
    // Legacy Delve contract: OR inside each list, AND between category and group / weapon and armor.
    if (
      weaponCategories &&
      (!facets.weaponCategory || !weaponCategories.has(facets.weaponCategory))
    ) {
      return false;
    }
    if (weaponGroups && (!facets.weaponGroup || !weaponGroups.has(facets.weaponGroup))) {
      return false;
    }
    if (
      armorCategories &&
      (!facets.armorCategory || !armorCategories.has(facets.armorCategory))
    ) {
      return false;
    }
    if (armorGroups && (!facets.armorGroup || !armorGroups.has(facets.armorGroup))) return false;
  }

  const consumableCategories =
    compiled !== undefined
      ? compiled.consumableCategories
      : query.consumableCategories?.length
        ? new Set<string>(query.consumableCategories)
        : null;
  if (
    consumableCategories &&
    (!facets.consumableCategory || !consumableCategories.has(facets.consumableCategory))
  ) {
    return false;
  }

  if (query.equipmentMagic) {
    const isAlchemical = traitSet.has('alchemical');
    let isMagical = false;
    for (const tr of traitSet) {
      if (MAGICAL_TRAITS.has(tr)) {
        isMagical = true;
        break;
      }
    }
    if (query.equipmentMagic === 'alchemical' && !isAlchemical) return false;
    if (query.equipmentMagic === 'magical' && !isMagical) return false;
    if (query.equipmentMagic === 'mundane' && (isMagical || isAlchemical)) return false;
  }

  if (query.minPriceGp !== undefined) {
    const gp = (entry.priceCp ?? 0) / 100;
    if (gp < query.minPriceGp) return false;
  }
  if (query.maxPriceGp !== undefined) {
    const gp = (entry.priceCp ?? 0) / 100;
    if (gp > query.maxPriceGp) return false;
  }

  // Feats
  const featCategories =
    compiled !== undefined
      ? compiled.featCategories
      : query.featCategories?.length
        ? new Set<string>(query.featCategories)
        : null;
  if (featCategories && (!facets.featCategory || !featCategories.has(facets.featCategory))) {
    return false;
  }

  // Hazards
  if (query.hazardComplexity) {
    const complex = Boolean(facets.isComplex);
    if (query.hazardComplexity === 'complex' && !complex) return false;
    if (query.hazardComplexity === 'simple' && complex) return false;
  }
  if (query.minStealthDc !== undefined) {
    if (facets.stealthDc === undefined || facets.stealthDc < query.minStealthDc) return false;
  }
  if (query.maxStealthDc !== undefined) {
    if (facets.stealthDc === undefined || facets.stealthDc > query.maxStealthDc) return false;
  }

  // Spells
  const spellCategories =
    compiled !== undefined
      ? compiled.spellCategories
      : query.spellCategories?.length
        ? new Set<string>(query.spellCategories)
        : null;
  if (spellCategories && (!facets.spellCategory || !spellCategories.has(facets.spellCategory))) {
    return false;
  }

  const spellDefenses =
    compiled !== undefined
      ? compiled.spellDefenses
      : query.spellDefenses?.length
        ? new Set<string>(query.spellDefenses)
        : null;
  if (spellDefenses && (!facets.spellDefense || !spellDefenses.has(facets.spellDefense))) {
    return false;
  }

  const spellAreas =
    compiled !== undefined
      ? compiled.spellAreas
      : query.spellAreas?.length
        ? new Set<string>(query.spellAreas)
        : null;
  if (spellAreas && (!facets.spellArea || !spellAreas.has(facets.spellArea))) return false;

  const spellRanks =
    compiled !== undefined
      ? compiled.spellRanks
      : query.spellRanks?.length
        ? new Set<number>(query.spellRanks)
        : null;
  if (spellRanks) {
    const effectiveRank =
      facets.spellCategory === 'cantrip' || traitSet.has('cantrip')
        ? 0
        : (entry.rank ?? entry.level);
    if (!spellRanks.has(effectiveRank)) return false;
  }

  return true;
}

/** Convenience helper for checking a single entry outside `CompendiumSearchCore` (e.g. FTS5 hits). */
export function matchesEntryQuery(
  entry: Pf2eCompendiumEntry,
  query: CompendiumSearchQuery,
): boolean {
  const facets = entry.facets ?? extractEntryFacets(entry);
  const traitSet = new Set(entry.traits.map((t) => normalizeRuEn(t)));
  return matchesCompendiumFacets(
    entry,
    facets,
    traitSet,
    normalizeSourceValue(entry.source),
    entryHasRussian(entry),
    query,
  );
}

/** Same bilingual text blob `CompendiumSearchCore` indexes (names, slug and traits). */
export function compendiumSearchBlob(
  entry: Pf2eCompendiumEntry,
  traitLabels: Readonly<Record<string, string>> = CORE_TRAIT_LABELS_RU,
): string {
  const traitsLower = entry.traits.map((t) => normalizeRuEn(t));
  const traitsRuLower = entry.traits
    .map((t) => normalizeRuEn(formatTraitLabel(t, 'ru', traitLabels)))
    .filter((ru, idx) => ru && ru !== traitsLower[idx]);
  return `${normalizeRuEn(entry.nameRu)} ${normalizeRuEn(entry.nameEn)} ${entry.slug.toLowerCase()} ${traitsLower.join(' ')} ${traitsRuLower.join(' ')}`;
}

/** Checks query text tokens against the same blob `CompendiumSearchCore` uses. */
export function matchesEntryText(
  entry: Pf2eCompendiumEntry,
  text: string | undefined,
  traitLabels: Readonly<Record<string, string>> = CORE_TRAIT_LABELS_RU,
): boolean {
  const tokens = text ? tokenizeQuery(text) : [];
  if (tokens.length === 0) return true;
  const blob = compendiumSearchBlob(entry, traitLabels);
  return tokens.every((tok) => blob.includes(tok));
}

export function sortCompendiumEntries(
  entries: Pf2eCompendiumEntry[],
  sortBy: CompendiumSearchQuery['sortBy'],
  locale: 'ru' | 'en' = 'ru',
): Pf2eCompendiumEntry[] {
  if (!sortBy || sortBy === 'relevance') return entries;
  const pickName = (e: Pf2eCompendiumEntry) =>
    locale === 'ru' ? e.nameRu || e.nameEn : e.nameEn || e.nameRu;
  const cmp = (a: string, b: string) => a.localeCompare(b, locale);
  const byId = (a: Pf2eCompendiumEntry, b: Pf2eCompendiumEntry) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  return entries.sort((a, b) => {
    switch (sortBy) {
      case 'name-asc':
        return cmp(pickName(a), pickName(b)) || a.level - b.level || byId(a, b);
      case 'name-desc':
        return cmp(pickName(b), pickName(a)) || a.level - b.level || byId(a, b);
      case 'level-asc':
        return a.level - b.level || cmp(pickName(a), pickName(b)) || byId(a, b);
      case 'level-desc':
        return b.level - a.level || cmp(pickName(a), pickName(b)) || byId(a, b);
      case 'price-asc':
        return (a.priceCp ?? 0) - (b.priceCp ?? 0) || cmp(pickName(a), pickName(b)) || byId(a, b);
      case 'price-desc':
        return (b.priceCp ?? 0) - (a.priceCp ?? 0) || cmp(pickName(a), pickName(b)) || byId(a, b);
      default:
        return 0;
    }
  });
}

export class CompendiumSearchCore {
  private readonly records: IndexedRecord[] = [];
  private readonly byId = new Map<string, Pf2eCompendiumEntry>();
  private readonly bySlug = new Map<string, Pf2eCompendiumEntry[]>();
  private readonly byCategory = new Map<CompendiumCategory, IndexedRecord[]>();
  private traitLabels: Record<string, string> = { ...CORE_TRAIT_LABELS_RU };
  private uuidIndex: CompendiumUuidIndex | null = null;
  private uuidIndexBuilds = 0;
  /** Bounded single-entry cache of the last fully filtered and sorted result set. */
  private searchCache: { key: string; ordered: Pf2eCompendiumEntry[] } | null = null;
  private searchBuilds = 0;

  constructor(initialEntries: readonly Pf2eCompendiumEntry[] = []) {
    if (initialEntries.length > 0) this.addEntries(initialEntries);
  }

  get size(): number {
    return this.records.length;
  }

  setTraitLabels(labels: Readonly<Record<string, string>>): void {
    this.traitLabels = { ...CORE_TRAIT_LABELS_RU, ...labels };
    this.searchCache = null;
  }

  getTraitLabels(): Readonly<Record<string, string>> {
    return this.traitLabels;
  }

  private buildRecord(entry: Pf2eCompendiumEntry): IndexedRecord {
    const facets = entry.facets ?? extractEntryFacets(entry);
    const nameRuLower = normalizeRuEn(entry.nameRu);
    const nameEnLower = normalizeRuEn(entry.nameEn);
    const traitsLower = entry.traits.map((t) => normalizeRuEn(t));
    const traitsRuLower = entry.traits
      .map((t) => normalizeRuEn(formatTraitLabel(t, 'ru', this.traitLabels)))
      .filter((ru, idx) => ru && ru !== traitsLower[idx]);
    const hasRu = entryHasRussian(entry);
    return {
      entry,
      facets,
      searchBlob: `${nameRuLower} ${nameEnLower} ${entry.slug.toLowerCase()} ${traitsLower.join(' ')} ${traitsRuLower.join(' ')}`,
      nameRuLower,
      nameEnLower,
      sourceLower: normalizeSourceValue(entry.source),
      traitSet: new Set(traitsLower),
      hasRu,
    };
  }

  addEntries(entries: readonly Pf2eCompendiumEntry[]): void {
    if (entries.length > 0) {
      this.uuidIndex = null;
      this.searchCache = null;
    }
    for (const entry of entries) {
      if (this.byId.has(entry.id)) continue;
      const rec = this.buildRecord(entry);
      this.records.push(rec);
      this.byId.set(entry.id, entry);
      let slugList = this.bySlug.get(entry.slug);
      if (!slugList) {
        slugList = [];
        this.bySlug.set(entry.slug, slugList);
      }
      slugList.push(entry);
      let catList = this.byCategory.get(entry.category);
      if (!catList) {
        catList = [];
        this.byCategory.set(entry.category, catList);
      }
      catList.push(rec);
    }
  }

  /** Replaces an indexed entry by a richer copy with the same id (a hydrated summary). */
  replaceEntry(entry: Pf2eCompendiumEntry): void {
    this.uuidIndex = null;
    this.searchCache = null;
    if (!this.byId.has(entry.id)) {
      this.addEntries([entry]);
      return;
    }
    this.byId.set(entry.id, entry);
    const rebuilt = this.buildRecord(entry);
    const swap = (list: IndexedRecord[] | undefined) => {
      if (!list) return;
      const idx = list.findIndex((r) => r.entry.id === entry.id);
      if (idx >= 0) list[idx] = rebuilt;
    };
    swap(this.records);
    swap(this.byCategory.get(entry.category));
    const slugList = this.bySlug.get(entry.slug);
    if (slugList) {
      const idx = slugList.findIndex((e) => e.id === entry.id);
      if (idx >= 0) slugList[idx] = entry;
    }
  }

  getById(id: string): Pf2eCompendiumEntry | null {
    return this.byId.get(id) ?? null;
  }

  /** Number of times the lazy UUID resolution index has been built (diagnostics/tests). */
  get uuidResolutionIndexBuilds(): number {
    return this.uuidIndexBuilds;
  }

  /** Number of full filtered/sorted result sets built (cache misses, diagnostics/tests). */
  get searchResultBuilds(): number {
    return this.searchBuilds;
  }

  /** Resolves a compendium UUID reference against the summaries already in the index. */
  resolveUuid(uuid: string): CompendiumUuidResolution {
    if (!this.uuidIndex) {
      this.uuidIndex = new CompendiumUuidIndex(this.records.map((record) => record.entry));
      this.uuidIndexBuilds++;
    }
    return this.uuidIndex.resolve(uuid);
  }

  getBySlug(slug: string, category?: CompendiumCategory): Pf2eCompendiumEntry | null {
    const list = this.bySlug.get(slug);
    if (!list || list.length === 0) return null;
    if (!category) return list[0]!;
    return list.find((e) => e.category === category) ?? null;
  }

  getByCategory(category: CompendiumCategory): Pf2eCompendiumEntry[] {
    return (this.byCategory.get(category) ?? []).map((r) => r.entry);
  }

  allEntries(): Pf2eCompendiumEntry[] {
    return this.records.map((r) => r.entry);
  }

  /** Collects available facet values (traits, sources, category counts) for the browser sidebar. */
  getFacetCatalog(categories?: readonly CompendiumCategory[]): CompendiumFacetCatalog {
    const catSet = categories && categories.length > 0 ? new Set(categories) : null;
    const categoryCounts: Record<string, number> = {};
    for (const [cat, list] of this.byCategory) categoryCounts[cat] = list.length;

    const sources = new Set<string>();
    const castingTimes = new Set<string>();
    const weaponCategories = new Set<string>();
    const weaponGroups = new Set<string>();
    const armorCategories = new Set<string>();
    const armorGroups = new Set<string>();
    const traitCounts = new Map<string, number>();
    let totalCount = 0;
    let translatedCount = 0;

    for (const rec of this.records) {
      if (catSet && !catSet.has(rec.entry.category)) continue;
      totalCount++;
      if (rec.hasRu) translatedCount++;
      if (rec.entry.source) sources.add(rec.entry.source);
      if (rec.facets.castingTime) castingTimes.add(rec.facets.castingTime);
      if (rec.entry.category === 'weapon') {
        if (rec.facets.weaponCategory) weaponCategories.add(rec.facets.weaponCategory);
        if (rec.facets.weaponGroup) weaponGroups.add(rec.facets.weaponGroup);
      } else if (rec.entry.category === 'armor') {
        if (rec.facets.armorCategory) armorCategories.add(rec.facets.armorCategory);
        if (rec.facets.armorGroup) armorGroups.add(rec.facets.armorGroup);
      }
      for (const tr of rec.entry.traits) {
        const key = tr.toLowerCase();
        traitCounts.set(key, (traitCounts.get(key) ?? 0) + 1);
      }
    }

    const sortedTraits = [...traitCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([t]) => t);

    return {
      totalCount,
      translatedCount,
      categoryCounts,
      sources: [...sources].sort((a, b) => a.localeCompare(b)),
      traits: sortedTraits,
      castingTimes: sortCastingTimes(castingTimes),
      weaponCategories: [...weaponCategories].sort((a, b) => a.localeCompare(b)),
      weaponGroups: [...weaponGroups].sort((a, b) => a.localeCompare(b)),
      armorCategories: [...armorCategories].sort((a, b) => a.localeCompare(b)),
      armorGroups: [...armorGroups].sort((a, b) => a.localeCompare(b)),
      // The names that sheets and chat cards use win, so that a trait has one name everywhere
      traitLabels: { ...this.traitLabels, ...CORE_TRAIT_LABELS_RU },
    };
  }

  /** Dual-language search with 6-tab faceted filters, sorting, and relevance scoring. */
  search(query: CompendiumSearchQuery = {}): CompendiumSearchResult {
    const t0 = performance.now();
    const { offset, limit } = normalizeSearchPagination(query);
    const cacheKey = compendiumSearchCacheKey(query);
    let ordered: Pf2eCompendiumEntry[];

    if (this.searchCache?.key === cacheKey) {
      ordered = this.searchCache.ordered;
    } else {
      const tokens = query.text ? tokenizeQuery(query.text) : [];
      const catFilter =
        query.categories && query.categories.length > 0 ? new Set<string>(query.categories) : null;

      const compiled = {
        catFilter,
        rarityFilter:
          query.rarities && query.rarities.length > 0 ? new Set<string>(query.rarities) : null,
        requiredTraits: (query.traits ?? []).map((t) => normalizeRuEn(t)),
        omittedTraits: (query.omitTraits ?? []).map((t) => normalizeRuEn(t)),
        sourceFilters: normalizeSourceSelection(query),
        traditionsFilter: query.traditions?.length
          ? query.traditions
          : query.tradition
            ? [query.tradition]
            : null,
        actionCosts: query.actionCosts?.length ? new Set<string>(query.actionCosts) : null,
        castingTimes: (() => {
          const selected = normalizeCastingTimeSelection(query.castingTimes);
          return selected.length > 0 ? new Set<string>(selected) : null;
        })(),
        actionCategories: query.actionCategories?.length
          ? new Set<string>(query.actionCategories)
          : null,
        skills: query.skills?.length ? new Set<string>(query.skills) : null,
        sizes: query.sizes?.length ? new Set<string>(query.sizes) : null,
        weaponCategories: query.weaponCategories?.length
          ? new Set<string>(query.weaponCategories)
          : null,
        weaponGroups: query.weaponGroups?.length ? new Set<string>(query.weaponGroups) : null,
        armorCategories: query.armorCategories?.length
          ? new Set<string>(query.armorCategories)
          : null,
        armorGroups: query.armorGroups?.length ? new Set<string>(query.armorGroups) : null,
        weaponArmorFilterMode:
          query.weaponArmorFilterMode === 'foundry' ? ('foundry' as const) : ('legacy' as const),
        consumableCategories: query.consumableCategories?.length
          ? new Set<string>(query.consumableCategories)
          : null,
        featCategories: query.featCategories?.length
          ? new Set<string>(query.featCategories)
          : null,
        spellCategories: query.spellCategories?.length
          ? new Set<string>(query.spellCategories)
          : null,
        spellDefenses: query.spellDefenses?.length ? new Set<string>(query.spellDefenses) : null,
        spellAreas: query.spellAreas?.length ? new Set<string>(query.spellAreas) : null,
        spellRanks: query.spellRanks?.length ? new Set<number>(query.spellRanks) : null,
      };

      const pool: readonly IndexedRecord[] =
        catFilter && catFilter.size === 1
          ? (this.byCategory.get(Array.from(catFilter)[0] as CompendiumCategory) ?? [])
          : this.records;

      const scored: Array<{ entry: Pf2eCompendiumEntry; score: number }> = [];
      const fullLower = normalizeRuEn(query.text?.trim() ?? '');

      for (let i = 0; i < pool.length; i++) {
        const rec = pool[i]!;
        const e = rec.entry;
        if (
          !matchesCompendiumFacets(
            e,
            rec.facets,
            rec.traitSet,
            rec.sourceLower,
            rec.hasRu,
            query,
            compiled,
          )
        ) {
          continue;
        }

        let score = 1;
        if (tokens.length > 0) {
          if (!tokens.every((tok) => rec.searchBlob.includes(tok))) continue;
          if (
            rec.nameRuLower === fullLower ||
            rec.nameEnLower === fullLower ||
            e.slug === fullLower
          ) {
            score = 100;
          } else if (
            rec.nameRuLower.startsWith(fullLower) ||
            rec.nameEnLower.startsWith(fullLower)
          ) {
            score = 50;
          } else if (rec.nameRuLower.includes(fullLower) || rec.nameEnLower.includes(fullLower)) {
            score = 20;
          } else {
            score = 5;
          }
        }
        scored.push({ entry: e, score });
      }

      const sortBy = query.sortBy ?? 'relevance';
      const sortLocale = query.sortLocale ?? 'ru';
      if (sortBy === 'relevance') {
        if (tokens.length > 0) {
          scored.sort(
            (a, b) =>
              b.score - a.score ||
              a.entry.level - b.entry.level ||
              (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0),
          );
        }
        ordered = scored.map((s) => s.entry);
      } else {
        ordered = sortCompendiumEntries(
          scored.map((s) => s.entry),
          sortBy,
          sortLocale,
        );
      }
      this.searchCache = { key: cacheKey, ordered };
      this.searchBuilds++;
    }

    return {
      entries: ordered.slice(offset, offset + limit),
      totalMatches: ordered.length,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    };
  }
}
