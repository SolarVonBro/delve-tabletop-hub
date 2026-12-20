import type {
  CompendiumCategory,
  CompendiumSearchQuery,
  CompendiumSearchResult,
  Pf2eCompendiumEntry,
} from './types.js';

/**
 * Dependency-free bilingual (RU + EN) search over compendium entries.
 *
 * It imports nothing at runtime, so the same code runs in the compendium Web Worker (which has no
 * host runtime bridge) and on the main thread inside `Pf2eBilingualCompendium`.
 */

interface IndexedRecord {
  readonly entry: Pf2eCompendiumEntry;
  readonly searchBlob: string;
  readonly nameRuLower: string;
  readonly nameEnLower: string;
  readonly traitSet: ReadonlySet<string>;
}

export function normalizeRuEn(raw: string): string {
  return raw.toLowerCase().replace(/ё/g, 'е');
}

export function tokenizeQuery(raw: string): string[] {
  return normalizeRuEn(raw)
    .trim()
    .split(/[\s,;:()[\]/]+/)
    .filter((t) => t.length > 0);
}

export class CompendiumSearchCore {
  private readonly records: IndexedRecord[] = [];
  private readonly byId = new Map<string, Pf2eCompendiumEntry>();
  private readonly bySlug = new Map<string, Pf2eCompendiumEntry[]>();
  private readonly byCategory = new Map<CompendiumCategory, IndexedRecord[]>();

  constructor(initialEntries: readonly Pf2eCompendiumEntry[] = []) {
    if (initialEntries.length > 0) this.addEntries(initialEntries);
  }

  get size(): number {
    return this.records.length;
  }

  addEntries(entries: readonly Pf2eCompendiumEntry[]): void {
    for (const entry of entries) {
      if (this.byId.has(entry.id)) continue;
      const nameRuLower = normalizeRuEn(entry.nameRu);
      const nameEnLower = normalizeRuEn(entry.nameEn);
      const traitsLower = entry.traits.map((t) => normalizeRuEn(t));
      const rec: IndexedRecord = {
        entry,
        searchBlob: `${nameRuLower} ${nameEnLower} ${entry.slug.toLowerCase()} ${traitsLower.join(' ')}`,
        nameRuLower,
        nameEnLower,
        traitSet: new Set(traitsLower),
      };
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
    if (!this.byId.has(entry.id)) {
      this.addEntries([entry]);
      return;
    }
    this.byId.set(entry.id, entry);
    const swap = <T extends { entry: Pf2eCompendiumEntry }>(list: T[] | undefined) => {
      if (!list) return;
      const idx = list.findIndex((r) => r.entry.id === entry.id);
      if (idx >= 0) list[idx] = { ...list[idx]!, entry };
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

  /** Dual-language search with faceted filters and relevance scoring. */
  search(query: CompendiumSearchQuery = {}): CompendiumSearchResult {
    const t0 = performance.now();
    const tokens = query.text ? tokenizeQuery(query.text) : [];
    const catFilter =
      query.categories && query.categories.length > 0 ? new Set(query.categories) : null;
    const rarityFilter =
      query.rarities && query.rarities.length > 0 ? new Set(query.rarities) : null;
    const requiredTraits = (query.traits ?? []).map((t) => t.toLowerCase());
    const sourceFilter = query.source?.trim().toLowerCase() ?? null;
    const limit = query.limit ?? 50;

    const pool: readonly IndexedRecord[] =
      catFilter && catFilter.size === 1
        ? (this.byCategory.get(Array.from(catFilter)[0]!) ?? [])
        : this.records;

    const scored: Array<{ entry: Pf2eCompendiumEntry; score: number }> = [];
    const fullLower = normalizeRuEn(query.text?.trim() ?? '');

    for (let i = 0; i < pool.length; i++) {
      const rec = pool[i]!;
      const e = rec.entry;
      if (catFilter && !catFilter.has(e.category)) continue;
      if (query.minLevel !== undefined && e.level < query.minLevel) continue;
      if (query.maxLevel !== undefined && e.level > query.maxLevel) continue;
      if (rarityFilter && !rarityFilter.has(e.rarity)) continue;
      if (query.tradition && (!e.traditions || !e.traditions.includes(query.tradition))) continue;
      if (sourceFilter && !e.source.toLowerCase().includes(sourceFilter)) continue;
      if (requiredTraits.length > 0 && !requiredTraits.every((rt) => rec.traitSet.has(rt))) {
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
        } else if (rec.nameRuLower.startsWith(fullLower) || rec.nameEnLower.startsWith(fullLower)) {
          score = 50;
        } else if (rec.nameRuLower.includes(fullLower) || rec.nameEnLower.includes(fullLower)) {
          score = 20;
        } else {
          score = 5;
        }
      }
      scored.push({ entry: e, score });
    }

    if (tokens.length > 0) {
      scored.sort((a, b) => b.score - a.score || a.entry.level - b.entry.level);
    }

    return {
      entries: scored.slice(0, limit).map((s) => s.entry),
      totalMatches: scored.length,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    };
  }
}
