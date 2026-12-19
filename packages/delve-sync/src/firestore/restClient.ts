import { DelveSyncError, classifyHttpError, isDelveSyncError } from '../errors.js';
import {
  decodeFields,
  docPathFromName,
  docIdFromName,
  encodeFieldPath,
  encodeFields,
  encodeValue,
  expandDottedPatch,
  type FirestoreFields,
  type FirestoreValue,
  type PlainData,
} from './codec.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface FirestoreDoc {
  readonly id: string;
  /** Path relative to the database root, e.g. `worlds/w1/entities/e1`. */
  readonly path: string;
  readonly data: PlainData;
  readonly createTime: string | null;
  /** Server revision of the document; usable as a write precondition (optimistic concurrency). */
  readonly updateTime: string | null;
}

export type FieldFilterOp =
  | 'LESS_THAN'
  | 'LESS_THAN_OR_EQUAL'
  | 'GREATER_THAN'
  | 'GREATER_THAN_OR_EQUAL'
  | 'EQUAL'
  | 'NOT_EQUAL'
  | 'ARRAY_CONTAINS'
  | 'IN'
  | 'ARRAY_CONTAINS_ANY'
  | 'NOT_IN';

export interface QueryFilter {
  readonly field: string;
  readonly op: FieldFilterOp;
  readonly value: unknown;
}

export interface QuerySpec {
  readonly collectionId: string;
  /** Collection-group query (e.g. every `members` sub-collection under the parent). */
  readonly allDescendants?: boolean;
  readonly where?: readonly QueryFilter[];
  readonly orderBy?: ReadonlyArray<{ field: string; direction?: 'ASCENDING' | 'DESCENDING' }>;
  readonly limit?: number;
}

export type WritePrecondition = { exists: boolean } | { updateTime: string };

interface WriteTransforms {
  /** Fields set to the server's commit time (`serverTimestamp()`). */
  readonly serverTimestamps?: readonly string[];
  /** Numeric increments (`increment(n)`). */
  readonly increments?: Readonly<Record<string, number>>;
}

export type FirestoreWrite =
  | ({
      readonly type: 'set';
      readonly path: string;
      readonly data: PlainData;
      /** `true` → only the given fields are written (`setDoc(…, { merge: true })`). */
      readonly merge?: boolean;
      readonly precondition?: WritePrecondition;
    } & WriteTransforms)
  | ({
      readonly type: 'update';
      readonly path: string;
      /** Keys may be dotted paths (`fields.calendar.current`), like the SDK's `updateDoc`. */
      readonly patch: PlainData;
      /** Defaults to `{ exists: true }` (an update never creates a document). */
      readonly precondition?: WritePrecondition;
    } & WriteTransforms)
  | {
      readonly type: 'delete';
      readonly path: string;
      readonly precondition?: WritePrecondition;
    };

export interface CommitResult {
  readonly commitTime: string | null;
  /** New `updateTime` of every written document, in the order of the writes (null for deletes). */
  readonly updateTimes: ReadonlyArray<string | null>;
}

export interface FirestoreUsage {
  reads: number;
  writes: number;
  requests: number;
}

export interface FirestoreRestClientOptions {
  readonly projectId: string;
  readonly fetch?: FetchLike;
  /** Supplies the Firebase ID token; `forceRefresh` is requested once after an UNAUTHENTICATED reply. */
  readonly getIdToken?: (forceRefresh?: boolean) => Promise<string | null>;
  readonly timeoutMs?: number;
  readonly baseUrl?: string;
}

interface RawDocument {
  name: string;
  fields?: FirestoreFields;
  createTime?: string;
  updateTime?: string;
}

const AUTO_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** 20-character id with the same alphabet as the Firestore SDK's `doc(collection(...)).id`. */
export function newFirestoreId(): string {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  let id = '';
  for (let i = 0; i < 20; i++) id += AUTO_ID_ALPHABET[bytes[i]! % AUTO_ID_ALPHABET.length];
  return id;
}

function encodePath(path: string): string {
  return path
    .split('/')
    .filter((s) => s.length > 0)
    .map((s) => encodeURIComponent(s))
    .join('/');
}

function isPlainObject(v: unknown): v is PlainData {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    !(v instanceof Date) &&
    !(v instanceof Uint8Array)
  );
}

/** Leaf field paths of `data` — the update mask of `set(…, { merge: true })`. */
function leafFieldPaths(data: PlainData, prefix: string[] = []): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    const segs = [...prefix, k];
    if (isPlainObject(v) && Object.keys(v).length > 0) out.push(...leafFieldPaths(v, segs));
    else out.push(encodeFieldPath(segs.join('.')));
  }
  return out;
}

function encodePrecondition(p: WritePrecondition | undefined): Record<string, unknown> | undefined {
  if (!p) return undefined;
  return 'exists' in p ? { exists: p.exists } : { updateTime: p.updateTime };
}

/**
 * Minimal, dependency-free Firestore REST client (documents, batchGet, structured queries, atomic
 * commits with preconditions and transforms). Works identically in browsers, Node and Tauri WebView.
 */
export class FirestoreRestClient {
  readonly usage: FirestoreUsage = { reads: 0, writes: 0, requests: 0 };
  private readonly fetchImpl: FetchLike;
  private readonly root: string;
  private readonly dbName: string;

  constructor(private readonly opts: FirestoreRestClientOptions) {
    const f = opts.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!f)
      throw new DelveSyncError('not-configured', 'fetch() is not available in this environment');
    this.fetchImpl = f;
    this.dbName = `projects/${opts.projectId}/databases/(default)`;
    this.root = `${(opts.baseUrl ?? 'https://firestore.googleapis.com').replace(/\/$/, '')}/v1/${this.dbName}/documents`;
  }

  docName(path: string): string {
    return `${this.dbName}/documents/${path.split('/').filter(Boolean).join('/')}`;
  }

  newDocumentId(): string {
    return newFirestoreId();
  }

  async get(path: string): Promise<FirestoreDoc | null> {
    const raw = await this.request<RawDocument>('GET', `/${encodePath(path)}`, undefined, {
      allow404: true,
    });
    this.usage.reads += 1;
    return raw ? this.toDoc(raw) : null;
  }

  /**
   * Reads many documents in one round trip; missing documents map to `null`.
   *
   * Firestore rejects the whole batch when the rules deny any one document. With `deniedAsMissing` such a
   * batch is re-read document by document and the denied ones map to `null` too — for id lists that come
   * from content (mentions, gallery images), where one master-only record must not break a player's sync.
   */
  async batchGet(
    paths: readonly string[],
    options: { deniedAsMissing?: boolean } = {},
  ): Promise<{ docs: Map<string, FirestoreDoc | null>; readTime: string | null }> {
    const docs = new Map<string, FirestoreDoc | null>();
    let readTime: string | null = null;
    const unique = [...new Set(paths)];
    for (let i = 0; i < unique.length; i += 100) {
      const chunk = unique.slice(i, i + 100);
      let res: Array<{ found?: RawDocument; missing?: string; readTime?: string }> | null;
      try {
        res = await this.request<
          Array<{ found?: RawDocument; missing?: string; readTime?: string }>
        >('POST', ':batchGet', { documents: chunk.map((p) => this.docName(p)) });
      } catch (err) {
        if (!options.deniedAsMissing || !isDelveSyncError(err, 'permission-denied')) throw err;
        for (const p of chunk) {
          try {
            docs.set(p, await this.get(p));
          } catch (e) {
            if (!isDelveSyncError(e, 'permission-denied')) throw e;
            docs.set(p, null);
          }
        }
        continue;
      }
      for (const item of res ?? []) {
        if (item.readTime) readTime = item.readTime;
        if (item.found) {
          const d = this.toDoc(item.found);
          docs.set(d.path, d);
        } else if (item.missing) {
          docs.set(docPathFromName(item.missing), null);
        }
      }
      this.usage.reads += chunk.length;
    }
    for (const p of unique) if (!docs.has(p)) docs.set(p, null);
    return { docs, readTime };
  }

  /** Lists a whole collection (paginated). */
  async list(
    collectionPath: string,
    options: { pageSize?: number; maxPages?: number } = {},
  ): Promise<FirestoreDoc[]> {
    const out: FirestoreDoc[] = [];
    let pageToken = '';
    let pages = 0;
    const maxPages = options.maxPages ?? 200;
    do {
      const q = new URLSearchParams({ pageSize: String(options.pageSize ?? 300) });
      if (pageToken) q.set('pageToken', pageToken);
      const res = await this.request<{ documents?: RawDocument[]; nextPageToken?: string }>(
        'GET',
        `/${encodePath(collectionPath)}?${q.toString()}`,
        undefined,
        { allow404: true },
      );
      const docs = res?.documents ?? [];
      for (const d of docs) out.push(this.toDoc(d));
      this.usage.reads += Math.max(1, docs.length);
      pageToken = res?.nextPageToken ?? '';
      pages++;
    } while (pageToken && pages < maxPages);
    return out;
  }

  /** Structured query under `parentPath` ('' = database root, e.g. for collection-group queries). */
  async runQuery(parentPath: string, spec: QuerySpec): Promise<FirestoreDoc[]> {
    const structuredQuery: Record<string, unknown> = {
      from: [
        {
          collectionId: spec.collectionId,
          ...(spec.allDescendants ? { allDescendants: true } : {}),
        },
      ],
    };
    const filters = (spec.where ?? []).map((f) => ({
      fieldFilter: {
        field: { fieldPath: encodeFieldPath(f.field) },
        op: f.op,
        value: encodeValue(f.value) ?? { nullValue: null },
      },
    }));
    if (filters.length === 1) structuredQuery.where = filters[0];
    else if (filters.length > 1)
      structuredQuery.where = { compositeFilter: { op: 'AND', filters } };
    if (spec.orderBy?.length) {
      structuredQuery.orderBy = spec.orderBy.map((o) => ({
        field: { fieldPath: encodeFieldPath(o.field) },
        direction: o.direction ?? 'ASCENDING',
      }));
    }
    if (spec.limit) structuredQuery.limit = spec.limit;
    const suffix = parentPath ? `/${encodePath(parentPath)}:runQuery` : ':runQuery';
    const rows = await this.request<Array<{ document?: RawDocument }>>('POST', suffix, {
      structuredQuery,
    });
    const out: FirestoreDoc[] = [];
    for (const row of rows ?? []) if (row.document) out.push(this.toDoc(row.document));
    this.usage.reads += Math.max(1, out.length);
    return out;
  }

  /** Atomically applies all writes (all-or-nothing, like a `writeBatch`). */
  async commit(writes: readonly FirestoreWrite[]): Promise<CommitResult> {
    if (writes.length === 0) return { commitTime: null, updateTimes: [] };
    if (writes.length > 500)
      throw new DelveSyncError('invalid', 'A Firestore commit holds at most 500 writes');
    const body = { writes: writes.map((w) => this.encodeWrite(w)) };
    const res = await this.request<{
      writeResults?: Array<{ updateTime?: string }>;
      commitTime?: string;
    }>('POST', ':commit', body);
    this.usage.writes += writes.length;
    const results = res?.writeResults ?? [];
    return {
      commitTime: res?.commitTime ?? null,
      updateTimes: writes.map((w, i) =>
        w.type === 'delete' ? null : (results[i]?.updateTime ?? res?.commitTime ?? null),
      ),
    };
  }

  private encodeWrite(w: FirestoreWrite): Record<string, unknown> {
    const name = this.docName(w.path);
    if (w.type === 'delete') {
      const out: Record<string, unknown> = { delete: name };
      const pre = encodePrecondition(w.precondition);
      if (pre) out.currentDocument = pre;
      return out;
    }
    const out: Record<string, unknown> = {};
    if (w.type === 'set') {
      out.update = { name, fields: encodeFields(w.data) };
      if (w.merge) out.updateMask = { fieldPaths: leafFieldPaths(w.data) };
      const pre = encodePrecondition(w.precondition);
      if (pre) out.currentDocument = pre;
    } else {
      const { data, fieldPaths } = expandDottedPatch(w.patch);
      out.update = { name, fields: encodeFields(data) };
      out.updateMask = { fieldPaths };
      out.currentDocument = encodePrecondition(w.precondition ?? { exists: true });
    }
    const transforms: Array<Record<string, unknown>> = [];
    for (const f of w.serverTimestamps ?? []) {
      transforms.push({ fieldPath: encodeFieldPath(f), setToServerValue: 'REQUEST_TIME' });
    }
    for (const [f, n] of Object.entries(w.increments ?? {})) {
      transforms.push({
        fieldPath: encodeFieldPath(f),
        increment: encodeValue(n) as FirestoreValue,
      });
    }
    if (transforms.length) out.updateTransforms = transforms;
    return out;
  }

  private toDoc(raw: RawDocument): FirestoreDoc {
    return {
      id: docIdFromName(raw.name),
      path: docPathFromName(raw.name),
      data: decodeFields(raw.fields),
      createTime: raw.createTime ?? null,
      updateTime: raw.updateTime ?? null,
    };
  }

  private async request<T>(
    method: 'GET' | 'POST',
    suffix: string,
    body?: unknown,
    options: { allow404?: boolean } = {},
  ): Promise<T | null> {
    let attempt = 0;
    for (;;) {
      const token = this.opts.getIdToken ? await this.opts.getIdToken(attempt > 0) : null;
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const url = `${this.root}${suffix}`;
      this.usage.requests += 1;
      const res = await this.send(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (res.status === 404 && options.allow404) return null;
      const json = (await res.json().catch(() => null)) as unknown;
      if (res.ok) return json as T;
      const errObj = (Array.isArray(json) ? json[0] : json) as {
        error?: { message?: string; status?: string };
      } | null;
      const message = errObj?.error?.message || errObj?.error?.status || `HTTP ${res.status}`;
      const code = classifyHttpError(res.status, errObj?.error?.status ?? '', message);
      if (code === 'unauthenticated' && this.opts.getIdToken && attempt === 0) {
        attempt++;
        continue;
      }
      throw new DelveSyncError(code, `Firestore: ${message}`, res.status);
    }
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = this.opts.timeoutMs ?? 30_000;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await this.fetchImpl(url, { ...init, ...(ctrl ? { signal: ctrl.signal } : {}) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DelveSyncError('offline', `Нет связи с Delve: ${msg}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
