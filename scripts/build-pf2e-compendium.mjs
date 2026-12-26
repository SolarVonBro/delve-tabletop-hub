#!/usr/bin/env node
/**
 * Builds the full PF2e compendium from `foundryvtt/pf2e` packs plus the combined Russian
 * translation pipeline:
 *   1. Delve Wiki dataset (`--wiki-dir` / `DELVE_WIKI_PF2E_DIR` / `DELVE_WIKI_PF2E_URL`)
 *   2. Open community Babele translation module `StompingRhino/pf2ru-translation`
 *      (`--babele-dir` / `PF2E_BABELE_DIR` / `.cache/pf2ru-translation`, ORC + OGL)
 *   3. Base `foundryvtt/pf2e` open-content packs (ORC + OGL, English fallback)
 *
 * Output format (Schema 3, segmented for instant Web Worker & SQLite FTS5 loading):
 *   <out>/compendium.json                     — compact index (names, level, traits, imgs, facets, RU trait labels)
 *   <out>/compendium/<cat>-NNN.json           — segments with full entries, fetched on demand
 *   <out>/compendium/extras-tables-decks.json — optional Rollable Tables & Critical Hit/Fumble Decks
 *   <out>/compendium/licenses/                — OGL 1.0a, ORC and attribution notices
 *
 * Only documents Foundry marks as open content (`publication.license` ORC or OGL) are taken;
 * iconic and pregenerated characters, macros, journals and PFS boons are skipped.
 * Every entry is instantiated once through the Delve data models, so the client never receives
 * an entry it cannot import.
 *
 * Usage (after `tsc -b packages/system-pf2e`):
 *   node scripts/build-pf2e-compendium.mjs [--packs <foundry>/packs/pf2e]
 *        [--wiki-dir <dir>] [--wiki-url <url>] [--babele-dir <dir>] [--out .cache/pf2e-compendium]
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
]);

const SEGMENT_BYTES = 1_500_000;

/**
 * The Russian texts point to documents by id (`Item.kWc1fhmv9LBiTuei`), often without a label: Foundry
 * reads the name at run time, a card of ours would show the id. The packs of the system name the document
 * itself (`Item.Grabbed`), so the ids become names, and the link gets the label in its language.
 */
function nameLinks(entries, names, canonicalPack) {
  const LINK =
    /@UUID\[Compendium\.pf2e\.([a-z0-9-]+)\.(?:([A-Z][A-Za-z]+)\.)?([^\]]+)\](\{[^}]*\})?/g;
  let named = 0;
  const fix = (text, key) =>
    text.replace(LINK, (full, pack, type, target, label) => {
      const doc = names.get(`${canonicalPack(pack)}/${target}`);
      if (!doc) return full;
      const ru = key === 'descRu' || (key !== 'descEn' && /[а-яё]/i.test(text));
      const title = ru ? doc.ru : doc.en;
      const ref = doc.byIdOnly || /[[\]]/.test(doc.en) ? target : doc.en;
      const shown = label ?? (title === ref ? '' : `{${title}}`);
      const link = `@UUID[Compendium.pf2e.${pack}.${type ?? doc.type}.${ref}]${shown}`;
      if (link !== full) named++;
      return link;
    });
  const walk = (value, key) => {
    if (typeof value === 'string') return value.includes('@UUID[') ? fix(value, key) : value;
    if (Array.isArray(value)) return value.map((v) => walk(v, key));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
  };
  for (let i = 0; i < entries.length; i++) entries[i] = walk(entries[i], '');
  return named;
}

const CONDITION_ALIASES = {
  grappled: 'Grabbed',
  paralysed: 'Paralyzed',
  fatigue: 'Fatigued',
  confusion: 'Confused',
  'flat-footed': 'Off-Guard',
};
const conditionName = (raw) =>
  CONDITION_ALIASES[raw.trim().toLowerCase()] ??
  raw.trim().replace(/(^|[\s-])([a-z])/g, (_, before, letter) => before + letter.toUpperCase());

/**
 * The translation module has short links of its own (`@Condition[Grabbed]{...}`, `@SpellLink[id]{...}`), which
 * nothing but the module reads: they become the links of the system. `@Embed` shows the text of another
 * document, so that text takes its place.
 */
function plainLinks(entries) {
  const byDoc = new Map(entries.map((e) => [e.id.slice(e.id.lastIndexOf('-') + 1), e]));
  let count = 0;
  const fix = (text, ru, depth = 0) =>
    text
      .replace(/<p>\s*(@Embed\[[^\]]+\])\s*<\/p>/g, '$1')
      .replace(
        /@(Condition|SpellLink|ItemLink|Unit|Counteract|Embed)\[([^\]]+)\](?:\{([^}]*)\})?/g,
        (full, kind, target, label) => {
          const shown = label === undefined ? '' : `{${label}}`;
          let out = full;
          if (kind === 'Condition') {
            out = `@UUID[Compendium.pf2e.conditionitems.Item.${conditionName(target)}]${shown}`;
          } else if (kind === 'SpellLink')
            out = `@UUID[Compendium.pf2e.spells-srd.Item.${target}]${shown}`;
          else if (kind === 'ItemLink')
            out = `@UUID[Compendium.pf2e.equipment-srd.Item.${target}]${shown}`;
          else if (kind === 'Unit') out = label ?? full;
          else if (kind === 'Counteract') {
            const mod = /^mod:(\d+)/.exec(target)?.[1];
            const name = label ?? (ru ? 'Нейтрализация' : 'Counteract');
            out = mod
              ? `[[/r 1d20+${mod} #${ru ? 'Нейтрализация' : 'Counteract'}]]{${name}}`
              : name;
          } else if (depth < 2) {
            const doc = byDoc.get(target.split(' ')[0].split('.').at(-1));
            const body = doc && ((ru && doc.descRu) || doc.descEn);
            if (body) out = fix(body, ru, depth + 1);
          }
          if (out !== full) count++;
          return out;
        },
      );
  const SHORT = /@(?:Condition|SpellLink|ItemLink|Unit|Counteract|Embed)\[/;
  const walk = (value, key) => {
    if (typeof value === 'string') {
      return SHORT.test(value) ? fix(value, key !== 'descEn' && /[а-яё]/i.test(value)) : value;
    }
    if (Array.isArray(value)) return value.map((v) => walk(v, key));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
  };
  for (let i = 0; i < entries.length; i++) entries[i] = walk(entries[i], '');
  return count;
}

const LOCALIZED = /@Localize\[([^\]]+)\]/g;

/**
 * Common abilities of monsters are written once, in the language file (`@Localize[PF2E.NPC.Abilities...]`),
 * and Foundry reads them at run time. The client has no such file, so the text takes the place of the key.
 */
function expandTexts(entries, langs, stats) {
  const expand = (text, ru, depth = 0) =>
    text.replace(/<p>\s*(@Localize\[[^\]]+\])\s*<\/p>/g, '$1').replace(LOCALIZED, (full, key) => {
      const found = (ru && langs.ru(key.trim())) || langs.en(key.trim());
      if (depth === 0) stats[found ? 'localized' : 'notLocalized']++;
      if (!found) return full;
      return depth < 3 ? expand(found, ru, depth + 1) : found;
    });
  /** The text is nothing but keys: it exists in Russian as soon as the keys do. */
  const translated = (text) => {
    const keys = [...text.matchAll(LOCALIZED)].map(([, key]) => key.trim());
    const rest = text
      .replace(LOCALIZED, '')
      .replace(/<[^>]*>/g, '')
      .trim();
    return keys.length > 0 && !rest && keys.every((key) => langs.ru(key)) ? expand(text, true) : '';
  };
  const walk = (value, key) => {
    if (typeof value === 'string') {
      return value.includes('@Localize[') ? expand(value, /Ru$/.test(key)) : value;
    }
    if (Array.isArray(value)) return value.map((v) => walk(v, key));
    if (!value || typeof value !== 'object') return value;
    const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
    for (const [en, ru] of [
      ['descEn', 'descRu'],
      ['description', 'descriptionRu'],
    ]) {
      if (typeof value[en] !== 'string' || value[ru]) continue;
      const text = translated(value[en]);
      if (text) out[ru] = text;
    }
    return out;
  };
  for (let i = 0; i < entries.length; i++) entries[i] = walk(entries[i], '');
}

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

function nonEmpty(v) {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

async function loadWikiOverlay(source) {
  const byId = new Map();
  const npcById = new Map();
  const abilityBySlug = new Map();
  const traitLabels = new Map();
  if (!source) return { byId, npcById, abilityBySlug, traitLabels, version: '' };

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

  // Extract Delve Wiki curated Russian trait translations
  const meta = (await readWikiFile(source, 'meta.json')) ?? {};
  const npcMeta = (await readWikiFile(source, 'npc-meta.json')) ?? {};
  for (const dict of [
    meta.traits,
    npcMeta.creatureTraits,
    npcMeta.weaponTraits,
    npcMeta.actionTraits,
  ]) {
    if (!dict || typeof dict !== 'object') continue;
    for (const [slug, val] of Object.entries(dict)) {
      const ru = typeof val === 'string' ? nonEmpty(val) : nonEmpty(val?.ru);
      if (ru) traitLabels.set(slug.toLowerCase(), ru);
    }
  }

  return {
    byId,
    npcById,
    abilityBySlug,
    traitLabels,
    version: String(meta.version ?? 'wiki'),
  };
}

/** Packs of items and journals: what they call by the name of a creature is something else. */
function packsWithoutActors(pf2e, packsDir) {
  const packs = new Set();
  for (const pack of fs.readdirSync(packsDir)) {
    const dir = path.join(packsDir, pack);
    if (!fs.statSync(dir).isDirectory()) continue;
    const isActor = (file) =>
      pf2e.FOUNDRY_ACTOR_TYPES.has(JSON.parse(fs.readFileSync(file, 'utf8')).type);
    if (!walkJson(dir).some(isActor)) packs.add(pf2e.canonicalFoundryPack(pack));
  }
  return packs;
}

function loadBabeleOverlay(pf2e, babeleDir, foundryEnLangPath, withoutActors) {
  const babeleByPackAndName = new Map();
  const babeleByName = new Map();
  const babeleActorByName = new Map();
  const traitLabels = new Map();
  if (!babeleDir || !fs.existsSync(babeleDir)) {
    return {
      babeleByPackAndName,
      babeleByName,
      babeleActorByName,
      traitLabels,
      version: '',
      packCount: 0,
    };
  }

  const packsDir = path.join(babeleDir, 'generated', 'data', 'community', 'pf2e', 'packs');
  let packCount = 0;
  if (fs.existsSync(packsDir)) {
    for (const file of fs.readdirSync(packsDir).sort()) {
      if (!file.endsWith('.json') || file.includes('_packs-folders')) continue;
      const rawPack = file.replace(/^pf2e\./, '').replace(/\.json$/, '');
      const canonPack = pf2e.canonicalFoundryPack(rawPack);
      const data = JSON.parse(fs.readFileSync(path.join(packsDir, file), 'utf8'));
      const entries = data?.entries;
      if (!entries || typeof entries !== 'object') continue;
      packCount++;
      for (const [enName, raw] of Object.entries(entries)) {
        if (!raw || typeof raw !== 'object') continue;
        const lower = enName.trim().toLowerCase();
        if (!lower) continue;
        const name = nonEmpty(raw.name);
        const desc = nonEmpty(raw.description) ?? nonEmpty(raw.actorDescription);
        const disable = nonEmpty(raw.disable);
        const routine = nonEmpty(raw.routine);
        const reset = nonEmpty(raw.reset);
        const stealthDetails = nonEmpty(raw.stealthDetails);
        const blurb = nonEmpty(raw.blurb);
        let items;
        if (raw.items && typeof raw.items === 'object') {
          items = new Map();
          for (const [itEn, itRaw] of Object.entries(raw.items)) {
            if (!itRaw || typeof itRaw !== 'object') continue;
            const itName = nonEmpty(itRaw.name);
            const itDesc = nonEmpty(itRaw.description);
            if (itName || itDesc) {
              items.set(itEn.trim().toLowerCase(), {
                ...(itName ? { name: itName } : {}),
                ...(itDesc ? { desc: itDesc } : {}),
              });
            }
          }
          if (items.size === 0) items = undefined;
        }
        if (
          !name &&
          !desc &&
          !disable &&
          !routine &&
          !reset &&
          !stealthDetails &&
          !blurb &&
          !items
        ) {
          continue;
        }
        const entry = {
          ...(name && name.toLowerCase() !== lower ? { name } : {}),
          ...(desc ? { desc } : {}),
          ...(disable ? { disable } : {}),
          ...(routine ? { routine } : {}),
          ...(reset ? { reset } : {}),
          ...(stealthDetails ? { stealthDetails } : {}),
          ...(blurb ? { blurb } : {}),
          ...(items ? { items } : {}),
        };
        if (Object.keys(entry).length === 0) continue;
        babeleByPackAndName.set(`${canonPack}::${lower}`, entry);
        // Prefer richer entry for global name fallback (items/spells/actions/feats over bestiary stubs)
        const byName = [babeleByName, ...(withoutActors.has(canonPack) ? [] : [babeleActorByName])];
        for (const known of byName) {
          const existing = known.get(lower);
          if (!existing || (!existing.desc && entry.desc) || (!existing.name && entry.name)) {
            known.set(lower, { ...existing, ...entry });
          }
        }
      }
    }
  }

  // Pair `foundryvtt/pf2e/static/lang/en.json` with `pf2ru-translation/generated/lang/ru.json`
  // to extract all ~900 official PF2e trait translations automatically!
  const ruLangPath = path.join(babeleDir, 'generated', 'lang', 'ru.json');
  if (fs.existsSync(ruLangPath) && fs.existsSync(foundryEnLangPath)) {
    const enPf2e = JSON.parse(fs.readFileSync(foundryEnLangPath, 'utf8'))?.PF2E ?? {};
    const ruPf2e = JSON.parse(fs.readFileSync(ruLangPath, 'utf8'))?.PF2E ?? {};
    for (const [k, enVal] of Object.entries(enPf2e)) {
      if (!k.startsWith('Trait') || k.includes('Description') || typeof enVal !== 'string')
        continue;
      const ruVal = nonEmpty(ruPf2e[k]);
      if (!ruVal) continue;
      const keySlug = k
        .slice('Trait'.length)
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .toLowerCase();
      const labelSlug = enVal
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      if (keySlug && !traitLabels.has(keySlug)) traitLabels.set(keySlug, ruVal);
      if (labelSlug && !traitLabels.has(labelSlug)) traitLabels.set(labelSlug, ruVal);
    }
  }

  const rev = gitShortHead(babeleDir);
  return {
    babeleByPackAndName,
    babeleByName,
    babeleActorByName,
    traitLabels,
    version: rev !== 'unknown' ? `pf2ru-${rev}` : 'pf2ru',
    packCount,
  };
}

/** Texts of the rules in one language: the first file that has the key answers. */
function loadLang(...files) {
  const sources = files
    .filter((file) => fs.existsSync(file))
    .map((file) => JSON.parse(fs.readFileSync(file, 'utf8')));
  const find = (source, key) =>
    nonEmpty(key.split('.').reduce((value, part) => value?.[part], source));
  return (key) => {
    for (const source of sources) {
      const text = find(source, key);
      if (text) return text;
    }
    return undefined;
  };
}

const RULE_TEXT_FIELDS = ['label', 'text', 'title', 'relabel', 'prompt', 'details', 'adjustName'];

/** Rules name their texts by localization keys: puts the texts next to them, `labelRu` and `labelEn`. */
function translateRules(rules, langs, stats) {
  const translate = (source, fields) => {
    const out = { ...source };
    for (const field of fields) {
      const key = source[field];
      if (typeof key !== 'string') continue;
      const isKey = /^(?:PF2E|SF2E)\./.test(key);
      const en = isKey ? langs.en(key) : undefined;
      const ru = langs.ru(key);
      if (en) out[`${field}En`] = en;
      if (ru) out[`${field}Ru`] = ru;
      if (isKey) stats[en ? (ru ? 'ruleRu' : 'ruleEn') : 'ruleNone']++;
    }
    return out;
  };
  return rules.map((rule) => {
    const out = translate(rule, RULE_TEXT_FIELDS);
    if (Array.isArray(rule.suboptions)) {
      out.suboptions = rule.suboptions.map((s) =>
        s && typeof s === 'object' ? translate(s, ['label']) : s,
      );
    }
    if (rule.key !== 'ChoiceSet') return out;
    if (Array.isArray(rule.choices)) {
      out.choices = rule.choices.map((c) =>
        c && typeof c === 'object' ? translate(c, ['label']) : c,
      );
    }
    if (rule.allowedDrops) out.allowedDrops = translate(rule.allowedDrops, ['label']);
    return out;
  });
}

/** Our Russian for the texts of rules that Babele leaves in English. Keys go without `PF2E.`. */
const RULE_TEXTS_RU = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'scripts', 'data', 'pf2e-rule-texts-ru.json'), 'utf8'),
);

/** Russian names of the lore skills of backgrounds and creatures: the packs name them in English only. */
const LORE_NAMES_RU = new Map(
  Object.entries(
    JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'data', 'pf2e-lore-ru.json'), 'utf8')),
  ),
);

/** Actors that no translation knows: Foundry `_id` -> Russian name. */
const ACTOR_NAMES_RU = Object.entries(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/pf2e-actor-names-ru.json'), 'utf8')),
);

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
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return 'unknown';
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const packsDir = path.resolve(ROOT, args.packs ?? '.cache/foundry-pf2e/packs/pf2e');
  const foundryRoot = path.resolve(packsDir, '..', '..');
  const outDir = path.resolve(ROOT, args.out ?? '.cache/pf2e-compendium');
  const wikiDir = args['wiki-dir'] ?? process.env.DELVE_WIKI_PF2E_DIR;
  const wikiUrl = args['wiki-url'] ?? process.env.DELVE_WIKI_PF2E_URL;
  const wikiSource = wikiDir
    ? { dir: path.resolve(ROOT, wikiDir) }
    : wikiUrl
      ? { url: wikiUrl }
      : null;

  const defaultBabele = path.join(ROOT, '.cache', 'pf2ru-translation');
  const babeleArg = args['babele-dir'] ?? process.env.PF2E_BABELE_DIR;
  const babeleDir = babeleArg
    ? path.resolve(ROOT, babeleArg)
    : fs.existsSync(defaultBabele)
      ? defaultBabele
      : null;

  if (!fs.existsSync(packsDir)) {
    throw new Error(
      `Foundry packs not found: ${packsDir} (run \`npm run compendium:fetch\` first)`,
    );
  }
  const distIndex = path.join(ROOT, 'packages/system-pf2e/dist/index.js');
  if (!fs.existsSync(distIndex)) {
    throw new Error(
      'packages/system-pf2e/dist is missing: run `tsc -b packages/system-pf2e` first',
    );
  }
  const pf2e = await import(pathToFileURL(distIndex).href);

  // Load both Russian layers: Delve Wiki (priority 1) + StompingRhino/pf2ru-translation (priority 2)
  const wiki = await loadWikiOverlay(wikiSource);
  const babele = loadBabeleOverlay(
    pf2e,
    babeleDir,
    path.join(foundryRoot, 'static', 'lang', 'en.json'),
    packsWithoutActors(pf2e, packsDir),
  );
  for (const [id, name] of ACTOR_NAMES_RU) {
    const known = wiki.npcById.get(id);
    if (!known?.name) wiki.npcById.set(id, { itemNames: new Map(), ...known, name });
  }
  const overlay = {
    byId: wiki.byId,
    npcById: wiki.npcById,
    abilityBySlug: wiki.abilityBySlug,
    babeleByPackAndName: babele.babeleByPackAndName,
    babeleByName: babele.babeleByName,
    babeleActorByName: babele.babeleActorByName,
    loreNames: LORE_NAMES_RU,
  };

  // Merge trait RU dictionary: built-in core -> Babele ru.json -> Delve Wiki curated overrides
  const combinedTraits = { ...pf2e.CORE_TRAIT_LABELS_RU };
  for (const [slug, ru] of babele.traitLabels) combinedTraits[slug] = ru;
  for (const [slug, ru] of wiki.traitLabels) combinedTraits[slug] = ru;

  const validator = new pf2e.Pf2eBilingualCompendium();
  const entries = [];
  const usedIds = new Set();
  const usedTraits = new Set();
  const docNames = new Map();
  const stats = {
    read: 0,
    skipped: 0,
    repaired: 0,
    dropped: 0,
    ruName: 0,
    ruAny: 0,
    withImg: 0,
    compacted: 0,
    ruleRu: 0,
    ruleEn: 0,
    ruleNone: 0,
    localized: 0,
    notLocalized: 0,
  };
  const langDir = path.join(foundryRoot, 'static', 'lang');
  const babeleRu = loadLang(path.join(babeleDir, 'generated', 'lang', 'ru.json'));
  const langs = {
    en: loadLang(
      ...['en.json', 're-en.json', 'action-en.json'].map((name) => path.join(langDir, name)),
    ),
    ru: (key) => babeleRu(key) ?? RULE_TEXTS_RU[key.replace(/^PF2E\./, '')],
  };

  const validate = (entry) => {
    validator.instantiateDocument(entry, 'en');
    if (entry.nameRu !== entry.nameEn || entry.descRu) validator.instantiateDocument(entry, 'ru');
  };

  const infoById = new Map();
  for (const pack of fs.readdirSync(packsDir).sort()) {
    const dir = path.join(packsDir, pack);
    if (!fs.statSync(dir).isDirectory()) continue;
    const packName = pf2e.canonicalFoundryPack(pack);
    const name = (doc, ru) => {
      if (typeof doc.name !== 'string') return;
      const type = doc.prototypeToken ? 'Actor' : doc.pages ? 'JournalEntry' : 'Item';
      const info = { en: doc.name, ru, type, byIdOnly: type === 'JournalEntry' };
      infoById.set(doc._id, info);
      for (const key of [doc._id, doc.name]) docNames.set(`${packName}/${key}`, info);
      for (const page of doc.pages ?? []) {
        const key = `${packName}/${doc._id}.JournalEntryPage.${page._id}`;
        docNames.set(key, { ...info, en: page.name, ru: page.name });
      }
    };
    if (SKIPPED_PACKS.has(pack)) {
      for (const file of walkJson(dir)) {
        const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
        name(
          doc,
          overlay.babeleByPackAndName.get(`${pack}::${doc.name?.toLowerCase()}`)?.name ?? doc.name,
        );
      }
      continue;
    }
    for (const file of walkJson(dir)) {
      stats.read++;
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      let entry = pf2e.mapFoundryDocument(doc, { pack, overlay });
      if (!entry) {
        stats.skipped++;
        continue;
      }
      name(doc, entry.nameRu || entry.nameEn);
      if (entry.rules?.length)
        entry = { ...entry, rules: translateRules(entry.rules, langs, stats) };
      if (entry.embeddedItems?.some((ei) => ei.system.rules?.length)) {
        entry = {
          ...entry,
          embeddedItems: entry.embeddedItems.map((ei) =>
            ei.system.rules?.length
              ? {
                  ...ei,
                  system: { ...ei.system, rules: translateRules(ei.system.rules, langs, stats) },
                }
              : ei,
          ),
        };
      }
      if (usedIds.has(entry.id)) entry = { ...entry, id: `fvtt-${pack}-${doc._id}` };
      try {
        validate(entry);
      } catch {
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
      if (entry.nameRu !== entry.nameEn) stats.ruName++;
      if (entry.nameRu !== entry.nameEn || entry.descRu) stats.ruAny++;
      if (entry.img) stats.withImg++;
      for (const tr of entry.traits) usedTraits.add(tr.toLowerCase());
      usedIds.add(entry.id);
      entries.push(entry);
    }
  }

  const namedEffects = pf2e.translateEffectNames(entries);
  for (const { id, nameRu } of namedEffects) {
    const info = infoById.get(id.slice(id.lastIndexOf('-') + 1));
    if (info) info.ru = nameRu;
  }
  stats.ruName += namedEffects.length;
  console.log(`[pf2e-compendium] ${namedEffects.length} effects named after their source`);

  expandTexts(entries, langs, stats);
  console.log(
    `[pf2e-compendium] ${stats.localized} texts of the language file put in place, ${stats.notLocalized} not found`,
  );
  console.log(
    `[pf2e-compendium] ${plainLinks(entries)} short links of the translation turned into plain ones`,
  );
  const namedLinks = nameLinks(entries, docNames, pf2e.canonicalFoundryPack);
  console.log(
    `[pf2e-compendium] texts of rules: ${stats.ruleRu} in both languages, ${stats.ruleEn} in English only, ${stats.ruleNone} not found`,
  );
  console.log(`[pf2e-compendium] ${namedLinks} links by id got the name of their document`);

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

  // Build optional module extras (`rollable-tables` & `criticaldeck`)
  const rollTables = [];
  const rtDir = path.join(packsDir, 'rollable-tables');
  if (fs.existsSync(rtDir)) {
    for (const file of walkJson(rtDir)) {
      const mapped = pf2e.mapFoundryRollTable(JSON.parse(fs.readFileSync(file, 'utf8')));
      if (mapped) rollTables.push(mapped);
    }
  }
  const criticalCards = [];
  const cdDir = path.join(packsDir, 'criticaldeck');
  if (fs.existsSync(cdDir)) {
    for (const file of walkJson(cdDir)) {
      const mapped = pf2e.mapFoundryCriticalDeckCard(JSON.parse(fs.readFileSync(file, 'utf8')));
      if (mapped) criticalCards.push(mapped);
    }
  }

  expandTexts(rollTables, langs, stats);
  expandTexts(criticalCards, langs, stats);

  // Segments: one category per file, sorted by name, split by size.
  const byCategory = new Map();
  for (const e of entries) {
    const list = byCategory.get(e.category) ?? [];
    list.push(e);
    byCategory.set(e.category, list);
  }
  const sources = [];
  const sourceIndex = new Map();
  const imgs = [];
  const imgIndex = new Map();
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
        schemaVersion: 3,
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
        let imgIdx = -1;
        if (e.img) {
          if (!imgIndex.has(e.img)) {
            imgIndex.set(e.img, imgs.length);
            imgs.push(e.img);
          }
          imgIdx = imgIndex.get(e.img);
        }
        rows.push(pf2e.toIndexRow(e, segment, sourceIndex.get(e.source), imgIdx));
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

  // Ship only trait labels relevant to the compendium (+ core), keeping index compact (~15 KB).
  const traitLabels = {};
  for (const tr of [...usedTraits].sort()) {
    const ru = combinedTraits[tr] ?? pf2e.formatTraitLabel(tr, 'ru', combinedTraits);
    if (ru && ru.toLowerCase() !== tr) traitLabels[tr] = ru;
  }

  // Emit optional Rollable Tables & Critical Decks bundle for built-in VTT modules
  if (rollTables.length > 0 || criticalCards.length > 0) {
    fs.writeFileSync(
      path.join(segDir, 'extras-tables-decks.json'),
      JSON.stringify({
        format: 'delve-pf2e-extras',
        schemaVersion: 1,
        rollTables,
        criticalCards,
      }),
    );
  }

  const counts = Object.fromEntries([...byCategory].map(([k, v]) => [k, v.length]));
  const foundryRev = gitShortHead(foundryRoot);
  const ruParts = [wiki.version, babele.version].filter(Boolean);
  const version = `foundry-${foundryRev}${ruParts.length > 0 ? `+ru-${ruParts.join('+')}` : ''}`;
  const index = {
    format: 'delve-pf2e-compendium',
    schemaVersion: 3,
    version,
    builtAt: new Date().toISOString(),
    counts,
    sources,
    imgs,
    traitLabels,
    segments,
    rows,
  };
  fs.writeFileSync(path.join(outDir, 'compendium.json'), JSON.stringify(index));

  const licenseSrc = path.join(foundryRoot, 'static', 'licenses');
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
      'as ORC or OGL 1.0a open content.',
      'Russian translations combine the Delve Wiki dataset and the open community',
      `pf2.ru / StompingRhino/pf2ru-translation Babele localization (${babele.version || 'optional'})`,
      'distributed under ORC and OGL 1.0a open content licenses.',
      'Pathfinder is a registered trademark of Paizo Inc.; this product is not',
      'published, endorsed, or specifically approved by Paizo Inc.',
      '',
    ].join('\n'),
  );

  const indexBytes = fs.statSync(path.join(outDir, 'compendium.json')).size;
  const segBytes = segments.reduce((sum, s) => sum + s.bytes, 0);
  console.log(
    `[pf2e-compendium] ${entries.length} entries (${stats.ruName} RU names, ${stats.ruAny} RU total, ` +
      `${stats.withImg} PF2e color icons, ${Object.keys(traitLabels).length}/${usedTraits.size} RU traits) ` +
      `from ${stats.read} documents; skipped ${stats.skipped}, repaired ${stats.repaired}, dropped ${stats.dropped}; ` +
      `${stats.compacted} NPC items stored as references.`,
  );
  console.log(
    `[pf2e-compendium] extras: ${rollTables.length} rollable tables, ${criticalCards.length} critical deck cards; ` +
      `babele packs loaded: ${babele.packCount}.`,
  );
  console.log(
    `[pf2e-compendium] index ${(indexBytes / 1e6).toFixed(2)} MB, ${segments.length} segments ` +
      `${(segBytes / 1e6).toFixed(1)} MB -> ${path.relative(ROOT, outDir)} (version ${version})`,
  );
}

main().catch((err) => {
  console.error('[pf2e-compendium] Build failed:', err);
  process.exit(1);
});
