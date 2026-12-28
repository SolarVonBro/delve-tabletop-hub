import type { MagicTradition, Rarity } from '../constants/index.js';
import type { Pf2eActorType, Pf2eItemType } from '../schemas/index.js';

/**
 * Bilingual RU + EN Compendium Entry Schema for PF2e Remaster.
 * Designed for < 15 ms instant dual-language search (both RU and EN simultaneously),
 * 6-tab Foundry-grade faceted filtering, on-the-fly locale switching, and 1-click instantiation.
 */

export type CompendiumCategory = Pf2eItemType | 'npc' | 'hazard' | 'vehicle' | 'familiar' | 'rune';

export type CompendiumActionCost =
  '1' | '2' | '3' | 'reaction' | 'free' | 'passive' | 'exploration';

export type CompendiumSpellCategory = 'spell' | 'cantrip' | 'focus' | 'ritual';
export type CompendiumSpellDefense = 'ac' | 'fortitude' | 'reflex' | 'will' | 'none';
export type CompendiumSpellArea = 'burst' | 'cone' | 'emanation' | 'line' | 'square';

/**
 * Compact pre-indexed metadata extracted at build time (or from `entry.system`) so all 6 tabs of
 * the PF2e Compendium Browser filter 30,000+ entries in < 15 ms without loading segment files.
 */
export interface CompendiumEntryFacets {
  readonly actionCost?: CompendiumActionCost;
  /** Exact normalized spell casting time (e.g. `1-to-3`, `10-minutes`, `reaction`). */
  readonly castingTime?: string;
  readonly actionCategory?: string;
  readonly featCategory?: string;
  readonly weaponCategory?: string;
  readonly weaponGroup?: string;
  readonly armorCategory?: string;
  readonly armorGroup?: string;
  readonly consumableCategory?: string;
  readonly size?: string;
  readonly isComplex?: boolean;
  readonly stealthDc?: number;
  readonly spellCategory?: CompendiumSpellCategory;
  readonly spellDefense?: CompendiumSpellDefense;
  readonly spellArea?: CompendiumSpellArea;
  readonly skills?: readonly string[];
  /** `true` when the entry has a Russian name or Russian description. */
  readonly hasRu?: boolean;
}

export interface Pf2eCompendiumEntry {
  readonly id: string;
  readonly slug: string;
  readonly documentType: 'Actor' | 'Item';
  readonly category: CompendiumCategory;
  readonly nameRu: string;
  readonly nameEn: string;
  readonly descRu: string;
  readonly descEn: string;
  readonly level: number;
  readonly rank?: number;
  readonly rarity: Rarity;
  readonly traits: readonly string[];
  readonly traditions?: readonly MagicTradition[];
  readonly priceCp?: number;
  readonly source: string;
  readonly img?: string;
  /** Pre-indexed tab-specific facets for instant filtering over summaries. */
  readonly facets?: CompendiumEntryFacets;
  /** Preserved Foundry-compatible Rule Elements ready for actor/item instantiation. */
  readonly rules: readonly Record<string, unknown>[];
  /** Structured system payload for instantiating the Actor or Item document. */
  readonly system: Readonly<Record<string, unknown>>;
  /** Optional embedded items (e.g. NPC strikes/abilities). */
  readonly embeddedItems?: readonly Pf2eEmbeddedItem[];
  /** Optional actor type override when documentType === 'Actor'. */
  readonly actorType?: Pf2eActorType;
  /** A search summary from the segmented index: texts, rules and data are not loaded yet. */
  readonly partial?: boolean;
}

/** An item carried by a compendium actor (NPC strike, ability, spell, gear). */
export interface Pf2eEmbeddedItem {
  /** Source id, kept so spells stay linked to their spellcasting entry. */
  readonly id?: string;
  readonly name: string;
  readonly nameRu?: string;
  readonly type: Pf2eItemType;
  readonly img?: string;
  /** Compendium entry this item was copied from (`fvtt-…`). */
  readonly sourceRef?: string;
  /** `system` holds only the fields that differ from `sourceRef`; expand before importing. */
  readonly compact?: boolean;
  /** Delve item system; `descriptionRu` holds the Russian text when there is one. */
  readonly system: Readonly<Record<string, unknown>>;
}

export type CompendiumSortBy =
  'relevance' | 'name-asc' | 'name-desc' | 'level-asc' | 'level-desc' | 'price-asc' | 'price-desc';

export interface CompendiumSearchQuery {
  readonly text?: string;
  readonly categories?: readonly CompendiumCategory[];
  readonly minLevel?: number;
  readonly maxLevel?: number;
  readonly rarities?: readonly Rarity[];
  readonly traits?: readonly string[];
  readonly traitMode?: 'and' | 'or';
  /** Entries with any of these traits are left out. */
  readonly omitTraits?: readonly string[];
  /** Single tradition (legacy) or multiple traditions (6-tab browser). */
  readonly tradition?: MagicTradition;
  readonly traditions?: readonly MagicTradition[];
  readonly source?: string;
  /** Exact normalized source selection; takes priority over legacy `source`. */
  readonly sources?: readonly string[];
  /** When `true`, only entries with Russian translation (name or description) are returned. */
  readonly onlyTranslated?: boolean;
  readonly sortBy?: CompendiumSortBy;
  readonly sortLocale?: 'ru' | 'en';
  // Tab-specific facets
  readonly actionCosts?: readonly CompendiumActionCost[];
  /** Exact normalized spell casting times; OR between values, AND with other filters. */
  readonly castingTimes?: readonly string[];
  readonly actionCategories?: readonly string[];
  readonly skills?: readonly string[];
  readonly sizes?: readonly string[];
  readonly weaponCategories?: readonly string[];
  readonly weaponGroups?: readonly string[];
  readonly armorCategories?: readonly string[];
  readonly armorGroups?: readonly string[];
  /**
   * How weapon/armor categories and groups combine. `legacy` (default) keeps the historical
   * Delve contract: OR inside each list and AND between category and group. `foundry` matches
   * the PF2e equipment tab: OR across all selected weapon categories + groups (and separately
   * across all selected armor categories + groups), with AND between the weapon and armor panels.
   */
  readonly weaponArmorFilterMode?: 'legacy' | 'foundry';
  readonly consumableCategories?: readonly string[];
  readonly equipmentMagic?: 'magical' | 'alchemical' | 'mundane';
  readonly minPriceGp?: number;
  readonly maxPriceGp?: number;
  readonly featCategories?: readonly string[];
  readonly hazardComplexity?: 'simple' | 'complex';
  readonly minStealthDc?: number;
  readonly maxStealthDc?: number;
  readonly spellCategories?: readonly CompendiumSpellCategory[];
  readonly spellDefenses?: readonly CompendiumSpellDefense[];
  readonly spellAreas?: readonly CompendiumSpellArea[];
  /** Spell ranks: `0` matches cantrips, `1..10` match leveled spells of that rank. */
  readonly spellRanks?: readonly number[];
  /** Zero-based offset into the ordered result set. Defaults to `0`. */
  readonly offset?: number;
  readonly limit?: number;
}

export interface CompendiumSearchResult {
  readonly entries: readonly Pf2eCompendiumEntry[];
  readonly totalMatches: number;
  readonly durationMs: number;
}

export interface CompendiumFacetCatalog {
  readonly totalCount: number;
  readonly translatedCount: number;
  readonly categoryCounts: Readonly<Record<string, number>>;
  readonly sources: readonly string[];
  readonly traits: readonly string[];
  readonly traitLabels: Readonly<Record<string, string>>;
  /** Exact casting-time values actually present in the loaded spell catalog. */
  readonly castingTimes?: readonly string[];
  /** Weapon/armor category/group values present in the loaded catalog (full index, not a page). */
  readonly weaponCategories?: readonly string[];
  readonly weaponGroups?: readonly string[];
  readonly armorCategories?: readonly string[];
  readonly armorGroups?: readonly string[];
}
