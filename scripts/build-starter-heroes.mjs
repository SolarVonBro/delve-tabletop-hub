#!/usr/bin/env node
/**
 * Builds the ancestry, background, class and feats of the three heroes of a new world: the same
 * steps a player takes on the sheet, with the answers below. The result is data, so that a new
 * world needs neither the compendium nor the questions.
 *
 * Output: apps/client/src/state/starterHeroes.json
 *
 * Usage (after `npm run compendium:build`): node scripts/build-starter-heroes.mjs
 */
/* global process, console */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPENDIUM = path.join(ROOT, '.cache/pf2e-compendium/compendium.json');
const OUT = path.join(ROOT, 'apps/client/src/state/starterHeroes.json');

/**
 * `add`: what the player drops on the sheet, in this order, a feat with its slot; `boosts`: the choices
 * in the attribute builder, which must make `abilities`; `answers`: by the flag of the question.
 */
const HEROES = {
  ronan: {
    abilities: { str: 4, dex: 2, con: 2, int: 0, wis: 1, cha: 0 },
    boosts: {
      ancestry: ['str', 'con'],
      background: ['str', 'dex'],
      class: 'str',
      free: ['str', 'dex', 'con', 'wis'],
    },
    add: [
      ['ancestry', 'human'],
      ['heritage', 'skilled-human'],
      ['background', 'guard'],
      ['class', 'fighter'],
      ['feat', 'cooperative-nature', 'ancestry/ancestry-1'],
      ['feat', 'sudden-charge', 'class/class-1'],
    ],
    answers: { skill: 'medicine', fighterSkill: 'athletics' },
    lore: { slug: 'warfare-lore', ru: 'Знание (война)', en: 'Warfare Lore' },
    skills: ['survival', 'acrobatics', 'society'],
    languages: ['dwarven'],
  },
  mira: {
    abilities: { str: 0, dex: 2, con: 2, int: 4, wis: 1, cha: 0 },
    boosts: {
      ancestry: ['int', 'con'],
      background: ['int', 'dex'],
      class: 'int',
      free: ['int', 'dex', 'con', 'wis'],
    },
    add: [
      ['ancestry', 'human'],
      ['heritage', 'aiuvarin'],
      ['background', 'scholar'],
      ['class', 'wizard'],
      ['feat', 'haughty-obstinacy', 'ancestry/ancestry-1'],
    ],
    answers: {
      skill: 'occultism',
      arcaneSchool: 'school-of-battle-magic',
      arcaneThesis: 'spell-substitution',
    },
    skills: ['society', 'nature', 'religion', 'medicine', 'crafting', 'diplomacy'],
    languages: ['elven', 'draconic', 'fey', 'dwarven', 'gnomish'],
  },
  ivva: {
    abilities: { str: 0, dex: 4, con: 1, int: 1, wis: 2, cha: 1 },
    boosts: {
      ancestry: ['dex', 'wis', 'str'],
      background: ['dex', 'int'],
      class: 'dex',
      free: ['dex', 'wis', 'con', 'cha'],
    },
    add: [
      ['ancestry', 'halfling'],
      ['heritage', 'wildwood-halfling'],
      ['background', 'scout'],
      ['class', 'rogue'],
      ['feat', 'halfling-luck', 'ancestry/ancestry-1'],
      ['feat', 'nimble-dodge', 'class/class-1'],
      ['feat', 'pickpocket', 'skill/skill-1'],
    ],
    answers: { roguesRacket: 'thief' },
    lore: { slug: 'swamp-lore', ru: 'Знание (болота)', en: 'Swamp Lore' },
    skills: [
      'acrobatics',
      'deception',
      'athletics',
      'diplomacy',
      'society',
      'nature',
      'intimidation',
      'performance',
    ],
    languages: ['elven'],
  },
};

const load = (file) =>
  import(pathToFileURL(path.join(ROOT, 'packages/system-pf2e/dist', file)).href);
const pf2e = {
  ...(await load('index.js')),
  ...(await load('effects/index.js')),
  ...(await load('creation/index.js')),
};
const runtime = new pf2e.SegmentedCompendiumRuntime(
  async (url) => new globalThis.Response(fs.readFileSync(fileURLToPath(url))),
  { maxCachedSegments: 64 },
);
await runtime.load(pathToFileURL(COMPENDIUM).href);
pf2e.pf2eEffectLibrary.setSource({
  listCategory: async (category) => runtime.listCategory(category),
  getEntries: (ids) => runtime.getEntries(ids),
  queryItems: (query) => runtime.queryItems(query),
});
const maker = new pf2e.Pf2eBilingualCompendium();
const provider = pf2e.createActorItemsProvider({
  prepare: (actor) => pf2e.preparePf2eActor(actor),
  settings: () => pf2e.NO_FEAT_SETTINGS,
});

const apply = (actor, change) => {
  const updated = new Map(change.update.map((it) => [it.id, it]));
  return {
    ...actor,
    items: [
      ...actor.items
        .filter((it) => !change.remove.includes(it.id))
        .map((it) => updated.get(it.id) ?? it),
      ...change.create,
    ],
  };
};

/** The answer by its value, or by the slug of the entry it links to. */
const answerOf = async (answers, question) => {
  const wanted = answers[question.flag];
  const library = pf2e.pf2eEffectLibrary;
  await library.describe(question.choices.map(({ value }) => String(value)));
  const found = question.choices.find(
    ({ value }) => value === wanted || library.summary(String(value))?.slug === wanted,
  );
  if (!found) {
    const offered = question.choices.map((c) => c.label).join(', ');
    throw new Error(`${question.itemName}: no answer to ${question.flag} (${offered})`);
  }
  return { kind: 'value', value: found.value };
};

/** The chosen boosts, each in the narrowest slot that offers it; what has one option needs no choice. */
const selectBoosts = (slots, chosen) => {
  const next = slots.map((slot) => ({ ...slot }));
  for (const attribute of chosen) {
    const [slot] = next
      .filter(({ value, selected }) => !selected && value.includes(attribute))
      .sort((a, b) => a.value.length - b.value.length);
    if (!slot) throw new Error(`No boost for ${attribute}`);
    slot.selected = attribute;
  }
  return next;
};

const withBoosts = (item, boosts) => {
  const { system } = item;
  if (item.type === 'class') return { ...item, system: { ...system, keyAbility: boosts.class } };
  if (item.type !== 'ancestry' && item.type !== 'background') return item;
  return { ...item, system: { ...system, boosts: selectBoosts(system.boosts, boosts[item.type]) } };
};

async function build(key, locale) {
  const hero = HEROES[key];
  let actor = pf2e.createPf2eActor('character', key, {
    build: { attributes: { boosts: { 1: hero.boosts.free } } },
    details: { level: 1, languages: hero.languages },
  });
  for (const [category, slug, targetSlot] of hero.add) {
    const listed = runtime.listCategory(category).filter((e) => e.slug === slug);
    const [entry] = await runtime.getEntries(listed.slice(0, 1).map((e) => e.id));
    if (!entry) throw new Error(`No ${category} ${slug} in the compendium`);
    const item = withBoosts(maker.instantiateDocument(entry, locale), hero.boosts);
    const change = await provider.addItem({
      actor,
      item,
      locale,
      targetSlot,
      choose: (question) => answerOf(hero.answers, question),
    });
    if (!change) throw new Error(`${key}: ${slug} was not added`);
    // Where a feat went is said each time; a warning means that a step is wrong
    for (const { level, text } of change.notices) {
      if (level !== 'info') throw new Error(`${key} (${locale}): ${text}`);
    }
    actor = apply(actor, change);
  }
  const { abilities, attributes } = pf2e.preparePf2eActor(actor).system.derived;
  if (attributes.unallocated > 0 || JSON.stringify(abilities) !== JSON.stringify(hero.abilities)) {
    throw new Error(
      `${key}: ${JSON.stringify(abilities)}, not allocated: ${attributes.unallocated}`,
    );
  }
  if (hero.lore) {
    const lore = pf2e.createPf2eItem('lore', hero.lore[locale], { proficient: 1 });
    lore.system.slug = hero.lore.slug;
    actor.items.push(lore);
  }
  // The same ids every time: a rebuilt file shows only what has changed
  let text = JSON.stringify(actor.items);
  actor.items.forEach((it, i) => {
    text = text.replaceAll(it.id, `starter${key}${String(i + 1).padStart(2, '0')}`);
  });
  return JSON.parse(text, (name, value) =>
    name === 'createdAt' || name === 'updatedAt' ? undefined : value,
  );
}

const out = {};
for (const [key, hero] of Object.entries(HEROES)) {
  out[key] = {
    skills: Object.fromEntries(hero.skills.map((slug) => [slug, 1])),
    languages: hero.languages,
    freeBoosts: hero.boosts.free,
    items: { ru: await build(key, 'ru'), en: await build(key, 'en') },
  };
}
fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
console.log(`${path.relative(process.cwd(), OUT)}: ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
for (const [key, { items }] of Object.entries(out)) {
  console.log(`${key}: ${items.ru.map((it) => `${it.type} ${it.name}`).join('; ')}`);
}
