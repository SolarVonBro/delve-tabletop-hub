#!/usr/bin/env node
/**
 * Builds the full PF2e compendium from `foundryvtt/pf2e` packs plus the Russian overlay of the
 * Delve Wiki dataset, in the segmented format read by the PF2e system bundle:
 *
 *   <out>/compendium.json          — index: one compact row per entry (names, level, traits…)
 *   <out>/compendium/<cat>-NNN.json — segments with full entries, fetched on demand
 *   <out>/compendium/licenses/      — OGL 1.0a and ORC texts shipped with the source data
 *
 * Only documents Foundry marks as open content (`publication.license` ORC or OGL) are taken;
 * iconic and pregenerated characters, macros, journals, tables and card decks are skipped.
 * Every entry is instantiated once through the Delve data models, so the client never receives
 * an entry it cannot import.
 *
 * Usage (after `npm run build -w @delve/system-pf2e` or `tsc -b packages/system-pf2e`):
 *   node scripts/build-pf2e-compendium.mjs [--packs <foundry>/packs/pf2e] [--wiki-dir <dir>]
 *        [--wiki-url <url>] [--out .cache/pf2e-compendium]
 *
 * Sources default to `.cache/foundry-pf2e/packs/pf2e` and the env vars DELVE_WIKI_PF2E_DIR /
 * DELVE_WIKI_PF2E_URL; without a wiki source the entries keep English names only.
 */
/* global process, console, fetch */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
import { Buffer } from 'node:buffer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SKIPPED_PACKS = new Set([
  'iconics',
  'paizo-pregens',
  'macros',
  'action-macros',
  'journals',
  'rollable-tables',
  'criticaldeck',
  'pathfinder-society-boons',
]);

const SEGMENT_BYTES = 1_500_000;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key.startsWith('--') || value === undefined) continue;
    args[key.slice(2)] = value;
    i++;
  }
  return args;
}

function walkJson(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walkJson(p, out);
    else if (name.endsWith('.json') && !name.startsWith('_')) out.push(p);
  }
  return out;
}

async function readWikiFile(source, name) {
  if (!source) return null;
  if (source.dir) {
    const p = path.join(source.dir, name);
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  }
  const res = await fetch(new URL(name, source.url.endsWith('/') ? source.url : `${source.url}/`));
  return res.ok ? res.json() : null;
}

async function loadOverlay(source) {
  const byId = new Map();
  const npcById = new Map();
  const abilityBySlug = new Map();
  if (!source) return { overlay: { byId, npcById, abilityBySlug }, version: '' };

  const merge = (id, patch) => {
    if (!id) return;
    byId.set(id, { ...byId.get(id), ...patch });
  };
  for (const [index, desc] of [
    ['items-index.json', 'items-desc-ru.json'],
    ['spells-index.json', 'spells-desc-ru.json'],
  ]) {
    const rows = (await readWikiFile(source, index)) ?? [];
    const descs = (await readWikiFile(source, desc)) ?? {};
    for (const row of rows) {
      merge(row.id, {
        ...(row.ru && row.ru !== row.en ? { name: row.ru } : {}),
        ...(descs[row.id] ? { desc: descs[row.id] } : {}),
      });
    }
  }
  const glossary = (await readWikiFile(source, 'npc-glossary.json')) ?? {};
  for (const a of glossary.abilities ?? []) {
    if (a.slug && a.nameRu)
      abilityBySlug.set(a.slug, { name: a.nameRu, desc: a.descRu || undefined });
  }
  for (const c of [...(glossary.conditions ?? []), ...(glossary.effects ?? [])]) {
    merge(c.id, {
      ...(c.nameRu ? { name: c.nameRu } : {}),
      ...(c.descRu ? { desc: c.descRu } : {}),
    });
  }
  const npcs = (await readWikiFile(source, 'npc-references.json'))?.npcs ?? [];
  for (const n of npcs) {
    const id = String(n.uuid ?? '')
      .split('.')
      .pop();
    if (!id) continue;
    const itemNames = new Map();
    for (const it of [...(n.strikes ?? []), ...(n.abilitiesList ?? []), ...(n.equipment ?? [])]) {
      if (it.nameEn && it.name && it.name !== it.nameEn) itemNames.set(it.nameEn, it.name);
    }
    npcById.set(id, { ...(n.nameRu ? { name: n.nameRu } : {}), itemNames });
  }
  const meta = (await readWikiFile(source, 'meta.json')) ?? {};
  return { overlay: { byId, npcById, abilityBySlug }, version: String(meta.version ?? 'wiki') };
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function compactEmbedded(pf2e, item, byId, stats) {
  const { sourceRef, ...plain } = item;
  if (!sourceRef) return item;
  const ref = byId.get(sourceRef);
  if (!ref || ref.documentType !== 'Item') return plain;
  const derived = pf2e.embeddedFromEntry(ref, { ...plain, system: {} }).system;
  const diff = {};
  for (const key of new Set([...Object.keys(plain.system), ...Object.keys(derived)])) {
    if (!(key in plain.system)) return plain;
    if (stableStringify(plain.system[key]) !== stableStringify(derived[key])) {
      diff[key] = plain.system[key];
    }
  }
  const compact = { ...plain, sourceRef, compact: true, system: diff };
  const expanded = pf2e.embeddedFromEntry(ref, { ...plain, system: diff });
  if (stableStringify(expanded.system) !== stableStringify(plain.system)) return plain;
  if (stableStringify(diff).length > stableStringify(plain.system).length / 2) return plain;
  stats.compacted++;
  return compact;
}

function gitShortHead(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', '--short=10', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const packsDir = path.resolve(ROOT, args.packs ?? '.cache/foundry-pf2e/packs/pf2e');
  const outDir = path.resolve(ROOT, args.out ?? '.cache/pf2e-compendium');
  const wikiDir = args['wiki-dir'] ?? process.env.DELVE_WIKI_PF2E_DIR;
  const wikiUrl = args['wiki-url'] ?? process.env.DELVE_WIKI_PF2E_URL;
  const wikiSource = wikiDir
    ? { dir: path.resolve(ROOT, wikiDir) }
    : wikiUrl
      ? { url: wikiUrl }
      : null;

  if (!fs.existsSync(packsDir)) {
    throw new Error(
      `Foundry packs not found: ${packsDir} (clone foundryvtt/pf2e into .cache first)`,
    );
  }
  const distIndex = path.join(ROOT, 'packages/system-pf2e/dist/index.js');
  if (!fs.existsSync(distIndex)) {
    throw new Error(
      'packages/system-pf2e/dist is missing: run `tsc -b packages/system-pf2e` first',
    );
  }
  const pf2e = await import(pathToFileURL(distIndex).href);
  const { overlay, version: wikiVersion } = await loadOverlay(wikiSource);
  const validator = new pf2e.Pf2eBilingualCompendium();

  const entries = [];
  const usedIds = new Set();
  const stats = { read: 0, skipped: 0, repaired: 0, dropped: 0, ru: 0, compacted: 0 };

  const validate = (entry) => {
    validator.instantiateDocument(entry, 'en');
    if (entry.nameRu !== entry.nameEn) validator.instantiateDocument(entry, 'ru');
  };

  for (const pack of fs.readdirSync(packsDir).sort()) {
    if (SKIPPED_PACKS.has(pack)) continue;
    const dir = path.join(packsDir, pack);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const file of walkJson(dir)) {
      stats.read++;
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      let entry = pf2e.mapFoundryDocument(doc, { pack, overlay });
      if (!entry) {
        stats.skipped++;
        continue;
      }
      if (usedIds.has(entry.id)) entry = { ...entry, id: `fvtt-${pack}-${doc._id}` };
      try {
        validate(entry);
      } catch {
        // Keep the entry with whatever embedded items validate on their own.
        const items = (entry.embeddedItems ?? []).filter((ei) => {
          try {
            pf2e.createPf2eItem(ei.type, ei.name, ei.system);
            return true;
          } catch {
            return false;
          }
        });
        const repaired = { ...entry, embeddedItems: items };
        try {
          validate(repaired);
          entry = repaired;
          stats.repaired++;
        } catch (err) {
          stats.dropped++;
          if (stats.dropped <= 15) {
            console.warn(`[pf2e-compendium] dropped ${pack}/${doc.name}: ${err.message}`);
          }
          continue;
        }
      }
      if (entry.nameRu !== entry.nameEn) stats.ru++;
      usedIds.add(entry.id);
      entries.push(entry);
    }
  }

  // NPCs carry copies of spells, gear and glossary abilities: keep a reference plus the changed
  // fields whenever expanding it gives back exactly the same item.
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry.embeddedItems?.length) continue;
    entries[i] = {
      ...entry,
      embeddedItems: entry.embeddedItems.map((ei) => compactEmbedded(pf2e, ei, byId, stats)),
    };
  }

  // Segments: one category per file, sorted by name, split by size.
  const byCategory = new Map();
  for (const e of entries) {
    const list = byCategory.get(e.category) ?? [];
    list.push(e);
    byCategory.set(e.category, list);
  }
  const sources = [];
  const sourceIndex = new Map();
  const segments = [];
  const rows = [];
  const segDir = path.join(outDir, 'compendium');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(segDir, { recursive: true });

  for (const category of [...byCategory.keys()].sort()) {
    const list = byCategory.get(category).sort((a, b) => a.nameEn.localeCompare(b.nameEn));
    let chunk = [];
    let chunkBytes = 0;
    const flush = () => {
      if (chunk.length === 0) return;
      const n = segments.filter((s) => s.category === category).length;
      const file = `compendium/${category}-${String(n).padStart(3, '0')}.json`;
      const body = JSON.stringify({
        format: 'delve-pf2e-compendium-segment',
        schemaVersion: 2,
        entries: chunk,
      });
      fs.writeFileSync(path.join(outDir, file), body);
      const segment = segments.length;
      segments.push({ file, category, count: chunk.length, bytes: Buffer.byteLength(body) });
      for (const e of chunk) {
        if (!sourceIndex.has(e.source)) {
          sourceIndex.set(e.source, sources.length);
          sources.push(e.source);
        }
        rows.push(pf2e.toIndexRow(e, segment, sourceIndex.get(e.source)));
      }
      chunk = [];
      chunkBytes = 0;
    };
    for (const e of list) {
      const size = JSON.stringify(e).length;
      if (chunkBytes + size > SEGMENT_BYTES) flush();
      chunk.push(e);
      chunkBytes += size;
    }
    flush();
  }

  const counts = Object.fromEntries([...byCategory].map(([k, v]) => [k, v.length]));
  const foundryRev = gitShortHead(path.resolve(packsDir, '..', '..'));
  const version = `foundry-${foundryRev}${wikiVersion ? `+ru-${wikiVersion}` : ''}`;
  const index = {
    format: 'delve-pf2e-compendium',
    schemaVersion: 2,
    version,
    builtAt: new Date().toISOString(),
    counts,
    sources,
    segments,
    rows,
  };
  fs.writeFileSync(path.join(outDir, 'compendium.json'), JSON.stringify(index));

  const licenseSrc = path.resolve(packsDir, '..', '..', 'static', 'licenses');
  const licenseOut = path.join(segDir, 'licenses');
  fs.mkdirSync(licenseOut, { recursive: true });
  for (const name of ['OpenGameLicense.md', 'ORCLicense.md']) {
    const src = path.join(licenseSrc, name);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(licenseOut, name));
  }
  fs.writeFileSync(
    path.join(licenseOut, 'NOTICE.txt'),
    [
      'Pathfinder Second Edition game content in this compendium comes from the',
      `foundryvtt/pf2e system data (revision ${foundryRev}), limited to documents marked`,
      'as ORC or OGL 1.0a open content. Russian names and texts come from the Delve Wiki',
      'dataset. Pathfinder is a registered trademark of Paizo Inc.; this product is not',
      'published, endorsed, or specifically approved by Paizo Inc.',
      '',
    ].join('\n'),
  );

  const indexBytes = fs.statSync(path.join(outDir, 'compendium.json')).size;
  const segBytes = segments.reduce((sum, s) => sum + s.bytes, 0);
  console.log(
    `[pf2e-compendium] ${entries.length} entries (${stats.ru} with Russian names) from ${stats.read} documents; ` +
      `skipped ${stats.skipped}, repaired ${stats.repaired}, dropped ${stats.dropped}; ` +
      `${stats.compacted} NPC items stored as references.`,
  );
  console.log(
    `[pf2e-compendium] index ${(indexBytes / 1e6).toFixed(1)} MB, ${segments.length} segments ` +
      `${(segBytes / 1e6).toFixed(1)} MB -> ${path.relative(ROOT, outDir)} (version ${version})`,
  );
}

main().catch((err) => {
  console.error('[pf2e-compendium] Build failed:', err);
  process.exit(1);
});
