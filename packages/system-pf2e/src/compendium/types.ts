import type { MagicTradition, Rarity } from '../constants/index.js';
import type { Pf2eActorType, Pf2eItemType } from '../schemas/index.js';

/**
 * Bilingual RU + EN Compendium Entry Schema for PF2e Remaster.
 * Designed for < 15 ms instant dual-language search (both RU and EN simultaneously),
 * faceted filtering, on-the-fly locale switching, and 1-click document instantiation.
 */

export type CompendiumCategory = Pf2eItemType | 'npc' | 'hazard' | 'vehicle' | 'familiar' | 'rune';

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
  /** Compendium entry this item was copied from (`fvtt-…`). */
  readonly sourceRef?: string;
  /** `system` holds only the fields that differ from `sourceRef`; expand before importing. */
  readonly compact?: boolean;
  /** Delve item system; `descriptionRu` holds the Russian text when there is one. */
  readonly system: Readonly<Record<string, unknown>>;
}

export interface CompendiumSearchQuery {
  readonly text?: string;
  readonly categories?: readonly CompendiumCategory[];
  readonly minLevel?: number;
  readonly maxLevel?: number;
  readonly rarities?: readonly Rarity[];
  readonly traits?: readonly string[];
  readonly tradition?: MagicTradition;
  readonly source?: string;
  readonly limit?: number;
}

export interface CompendiumSearchResult {
  readonly entries: readonly Pf2eCompendiumEntry[];
  readonly totalMatches: number;
  readonly durationMs: number;
}
