import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

const resolveHere = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Extracts all exported value identifiers from an ES module or source file so the standalone
 * system ESM bundle re-exports them directly from `globalThis.__DELVE_RUNTIME__.<key>` instead
 * of bundling duplicate copies of Vue, `@delve/ui`, `@delve/shared`, or `@delve/sdk`.
 */
async function collectBridgeExports(bridgeKey: 'vue' | 'ui' | 'shared' | 'sdk'): Promise<string[]> {
  if (bridgeKey === 'vue') {
    const mod = await import('vue');
    return Object.keys(mod).filter((k) => k !== 'default' && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k));
  }
  if (bridgeKey === 'shared') {
    const mod = await import('../shared/dist/index.js');
    return Object.keys(mod).filter((k) => k !== 'default' && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k));
  }
  if (bridgeKey === 'sdk') {
    const mod = await import('../sdk/dist/index.js');
    return Object.keys(mod).filter((k) => k !== 'default' && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k));
  }
  // Parse `@delve/ui` value exports from `packages/ui/src/index.ts`
  const uiIndex = readFileSync(resolveHere('../ui/src/index.ts'), 'utf8');
  const names = new Set<string>();
  const defaultAsRe = /export\s*\{\s*default\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  for (const m of uiIndex.matchAll(defaultAsRe)) {
    if (m[1]) names.add(m[1]);
  }
  const blockRe = /export\s*\{([^}]+)\}\s*from/g;
  for (const m of uiIndex.matchAll(blockRe)) {
    const body = m[1] ?? '';
    for (const part of body.split(',')) {
      const clean = part.trim();
      if (!clean || clean.startsWith('type ')) continue;
      const asMatch = clean.match(/as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
      const ident = asMatch ? asMatch[1] : clean;
      if (ident && ident !== 'default' && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(ident)) {
        names.add(ident);
      }
    }
  }
  const constRe = /export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  for (const m of uiIndex.matchAll(constRe)) {
    if (m[1]) names.add(m[1]);
  }
  return Array.from(names).sort();
}

function delveHostRuntimeBridgePlugin(): Plugin {
  const SPECIFIERS: Record<string, 'vue' | 'ui' | 'shared' | 'sdk'> = {
    vue: 'vue',
    '@delve/ui': 'ui',
    '@delve/shared': 'shared',
    '@delve/sdk': 'sdk',
  };
  const cache = new Map<string, string>();

  return {
    name: 'delve-host-runtime-bridge',
    enforce: 'pre',
    resolveId(source) {
      if (source in SPECIFIERS) {
        return `\0delve-bridge:${SPECIFIERS[source]}`;
      }
      return null;
    },
    async load(id) {
      if (!id.startsWith('\0delve-bridge:')) return null;
      const key = id.slice('\0delve-bridge:'.length) as 'vue' | 'ui' | 'shared' | 'sdk';
      const cached = cache.get(key);
      if (cached) return cached;
      const exportsList = await collectBridgeExports(key);
      const lines = [
        `const __rt = (globalThis.__DELVE_RUNTIME__ && globalThis.__DELVE_RUNTIME__.${key}) || {};`,
        ...exportsList.map((name) => `export const ${name} = __rt[${JSON.stringify(name)}];`),
        `export default __rt;`,
      ];
      const code = lines.join('\n');
      cache.set(key, code);
      return code;
    },
  };
}

function inlineSystemCssPlugin(): Plugin {
  return {
    name: 'delve-inline-system-css',
    enforce: 'post',
    generateBundle(_options, bundle) {
      let cssText = '';
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type === 'asset' && fileName.endsWith('.css')) {
          cssText += typeof asset.source === 'string' ? asset.source : '';
          delete bundle[fileName];
        }
      }
      if (!cssText) return;
      const injector =
        `\n;(function(){if(typeof document==='undefined')return;` +
        `var id='delve-system-pf2e-styles';if(document.getElementById(id))return;` +
        `var s=document.createElement('style');s.id=id;s.textContent=${JSON.stringify(cssText)};` +
        `document.head.appendChild(s);})();\n`;
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk' && chunk.isEntry) {
          chunk.code = injector + chunk.code;
        }
      }
    },
  };
}

/**
 * Ships the compendium next to `index.js`: the full segmented build from `npm run compendium:build`
 * (`.cache/pf2e-compendium`, or DELVE_PF2E_COMPENDIUM_DIR) when it exists, otherwise the
 * built-in starter set as a schema-1 file.
 */
function emitCompendiumJsonPlugin(outDir: string): Plugin {
  return {
    name: 'delve-emit-pf2e-compendium',
    async closeBundle() {
      mkdirSync(outDir, { recursive: true });
      const built =
        process.env.DELVE_PF2E_COMPENDIUM_DIR ?? resolveHere('../../.cache/pf2e-compendium');
      if (existsSync(`${built}/compendium.json`)) {
        cpSync(`${built}/compendium.json`, `${outDir}/compendium.json`);
        cpSync(`${built}/compendium`, `${outDir}/compendium`, { recursive: true });
        // Offline sidecar for published indices that predate the exact `ct=` facet.
        // Written straight to the build output so the user's source cache is left untouched.
        const { ensureCastingTimesIndex } = await import(
          '../../scripts/build-pf2e-casting-times.mjs'
        );
        ensureCastingTimesIndex(built, { outFile: `${outDir}/casting-times.json` });
        return;
      }
      const mod = await import('./dist/compendium/coreDataset.js');
      const entries = mod.PF2E_CORE_COMPENDIUM_ENTRIES ?? [];
      writeFileSync(
        `${outDir}/compendium.json`,
        JSON.stringify({ format: 'delve-pf2e-compendium', schemaVersion: 1, entries }),
        'utf8',
      );
    },
  };
}

/**
 * Ships the compiled color PF2e icon pack next to `index.js` (`apps/client/public/systems/pf2e/icons/`).
 * Prefers `.cache/pf2e-icons` built by `npm run icons:build`; falls back gracefully if absent (CI unit runs).
 */
function emitIconsPlugin(outDir: string): Plugin {
  return {
    name: 'delve-emit-pf2e-icons',
    closeBundle() {
      const built = process.env.DELVE_PF2E_ICONS_DIR ?? resolveHere('../../.cache/pf2e-icons');
      if (!existsSync(`${built}/manifest.json`)) return;
      mkdirSync(`${outDir}/icons`, { recursive: true });
      cpSync(built, `${outDir}/icons`, { recursive: true });
    },
  };
}

const OUT_DIR = resolveHere('../../apps/client/public/systems/pf2e');

export default defineConfig({
  plugins: [
    delveHostRuntimeBridgePlugin(),
    vue(),
    inlineSystemCssPlugin(),
    emitCompendiumJsonPlugin(OUT_DIR),
    emitIconsPlugin(OUT_DIR),
  ],
  build: {
    target: 'es2022',
    outDir: OUT_DIR,
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: resolveHere('./src/bundleEntry.ts'),
      formats: ['es'],
      fileName: () => 'index.js',
    },
    sourcemap: false,
  },
});
