import type { ActorDocument, ItemDocument, SearchableEntry } from '@delve/shared';
import type { CompendiumUuidResolution } from '@delve/sdk';
import {
  createPf2eActor,
  createPf2eItem,
  type Pf2eActorType,
  type Pf2eItemType,
} from '../schemas/index.js';
import { preparePf2eActor, preparePf2eItem } from '../actors/index.js';
import { entryUuid } from './itemQuery.js';
import { CompendiumSearchCore } from './searchCore.js';
import { creatureNotes, spellNameRu, translateStatBlock } from './statBlockTexts.js';
import type {
  CompendiumCategory,
  CompendiumFacetCatalog,
  CompendiumSearchQuery,
  CompendiumSearchResult,
  Pf2eCompendiumEntry,
} from './types.js';

/**
 * Bilingual PF2e compendium on the main thread: search is delegated to `CompendiumSearchCore`
 * (the same code the compendium worker runs); this class adds display helpers and turns entries
 * into prepared Delve documents.
 */
export class Pf2eBilingualCompendium {
  private readonly core: CompendiumSearchCore;
  private locale: 'ru' | 'en' = 'ru';

  constructor(initialEntries: readonly Pf2eCompendiumEntry[] = []) {
    this.core = new CompendiumSearchCore(initialEntries);
  }

  get size(): number {
    return this.core.size;
  }

  getLocale(): 'ru' | 'en' {
    return this.locale;
  }

  /** Switches display language on the fly without re-indexing or reloading! */
  setLocale(locale: 'ru' | 'en'): void {
    this.locale = locale;
  }

  getDisplayName(entry: Pf2eCompendiumEntry, locale: 'ru' | 'en' = this.locale): string {
    return locale === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn || entry.nameRu;
  }

  getDisplayDescription(entry: Pf2eCompendiumEntry, locale: 'ru' | 'en' = this.locale): string {
    return locale === 'ru' ? entry.descRu || entry.descEn : entry.descEn || entry.descRu;
  }

  addEntries(entries: readonly Pf2eCompendiumEntry[]): void {
    this.core.addEntries(entries);
  }

  /** Swaps a summary for the full entry with the same id. */
  replaceEntry(entry: Pf2eCompendiumEntry): void {
    this.core.replaceEntry(entry);
  }

  getById(id: string): Pf2eCompendiumEntry | null {
    return this.core.getById(id);
  }

  /** Number of times the lazy UUID resolution index has been built (diagnostics/tests). */
  get uuidResolutionIndexBuilds(): number {
    return this.core.uuidResolutionIndexBuilds;
  }

  /** Resolves a compendium UUID reference against the loaded entries. */
  resolveUuid(uuid: string): CompendiumUuidResolution {
    return this.core.resolveUuid(uuid);
  }

  getBySlug(slug: string, category?: CompendiumCategory): Pf2eCompendiumEntry | null {
    return this.core.getBySlug(slug, category);
  }

  getByCategory(category: CompendiumCategory): Pf2eCompendiumEntry[] {
    return this.core.getByCategory(category);
  }

  /** Instant dual-language RU + EN search with faceted filters & relevance scoring. */
  search(query: CompendiumSearchQuery = {}): CompendiumSearchResult {
    return this.core.search(query);
  }

  getFacetCatalog(categories?: readonly CompendiumCategory[]): CompendiumFacetCatalog {
    return this.core.getFacetCatalog(categories);
  }

  setTraitLabels(labels: Readonly<Record<string, string>>): void {
    this.core.setTraitLabels(labels);
  }

  getTraitLabels(): Readonly<Record<string, string>> {
    return this.core.getTraitLabels();
  }

  /**
   * Instantiates a compendium entry directly into a prepared Delve PF2e `ItemDocument` or `ActorDocument`.
   */
  instantiateDocument(
    entry: Pf2eCompendiumEntry,
    locale: 'ru' | 'en' = this.locale,
  ): ActorDocument | ItemDocument {
    const displayName = this.getDisplayName(entry, locale);
    const desc = this.getDisplayDescription(entry, locale);

    if (entry.documentType === 'Actor') {
      const actorType: Pf2eActorType =
        entry.actorType ??
        (entry.category === 'hazard' ||
        entry.category === 'vehicle' ||
        entry.category === 'familiar'
          ? entry.category
          : 'npc');

      const embedded = (entry.embeddedItems ?? [])
        .filter((ei) => !ei.compact)
        .map((ei) => {
          const itemSystem = { ...ei.system } as Record<string, unknown>;
          const descRu =
            typeof itemSystem.descriptionRu === 'string' ? itemSystem.descriptionRu : '';
          delete itemSystem.descriptionRu;
          if (locale === 'ru' && descRu) {
            itemSystem.descriptionEn = itemSystem.description ?? '';
            itemSystem.description = descRu;
          }
          const nameRu =
            ei.nameRu && ei.type === 'spell' ? spellNameRu(ei.nameRu, ei.name) : ei.nameRu;
          const name = locale === 'ru' && nameRu ? nameRu : ei.name;
          return createPf2eItem(ei.type, name, itemSystem, {
            ...(ei.id ? { id: ei.id } : {}),
            ...(ei.img ? { img: ei.img } : {}),
          });
        });

      const system: Record<string, unknown> = { ...entry.system, rules: [...entry.rules] };
      const notes =
        actorType === 'npc' && locale === 'ru' ? creatureNotes(entry.descRu, entry.descEn) : null;
      const shown = notes ? notes.publicNotes : desc;
      if (shown) {
        // Compendium actors carry their notes as the entry description (one copy, two languages).
        const details = { ...((system.details as Record<string, unknown> | undefined) ?? {}) };
        const key = actorType === 'npc' ? 'publicNotes' : 'description';
        if (!details[key]) details[key] = shown;
        system.details = details;
      }
      const { privateNotes, ...details } = (system.details ?? {}) as Record<string, unknown>;
      system.details = details;
      if (locale === 'ru' && actorType === 'npc') translateStatBlock(system);
      const actor = createPf2eActor(actorType, displayName, system, embedded, {
        img: entry.img ?? '',
        gmNotes: [privateNotes, notes?.gmNotes].filter(Boolean).join('<hr>'),
      });
      return preparePf2eActor(actor);
    }

    const itemType: Pf2eItemType =
      entry.category === 'rune' ? 'equipment' : (entry.category as Pf2eItemType);
    const item = createPf2eItem(
      itemType,
      displayName,
      {
        slug: entry.slug,
        description: desc,
        descriptionEn: entry.descEn,
        traits: { value: [...entry.traits], rarity: entry.rarity },
        rules: [...entry.rules],
        source: entry.source,
        ...entry.system,
      } as Record<string, unknown>,
      { img: entry.img ?? '' },
    );
    const sourceId = entryUuid(entry);
    if (sourceId) item.flags = { ...item.flags, core: { sourceId } } as ItemDocument['flags'];
    return preparePf2eItem(item);
  }

  /**
   * Exports entries as core `@delve/shared` `SearchableEntry[]` for the VTT `Ctrl+K` GlobalSearchIndex!
   */
  toGlobalSearchEntries(packId: string, documentTypeFilter?: 'Actor' | 'Item'): SearchableEntry[] {
    const out: SearchableEntry[] = [];
    for (const entry of this.core.allEntries()) {
      if (documentTypeFilter && entry.documentType !== documentTypeFilter) continue;
      out.push({
        id: entry.id,
        documentType: entry.documentType,
        name: entry.nameRu || entry.nameEn,
        altName: entry.nameEn,
        subtitle: `${entry.category} · ур. ${entry.level} · ${entry.source}`,
        body: entry.descRu || entry.descEn,
        tags: [...entry.traits, entry.category, entry.rarity, ...(entry.traditions ?? [])],
        source: 'compendium',
        packId,
        system: 'delve.system.pf2e',
        level: entry.level,
        rarity: entry.rarity,
        img: entry.img ?? null,
      });
    }
    return out;
  }
}
