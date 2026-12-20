import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LazyPf2eCompendiumStore } from '../ui/lazyCompendiumStore.js';
import {
  Pf2eBilingualCompendium,
  SegmentedCompendiumRuntime,
  compendiumHtmlToText,
  createCompendiumRuntimeClient,
  embeddedFromEntry,
  expandEmbeddedRefs,
  mapFoundryDocument,
  toIndexRow,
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
      damageFormula: '2d4',
      damageType: 'electricity',
      heightening: { type: 'interval', interval: 1, damage: '1d4' },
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
      skills: { stealth: 5, 'bridge-lore': 4 },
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
    expect(strike.system.damageRolls).toEqual([{ damage: '1d6', damageType: 'slashing' }]);
    const spellItem = actor.items.find((i) => i.type === 'spell')!;
    expect(spellItem.id).toBe('npcSpellAAAAAAAA');
    expect(spellItem.system.entryId).toBe('entryAAAAAAAAAAA');
    const entryItem = actor.items.find((i) => i.type === 'spellcastingEntry')!;
    expect(entryItem.system.slots).toMatchObject({ '0': { preparedIds: ['npcSpellAAAAAAAA'] } });
    expect(compendium.instantiateDocument(weapon!, 'en').type).toBe('weapon');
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
    expect(items.map((i) => i.type).sort()).toEqual(['melee', 'spell', 'spellcastingEntry']);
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
    'the built compendium indexes the books and finds Russian names',
    () => {
      const runtime = new SegmentedCompendiumRuntime(fetch);
      const info = runtime.loadData(JSON.parse(fs.readFileSync(builtIndex, 'utf8')), builtIndex);
      expect(info.count).toBeGreaterThan(20_000);
      const hits = runtime.search({ text: 'гоблин', categories: ['npc'], limit: 5 });
      expect(hits.totalMatches).toBeGreaterThan(0);
      expect(runtime.search({ text: 'fireball' }).entries[0]?.category).toBe('spell');
    },
  );
});
