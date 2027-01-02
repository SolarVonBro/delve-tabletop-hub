import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  CompendiumBackendRecord,
  CompendiumSearchBackend,
  CompendiumUuidResolution,
  TextSource,
} from '@delve/sdk';
import { preparePf2eActor, preparePf2eItem } from '../actors/index.js';
import {
  CORE_TRAIT_LABELS_RU,
  PF2E_CORE_COMPENDIUM_ENTRIES,
  Pf2eBilingualCompendium,
  castingTimesDataId,
  compendiumSearchCacheKey,
  createCompendiumRuntimeClient,
  embeddedRefIds,
  expandEmbeddedRefs,
  extractEntryFacets,
  formatTraitLabel,
  itemQueryRow,
  matchItemRows,
  matchesEntryQuery,
  matchesEntryText,
  normalizeSearchPagination,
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
const SQLITE_DEFAULT_LIMIT = 60;
/** Internal batch size for exhausting the FTS candidate list; not a result cap. */
const SQLITE_FETCH_PAGE_SIZE = 500;
/** Bump when the seeded SQLite record shape changes (e.g. searchable description fields). */
const SQLITE_SEARCH_SCHEMA_VERSION = 3;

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
  private castingTimeDataId = 'ct:none';
  /** Single-entry cache of the fully filtered and sorted FTS5 result set. */
  private sqliteSearchCache: { key: string; ordered: Pf2eCompendiumEntry[] } | null = null;
  private sqliteReady = false;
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
    if (this.disposed) return this.loadState();
    const attempt = this.doLoad();
    this.loadPromise = attempt;
    try {
      const state = await attempt;
      if (this.loadPromise === attempt && !this.disposed) {
        if (this.loadFailed) {
          // A fallback result is not a completed load: allow an explicit retry and drop failed state.
          this.loadPromise = null;
          this.loaded = false;
          this.clearFailedLoad();
        }
      }
      return state;
    } catch (error) {
      if (this.loadPromise === attempt) {
        this.loadPromise = null;
        this.loaded = false;
        this.clearFailedLoad();
      }
      throw error;
    }
  }

  private loadState(): CompendiumLoadState {
    return {
      count: this.full ? this.fullCount : this.compendium.size,
      backend: this.backendKind,
      content: this.full ? 'full' : 'core',
      runtime: this.runtime?.mode ?? 'inline',
    };
  }

  private clearFailedLoad(): void {
    this.runtime?.dispose();
    this.runtime = null;
    this.full = false;
    this.contentVersion = '';
    this.fullCount = 0;
    this.traitLabels = CORE_TRAIT_LABELS_RU;
    this.sqliteReady = false;
    this.sqliteSearchCache = null;
    this.castingTimeDataId = 'ct:none';
  }

  dispose(): void {
    this.disposed = true;
    this.sqliteReady = false;
    this.sqliteSearchCache = null;
    this.runtime?.dispose();
    this.runtime = null;
  }

  private async doLoad(): Promise<CompendiumLoadState> {
    this.loadFailed = false;
    this.sqliteReady = false;
    this.sqliteSearchCache = null;
    this.castingTimeDataId = 'ct:none';
    if (this.compendiumUrl && this.fetchImpl) {
      let runtime: CompendiumRuntimeApi | null = null;
      try {
        runtime = createCompendiumRuntimeClient({
          workerFactory: this.workerFactory,
          fetchImpl: this.fetchImpl,
        });
        const info = await runtime.load(this.absoluteUrl(this.compendiumUrl));
        if (this.disposed) {
          runtime.dispose();
          return this.loadState();
        }
        if ((info.schemaVersion === 2 || info.schemaVersion === 3) && info.count > 0) {
          this.runtime = runtime;
          this.full = true;
          this.contentVersion = info.version;
          this.fullCount = info.count;
          this.castingTimeDataId = info.castingTimeDataId ?? 'ct:none';
          const catalog = await runtime.getFacetCatalog();
          if (this.disposed) {
            this.clearFailedLoad();
            return this.loadState();
          }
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
        if (this.runtime !== runtime) runtime?.dispose();
        this.clearFailedLoad();
        this.loadFailed = true;
      }
    }

    if (this.disposed) return this.loadState();

    if (this.backend) {
      const contentStamp = this.full ? this.contentVersion : 'core';
      const coreEntries = this.full ? null : this.compendium.search({ limit: 50_000 }).entries;
      let castingTimeStamp = this.full ? this.castingTimeDataId : 'ct:none';
      if (!this.full && coreEntries) {
        const used = new Map<string, string>();
        for (const entry of coreEntries) {
          if (entry.category !== 'spell') continue;
          const castingTime = entry.facets?.castingTime ?? extractEntryFacets(entry).castingTime;
          if (castingTime) used.set(entry.id, castingTime);
        }
        castingTimeStamp = castingTimesDataId(used.size > 0 ? 'index' : 'none', used);
      }
      const stamp =
        `${this.versionStamp}+${contentStamp}` +
        `+search-v${SQLITE_SEARCH_SCHEMA_VERSION}` +
        `+${castingTimeStamp}`;
      try {
        const expectedCount = this.full ? this.fullCount : this.compendium.size;
        const seededVersion = await this.backend.getSeededVersion(PACK_KEY);
        const existingCount = seededVersion === stamp ? await this.backend.count(PACK_KEY) : 0;
        if (seededVersion !== stamp || existingCount !== expectedCount) {
          const entries =
            this.full && this.runtime ? await this.runtime.summaries() : (coreEntries ?? []);
          const records: CompendiumBackendRecord[] = entries.map((entry) => {
            const traitsRu = entry.traits.map((tr) => formatTraitLabel(tr, 'ru', this.traitLabels));
            return {
              id: entry.id,
              name: entry.nameRu || entry.nameEn,
              altName: entry.nameEn || entry.nameRu,
              type: entry.category,
              description: `${entry.slug} ${entry.traits.join(' ')} ${traitsRu.join(' ')} ${entry.descRu} ${entry.descEn}`,
              payload: entry as unknown as Record<string, unknown>,
            };
          });
          await this.backend.seedPack(PACK_KEY, stamp, records);
          const storedVersion = await this.backend.getSeededVersion(PACK_KEY);
          const storedCount = await this.backend.count(PACK_KEY);
          if (storedVersion !== stamp || storedCount !== records.length) {
            throw new Error('Compendium SQLite index verification failed');
          }
        }
        this.sqliteReady = !this.disposed;
      } catch {
        // FTS5 unavailable or index incomplete: search falls back to the runtime index.
        this.sqliteReady = false;
        this.sqliteSearchCache = null;
      }
    }

    this.loaded = !this.disposed;
    return this.loadState();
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

  /**
   * Fetches every FTS5 candidate by paging until exhausted, filters it with the same shared
   * matcher as `CompendiumSearchCore`, sorts the complete set, and caches it once per query.
   */
  private async searchSqliteFull(query: CompendiumSearchQuery): Promise<Pf2eCompendiumEntry[]> {
    const backend = this.backend;
    if (!backend) throw new Error('SQLite compendium backend is unavailable');
    const cacheKey = compendiumSearchCacheKey(query);
    if (this.sqliteSearchCache?.key === cacheKey) return this.sqliteSearchCache.ordered;

    const singleCategory =
      query.categories && query.categories.length === 1 ? query.categories[0] : undefined;
    const text = query.text?.trim() ?? '';
    const seen = new Set<string>();
    const filtered: Pf2eCompendiumEntry[] = [];
    let fetchOffset = 0;

    for (;;) {
      const page = await backend.search(PACK_KEY, {
        text,
        type: singleCategory,
        limit: SQLITE_FETCH_PAGE_SIZE,
        offset: fetchOffset,
      });
      if (page.length === 0) break;
      let added = 0;
      for (const hit of page) {
        const entry = hit.payload as unknown as Pf2eCompendiumEntry;
        if (!entry || typeof entry.id !== 'string' || seen.has(entry.id)) continue;
        seen.add(entry.id);
        added++;
        if (!matchesEntryQuery(entry, query)) continue;
        if (!matchesEntryText(entry, query.text, this.traitLabels)) continue;
        filtered.push(entry);
      }
      // A backend that ignores offset must not loop forever; use the normal search fallback.
      if (added === 0) throw new Error('Compendium FTS pagination did not advance');
      fetchOffset += page.length;
      if (page.length < SQLITE_FETCH_PAGE_SIZE) break;
    }

    const ordered =
      query.sortBy && query.sortBy !== 'relevance'
        ? sortCompendiumEntries(filtered, query.sortBy, query.sortLocale ?? 'ru')
        : filtered;
    this.sqliteSearchCache = { key: cacheKey, ordered };
    return ordered;
  }

  async searchEntries(query: CompendiumSearchQuery): Promise<{
    entries: Pf2eCompendiumEntry[];
    totalMatches: number;
    backend: 'sqlite-fts5' | 'memory';
    elapsedMs: number;
  }> {
    await this.ensureLoaded();
    const t0 = performance.now();

    if (this.sqliteReady && this.backend?.backend === 'sqlite-fts5' && query.text?.trim()) {
      try {
        const ordered = await this.searchSqliteFull(query);
        const { offset, limit } = normalizeSearchPagination(query, SQLITE_DEFAULT_LIMIT);
        return {
          entries: ordered.slice(offset, offset + limit),
          totalMatches: ordered.length,
          backend: 'sqlite-fts5',
          elapsedMs: Number((performance.now() - t0).toFixed(2)),
        };
      } catch {
        // FTS5 failed or could not paginate: fall through once to the shared runtime search.
      }
    }

    const res =
      this.full && this.runtime ? await this.runtime.search(query) : this.compendium.search(query);
    return {
      entries: [...res.entries],
      totalMatches: res.totalMatches,
      backend: 'memory',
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

  /**
   * The prepared temporary document of an already loaded entry for interactive text preview.
   * It is never put into the world and is not looked up by id afterwards.
   */
  previewSourceForEntry(
    entry: Pf2eCompendiumEntry,
    locale: 'ru' | 'en' = 'ru',
  ): TextSource | undefined {
    let doc: ActorDocument | ItemDocument;
    try {
      doc = this.compendium.instantiateDocument(entry, locale);
    } catch {
      // An entry with an incomplete schema still shows its plain text without formula context.
      return undefined;
    }
    if (entry.documentType === 'Actor') {
      let actor = doc as ActorDocument;
      try {
        actor = preparePf2eActor(actor);
      } catch {
        // A document with a schema warning still shows its prepared text.
      }
      return { actor, item: null };
    }
    let item = doc as ItemDocument;
    try {
      item = preparePf2eItem(item, null);
    } catch {
      // A document with a schema warning still shows its prepared text.
    }
    return { actor: null, item };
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
