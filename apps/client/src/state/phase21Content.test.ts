import { describe, expect, it, vi } from 'vitest';
import {
  MemoryStorageAdapter,
  USER_ROLES,
  createDocument,
  filterDocumentForUser,
  type SceneDocument,
} from '@delve/shared';
import type { TilePyramidManifest } from '@delve/engine';
import {
  ClientAssetManager,
  ClientStateEngine,
  HostAssetServer,
  HostStateEngine,
  createMemoryTransportPair,
} from '@delve/networking';
import {
  AssetLibrary,
  assetRef,
  calibrateGrid,
  gridSizeFromSpan,
  mediaKindOf,
} from './assetLibrary';
import { HELP_ARTICLES, foldHelpText, searchHelpArticles } from './helpArticles';
import {
  SceneAssetCache,
  requestAssetFromHost,
  sceneBackgroundHash,
  sniffMediaMime,
} from './sceneAssets';
import { buildStarterContent, loadStarterHeroes } from './starterContent';
import { STARTER_MAP_HEIGHT, STARTER_MAP_WIDTH, createWayhouseMapPlan } from './starterMap';
import { GAME_TOUR_STEPS, MENU_TOUR_STEPS, tourStepsFor } from './tourSteps';
import { WorldRepository } from './worldRepository';
import { phase21MessagesEn, phase21MessagesRu } from '../i18n/phase21Messages';
import { phase22MessagesRu } from '../i18n/phase22Messages';
import { appMessagesRu } from '../i18n/appMessages';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const WEBP = new Uint8Array(
  [...'RIFF']
    .map((c) => c.charCodeAt(0))
    .concat(
      [0, 0, 0, 0],
      [...'WEBP'].map((c) => c.charCodeAt(0)),
    ),
);

async function openStorage() {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  return storage;
}

function lookup(dict: Record<string, unknown>, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
}

describe('world file library', () => {
  it('stores uploads, deduplicates per folder and rejects non-media', async () => {
    const storage = await openStorage();
    const lib = new AssetLibrary(storage, 'w1');
    const folder = await lib.createFolder('Карты', null);
    const res = await lib.addFiles(
      [
        { name: 'map.png', type: 'image/png', bytes: PNG, width: 1000, height: 700 },
        { name: 'copy.png', type: 'image/png', bytes: PNG },
        { name: 'notes.txt', type: 'text/plain', bytes: new Uint8Array([1]) },
      ],
      folder.id,
    );
    expect(res.added).toHaveLength(1);
    expect(res.rejected).toEqual(['notes.txt']);
    expect(res.added[0]).toMatchObject({
      name: 'map.png',
      width: 1000,
      height: 700,
      folderId: folder.id,
    });
    expect(await storage.hasAsset(res.added[0]!.hash)).toBe(true);
    expect(lib.list({ folderId: folder.id })).toHaveLength(1);
    expect(lib.list({ folderId: null })).toHaveLength(0);
    expect(lib.list({ folderId: null, query: 'MAP' })).toHaveLength(1);
    expect(lib.list({ folderId: folder.id, kind: 'audio' })).toHaveLength(0);
    expect(assetRef(res.added[0]!.hash)).toBe(`asset:${res.added[0]!.hash}`);
  });

  it('persists the index, moves files up when a folder is deleted, and never syncs it to players', async () => {
    const storage = await openStorage();
    const lib = new AssetLibrary(storage, 'w1');
    const outer = await lib.createFolder('A', null);
    const inner = await lib.createFolder('B', outer.id);
    const { added } = await lib.addFiles(
      [{ name: 'x.webp', type: 'image/webp', bytes: WEBP }],
      inner.id,
    );
    await lib.renameFile(added[0]!.hash, inner.id, 'Карта');
    expect(lib.folderPath(inner.id).map((f) => f.name)).toEqual(['A', 'B']);
    await lib.deleteFolder(inner.id);
    expect(lib.list({ folderId: outer.id }).map((f) => f.name)).toEqual(['Карта']);

    const reloaded = new AssetLibrary(storage, 'w1');
    const index = await reloaded.load();
    expect(index.folders.map((f) => f.name)).toEqual(['A']);
    expect(index.files[0]?.name).toBe('Карта');

    const doc = (await storage.listDocuments('w1', 'Setting'))[0]!;
    const player = { id: 'p1', role: USER_ROLES.PLAYER };
    expect(filterDocumentForUser('Setting', doc, player)).toBeNull();
  });

  it('classifies media and sniffs types of host-delivered bytes', () => {
    expect(mediaKindOf('audio/ogg')).toBe('audio');
    expect(mediaKindOf('video/webm')).toBe('video');
    expect(sniffMediaMime(PNG)).toBe('image/png');
    expect(sniffMediaMime(WEBP)).toBe('image/webp');
    expect(sniffMediaMime(new TextEncoder().encode('<svg xmlns="x"/>'))).toBe('image/svg+xml');
    expect(sniffMediaMime(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
    expect(sniffMediaMime(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBe('video/webm');
    expect(sniffMediaMime(new Uint8Array([1, 2, 3]))).toBe('application/octet-stream');
  });
});

describe('scene from image: grid calibration', () => {
  it('derives the square size from columns or a two-point span', () => {
    const byCols = calibrateGrid(2100, 1400, { columns: 30 });
    expect(byCols.size).toBe(70);
    expect(byCols.columns).toBe(30);
    expect(byCols.rows).toBe(20);
    const bySize = calibrateGrid(1000, 800, { size: 64, offsetX: 140, offsetY: -10 });
    expect(bySize.offsetX).toBe(140 % 64);
    expect(bySize.offsetY).toBe(54);
    expect(calibrateGrid(1000, 800, { size: 5 }).size).toBe(20); // clamped
    expect(gridSizeFromSpan(100, 310, 3)).toBe(70);
    expect(gridSizeFromSpan(100, 105, 3)).toBeNull();
  });
});

describe('scene assets', () => {
  const scene = (src: string, assetHash: string | null = null) =>
    ({ background: { src, assetHash } }) as unknown as SceneDocument;

  it('finds the background hash of a scene', () => {
    expect(sceneBackgroundHash(scene('', 'abc'))).toBe('abc');
    expect(sceneBackgroundHash(scene('asset:def'))).toBe('def');
    expect(sceneBackgroundHash(scene('delve-image:1'), () => 'ghi')).toBe('ghi');
    expect(sceneBackgroundHash(scene(''))).toBeNull();
  });

  it('fetches missing assets from the host once, keeps a local copy and caches pyramids', async () => {
    const storage = await openStorage();
    const remote = vi.fn(async () => WEBP);
    const manifest = { width: 10, height: 10 } as unknown as TilePyramidManifest;
    const slice = vi.fn(async () => manifest);
    const cache = new SceneAssetCache({ storage, remote: () => remote, slice });
    const digest = await crypto.subtle.digest('SHA-256', WEBP);
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const bytes = await cache.getBytes(hash);
    expect(bytes?.mimeType).toBe('image/webp');
    expect(await storage.hasAsset(hash)).toBe(true);
    expect(await cache.pyramid(hash)).toBe(manifest);
    expect(await cache.pyramid(hash)).toBe(manifest);
    expect(slice).toHaveBeenCalledTimes(1);
    expect(cache.cachedPyramid(hash)).toBe(manifest);
    expect(remote).toHaveBeenCalledTimes(1);
  });

  it('asks the host through the asset manifest protocol', async () => {
    const processManifest = vi.fn(async () => undefined);
    const waitForAsset = vi.fn(async () => PNG);
    const bytes = await requestAssetFromHost({ processManifest, waitForAsset }, 'h1');
    expect(bytes).toBe(PNG);
    expect(processManifest).toHaveBeenCalledWith([
      expect.objectContaining({ hash: 'h1', priority: 0 }),
    ]);
    const failing = await requestAssetFromHost(
      { processManifest, waitForAsset: async () => Promise.reject(new Error('timeout')) },
      'h2',
    );
    expect(failing).toBeNull();
  });
});

describe('scene assets over a session', () => {
  it('a player pulls a library file the host never announced and caches it', async () => {
    const hostStorage = await openStorage();
    const playerStorage = await openStorage();
    const world = createDocument('World', { title: 'Сессия' });
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const host = new HostStateEngine({ world, gmUser: gm, storage: hostStorage, batchWindowMs: 0 });
    const server = new HostAssetServer({ host, storage: hostStorage, pumpDelayMs: 1 });
    const pair = createMemoryTransportPair('peer_scene_assets');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({ auth: { displayName: 'Игрок', authMethod: 'guest' } });
    const clientAssets = new ClientAssetManager({ client, storage: playerStorage });
    await client.connect(pair.clientLink);

    // The GM uploads a map to the world library (host storage only).
    const bytes = new Uint8Array(150 * 1024).map((_, i) => (i * 31) & 0xff);
    bytes.set(WEBP, 0);
    const lib = new AssetLibrary(hostStorage, world.id);
    const { added } = await lib.addFiles([{ name: 'map.webp', type: 'image/webp', bytes }], null);
    const hash = added[0]!.hash;

    const cache = new SceneAssetCache({
      storage: playerStorage,
      remote: () => (h) => requestAssetFromHost(clientAssets, h, 5000),
      slice: async () => ({ width: 1, height: 1 }) as unknown as TilePyramidManifest,
    });
    const got = await cache.getBytes(hash);
    expect(got?.data.byteLength).toBe(bytes.byteLength);
    expect(got?.mimeType).toBe('image/webp');
    expect(await playerStorage.hasAsset(hash)).toBe(true);
    clientAssets.dispose();
    server.dispose();
  });
});

describe('starter world', async () => {
  const heroes = await loadStarterHeroes();

  it('has a textured map plan that matches the scene', () => {
    const plan = createWayhouseMapPlan();
    expect(plan.width).toBe(STARTER_MAP_WIDTH);
    expect(plan.height).toBe(STARTER_MAP_HEIGHT);
    const materials = new Set(plan.shapes.map((s) => s.material));
    for (const m of ['water', 'wood-floor', 'flagstone', 'wall', 'bridge', 'dirt']) {
      expect(materials.has(m as never)).toBe(true);
    }
    const bundle = buildStarterContent('ru', 'Мир', { heroes });
    expect(bundle.scenes[0]!.width).toBe(plan.width);
    expect(bundle.scenes[0]!.height).toBe(plan.height);
  });

  it('wires the baked map, heroes, foes, a how-to journal and an example fight', () => {
    const bundle = buildStarterContent('ru', 'Мир', {
      backgroundAssetHash: 'a'.repeat(64),
      heroes,
    });
    const scene = bundle.scenes[0]!;
    expect(scene.background).toMatchObject({
      src: `asset:${'a'.repeat(64)}`,
      assetHash: 'a'.repeat(64),
    });
    const party = bundle.actors.filter((a) => a.type === 'character');
    expect(party).toHaveLength(3);
    // Gear linked to the catalogue can become a formula
    const gear = party.flatMap((a) =>
      a.items.filter((i) => ['weapon', 'armor', 'shield', 'consumable', 'ammo'].includes(i.type)),
    );
    expect(gear.length).toBeGreaterThanOrEqual(11);
    for (const { flags } of gear) {
      expect(flags.core?.sourceId).toMatch(/^Compendium\.pf2e\.equipment-srd\.Item\.\w{16}$/);
    }
    expect(bundle.actors.filter((a) => a.type === 'npc').length).toBeGreaterThanOrEqual(3);
    const howTo = bundle.journals.find((j) => j.name.includes('Как играть'));
    expect(howTo?.pages.length).toBeGreaterThanOrEqual(5);
    const combat = bundle.combats[0]!;
    const tokenIds = new Set(scene.tokens.map((t) => t.id));
    expect(combat.combatants.length).toBe(5);
    for (const c of combat.combatants) {
      expect(c.sceneId).toBe(scene.id);
      expect(tokenIds.has(c.tokenId!)).toBe(true);
      expect(c.initiative).not.toBeNull();
    }
    expect(scene.walls.filter((w) => w.door === 'door')).toHaveLength(3);
    expect(scene.lights.length).toBeGreaterThanOrEqual(3);
    const plain = buildStarterContent('en', 'World', { heroes });
    expect(plain.scenes[0]!.background.src).toBe('');
    expect(plain.journals[0]!.name).toBe('How to play Delve Tabletop Hub');
  });

  it('uses only original names (no Paizo iconic characters)', () => {
    const text = JSON.stringify(
      ['ru', 'en'].map((locale) => buildStarterContent(locale, 'W', { heroes })),
    );
    for (const name of [
      'Valeros',
      'Валерос',
      'Merisiel',
      'Ezren',
      'Kyra',
      'Seoni',
      'Amiri',
      'Harsk',
    ]) {
      expect(text).not.toContain(name);
    }
  });

  it('createWorld stores the baked map as the starter scene background', async () => {
    const storage = await openStorage();
    const repo = new WorldRepository(storage, {
      starterMapBaker: async () => ({ bytes: WEBP, mimeType: 'image/webp' }),
    });
    const world = await repo.createWorld({
      title: 'Тест',
      locale: 'ru',
      system: 'pf2e',
      allowGuests: false,
      includeStarterContent: true,
    });
    const scenes = await storage.listDocuments(world.id, 'Scene');
    const hash = scenes[0]!.background.assetHash!;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await storage.getAsset(hash))?.meta.mimeType).toBe('image/webp');

    const failing = new WorldRepository(storage, {
      starterMapBaker: async () => {
        throw new Error('no canvas');
      },
    });
    const w2 = await failing.createWorld({
      title: 'Без карты',
      locale: 'ru',
      system: 'pf2e',
      allowGuests: false,
      includeStarterContent: true,
    });
    expect((await storage.listDocuments(w2.id, 'Scene'))[0]!.background.assetHash).toBeNull();
  });
});

describe('help and tours', () => {
  const ru = (key: string) => {
    const v =
      lookup(phase22MessagesRu, key) ??
      lookup(phase21MessagesRu, key) ??
      lookup(appMessagesRu, key);
    return typeof v === 'string' ? v : key;
  };

  it('every help article and tour step has text in both languages', () => {
    for (const a of HELP_ARTICLES) {
      for (const key of [a.titleKey, a.tagsKey, a.bodyKey]) {
        expect(ru(key), key).not.toBe(key);
      }
    }
    for (const s of [...MENU_TOUR_STEPS, ...GAME_TOUR_STEPS]) {
      expect(lookup(phase21MessagesRu, s.titleKey), s.titleKey).toBeTypeOf('string');
      expect(lookup(phase21MessagesEn, s.bodyKey), s.bodyKey).toBeTypeOf('string');
    }
  });

  it('searches offline with word prefixes, ё folding and title-first ranking', () => {
    expect(foldHelpText('Ёлка, «бой»!')).toBe('елка бой');
    const hits = searchHelpArticles(HELP_ARTICLES, 'бой', ru);
    expect(hits[0]!.id).toBe('firstFight');
    expect(searchHelpArticles(HELP_ARTICLES, 'калибр сетк', ru).map((a) => a.id)).toContain(
      'filesAndScenes',
    );
    expect(searchHelpArticles(HELP_ARTICLES, 'несуществующееслово', ru)).toEqual([]);
    expect(searchHelpArticles(HELP_ARTICLES, '  ', ru)).toHaveLength(HELP_ARTICLES.length);
  });

  it('hides GM-only tour steps from players', () => {
    const gm = tourStepsFor(GAME_TOUR_STEPS, true).map((s) => s.id);
    const player = tourStepsFor(GAME_TOUR_STEPS, false).map((s) => s.id);
    expect(gm).toContain('gameFiles');
    expect(player).not.toContain('gameFiles');
    expect(player.length).toBe(gm.length - 1);
  });
});
