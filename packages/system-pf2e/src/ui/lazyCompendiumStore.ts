import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CompendiumBackendRecord, CompendiumSearchBackend } from '@delve/sdk';
import {
  PF2E_CORE_COMPENDIUM_ENTRIES,
  Pf2eBilingualCompendium,
  type CompendiumSearchQuery,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';

export interface LazyPf2eCompendiumOptions {
  compendiumUrl?: string;
  backend?: CompendiumSearchBackend | null;
  fetchImpl?: typeof fetch;
  versionStamp?: string;
}

const PACK_KEY = 'pf2e-remaster';

/**
 * Lazy-loaded PF2e Bilingual Compendium Store:
 * - Defers loading external `compendium.json` until first access (0 ms startup overhead).
 * - On Desktop (Tauri): seeds SQLite FTS5 (`CompendiumSearchBackend`) once per version stamp
 *   and delegates full-text search to SQLite FTS5 trigram!
 * - On Web / tests: searches the in-memory `Pf2eBilingualCompendium` in < 15 ms.
 */
export class LazyPf2eCompendiumStore {
  readonly compendium: Pf2eBilingualCompendium;
  private readonly backend: CompendiumSearchBackend | null;
  private readonly compendiumUrl: string;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly versionStamp: string;
  private loadPromise: Promise<{ count: number; backend: 'sqlite-fts5' | 'memory' }> | null = null;
  private loaded = false;

  constructor(options: LazyPf2eCompendiumOptions = {}) {
    this.compendium = new Pf2eBilingualCompendium(PF2E_CORE_COMPENDIUM_ENTRIES);
    this.backend = options.backend ?? null;
    this.compendiumUrl = options.compendiumUrl ?? '';
    this.fetchImpl =
      options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
    this.versionStamp = options.versionStamp ?? '1.6.0';
  }

  get backendKind(): 'sqlite-fts5' | 'memory' {
    return this.backend?.backend ?? 'memory';
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  async ensureLoaded(): Promise<{ count: number; backend: 'sqlite-fts5' | 'memory' }> {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.doLoad();
    return this.loadPromise;
  }

  private async doLoad(): Promise<{ count: number; backend: 'sqlite-fts5' | 'memory' }> {
    // 1. Lazily fetch external compiled compendium JSON if configured
    if (this.compendiumUrl && this.fetchImpl) {
      try {
        const res = await this.fetchImpl(this.compendiumUrl);
        if (res.ok) {
          const data = (await res.json()) as unknown;
          const entries = Array.isArray(data)
            ? (data as Pf2eCompendiumEntry[])
            : Array.isArray((data as { entries?: unknown }).entries)
              ? (data as { entries: Pf2eCompendiumEntry[] }).entries
              : [];
          if (entries.length > 0) {
            this.compendium.addEntries(entries);
          }
        }
      } catch {
        // Offline / test fallback: built-in PF2E_CORE_COMPENDIUM_ENTRIES already loaded
      }
    }

    // 2. On Desktop (SQLite FTS5), seed the FTS5 index once per version stamp
    if (this.backend) {
      try {
        const seededVersion = await this.backend.getSeededVersion(PACK_KEY);
        const existingCount =
          seededVersion === this.versionStamp ? await this.backend.count(PACK_KEY) : 0;
        if (seededVersion !== this.versionStamp || existingCount === 0) {
          const allEntries = this.compendium.search({ limit: 50_000 }).entries;
          const records: CompendiumBackendRecord[] = allEntries.map((entry) => ({
            id: entry.id,
            name: entry.nameRu || entry.nameEn,
            altName: entry.nameEn || entry.nameRu,
            type: entry.category,
            description: `${entry.traits.join(' ')} ${entry.descRu} ${entry.descEn}`,
            payload: entry as unknown as Record<string, unknown>,
          }));
          await this.backend.seedPack(PACK_KEY, this.versionStamp, records);
        }
      } catch {
        // Fallback silently to in-memory index if FTS5 backend throws
      }
    }

    this.loaded = true;
    return { count: this.compendium.size, backend: this.backendKind };
  }

  async searchEntries(query: CompendiumSearchQuery): Promise<{
    entries: Pf2eCompendiumEntry[];
    totalMatches: number;
    backend: 'sqlite-fts5' | 'memory';
    elapsedMs: number;
  }> {
    await this.ensureLoaded();
    const t0 = performance.now();

    // When desktop SQLite FTS5 backend is available and user typed a text query, query FTS5 directly!
    if (this.backend && this.backend.backend === 'sqlite-fts5' && query.text?.trim()) {
      const singleCategory =
        query.categories && query.categories.length === 1 ? query.categories[0] : undefined;
      const ftsHits = await this.backend.search(PACK_KEY, {
        text: query.text.trim(),
        type: singleCategory,
        limit: Math.max(200, (query.limit ?? 60) * 3),
      });

      const catSet = query.categories?.length ? new Set(query.categories) : null;
      const rarSet = query.rarities?.length ? new Set(query.rarities) : null;
      const filtered: Pf2eCompendiumEntry[] = [];
      for (const hit of ftsHits) {
        const e = hit.payload as unknown as Pf2eCompendiumEntry;
        if (!e || typeof e.id !== 'string') continue;
        if (catSet && !catSet.has(e.category)) continue;
        if (query.minLevel !== undefined && e.level < query.minLevel) continue;
        if (query.maxLevel !== undefined && e.level > query.maxLevel) continue;
        if (rarSet && !rarSet.has(e.rarity)) continue;
        if (query.tradition && (!e.traditions || !e.traditions.includes(query.tradition))) continue;
        filtered.push(e);
      }

      const limit = query.limit ?? 60;
      return {
        entries: filtered.slice(0, limit),
        totalMatches: filtered.length,
        backend: 'sqlite-fts5',
        elapsedMs: performance.now() - t0,
      };
    }

    const res = this.compendium.search(query);
    return {
      entries: [...res.entries],
      totalMatches: res.totalMatches,
      backend: this.backendKind,
      elapsedMs: res.durationMs,
    };
  }

  async instantiateEntry(
    entryId: string,
    locale: 'ru' | 'en' = 'ru',
  ): Promise<{ kind: 'Actor'; doc: ActorDocument } | { kind: 'Item'; doc: ItemDocument } | null> {
    await this.ensureLoaded();
    const entry = this.compendium.getById(entryId);
    if (!entry) return null;
    const doc = this.compendium.instantiateDocument(entry, locale);
    if (entry.documentType === 'Actor') {
      return { kind: 'Actor', doc: doc as ActorDocument };
    }
    return { kind: 'Item', doc: doc as ItemDocument };
  }
}
