import {
  SegmentedCompendiumRuntime,
  handleCompendiumRequest,
  type CompendiumRuntimeInfo,
  type CompendiumWorkerRequest,
  type CompendiumWorkerResponse,
} from './segmented.js';
import type { CompendiumUuidResolution } from '@delve/sdk';
import type { CompendiumItemHit, CompendiumItemQuery } from './itemQuery.js';
import type {
  CompendiumCategory,
  CompendiumFacetCatalog,
  CompendiumSearchQuery,
  CompendiumSearchResult,
  Pf2eCompendiumEntry,
} from './types.js';

/** Async access to a loaded compendium, wherever it actually lives (worker or this thread). */
export interface CompendiumRuntimeApi {
  /** `worker` when parsing and search run off the UI thread. */
  readonly mode: 'worker' | 'inline';
  load(url: string): Promise<CompendiumRuntimeInfo>;
  search(query: CompendiumSearchQuery): Promise<CompendiumSearchResult>;
  getFacetCatalog(categories?: readonly CompendiumCategory[]): Promise<CompendiumFacetCatalog>;
  listCategory(category: CompendiumCategory): Promise<Pf2eCompendiumEntry[]>;
  categoryEntries(category: CompendiumCategory): Promise<Pf2eCompendiumEntry[]>;
  getEntries(ids: readonly string[]): Promise<Pf2eCompendiumEntry[]>;
  queryItems(query: CompendiumItemQuery): Promise<CompendiumItemHit[]>;
  resolveUuid(uuid: string): Promise<CompendiumUuidResolution>;
  summaries(): Promise<Pf2eCompendiumEntry[]>;
  dispose(): void;
}

export interface CompendiumRuntimeClientOptions {
  /** Creates the compendium worker; without it (tests, Node) everything runs inline. */
  workerFactory?: (() => Worker) | null;
  fetchImpl?: typeof fetch;
}

type Request = CompendiumWorkerRequest extends infer R
  ? R extends { id: number }
    ? Omit<R, 'id'>
    : never
  : never;

type Runner = <T>(req: Request) => Promise<T>;

function inlineRunner(fetchImpl: typeof fetch): Runner {
  const runtime = new SegmentedCompendiumRuntime(fetchImpl);
  return async <T>(req: Request): Promise<T> =>
    (await handleCompendiumRequest(runtime, { ...req, id: 0 } as CompendiumWorkerRequest)) as T;
}

function clientFrom(
  mode: 'worker' | 'inline',
  run: Runner,
  dispose: () => void,
): CompendiumRuntimeApi {
  return {
    mode,
    load: (url) => run({ op: 'load', url }),
    search: (query) => run({ op: 'search', query }),
    getFacetCatalog: (categories) =>
      run({ op: 'facets', categories: categories ? [...categories] : undefined }),
    listCategory: (category) => run({ op: 'listCategory', category }),
    categoryEntries: (category) => run({ op: 'categoryEntries', category }),
    getEntries: (ids) => run({ op: 'getEntries', ids: [...ids] }),
    queryItems: (query) => run({ op: 'queryItems', query }),
    resolveUuid: (uuid) => run({ op: 'resolveUuid', uuid }),
    summaries: () => run({ op: 'summaries' }),
    dispose,
  };
}

/**
 * Starts the compendium worker. If the worker cannot start or dies, the client falls back to an
 * inline runtime and reloads the same index there, so the compendium keeps working.
 */
export function createCompendiumRuntimeClient(
  options: CompendiumRuntimeClientOptions = {},
): CompendiumRuntimeApi {
  const fetchImpl =
    options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  if (!fetchImpl) throw new Error('Compendium runtime needs fetch');

  let worker: Worker | null = null;
  try {
    worker = options.workerFactory ? options.workerFactory() : null;
  } catch {
    worker = null;
  }
  if (!worker) return clientFrom('inline', inlineRunner(fetchImpl), () => {});

  let fallback: Runner | null = null;
  let lastLoadUrl: string | null = null;
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  const failWorker = (reason: string) => {
    worker?.terminate();
    worker = null;
    for (const p of pending.values()) p.reject(new Error(reason));
    pending.clear();
  };

  worker.onmessage = (ev: MessageEvent<CompendiumWorkerResponse>) => {
    const msg = ev.data;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new Error(msg.error));
  };
  worker.onerror = (ev) => {
    ev.preventDefault?.();
    failWorker(`Compendium worker error: ${ev.message || 'unknown'}`);
  };

  const viaFallback = async <T>(req: Request): Promise<T> => {
    if (!fallback) {
      fallback = inlineRunner(fetchImpl);
      if (lastLoadUrl && req.op !== 'load') await fallback({ op: 'load', url: lastLoadUrl });
    }
    return fallback<T>(req);
  };

  const run = async <T>(req: Request): Promise<T> => {
    if (req.op === 'load') lastLoadUrl = req.url;
    if (!worker) return viaFallback<T>(req);
    const id = nextId++;
    const active = worker;
    try {
      return await new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
        // Filters of a component are reactive proxies: a worker message cannot carry those
        active.postMessage({ ...(JSON.parse(JSON.stringify(req)) as Request), id });
      });
    } catch (err) {
      // A crashed worker falls back; an ordinary failure (HTTP 404…) is reported as is.
      if (worker) throw err;
      return viaFallback<T>(req);
    }
  };

  return clientFrom('worker', run, () => {
    failWorker('Compendium disposed');
    fallback = null;
  });
}
