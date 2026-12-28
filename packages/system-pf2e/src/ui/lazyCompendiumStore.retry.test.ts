import { describe, expect, it, vi } from 'vitest';
import {
  buildSegmentedCompendiumFixture,
  makeCompendiumEntry,
} from '../../tests/compendiumTestFixtures.js';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { LazyPf2eCompendiumStore } from './lazyCompendiumStore.js';

const entries: Pf2eCompendiumEntry[] = [
  makeCompendiumEntry(0, { id: 'retry-0', nameRu: 'Зелье', nameEn: 'Retry Potion' }),
  makeCompendiumEntry(1, { id: 'retry-1', nameRu: 'Меч', nameEn: 'Retry Sword' }),
];

function fixture() {
  return buildSegmentedCompendiumFixture(entries);
}

function offlineFetch(
  fail: () => boolean,
  success: ReturnType<typeof fixture>['fetchImpl'],
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (fail()) throw new Error('network offline');
    return success(input, init);
  }) as typeof fetch;
}

describe('LazyPf2eCompendiumStore first-load retry', () => {
  it('releases a failed load and succeeds on the next explicit attempt, then caches the success', async () => {
    const data = fixture();
    let calls = 0;
    const fetchImpl = offlineFetch(() => {
      calls += 1;
      return calls === 1;
    }, data.fetchImpl);
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: data.indexUrl,
      fetchImpl,
      versionStamp: '1.7.0',
    });

    const first = await store.ensureLoaded();
    expect(first.content).toBe('core');
    expect(calls).toBe(1);
    expect(store.isLoaded()).toBe(false);

    const second = await store.ensureLoaded();
    expect(second.content).toBe('full');
    expect(calls).toBe(2);
    expect(store.isLoaded()).toBe(true);

    const third = await store.ensureLoaded();
    expect(third.content).toBe('full');
    expect(calls).toBe(2);
    expect((await store.searchEntries({ text: 'retry' })).entries.map((it) => it.id)).toEqual([
      'retry-0',
      'retry-1',
    ]);
    store.dispose();
  });

  it('releases the cached promise when doLoad throws and runs a fresh attempt afterwards', async () => {
    const data = fixture();
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: data.indexUrl,
      fetchImpl: data.fetchImpl,
      versionStamp: '1.7.0',
    });
    const internal = store as unknown as { doLoad: () => Promise<unknown> };
    const original = internal.doLoad.bind(store);
    const doLoad = vi
      .fn()
      .mockRejectedValueOnce(new Error('load crashed'))
      .mockImplementation(() => original());
    internal.doLoad = doLoad;

    await expect(store.ensureLoaded()).rejects.toThrow('load crashed');
    expect(store.isLoaded()).toBe(false);

    const state = await store.ensureLoaded();
    expect(state.content).toBe('full');
    expect(doLoad).toHaveBeenCalledTimes(2);
    await store.ensureLoaded();
    expect(doLoad).toHaveBeenCalledTimes(2);
    store.dispose();
  });

  it('shares one retry request between parallel calls after a failure', async () => {
    const data = fixture();
    let resolveGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    let calls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      if (calls === 1) throw new Error('network offline');
      await gate;
      return data.fetchImpl(input, init);
    }) as typeof fetch;
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: data.indexUrl,
      fetchImpl,
      versionStamp: '1.7.0',
    });

    await store.ensureLoaded();
    expect(calls).toBe(1);

    const firstRetry = store.ensureLoaded();
    const secondRetry = store.ensureLoaded();
    expect(calls).toBe(2);
    resolveGate();
    const [a, b] = await Promise.all([firstRetry, secondRetry]);
    expect(a.content).toBe('full');
    expect(b.content).toBe('full');
    expect(calls).toBe(2);
    expect(store.isLoaded()).toBe(true);
    store.dispose();
  });

  it('does not leak stale runtime or sqlite state after a disposed pending load', async () => {
    const data = fixture();
    let resolveGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    let calls = 0;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      await gate;
      return data.fetchImpl(input, init);
    }) as typeof fetch;
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: data.indexUrl,
      fetchImpl,
      versionStamp: '1.7.0',
    });

    const loading = store.ensureLoaded();
    await vi.waitFor(() => expect(calls).toBe(1));
    store.dispose();
    resolveGate();
    await loading;

    const first = await store.searchEntries({ text: 'retry' });
    expect(first.backend).toBe('memory');
    expect(first.entries).toEqual([]);
    expect(store.isLoaded()).toBe(false);
    await store.ensureLoaded();
    expect(calls).toBe(1);
  });
});
