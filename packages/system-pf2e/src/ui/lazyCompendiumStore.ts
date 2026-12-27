import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  CompendiumBackendRecord,
  CompendiumSearchBackend,
  CompendiumUuidResolution,
} from '@delve/sdk';
import {
  CORE_TRAIT_LABELS_RU,
  PF2E_CORE_COMPENDIUM_ENTRIES,
  Pf2eBilingualCompendium,
  createCompendiumRuntimeClient,
  embeddedRefIds,
  expandEmbeddedRefs,
  itemQueryRow,
  matchItemRows,
  matchesEntryQuery,
  sortCompendiumEntries,
  type CompendiumCategory,
  type CompendiumFacetCatalog,
  type CompendiumItemHit,
  type CompendiumItemQuery,
  type CompendiumRuntimeApi,
  type CompendiumSearchQuery,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';

export interface LazyPf2eCompendiumOptions {
  compendiumUrl?: string;
  backend?: CompendiumSearchBackend | null;
  fetchImpl?: typeof fetch;
  versionStamp?: string;
  /** Starts the compendium Web Worker (set by the system bundle); tests run inline. */
  workerFactory?: (() => Worker) | null;
}

const PACK_KEY = 'pf2e-remaster';
const HYDRATED_LIMIT = 400;

export interface CompendiumLoadState {
  count: number;
  backend: 'sqlite-fts5' | 'memory';
  /** `full` when the built compendium (all books) is loaded, `core` for the built-in set only. */
  content: 'full' | 'core';
  /** `worker` when the index is parsed and searched off the UI thread. */
  runtime: 'worker' | 'inline';
}

/**
 * Lazily loaded PF2e compendium.
 *
 * - Nothing is fetched until the first use.
 * - The built compendium (`compendium.json`, segmented) is parsed and searched in a Web Worker;
 *   full entries (texts, Rule Elements, NPC items) arrive segment by segment when opened.
 * - Desktop (Tauri): summaries seed SQLite FTS5 once per content version.
 * - Without a built compendium the built-in starter set is used on this thread.
 */
export class LazyPf2eCompendiumStore {
  /** Built-in entries plus every full entry hydrated so far (character builder lookups). */
  readonly compendium: Pf2eBilingualCompendium;
  private readonly backend: CompendiumSearchBackend | null;
  private readonly compendiumUrl: string;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly versionStamp: string;
  private readonly workerFactory: (() => Worker) | null;
  private runtime: CompendiumRuntimeApi | null = null;
  private full = false;
  private contentVersion = '';
  private fullCount = 0;
  private traitLabels: Readonly<Record<string, string>> = CORE_TRAIT_LABELS_RU;
  private readonly hydrated = new Map<string, Pf2eCompendiumEntry>();
  private loadPromise: Promise<CompendiumLoadState> | null = null;
  private loaded = false;
  private loadFailed = false;
  private disposed = false;

  constructor(options: LazyPf2eCompendiumOptions = {}) {
    this.compendium = new Pf2eBilingualCompendium(PF2E_CORE_COMPENDIUM_ENTRIES);
    this.backend = options.backend ?? null;
    this.compendiumUrl = options.compendiumUrl ?? '';
    this.fetchImpl =
      options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
    this.versionStamp = options.versionStamp ?? '1.7.0';
    this.workerFactory = options.workerFactory ?? null;
  }

  get backendKind(): 'sqlite-fts5' | 'memory' {
    return this.backend?.backend ?? 'memory';
  }

  get runtimeMode(): 'worker' | 'inline' {
    return this.runtime?.mode ?? 'inline';
  }

  getTraitLabels(): Readonly<Record<string, string>> {
    return this.traitLabels;
  }

  /** `true` once the full built compendium is loaded (not only the built-in set). */
  get hasFullContent(): boolean {
    return this.full;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  async ensureLoaded(): Promise<CompendiumLoadState> {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.doLoad();
    return this.loadPromise;
  }

  dispose(): void {
    this.disposed = true;
    this.runtime?.dispose();
    this.runtime = null;
  }

  private async doLoad(): Promise<CompendiumLoadState> {
    this.loadFailed = false;
    if (this.compendiumUrl && this.fetchImpl) {
      try {
        const runtime = createCompendiumRuntimeClient({
          workerFactory: this.workerFactory,
          fetchImpl: this.fetchImpl,
        });
        const info = await runtime.load(this.absoluteUrl(this.compendiumUrl));
        if ((info.schemaVersion === 2 || info.schemaVersion === 3) && info.count > 0) {
          this.runtime = runtime;
          this.full = true;
          this.contentVersion = info.version;
          this.fullCount = info.count;
          const catalog = await runtime.getFacetCatalog();
          this.traitLabels = catalog.traitLabels;
          this.compendium.setTraitLabels(catalog.traitLabels);
        } else {
          // Schema 1 file: the built-in set, already on this thread.
          const extra = (await runtime.summaries()).filter((e) => !this.compendium.getById(e.id));
          if (extra.length > 0) this.compendium.addEntries(extra);
          runtime.dispose();
        }
      } catch {
        // Offline / no built compendium: the built-in set is already loaded.
        this.loadFailed = true;
      }
    }

    if (this.backend) {
      try {
        const stamp = this.full
          ? `${this.versionStamp}+${this.contentVersion}`
          : `${this.versionStamp}+core`;
        const seededVersion = await this.backend.getSeededVersion(PACK_KEY);
        const existingCount = seededVersion === stamp ? await this.backend.count(PACK_KEY) : 0;
        if (seededVersion !== stamp || existingCount === 0) {
          const entries =
            this.full && this.runtime
              ? await this.runtime.summaries()
              : this.compendium.search({ limit: 50_000 }).entries;
          const records: CompendiumBackendRecord[] = entries.map((entry) => ({
            id: entry.id,
            name: entry.nameRu || entry.nameEn,
            altName: entry.nameEn || entry.nameRu,
            type: entry.category,
            description: `${entry.traits.join(' ')} ${entry.descRu} ${entry.descEn}`,
            payload: entry as unknown as Record<string, unknown>,
          }));
          await this.backend.seedPack(PACK_KEY, stamp, records);
        }
      } catch {
        // FTS5 unavailable: search falls back to the index.
      }
    }

    this.loaded = true;
    return {
      count: this.full ? this.fullCount : this.compendium.size,
      backend: this.backendKind,
      content: this.full ? 'full' : 'core',
      runtime: this.runtime?.mode ?? 'inline',
    };
  }

  private absoluteUrl(url: string): string {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
    const base =
      typeof document !== 'undefined' && document.baseURI
        ? document.baseURI
        : typeof location !== 'undefined'
          ? location.href
          : '';
    try {
      return base ? new URL(url, base).href : url;
    } catch {
      return url;
    }
  }

  async searchEntries(query: CompendiumSearchQuery): Promise<{
    entries: Pf2eCompendiumEntry[];
    totalMatches: number;
    backend: 'sqlite-fts5' | 'memory';
    elapsedMs: number;
  }> {
    await this.ensureLoaded();
    const t0 = performance.now();

    if (this.backend && this.backend.backend === 'sqlite-fts5' && query.text?.trim()) {
      const singleCategory =
        query.categories && query.categories.length === 1 ? query.categories[0] : undefined;
      const ftsHits = await this.backend.search(PACK_KEY, {
        text: query.text.trim(),
        type: singleCategory,
        limit: Math.max(400, (query.limit ?? 120) * 4),
      });

      const filtered: Pf2eCompendiumEntry[] = [];
      for (const hit of ftsHits) {
        const e = hit.payload as unknown as Pf2eCompendiumEntry;
        if (!e || typeof e.id !== 'string') continue;
        if (!matchesEntryQuery(e, query)) continue;
        filtered.push(e);
      }

      const ordered =
        query.sortBy && query.sortBy !== 'relevance'
          ? sortCompendiumEntries(filtered, query.sortBy, query.sortLocale ?? 'ru')
          : filtered;

      const limit = query.limit ?? 60;
      return {
        entries: ordered.slice(0, limit),
        totalMatches: ordered.length,
        backend: 'sqlite-fts5',
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
      };
    }

    const res =
      this.full && this.runtime ? await this.runtime.search(query) : this.compendium.search(query);
    return {
      entries: [...res.entries],
      totalMatches: res.totalMatches,
      backend: this.backendKind,
      elapsedMs: res.durationMs,
    };
  }

  /** Facet options (traits, sources, counts, RU trait labels) for the 6-tab browser. */
  async getFacetCatalog(
    categories?: readonly CompendiumCategory[],
  ): Promise<CompendiumFacetCatalog> {
    await this.ensureLoaded();
    if (this.full && this.runtime) return this.runtime.getFacetCatalog(categories);
    return this.compendium.getFacetCatalog(categories);
  }

  /** Summaries of one category (lists); full entries when only the built-in set is loaded. */
  async listCategory(category: CompendiumCategory): Promise<Pf2eCompendiumEntry[]> {
    await this.ensureLoaded();
    if (this.full && this.runtime) return this.runtime.listCategory(category);
    return this.compendium.getByCategory(category);
  }

  /** Items that pass the filter of a rule. The search runs in the worker. */
  async queryItems(query: CompendiumItemQuery): Promise<CompendiumItemHit[]> {
    await this.ensureLoaded();
    if (this.full && this.runtime) return this.runtime.queryItems(query);
    return matchItemRows(this.compendium.getByCategory(query.category).map(itemQueryRow), query);
  }

  /**
   * Resolves a compendium UUID reference to an entry id without opening segment files or
   * instantiating documents. Works before the compendium browser is opened for the first time.
   */
  async resolveUuid(uuid: string): Promise<CompendiumUuidResolution> {
    try {
      await this.ensureLoaded();
    } catch {
      return { status: 'unavailable' };
    }
    if (this.disposed) return { status: 'unavailable' };
    if (this.full && this.runtime) {
      try {
        return await this.runtime.resolveUuid(uuid);
      } catch {
        return { status: 'unavailable' };
      }
    }
    const result = this.compendium.resolveUuid(uuid);
    // A configured full compendium that failed to load is unavailable, not an absent document.
    if (result.status === 'missing' && this.loadFailed) return { status: 'unavailable' };
    return result;
  }

  /** The full entry (texts, rules, data), loading its segment when needed. */
  async getEntry(entryId: string): Promise<Pf2eCompendiumEntry | null> {
    const [entry] = await this.getEntries([entryId]);
    return entry ?? null;
  }

  async getEntries(ids: readonly string[]): Promise<Pf2eCompendiumEntry[]> {
    await this.ensureLoaded();
    const out = new Map<string, Pf2eCompendiumEntry>();
    const missing: string[] = [];
    for (const id of ids) {
      const known = this.hydrated.get(id) ?? this.compendium.getById(id);
      if (known && !known.partial) out.set(id, known);
      else missing.push(id);
    }
    if (missing.length > 0 && this.runtime) {
      for (const entry of await this.runtime.getEntries(missing)) {
        this.remember(entry);
        out.set(entry.id, entry);
      }
    }
    return ids.map((id) => out.get(id)).filter((e): e is Pf2eCompendiumEntry => Boolean(e));
  }

  /**
   * Loads full entries of whole categories into `compendium`, so synchronous slug lookups
   * (character builder) see the complete books. Returns how many entries were added.
   */
  async hydrateCategories(categories: readonly CompendiumCategory[]): Promise<number> {
    await this.ensureLoaded();
    if (!this.full || !this.runtime) return 0;
    let added = 0;
    for (const category of categories) {
      for (const entry of await this.runtime.categoryEntries(category)) {
        if (!this.compendium.getById(entry.id)) added++;
        this.compendium.replaceEntry(entry);
      }
    }
    return added;
  }

  /** Same as `getEntries`, but also makes the entries visible to `compendium` lookups. */
  async hydrate(ids: readonly string[]): Promise<Pf2eCompendiumEntry[]> {
    const entries = await this.getEntries(ids);
    for (const entry of entries) this.compendium.replaceEntry(entry);
    return entries;
  }

  private remember(entry: Pf2eCompendiumEntry): void {
    this.hydrated.delete(entry.id);
    this.hydrated.set(entry.id, entry);
    while (this.hydrated.size > HYDRATED_LIMIT) {
      const oldest = this.hydrated.keys().next().value;
      if (oldest === undefined) break;
      this.hydrated.delete(oldest);
    }
  }

  async instantiateEntry(
    entryId: string,
    locale: 'ru' | 'en' = 'ru',
  ): Promise<{ kind: 'Actor'; doc: ActorDocument } | { kind: 'Item'; doc: ItemDocument } | null> {
    const stored = await this.getEntry(entryId);
    if (!stored) return null;
    // NPC spells and gear are stored as references to their own entries: load and expand them.
    const refIds = embeddedRefIds(stored);
    const refs = new Map(
      refIds.length > 0 ? (await this.getEntries(refIds)).map((e) => [e.id, e]) : [],
    );
    const entry = expandEmbeddedRefs(stored, (id) => refs.get(id));
    const doc = this.compendium.instantiateDocument(entry, locale);
    if (entry.documentType === 'Actor') {
      return { kind: 'Actor', doc: doc as ActorDocument };
    }
    return { kind: 'Item', doc: doc as ItemDocument };
  }
}
