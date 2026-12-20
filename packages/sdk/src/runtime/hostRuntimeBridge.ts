/**
 * Shared Host Runtime Bridge (`globalThis.__DELVE_RUNTIME__`).
 *
 * Dynamically loaded GameSystemPlugin ESM bundles (e.g., `./systems/pf2e/index.js`) do NOT bundle
 * their own copies of Vue, `@delve/ui`, `@delve/shared`, or `@delve/sdk`. Instead, the host client
 * registers its live module singletons here once on boot so system sheets share the exact same Vue
 * reactivity, `provide`/`inject` symbols (`I18N_KEY`, `WINDOWS_KEY`, `PREFS_KEY`), and `@delve/ui`
 * components as the host application.
 */
export interface DelveHostRuntimeBridge {
  vue: Record<string, unknown>;
  ui: Record<string, unknown>;
  shared: Record<string, unknown>;
  sdk: Record<string, unknown>;
}

const BRIDGE_GLOBAL_KEY = '__DELVE_RUNTIME__';

export function registerHostRuntimeBridge(bridge: DelveHostRuntimeBridge): void {
  (globalThis as Record<string, unknown>)[BRIDGE_GLOBAL_KEY] = bridge;
}

export function getHostRuntimeBridge(): DelveHostRuntimeBridge | null {
  const val = (globalThis as Record<string, unknown>)[BRIDGE_GLOBAL_KEY];
  if (!val || typeof val !== 'object') return null;
  return val as DelveHostRuntimeBridge;
}
