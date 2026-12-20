import type { CatalogPackageEntry, DelvePlugin } from '@delve/sdk';

export const ROLL_TABLES_MODULE_ID = 'delve-roll-tables';
export const CARD_DECKS_MODULE_ID = 'delve-card-decks';

/**
 * Creates a real built-in SDK plugin for bundled optional modules (`delve-roll-tables`, `delve-card-decks`).
 * Both modules are installed in the hub but DISABLED by default per UI_UX_SPEC.md §7.
 * Enabling a module for a world registers its sidebar tab via `ctx.registerSidebarTab(...)`,
 * and disabling it cleans up the tab automatically.
 */
export function createBuiltinModulePlugin(entry: CatalogPackageEntry): DelvePlugin {
  return {
    manifest: {
      id: entry.id,
      name: entry.name,
      version: entry.version,
      kind: 'module',
      minCoreVersion: entry.minCoreVersion,
      description: entry.description,
      author: entry.author,
      homepage: entry.homepage,
      dependencies: { ...entry.dependencies },
      conflicts: [...entry.conflicts],
      permissions: ['ui'],
      entry: './index.js',
      languages: entry.languages.map((lang) => ({ lang, path: `./lang/${lang}.json` })),
    },
    activate(ctx) {
      if (entry.id === ROLL_TABLES_MODULE_ID) {
        ctx.registerSidebarTab({
          id: 'tables',
          label: 'docs.tabs.tables',
          icon: 'dices',
          order: 90,
        });
      } else if (entry.id === CARD_DECKS_MODULE_ID) {
        ctx.registerSidebarTab({
          id: 'cards',
          label: 'docs.tabs.cards',
          icon: 'layers',
          order: 91,
        });
      }
    },
  };
}
