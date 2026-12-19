import type { MagicTradition, Rarity } from '../constants/index.js';
import type { Pf2eActorType, Pf2eItemType } from '../schemas/index.js';

/**
 * Bilingual RU + EN Compendium Entry Schema for PF2e Remaster.
 * Designed for < 15 ms instant dual-language search (both RU and EN simultaneously),
 * faceted filtering, on-the-fly locale switching, and 1-click document instantiation.
 */

export type CompendiumCategory =
  | Pf2eItemType
  | 'npc'
  | 'hazard'
  | 'vehicle'
  | 'familiar'
  | 'rune';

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
  readonly embeddedItems?: readonly {
    readonly name: string;
    readonly type: Pf2eItemType;
    readonly system: Readonly<Record<string, unknown>>;
  }[];
  /** Optional actor type override when documentType === 'Actor'. */
  readonly actorType?: Pf2eActorType;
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
