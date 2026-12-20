import { markRaw, reactive } from 'vue';
import { defaultI18n } from '@delve/shared';
import {
  BUNDLED_CATALOG_REGISTRY,
  DEFAULT_CATALOG_URL,
  PackageCatalogClient,
  PluginManager,
  SDK_PACKAGE_VERSION,
  checkCatalogCompatibility,
  localizeCatalogEntry,
  validatePluginManifest,
  type CatalogCompatibilityReport,
  type CatalogPackageEntry,
  type CatalogRegistry,
  type DelvePluginKind,
  type DelvePluginManifest,
  type InstalledPluginRecord,
  type PluginInstallSource,
} from '@delve/sdk';
import { createBuiltinModulePlugin } from './builtinModules';

interface PersistedPackageRecord {
  manifest: DelvePluginManifest;
  source: PluginInstallSource;
  sourceUrl?: string;
}

const PACKAGES_STORAGE_KEY = 'delve.installed-packages.v1';

export interface PackageHubState {
  installed: InstalledPluginRecord[];
  catalog: CatalogRegistry;
  catalogSource: 'remote' | 'fallback';
  catalogError: string;
  busy: boolean;
  lastFetchedAt: number | null;
}

/**
 * Manages installed game systems & modules and the GitHub package catalog.
 * Pre-installs Pathfinder 2e Remaster (`pf2e`) and Universal (`generic`) without importing
 * `@delve/system-pf2e` directly (respecting core system-agnostic architecture).
 */
export class PackageHub {
  readonly manager: PluginManager;
  readonly state: PackageHubState;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private client: PackageCatalogClient;

  constructor(
    options: {
      registryUrl?: string;
      fetchImpl?: typeof fetch;
      storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
    } = {},
  ) {
    this.storage = options.storage === undefined ? safeLocalStorage() : options.storage;
    this.manager = markRaw(
      new PluginManager({
        coreVersion: SDK_PACKAGE_VERSION,
        i18n: defaultI18n,
        fetchImpl: options.fetchImpl,
      }),
    );
    this.client = new PackageCatalogClient({
      registryUrl: options.registryUrl ?? DEFAULT_CATALOG_URL,
      fallbackRegistry: BUNDLED_CATALOG_REGISTRY,
      fetchImpl: options.fetchImpl,
    });
    this.state = reactive<PackageHubState>({
      installed: [],
      catalog: BUNDLED_CATALOG_REGISTRY,
      catalogSource: 'fallback',
      catalogError: '',
      busy: false,
      lastFetchedAt: null,
    });

    this.seedBundledPackages();
    this.restorePersistedPackages();
    this.manager.onChange(() => this.syncInstalled());
    this.syncInstalled();
  }

  private seedBundledPackages(): void {
    for (const entry of BUNDLED_CATALOG_REGISTRY.packages) {
      if (!entry.bundled) continue;
      if (entry.kind === 'system') {
        this.manager.installPlugin(
          {
            manifest: {
              id: entry.id,
              name: entry.name,
              version: entry.version,
              kind: entry.kind,
              minCoreVersion: entry.minCoreVersion,
              description: entry.description,
              author: entry.author,
              homepage: entry.homepage,
              dependencies: { ...entry.dependencies },
              conflicts: [...entry.conflicts],
              permissions: [],
              entry: './index.js',
              languages: [],
            },
            activate() {
              // Descriptor only: the system bundle itself is loaded per world by `systemLoader.ts`.
            },
          },
          'builtin',
          entry.homepage,
        );
      } else if (entry.kind === 'module') {
        this.manager.installPlugin(createBuiltinModulePlugin(entry), 'builtin', entry.homepage);
      }
    }
  }

  private restorePersistedPackages(): void {
    try {
      const raw = this.storage?.getItem(PACKAGES_STORAGE_KEY);
      if (!raw) return;
      const list = JSON.parse(raw) as PersistedPackageRecord[];
      if (!Array.isArray(list)) return;
      for (const item of list) {
        try {
          const manifest = validatePluginManifest(item.manifest);
          if (this.manager.getPlugin(manifest.id)) continue;
          this.manager.installPlugin(
            {
              manifest,
              activate() {},
            },
            item.source ?? 'catalog',
            item.sourceUrl,
          );
        } catch {
          // Skip invalid persisted record
        }
      }
    } catch {
      // Corrupted persisted storage
    }
  }

  private persistPackages(): void {
    try {
      const nonBundled: PersistedPackageRecord[] = this.manager
        .listPlugins()
        .filter((rec) => !this.isBundledPackage(rec.manifest.id))
        .map((rec) => ({
          manifest: rec.manifest,
          source: rec.source,
          sourceUrl: rec.sourceUrl,
        }));
      this.storage?.setItem(PACKAGES_STORAGE_KEY, JSON.stringify(nonBundled));
    } catch {
      // Ignore quota errors
    }
  }

  private syncInstalled(): void {
    this.state.installed = this.manager.listPlugins();
  }

  isBundledSystem(id: string): boolean {
    return BUNDLED_CATALOG_REGISTRY.packages.some(
      (p) => p.id === id && p.kind === 'system' && p.bundled,
    );
  }

  isBundledPackage(id: string): boolean {
    return BUNDLED_CATALOG_REGISTRY.packages.some((p) => p.id === id && p.bundled);
  }

  listInstalledByKind(kind: DelvePluginKind): InstalledPluginRecord[] {
    return this.state.installed.filter((r) => r.manifest.kind === kind);
  }

  listCatalogByKind(kind: DelvePluginKind): CatalogPackageEntry[] {
    return this.state.catalog.packages.filter((p) => p.kind === kind);
  }

  getCompatibility(entry: CatalogPackageEntry): CatalogCompatibilityReport {
    return checkCatalogCompatibility(entry, this.manager.coreVersion, this.state.installed);
  }

  getCatalogEntry(id: string): CatalogPackageEntry | null {
    return this.state.catalog.packages.find((p) => p.id === id) ?? null;
  }

  getDisplayInfo(
    id: string,
    locale: string,
    fallback?: { name: string; description: string },
  ): { name: string; description: string } {
    const cat = this.getCatalogEntry(id);
    if (cat) return localizeCatalogEntry(cat, locale);
    const inst = this.manager.getPlugin(id);
    if (inst) return { name: inst.manifest.name, description: inst.manifest.description };
    return fallback ?? { name: id, description: '' };
  }

  async refreshCatalog(registryUrl?: string): Promise<void> {
    if (registryUrl && registryUrl !== this.client.registryUrl) {
      this.client = new PackageCatalogClient({
        registryUrl,
        fallbackRegistry: BUNDLED_CATALOG_REGISTRY,
      });
    }
    this.state.busy = true;
    this.state.catalogError = '';
    try {
      const res = await this.client.fetchRegistry();
      this.state.catalog = res.registry;
      this.state.catalogSource = res.source;
      this.state.catalogError = res.error ?? '';
      this.state.lastFetchedAt = Date.now();
    } finally {
      this.state.busy = false;
    }
  }

  async installFromCatalog(entry: CatalogPackageEntry): Promise<{
    record: InstalledPluginRecord;
    updated: boolean;
  }> {
    this.state.busy = true;
    try {
      const res = await this.client.installPackage(entry, this.manager, {
        publicKeySpkiBase64: this.state.catalog.publicKey,
      });
      this.persistPackages();
      this.syncInstalled();
      return { record: res.record, updated: res.updated };
    } finally {
      this.state.busy = false;
    }
  }

  async installFromZip(bytes: Uint8Array): Promise<InstalledPluginRecord> {
    this.state.busy = true;
    try {
      const rec = await this.manager.installFromZip(bytes);
      this.persistPackages();
      this.syncInstalled();
      return rec;
    } finally {
      this.state.busy = false;
    }
  }

  async installFromUrl(manifestUrl: string): Promise<InstalledPluginRecord> {
    this.state.busy = true;
    try {
      const rec = await this.manager.installFromUrl(manifestUrl);
      this.persistPackages();
      this.syncInstalled();
      return rec;
    } finally {
      this.state.busy = false;
    }
  }

  async uninstall(pluginId: string): Promise<boolean> {
    if (this.isBundledPackage(pluginId)) return false;
    const ok = await this.manager.uninstallPlugin(pluginId);
    if (ok) {
      this.persistPackages();
      this.syncInstalled();
    }
    return ok;
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
