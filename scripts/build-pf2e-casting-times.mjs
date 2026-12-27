#!/usr/bin/env node
/**
 * Builds the compact offline `casting-times.json` sidecar for an existing segmented PF2e
 * compendium whose index predates the exact `ct=` casting-time facet.
 *
 * - Reads only the local index and spell segment files; never rewrites either of them.
 * - Binds the sidecar to the source index `version`, raw-text fingerprint and row count.
 * - Writes nothing when the source compendium or spell data is unavailable.
 *
 * Usage: node scripts/build-pf2e-casting-times.mjs [--dir .cache/pf2e-compendium]
 */
/* global console */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CASTING_TIMES_FORMAT = 'delve-pf2e-casting-times';
export const CASTING_TIMES_SCHEMA_VERSION = 2;
export const CASTING_TIMES_FILE = 'casting-times.json';

export function normalizeCastingTime(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLocaleLowerCase('en');
  if (lower.includes('reaction')) return 'reaction';
  const slug = trimmed
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['\u2018\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || undefined;
}

export function compendiumIndexFingerprint(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c + i), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 + (c << 3), 0x27d4eb2d) >>> 0;
  }
  return [h1, h2, h3, h4].map((part) => part.toString(16).padStart(8, '0')).join('');
}

const UNIT_BY_TOKEN = {
  action: 'action',
  actions: 'action',
  round: 'round',
  rounds: 'round',
  minute: 'minute',
  minutes: 'minute',
  hour: 'hour',
  hours: 'hour',
  day: 'day',
  days: 'day',
  week: 'week',
  weeks: 'week',
};
const UNIT_ORDER = { action: 2, round: 4, minute: 5, hour: 6, day: 7, week: 8 };

function castingTimeOrder(key) {
  if (key === 'free') return { rank: 0, from: 0, to: 0, connector: 0 };
  if (key === 'reaction') return { rank: 1, from: 0, to: 0, connector: 0 };
  const bare = /^(\d+)-(to|or)-(\d+)$/.exec(key);
  if (bare) {
    return {
      rank: 3,
      from: Number(bare[1]),
      to: Number(bare[3]),
      connector: bare[2] === 'to' ? 1 : 2,
    };
  }
  if (/^\d+$/.test(key)) {
    const n = Number(key);
    return { rank: 2, from: n, to: n, connector: 0 };
  }
  const measured =
    /^(\d+)(?:-(to|or)-(\d+))?-(actions?|rounds?|minutes?|hours?|days?|weeks?)$/.exec(key);
  if (measured) {
    const unit = UNIT_BY_TOKEN[measured[4]];
    const from = Number(measured[1]);
    const to = measured[3] ? Number(measured[3]) : from;
    if (unit) {
      return {
        rank: UNIT_ORDER[unit],
        from,
        to,
        connector: measured[2] === 'to' ? 1 : measured[2] === 'or' ? 2 : 0,
      };
    }
  }
  return { rank: 9, from: 0, to: 0, connector: 0 };
}

export function compareCastingTimes(a, b) {
  const oa = castingTimeOrder(a);
  const ob = castingTimeOrder(b);
  return (
    oa.rank - ob.rank ||
    oa.from - ob.from ||
    oa.to - ob.to ||
    oa.connector - ob.connector ||
    a.localeCompare(b)
  );
}

export function generateCastingTimesIndex(compendiumDir) {
  const indexFile = path.join(compendiumDir, 'compendium.json');
  if (!fs.existsSync(indexFile)) return null;
  const rawText = fs.readFileSync(indexFile, 'utf8');
  const index = JSON.parse(rawText);
  if (
    !index ||
    (index.schemaVersion !== 2 && index.schemaVersion !== 3) ||
    !Array.isArray(index.rows) ||
    !Array.isArray(index.segments) ||
    typeof index.version !== 'string'
  ) {
    return null;
  }
  const spellSegments = index.segments.filter((segment) => segment?.category === 'spell');
  if (spellSegments.length === 0) return null;
  const indexIds = new Set();
  const spellIndexIds = [];
  for (const row of index.rows) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0]) return null;
    if (indexIds.has(row[0])) return null;
    indexIds.add(row[0]);
    if (row[2] === 'spell') spellIndexIds.push(row[0]);
  }
  if (spellIndexIds.length === 0) return null;
  const spellIdSet = new Set(spellIndexIds);
  const segmentIds = new Set();
  const timeByEntryId = new Map();
  for (const segment of spellSegments) {
    const file = path.join(compendiumDir, segment.file);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const entry of parsed.entries ?? []) {
      if (!entry || entry.category !== 'spell') continue;
      if (typeof entry.id !== 'string' || !entry.id) return null;
      if (segmentIds.has(entry.id) || !spellIdSet.has(entry.id)) return null;
      segmentIds.add(entry.id);
      const normalized = normalizeCastingTime(entry.system?.time);
      if (normalized) timeByEntryId.set(entry.id, normalized);
    }
  }
  for (const id of spellIndexIds) {
    if (!segmentIds.has(id)) return null;
  }
  const values = [...new Set(timeByEntryId.values())].sort(compareCastingTimes);
  if (values.length === 0) return null;
  const valueCode = new Map(values.map((value, code) => [value, code]));
  const entries = {};
  const absent = [];
  for (const id of spellIndexIds) {
    const time = timeByEntryId.get(id);
    if (!time) {
      absent.push(id);
      continue;
    }
    const code = valueCode.get(time);
    if (code === undefined) return null;
    entries[id] = code;
  }
  absent.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    format: CASTING_TIMES_FORMAT,
    schemaVersion: CASTING_TIMES_SCHEMA_VERSION,
    sourceVersion: index.version,
    sourceFingerprint: compendiumIndexFingerprint(rawText),
    sourceIndexSha256: crypto.createHash('sha256').update(rawText).digest('hex'),
    sourceEntries: index.rows.length,
    values,
    entries,
    absent,
  };
}

export function ensureCastingTimesIndex(compendiumDir, options = {}) {
  const built = generateCastingTimesIndex(compendiumDir);
  if (!built) return null;
  const outFile = options.outFile ?? path.join(compendiumDir, CASTING_TIMES_FILE);
  const next = `${JSON.stringify(built)}\n`;
  if (!options.force && fs.existsSync(outFile)) {
    try {
      const current = fs.readFileSync(outFile, 'utf8');
      if (current === next) return outFile;
    } catch {
      // rewrite below
    }
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, next, 'utf8');
  return outFile;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    if (key === '--force') {
      args.force = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined) continue;
    args[key.slice(2)] = value;
    i++;
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = parseArgs(process.argv.slice(2));
  const defaultDir = ['.cache/pf2e-compendium', 'apps/client/public/systems/pf2e']
    .map((rel) => path.resolve(ROOT, rel))
    .find((dir) => fs.existsSync(path.join(dir, 'compendium.json')));
  const dir = args.dir
    ? path.resolve(process.cwd(), args.dir)
    : (defaultDir ?? path.resolve(ROOT, '.cache/pf2e-compendium'));
  const out = ensureCastingTimesIndex(dir, { force: args.force === true, outFile: args.out });
  if (!out) {
    console.error(`[casting-times] no segmented spell compendium found in ${dir}`);
    process.exitCode = 1;
  } else {
    const parsed = JSON.parse(fs.readFileSync(out, 'utf8'));
    const bytes = fs.statSync(out).size;
    console.log(
      `[casting-times] ${path.relative(ROOT, out)}: ${Object.keys(parsed.entries).length} spells, ` +
        `${parsed.values.length} values, ${bytes} bytes (version ${parsed.sourceVersion})`,
    );
  }
}
