import { sha256Hex } from '@delve/shared';
import { compareSemVer, satisfiesSemVer } from '../contracts/index.js';
import type { InstalledPluginRecord, PluginManager } from '../runtime/pluginManager.js';
import {
  validateCatalogRegistry,
  type CatalogPackageEntry,
  type CatalogRegistry,
} from './schema.js';

export const DEFAULT_CATALOG_URL =
  'https://raw.githubusercontent.com/SolarVonBro/delve-tabletop-hub/main/registry/catalog.json';

/** Offline snapshot bundled into the client so Systems & Modules work without internet access. */
export const BUNDLED_CATALOG_REGISTRY: CatalogRegistry = {
  format: 'delve-package-registry',
  schemaVersion: 1,
  updatedAt: '2026-12-20T00:00:00Z',
  packages: [
    {
      id: 'pf2e',
      kind: 'system',
      name: 'Pathfinder 2e Remaster',
      description:
        'Full Pathfinder Second Edition Remaster ruleset (RU + EN): 7 actor types, 38 Rule Elements, magic, combat automation, and bilingual compendium.',
      author: 'Delve Team',
      version: '1.14.0',
      minCoreVersion: '1.0.0',
      homepage: 'https://github.com/SolarVonBro/delve-tabletop-hub',
      manifestUrl: '',
      entryUrl: './systems/pf2e/index.js',
      compendiumUrl: './systems/pf2e/compendium.json',
      downloadUrl: '',
      sha256: '',
      dependencies: {},
      conflicts: [],
      tags: ['pf2e', 'remaster', 'fantasy', 'd20'],
      languages: ['ru', 'en'],
      bundled: true,
      official: true,
      i18n: {
        ru: {
          name: 'Pathfinder 2e Remaster',
          description:
            'Полная система правил Pathfinder 2e Remaster (RU + EN): 7 типов актёров, 38 Rule Elements, магия, автоматизация боя и двуязычный компендиум.',
        },
      },
    },
    {
      id: 'generic',
      kind: 'system',
      name: 'Universal (Systemless)',
      description:
        'Lightweight system-agnostic tabletop mode for any TTRPG: maps, lighting, walls, tokens, journals, dice, and combat tracker.',
      author: 'Delve Team',
      version: '1.14.0',
      minCoreVersion: '1.0.0',
      homepage: 'https://github.com/SolarVonBro/delve-tabletop-hub',
      manifestUrl: '',
      entryUrl: '',
      compendiumUrl: '',
      downloadUrl: '',
      sha256: '',
      dependencies: {},
      conflicts: [],
      tags: ['generic', 'universal', 'sandbox'],
      languages: ['ru', 'en'],
      bundled: true,
      official: true,
      i18n: {
        ru: {
          name: 'Универсальная (без системы)',
          description:
            'Системно-независимый виртуальный стол для любой НРИ: карты, стены, свет, токены, журналы, кости и трекер боя.',
        },
      },
    },
    {
      id: 'delve-roll-tables',
      kind: 'module',
      name: 'Roll Tables',
      description:
        'Weighted random tables with nested draws, draw-without-replacement, and loot generation.',
      author: 'Delve Team',
      version: '1.14.0',
      minCoreVersion: '1.0.0',
      homepage: 'https://github.com/SolarVonBro/delve-tabletop-hub',
      manifestUrl: '',
      entryUrl: '',
      compendiumUrl: '',
      downloadUrl: '',
      sha256: '',
      dependencies: {},
      conflicts: [],
      tags: ['tables', 'gm-tools'],
      languages: ['ru', 'en'],
      bundled: true,
      official: true,
      i18n: {
        ru: {
          name: 'Таблицы бросков',
          description:
            'Таблицы случайных бросков с весами, вложенными таблицами и выдачей без повторений.',
        },
      },
    },
    {
      id: 'delve-card-decks',
      kind: 'module',
      name: 'Card Decks',
      description:
        'Decks, player hands, discard piles, and ready-to-use Hero Point, Critical, and Harrow presets.',
      author: 'Delve Team',
      version: '1.14.0',
      minCoreVersion: '1.0.0',
      homepage: 'https://github.com/SolarVonBro/delve-tabletop-hub',
      manifestUrl: '',
      entryUrl: '',
      compendiumUrl: '',
      downloadUrl: '',
      sha256: '',
      dependencies: {},
      conflicts: [],
      tags: ['cards', 'harrow', 'hero-points'],
      languages: ['ru', 'en'],
      bundled: true,
      official: true,
      i18n: {
        ru: {
          name: 'Колоды карт',
          description: 'Колоды, руки игроков, сбросы и готовые наборы (Очки героя, Криты, Харроу).',
        },
      },
    },
  ],
};

export type CompatibilityIssueCode =
  | 'CORE_TOO_OLD'
  | 'CORE_TOO_NEW'
  | 'MISSING_DEPENDENCY'
  | 'DEPENDENCY_VERSION_MISMATCH'
  | 'CONFLICT';

export interface CompatibilityIssue {
  code: CompatibilityIssueCode;
  detail: string;
}

export interface CatalogCompatibilityReport {
  compatible: boolean;
  installedVersion: string | null;
  updateAvailable: boolean;
  issues: CompatibilityIssue[];
}

export function checkCatalogCompatibility(
  entry: CatalogPackageEntry,
  coreVersion: string,
  installed: readonly InstalledPluginRecord[],
): CatalogCompatibilityReport {
  const issues: CompatibilityIssue[] = [];
  if (compareSemVer(coreVersion, entry.minCoreVersion) < 0) {
    issues.push({ code: 'CORE_TOO_OLD', detail: entry.minCoreVersion });
  }
  if (entry.maxCoreVersion && compareSemVer(coreVersion, entry.maxCoreVersion) > 0) {
    issues.push({ code: 'CORE_TOO_NEW', detail: entry.maxCoreVersion });
  }

  const byId = new Map(installed.map((rec) => [rec.manifest.id, rec]));
  for (const [depId, range] of Object.entries(entry.dependencies)) {
    const dep = byId.get(depId);
    if (!dep) {
      issues.push({ code: 'MISSING_DEPENDENCY', detail: `${depId} (${range})` });
    } else if (!satisfiesSemVer(dep.manifest.version, range)) {
      issues.push({
        code: 'DEPENDENCY_VERSION_MISMATCH',
        detail: `${depId}: ${dep.manifest.version} != ${range}`,
      });
    }
  }

  for (const conflictId of entry.conflicts) {
    if (byId.has(conflictId)) {
      issues.push({ code: 'CONFLICT', detail: conflictId });
    }
  }
  for (const rec of installed) {
    if (rec.manifest.id !== entry.id && rec.manifest.conflicts.includes(entry.id)) {
      issues.push({ code: 'CONFLICT', detail: rec.manifest.id });
    }
  }

  const current = byId.get(entry.id);
  const installedVersion = current?.manifest.version ?? null;
  const updateAvailable =
    installedVersion !== null && compareSemVer(entry.version, installedVersion) > 0;

  return {
    compatible: issues.length === 0,
    installedVersion,
    updateAvailable,
    issues,
  };
}

export interface IntegrityCheckResult {
  ok: boolean;
  computedSha256: string;
  signatureVerified: boolean | null;
  error?: string;
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Verifies a downloaded package archive against its expected SHA-256 digest and optional Ed25519 signature.
 */
export async function verifyPackageIntegrity(
  bytes: Uint8Array,
  expectedSha256: string,
  options?: { signature?: string; publicKeySpkiBase64?: string },
): Promise<IntegrityCheckResult> {
  const computed = await sha256Hex(bytes);
  const expected = expectedSha256.trim().toLowerCase();
  if (!expected) {
    return {
      ok: false,
      computedSha256: computed,
      signatureVerified: null,
      error: 'Package entry is missing a SHA-256 checksum.',
    };
  }
  if (computed !== expected) {
    return {
      ok: false,
      computedSha256: computed,
      signatureVerified: null,
      error: `SHA-256 mismatch: expected ${expected}, got ${computed}.`,
    };
  }

  if (options?.signature && options?.publicKeySpkiBase64) {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      return {
        ok: false,
        computedSha256: computed,
        signatureVerified: false,
        error: 'Web Crypto is unavailable for Ed25519 signature verification.',
      };
    }
    try {
      const key = await subtle.importKey(
        'spki',
        toArrayBuffer(decodeBase64Bytes(options.publicKeySpkiBase64)),
        { name: 'Ed25519' },
        false,
        ['verify'],
      );
      const valid = await subtle.verify(
        { name: 'Ed25519' },
        key,
        toArrayBuffer(decodeBase64Bytes(options.signature)),
        toArrayBuffer(new TextEncoder().encode(computed)),
      );
      if (!valid) {
        return {
          ok: false,
          computedSha256: computed,
          signatureVerified: false,
          error: 'Ed25519 package signature verification failed.',
        };
      }
      return { ok: true, computedSha256: computed, signatureVerified: true };
    } catch (err) {
      return {
        ok: false,
        computedSha256: computed,
        signatureVerified: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return { ok: true, computedSha256: computed, signatureVerified: null };
}

export interface FetchCatalogResult {
  registry: CatalogRegistry;
  source: 'remote' | 'fallback';
  error?: string;
}

export interface InstallFromCatalogResult {
  record: InstalledPluginRecord;
  sha256: string;
  signatureVerified: boolean | null;
  updated: boolean;
}

export interface PackageCatalogClientOptions {
  registryUrl?: string;
  fallbackRegistry?: CatalogRegistry;
  fetchImpl?: typeof fetch;
}

/**
 * Client for the Delve GitHub package registry: fetches `catalog.json`, checks compatibility & updates,
 * downloads release ZIPs, verifies SHA-256 / Ed25519 integrity, and installs into `PluginManager`.
 */
export class PackageCatalogClient {
  readonly registryUrl: string;
  private readonly fallback: CatalogRegistry;
  private readonly fetchImpl: typeof fetch;

  constructor(options: PackageCatalogClientOptions = {}) {
    this.registryUrl = options.registryUrl ?? DEFAULT_CATALOG_URL;
    this.fallback = options.fallbackRegistry ?? BUNDLED_CATALOG_REGISTRY;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  async fetchRegistry(url = this.registryUrl): Promise<FetchCatalogResult> {
    try {
      const res = await this.fetchImpl(url, { cache: 'no-cache' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as unknown;
      const registry = validateCatalogRegistry(json);
      return { registry, source: 'remote' };
    } catch (err) {
      return {
        registry: this.fallback,
        source: 'fallback',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async installPackage(
    entry: CatalogPackageEntry,
    pluginManager: PluginManager,
    options?: { publicKeySpkiBase64?: string },
  ): Promise<InstallFromCatalogResult> {
    if (compareSemVer(pluginManager.coreVersion, entry.minCoreVersion) < 0) {
      throw new Error(
        `Package "${entry.id}" requires core >= ${entry.minCoreVersion} (current ${pluginManager.coreVersion}).`,
      );
    }
    if (
      entry.maxCoreVersion &&
      compareSemVer(pluginManager.coreVersion, entry.maxCoreVersion) > 0
    ) {
      throw new Error(
        `Package "${entry.id}" supports core <= ${entry.maxCoreVersion} (current ${pluginManager.coreVersion}).`,
      );
    }

    const existing = pluginManager.getPlugin(entry.id);
    const updated = existing !== null;

    if (entry.bundled && !entry.downloadUrl) {
      const record = pluginManager.installPlugin(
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
            // Bundled descriptor registered via catalog
          },
        },
        'builtin',
        entry.homepage,
      );
      return { record, sha256: '', signatureVerified: null, updated };
    }

    if (!entry.downloadUrl) {
      throw new Error(`Package "${entry.id}" has no downloadUrl.`);
    }

    const res = await this.fetchImpl(entry.downloadUrl);
    if (!res.ok) {
      throw new Error(`Failed to download package "${entry.id}" (HTTP ${res.status}).`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const check = await verifyPackageIntegrity(bytes, entry.sha256, {
      signature: entry.signature,
      publicKeySpkiBase64: options?.publicKeySpkiBase64,
    });
    if (!check.ok) {
      throw new Error(check.error ?? 'Package integrity check failed.');
    }

    if (existing?.active) {
      await pluginManager.disablePlugin(entry.id);
    }
    const record = await pluginManager.installFromZip(bytes);
    return {
      record,
      sha256: check.computedSha256,
      signatureVerified: check.signatureVerified,
      updated,
    };
  }
}
