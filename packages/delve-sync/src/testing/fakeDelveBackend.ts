import {
  decodeValue,
  encodeFields,
  type FirestoreFields,
  type FirestoreValue,
  type PlainData,
} from '../firestore/codec.js';
import type { FetchLike } from '../firestore/restClient.js';

/**
 * In-memory emulator of the Firestore REST API and the Firebase Auth REST endpoints used by
 * `@delve/delve-sync`. Used by the unit tests (and handy for offline demos): documents, batchGet,
 * collection listing with paging, structured queries (incl. collection groups), atomic commits with
 * preconditions / update masks / transforms, ID tokens with expiry, and pluggable access rules.
 */
export type FakeRule = (op: 'read' | 'write', path: string, uid: string | null) => boolean;

interface StoredDoc {
  fields: FirestoreFields;
  createTime: string;
  updateTime: string;
}

interface FakeAccount {
  uid: string;
  email: string;
  password: string;
  displayName: string;
}

export interface FakeDelveBackendOptions {
  readonly projectId?: string;
  readonly apiKey?: string;
  /** Start of the emulated server clock (epoch ms). */
  readonly startTime?: number;
  readonly tokenTtlSec?: number;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const rpcError = (status: number, apiStatus: string, message: string): Response =>
  json(status, { error: { code: status, status: apiStatus, message } });

/** Splits an encoded field path (`a.b`, `` a.`x-y` ``) into segments. */
export function parseFieldPath(path: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < path.length; i++) {
    const ch = path[i]!;
    if (quoted) {
      if (ch === '\\' && i + 1 < path.length) {
        cur += path[++i];
      } else if (ch === '`') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '`') {
      quoted = true;
    } else if (ch === '.') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function getField(fields: FirestoreFields, segs: readonly string[]): FirestoreValue | undefined {
  let cur: FirestoreFields | undefined = fields;
  for (let i = 0; i < segs.length; i++) {
    const v: FirestoreValue | undefined = cur?.[segs[i]!];
    if (v === undefined) return undefined;
    if (i === segs.length - 1) return v;
    cur = 'mapValue' in v ? (v.mapValue.fields ?? {}) : undefined;
  }
  return undefined;
}

function setField(
  fields: FirestoreFields,
  segs: readonly string[],
  value: FirestoreValue | undefined,
): void {
  let cur = fields;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i]!;
    const v = cur[s];
    if (!v || !('mapValue' in v)) {
      if (value === undefined) return;
      cur[s] = { mapValue: { fields: {} } };
    }
    const mv = cur[s] as { mapValue: { fields?: FirestoreFields } };
    mv.mapValue.fields ??= {};
    cur = mv.mapValue.fields;
  }
  const last = segs[segs.length - 1]!;
  if (value === undefined) delete cur[last];
  else cur[last] = value;
}

function cmp(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b));
}

const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

interface RawFilter {
  fieldFilter?: { field: { fieldPath: string }; op: string; value: FirestoreValue };
  compositeFilter?: { op: string; filters: RawFilter[] };
}

export class FakeDelveBackend {
  readonly projectId: string;
  readonly apiKey: string;
  private readonly docs = new Map<string, StoredDoc>();
  private readonly accounts = new Map<string, FakeAccount>();
  private readonly refreshTokens = new Map<string, string>();
  private readonly idTokens = new Map<string, { uid: string; exp: number }>();
  private clock: number;
  private tick = 0;
  private seq = 0;
  private readonly tokenTtlSec: number;
  /** Simulated network outage: every request fails like `fetch()` without connectivity. */
  offline = false;
  rules: FakeRule = () => true;
  readonly requests: Array<{ method: string; url: string }> = [];

  constructor(opts: FakeDelveBackendOptions = {}) {
    this.projectId = opts.projectId ?? 'dezremon-wiki-6118';
    this.apiKey = opts.apiKey ?? 'fake-api-key';
    this.clock = opts.startTime ?? Date.UTC(2026, 0, 1);
    this.tokenTtlSec = opts.tokenTtlSec ?? 3600;
  }

  // ---------------------------------------------------------------------------
  // Test helpers
  // ---------------------------------------------------------------------------
  now(): number {
    return this.clock;
  }

  advance(ms: number): void {
    this.clock += ms;
  }

  addAccount(uid: string, email: string, password: string, displayName = uid): void {
    this.accounts.set(email.toLowerCase(), { uid, email, password, displayName });
  }

  /** Issues a refresh token without a sign-in round trip (connection keys, tests). */
  issueRefreshToken(uid: string): string {
    const rt = `rt-${uid}-${++this.seq}`;
    this.refreshTokens.set(rt, uid);
    return rt;
  }

  revokeRefreshTokens(uid: string): void {
    for (const [rt, u] of this.refreshTokens) if (u === uid) this.refreshTokens.delete(rt);
    for (const [t, v] of this.idTokens) if (v.uid === uid) this.idTokens.delete(t);
  }

  /** Writes a document directly (plain JS data; numbers stay numbers, `Date` → timestamp). */
  seed(path: string, data: PlainData): string {
    const ts = this.nextTimestamp();
    const prev = this.docs.get(path);
    this.docs.set(path, {
      fields: encodeFields(data),
      createTime: prev?.createTime ?? ts,
      updateTime: ts,
    });
    return ts;
  }

  /** Merges top-level fields of an existing document (simulates an edit on the Delve site). */
  patch(path: string, data: PlainData): string {
    const prev = this.docs.get(path);
    if (!prev) throw new Error(`fake: no document ${path}`);
    const ts = this.nextTimestamp();
    this.docs.set(path, {
      fields: { ...prev.fields, ...encodeFields(data) },
      createTime: prev.createTime,
      updateTime: ts,
    });
    return ts;
  }

  remove(path: string): void {
    this.docs.delete(path);
  }

  read(path: string): PlainData | null {
    const d = this.docs.get(path);
    if (!d) return null;
    const out: PlainData = {};
    for (const [k, v] of Object.entries(d.fields)) out[k] = decodeValue(v);
    return out;
  }

  updateTimeOf(path: string): string | null {
    return this.docs.get(path)?.updateTime ?? null;
  }

  paths(prefix = ''): string[] {
    return [...this.docs.keys()].filter((p) => p.startsWith(prefix)).sort();
  }

  /** The `fetch` to hand to `FirestoreRestClient` and `DelveAuthClient`. */
  readonly fetch: FetchLike = async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    this.requests.push({ method, url });
    if (this.offline) throw new TypeError('Failed to fetch');
    const body = typeof init?.body === 'string' ? init.body : '';
    if (url.includes('identitytoolkit.googleapis.com')) return this.handleIdentity(url, body);
    if (url.includes('securetoken.googleapis.com')) return this.handleSecureToken(url, body);
    if (url.includes('firestore.googleapis.com'))
      return this.handleFirestore(url, method, body, init?.headers);
    return rpcError(404, 'NOT_FOUND', `fake: unknown endpoint ${url}`);
  };

  // ---------------------------------------------------------------------------
  // Auth
  // ---------------------------------------------------------------------------
  private mintSession(uid: string): { idToken: string; refreshToken: string; expiresIn: string } {
    const idToken = `idt-${uid}-${++this.seq}`;
    this.idTokens.set(idToken, { uid, exp: this.clock + this.tokenTtlSec * 1000 });
    return {
      idToken,
      refreshToken: this.issueRefreshToken(uid),
      expiresIn: String(this.tokenTtlSec),
    };
  }

  private checkKey(url: string): boolean {
    return new URL(url).searchParams.get('key') === this.apiKey;
  }

  private handleIdentity(url: string, body: string): Response {
    if (!this.checkKey(url))
      return rpcError(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.');
    const req = (body ? JSON.parse(body) : {}) as Record<string, unknown>;
    if (url.includes('accounts:signInWithPassword')) {
      const acc = this.accounts.get(String(req.email ?? '').toLowerCase());
      if (!acc) return rpcError(400, 'INVALID_ARGUMENT', 'EMAIL_NOT_FOUND');
      if (acc.password !== req.password)
        return rpcError(400, 'INVALID_ARGUMENT', 'INVALID_PASSWORD');
      return json(200, {
        localId: acc.uid,
        email: acc.email,
        displayName: acc.displayName,
        registered: true,
        ...this.mintSession(acc.uid),
      });
    }
    if (url.includes('accounts:sendOobCode')) return json(200, { email: req.email });
    if (url.includes('accounts:createAuthUri')) {
      return json(200, {
        authUri: `https://accounts.google.com/o/oauth2/auth?fake=1&state=s${++this.seq}`,
        sessionId: `sess-${this.seq}`,
      });
    }
    if (url.includes('accounts:signInWithIdp')) {
      const acc = [...this.accounts.values()][0];
      if (!acc) return rpcError(400, 'INVALID_ARGUMENT', 'INVALID_IDP_RESPONSE');
      return json(200, {
        localId: acc.uid,
        email: acc.email,
        displayName: acc.displayName,
        ...this.mintSession(acc.uid),
      });
    }
    return rpcError(404, 'NOT_FOUND', 'fake identity endpoint');
  }

  private handleSecureToken(url: string, body: string): Response {
    if (!this.checkKey(url)) return rpcError(400, 'INVALID_ARGUMENT', 'API key not valid.');
    const params = new URLSearchParams(body);
    const rt = params.get('refresh_token') ?? '';
    const uid = this.refreshTokens.get(rt);
    if (!uid) return rpcError(400, 'INVALID_ARGUMENT', 'INVALID_REFRESH_TOKEN');
    const idToken = `idt-${uid}-${++this.seq}`;
    this.idTokens.set(idToken, { uid, exp: this.clock + this.tokenTtlSec * 1000 });
    return json(200, {
      id_token: idToken,
      refresh_token: rt,
      user_id: uid,
      expires_in: String(this.tokenTtlSec),
    });
  }

  // ---------------------------------------------------------------------------
  // Firestore
  // ---------------------------------------------------------------------------
  private nextTimestamp(): string {
    this.tick++;
    const iso = new Date(this.clock).toISOString(); // 2026-01-01T00:00:00.000Z
    return `${iso.slice(0, -1)}${String(this.tick % 1000).padStart(3, '0')}Z`;
  }

  private uidFrom(headers: RequestInit['headers']): string | null | 'expired' {
    const h = new Headers(headers);
    const auth = h.get('Authorization');
    if (!auth) return null;
    const token = auth.replace(/^Bearer\s+/i, '');
    const t = this.idTokens.get(token);
    if (!t || t.exp <= this.clock) return 'expired';
    return t.uid;
  }

  private docPath(name: string): string {
    const marker = '/documents/';
    const i = name.indexOf(marker);
    return i >= 0 ? name.slice(i + marker.length) : name;
  }

  private rawDoc(path: string, d: StoredDoc): Record<string, unknown> {
    return {
      name: `projects/${this.projectId}/databases/(default)/documents/${path}`,
      fields: d.fields,
      createTime: d.createTime,
      updateTime: d.updateTime,
    };
  }

  private handleFirestore(
    url: string,
    method: string,
    body: string,
    headers: RequestInit['headers'],
  ): Response {
    const auth = this.uidFrom(headers);
    if (auth === 'expired')
      return rpcError(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.');
    const uid = auth;
    const u = new URL(url);
    const root = `/v1/projects/${this.projectId}/databases/(default)/documents`;
    const decodedPath = decodeURIComponent(u.pathname);
    if (!decodedPath.startsWith(root)) return rpcError(404, 'NOT_FOUND', 'fake: bad database');
    let rest = decodedPath.slice(root.length);
    let action = '';
    const colon = rest.lastIndexOf(':');
    if (colon >= 0 && !rest.slice(colon).includes('/')) {
      action = rest.slice(colon + 1);
      rest = rest.slice(0, colon);
    }
    const path = rest.replace(/^\//, '');
    const req = body ? (JSON.parse(body) as Record<string, unknown>) : {};
    try {
      if (method === 'GET' && !action) {
        const segs = path.split('/').filter(Boolean);
        if (segs.length % 2 === 0) {
          if (!this.rules('read', path, uid))
            return rpcError(403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
          const d = this.docs.get(path);
          return d
            ? json(200, this.rawDoc(path, d))
            : rpcError(404, 'NOT_FOUND', `No document to get. Path ${path}`);
        }
        return this.listCollection(path, u.searchParams, uid);
      }
      if (method === 'POST' && action === 'batchGet') return this.batchGet(req, uid);
      if (method === 'POST' && action === 'runQuery') return this.runQuery(path, req, uid);
      if (method === 'POST' && action === 'commit') return this.commit(req, uid);
    } catch (err) {
      if (err instanceof Response) return err;
      throw err;
    }
    return rpcError(400, 'INVALID_ARGUMENT', `fake: unsupported ${method} ${action}`);
  }

  private listCollection(
    collection: string,
    params: URLSearchParams,
    uid: string | null,
  ): Response {
    const depth = collection.split('/').length + 1;
    const all = [...this.docs.keys()]
      .filter((p) => p.startsWith(`${collection}/`) && p.split('/').length === depth)
      .sort();
    for (const p of all)
      if (!this.rules('read', p, uid))
        return rpcError(403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
    const size = Number(params.get('pageSize') ?? 300);
    const start = Number(params.get('pageToken') || 0);
    const page = all.slice(start, start + size);
    const next = start + size < all.length ? String(start + size) : undefined;
    return json(200, {
      documents: page.map((p) => this.rawDoc(p, this.docs.get(p)!)),
      ...(next ? { nextPageToken: next } : {}),
    });
  }

  private batchGet(req: Record<string, unknown>, uid: string | null): Response {
    const names = (req.documents as string[]) ?? [];
    const readTime = this.nextTimestamp();
    const out: unknown[] = [];
    for (const name of names) {
      const path = this.docPath(name);
      if (!this.rules('read', path, uid))
        return rpcError(403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
      const d = this.docs.get(path);
      out.push(d ? { found: this.rawDoc(path, d), readTime } : { missing: name, readTime });
    }
    return json(200, out);
  }

  private matches(fields: FirestoreFields, filter: RawFilter | undefined): boolean {
    if (!filter) return true;
    if (filter.compositeFilter)
      return filter.compositeFilter.filters.every((f) => this.matches(fields, f));
    const ff = filter.fieldFilter;
    if (!ff) return true;
    const raw = getField(fields, parseFieldPath(ff.field.fieldPath));
    if (raw === undefined) return false;
    const v = decodeValue(raw);
    const target = decodeValue(ff.value);
    switch (ff.op) {
      case 'EQUAL':
        return eq(v, target);
      case 'NOT_EQUAL':
        return !eq(v, target);
      case 'LESS_THAN':
        return cmp(v, target) < 0;
      case 'LESS_THAN_OR_EQUAL':
        return cmp(v, target) <= 0;
      case 'GREATER_THAN':
        return cmp(v, target) > 0;
      case 'GREATER_THAN_OR_EQUAL':
        return cmp(v, target) >= 0;
      case 'IN':
        return Array.isArray(target) && target.some((t) => eq(t, v));
      case 'NOT_IN':
        return Array.isArray(target) && !target.some((t) => eq(t, v));
      case 'ARRAY_CONTAINS':
        return Array.isArray(v) && v.some((x) => eq(x, target));
      case 'ARRAY_CONTAINS_ANY':
        return (
          Array.isArray(v) && Array.isArray(target) && v.some((x) => target.some((t) => eq(x, t)))
        );
      default:
        throw rpcError(400, 'INVALID_ARGUMENT', `fake: op ${ff.op}`);
    }
  }

  private runQuery(parent: string, req: Record<string, unknown>, uid: string | null): Response {
    const q = req.structuredQuery as {
      from: Array<{ collectionId: string; allDescendants?: boolean }>;
      where?: RawFilter;
      orderBy?: Array<{ field: { fieldPath: string }; direction?: string }>;
      limit?: number;
    };
    const from = q.from[0]!;
    const prefix = parent ? `${parent}/` : '';
    let rows = [...this.docs.entries()].filter(([p]) => {
      if (!p.startsWith(prefix)) return false;
      const segs = p.split('/');
      if (segs[segs.length - 2] !== from.collectionId) return false;
      if (from.allDescendants) return true;
      return segs.length === prefix.split('/').filter(Boolean).length + 2;
    });
    rows = rows.filter(([, d]) => this.matches(d.fields, q.where));
    for (const [p] of rows)
      if (!this.rules('read', p, uid))
        return rpcError(403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
    const order = q.orderBy ?? [];
    rows.sort((a, b) => {
      for (const o of order) {
        const segs = parseFieldPath(o.field.fieldPath);
        const av = getField(a[1].fields, segs);
        const bv = getField(b[1].fields, segs);
        const c = cmp(av ? decodeValue(av) : null, bv ? decodeValue(bv) : null);
        if (c !== 0) return o.direction === 'DESCENDING' ? -c : c;
      }
      return a[0] < b[0] ? -1 : 1;
    });
    if (q.limit) rows = rows.slice(0, q.limit);
    const readTime = this.nextTimestamp();
    if (!rows.length) return json(200, [{ readTime }]);
    return json(
      200,
      rows.map(([p, d]) => ({ document: this.rawDoc(p, d), readTime })),
    );
  }

  private commit(req: Record<string, unknown>, uid: string | null): Response {
    const writes = (req.writes as Array<Record<string, unknown>>) ?? [];
    // Validate everything first: a commit is all-or-nothing.
    for (const w of writes) {
      const name = (w.delete as string | undefined) ?? (w.update as { name: string }).name;
      const path = this.docPath(name);
      if (!this.rules('write', path, uid))
        return rpcError(403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
      const pre = w.currentDocument as { exists?: boolean; updateTime?: string } | undefined;
      const existing = this.docs.get(path);
      if (pre?.exists === true && !existing)
        return rpcError(404, 'NOT_FOUND', `No document to update: ${name}`);
      if (pre?.exists === false && existing)
        return rpcError(409, 'ALREADY_EXISTS', `Document already exists: ${name}`);
      if (pre?.updateTime && existing?.updateTime !== pre.updateTime) {
        return rpcError(
          400,
          'FAILED_PRECONDITION',
          'the stored version does not match the required base version',
        );
      }
    }
    const commitTime = this.nextTimestamp();
    const results: Array<{ updateTime?: string }> = [];
    for (const w of writes) {
      if (w.delete) {
        this.docs.delete(this.docPath(w.delete as string));
        results.push({});
        continue;
      }
      const upd = w.update as { name: string; fields?: FirestoreFields };
      const path = this.docPath(upd.name);
      const existing = this.docs.get(path);
      const mask = (w.updateMask as { fieldPaths?: string[] } | undefined)?.fieldPaths;
      let fields: FirestoreFields;
      if (mask) {
        fields = structuredClone(existing?.fields ?? {});
        for (const fp of mask) {
          const segs = parseFieldPath(fp);
          setField(fields, segs, getField(upd.fields ?? {}, segs));
        }
      } else {
        fields = structuredClone(upd.fields ?? {});
      }
      for (const t of (w.updateTransforms as Array<Record<string, unknown>> | undefined) ?? []) {
        const segs = parseFieldPath(t.fieldPath as string);
        if (t.setToServerValue === 'REQUEST_TIME')
          setField(fields, segs, { timestampValue: commitTime });
        else if (t.increment) {
          const cur = getField(fields, segs);
          const base = cur ? Number(decodeValue(cur)) || 0 : 0;
          const inc = Number(decodeValue(t.increment as FirestoreValue)) || 0;
          setField(fields, segs, { integerValue: String(base + inc) });
        }
      }
      this.docs.set(path, {
        fields,
        createTime: existing?.createTime ?? commitTime,
        updateTime: commitTime,
      });
      results.push({ updateTime: commitTime });
    }
    return json(200, { writeResults: results, commitTime });
  }
}
