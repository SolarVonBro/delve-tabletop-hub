import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasIcon } from '@delve/ui';
import { parse } from '@vue/compiler-sfc';
import { describe, expect, it } from 'vitest';

/**
 * Interface rules from AGENTS.md and docs/DELVE_DESIGN_AND_FEATURES.md, checked on every test run:
 * - never an emoji (or a pictographic symbol used as an icon) anywhere in the app;
 * - new screens have no hard-coded text: everything goes through i18n keys;
 * - every icon name written in a template or data exists in the @delve/ui registry.
 */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'src-tauri' || name.startsWith('.'))
      continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const rel = (f: string) => relative(ROOT, f).split(sep).join('/');
const SOURCE_DIRS = [
  ...readdirSync(join(ROOT, 'apps')).map((a) => join(ROOT, 'apps', a, 'src')),
  ...readdirSync(join(ROOT, 'packages')).map((p) => join(ROOT, 'packages', p, 'src')),
].filter((d) => {
  try {
    return statSync(d).isDirectory();
  } catch {
    return false;
  }
});
const SOURCES = SOURCE_DIRS.flatMap((d) => walk(d))
  .filter((f) => /\.(ts|vue|css|html|json)$/.test(f) && !/\.test\.ts$/.test(f))
  .concat(join(ROOT, 'apps/client/index.html'));

/**
 * Emoji and pictographic symbols that people use as icons: emoji blocks, misc technical (pause, play),
 * geometric shapes (triangles, circles), misc symbols and dingbats (check marks, crosses), supplemental
 * arrows and the emoji variation selector. Typographic arrows and punctuation stay allowed.
 */
const PICTOGRAPH =
  /[\u{1F000}-\u{1FAFF}\u2300-\u23FF\u25A0-\u25FF\u2600-\u27BF\u27F0-\u27FF\u2900-\u297F\u2B00-\u2BFF]|\uFE0F/u;

/** Screens written before phase 15; they are rebuilt in phases 16-18 and leave this list then. */
const LEGACY_VUE = new Set([
  'apps/client/src/components/DelveSyncModal.vue',
  'apps/client/src/components/Dice3dOverlay.vue',
  'apps/client/src/components/LobbyModal.vue',
  'apps/client/src/components/ModulesAndImportModal.vue',
  'apps/client/src/components/RuleBuilderModal.vue',
]);

/** Attributes that carry visible or spoken text. */
const TEXT_ATTRS = new Set([
  'title',
  'placeholder',
  'label',
  'aria-label',
  'alt',
  'description',
  'hint',
  'error',
  'text',
  'heading',
]);
const LETTER = /\p{L}/u;

interface AstNode {
  type: number;
  tag?: string;
  content?: string;
  props?: { type: number; name: string; value?: { content: string } }[];
  children?: AstNode[];
  loc: { start: { line: number } };
}

function walkAst(node: AstNode, visit: (n: AstNode) => void): void {
  visit(node);
  for (const child of node.children ?? []) walkAst(child, visit);
}

const vueFiles = SOURCES.filter((f) => f.endsWith('.vue'));

describe('interface guards', () => {
  it('has no emoji or pictographic icons in any source', () => {
    const hits: string[] = [];
    for (const file of SOURCES) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (PICTOGRAPH.test(line))
            hits.push(`${rel(file)}:${i + 1}: ${line.trim().slice(0, 80)}`);
        });
    }
    expect(hits).toEqual([]);
  });

  it('keeps the legacy list honest (every entry still exists)', () => {
    const all = new Set(vueFiles.map(rel));
    expect([...LEGACY_VUE].filter((f) => !all.has(f))).toEqual([]);
  });

  it('new Vue files have no hard-coded text in templates', () => {
    const hits: string[] = [];
    for (const file of vueFiles) {
      const name = rel(file);
      if (LEGACY_VUE.has(name)) continue;
      const { descriptor } = parse(readFileSync(file, 'utf8'), { filename: file });
      const ast = descriptor.template?.ast as AstNode | undefined;
      if (!ast) continue;
      walkAst(ast, (n) => {
        if (n.type === 2 && n.content && LETTER.test(n.content)) {
          hits.push(`${name}:${n.loc.start.line}: text "${n.content.trim().slice(0, 40)}"`);
        }
        for (const p of n.props ?? []) {
          if (p.type === 6 && TEXT_ATTRS.has(p.name) && p.value && LETTER.test(p.value.content)) {
            hits.push(`${name}:${n.loc.start.line}: ${p.name}="${p.value.content.slice(0, 40)}"`);
          }
        }
      });
    }
    expect(hits).toEqual([]);
  });

  it('new Vue files keep Russian text in dictionaries, not in code', () => {
    const hits: string[] = [];
    for (const file of vueFiles) {
      const name = rel(file);
      if (LEGACY_VUE.has(name)) continue;
      const { descriptor } = parse(readFileSync(file, 'utf8'), { filename: file });
      const code = (descriptor.scriptSetup?.content ?? '') + (descriptor.script?.content ?? '');
      const stripped = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      if (/[\u0400-\u04FF]/.test(stripped)) hits.push(name);
    }
    expect(hits).toEqual([]);
  });

  it('every icon name used in templates and data exists', () => {
    const missing = new Set<string>();
    // Static attributes only (a leading ":" means a bound expression, checked through the data below).
    const ICON_ATTR =
      /(?<![:\w-])(?:icon|icon-end|iconEnd)="([a-z0-9:-]+)"|<DuiIcon[^>]*?(?<![:\w-])name="([a-z0-9:-]+)"/g;
    const ICON_DATA = /\bicon:\s*'([a-z0-9:-]+)'/g;
    const ICON_TERNARY = /:(?:name|icon)="[^"]*\?\s*'([a-z0-9:-]+)'\s*:\s*'([a-z0-9:-]+)'"/g;
    const scope = SOURCES.filter(
      (f) =>
        /\.(vue|ts)$/.test(f) &&
        (f.includes(`${sep}client${sep}`) || f.includes(`${sep}ui${sep}src${sep}`)),
    );
    for (const file of scope) {
      const text = readFileSync(file, 'utf8');
      for (const re of [ICON_ATTR, ICON_DATA, ICON_TERNARY]) {
        for (const m of text.matchAll(re)) {
          for (const name of m.slice(1))
            if (name && !hasIcon(name)) missing.add(`${rel(file)}: ${name}`);
        }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('every var(--dui-*) CSS custom property exists in packages/ui/src/styles/tokens.css', () => {
    const tokensCss = readFileSync(join(ROOT, 'packages/ui/src/styles/tokens.css'), 'utf8');
    const declared = new Set([...tokensCss.matchAll(/(--dui-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
    const hits: string[] = [];
    const cssScope = SOURCES.filter((f) => /\.(vue|css|ts)$/.test(f));
    for (const file of cssScope) {
      const text = readFileSync(file, 'utf8');
      const localDeclared = new Set(
        [...text.matchAll(/(--dui-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!),
      );
      for (const m of text.matchAll(/var\((--dui-[a-z0-9-]+)(?=[,)\s])/g)) {
        const name = m[1]!;
        if (!declared.has(name) && !localDeclared.has(name)) {
          hits.push(`${rel(file)}: ${name}`);
        }
      }
    }
    expect([...new Set(hits)]).toEqual([]);
  });

  it('a drop zone keeps the drop to itself', () => {
    // Zones are nested (slot, tab, sheet, window, canvas): a drop that travels on is handled several times.
    // A `.capture` listener that only turns a highlight off does not handle the drop; the one of a sheet
    // stops what it takes: a thing for the owner of the sheet, which takes nothing itself
    const isHighlightOff = (zone: string): boolean =>
      /^@drop\.capture="(\w+ = false|onForeignDrop)"$/.test(zone);
    const hits = vueFiles
      .filter((file) => !file.endsWith('GameWorkspace.vue'))
      .flatMap((file) =>
        [...readFileSync(file, 'utf8').matchAll(/@drop(?![-a-z])[.a-z]*(="[^"]*")?/g)]
          .filter(([zone]) => !/^[^=]*\.(stop|self)\b/.test(zone) && !isHighlightOff(zone))
          .map(([zone]) => `${rel(file)}: ${zone}`),
      );
    expect(hits).toEqual([]);
  });

  it('reads system settings by the id of the world system, never by a literal PF2e id', () => {
    // The bundled system is registered under the id of its package, so a literal id silently reads nothing
    const hits = walk(join(ROOT, 'apps/client/src'))
      .filter((f) => /\.(ts|vue)$/.test(f) && !f.endsWith('.test.ts'))
      .filter((f) => readFileSync(f, 'utf8').includes('delve.system.pf2e'))
      .map(rel);
    expect(hits).toEqual([]);
  });
});
