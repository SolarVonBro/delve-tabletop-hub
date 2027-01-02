import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { embeddedSpell } from '../magic/index.js';
import { LazyPf2eCompendiumStore } from '../ui/lazyCompendiumStore.js';
import {
  Pf2eBilingualCompendium,
  SEGMENTED_SCHEMA_VERSION,
  SegmentedCompendiumRuntime,
  compendiumHtmlToText,
  createCompendiumRuntimeClient,
  embeddedFromEntry,
  expandEmbeddedRefs,
  formatTraitLabel,
  mapFoundryCriticalDeckCard,
  mapFoundryDocument,
  mapFoundryItemSystem,
  mapFoundryRollTable,
  toIndexRow,
  translateEffectNames,
  type FoundryRuOverlay,
  type Pf2eCompendiumEntry,
  type SegmentedCompendiumIndex,
} from './index.js';

const ORC = { license: 'ORC', remaster: true, title: 'Pathfinder Player Core' };

const SPELL_DOC = {
  _id: 'spellAAAAAAAAAAA',
  name: 'Electric Arc',
  type: 'spell',
  system: {
    description: { value: '<p>An arc of lightning leaps. @Damage[2d4[electricity]] damage.</p>' },
    level: { value: 1 },
    traits: {
      rarity: 'common',
      traditions: ['arcane', 'primal'],
      value: ['cantrip', 'concentrate', 'electricity', 'manipulate'],
    },
    time: { value: '2' },
    range: { value: '30 feet' },
    target: { value: '1 or 2 creatures' },
    duration: { sustained: false, value: '' },
    defense: { save: { basic: true, statistic: 'reflex' } },
    damage: { '0': { formula: '2d4', type: 'electricity', kinds: ['damage'] } },
    heightening: { type: 'interval', interval: 1, damage: { '0': '1d4' } },
    overlays: {
      one: {
        overlayType: 'override',
        name: 'Electric Arc (Close)',
        sort: 1,
        system: {
          time: { value: '1' },
          damage: { '0': { formula: '1d4' }, '-=1': null },
          defense: null,
        },
      },
    },
    area: null,
    publication: ORC,
    rules: [],
  },
};

const WEAPON_DOC = {
  _id: 'weaponAAAAAAAAAA',
  name: 'Dogslicer',
  type: 'weapon',
  system: {
    description: { value: '<p>A short, curved blade.</p>' },
    level: { value: 0 },
    category: 'martial',
    group: 'sword',
    damage: { damageType: 'slashing', dice: 1, die: 'd6' },
    bulk: { value: 0.1 },
    price: { value: { sp: 1 } },
    usage: { value: 'held-in-one-hand' },
    runes: { potency: 0, property: [], striking: 1 },
    traits: { rarity: 'common', value: ['agile', 'backstabber', 'finesse'] },
    reload: { value: null },
    publication: ORC,
    rules: [],
  },
};

const NPC_DOC = {
  _id: 'npcAAAAAAAAAAAAA',
  name: 'Bridge Goblin',
  type: 'npc',
  system: {
    abilities: {
      str: { mod: 0 },
      dex: { mod: 3 },
      con: { mod: 1 },
      int: { mod: 0 },
      wis: { mod: -1 },
      cha: { mod: 1 },
    },
    attributes: {
      ac: { value: 16 },
      allSaves: { value: '' },
      hp: { details: '', max: 6, temp: 0, value: 6 },
      speed: { otherSpeeds: [{ type: 'climb', value: 15 }], value: 25 },
      weaknesses: [{ type: 'fire', value: 2 }],
    },
    details: {
      blurb: '',
      languages: { value: ['goblin', 'common'] },
      level: { value: -1 },
      publicNotes: '<p>Goblins guard the old bridge.</p>',
      publication: { ...ORC, title: 'Pathfinder Monster Core' },
    },
    perception: { mod: 2, senses: [{ type: 'darkvision' }] },
    saves: { fortitude: { value: 5 }, reflex: { value: 7 }, will: { value: 3 } },
    skills: { stealth: { base: 5 } },
    traits: { rarity: 'common', size: { value: 'sm' }, value: ['goblin', 'humanoid'] },
  },
  items: [
    {
      _id: 'meleeAAAAAAAAAAA',
      name: 'Dogslicer',
      type: 'melee',
      system: {
        bonus: { value: 7 },
        damageRolls: { abc: { damage: '1d6', damageType: 'slashing' } },
        attackEffects: { value: [] },
        traits: { rarity: 'common', value: ['agile', 'finesse'] },
        description: { value: '' },
        rules: [],
      },
    },
    {
      _id: 'loreAAAAAAAAAAAA',
      name: 'Bridge Lore',
      type: 'lore',
      system: { mod: { value: 4 } },
    },
    {
      _id: 'entryAAAAAAAAAAA',
      name: 'Primal Innate Spells',
      type: 'spellcastingEntry',
      system: {
        tradition: { value: 'primal' },
        prepared: { value: 'innate' },
        spelldc: { dc: 15, value: 7 },
        slots: { slot0: { max: 1, prepared: [{ id: 'npcSpellAAAAAAAA' }] } },
      },
    },
    {
      ...SPELL_DOC,
      _id: 'npcSpellAAAAAAAA',
      _stats: { compendiumSource: 'Compendium.pf2e.spells-srd.Item.spellAAAAAAAAAAA' },
      system: { ...SPELL_DOC.system, location: { value: 'entryAAAAAAAAAAA' } },
    },
  ],
};

const OVERLAY: FoundryRuOverlay = {
  byId: new Map([
    ['spellAAAAAAAAAAA', { name: 'Электрическая дуга', desc: '<p>Дуга молнии.</p>' }],
  ]),
  npcById: new Map([
    [
      'npcAAAAAAAAAAAAA',
      { name: 'Мостовой гоблин', itemNames: new Map([['Dogslicer', 'Псорез']]) },
    ],
  ]),
};

function mapAll(): Pf2eCompendiumEntry[] {
  return [SPELL_DOC, WEAPON_DOC, NPC_DOC].map((d) =>
    mapFoundryDocument(d, { pack: 'test', overlay: OVERLAY })!,
  );
}

/** Same compaction the build script performs for NPC items copied from another entry. */
function compact(entries: Pf2eCompendiumEntry[]): Pf2eCompendiumEntry[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return entries.map((e) => ({
    ...e,
    embeddedItems: e.embeddedItems?.map((ei) => {
      const ref = ei.sourceRef ? byId.get(ei.sourceRef) : undefined;
      if (!ref) return ei;
      const derived = embeddedFromEntry(ref, { ...ei, system: {} }).system;
      const diff: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(ei.system)) {
        if (JSON.stringify(v) !== JSON.stringify(derived[k])) diff[k] = v;
      }
      return { ...ei, compact: true, system: diff };
    }),
  }));
}

function buildSegmented(entries: Pf2eCompendiumEntry[]) {
  const files = new Map<string, unknown>();
  const segments = [
    { file: 'compendium/items-000.json', category: 'items', count: 0, bytes: 0 },
    { file: 'compendium/npc-000.json', category: 'npc', count: 0, bytes: 0 },
  ];
  const items = entries.filter((e) => e.documentType === 'Item');
  const actors = entries.filter((e) => e.documentType === 'Actor');
  files.set('https://x.test/systems/pf2e/compendium/items-000.json', { entries: items });
  files.set('https://x.test/systems/pf2e/compendium/npc-000.json', { entries: actors });
  const sources = [...new Set(entries.map((e) => e.source))];
  const index: SegmentedCompendiumIndex = {
    format: 'delve-pf2e-compendium',
    schemaVersion: 2,
    version: 'test-1',
    builtAt: '2026-12-20T00:00:00Z',
    counts: {},
    sources,
    segments,
    rows: [
      ...items.map((e) => toIndexRow(e, 0, sources.indexOf(e.source))),
      ...actors.map((e) => toIndexRow(e, 1, sources.indexOf(e.source))),
    ],
  };
  files.set('https://x.test/systems/pf2e/compendium.json', index);
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const body = files.get(url);
    return {
      ok: body !== undefined,
      status: body === undefined ? 404 : 200,
      json: async () => structuredClone(body),
    } as Response;
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe('Foundry pf2e -> Delve mapping', () => {
  it('maps items and actors onto valid Delve documents with the Russian overlay', () => {
    const [spell, weapon, npc] = mapAll();
    expect(spell).toMatchObject({
      id: 'fvtt-spellAAAAAAAAAAA',
      category: 'spell',
      nameRu: 'Электрическая дуга',
      nameEn: 'Electric Arc',
      rank: 1,
      traditions: ['arcane', 'primal'],
    });
    expect(spell!.system).toMatchObject({
      isCantrip: true,
      defenseSave: 'reflex',
      basicSave: true,
      damage: { 0: { formula: '2d4', type: 'electricity', kinds: ['damage'] } },
      heightening: { type: 'interval', interval: 1, damage: { 0: '1d4' } },
      variants: [
        {
          id: 'one',
          name: 'Electric Arc (Close)',
          system: { time: '1', damage: { 0: { formula: '1d4' }, 1: null }, defenseSave: null },
        },
      ],
      counteraction: false,
    });
    expect(weapon!.system).toMatchObject({
      damage: { dice: 1, die: 'd6', damageType: 'slashing' },
      bulk: 'L',
      price: { value: { pp: 0, gp: 0, sp: 1, cp: 0 }, per: 1 },
      runes: { striking: 'striking' },
    });
    expect(weapon!.priceCp).toBe(10);
    expect(npc).toMatchObject({ category: 'npc', level: -1, nameRu: 'Мостовой гоблин' });
    expect(npc!.system).toMatchObject({
      abilities: { dex: 3, wis: -1 },
      attributes: {
        ac: 16,
        perception: 2,
        saves: { reflex: 7 },
        speed: { land: 25, climb: 15 },
        spellDC: 15,
        spellAttack: 7,
        iwr: { weaknesses: [{ type: 'fire', value: 2 }] },
      },
      skills: { stealth: { base: 5 } },
    });
    expect(npc!.embeddedItems?.find((it) => it.type === 'lore')).toMatchObject({
      name: 'Bridge Lore',
      system: { slug: 'bridge-lore', mod: 4 },
    });

    const compendium = new Pf2eBilingualCompendium();
    const actor = compendium.instantiateDocument(npc!, 'ru') as {
      name: string;
      items: { name: string; type: string; id: string; system: Record<string, unknown> }[];
      system: { details: { publicNotes: string } };
    };
    expect(actor.name).toBe('Мостовой гоблин');
    expect(actor.system.details.publicNotes).toContain('Goblins guard');
    const strike = actor.items.find((i) => i.type === 'melee')!;
    expect(strike.name).toBe('Псорез');
    expect(strike.system.damageRolls).toEqual([
      { damage: '1d6', damageType: 'slashing', category: null },
    ]);
    const spellItem = actor.items.find((i) => i.type === 'spell')!;
    expect(spellItem.id).toBe('npcSpellAAAAAAAA');
    expect(spellItem.system.entryId).toBe('entryAAAAAAAAAAA');
    const entryItem = actor.items.find((i) => i.type === 'spellcastingEntry')!;
    expect(entryItem.system.slots).toMatchObject({ '0': { preparedIds: ['npcSpellAAAAAAAA'] } });
    expect(compendium.instantiateDocument(weapon!, 'en').type).toBe('weapon');
  });

  it('keeps what makes gear special', () => {
    const dart = mapFoundryItemSystem('weapon', {
      usage: { value: 'held-in-one-hand', canBeAmmo: true },
      bonus: { value: 2 },
      specific: { material: { type: null, grade: null }, runes: { potency: 1 } },
    })!.system;
    expect(dart).toMatchObject({ usage: 'held-in-one-hand', canBeAmmo: true, bonus: { value: 2 } });
    expect(dart.specific).toBeTruthy();
    const barding = { category: 'light-barding', baseItem: 'leather-barding' };
    expect(mapFoundryItemSystem('armor', barding)!.system).toMatchObject(barding);
  });

  it('knows ammunition, books and the material of a bullet', () => {
    const system = (type: string, sys: Record<string, unknown>) =>
      mapFoundryItemSystem(type, sys)!.system;
    expect(
      system('ammo', { baseItem: 'magazine-repeating-crossbow', uses: { value: 5, max: 5 } }),
    ).toMatchObject({
      baseItem: 'repeating-crossbow-magazine',
      craftableAs: null,
      uses: { value: 5, max: 5, autoDestroy: true },
    });
    expect(system('ammo', { baseItem: null, craftableAs: ['rounds'] })).toMatchObject({
      baseItem: null,
      craftableAs: ['rounds'],
    });
    expect(system('book', { category: 'spell', capacity: 100, contents: ['a'] })).toMatchObject({
      category: 'spell',
      capacity: 100,
      contents: ['a'],
    });
    const material = { type: null, grade: null, effects: ['silver'] };
    expect(system('consumable', { category: 'other', material }).material).toEqual(material);
  });

  it('keeps the spell of a scroll with its translation', () => {
    const doc = {
      _id: 'scrollAAAAAAAAAA',
      name: 'Scroll of Fear',
      type: 'consumable',
      system: {
        category: 'scroll',
        level: { value: 5 },
        publication: ORC,
        traits: { rarity: 'common', value: ['consumable', 'magical', 'scroll'] },
        spell: {
          _id: 'x',
          _stats: { compendiumSource: 'Compendium.pf2e.spells-srd.Item.fearAAAAAAAAAAAA' },
          name: 'Fear',
          type: 'spell',
          system: {
            description: { value: '<p>You plant fear.</p>' },
            level: { value: 1 },
            location: { value: null, heightenedLevel: 3 },
            traits: { rarity: 'common', traditions: ['arcane'], value: ['fear'] },
          },
        },
      },
    };
    const overlay: FoundryRuOverlay = {
      byId: new Map([['fearAAAAAAAAAAAA', { name: 'Страх', desc: '<p>Вы сеете страх.</p>' }]]),
    };
    const entry = mapFoundryDocument(doc, { pack: 'equipment', overlay } as never)!;
    const compendium = new Pf2eBilingualCompendium();
    const written = (locale: 'ru' | 'en') =>
      embeddedSpell(compendium.instantiateDocument(entry, locale) as ItemDocument)!;
    expect(written('ru')).toMatchObject({
      name: 'Страх',
      flags: { core: { sourceId: 'Compendium.pf2e.spells-srd.Item.fearAAAAAAAAAAAA' } },
      system: { rank: 1, heightenedRank: 3, traditions: ['arcane'] },
    });
    expect(written('ru').system.description).toContain('сеете');
    expect(written('en').name).toBe('Fear');
    expect(written('en').system.description).toContain('plant');
    expect(written('en').system).not.toHaveProperty('descriptionRu');
  });

  it('gives a creature its scrolls with the spells inside', () => {
    const scroll = {
      _id: 'scrollAAAAAAAAAA',
      name: 'Scroll of Electric Arc',
      type: 'consumable',
      system: { category: 'scroll', spell: { ...SPELL_DOC, _id: 'x' } },
    };
    const npc = mapFoundryDocument({ ...NPC_DOC, items: [...NPC_DOC.items, scroll] }, {
      pack: 'pathfinder-monster-core',
      overlay: {},
    } as never)!;
    const actor = new Pf2eBilingualCompendium().instantiateDocument(npc, 'en') as ActorDocument;
    expect(actor.items.filter((it) => it.name === 'Electric Arc')).toHaveLength(1);
    const own = actor.items.find((it) => it.type === 'consumable')!;
    expect(embeddedSpell(own)).toMatchObject({ name: 'Electric Arc', id: `${own.id}-spell` });
  });

  it('keeps how a spell is known and the places of prepared spells', () => {
    const system = (type: string, sys: Record<string, unknown>) =>
      mapFoundryItemSystem(type, sys)!.system;
    const location = {
      value: 'e',
      heightenedLevel: 4,
      signature: true,
      uses: { value: 1, max: 3 },
    };
    expect(system('spell', { ...SPELL_DOC.system, location })).toMatchObject({
      entryId: 'e',
      heightenedRank: 4,
      signature: true,
      uses: { value: 1, max: 3 },
    });
    const slots = {
      slot1: {
        max: 3,
        value: 0,
        prepared: [{ id: 'a' }, { id: null }, { id: 'b', expended: true }],
      },
    };
    expect(
      system('spellcastingEntry', {
        prepared: { value: 'prepared' },
        showSlotlessLevels: { value: false },
        proficiency: { slug: 'monk' },
        slots,
      }),
    ).toMatchObject({
      showSlotless: false,
      proficiencySlug: 'monk',
      slots: {
        '1': { value: 2, max: 3, preparedIds: ['a', '', 'b'], expended: [false, false, true] },
      },
    });
    expect(
      system('spellcastingEntry', {
        prepared: { value: 'spontaneous' },
        slots: { slot2: { max: 3, value: 1, prepared: [] } },
      }).slots,
    ).toEqual({ '2': { value: 1, max: 3, preparedIds: [] } });
  });

  it('skips closed content and unsupported document types', () => {
    const closed = { ...WEAPON_DOC, system: { ...WEAPON_DOC.system, publication: {} } };
    expect(mapFoundryDocument(closed, { pack: 'x' })).toBeNull();
    const pregen = { ...NPC_DOC, type: 'character' };
    expect(mapFoundryDocument(pregen, { pack: 'x' })).toBeNull();
  });

  it('stores NPC copies of spells as references and restores them exactly', () => {
    const entries = mapAll();
    const npc = entries[2]!;
    const [, , compactNpc] = compact(entries);
    const spellRef = compactNpc!.embeddedItems!.find((i) => i.type === 'spell')!;
    expect(spellRef.compact).toBe(true);
    expect(Object.keys(spellRef.system)).toEqual(['entryId']);
    const byId = new Map(entries.map((e) => [e.id, e]));
    const restored = expandEmbeddedRefs(compactNpc!, (id) => byId.get(id));
    const original = npc.embeddedItems!.find((i) => i.type === 'spell')!;
    const back = restored.embeddedItems!.find((i) => i.type === 'spell')!;
    expect({ ...back.system }).toEqual({ ...original.system });
  });

  it('turns Foundry rules text into plain readable text', () => {
    const text = compendiumHtmlToText(
      '<p>You are @UUID[Compendium.pf2e.conditionitems.Item.abc]{Frightened 1}. Take @Damage[2d6[fire]] and attempt a @Check[type:reflex|dc:20|basic:true] save.</p><hr /><p>A &amp; B [[/r 1d4 #bonus]]</p><script>x</script>',
    );
    expect(text).toBe(
      'You are Frightened 1. Take 2d6 fire and attempt a reflex DC 20 save.\n\nA & B 1d4\nx',
    );
    expect(text).not.toContain('<');
  });
});

describe('Segmented compendium runtime and store', () => {
  it('searches summaries and loads full entries segment by segment', async () => {
    const entries = compact(mapAll());
    const { fetchImpl, calls } = buildSegmented(entries);
    const runtime = new SegmentedCompendiumRuntime(fetchImpl, { maxCachedSegments: 1 });
    const info = await runtime.load('https://x.test/systems/pf2e/compendium.json');
    expect(info).toMatchObject({ schemaVersion: 2, version: 'test-1', count: 3, segments: 2 });

    const res = runtime.search({ text: 'дуга' });
    expect(res.entries.map((e) => e.id)).toEqual(['fvtt-spellAAAAAAAAAAA']);
    expect(res.entries[0]!.partial).toBe(true);
    expect(res.entries[0]!.descEn).toBe('');

    const [full] = await runtime.getEntries(['fvtt-spellAAAAAAAAAAA']);
    expect(full!.descEn).toContain('arc of lightning');
    await runtime.getEntries(['fvtt-spellAAAAAAAAAAA']);
    expect(calls.filter((u) => u.endsWith('items-000.json'))).toHaveLength(1);
    // LRU of one segment: the NPC segment evicts the items segment.
    await runtime.getEntries(['fvtt-npcAAAAAAAAAAAAA']);
    await runtime.getEntries(['fvtt-weaponAAAAAAAAAA']);
    expect(calls.filter((u) => u.endsWith('items-000.json'))).toHaveLength(2);
  });

  it('imports compendium NPCs with their referenced spells through the store', async () => {
    const { fetchImpl } = buildSegmented(compact(mapAll()));
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: 'https://x.test/systems/pf2e/compendium.json',
      fetchImpl,
    });
    const state = await store.ensureLoaded();
    expect(state).toMatchObject({ content: 'full', runtime: 'inline', count: 3 });
    const found = await store.searchEntries({ text: 'goblin' });
    expect(found.entries[0]).toMatchObject({ id: 'fvtt-npcAAAAAAAAAAAAA', partial: true });

    const imported = await store.instantiateEntry('fvtt-npcAAAAAAAAAAAAA', 'ru');
    expect(imported?.kind).toBe('Actor');
    const items = (imported!.doc as { items: { name: string; type: string }[] }).items;
    expect(items.map((i) => i.type).sort()).toEqual([
      'lore',
      'melee',
      'spell',
      'spellcastingEntry',
    ]);
    expect(items.find((i) => i.type === 'spell')!.name).toBe('Электрическая дуга');
  });

  it('falls back to running inline when the worker cannot start', async () => {
    const { fetchImpl } = buildSegmented(mapAll());
    const client = createCompendiumRuntimeClient({
      fetchImpl,
      workerFactory: () => {
        throw new Error('no workers here');
      },
    });
    expect(client.mode).toBe('inline');
    await client.load('https://x.test/systems/pf2e/compendium.json');
    expect((await client.search({ text: 'dogslicer' })).totalMatches).toBe(1);
  });

  const builtIndex = path.resolve(__dirname, '../../../../.cache/pf2e-compendium/compendium.json');
  it.skipIf(!fs.existsSync(builtIndex))(
    'the built schema-3 compendium indexes all books with combined RU translation, icons, traits and <15ms search',
    () => {
      const raw = JSON.parse(fs.readFileSync(builtIndex, 'utf8'));
      const runtime = new SegmentedCompendiumRuntime(fetch);
      const info = runtime.loadData(raw, builtIndex);
      expect(info.schemaVersion).toBe(SEGMENTED_SCHEMA_VERSION);
      expect(info.count).toBeGreaterThan(29_000);

      const catalog = runtime.getFacetCatalog();
      expect(catalog.translatedCount).toBeGreaterThan(17_000);
      expect(Object.keys(catalog.traitLabels).length).toBeGreaterThanOrEqual(500);

      const hits = runtime.search({ text: 'гоблин', categories: ['npc'], limit: 5 });
      expect(hits.totalMatches).toBeGreaterThan(0);
      const fb = runtime.search({ text: 'fireball', categories: ['spell'] });
      expect(fb.entries[0]?.category).toBe('spell');
      expect(fb.entries[0]?.nameRu).toBe('Огненный шар');

      // Russian trait query finds spells with the `fire` trait in < 15 ms
      const fireRu = runtime.search({ text: 'огонь', categories: ['spell'], limit: 20 });
      expect(fireRu.totalMatches).toBeGreaterThan(50);

      // 6-tab faceted queries
      const fighterFeats = runtime.search({
        categories: ['feat'],
        featCategories: ['class'],
        traits: ['fighter'],
        maxLevel: 4,
      });
      expect(fighterFeats.totalMatches).toBeGreaterThan(10);

      const cantrips = runtime.search({
        categories: ['spell'],
        spellRanks: [0],
        traditions: ['arcane', 'primal'],
      });
      expect(cantrips.totalMatches).toBeGreaterThan(30);

      const complexHazards = runtime.search({
        categories: ['hazard'],
        hazardComplexity: 'complex',
        minStealthDc: 20,
      });
      expect(complexHazards.totalMatches).toBeGreaterThan(50);

      const perfSlack = process.env.CI ? 4 : 1;
      const medianMs = (q: Parameters<typeof runtime.search>[0]): number => {
        runtime.search(q);
        const samples: number[] = [];
        for (let i = 0; i < 7; i++) samples.push(runtime.search(q).durationMs);
        samples.sort((a, b) => a - b);
        return samples[3]!;
      };
      expect(
        medianMs({
          categories: ['feat'],
          featCategories: ['class'],
          traits: ['fighter'],
          maxLevel: 4,
        }),
      ).toBeLessThan(15 * perfSlack);
      expect(
        medianMs({ categories: ['spell'], spellRanks: [0], traditions: ['arcane', 'primal'] }),
      ).toBeLessThan(15 * perfSlack);
    },
  );
});

describe('Phase 27 — Afflictions, Babele overlay merge, icons, extras and 6-tab facets', () => {
  it('keeps how often a feat or an action may be used', () => {
    const limited = (type: string) =>
      mapFoundryDocument(
        {
          _id: 'limitAAAAAAAAAAA',
          name: 'Halfling Luck',
          type,
          system: {
            publication: { license: 'ORC' },
            actionType: { value: 'free' },
            frequency: { max: 1, per: 'day' },
          },
        },
        { pack: 'x' },
      );
    expect(limited('feat')?.system).toMatchObject({ frequency: { value: 1, max: 1, per: 'day' } });
    expect(limited('action')?.system).toMatchObject({
      frequency: { value: 1, max: 1, per: 'day' },
    });
  });

  it('prefers a whole translation to one cut short, and a cut one to none', () => {
    const doc = { ...WEAPON_DOC, name: 'Dogslicer' };
    const wiki = new Map([[WEAPON_DOC._id, { name: 'Псорез', desc: 'Короткий изогнутый…' }]]);
    const whole = { name: 'Собакорез', desc: 'Короткий изогнутый клинок.' };
    const textOf = (overlay: FoundryRuOverlay): [string, string | undefined] => {
      const { nameRu, descRu } = mapFoundryDocument(doc, { pack: 'equipment', overlay })!;
      return [nameRu, descRu];
    };
    expect(textOf({ byId: wiki })).toEqual(['Псорез', 'Короткий изогнутый…']);
    expect(textOf({ byId: wiki, babeleByName: new Map([['dogslicer', whole]]) })).toEqual([
      'Псорез',
      whole.desc,
    ]);
  });

  it('does not give a creature the text of an action with the same name', () => {
    const doc = {
      _id: 'balanceAAAAAAAAA',
      name: 'Balance',
      type: 'npc',
      system: {
        details: { level: { value: 5 }, publication: { license: 'ORC' } },
        traits: { value: [], rarity: 'common' },
      },
      items: [],
    };
    const nameOf = (overlay: FoundryRuOverlay): [string, string | undefined] => {
      const { nameRu, descRu } = mapFoundryDocument(doc, { pack: 'x-bestiary', overlay })!;
      return [nameRu, descRu];
    };
    const action = new Map([['balance', { name: 'Удержание равновесия', desc: 'Действие.' }]]);
    const creature = new Map([['balance', { name: 'Равновесие', desc: 'Существо.' }]]);
    expect(nameOf({ babeleByName: action })).toEqual(['Balance', '']);
    expect(nameOf({ babeleByName: action, babeleActorByName: creature })).toEqual([
      'Равновесие',
      'Существо.',
    ]);
  });

  it('maps standalone Foundry affliction documents and preserves PF2e icons', () => {
    const afflictionDoc = {
      _id: 'afflAAAAAAAAAAAA',
      name: 'Giant Centipede Venom',
      type: 'affliction',
      img: 'systems/pf2e/icons/equipment/alchemical-items/alchemical-poisons/giant-centipede-venom.webp',
      system: {
        description: { value: '<p>A nasty poison.</p>' },
        level: { value: 1 },
        traits: { rarity: 'common', value: ['alchemical', 'injury', 'poison'] },
        save: { type: 'fortitude', value: 17 },
        onset: { value: 1, unit: 'rounds' },
        duration: { value: 6, unit: 'rounds' },
        stage: 1,
        stages: {
          stage1: {
            duration: { value: 1, unit: 'rounds' },
            damage: { d1: { formula: '1d6', type: 'poison' } },
            conditions: { 'off-guard': {} },
          },
          stage2: {
            duration: { value: 1, unit: 'rounds' },
            damage: { d1: { formula: '1d8', type: 'poison' } },
            conditions: { clumsy: { value: 1 } },
          },
        },
        publication: ORC,
        rules: [],
      },
    };

    const entry = mapFoundryDocument(afflictionDoc, { pack: 'equipment' });
    expect(entry).not.toBeNull();
    expect(entry!.category).toBe('affliction');
    expect(entry!.img).toBe(
      'systems/pf2e/icons/equipment/alchemical-items/alchemical-poisons/giant-centipede-venom.webp',
    );
    expect(entry!.system).toMatchObject({
      save: { type: 'fortitude', value: 17 },
      onset: { value: 1, unit: 'rounds' },
      duration: { value: 6, unit: 'rounds' },
      stages: [
        {
          damage: [{ formula: '1d6', damageType: 'poison' }],
          conditions: [{ slug: 'off-guard', value: null, linked: true }],
          duration: { value: 1, unit: 'rounds' },
        },
        { conditions: [{ slug: 'clumsy', value: 1, linked: true }] },
      ],
    });
    const comp = new Pf2eBilingualCompendium();
    const doc = comp.instantiateDocument(entry!, 'en');
    expect(doc.type).toBe('affliction');
    expect(doc.img).toContain('giant-centipede-venom.webp');
  });

  it('merges Delve Wiki (priority 1) with Babele pf2ru-translation (priority 2) including hazard fields', () => {
    const hazardDoc = {
      _id: 'hazAAAAAAAAAAAAA',
      name: 'Scythe Blades',
      type: 'hazard',
      img: 'systems/pf2e/icons/default-icons/hazard.svg',
      system: {
        details: {
          level: { value: 4 },
          isComplex: true,
          disable: 'Thievery DC 21',
          routine: '2 actions',
          reset: '1 minute',
          description: '<p>Blades sweep the hall.</p>',
          publication: ORC,
        },
        attributes: {
          ac: { value: 21 },
          hardness: 11,
          hp: { value: 44, max: 44, brokenThreshold: 22 },
          stealth: { value: 12, details: '(trained)' },
        },
        saves: { fortitude: { value: 14 }, reflex: { value: 8 }, will: { value: 0 } },
        traits: { rarity: 'common', size: { value: 'lg' }, value: ['mechanical', 'trap'] },
      },
      items: [],
    };

    const overlay: FoundryRuOverlay = {
      babeleByPackAndName: new Map([
        [
          'hazards::scythe blades',
          {
            name: 'Клинки-косы',
            desc: '<p>Лезвия проносятся по залу.</p>',
            disable: 'Воровство КС 21',
            routine: '2 действия',
            reset: '1 минута',
            stealthDetails: '(обучен)',
          },
        ],
      ]),
    };

    const entry = mapFoundryDocument(hazardDoc, { pack: 'hazards', overlay })!;
    expect(entry.nameRu).toBe('Клинки-косы');
    expect(entry.descRu).toContain('Лезвия');
    expect((entry.system.details as Record<string, unknown>).disable).toBe('Воровство КС 21');
    expect((entry.system.details as Record<string, unknown>).publication).toMatchObject({
      title: 'Pathfinder Player Core',
      license: 'ORC',
      remaster: true,
    });
    // Zero save (+0) is preserved rather than coerced to null, and stealth has no stored dc
    expect((entry.system.attributes as { saves: Record<string, number | null> }).saves).toEqual({
      fortitude: 14,
      reflex: 8,
      will: 0,
    });
    expect((entry.system.attributes as { stealth: Record<string, unknown> }).stealth).toEqual({
      value: 12,
      details: '(обучен)',
    });
    expect(entry.facets).toMatchObject({ isComplex: true, stealthDc: 22, hasRu: true });

    // Hazard with null stealth and hp.details preserves null stealth and maps hp.details + emitsSound
    const hauntDoc = {
      ...hazardDoc,
      _id: 'hauntAAAAAAAAAAA',
      name: 'Open Pit',
      system: {
        ...hazardDoc.system,
        details: { ...hazardDoc.system.details, isComplex: false },
        attributes: {
          ac: { value: 0 },
          hardness: 0,
          hp: { value: 10, max: 10, temp: 0, details: 'per 5-foot section' },
          stealth: { value: null, details: '' },
          emitsSound: true,
        },
        saves: { fortitude: { value: null }, reflex: { value: 0 }, will: { value: null } },
      },
    };
    const haunt = mapFoundryDocument(hauntDoc, { pack: 'hazards' })!;
    expect(haunt.system.attributes).toMatchObject({
      hp: { value: 10, max: 10, temp: 0, details: 'per 5-foot section' },
      stealth: { value: null, details: '' },
      saves: { fortitude: null, reflex: 0, will: null },
      emitsSound: 'always',
    });
    expect(haunt.facets.stealthDc).toBeUndefined();
  });

  it('does not invent simple complexity or a stealth DC when the hazard source omits them', () => {
    const doc = {
      _id: 'hazUnknownCompAAA',
      name: 'Unknown Hazard',
      type: 'hazard',
      system: {
        details: { level: { value: 2 }, description: '<p>Unknown.</p>', publication: ORC },
        attributes: {
          ac: { value: 0 },
          hardness: 0,
          hp: { value: 0, max: 0 },
          stealth: { value: null },
        },
        traits: { rarity: 'common', value: [] },
      },
      items: [],
    };
    const entry = mapFoundryDocument(doc, { pack: 'hazards' })!;
    expect(entry).not.toBeNull();
    expect((entry.system.details as Record<string, unknown>).isComplex).toBeUndefined();
    expect(entry.facets?.isComplex).toBeUndefined();
    expect(entry.facets?.stealthDc).toBeUndefined();

    const compendium = new Pf2eBilingualCompendium([entry]);
    expect(() => compendium.instantiateDocument(entry, 'en')).not.toThrow();
    const actor = compendium.instantiateDocument(entry, 'en') as ActorDocument;
    expect(actor.type).toBe('hazard');
    expect(
      compendium.search({ categories: ['hazard'], hazardComplexity: 'simple' }).entries,
    ).toEqual([]);
    expect(
      compendium.search({ categories: ['hazard'], hazardComplexity: 'complex' }).entries,
    ).toEqual([]);
    expect(compendium.search({ categories: ['hazard'] }).entries.map((e) => e.id)).toEqual([
      entry.id,
    ]);
  });

  it('supports schema-3 index encoding, traitMode AND/OR, onlyTranslated, sorting and Russian trait lookup', () => {
    const entries = mapAll();
    const imgs: string[] = [];
    const index: SegmentedCompendiumIndex = {
      format: 'delve-pf2e-compendium',
      schemaVersion: 3,
      version: 'test-3',
      builtAt: '2026-12-21T00:00:00Z',
      counts: { spell: 1, weapon: 1, npc: 1 },
      sources: ['Pathfinder Player Core', 'Pathfinder Monster Core'],
      imgs,
      traitLabels: {
        fire: 'Огонь',
        electricity: 'Электричество',
        agile: 'Быстрое',
        finesse: 'Точное',
      },
      segments: [{ file: 'compendium/all-000.json', category: 'all', count: 3, bytes: 100 }],
      rows: entries.map((e) => toIndexRow(e, 0, e.source.includes('Monster') ? 1 : 0, -1)),
    };

    const runtime = new SegmentedCompendiumRuntime(fetch);
    runtime.loadData(index, 'https://x.test/systems/pf2e/compendium.json');

    // Russian trait search
    expect(runtime.search({ text: 'электричество' }).entries[0]?.id).toBe('fvtt-spellAAAAAAAAAAA');
    // TraitMode OR matches both agile weapon and electricity spell
    const orRes = runtime.search({ traits: ['agile', 'electricity'], traitMode: 'or' });
    expect(orRes.totalMatches).toBe(2);
    // TraitMode AND requires both traits -> 0
    expect(
      runtime.search({ traits: ['agile', 'electricity'], traitMode: 'and' }).totalMatches,
    ).toBe(0);
    // onlyTranslated filters out untranslated weapon (Dogslicer has no RU name/desc in OVERLAY)
    const ruOnly = runtime.search({ onlyTranslated: true });
    expect(ruOnly.entries.map((e) => e.id).sort()).toEqual([
      'fvtt-npcAAAAAAAAAAAAA',
      'fvtt-spellAAAAAAAAAAA',
    ]);
    // Spell rank 0 matches cantrip Electric Arc
    expect(runtime.search({ categories: ['spell'], spellRanks: [0] }).totalMatches).toBe(1);
    expect(runtime.search({ categories: ['spell'], spellRanks: [1] }).totalMatches).toBe(0);
    // Parameterized trait formatter
    expect(formatTraitLabel('two-hand-d10', 'ru')).toBe('Двуручное d10');
    expect(formatTraitLabel('versatile-p', 'ru')).toBe('Универсальное К');
  });

  it('converts Foundry rollable-tables and criticaldeck extras for optional built-in modules', () => {
    const rt = mapFoundryRollTable({
      _id: 'rt1',
      name: '1st-Level Consumables',
      formula: '1d4',
      replacement: true,
      results: [{ range: [1, 4], weight: 4, name: 'Minor Healing Potion' }],
    });
    expect(rt).toMatchObject({ id: 'fvtt-rt-rt1', formula: '1d4' });
    expect(rt?.results).toHaveLength(1);

    const card = mapFoundryCriticalDeckCard({
      _id: 'cd1',
      name: 'Critical Fumble Deck #1',
      pages: [{ text: { content: '<section class="fumble-deck"><h1>Oops</h1></section>' } }],
    });
    expect(card).toMatchObject({ id: 'fvtt-cd-cd1', deck: 'critical-fumble' });
  });
});

describe('names of effects', () => {
  const entry = (category: string, nameEn: string, nameRu = nameEn) => ({
    category,
    nameEn,
    nameRu,
  });

  it('take the translation of their source', () => {
    const effects = [
      entry('effect', 'Spell Effect: Shield'),
      entry('effect', 'Stance: Crane Stance'),
      entry('effect', 'Effect: Treat Wounds (Critical Success)'),
      entry('effect', 'Effect: Treat Wounds Immunity'),
      entry('effect', 'Effect: Unheard Of'),
      entry('effect', 'Effect: Known', 'Эффект: своё имя'),
    ];
    const renamed = translateEffectNames([
      entry('shield', 'Shield', 'Щит (предмет)'),
      entry('spell', 'Shield', 'Щит'),
      entry('feat', 'Crane Stance', 'Стойка журавля'),
      entry('action', 'Treat Wounds', 'Лечить раны'),
      entry('feat', 'Known', 'Известное'),
      ...effects,
    ]);
    expect(effects.map((e) => e.nameRu)).toEqual([
      'Эффект заклинания: Щит',
      'Стойка журавля',
      'Эффект: Лечить раны (критический успех)',
      'Эффект: Невосприимчивость (Лечить раны)',
      'Effect: Unheard Of',
      'Эффект: своё имя',
    ]);
    expect(renamed).toHaveLength(4);
  });
});
