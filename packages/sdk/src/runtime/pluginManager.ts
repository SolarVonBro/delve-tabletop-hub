import type { I18nManager } from '@delve/shared';
import { decodeUtf8, readZipArchive } from '../archive/index.js';
import {
  compareSemVer,
  satisfiesSemVer,
  validatePluginManifest,
  type AnyDelvePlugin,
  type DelvePluginManifest,
  type DelvePluginPermission,
  type Disposable,
  type GameSystemContext,
  type GameSystemPlugin,
  type PluginContext,
} from '../contracts/index.js';
import { ExtensionRegistry, type PluginErrorRecord } from './extensionRegistry.js';

export type PluginInstallSource = 'builtin' | 'local-zip' | 'url' | 'catalog';

export interface InstalledPluginRecord {
  manifest: DelvePluginManifest;
  plugin: AnyDelvePlugin;
  source: PluginInstallSource;
  sourceUrl?: string;
  active: boolean;
  installedAt: number;
  lastError: PluginErrorRecord | null;
}

export interface PluginCatalogEntry {
  id: string;
  name: string;
  version: string;
  kind: DelvePluginManifest['kind'];
  description: string;
  manifestUrl: string;
  /** Optional inline factory for offline/built-in catalog modules. */
  factory?: () => AnyDelvePlugin;
}

export interface PluginManagerOptions {
  coreVersion: string;
  i18n?: I18nManager;
  fetchImpl?: typeof fetch;
}

export interface DependencyCheckResult {
  ok: boolean;
  errors: string[];
}

/**
 * Full Module & Game-System Lifecycle Host:
 * - Install from built-in / ZIP archive / GitHub or manifest URL / Delve Catalog.
 * - Enable & disable per-world WITHOUT restarting the application.
 * - Validates `minCoreVersion`, SemVer `dependencies`, and `conflicts`.
 * - Scoped `PluginContext` guarantees 100% leak-free cleanup on disable or hot-reload.
 * - Isolates plugin errors so a faulty module never crashes the VTT session.
 */
export class PluginManager {
  public readonly coreVersion: string;
  public readonly registry: ExtensionRegistry;
  private readonly fetchImpl: typeof fetch;

  private readonly installed = new Map<string, InstalledPluginRecord>();
  private readonly disposablesByPlugin = new Map<string, Disposable[]>();
  private readonly enabledByWorld = new Map<string, Set<string>>();
  private readonly changeListeners = new Set<() => void>();

  constructor(options: PluginManagerOptions) {
    this.coreVersion = options.coreVersion;
    this.registry = new ExtensionRegistry({ i18n: options.i18n });
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;

    this.registry.onError((err) => {
      const rec = this.installed.get(err.pluginId);
      if (rec) {
        rec.lastError = err;
        this.emitChange();
      }
    });
  }

  onChange(handler: () => void): Disposable {
    this.changeListeners.add(handler);
    return () => this.changeListeners.delete(handler);
  }

  installPlugin(
    plugin: AnyDelvePlugin,
    source: PluginInstallSource = 'builtin',
    sourceUrl?: string,
  ): InstalledPluginRecord {
    const manifest = validatePluginManifest(plugin.manifest);
    const rec: InstalledPluginRecord = {
      manifest,
      plugin,
      source,
      sourceUrl,
      active: false,
      installedAt: Date.now(),
      lastError: null,
    };
    this.installed.set(manifest.id, rec);
    this.emitChange();
    return { ...rec };
  }

  /**
   * Installs a module or system from a local `.zip` archive containing `plugin.json`.
   */
  async installFromZip(
    zipBytes: Uint8Array,
    entryLoader?: (files: Map<string, Uint8Array>, manifest: DelvePluginManifest) => AnyDelvePlugin,
  ): Promise<InstalledPluginRecord> {
    const files = await readZipArchive(zipBytes);
    const manifestBytes =
      files.get('plugin.json') ??
      Array.from(files.entries()).find(([p]) => p.endsWith('/plugin.json'))?.[1];

    if (!manifestBytes) {
      throw new Error('Plugin ZIP archive does not contain a plugin.json manifest.');
    }

    const rawManifest = JSON.parse(decodeUtf8(manifestBytes)) as unknown;
    const manifest = validatePluginManifest(rawManifest);

    // Load bundled i18n JSON files if declared in manifest
    const loadedLanguages: Array<{ lang: string; bundle: Record<string, string> }> = [];
    for (const langEntry of manifest.languages) {
      const cleanPath = langEntry.path.replace(/^\.\//, '');
      const bytes =
        files.get(cleanPath) ??
        Array.from(files.entries()).find(([p]) => p.endsWith(`/${cleanPath}`))?.[1];
      if (bytes) {
        loadedLanguages.push({
          lang: langEntry.lang,
          bundle: JSON.parse(decodeUtf8(bytes)) as Record<string, string>,
        });
      }
    }

    const plugin: AnyDelvePlugin = entryLoader
      ? entryLoader(files, manifest)
      : {
          manifest,
          activate(ctx: PluginContext) {
            for (const lang of loadedLanguages) {
              ctx.registerI18n(lang.lang, lang.bundle);
            }
          },
        };

    return this.installPlugin(plugin, 'local-zip');
  }

  /**
   * Installs a module from a GitHub raw URL or manifest URL (`plugin.json`).
   */
  async installFromUrl(
    manifestUrl: string,
    pluginFactory?: (manifest: DelvePluginManifest) => AnyDelvePlugin,
  ): Promise<InstalledPluginRecord> {
    const res = await this.fetchImpl(manifestUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch plugin manifest (${res.status}): ${manifestUrl}`);
    }
    const raw = (await res.json()) as unknown;
    const manifest = validatePluginManifest(raw);
    const plugin: AnyDelvePlugin = pluginFactory
      ? pluginFactory(manifest)
      : {
          manifest,
          activate() {
            // Remote descriptor installed
          },
        };
    return this.installPlugin(plugin, 'url', manifestUrl);
  }

  /**
   * Installs a module from a Delve Catalog listing.
   */
  async installFromCatalog(
    catalog: readonly PluginCatalogEntry[],
    pluginId: string,
  ): Promise<InstalledPluginRecord> {
    const entry = catalog.find((c) => c.id === pluginId);
    if (!entry) {
      throw new Error(`Plugin "${pluginId}" not found in Delve catalog.`);
    }
    if (entry.factory) {
      return this.installPlugin(entry.factory(), 'catalog', entry.manifestUrl);
    }
    return this.installFromUrl(entry.manifestUrl);
  }

  async uninstallPlugin(pluginId: string): Promise<boolean> {
    const rec = this.installed.get(pluginId);
    if (!rec) return false;
    if (rec.active) {
      await this.disablePlugin(pluginId);
    }
    for (const set of this.enabledByWorld.values()) {
      set.delete(pluginId);
    }
    this.installed.delete(pluginId);
    this.emitChange();
    return true;
  }

  listPlugins(): InstalledPluginRecord[] {
    return Array.from(this.installed.values()).map((r) => ({ ...r }));
  }

  getPlugin(pluginId: string): InstalledPluginRecord | null {
    const r = this.installed.get(pluginId);
    return r ? { ...r } : null;
  }

  /**
   * Validates core version, SemVer dependencies, and conflicts before enabling a plugin.
   */
  checkCompatibility(pluginId: string): DependencyCheckResult {
    const rec = this.installed.get(pluginId);
    if (!rec) {
      return { ok: false, errors: [`Модуль "${pluginId}" не установлен.`] };
    }

    const errors: string[] = [];
    const m = rec.manifest;

    if (compareSemVer(this.coreVersion, m.minCoreVersion) < 0) {
      errors.push(`Требуется версия ядра >= ${m.minCoreVersion} (текущая: ${this.coreVersion}).`);
    }

    for (const [depId, range] of Object.entries(m.dependencies)) {
      const dep = this.installed.get(depId);
      if (!dep) {
        errors.push(`Отсутствует обязательная зависимость "${depId}" (${range}).`);
      } else if (!satisfiesSemVer(dep.manifest.version, range)) {
        errors.push(
          `Зависимость "${depId}" имеет версию ${dep.manifest.version}, требуется ${range}.`,
        );
      }
    }

    for (const conflictId of m.conflicts) {
      const other = this.installed.get(conflictId);
      if (other?.active) {
        errors.push(`Конфликт с активным модулем "${conflictId}".`);
      }
    }

    // Reverse conflict check: an already-active plugin declares conflict with this plugin
    for (const other of this.installed.values()) {
      if (other.active && other.manifest.conflicts.includes(pluginId)) {
        errors.push(`Активный модуль "${other.manifest.id}" конфликтует с "${pluginId}".`);
      }
    }

    return { ok: errors.length === 0, errors };
  }

  /**
   * Enables and activates a plugin cleanly WITHOUT restarting the app.
   * Automatically activates installed dependencies first.
   */
  async enablePlugin(pluginId: string, worldId?: string): Promise<boolean> {
    const rec = this.installed.get(pluginId);
    if (!rec) throw new Error(`Plugin "${pluginId}" is not installed.`);
    if (rec.active) {
      if (worldId) this.markWorldEnabled(worldId, pluginId, true);
      return true;
    }

    const check = this.checkCompatibility(pluginId);
    if (!check.ok) {
      throw new Error(check.errors.join(' '));
    }

    // Activate dependencies first
    for (const depId of Object.keys(rec.manifest.dependencies)) {
      const dep = this.installed.get(depId);
      if (dep && !dep.active) {
        await this.enablePlugin(depId, worldId);
      }
    }

    const disposables: Disposable[] = [];
    this.disposablesByPlugin.set(pluginId, disposables);

    const ctx = this.createScopedContext(rec.manifest, disposables);
    try {
      if (rec.manifest.kind === 'system') {
        await (rec.plugin as GameSystemPlugin).activate(ctx);
      } else {
        await rec.plugin.activate(ctx);
      }
      rec.active = true;
      rec.lastError = null;
      if (worldId) this.markWorldEnabled(worldId, pluginId, true);
      this.emitChange();
      return true;
    } catch (err) {
      // Fault isolation: tear down partial registrations & never crash host!
      this.runDisposables(pluginId);
      rec.active = false;
      rec.lastError = this.registry.recordError(pluginId, 'activate', err);
      this.emitChange();
      return false;
    }
  }

  /**
   * Disables a plugin and automatically cleans up ALL its hooks, UI slots, layers, and settings.
   */
  async disablePlugin(pluginId: string, worldId?: string): Promise<boolean> {
    const rec = this.installed.get(pluginId);
    if (!rec) return false;

    if (rec.active) {
      try {
        await rec.plugin.deactivate?.();
      } catch (err) {
        rec.lastError = this.registry.recordError(pluginId, 'deactivate', err);
      }
      this.runDisposables(pluginId);
      rec.active = false;
    }

    if (worldId) this.markWorldEnabled(worldId, pluginId, false);
    this.emitChange();
    return true;
  }

  /**
   * Hot-reloads a plugin during development: tears down old resources, swaps implementation,
   * and re-activates immediately without restarting the application.
   */
  async hotReloadPlugin(pluginId: string, nextPlugin: AnyDelvePlugin): Promise<boolean> {
    const existing = this.installed.get(pluginId);
    const wasActive = existing?.active ?? false;
    const source = existing?.source ?? 'builtin';
    const sourceUrl = existing?.sourceUrl;

    if (wasActive) {
      await this.disablePlugin(pluginId);
    }

    const manifest = validatePluginManifest(nextPlugin.manifest);
    if (manifest.id !== pluginId) {
      throw new Error(`Hot-reload manifest id "${manifest.id}" does not match "${pluginId}".`);
    }

    this.installPlugin(nextPlugin, source, sourceUrl);
    if (wasActive) {
      return this.enablePlugin(pluginId);
    }
    return true;
  }

  getWorldEnabledPluginIds(worldId: string): string[] {
    return Array.from(this.enabledByWorld.get(worldId) ?? []);
  }

  async applyWorldPluginList(worldId: string, enabledIds: readonly string[]): Promise<void> {
    const wanted = new Set(enabledIds);
    // Disable plugins not in wanted list
    for (const rec of this.installed.values()) {
      if (rec.active && !wanted.has(rec.manifest.id)) {
        await this.disablePlugin(rec.manifest.id, worldId);
      }
    }
    // Enable requested plugins
    for (const id of wanted) {
      if (this.installed.has(id)) {
        await this.enablePlugin(id, worldId);
      }
    }
  }

  private markWorldEnabled(worldId: string, pluginId: string, enabled: boolean): void {
    let set = this.enabledByWorld.get(worldId);
    if (!set) {
      set = new Set();
      this.enabledByWorld.set(worldId, set);
    }
    if (enabled) set.add(pluginId);
    else set.delete(pluginId);
  }

  private runDisposables(pluginId: string): void {
    const list = this.disposablesByPlugin.get(pluginId);
    if (!list) return;
    this.disposablesByPlugin.delete(pluginId);
    for (let i = list.length - 1; i >= 0; i--) {
      try {
        list[i]!();
      } catch {
        // Never allow disposal failure to leak subsequent cleanups
      }
    }
  }

  private createScopedContext(
    manifest: DelvePluginManifest,
    disposables: Disposable[],
  ): GameSystemContext {
    const pluginId = manifest.id;
    const perms = new Set<DelvePluginPermission>(manifest.permissions);

    const requirePerm = (perm: DelvePluginPermission, apiName: string): void => {
      if (!perms.has(perm)) {
        throw new Error(
          `Plugin "${pluginId}" lacks required permission "${perm}" for ${apiName}().`,
        );
      }
    };

    const track = (d: Disposable): Disposable => {
      disposables.push(d);
      return d;
    };

    const base: PluginContext = {
      pluginId,
      manifest,
      coreVersion: this.coreVersion,

      onDispose: (cleanup) => {
        disposables.push(cleanup);
      },

      onHook: (event, handler, priority) =>
        track(this.registry.addHook(pluginId, event, handler, priority)),

      registerCanvasLayer: (layer) => {
        requirePerm('canvas', 'registerCanvasLayer');
        return track(this.registry.registerCanvasLayer(pluginId, layer));
      },

      registerToolbarTool: (tool) => {
        requirePerm('ui', 'registerToolbarTool');
        return track(this.registry.registerToolbarTool(pluginId, tool));
      },

      registerSheetTab: (tab) => {
        requirePerm('ui', 'registerSheetTab');
        return track(this.registry.registerSheetTab(pluginId, tab));
      },

      registerSidebarTab: (tab) => {
        requirePerm('ui', 'registerSidebarTab');
        return track(this.registry.registerSidebarTab(pluginId, tab));
      },

      registerChatCardAction: (action) => {
        requirePerm('chat', 'registerChatCardAction');
        return track(this.registry.registerChatCardAction(pluginId, action));
      },

      registerRegionBehavior: (behavior) => {
        requirePerm('canvas', 'registerRegionBehavior');
        return track(this.registry.registerRegionBehavior(pluginId, behavior));
      },

      registerDiceTheme: (theme) => {
        requirePerm('ui', 'registerDiceTheme');
        return track(this.registry.registerDiceTheme(pluginId, theme));
      },

      registerI18n: (locale, messages) =>
        track(this.registry.registerI18n(pluginId, locale, messages)),

      registerSetting: (def) => track(this.registry.registerSetting(pluginId, def)),

      getSetting: (key) => this.registry.getSetting(pluginId, key),
      setSetting: (key, value) => this.registry.setSetting(pluginId, key, value),
      onSettingChange: (key, handler) =>
        track(
          this.registry.onSettingChange((change) => {
            if (change.pluginId !== pluginId || change.key !== key) return;
            handler(change.value as never, change.previous as never);
          }),
        ),
    };

    return {
      ...base,
      defineActorType: (def) => {
        requirePerm('documents', 'defineActorType');
        return track(this.registry.defineActorType(pluginId, def));
      },
      defineItemType: (def) => {
        requirePerm('documents', 'defineItemType');
        return track(this.registry.defineItemType(pluginId, def));
      },
      registerDataPipeline: (pipeline) => {
        requirePerm('documents', 'registerDataPipeline');
        return track(this.registry.registerDataPipeline(pluginId, pipeline));
      },
      registerSheet: (sheet) => {
        requirePerm('ui', 'registerSheet');
        return track(this.registry.registerSheet(pluginId, sheet));
      },
      registerHudProvider: (provider) => {
        requirePerm('ui', 'registerHudProvider');
        return track(this.registry.registerHudProvider(pluginId, provider));
      },
      registerTokenHudProvider: (provider) => {
        requirePerm('ui', 'registerTokenHudProvider');
        return track(this.registry.registerTokenHudProvider(pluginId, provider));
      },
      registerSceneFields: (fields) => {
        requirePerm('canvas', 'registerSceneFields');
        return track(this.registry.registerSceneFields(pluginId, fields));
      },
      registerTokenSyncProvider: (provider) => {
        requirePerm('canvas', 'registerTokenSyncProvider');
        return track(this.registry.registerTokenSyncProvider(pluginId, provider));
      },
      registerGridRules: (rules) => {
        requirePerm('canvas', 'registerGridRules');
        return track(this.registry.registerGridRules(pluginId, rules));
      },
      registerCombatHooks: (hooks) => {
        requirePerm('documents', 'registerCombatHooks');
        return track(this.registry.registerCombatHooks(pluginId, hooks));
      },
      registerCompendiumPack: (reg) => {
        requirePerm('documents', 'registerCompendiumPack');
        return track(this.registry.registerCompendiumPack(pluginId, reg));
      },
      registerCompendiumBrowser: (reg) => {
        requirePerm('ui', 'registerCompendiumBrowser');
        return track(this.registry.registerCompendiumBrowser(pluginId, reg));
      },
      registerCharacterBuilder: (reg) => {
        requirePerm('ui', 'registerCharacterBuilder');
        return track(this.registry.registerCharacterBuilder(pluginId, reg));
      },
      registerSystemTool: (reg) => {
        requirePerm('ui', 'registerSystemTool');
        return track(this.registry.registerSystemTool(pluginId, reg));
      },
      registerCalendar: (reg) => track(this.registry.registerCalendar(pluginId, reg)),
      registerWorldSettings: (settings) => {
        const cleanups = settings.map((s) => this.registry.registerSetting(pluginId, s));
        return track(() => {
          for (const fn of cleanups) fn();
        });
      },
      registerDelveActorMapper: (mapper) => {
        requirePerm('documents', 'registerDelveActorMapper');
        return track(this.registry.registerDelveActorMapper(pluginId, mapper));
      },
      registerActorView: (filter) => {
        requirePerm('documents', 'registerActorView');
        return track(this.registry.registerActorView(pluginId, filter));
      },
      registerActorItems: (provider) => {
        requirePerm('documents', 'registerActorItems');
        return track(this.registry.registerActorItems(pluginId, provider));
      },
      registerActorPanel: (panel) => {
        requirePerm('ui', 'registerActorPanel');
        return track(this.registry.registerActorPanel(pluginId, panel));
      },
      registerConditionVisuals: (specs) => {
        requirePerm('ui', 'registerConditionVisuals');
        return track(this.registry.registerConditionVisuals(pluginId, specs));
      },
      registerIconResolver: (resolver) => {
        requirePerm('ui', 'registerIconResolver');
        return track(this.registry.registerIconResolver(pluginId, resolver));
      },
      registerCombatAutomation: (provider) => {
        requirePerm('documents', 'registerCombatAutomation');
        return track(this.registry.registerCombatAutomation(pluginId, provider));
      },
      registerDamageVocabulary: (vocabulary) => {
        requirePerm('documents', 'registerDamageVocabulary');
        return track(this.registry.registerDamageVocabulary(vocabulary));
      },
    };
  }

  private emitChange(): void {
    for (const cb of this.changeListeners) cb();
  }
}
