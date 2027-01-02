import { describe, expect, it } from 'vitest';
import {
  GlobalSearchIndex,
  I18nManager,
  MemoryStorageAdapter,
  createDocument,
  s,
  sha256Hex,
} from '@delve/shared';
import {
  ExtensionRegistry,
  PluginManager,
  SDK_PACKAGE_VERSION,
  autoImportFoundryJson,
  compareSemVer,
  convertFoundryLinks,
  createSampleUvttPayload,
  createZipArchive,
  decodeUtf8,
  encodeUtf8,
  exportWorldBackupZip,
  extractFoundrySecrets,
  importFoundryActor,
  importFoundryCompendium,
  importFoundryJournal,
  importFoundryPlaylist,
  importFoundryRollTable,
  importFoundryScene,
  importUvttScene,
  importWorldBackupZip,
  normalizeUvttColor,
  readZipArchive,
  satisfiesSemVer,
  validatePluginManifest,
  type DelvePlugin,
  type DelvePluginManifest,
  type GameSystemPlugin,
  type PluginCatalogEntry,
} from './index.js';
import { coerceSettingValue } from './runtime/extensionRegistry.js';

// Wall-clock budgets hold on a dev machine; shared CI runners are slower and noisy.
const PERF_SLACK = process.env.CI ? 4 : 1;

function makeManifest(overrides: Partial<DelvePluginManifest> = {}): DelvePluginManifest {
  return validatePluginManifest({
    id: 'test-module',
    name: 'Test Module',
    version: '1.0.0',
    kind: 'module',
    author: 'Delve QA',
    description: 'Unit test module',
    minCoreVersion: '0.9.0',
    entry: 'index.js',
    permissions: ['ui', 'canvas', 'chat', 'documents'],
    ...overrides,
  });
}

describe('Phase 8 — SemVer, Manifest & Zero-Dep ZIP Engine', () => {
  it('evaluates SemVer comparisons and ranges accurately', () => {
    expect(compareSemVer('0.9.0', '0.8.9')).toBeGreaterThan(0);
    expect(compareSemVer('1.2.3', '1.2.3')).toBe(0);
    expect(compareSemVer('1.0.0', '2.0.0')).toBeLessThan(0);

    expect(satisfiesSemVer('0.9.0', '>=0.9.0')).toBe(true);
    expect(satisfiesSemVer('0.8.5', '>=0.9.0')).toBe(false);
    expect(satisfiesSemVer('1.4.2', '^1.2.0')).toBe(true);
    expect(satisfiesSemVer('2.0.0', '^1.2.0')).toBe(false);
    expect(satisfiesSemVer('1.2.9', '~1.2.3')).toBe(true);
    expect(satisfiesSemVer('1.3.0', '~1.2.3')).toBe(false);
    expect(satisfiesSemVer('1.5.0', '>=1.0.0 <2.0.0')).toBe(true);
    expect(satisfiesSemVer('2.0.0', '>=1.0.0 <2.0.0')).toBe(false);
  });

  it('validates plugin.json manifest and rejects invalid ids or versions', () => {
    const valid = makeManifest({ id: 'my-cool-mod', version: '1.2.3' });
    expect(valid.id).toBe('my-cool-mod');
    expect(() => validatePluginManifest({ id: 'INVALID ID!', version: '1.0.0' })).toThrow();
    expect(() => validatePluginManifest({ id: 'good-id', name: 'X', version: 'bad' })).toThrow();
  });

  it('packs and unpacks ZIP archives with DEFLATE + STORE + UTF-8 and verifies CRC-32', async () => {
    const bigJson = JSON.stringify({ title: 'Таверна Полуночи', items: Array(80).fill('золото') });
    const rawBin = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);

    const archive = await createZipArchive([
      { path: 'manifest.json', data: encodeUtf8(bigJson), compress: true },
      { path: 'ассеты/карта.bin', data: rawBin, compress: false },
    ]);

    const extracted = await readZipArchive(archive);
    expect(decodeUtf8(extracted.get('manifest.json')!)).toBe(bigJson);
    expect(Array.from(extracted.get('ассеты/карта.bin')!)).toEqual(Array.from(rawBin));

    // Corrupt a payload byte and verify CRC-32 mismatch is caught
    const corrupted = archive.slice();
    corrupted[45] = corrupted[45]! ^ 0xff;
    await expect(readZipArchive(corrupted)).rejects.toThrow();
  });
});

describe('Phase 8 — PluginManager, No-Restart Toggle, Fault Isolation & GameSystemPlugin', () => {
  it('installs, enables, hot-reloads, and disables a third-party module without restart and with 100% teardown', async () => {
    const i18n = new I18nManager('ru');
    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION, i18n });

    let disposedCount = 0;
    let hookFired = 0;
    let regionTriggered = 0;

    const testPluginV1: DelvePlugin = {
      manifest: makeManifest({ id: 'third-party-mod', version: '1.0.0' }),
      activate(ctx) {
        ctx.onHook('world:ready', () => {
          hookFired++;
        });
        ctx.registerCanvasLayer({ id: 'overlay-grid', label: 'Overlay', zIndex: 55 });
        ctx.registerToolbarTool({
          id: 'mod-tool',
          label: 'Инструмент v1',
          icon: 'star',
          onActivate: () => {},
        });
        ctx.registerSheetTab({ id: 'mod-tab', documentType: 'Actor', label: 'Заметки' });
        ctx.registerSidebarTab({ id: 'mod-sidebar', label: 'Плагин', icon: 'box' });
        ctx.registerChatCardAction({
          actionId: 'mod.apply',
          label: 'Применить',
          handler: () => {},
        });
        ctx.registerRegionBehavior({
          type: 'mod.trap',
          label: 'Ловушка',
          onEvent: () => {
            regionTriggered++;
          },
        });
        ctx.registerDiceTheme({
          id: 'mod-obsidian',
          label: 'Обсидиан',
          bodyColor: '#111111',
          labelColor: '#c9b07a',
          edgeColor: '#333333',
        });
        ctx.registerSetting({
          key: 'intensity',
          name: 'Интенсивность',
          scope: 'world',
          type: 'number',
          default: 3,
        });
        ctx.registerI18n('ru', { thirdParty: { hello: 'Привет от модуля!' } });
        ctx.onDispose(() => {
          disposedCount++;
        });
      },
    };

    const places = {
      type: 'set',
      choices: { loot: 'Loot', shop: 'Shop' },
      default: ['loot'],
    } as never;
    expect(coerceSettingValue(places, ['shop', 'moon', 'loot'])).toEqual(['loot', 'shop']);
    expect(coerceSettingValue(places, [])).toEqual([]);
    expect(coerceSettingValue(places, true)).toEqual(['loot']);

    pm.installPlugin(testPluginV1, 'catalog');
    expect(pm.getPlugin('third-party-mod')?.active).toBe(false);

    // Enable without restart
    const enabled = await pm.enablePlugin('third-party-mod', 'world_1');
    expect(enabled).toBe(true);
    expect(pm.getPlugin('third-party-mod')?.active).toBe(true);
    expect(pm.registry.getCanvasLayers()).toHaveLength(1);
    expect(pm.registry.getToolbarTools()).toHaveLength(1);
    expect(pm.registry.getToolbarTools()[0]?.label).toBe('Инструмент v1');
    expect(pm.registry.getSheetTabs('Actor')).toHaveLength(1);
    expect(pm.registry.getSidebarTabs()).toHaveLength(1);
    expect(pm.registry.getChatCardActions()).toHaveLength(1);
    expect(pm.registry.getRegionBehaviors()).toHaveLength(1);
    expect(pm.registry.getDiceThemes()).toHaveLength(1);
    expect(pm.registry.getSetting<number>('third-party-mod', 'intensity')).toBe(3);
    expect(i18n.t('thirdParty.hello')).toBe('Привет от модуля!');

    await pm.registry.emitHook('world:ready', { worldId: 'world_1' });
    expect(hookFired).toBe(1);

    const ranBehavior = await pm.registry.invokeRegionBehavior('mod.trap', {
      event: 'tokenEnter',
      regionId: 'r1',
      tokenId: 't1',
      config: {},
    });
    expect(ranBehavior).toBe(true);
    expect(regionTriggered).toBe(1);

    // Hot-reload v1 -> v2 live
    const testPluginV2: DelvePlugin = {
      manifest: makeManifest({ id: 'third-party-mod', version: '2.0.0' }),
      activate(ctx) {
        ctx.registerToolbarTool({
          id: 'mod-tool',
          label: 'Инструмент v2',
          icon: 'zap',
          onActivate: () => {},
        });
      },
    };
    await pm.hotReloadPlugin('third-party-mod', testPluginV2);
    expect(disposedCount).toBe(1);
    expect(pm.getPlugin('third-party-mod')?.manifest.version).toBe('2.0.0');
    expect(pm.registry.getToolbarTools()[0]?.label).toBe('Инструмент v2');
    expect(pm.registry.getCanvasLayers()).toHaveLength(0);

    // Disable without restart — verifies 100% leak-free cleanup
    await pm.disablePlugin('third-party-mod', 'world_1');
    expect(pm.getPlugin('third-party-mod')?.active).toBe(false);
    expect(pm.registry.getToolbarTools()).toHaveLength(0);
    expect(pm.registry.listSettings('third-party-mod')).toHaveLength(0);
    expect(pm.getWorldEnabledPluginIds('world_1')).toEqual([]);
  });

  it('installs plugins from ZIP archive, manifest URL, and Delve Catalog', async () => {
    const i18n = new I18nManager('ru');
    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          id: 'remote-url-mod',
          name: 'Remote URL Module',
          version: '1.1.0',
          kind: 'module',
          minCoreVersion: '0.9.0',
          permissions: ['ui'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;

    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION, i18n, fetchImpl: mockFetch });

    // 1. Install from local ZIP with bundled ru.json
    const zipBytes = await createZipArchive([
      {
        path: 'plugin.json',
        data: encodeUtf8(
          JSON.stringify({
            id: 'zip-pack-mod',
            name: 'ZIP Pack Module',
            version: '1.0.0',
            kind: 'module',
            minCoreVersion: '0.9.0',
            languages: [{ lang: 'ru', name: 'Русский', path: 'lang/ru.json' }],
          }),
        ),
      },
      {
        path: 'lang/ru.json',
        data: encodeUtf8(JSON.stringify({ zipModTitle: 'Установлено из ZIP' })),
      },
    ]);
    const zipRec = await pm.installFromZip(zipBytes);
    expect(zipRec.source).toBe('local-zip');
    await pm.enablePlugin('zip-pack-mod');
    expect(i18n.t('zipModTitle')).toBe('Установлено из ZIP');

    // 2. Install from URL
    const urlRec = await pm.installFromUrl('https://example.org/mod/plugin.json');
    expect(urlRec.source).toBe('url');
    expect(urlRec.manifest.id).toBe('remote-url-mod');

    // 3. Install from Delve Catalog
    const catalog: PluginCatalogEntry[] = [
      {
        id: 'catalog-mod',
        name: 'Catalog Mod',
        version: '0.5.0',
        kind: 'module',
        description: 'From Delve catalog',
        manifestUrl: 'https://catalog.delve/catalog-mod/plugin.json',
        factory: () => ({
          manifest: makeManifest({ id: 'catalog-mod', version: '0.5.0' }),
          activate() {},
        }),
      },
    ];
    const catRec = await pm.installFromCatalog(catalog, 'catalog-mod');
    expect(catRec.source).toBe('catalog');
    expect(pm.listPlugins()).toHaveLength(3);
  });

  it('tells about a document that cannot be prepared once, however often it is drawn', () => {
    const registry = new ExtensionRegistry();
    registry.registerDataPipeline('sys', {
      prepareItemData: (item) => {
        throw new Error(`bad ${item.name}`);
      },
    });
    const told: string[] = [];
    registry.onError((err) => told.push(err.message));
    const [a, b] = ['a', 'b'].map((name) => createDocument('Item', { name, type: 'weapon' }));
    for (const item of [a!, a!, b!, a!]) expect(registry.runPrepareItemData(item)).toBe(item);
    expect(told).toEqual(['bad a', 'bad b']);
    expect(registry.getErrors()).toHaveLength(2);
    for (let i = 0; i < 2; i++) registry.recordError('sys', 'hook', new Error('bad hook'));
    expect(told).toHaveLength(4);
  });

  it('enforces dependencies, conflicts, minCoreVersion, permissions, and fault isolation', async () => {
    const pm = new PluginManager({ coreVersion: '0.9.0' });

    const baseLib: DelvePlugin = {
      manifest: makeManifest({ id: 'lib-core', version: '1.2.0' }),
      activate() {},
    };
    const consumer: DelvePlugin = {
      manifest: makeManifest({
        id: 'mod-consumer',
        version: '1.0.0',
        dependencies: { 'lib-core': '^1.0.0' },
        conflicts: ['mod-rival'],
      }),
      activate() {},
    };
    const rival: DelvePlugin = {
      manifest: makeManifest({ id: 'mod-rival', version: '1.0.0' }),
      activate() {},
    };
    const futureMod: DelvePlugin = {
      manifest: makeManifest({ id: 'mod-future', minCoreVersion: '2.0.0' }),
      activate() {},
    };
    const noPermMod: DelvePlugin = {
      manifest: makeManifest({ id: 'mod-noperm', permissions: [] }),
      activate(ctx) {
        ctx.registerCanvasLayer({ id: 'illegal', label: 'Illegal', zIndex: 1 });
      },
    };
    const crashyHookMod: DelvePlugin = {
      manifest: makeManifest({ id: 'mod-crashy' }),
      activate(ctx) {
        ctx.onHook('combat:roundStart', () => {
          throw new Error('Boom in plugin hook!');
        });
      },
    };
    let healthyHookRan = false;
    const healthyHookMod: DelvePlugin = {
      manifest: makeManifest({ id: 'mod-healthy' }),
      activate(ctx) {
        ctx.onHook('combat:roundStart', () => {
          healthyHookRan = true;
        });
      },
    };

    pm.installPlugin(baseLib);
    pm.installPlugin(consumer);
    pm.installPlugin(rival);
    pm.installPlugin(futureMod);
    pm.installPlugin(noPermMod);
    pm.installPlugin(crashyHookMod);
    pm.installPlugin(healthyHookMod);

    // Dependency auto-activation
    await pm.enablePlugin('mod-consumer');
    expect(pm.getPlugin('lib-core')?.active).toBe(true);
    expect(pm.getPlugin('mod-consumer')?.active).toBe(true);

    // Bidirectional conflict rejection
    await expect(pm.enablePlugin('mod-rival')).rejects.toThrow(/конфликт/i);

    // minCoreVersion rejection
    await expect(pm.enablePlugin('mod-future')).rejects.toThrow(/версия ядра/i);

    // Permission violation caught & isolated cleanly (does not throw out of enablePlugin)
    const noPermOk = await pm.enablePlugin('mod-noperm');
    expect(noPermOk).toBe(false);
    expect(pm.getPlugin('mod-noperm')?.active).toBe(false);
    expect(pm.getPlugin('mod-noperm')?.lastError?.message).toMatch(/lacks required permission/i);

    // Fault isolation during runtime hook execution: healthy plugin still runs!
    await pm.enablePlugin('mod-crashy');
    await pm.enablePlugin('mod-healthy');
    await pm.registry.emitHook('combat:roundStart', { combatId: 'c1', round: 1 });
    expect(healthyHookRan).toBe(true);
    expect(pm.getPlugin('mod-crashy')?.lastError?.phase).toBe('hook');
  });

  it('registers and tears down a complete GameSystemPlugin cleanly', async () => {
    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION });

    const miniSystem: GameSystemPlugin = {
      manifest: {
        ...makeManifest({
          id: 'mini-d20-system',
          name: 'Mini D20 System',
          kind: 'system',
          permissions: ['documents', 'ui', 'canvas'],
        }),
        kind: 'system',
      },
      activate(ctx) {
        ctx.defineActorType({
          type: 'hero',
          label: 'Герой',
          schema: s.object({ hpMax: s.number().default(20), level: s.number().default(1) }),
        });
        ctx.defineItemType({
          type: 'weapon',
          label: 'Оружие',
          schema: s.object({ damage: s.string().default('1d8') }),
        });
        ctx.registerDataPipeline({
          prepareActorData(actor) {
            const level = Number(actor.system.level ?? 1);
            return {
              ...actor,
              system: { ...actor.system, ac: 10 + level },
            };
          },
        });
        ctx.registerSheet({
          id: 'hero-sheet',
          documentType: 'Actor',
          types: ['hero'],
          label: 'Лист героя',
          isDefault: true,
        });
        ctx.registerActorPanel({
          id: 'hero-attack',
          component: {},
          title: (actor, arg) => (arg === 'sword' ? `${actor.name}: меч` : null),
        });
        ctx.registerHudProvider({
          id: 'hero-hud',
          getActionsForToken: (token) => [
            {
              id: 'strike',
              label: `Удар (${token.name})`,
              category: 'strike',
              cost: '1',
              onTrigger: () => {},
            },
          ],
        });
        ctx.registerGridRules({
          style: 'solidLines',
          diagonals: '5-10-5',
          defaultDistance: 5,
          defaultUnits: 'фт',
        });
        ctx.registerCombatHooks({
          initiativeRoll: () => ({ label: 'Initiative', formula: '1d20+4' }),
        });
        ctx.registerCompendiumPack({
          pack: createDocument('CompendiumPack', {
            label: 'Mini Bestiary',
            documentType: 'Actor',
            system: 'mini-d20-system',
          }),
          entries: [
            {
              id: 'm1',
              documentType: 'Actor',
              name: 'Слизь',
              source: 'compendium',
              system: 'mini-d20-system',
            },
          ],
        });
        ctx.registerWorldSettings([
          {
            key: 'variantRule',
            name: 'Вариантное правило',
            scope: 'world',
            type: 'boolean',
            default: true,
          },
        ]);
      },
    };

    pm.installPlugin(miniSystem);
    await pm.enablePlugin('mini-d20-system');

    expect(pm.registry.getActorTypes().map((a) => a.type)).toEqual(['hero']);
    expect(pm.registry.getItemTypes().map((i) => i.type)).toEqual(['weapon']);
    expect(pm.registry.getSheets('Actor')).toHaveLength(1);
    expect(pm.registry.getGridRules()?.diagonals).toBe('5-10-5');
    const hero = createDocument('Actor', { name: 'Hero', type: 'hero' });
    expect(pm.registry.getActorPanel('hero-attack')?.title(hero, 'sword', 'ru')).toBe('Hero: меч');
    expect(pm.registry.getActorPanel('gone')).toBeNull();
    expect(pm.registry.getCombatHooks()?.initiativeRoll?.(hero, 'en')?.formula).toBe('1d20+4');
    expect(pm.registry.getCompendiumPacks()).toHaveLength(1);
    expect(pm.registry.getSetting<boolean>('mini-d20-system', 'variantRule')).toBe(true);

    const prepared = pm.registry.runPrepareActorData(
      createDocument('Actor', { name: 'Ария', type: 'hero', system: { level: 5 } }),
    );
    expect(prepared.system.ac).toBe(15);

    const actions = pm.registry.collectHudActions(createDocument('Token', { name: 'Ария' }), null);
    expect(actions).toHaveLength(1);
    expect(actions[0]?.label).toBe('Удар (Ария)');

    // Disabling system cleans up every game-system registration
    await pm.disablePlugin('mini-d20-system');
    expect(pm.registry.getActorTypes()).toHaveLength(0);
    expect(pm.registry.getItemTypes()).toHaveLength(0);
    expect(pm.registry.getGridRules()).toBeNull();
    expect(pm.registry.getCombatHooks()).toBeNull();
    expect(pm.registry.collectHudActions(createDocument('Token', { name: 'Ария' }), null)).toEqual(
      [],
    );
  });
});

describe('Phase 8 — Universal VTT (.dd2vtt / .uvtt) 1-Click Scene Importer', () => {
  it('normalizes Dungeondraft AARRGGBB, RRGGBBAA, and standard hex colors', () => {
    expect(normalizeUvttColor('ffffb050')).toBe('#ffb050');
    expect(normalizeUvttColor('e5a040ff')).toBe('#e5a040');
    expect(normalizeUvttColor('#AABBCC')).toBe('#aabbcc');
    expect(normalizeUvttColor('#abc')).toBe('#aabbcc');
    expect(normalizeUvttColor('')).toBeNull();
  });

  it('imports a full .dd2vtt dungeon with walls, terrain, doors, lights, darkness & PNG asset in < 3s', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();

    const payload = createSampleUvttPayload();
    const result = await importUvttScene(JSON.stringify(payload), {
      name: 'Крипта Древних',
      storage,
      animateLights: true,
    });

    // Phase 8 readiness criterion: import completes well under 3 seconds
    expect(result.stats.durationMs).toBeLessThan(3000 * PERF_SLACK);
    expect(result.scene.name).toBe('Крипта Древних');
    expect(result.scene.grid.size).toBe(70);
    expect(result.scene.width).toBe(20 * 70);
    expect(result.scene.height).toBe(14 * 70);

    // Walls (perimeter + rooms), object walls (2x4=8), portals (2 doors)
    expect(result.stats.wallCount).toBe(8);
    expect(result.stats.objectWallCount).toBe(8);
    expect(result.stats.portalCount).toBe(2);
    expect(result.scene.walls).toHaveLength(18);

    const doors = result.scene.walls.filter((w) => w.door === 'door');
    expect(doors).toHaveLength(2);
    expect(doors.map((d) => d.ds).sort()).toEqual(['closed', 'open']);

    const limitedWalls = result.scene.walls.filter((w) => w.sight === 'limited');
    expect(limitedWalls).toHaveLength(8);

    // Lights & ambient darkness
    expect(result.stats.lightCount).toBe(3);
    expect(result.scene.lights[0]?.config.color).toBe('#ffb050');
    expect(result.scene.lights[0]?.config.dim).toBe(25);
    expect(result.scene.lights[0]?.config.bright).toBe(12.5);
    expect(result.scene.lights[0]?.config.animation.type).toBe('flame');
    expect(result.scene.darkness).toBeGreaterThan(0.75);

    // Embedded PNG decoded and persisted into StorageAdapter with matching SHA-256
    expect(result.imageAsset).not.toBeNull();
    expect(result.imageAsset?.mimeType).toBe('image/png');
    expect(result.scene.background.assetHash).toBe(result.imageAsset?.hash);
    const storedAsset = await storage.getAsset(result.imageAsset!.hash);
    expect(storedAsset).not.toBeNull();
    expect(await sha256Hex(storedAsset!.data)).toBe(result.imageAsset!.hash);
  });
});

describe('Phase 8 — Foundry VTT JSON Importer (v10–v13)', () => {
  it('converts legacy Foundry entity links and extracts <section class="secret"> blocks', () => {
    const html =
      '<p>См. @Compendium[pf2e.spells.fireball]{Огненный шар} и @Actor[act123]{Гоблин}.</p>' +
      '<section class="secret"><p>Секрет мастера: @JournalEntry[j9]{Ловушка}</p></section>';

    expect(convertFoundryLinks(html)).toContain(
      '@UUID[Compendium.pf2e.spells.fireball]{Огненный шар}',
    );
    expect(convertFoundryLinks(html)).toContain('@UUID[Actor.act123]{Гоблин}');

    const split = extractFoundrySecrets(html);
    expect(split.publicHtml).not.toContain('Секрет мастера');
    expect(split.secretHtml).toContain('@UUID[JournalEntry.j9]{Ловушка}');
  });

  it('imports tiles of every Foundry generation and the look of drawings', () => {
    const at = { x: 0, y: 0, width: 100, height: 100 };
    const tilesOf = (tiles: object[], coreVersion: string) =>
      importFoundryScene({ name: 'Двор', tiles, _stats: { coreVersion } }).scene.tiles;

    const [flagged, video] = tilesOf(
      [
        { ...at, overhead: true, roof: true, occlusion: { mode: 1 } },
        {
          ...at,
          texture: { src: 'fire.webm', scaleX: -1, alphaThreshold: 0.5 },
          occlusion: { mode: 4 },
          video: { loop: false, autoplay: false, volume: 0.3 },
        },
      ],
      '11.315',
    );
    expect(flagged).toMatchObject({ elevation: 20, restrictions: { light: true, weather: true } });
    expect(video).toMatchObject({
      elevation: 0,
      texture: { scaleX: -1, alphaThreshold: 0.5 },
      occlusion: { mode: 'vision' },
      video: { loop: false, autoplay: false, volume: 0.3, playback: null },
    });
    const bits = tilesOf(
      [
        { ...at, occlusion: { mode: 4 } },
        { ...at, occlusion: { mode: 8 } },
      ],
      '14.1',
    );
    expect(bits.map(({ occlusion }) => occlusion.mode)).toEqual(['radial', 'vision']);

    const { scene } = importFoundryScene({
      name: 'Двор',
      _stats: { coreVersion: '12.331' },
      drawings: [
        {
          ...at,
          shape: { type: 'p', width: 10, height: 10, points: [0, 0, 10, 10, 0, 10] },
          bezierFactor: 0.5,
          fillType: 2,
          texture: 'tiles/brick.webp',
          fontFamily: 'Signika',
          textAlpha: 0.4,
          sort: 7,
          interface: true,
        },
      ],
    });
    expect(scene.drawings[0]).toMatchObject({
      bezierFactor: 1,
      fillType: 'pattern',
      texture: 'tiles/brick.webp',
      fontFamily: 'Signika',
      textAlpha: 0.4,
      sort: 7,
      interface: true,
    });
  });

  it('imports a Foundry v12/v13 Scene with wall-height, negative light, overhead tile, and Region', () => {
    const { scene, warnings } = importFoundryScene({
      _id: 'fvtt_scene_01',
      name: 'Тёмный Замок',
      width: 2400,
      height: 1800,
      grid: { type: 2, size: 100, distance: 5, units: 'ft', color: '#c9b07a', alpha: 0.3 },
      background: { src: 'worlds/dark/castle.webp' },
      environment: {
        darknessLevel: 0.65,
        darknessLock: true,
        globalLight: { enabled: false, bright: true, darkness: { min: 0, max: 0.5 } },
        dark: { hue: 0.5, intensity: 0.2, luminosity: -0.4 },
      },
      fog: {
        exploration: true,
        overlay: 'https://example.com/fog.webp',
        colors: { explored: '#112233' },
      },
      walls: [
        {
          _id: 'w1',
          c: [100, 100, 500, 100],
          move: 20,
          sight: 20,
          light: 20,
          sound: 20,
          door: 1,
          ds: 2,
          doorSound: 'jail',
          animation: { type: 'slide', texture: 'gate.webp', duration: 600, direction: -1 },
          flags: { 'wall-height': { bottom: 0, top: 15 } },
        },
      ],
      lights: [
        {
          _id: 'l1',
          x: 300,
          y: 300,
          config: { dim: 30, bright: 15, negative: true, priority: 4, color: '#221133' },
        },
      ],
      tiles: [
        {
          _id: 't1',
          x: 200,
          y: 200,
          width: 400,
          height: 400,
          elevation: 15,
          overhead: true,
          occlusion: { mode: 2, alpha: 0.1 },
          texture: { src: 'roof.webp' },
        },
      ],
      regions: [
        {
          _id: 'r1',
          name: 'Телепорт на башню',
          color: '#c9b07a',
          visibility: 1,
          shapes: [{ type: 'rectangle', x: 100, y: 100, width: 200, height: 200 }],
          behaviors: [
            {
              name: 'Перенос',
              type: 'teleportToken',
              system: { destination: 'Scene.s2.Region.r2', choice: true },
            },
          ],
        },
      ],
      notes: [
        { _id: 'n1', x: 250, y: 250, text: 'Вход', entryId: 'j1' },
        {
          _id: 'n2',
          texture: { src: 'icons/svg/castle.svg', tint: '#ff0000' },
          iconSize: 20,
          fontFamily: 'Signika',
          fontSize: 48,
          textAnchor: 4,
          global: true,
        },
        { _id: 'n3', texture: { src: 'worlds/mine/pin.webp' } },
      ],
      sounds: [
        {
          _id: 's1',
          path: 'rain.ogg',
          radius: 30,
          walls: false,
          effects: { base: {}, muffled: { type: 'lowpass', intensity: 7 } },
        },
      ],
    });

    expect(scene.id).toBe('fvtt_scene_01');
    expect(scene.grid.type).toBe('hex-odd-r');
    expect(scene).toMatchObject({
      darkness: 0.65,
      darknessLock: true,
      globalLight: { enabled: false, bright: true, darknessMax: 0.5 },
      environment: { cycle: true, dark: { hue: 180, intensity: 0.2, luminosity: -0.4 } },
      fogOverlay: 'https://example.com/fog.webp',
      fogColors: { unexplored: null, explored: '#112233' },
    });
    expect(scene.walls[0]?.door).toBe('door');
    expect(scene.walls[0]?.ds).toBe('locked');
    expect(scene.walls[0]?.doorSound).toBe('jail');
    expect(scene.walls[0]?.animation).toEqual({
      type: 'slide',
      texture: 'gate.webp',
      flip: false,
      double: false,
      direction: -1,
      durationMs: 600,
      strength: 1,
    });
    expect(scene.walls[0]?.elevation).toEqual({ bottom: 0, top: 15 });
    expect(scene.lights[0]?.config.negative).toBe(true);
    expect(scene.lights[0]?.config.darknessRank).toBe(4);
    expect(scene.tiles[0]).toMatchObject({
      elevation: 15,
      restrictions: { light: true, weather: true },
      occlusion: { mode: 'fade', alpha: 0.1 },
    });
    expect(scene.regions[0]?.behaviors[0]?.type).toBe('teleport');
    expect(scene.notes).toMatchObject([
      { text: 'Вход', icon: 'book', textAnchor: 'bottom', fontSize: 32, global: false },
      {
        icon: 'castle',
        iconTint: '#ff0000',
        iconSize: 32,
        fontFamily: '',
        fontSize: 48,
        textAnchor: 'right',
        global: true,
      },
      { icon: 'worlds/mine/pin.webp' },
    ]);
    expect(scene.sounds[0]).toMatchObject({
      path: 'rain.ogg',
      walls: false,
      effects: {
        base: { type: 'none', intensity: 5 },
        muffled: { type: 'lowpass', intensity: 7 },
      },
    });
    expect(warnings).toHaveLength(1); // local Foundry background path notice
  });

  it('imports Foundry Actor, Journal (multi-page + v9 legacy), RollTable, Playlist, and NDJSON Compendium', () => {
    const actor = importFoundryActor({
      _id: 'fvtt_act_1',
      name: 'Рыцарь Элиан',
      type: 'character',
      prototypeToken: { name: 'Элиан', disposition: 1, actorLink: true, width: 1, height: 1 },
      items: [
        {
          _id: 'fvtt_itm_1',
          name: 'Длинный меч',
          type: 'weapon',
          system: { description: { value: 'См. @Item[rune1]{Руна}' } },
        },
      ],
    });
    expect(actor.name).toBe('Рыцарь Элиан');
    expect(actor.prototypeToken.disposition).toBe('friendly');
    expect(actor.items).toHaveLength(1);
    expect((actor.items[0]?.system.description as { value: string }).value).toBe(
      'См. @UUID[Item.rune1]{Руна}',
    );

    const journal = importFoundryJournal({
      _id: 'fvtt_j_1',
      name: 'Заметки о склепе',
      pages: [
        {
          name: 'Глава 1',
          type: 'text',
          text: {
            content: '<p>Зал @Actor[a1]{Страж}</p><section class="secret">Тайная дверь</section>',
          },
        },
        { name: 'Карта', type: 'image', src: 'map.webp', image: { caption: 'План' } },
      ],
    });
    expect(journal.pages).toHaveLength(2);
    expect(journal.pages[0]?.type).toBe('text');
    if (journal.pages[0]?.type === 'text') {
      expect(journal.pages[0].content).toContain('@UUID[Actor.a1]{Страж}');
      expect(journal.pages[0].content).not.toContain('Тайная дверь');
      expect(journal.pages[0].secretHtml).toContain('Тайная дверь');
    }

    const legacyJournal = importFoundryJournal({
      name: 'Старый журнал v9',
      content: '<p>Текст</p><section class="secret">Секрет v9</section>',
    });
    expect(legacyJournal.pages).toHaveLength(1);

    const table = importFoundryRollTable({
      name: 'Случайные встречи',
      formula: '1d6',
      results: [
        { type: 0, text: 'Волки', range: [1, 3], weight: 1 },
        { type: 2, text: 'Дракон', range: [4, 6], documentCollection: 'pf2e.bestiary' },
      ],
    });
    expect(table.results).toHaveLength(2);
    expect(table.results[1]?.type).toBe('compendium');

    const playlist = importFoundryPlaylist({
      name: 'Бой',
      channel: 'music',
      mode: 1,
      sounds: [{ name: 'Барабаны', path: 'drums.ogg', volume: 0.7 }],
    });
    expect(playlist.mode).toBe('shuffle');
    expect(playlist.sounds).toHaveLength(1);

    const ndjson = [
      JSON.stringify({
        _id: 'sp1',
        name: 'Огненный шар',
        type: 'spell',
        system: {
          level: { value: 3 },
          traits: { value: ['fire', 'concentrate'], rarity: 'common' },
        },
      }),
      JSON.stringify({
        _id: 'sp2',
        name: 'Щит',
        type: 'spell',
        system: { level: { value: 1 }, traits: { value: ['force'], rarity: 'common' } },
      }),
    ].join('\n');

    const comp = importFoundryCompendium(ndjson, {
      label: 'Заклинания',
      documentType: 'Item',
      system: 'pf2e',
    });
    expect(comp.pack.entryCount).toBe(2);
    expect(comp.entries).toHaveLength(2);

    const search = new GlobalSearchIndex();
    search.registerPack(comp.pack);
    search.upsertBatch(comp.entries);
    expect(search.search('Огненный').map((h) => h.entry.id)).toEqual(['sp1']);

    // Auto-detect single JSON file
    expect(autoImportFoundryJson({ name: 'Стол', formula: '1d4', results: [] }).documentType).toBe(
      'RollTable',
    );
  });
});

describe('Phase 8 — Portable World Backup & Restore (.delveworld.zip)', () => {
  it('exports an entire world with binary assets to .delveworld.zip and restores it identically', async () => {
    const srcStorage = new MemoryStorageAdapter();
    await srcStorage.open();
    const worldId = 'world_portable_test';

    const world = createDocument(
      'World',
      { title: 'Хроники Рассвета', slug: 'chronicles-of-dawn' },
      { id: worldId },
    );
    const uvtt = await importUvttScene(createSampleUvttPayload(), {
      name: 'Подземелье Рассвета',
      storage: srcStorage,
    });
    const journal = createDocument('JournalEntry', {
      name: 'Дневник кампании',
      pages: [
        createDocument('JournalPage', { type: 'text', name: 'Введение', content: '<p>Старт</p>' }),
      ],
    });
    const extraAudio = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 10, 20, 30, 40]);
    const audioMeta = await srcStorage.putAsset(extraAudio, {
      mimeType: 'audio/ogg',
      filename: 'tavern.ogg',
    });

    await srcStorage.putDocument(worldId, 'World', world);
    await srcStorage.putDocument(worldId, 'Scene', uvtt.scene);
    await srcStorage.putDocument(worldId, 'JournalEntry', journal);

    const exported = await exportWorldBackupZip(srcStorage, worldId, {
      coreVersion: SDK_PACKAGE_VERSION,
    });
    expect(exported.filename).toBe('chronicles-of-dawn.delveworld.zip');
    expect(exported.manifest.documentCount).toBe(3);
    expect(exported.manifest.assetCount).toBe(2);

    // Restore into a completely fresh storage adapter
    const dstStorage = new MemoryStorageAdapter();
    await dstStorage.open();

    const restored = await importWorldBackupZip(dstStorage, exported.bytes, { overwrite: true });
    expect(restored.worldId).toBe(worldId);
    expect(restored.documentsImported).toBe(3);
    expect(restored.assetsImported).toBe(2);

    const restoredScene = await dstStorage.getDocument(worldId, 'Scene', uvtt.scene.id);
    expect(restoredScene?.name).toBe('Подземелье Рассвета');
    expect(restoredScene?.walls).toHaveLength(18);

    const restoredAudio = await dstStorage.getAsset(audioMeta.hash);
    expect(restoredAudio).not.toBeNull();
    expect(Array.from(restoredAudio!.data)).toEqual(Array.from(extraAudio));

    // Also test onlyReferencedAssets filter (should exclude unreferenced audioMeta)
    const trimmedExport = await exportWorldBackupZip(srcStorage, worldId, {
      onlyReferencedAssets: true,
    });
    expect(trimmedExport.manifest.assetCount).toBe(1);
  });

  it('switches the scripts of regions off in an archive, and leaves their other behaviours on', async () => {
    const [from, to] = [new MemoryStorageAdapter(), new MemoryStorageAdapter()];
    await Promise.all([from.open(), to.open()]);
    const worldId = 'world_scripts';
    const on = { name: '', disabled: false };
    const scene = createDocument('Scene', {
      name: 'Trap',
      regions: [
        createDocument('Region', {
          name: 'Pit',
          behaviors: [
            { ...on, id: 's', type: 'executeScript', source: "api.notify('hi')", trusted: true },
            { ...on, id: 'p', type: 'pauseGame', once: true },
          ],
        }),
      ],
    });
    await from.putDocument(
      worldId,
      'World',
      createDocument('World', { title: 'W' }, { id: worldId }),
    );
    await from.putDocument(worldId, 'Scene', scene);
    const { bytes } = await exportWorldBackupZip(from, worldId, {
      coreVersion: SDK_PACKAGE_VERSION,
    });
    await importWorldBackupZip(to, bytes, { overwrite: true });

    const restored = await to.getDocument(worldId, 'Scene', scene.id);
    expect(restored?.regions[0]?.behaviors).toMatchObject([
      { id: 's', disabled: true, trusted: false, source: "api.notify('hi')" },
      { id: 'p', disabled: false },
    ]);
  });
});

describe('Phase 20 — settings: change events, coercion and teardown', () => {
  it('tells plugins and the host about changes, coerces values and stops after disable', async () => {
    const pm = new PluginManager({ coreVersion: SDK_PACKAGE_VERSION });
    const seen: Array<[unknown, unknown]> = [];
    const plugin: DelvePlugin = {
      manifest: makeManifest({ id: 'settings-mod' }),
      activate(ctx) {
        ctx.registerSetting({
          key: 'mode',
          name: 'settings-mod.mode',
          scope: 'world',
          type: 'select',
          default: 'calm',
          choices: { calm: 'Calm', wild: 'Wild' },
        });
        ctx.registerSetting({
          key: 'count',
          name: 'Count',
          scope: 'world',
          type: 'number',
          default: 2,
          range: { min: 0, max: 5 },
        });
        ctx.onSettingChange<string>('mode', (value, previous) => seen.push([value, previous]));
      },
    };
    pm.installPlugin(plugin, 'catalog');
    // A value restored before the plugin registers (world storage) wins over the default.
    pm.registry.setSetting('settings-mod', 'count', 4);
    await pm.enablePlugin('settings-mod', 'world_1');
    expect(pm.registry.getSetting('settings-mod', 'count')).toBe(4);

    const changes: string[] = [];
    const off = pm.registry.onSettingChange((c) =>
      changes.push(`${c.pluginId}.${c.key}:${String(c.value)}`),
    );
    pm.registry.setSetting('settings-mod', 'mode', 'wild');
    pm.registry.setSetting('settings-mod', 'mode', 'wild'); // same value: no event
    pm.registry.setSetting('settings-mod', 'mode', 'chaos'); // not a choice: default
    pm.registry.setSetting('settings-mod', 'count', 99);
    pm.registry.setSetting('settings-mod', 'count', 'NaN');
    expect(seen).toEqual([
      ['wild', 'calm'],
      ['calm', 'wild'],
    ]);
    expect(changes).toEqual([
      'settings-mod.mode:wild',
      'settings-mod.mode:calm',
      'settings-mod.count:5',
      'settings-mod.count:2',
    ]);

    pm.registry.resetSettingValues(['world']);
    expect(pm.registry.getSetting('settings-mod', 'count')).toBe(2);

    await pm.disablePlugin('settings-mod', 'world_1');
    pm.registry.setSetting('settings-mod', 'mode', 'wild');
    expect(seen).toHaveLength(2);
    off();
  });
});
