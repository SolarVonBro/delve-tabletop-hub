#!/usr/bin/env node
/**
 * Builds the optimized color PF2e icon library from `.cache/foundry-pf2e/static/icons`
 * into `.cache/pf2e-icons/` (and writes `manifest.json` with category fallbacks + license texts).
 *
 * Skips Paizo-branded `iconics/` and `pathfinder-society/` artwork while keeping all ~4,780
 * open-source WebP/SVG icons for conditions, spells, equipment, weapons, armor, feats, actions,
 * classes, ancestries, deities, and default category fallbacks.
 *
 * Usage:
 *   node scripts/build-pf2e-icons.mjs [--src .cache/foundry-pf2e/static/icons] [--out .cache/pf2e-icons]
 */
/* global process, console */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SKIPPED_TOP_DIRS = new Set(['iconics', 'pathfinder-society']);
const ALLOWED_EXTS = new Set(['.webp', '.svg', '.png']);

const CATEGORY_FALLBACKS = {
  weapon: 'default-icons/weapon.webp',
  armor: 'default-icons/armor.webp',
  shield: 'default-icons/shield.webp',
  equipment: 'default-icons/equipment.webp',
  rune: 'equipment/runes/fundamental-weapon-runes/weapon-potency.webp',
  consumable: 'default-icons/consumable.webp',
  ammo: 'default-icons/ammo.svg',
  book: 'default-icons/book.svg',
  backpack: 'default-icons/backpack.webp',
  treasure: 'default-icons/treasure.webp',
  spell: 'default-icons/spell.webp',
  spellcastingEntry: 'default-icons/spellcastingEntry.svg',
  feat: 'default-icons/feats.webp',
  ancestry: 'default-icons/ancestry.svg',
  heritage: 'default-icons/heritage.svg',
  background: 'default-icons/background.svg',
  class: 'default-icons/class.svg',
  kit: 'default-icons/kit.svg',
  deity: 'default-icons/deity.svg',
  action: 'default-icons/action.svg',
  condition: 'default-icons/condition.svg',
  effect: 'default-icons/effect.svg',
  affliction: 'default-icons/affliction.svg',
  lore: 'default-icons/lore.svg',
  melee: 'default-icons/melee.svg',
  campaignFeature: 'default-icons/campaignFeature.svg',
  character: 'default-icons/character.svg',
  npc: 'default-icons/npc.svg',
  hazard: 'default-icons/hazard.svg',
  loot: 'default-icons/loot.svg',
  vehicle: 'default-icons/vehicle.svg',
  familiar: 'default-icons/familiar.svg',
  party: 'default-icons/party.svg',
  default: 'default-icons/mystery-man.webp',
};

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

function copyTree(srcDir, dstDir, topLevel, stats) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (topLevel && entry.isDirectory() && SKIPPED_TOP_DIRS.has(entry.name)) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(srcPath, dstPath, false, stats);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) continue;
      fs.copyFileSync(srcPath, dstPath);
      const sz = fs.statSync(srcPath).size;
      stats.files += 1;
      stats.bytes += sz;
    }
  }
}

const args = parseArgs(process.argv.slice(2));
const srcDir = path.resolve(
  ROOT,
  args.src ?? path.join('.cache', 'foundry-pf2e', 'static', 'icons'),
);
const licensesDir = path.resolve(ROOT, '.cache', 'foundry-pf2e', 'static', 'licenses');
const outDir = path.resolve(ROOT, args.out ?? path.join('.cache', 'pf2e-icons'));

if (!fs.existsSync(srcDir)) {
  console.error(
    `[pf2e-icons] source icons not found at ${path.relative(ROOT, srcDir)}. Run "npm run compendium:fetch" first.`,
  );
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const stats = { files: 0, bytes: 0 };
copyTree(srcDir, outDir, true, stats);

// Copy license notices (except iconics-assets.txt since iconics are excluded)
if (fs.existsSync(licensesDir)) {
  const licOut = path.join(outDir, 'licenses');
  fs.mkdirSync(licOut, { recursive: true });
  for (const file of fs.readdirSync(licensesDir)) {
    if (file === 'iconics-assets.txt') continue;
    const p = path.join(licensesDir, file);
    if (fs.statSync(p).isFile()) {
      fs.copyFileSync(p, path.join(licOut, file));
    }
  }
}

// List all condition icons for verification
const conditionsDir = path.join(outDir, 'conditions');
const conditionIcons = fs.existsSync(conditionsDir)
  ? fs
      .readdirSync(conditionsDir)
      .filter((f) => ALLOWED_EXTS.has(path.extname(f).toLowerCase()))
      .sort()
  : [];

const manifest = {
  format: 'delve-pf2e-icons',
  schemaVersion: 1,
  count: stats.files,
  bytes: stats.bytes,
  conditionCount: conditionIcons.length,
  fallbacks: CATEGORY_FALLBACKS,
};
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

const mb = (stats.bytes / (1024 * 1024)).toFixed(2);
console.log(
  `[pf2e-icons] packaged ${stats.files} icons (${mb} MB, ${conditionIcons.length} condition icons) -> ${path.relative(ROOT, outDir)}`,
);
