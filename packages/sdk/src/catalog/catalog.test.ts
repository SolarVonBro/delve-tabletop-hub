import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@delve/shared';
import { createZipArchive, encodeUtf8 } from '../archive/index.js';
import { PluginManager } from '../runtime/pluginManager.js';
import {
  BUNDLED_CATALOG_REGISTRY,
  PackageCatalogClient,
  checkCatalogCompatibility,
  localizeCatalogEntry,
  validateCatalogRegistry,
  verifyPackageIntegrity,
  type CatalogPackageEntry,
} from './index.js';

const REGISTRY_PATH = fileURLToPath(new URL('../../../../registry/catalog.json', import.meta.url));

async function makeModuleZip(manifest: Record<string, unknown>): Promise<{
  bytes: Uint8Array;
  sha256: string;
}> {
  const bytes = await createZipArchive([
    { path: 'plugin.json', data: encodeUtf8(JSON.stringify(manifest)) },
    { path: 'index.js', data: encodeUtf8('export default {};') },
  ]);
  return { bytes, sha256: await sha256Hex(bytes) };
}

describe('Delve GitHub package catalog', () => {
  it('validates registry/catalog.json on disk and keeps PF2e pre-installed', () => {
    const raw = JSON.parse(readFileSync(REGISTRY_PATH, 'utf8')) as unknown;
    const registry = validateCatalogRegistry(raw);
    expect(registry.packages.some((p) => p.id === 'pf2e' && p.kind === 'system' && p.bundled)).toBe(
      true,
    );
    expect(registry.packages.some((p) => p.id === 'generic' && p.kind === 'system')).toBe(true);
    const pf2e = registry.packages.find((p) => p.id === 'pf2e')!;
    expect(localizeCatalogEntry(pf2e, 'ru').description).toContain('Pathfinder 2e');
    expect(localizeCatalogEntry(pf2e, 'en').description).toContain('Pathfinder Second Edition');
  });

  it('checks core compatibility, updates, missing dependencies, and conflicts', () => {
    const pm = new PluginManager({ coreVersion: '1.2.0' });
    pm.installPlugin({
      manifest: {
        id: 'existing-mod',
        name: 'Existing',
        version: '1.0.0',
        kind: 'module',
        minCoreVersion: '1.0.0',
        description: '',
        author: '',
        dependencies: {},
        conflicts: [],
        permissions: [],
        entry: './index.js',
        languages: [],
      },
      activate() {},
    });

    const entry: CatalogPackageEntry = {
      id: 'existing-mod',
      kind: 'module',
      name: 'Existing',
      description: '',
      author: 'Author',
      version: '1.3.0',
      minCoreVersion: '1.0.0',
      manifestUrl: '',
      downloadUrl: '',
      sha256: '',
      dependencies: {},
      conflicts: [],
      tags: [],
      languages: ['ru', 'en'],
      bundled: false,
      official: false,
      i18n: {},
    };
    const okReport = checkCatalogCompatibility(entry, '1.2.0', pm.listPlugins());
    expect(okReport.compatible).toBe(true);
    expect(okReport.updateAvailable).toBe(true);
    expect(okReport.installedVersion).toBe('1.0.0');

    const badReport = checkCatalogCompatibility(
      {
        ...entry,
        id: 'future-mod',
        minCoreVersion: '2.0.0',
        dependencies: { 'missing-lib': '>=1.0.0' },
        conflicts: ['existing-mod'],
      },
      '1.2.0',
      pm.listPlugins(),
    );
    expect(badReport.compatible).toBe(false);
    expect(badReport.issues.map((i) => i.code)).toEqual([
      'CORE_TOO_OLD',
      'MISSING_DEPENDENCY',
      'CONFLICT',
    ]);
  });

  it('installs and updates remote ZIP packages only when SHA-256 matches', async () => {
    const zipV1 = await makeModuleZip({
      id: 'dice-obsidian',
      name: 'Obsidian Dice',
      version: '1.0.0',
      kind: 'module',
      minCoreVersion: '1.0.0',
    });
    const zipV2 = await makeModuleZip({
      id: 'dice-obsidian',
      name: 'Obsidian Dice',
      version: '1.1.0',
      kind: 'module',
      minCoreVersion: '1.0.0',
    });

    const remoteRegistry = {
      format: 'delve-package-registry',
      schemaVersion: 1,
      updatedAt: '2026-12-20T00:00:00Z',
      packages: [
        {
          id: 'dice-obsidian',
          kind: 'module',
          name: 'Obsidian Dice',
          description: 'Dark volcanic dice theme',
          author: 'Community',
          version: '1.0.0',
          minCoreVersion: '1.0.0',
          downloadUrl: 'https://example.test/dice-1.0.0.zip',
          sha256: zipV1.sha256,
        },
      ],
    };

    const files = new Map<string, Uint8Array>([
      ['https://example.test/dice-1.0.0.zip', zipV1.bytes],
      ['https://example.test/dice-1.1.0.zip', zipV2.bytes],
    ]);

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://example.test/catalog.json') {
        return new Response(JSON.stringify(remoteRegistry), { status: 200 });
      }
      const bytes = files.get(url);
      if (bytes) {
        return new Response(bytes.slice().buffer, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const client = new PackageCatalogClient({
      registryUrl: 'https://example.test/catalog.json',
      fetchImpl: fakeFetch,
    });
    const fetched = await client.fetchRegistry();
    expect(fetched.source).toBe('remote');
    const pm = new PluginManager({ coreVersion: '1.2.0' });

    const entryV1 = fetched.registry.packages[0]!;
    const installed = await client.installPackage(entryV1, pm);
    expect(installed.updated).toBe(false);
    expect(installed.record.manifest.version).toBe('1.0.0');
    expect(pm.getPlugin('dice-obsidian')?.manifest.version).toBe('1.0.0');

    // Tampered SHA-256 is rejected without modifying the installed package
    await expect(
      client.installPackage(
        {
          ...entryV1,
          version: '1.1.0',
          downloadUrl: 'https://example.test/dice-1.1.0.zip',
          sha256: '0'.repeat(64),
        },
        pm,
      ),
    ).rejects.toThrow(/SHA-256 mismatch/);
    expect(pm.getPlugin('dice-obsidian')?.manifest.version).toBe('1.0.0');

    // Valid v1.1.0 updates cleanly
    const updated = await client.installPackage(
      {
        ...entryV1,
        version: '1.1.0',
        downloadUrl: 'https://example.test/dice-1.1.0.zip',
        sha256: zipV2.sha256,
      },
      pm,
    );
    expect(updated.updated).toBe(true);
    expect(pm.getPlugin('dice-obsidian')?.manifest.version).toBe('1.1.0');
  });

  it('falls back to the bundled offline registry when network is unavailable', async () => {
    const offline = new PackageCatalogClient({
      registryUrl: 'https://offline.invalid/catalog.json',
      fetchImpl: async () => {
        throw new Error('network down');
      },
    });
    const res = await offline.fetchRegistry();
    expect(res.source).toBe('fallback');
    expect(res.registry).toEqual(BUNDLED_CATALOG_REGISTRY);
    expect(res.error).toContain('network down');
  });

  it('rejects empty checksums during integrity verification', async () => {
    const res = await verifyPackageIntegrity(new Uint8Array([1, 2, 3]), '');
    expect(res.ok).toBe(false);
  });
});
