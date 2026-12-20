#!/usr/bin/env node
/**
 * Build-time Bilingual PF2e Remaster Compendium Compiler.
 * Compiles `dezremon-wiki/public/data/pf2e` (8,041+ RU/EN items & spells + 782 NPCs)
 * and/or raw `foundryvtt/pf2e` JSON packs into a compact Delve Tabletop Hub compendium bundle.
 *
 * Usage:
 *   node scripts/build-pf2e-compendium.mjs --wiki-dir "D:/work/dezremon-wiki/public/data/pf2e" --out "dist/pf2e-compendium.json"
 */
/* global process, console */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--wiki-dir' && argv[i + 1]) args.wikiDir = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const wikiDir = args.wikiDir ?? 'D:/work/dezremon-wiki/public/data/pf2e';
  const outPath =
    args.out ?? path.resolve(process.cwd(), 'packages/system-pf2e/dist/pf2e-compendium.json');

  const itemsIndex = readJsonIfExists(path.join(wikiDir, 'items-index.json')) ?? [];
  const spellsIndex = readJsonIfExists(path.join(wikiDir, 'spells-index.json')) ?? [];
  const npcRefs = readJsonIfExists(path.join(wikiDir, 'npc-references.json'));
  const npcs = Array.isArray(npcRefs?.npcs) ? npcRefs.npcs : [];
  const meta = readJsonIfExists(path.join(wikiDir, 'meta.json')) ?? {};

  const summary = {
    builtAt: new Date().toISOString(),
    sourceVersion: meta.version ?? 'delve-pf2e-remaster',
    counts: {
      items: itemsIndex.length,
      spells: spellsIndex.length,
      npcs: npcs.length,
      total: itemsIndex.length + spellsIndex.length + npcs.length,
    },
    items: itemsIndex,
    spells: spellsIndex,
    npcs,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(summary));
  console.log(
    `[pf2e-compendium] Compiled ${summary.counts.total} bilingual RU/EN records (${summary.counts.items} items, ${summary.counts.spells} spells, ${summary.counts.npcs} NPCs) -> ${outPath}`,
  );
}

main().catch((err) => {
  console.error('[pf2e-compendium] Build failed:', err);
  process.exit(1);
});
