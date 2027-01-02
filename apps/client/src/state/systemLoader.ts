import * as VueRuntime from 'vue';
import * as DelveUiRuntime from '@delve/ui';
import * as DelveSharedRuntime from '@delve/shared';
import * as DelveSdkRuntime from '@delve/sdk';
import type { ActorDocument, StorageAdapter } from '@delve/shared';
import {
  registerHostRuntimeBridge,
  type CompendiumSearchBackend,
  type EncounterView,
  type PlaceView,
  type SystemBundleModule,
} from '@delve/sdk';
import type { PackageHub } from './packageHub';
import { createCompendiumSearchBackend } from './compendiumFtsBackend';

let bridgeInitialized = false;

/**
 * Exposes the host app's live singletons (`vue`, `@delve/ui`, `@delve/shared`, `@delve/sdk`) on
 * `globalThis.__DELVE_RUNTIME__` so dynamically loaded GameSystemPlugin ESM bundles share the
 * exact same Vue runtime, `provide`/`inject` symbols, and `@delve/ui` components.
 */
export function ensureHostRuntimeBridge(): void {
  if (bridgeInitialized) return;
  registerHostRuntimeBridge({
    vue: VueRuntime as unknown as Record<string, unknown>,
    ui: DelveUiRuntime as unknown as Record<string, unknown>,
    shared: DelveSharedRuntime as unknown as Record<string, unknown>,
    sdk: DelveSdkRuntime as unknown as Record<string, unknown>,
  });
  bridgeInitialized = true;
}

export interface LoadGameSystemOptions {
  packageHub: PackageHub;
  worldId: string;
  systemId: string;
  storage: StorageAdapter;
  getWorldActors: () => readonly ActorDocument[];
  getEncounter?: () => EncounterView | null;
  getPlace?: (actorId: string, tokenId?: string) => PlaceView | null;
  /** Optional override for dynamic ESM module import (useful in Vitest / custom hosts). */
  importModule?: (url: string) => Promise<SystemBundleModule>;
  fetchImpl?: typeof fetch;
}

export interface LoadedGameSystemHandle {
  systemId: string;
  loadedFromBundle: boolean;
  compendiumBackend: CompendiumSearchBackend;
  dispose: () => Promise<void>;
}

function resolveRuntimeUrl(relativeOrAbs: string): string {
  if (!relativeOrAbs) return '';
  if (/^(https?:|file:|tauri:|blob:|data:)/i.test(relativeOrAbs)) {
    return relativeOrAbs;
  }
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      return new URL(relativeOrAbs, window.location.href).href;
    } catch {
      return relativeOrAbs;
    }
  }
  return relativeOrAbs;
}

/**
 * Dynamically loads and activates a world's game system via `@delve/sdk` WITHOUT any static import
 * of game-system packages in core/client code.
 *
 * - Reads `entryUrl` / `compendiumUrl` from `PackageHub` catalog (e.g. `./systems/pf2e/index.js`).
 * - Injects shared Vue / `@delve/ui` bridge + SQLite FTS5 / lazy Compendium backend.
 * - Cleans up all system registrations when `dispose()` is called on world close or switch.
 */
export async function loadGameSystemForWorld(
  options: LoadGameSystemOptions,
): Promise<LoadedGameSystemHandle> {
  ensureHostRuntimeBridge();

  const { packageHub, worldId, systemId, storage, getWorldActors, getEncounter, getPlace } =
    options;
  const compendiumBackend = createCompendiumSearchBackend(storage);

  // Disable any previously active system plugin before loading the new world's system
  for (const inst of packageHub.listInstalledByKind('system')) {
    if (inst.active && inst.manifest.id !== systemId) {
      await packageHub.manager.disablePlugin(inst.manifest.id, worldId);
    }
  }

  const catalogEntry = packageHub.getCatalogEntry(systemId);
  const entryUrl = catalogEntry?.entryUrl ? resolveRuntimeUrl(catalogEntry.entryUrl) : '';
  const compendiumUrl = catalogEntry?.compendiumUrl
    ? resolveRuntimeUrl(catalogEntry.compendiumUrl)
    : '';

  let loadedFromBundle = false;

  if (entryUrl) {
    const loader =
      options.importModule ??
      ((url: string) => import(/* @vite-ignore */ url) as Promise<SystemBundleModule>);
    const mod = await loader(entryUrl);
    if (typeof mod?.createSystemPlugin !== 'function') {
      throw new Error(
        `System bundle "${systemId}" at ${entryUrl} does not export createSystemPlugin().`,
      );
    }
    const plugin = mod.createSystemPlugin({
      systemIdOverride: systemId,
      getWorldActors,
      getEncounter,
      getPlace,
      compendiumBackend,
      compendiumUrl,
      fetchImpl: options.fetchImpl,
    });
    await packageHub.manager.hotReloadPlugin(systemId, plugin);
    await packageHub.manager.enablePlugin(systemId, worldId);
    loadedFromBundle = true;
  } else if (packageHub.manager.getPlugin(systemId)) {
    await packageHub.manager.enablePlugin(systemId, worldId);
  }

  return {
    systemId,
    loadedFromBundle,
    compendiumBackend,
    async dispose(): Promise<void> {
      const current = packageHub.manager.getPlugin(systemId);
      if (current?.active) {
        await packageHub.manager.disablePlugin(systemId, worldId);
      }
    },
  };
}
