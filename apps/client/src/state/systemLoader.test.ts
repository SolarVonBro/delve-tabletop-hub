import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter, createDocument } from '@delve/shared';
import {
  getHostRuntimeBridge,
  type CompendiumBackendRecord,
  type GameSystemPlugin,
  type SystemBundleLoadOptions,
  type SystemBundleModule,
} from '@delve/sdk';
import { PackageHub } from './packageHub';
import { loadGameSystemForWorld } from './systemLoader';
import { createCompendiumSearchBackend } from './compendiumFtsBackend';

/** A stand-in system bundle: the loader must not care which system it is. */
function fakeBundle(seen: { options: SystemBundleLoadOptions | null; urls: string[] }) {
  const FakeSheet = { name: 'FakeSheet', render: () => null };
  const mod: SystemBundleModule = {
    createSystemPlugin(options = {}) {
      seen.options = options;
      const plugin: GameSystemPlugin = {
        manifest: {
          id: options.systemIdOverride ?? 'fake',
          name: 'Fake system',
          description: 'Test bundle',
          author: 'Delve',
          version: '1.5.0',
          kind: 'system',
          minCoreVersion: '1.0.0',
          dependencies: {},
          conflicts: [],
          permissions: ['documents', 'ui'],
          entry: './index.js',
          languages: [],
        },
        activate(ctx) {
          ctx.registerSheet({
            id: 'fake-character',
            documentType: 'Actor',
            types: ['character'],
            label: 'Fake',
            component: FakeSheet,
          });
          ctx.registerI18n('en', { fake: { hello: 'Hello' } });
        },
      };
      return plugin;
    },
  };
  return {
    importModule: async (url: string) => {
      seen.urls.push(url);
      return mod;
    },
    FakeSheet,
  };
}

const record = (
  id: string,
  name: string,
  altName: string,
  type: string,
): CompendiumBackendRecord => ({
  id,
  name,
  altName,
  type,
  description: `${name} ${altName}`,
  payload: { id, name },
});

describe('game system loading through the SDK (phase 19)', () => {
  it('loads the world system bundle from the catalog entry URL and unloads it on close', async () => {
    const hub = new PackageHub({ storage: null });
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const seen = { options: null as SystemBundleLoadOptions | null, urls: [] as string[] };
    const bundle = fakeBundle(seen);

    expect(hub.getCatalogEntry('pf2e')?.entryUrl).toBe('./systems/pf2e/index.js');
    const handle = await loadGameSystemForWorld({
      packageHub: hub,
      worldId: 'world-1',
      systemId: 'pf2e',
      storage,
      getWorldActors: () => [createDocument('Actor', { name: 'A', type: 'character' })],
      importModule: bundle.importModule,
    });

    expect(handle.loadedFromBundle).toBe(true);
    expect(seen.urls).toHaveLength(1);
    expect(seen.urls[0]).toMatch(/systems\/pf2e\/index\.js$/);
    expect(seen.options?.systemIdOverride).toBe('pf2e');
    expect(seen.options?.compendiumUrl).toMatch(/systems\/pf2e\/compendium\.json$/);
    expect(seen.options?.compendiumBackend?.backend).toBe('memory');
    expect(hub.manager.registry.resolveSheet('Actor', 'character')?.component).toBe(
      bundle.FakeSheet,
    );
    expect(hub.manager.getPlugin('pf2e')?.active).toBe(true);

    // The bundle reuses the app's Vue, @delve/ui, @delve/shared and @delve/sdk.
    const bridge = getHostRuntimeBridge();
    expect(Object.keys(bridge ?? {}).sort()).toEqual(['sdk', 'shared', 'ui', 'vue']);
    expect(typeof bridge?.vue['defineComponent']).toBe('function');
    expect(typeof bridge?.ui['useI18n']).toBe('function');

    await handle.dispose();
    expect(hub.manager.getPlugin('pf2e')?.active).toBe(false);
    expect(hub.manager.registry.resolveSheet('Actor', 'character')).toBeNull();
  });

  it('keeps working without a bundle for systems that have none (generic)', async () => {
    const hub = new PackageHub({ storage: null });
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const seen = { options: null as SystemBundleLoadOptions | null, urls: [] as string[] };
    const handle = await loadGameSystemForWorld({
      packageHub: hub,
      worldId: 'world-2',
      systemId: 'generic',
      storage,
      getWorldActors: () => [],
      importModule: fakeBundle(seen).importModule,
    });
    expect(handle.loadedFromBundle).toBe(false);
    expect(seen.urls).toEqual([]);
    await handle.dispose();
  });

  it('memory compendium backend: RU/EN search with yo = ye folding, type filter and paging', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const backend = createCompendiumSearchBackend(storage);
    expect(backend.backend).toBe('memory');
    expect(await backend.getSeededVersion('pf2e')).toBeNull();
    await backend.seedPack('pf2e', '1.5.0', [
      record('a', 'Огненный шар', 'Fireball', 'spell'),
      record('b', 'Ёж-оборотень', 'Hedgehog Werebeast', 'npc'),
      record('c', 'Длинный меч', 'Longsword', 'weapon'),
    ]);
    expect(await backend.getSeededVersion('pf2e')).toBe('1.5.0');
    expect(await backend.count('pf2e')).toBe(3);
    expect((await backend.search('pf2e', { text: 'fire' })).map((r) => r.id)).toEqual(['a']);
    expect((await backend.search('pf2e', { text: 'еж' })).map((r) => r.id)).toEqual(['b']);
    expect((await backend.search('pf2e', { type: 'weapon' })).map((r) => r.id)).toEqual(['c']);
    expect(await backend.search('pf2e', { limit: 1, offset: 1 })).toHaveLength(1);
  });

  it('desktop compendium backend: seeds a reserved storage world and searches it with the storage index', async () => {
    // The desktop adapter reports `sqlite` and answers `search` from its FTS5 trigram index; the
    // memory adapter runs the same storage contract (see `runStorageConformance`).
    const storage = new MemoryStorageAdapter();
    Object.defineProperty(storage, 'backend', { value: 'sqlite' });
    await storage.open();
    const backend = createCompendiumSearchBackend(storage);
    expect(backend.backend).toBe('sqlite-fts5');
    await backend.seedPack('pf2e', '1.5.0', [
      record('a', 'Огненный шар', 'Fireball', 'spell'),
      record('c', 'Длинный меч', 'Longsword', 'weapon'),
    ]);
    expect(await backend.getSeededVersion('pf2e')).toBe('1.5.0');
    expect(await backend.count('pf2e')).toBe(2);
    const hits = await backend.search('pf2e', { text: 'longsword' });
    expect(hits.map((r) => r.id)).toEqual(['c']);
    expect(hits[0]!.payload).toEqual({ id: 'c', name: 'Длинный меч' });
    // Re-seeding a new version replaces the pack.
    await backend.seedPack('pf2e', '1.6.0', [record('z', 'Щит', 'Shield', 'shield')]);
    expect(await backend.count('pf2e')).toBe(1);
    // The reserved world never shows up as a user world.
    expect(await storage.listWorlds()).toEqual([]);
  });
});
