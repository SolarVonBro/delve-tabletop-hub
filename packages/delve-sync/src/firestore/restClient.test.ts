import { describe, expect, it } from 'vitest';
import { DelveAuthClient, MemoryKeyValueStore, parseConnectionKey } from '../auth/authClient.js';
import { classifyHttpError, isDelveSyncError } from '../errors.js';
import { FakeDelveBackend } from '../testing/fakeDelveBackend.js';
import {
  DELETE_FIELD,
  decodeFields,
  encodeFieldPath,
  encodeFields,
  expandDottedPatch,
} from './codec.js';
import { FirestoreRestClient } from './restClient.js';

function setup() {
  const backend = new FakeDelveBackend({ startTime: Date.now() });
  backend.addAccount('gm', 'gm@example.test', 'pw-gm', 'Мастер');
  const auth = new DelveAuthClient({
    apiKey: backend.apiKey,
    fetch: backend.fetch,
    store: new MemoryKeyValueStore(),
  });
  const fs = new FirestoreRestClient({
    projectId: backend.projectId,
    fetch: backend.fetch,
    getIdToken: (force) => auth.getIdToken(force),
  });
  return { backend, auth, fs };
}

describe('Firestore codec', () => {
  it('round-trips plain data with integers, doubles, maps, arrays, bytes and timestamps', () => {
    const data = {
      n: 42,
      d: 0.5,
      s: 'Ёжик',
      b: true,
      nil: null,
      arr: [1, 'x', { y: 2 }],
      map: { deep: { k: 'v' } },
      bytes: new Uint8Array([1, 2, 255]),
      skip: undefined,
    };
    const fields = encodeFields(data);
    expect(fields.n).toEqual({ integerValue: '42' });
    expect(fields.d).toEqual({ doubleValue: 0.5 });
    expect(fields.skip).toBeUndefined();
    const back = decodeFields(fields);
    expect(back.n).toBe(42);
    expect(back.map).toEqual({ deep: { k: 'v' } });
    expect(Array.from(back.bytes as Uint8Array)).toEqual([1, 2, 255]);
    expect(decodeFields({ t: { timestampValue: '2026-01-01T00:00:00.000Z' } }).t).toBe(
      Date.UTC(2026, 0, 1),
    );
  });

  it('quotes non-identifier field path segments and expands dotted patches', () => {
    expect(encodeFieldPath('fields.calendar.current')).toBe('fields.calendar.current');
    expect(encodeFieldPath('fields.my-key')).toBe('fields.`my-key`');
    const { data, fieldPaths } = expandDottedPatch({
      'fields.calendar.current': { year: 1 },
      gone: DELETE_FIELD,
      n: 1,
    });
    expect(data).toEqual({ fields: { calendar: { current: { year: 1 } } }, n: 1 });
    expect(fieldPaths.sort()).toEqual(['fields.calendar.current', 'gone', 'n']);
  });

  it('classifies HTTP errors (missing index is not a conflict)', () => {
    expect(classifyHttpError(400, 'FAILED_PRECONDITION', 'the stored version does not match')).toBe(
      'conflict',
    );
    expect(classifyHttpError(400, 'FAILED_PRECONDITION', 'The query requires an index')).toBe(
      'invalid',
    );
    expect(classifyHttpError(403, 'PERMISSION_DENIED', 'x')).toBe('permission-denied');
    expect(classifyHttpError(429, 'RESOURCE_EXHAUSTED', 'quota')).toBe('quota');
  });
});

describe('FirestoreRestClient against the emulator', () => {
  it('gets, batch-gets, lists with paging and queries collection groups', async () => {
    const { backend, auth, fs } = setup();
    await auth.signInWithEmail('gm@example.test', 'pw-gm');
    for (let i = 0; i < 5; i++)
      backend.seed(`worlds/w1/entities/e${i}`, {
        name: `E${i}`,
        updatedAt: 100 + i,
        visibility: i % 2 ? 'master' : 'members',
      });
    backend.seed('worlds/w1/members/gm', { uid: 'gm', role: 'owner' });
    backend.seed('worlds/w2/members/gm', { uid: 'gm', role: 'player' });

    expect((await fs.get('worlds/w1/entities/e1'))?.data.name).toBe('E1');
    expect(await fs.get('worlds/w1/entities/nope')).toBeNull();

    const { docs, readTime } = await fs.batchGet([
      'worlds/w1/entities/e0',
      'worlds/w1/entities/zzz',
    ]);
    expect(docs.get('worlds/w1/entities/e0')?.data.name).toBe('E0');
    expect(docs.get('worlds/w1/entities/zzz')).toBeNull();
    expect(readTime).toMatch(/Z$/);

    const all = await fs.list('worlds/w1/entities', { pageSize: 2 });
    expect(all.map((d) => d.id)).toEqual(['e0', 'e1', 'e2', 'e3', 'e4']);

    const changed = await fs.runQuery('worlds/w1', {
      collectionId: 'entities',
      where: [
        { field: 'visibility', op: 'IN', value: ['public', 'members'] },
        { field: 'updatedAt', op: 'GREATER_THAN', value: 101 },
      ],
    });
    expect(changed.map((d) => d.id).sort()).toEqual(['e2', 'e4']);

    const memberships = await fs.runQuery('', {
      collectionId: 'members',
      allDescendants: true,
      where: [{ field: 'uid', op: 'EQUAL', value: 'gm' }],
    });
    expect(memberships.map((m) => m.path).sort()).toEqual([
      'worlds/w1/members/gm',
      'worlds/w2/members/gm',
    ]);
    expect(fs.usage.reads).toBeGreaterThan(5);
  });

  it('commits atomically with preconditions, dotted update masks and server transforms', async () => {
    const { backend, auth, fs } = setup();
    await auth.signInWithEmail('gm@example.test', 'pw-gm');
    backend.seed('worlds/w1/entities/cal', {
      fields: { calendar: { current: { year: 1, month: 0, day: 0 }, months: [1] } },
      rev: 1,
    });
    const before = backend.updateTimeOf('worlds/w1/entities/cal')!;

    const res = await fs.commit([
      {
        type: 'update',
        path: 'worlds/w1/entities/cal',
        patch: { 'fields.calendar.current': { year: 2, month: 3, day: 4 } },
        precondition: { updateTime: before },
        serverTimestamps: ['at'],
        increments: { rev: 2 },
      },
    ]);
    const stored = backend.read('worlds/w1/entities/cal')!;
    expect((stored.fields as { calendar: { current: unknown; months: unknown } }).calendar).toEqual(
      {
        current: { year: 2, month: 3, day: 4 },
        months: [1],
      },
    );
    expect(stored.rev).toBe(3);
    expect(typeof stored.at).toBe('number');
    expect(res.updateTimes[0]).toBe(backend.updateTimeOf('worlds/w1/entities/cal'));

    // Stale precondition → conflict, and nothing of the batch is applied.
    await expect(
      fs.commit([
        { type: 'set', path: 'worlds/w1/other/x', data: { a: 1 } },
        {
          type: 'update',
          path: 'worlds/w1/entities/cal',
          patch: { rev: 99 },
          precondition: { updateTime: before },
        },
      ]),
    ).rejects.toSatisfy((e) => isDelveSyncError(e, 'conflict'));
    expect(backend.read('worlds/w1/other/x')).toBeNull();

    await expect(
      fs.commit([
        { type: 'set', path: 'worlds/w1/entities/cal', data: {}, precondition: { exists: false } },
      ]),
    ).rejects.toSatisfy((e) => isDelveSyncError(e, 'conflict'));
  });

  it('maps rules and network failures to typed errors', async () => {
    const { backend, auth, fs } = setup();
    await auth.signInWithEmail('gm@example.test', 'pw-gm');
    backend.rules = (_op, path) => !path.includes('pf2eNpcs');
    backend.seed('worlds/w1/pf2eNpcs/n1', { name: 'Гоблин' });
    await expect(fs.get('worlds/w1/pf2eNpcs/n1')).rejects.toSatisfy((e) =>
      isDelveSyncError(e, 'permission-denied'),
    );
    backend.offline = true;
    const err = await fs.get('worlds/w1/x/y').catch((e: unknown) => e);
    expect(isDelveSyncError(err, 'offline')).toBe(true);
    expect(isDelveSyncError(err) && err.retryable).toBe(true);
  });
});

describe('DelveAuthClient', () => {
  it('signs in with e-mail, persists and restores the session, refreshes expired ID tokens', async () => {
    const backend = new FakeDelveBackend({ startTime: Date.now(), tokenTtlSec: 3600 });
    backend.addAccount('gm', 'gm@example.test', 'pw-gm', 'Мастер');
    const store = new MemoryKeyValueStore();
    let clock = 1_000_000;
    const auth = new DelveAuthClient({
      apiKey: backend.apiKey,
      fetch: backend.fetch,
      store,
      now: () => clock,
    });
    const seen: Array<string | null> = [];
    auth.onChange((u) => seen.push(u?.uid ?? null));

    await expect(auth.signInWithEmail('gm@example.test', 'wrong')).rejects.toThrow(
      'Неверный email или пароль Delve.',
    );
    const user = await auth.signInWithEmail('gm@example.test', 'pw-gm');
    expect(user).toMatchObject({ uid: 'gm', displayName: 'Мастер', providerId: 'password' });
    const t1 = await auth.getIdToken();

    // A second app start restores the stored session without asking for the password.
    const auth2 = new DelveAuthClient({
      apiKey: backend.apiKey,
      fetch: backend.fetch,
      store,
      now: () => clock,
    });
    expect((await auth2.restoreSession())?.uid).toBe('gm');

    clock += 3600_000; // token expired → refreshed transparently (concurrent callers share one refresh)
    const [a, b] = await Promise.all([auth.getIdToken(), auth.getIdToken()]);
    expect(a).toBe(b);
    expect(a).not.toBe(t1);

    // Revoked refresh token → the session is dropped.
    backend.revokeRefreshTokens('gm');
    await expect(auth.getIdToken(true)).rejects.toThrow();
    expect(auth.currentUser).toBeNull();
    expect(seen).toEqual(['gm', null]);
  });

  it('accepts legacy dwf1: connection keys from the Delve Foundry integration', async () => {
    const backend = new FakeDelveBackend();
    const rt = backend.issueRefreshToken('gm');
    const payload = JSON.stringify({
      wid: 'world-42',
      rt,
      site: 'https://example.test/wiki/',
      wname: 'Голарион',
    });
    const key = `dwf1:${btoa(unescape(encodeURIComponent(payload)))}`;
    expect(parseConnectionKey(key)).toMatchObject({ worldId: 'world-42', worldName: 'Голарион' });
    expect(parseConnectionKey('garbage')).toBeNull();
    const auth = new DelveAuthClient({ apiKey: backend.apiKey, fetch: backend.fetch });
    const res = await auth.signInWithConnectionKey(key);
    expect(res).toMatchObject({
      worldId: 'world-42',
      user: { uid: 'gm', providerId: 'refresh-token' },
    });
  });

  it('adopts a refresh token from the Firebase SDK Google popup and owns the session from then on', async () => {
    const backend = new FakeDelveBackend();
    const rt = backend.issueRefreshToken('gm');
    const auth = new DelveAuthClient({ apiKey: backend.apiKey, fetch: backend.fetch });
    const user = await auth.signInWithRefreshToken(rt, {
      email: 'gm@example.test',
      displayName: 'Мастер',
      photoUrl: null,
    });
    expect(user).toMatchObject({ uid: 'gm', displayName: 'Мастер', providerId: 'google.com' });
    expect(auth.currentUser?.uid).toBe('gm');
    expect(await auth.getIdToken(true)).toBeTruthy();
    backend.revokeRefreshTokens('gm');
    await expect(
      new DelveAuthClient({ apiKey: backend.apiKey, fetch: backend.fetch }).signInWithRefreshToken(
        rt,
      ),
    ).rejects.toThrow();
  });

  it('starts the Google sign-in flow through createAuthUri', async () => {
    const backend = new FakeDelveBackend();
    backend.addAccount('gm', 'gm@example.test', 'pw', 'GM');
    const auth = new DelveAuthClient({ apiKey: backend.apiKey, fetch: backend.fetch });
    const start = await auth.startGoogleSignIn('http://localhost:5173/');
    expect(start.authUri).toContain('accounts.google.com');
    const user = await auth.completeGoogleSignIn(
      'http://localhost:5173/?code=abc',
      start.sessionId,
    );
    expect(user.uid).toBe('gm');
  });
});
