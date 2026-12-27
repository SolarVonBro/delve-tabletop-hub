import type { CompendiumUuidResolution } from '@delve/sdk';
import { decodeFacets, encodeFacets, extractEntryFacets } from './facets.js';
import {
  itemQueryRow,
  matchItemRows,
  type CompendiumItemHit,
  type CompendiumItemQuery,
  type CompendiumItemRow,
} from './itemQuery.js';
import { CompendiumSearchCore } from './searchCore.js';
import type {
  CompendiumCategory,
  CompendiumFacetCatalog,
  CompendiumSearchQuery,
  CompendiumSearchResult,
  Pf2eCompendiumEntry,
} from './types.js';

/**
 * Segmented compendium format (`systems/pf2e/compendium.json`, schema 2 & 3).
 *
 * Schema 3 extends schema 2 backward-compatibly with:
 * - `imgs`: deduplicated string table of official `systems/pf2e/icons/...` paths,
 * - `traitLabels`: combined RU trait dictionary (`dezremon-wiki` + `pf2ru-translation` + `foundryvtt/pf2e`),
 * - `row[13]`: index into `imgs` (`-1` when absent),
 * - `row[14]`: compact encoded tab-specific facets (`encodeFacets`) for instant 6-tab filtering.
 *
 * Schema 1 (one file with full entries) and Schema 2 remain readable without migration.
 * Nothing here imports Vue or the host, so it runs unchanged inside the compendium Web Worker.
 */

export const COMPENDIUM_FORMAT = 'delve-pf2e-compendium';
export const COMPENDIUM_SEGMENT_FORMAT = 'delve-pf2e-compendium-segment';
export const SEGMENTED_SCHEMA_VERSION = 3;

const ACTOR_CATEGORIES: ReadonlySet<string> = new Set(['npc', 'hazard', 'vehicle', 'familiar']);

/**
 * `[id, slug, category, nameEn, nameRu, level, rarity, traits, source, segment, rank, traditions, priceCp, imgIndex?, facetCode?]`
 * — `nameRu` is empty when it equals `nameEn`, `traits` / `traditions` are space-separated,
 * `source` indexes `sources`, `rank` / `priceCp` are 0 when absent, `imgIndex` indexes `imgs` (`-1` if none).
 */
export type CompendiumIndexRow = [
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  string,
  number,
  number,
  number,
  string,
  number,
  number?,
  string?,
];

export interface CompendiumSegmentInfo {
  /** Path relative to the index file. */
  readonly file: string;
  readonly category: string;
  readonly count: number;
  readonly bytes: number;
}

export interface SegmentedCompendiumIndex {
  readonly format: typeof COMPENDIUM_FORMAT;
  readonly schemaVersion: 2 | 3;
  /** Content version: changes whenever the data changes (desktop FTS reseeds on it). */
  readonly version: string;
  readonly builtAt: string;
  readonly counts: Readonly<Record<string, number>>;
  readonly sources: readonly string[];
  readonly imgs?: readonly string[];
  readonly traitLabels?: Readonly<Record<string, string>>;
  readonly segments: readonly CompendiumSegmentInfo[];
  readonly rows: readonly CompendiumIndexRow[];
}

export interface CompendiumSegmentFile {
  readonly format: typeof COMPENDIUM_SEGMENT_FORMAT;
  readonly schemaVersion: 2 | 3;
  readonly entries: readonly Pf2eCompendiumEntry[];
}

export function toIndexRow(
  entry: Pf2eCompendiumEntry,
  segment: number,
  sourceIndex: number,
  imgIndex = -1,
): CompendiumIndexRow {
  const facets = entry.facets ?? extractEntryFacets(entry);
  const facetCode = encodeFacets(facets);
  const base: CompendiumIndexRow = [
    entry.id,
    entry.slug,
    entry.category,
    entry.nameEn,
    entry.nameRu === entry.nameEn ? '' : entry.nameRu,
    entry.level,
    entry.rarity,
    entry.traits.join(' '),
    sourceIndex,
    segment,
    entry.rank ?? 0,
    (entry.traditions ?? []).join(' '),
    entry.priceCp ?? 0,
  ];
  if (imgIndex >= 0 || facetCode) {
    base.push(imgIndex, facetCode);
  }
  return base;
}

/** A summary entry: enough to list, filter on all 6 tabs, and render icons without loading segments. */
export function fromIndexRow(
  row: CompendiumIndexRow,
  sources: readonly string[],
  imgs: readonly string[] = [],
): Pf2eCompendiumEntry {
  const [
    id,
    slug,
    category,
    nameEn,
    nameRu,
    level,
    rarity,
    traits,
    source,
    ,
    rank,
    trad,
    price,
    imgIdx,
    facetCode,
  ] = row;
  const isActor = ACTOR_CATEGORIES.has(category);
  const img =
    typeof imgIdx === 'number' && imgIdx >= 0 && imgIdx < imgs.length ? imgs[imgIdx] : undefined;
  const facets = decodeFacets(facetCode);
  return {
    id,
    slug,
    documentType: isActor ? 'Actor' : 'Item',
    ...(isActor ? { actorType: category as Pf2eCompendiumEntry['actorType'] } : {}),
    category: category as CompendiumCategory,
    nameRu: nameRu || nameEn,
    nameEn,
    descRu: '',
    descEn: '',
    level,
    ...(rank > 0 ? { rank } : {}),
    rarity: rarity as Pf2eCompendiumEntry['rarity'],
    traits: traits ? traits.split(' ') : [],
    ...(trad ? { traditions: trad.split(' ') as Pf2eCompendiumEntry['traditions'] } : {}),
    ...(price > 0 ? { priceCp: price } : {}),
    source: sources[source] ?? '',
    ...(img ? { img } : {}),
    ...(facets ? { facets } : {}),
    rules: [],
    system: {},
    partial: true,
  };
}

export interface CompendiumRuntimeInfo {
  readonly schemaVersion: 1 | 2 | 3;
  /** Content version (`''` for the built-in schema-1 set). */
  readonly version: string;
  readonly count: number;
  readonly segments: number;
}

function resolveRelative(file: string, base: string): string {
  try {
    return new URL(file, base).href;
  } catch {
    const dir = base.slice(0, base.lastIndexOf('/') + 1);
    return `${dir}${file}`;
  }
}

/**
 * Holds a loaded compendium: the search index over summaries plus an LRU cache of parsed segments.
 */
export class SegmentedCompendiumRuntime {
  private core = new CompendiumSearchCore();
  private index: SegmentedCompendiumIndex | null = null;
  private baseUrl = '';
  /** Schema 1: full entries live right in the index file. */
  private readonly inline = new Map<string, Pf2eCompendiumEntry>();
  private readonly segmentOf = new Map<string, number>();
  private readonly segmentCache = new Map<number, Promise<Map<string, Pf2eCompendiumEntry>>>();
  private readonly itemRows = new Map<CompendiumCategory, Promise<CompendiumItemRow[]>>();
  private readonly maxCachedSegments: number;

  constructor(
    private readonly fetchImpl: typeof fetch,
    options: { maxCachedSegments?: number } = {},
  ) {
    this.maxCachedSegments = Math.max(1, options.maxCachedSegments ?? 6);
  }

  get size(): number {
    return this.core.size;
  }

  get uuidResolutionIndexBuilds(): number {
    return this.core.uuidResolutionIndexBuilds;
  }

  /** Resolves a compendium UUID reference against the loaded summary index (no segment fetch). */
  resolveUuid(uuid: string): CompendiumUuidResolution {
    return this.core.resolveUuid(uuid);
  }

  async load(url: string): Promise<CompendiumRuntimeInfo> {
    const res = await this.fetchImpl(url);
    if (!res.ok) throw new Error(`Compendium index HTTP ${res.status}`);
    return this.loadData((await res.json()) as unknown, url);
  }

  /** Accepts a parsed index (schema 2 or 3) or a full-entry file (schema 1). */
  loadData(data: unknown, url: string): CompendiumRuntimeInfo {
    this.core = new CompendiumSearchCore();
    this.index = null;
    this.inline.clear();
    this.segmentOf.clear();
    this.segmentCache.clear();
    this.itemRows.clear();
    this.baseUrl = url;

    const raw = (data ?? {}) as Partial<SegmentedCompendiumIndex> & { entries?: unknown };
    if ((raw.schemaVersion === 2 || raw.schemaVersion === 3) && Array.isArray(raw.rows)) {
      const index = raw as SegmentedCompendiumIndex;
      this.index = index;
      if (index.traitLabels) {
        this.core.setTraitLabels(index.traitLabels);
      }
      const imgs = index.imgs ?? [];
      const summaries: Pf2eCompendiumEntry[] = new Array(index.rows.length);
      for (let i = 0; i < index.rows.length; i++) {
        const row = index.rows[i]!;
        summaries[i] = fromIndexRow(row, index.sources, imgs);
        this.segmentOf.set(row[0], row[9]);
      }
      this.core.addEntries(summaries);
      return {
        schemaVersion: index.schemaVersion,
        version: index.version,
        count: this.core.size,
        segments: index.segments.length,
      };
    }

    const entries = Array.isArray(data)
      ? (data as Pf2eCompendiumEntry[])
      : Array.isArray(raw.entries)
        ? (raw.entries as Pf2eCompendiumEntry[])
        : [];
    for (const e of entries) this.inline.set(e.id, e);
    this.core.addEntries(entries);
    return { schemaVersion: 1, version: '', count: this.core.size, segments: 0 };
  }

  search(query: CompendiumSearchQuery): CompendiumSearchResult {
    return this.core.search(query);
  }

  getFacetCatalog(categories?: readonly CompendiumCategory[]): CompendiumFacetCatalog {
    return this.core.getFacetCatalog(categories);
  }

  listCategory(category: CompendiumCategory): Pf2eCompendiumEntry[] {
    return this.core.getByCategory(category);
  }

  /** Every summary (desktop FTS seeding). */
  summaries(): Pf2eCompendiumEntry[] {
    return this.core.allEntries();
  }

  /** Full entries for the ids, loading the segments they live in. Unknown ids are skipped. */
  async getEntries(ids: readonly string[]): Promise<Pf2eCompendiumEntry[]> {
    const out: Pf2eCompendiumEntry[] = [];
    const bySegment = new Map<number, string[]>();
    for (const id of ids) {
      const inline = this.inline.get(id);
      if (inline) {
        out.push(inline);
        continue;
      }
      const seg = this.segmentOf.get(id);
      if (seg === undefined) continue;
      const list = bySegment.get(seg) ?? [];
      list.push(id);
      bySegment.set(seg, list);
    }
    for (const [seg, segIds] of bySegment) {
      const map = await this.loadSegment(seg);
      for (const id of segIds) {
        const e = map.get(id);
        if (e) out.push(e);
      }
    }
    return out;
  }

  /** Full entries of a whole category (character builder: ancestries, classes…). */
  async categoryEntries(category: CompendiumCategory): Promise<Pf2eCompendiumEntry[]> {
    if (!this.index) return this.core.getByCategory(category);
    return this.getEntries(this.core.getByCategory(category).map((e) => e.id));
  }

  /** Items of a category that pass the filter of a rule. */
  async queryItems(query: CompendiumItemQuery): Promise<CompendiumItemHit[]> {
    const { category } = query;
    let rows = this.itemRows.get(category);
    if (!rows) {
      rows = this.categoryEntries(category).then((entries) => entries.map(itemQueryRow));
      this.itemRows.set(category, rows);
      rows.catch(() => this.itemRows.delete(category));
    }
    return matchItemRows(await rows, query);
  }

  private loadSegment(seg: number): Promise<Map<string, Pf2eCompendiumEntry>> {
    const cached = this.segmentCache.get(seg);
    if (cached) {
      this.segmentCache.delete(seg);
      this.segmentCache.set(seg, cached);
      return cached;
    }
    const info = this.index?.segments[seg];
    if (!info) return Promise.resolve(new Map());
    const promise = (async () => {
      const res = await this.fetchImpl(resolveRelative(info.file, this.baseUrl));
      if (!res.ok) throw new Error(`Compendium segment HTTP ${res.status}`);
      const data = (await res.json()) as Partial<CompendiumSegmentFile>;
      const map = new Map<string, Pf2eCompendiumEntry>();
      for (const e of data.entries ?? []) map.set(e.id, e);
      return map;
    })();
    promise.catch(() => this.segmentCache.delete(seg));
    this.segmentCache.set(seg, promise);
    while (this.segmentCache.size > this.maxCachedSegments) {
      const oldest = this.segmentCache.keys().next().value;
      if (oldest === undefined) break;
      this.segmentCache.delete(oldest);
    }
    return promise;
  }
}

// ---------------------------------------------------------------------------
// Worker protocol
// ---------------------------------------------------------------------------

export type CompendiumWorkerRequest =
  | { id: number; op: 'load'; url: string }
  | { id: number; op: 'search'; query: CompendiumSearchQuery }
  | { id: number; op: 'facets'; categories?: CompendiumCategory[] }
  | { id: number; op: 'listCategory'; category: CompendiumCategory }
  | { id: number; op: 'categoryEntries'; category: CompendiumCategory }
  | { id: number; op: 'getEntries'; ids: string[] }
  | { id: number; op: 'queryItems'; query: CompendiumItemQuery }
  | { id: number; op: 'resolveUuid'; uuid: string }
  | { id: number; op: 'summaries' };

export type CompendiumWorkerResponse =
  { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };

export async function handleCompendiumRequest(
  runtime: SegmentedCompendiumRuntime,
  req: CompendiumWorkerRequest,
): Promise<unknown> {
  switch (req.op) {
    case 'load':
      return runtime.load(req.url);
    case 'search':
      return runtime.search(req.query);
    case 'facets':
      return runtime.getFacetCatalog(req.categories);
    case 'listCategory':
      return runtime.listCategory(req.category);
    case 'categoryEntries':
      return runtime.categoryEntries(req.category);
    case 'getEntries':
      return runtime.getEntries(req.ids);
    case 'queryItems':
      return runtime.queryItems(req.query);
    case 'resolveUuid':
      return runtime.resolveUuid(req.uuid);
    case 'summaries':
      return runtime.summaries();
  }
}
