import { describe, expect, it } from 'vitest';
import type { CompendiumUuidResolution } from '@delve/sdk';
import { LazyPf2eCompendiumStore } from '../ui/lazyCompendiumStore.js';
import {
  Pf2eBilingualCompendium,
  SegmentedCompendiumRuntime,
  createCompendiumRuntimeClient,
  handleCompendiumRequest,
  toIndexRow,
  type CompendiumWorkerRequest,
  type Pf2eCompendiumEntry,
  type SegmentedCompendiumIndex,
} from './index.js';

const fid = (seed: string): string => seed.padEnd(16, '0').slice(0, 16);

function entry(
  seed: string,
  overrides: Partial<Pf2eCompendiumEntry> & { id?: string } = {},
): Pf2eCompendiumEntry {
  const base: Pf2eCompendiumEntry = {
    id: `fvtt-${fid(seed)}`,
    slug: seed.toLowerCase(),
    documentType: 'Item',
    category: 'feat',
    nameRu: '',
    nameEn: seed,
    descRu: '',
    descEn: '',
    level: 0,
    rarity: 'common',
    traits: [],
    source: 'Test Source',
    rules: [],
    system: {},
  };
  const { id: _overrideId, ...rest } = overrides;
  const merged = { ...base, ...rest };
  return {
    ...merged,
    nameRu: merged.nameRu || merged.nameEn,
    ...(overrides.id ? { id: overrides.id } : {}),
  };
}

const collisionId = fid('collide');
const mixedId = fid('mixed');
const hiddenRenamedId = fid('hiddenRen');

function fixtureEntries(): Pf2eCompendiumEntry[] {
  return [
    entry('prone', {
      slug: 'prone',
      category: 'condition',
      nameEn: 'Prone',
      nameRu: 'Распластанность',
      source: 'Pathfinder Player Core',
    }),
    entry('shAction', {
      slug: 'shield-block',
      category: 'action',
      nameEn: 'Shield Block',
      nameRu: 'Блок щитом',
      source: 'Pathfinder Monster Core',
    }),
    entry('shFeat1', {
      slug: 'shield-block',
      category: 'feat',
      nameEn: 'Shield Block',
      nameRu: 'Блок щитом',
      source: 'Pathfinder Player Core',
    }),
    entry('shFeat2', {
      slug: 'shield-block',
      category: 'feat',
      nameEn: 'Shield Block',
      nameRu: 'Блок щитом',
      source: 'Pathfinder Player Core',
    }),
    entry('react1', {
      slug: 'reactive-strike',
      category: 'action',
      nameEn: 'Reactive Strike',
      source: 'Pathfinder Player Core',
    }),
    entry('react2', {
      slug: 'reactive-strike',
      category: 'action',
      nameEn: 'Reactive Strike',
      source: 'Pathfinder Monster Core',
    }),
    entry('engaged', {
      slug: 'engaged',
      category: 'effect',
      nameEn: 'Engaged',
      nameRu: 'Вовлечено в бой',
      source: 'Pathfinder Kingmaker',
    }),
    entry('dotname', {
      slug: 'effect-walking-the-paths',
      category: 'effect',
      nameEn: 'Effect: Walking. The Paths',
      source: 'Test Book',
    }),
    entry('apostrophe', {
      slug: 'assassins-strike',
      category: 'feat',
      nameEn: "Assassin's Strike",
      source: 'Pathfinder Player Core',
    }),
    entry('colon', {
      slug: 'effect-walking-the-cardinal-paths',
      category: 'effect',
      nameEn: 'Effect: Walking the Cardinal Paths',
      source: 'Test Book',
    }),
    entry('hiddenRen', {
      id: `fvtt-menace-under-otari-bestiary-${hiddenRenamedId}`,
      slug: 'hidden-pit-bb',
      documentType: 'Actor',
      actorType: 'hazard',
      category: 'hazard',
      nameEn: 'Hidden Pit (BB)',
      nameRu: 'Замаскированная яма (BB)',
      source: 'Pathfinder Beginner Box',
    }),
    entry('actorNorm', {
      slug: 'bridge-goblin',
      documentType: 'Actor',
      actorType: 'npc',
      category: 'npc',
      nameEn: 'Bridge Goblin',
      nameRu: 'Мостовой гоблин',
      source: 'Pathfinder Monster Core',
    }),
    entry('collide', {
      slug: 'collision-normal',
      category: 'feat',
      nameEn: 'Collision Normal',
      source: 'Other Book',
    }),
    entry('collide', {
      id: `fvtt-feats-srd-${collisionId}`,
      slug: 'collision-feat',
      category: 'feat',
      nameEn: 'Collision Feat',
      source: 'Pathfinder Player Core',
    }),
    entry('mixed', {
      id: `fvtt-bestiary-${mixedId}`,
      slug: 'mixed-actor',
      documentType: 'Actor',
      actorType: 'npc',
      category: 'npc',
      nameEn: 'Mixed Actor',
    }),
    entry('mixed', {
      id: `fvtt-spells-srd-${mixedId}`,
      slug: 'mixed-item',
      category: 'spell',
      nameEn: 'Mixed Item',
    }),
    entry('spellPresti', {
      slug: 'prestidigitation',
      category: 'spell',
      nameEn: 'Prestidigitation',
      nameRu: 'Мелкие фокусы',
      source: 'Pathfinder Player Core',
    }),
  ];
}

function buildFixtureSegmented(entries: Pf2eCompendiumEntry[]) {
  const files = new Map<string, unknown>();
  const items = entries.filter((e) => e.documentType === 'Item');
  const actors = entries.filter((e) => e.documentType === 'Actor');
  files.set('https://x.test/systems/pf2e/compendium/items-000.json', { entries: items });
  files.set('https://x.test/systems/pf2e/compendium/actors-000.json', { entries: actors });
  const sources = [...new Set(entries.map((e) => e.source))];
  const index: SegmentedCompendiumIndex = {
    format: 'delve-pf2e-compendium',
    schemaVersion: 2,
    version: 'uuid-test-1',
    builtAt: '2026-12-26T00:00:00Z',
    counts: {},
    sources,
    segments: [
      { file: 'compendium/items-000.json', category: 'items', count: items.length, bytes: 0 },
      { file: 'compendium/actors-000.json', category: 'actors', count: actors.length, bytes: 0 },
    ],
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
  return { fetchImpl, calls, files, index };
}

describe('PF2e compendium UUID resolver', () => {
  const resolver = new Pf2eBilingualCompendium(fixtureEntries());
  const resolve = (uuid: string): CompendiumUuidResolution => resolver.resolveUuid(uuid);
  const uuid = (pack: string, docType: 'Item' | 'Actor', key: string): string =>
    `Compendium.pf2e.${pack}.${docType}.${key}`;

  it('resolves Item and Actor ids, including collision-renamed pack ids', () => {
    expect(resolve(uuid('conditionitems', 'Item', fid('prone')))).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('prone')}`,
      documentType: 'Item',
      matchedBy: 'id',
      packVerified: false,
    });
    expect(resolve(uuid('pathfinder-monster-core', 'Actor', fid('actorNorm')))).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('actorNorm')}`,
      documentType: 'Actor',
      matchedBy: 'id',
      packVerified: false,
    });
    expect(resolve(uuid('menace-under-otari-bestiary', 'Actor', hiddenRenamedId))).toEqual({
      status: 'ok',
      entryId: `fvtt-menace-under-otari-bestiary-${hiddenRenamedId}`,
      documentType: 'Actor',
      matchedBy: 'pack-id',
      packVerified: true,
    });
    expect(resolve(uuid('feats-srd', 'Item', collisionId))).toEqual({
      status: 'ok',
      entryId: `fvtt-feats-srd-${collisionId}`,
      documentType: 'Item',
      matchedBy: 'pack-id',
      packVerified: true,
    });
    // A collided base id with an unrelated pack cannot be proven: it stays ambiguous and
    // never offers the record known to belong to another pack.
    expect(resolve(uuid('other-pack', 'Item', collisionId))).toEqual({
      status: 'ambiguous',
      candidates: [
        {
          entryId: `fvtt-${collisionId}`,
          documentType: 'Item',
          name: 'Collision Normal',
          category: 'feat',
          source: 'Other Book',
          level: 0,
        },
      ],
    });
    expect(resolve(collisionId)).toMatchObject({
      status: 'ambiguous',
      candidates: expect.arrayContaining([
        expect.objectContaining({ entryId: `fvtt-${collisionId}` }),
        expect.objectContaining({ entryId: `fvtt-feats-srd-${collisionId}` }),
      ]),
    });
    // A proven pack match still wins over an unproven base record of the same id.
    expect(resolve(uuid('mystery-pack', 'Item', collisionId))).toMatchObject({
      status: 'ambiguous',
      candidates: [expect.objectContaining({ entryId: `fvtt-${collisionId}` })],
    });
  });

  it('keeps a collided base id ambiguous for an unproven pack while the proven pack wins', () => {
    const local = new Pf2eBilingualCompendium(fixtureEntries());
    const matched = local.resolveUuid(uuid('feats-srd', 'Item', collisionId));
    expect(matched).toEqual({
      status: 'ok',
      entryId: `fvtt-feats-srd-${collisionId}`,
      documentType: 'Item',
      matchedBy: 'pack-id',
      packVerified: true,
    });
    const unproven = local.resolveUuid(uuid('some-unproven-pack', 'Item', collisionId));
    expect(unproven).toEqual({
      status: 'ambiguous',
      candidates: [
        {
          entryId: `fvtt-${collisionId}`,
          documentType: 'Item',
          name: 'Collision Normal',
          category: 'feat',
          source: 'Other Book',
          level: 0,
        },
      ],
    });
    const wrongType = local.resolveUuid(uuid('some-unproven-pack', 'Actor', collisionId));
    expect(wrongType).toEqual({ status: 'missing' });
  });

  it('resolves exact names, punctuation, dots, colons, apostrophes and parentheses', () => {
    expect(resolve(uuid('conditionitems', 'Item', 'Prone'))).toMatchObject({
      status: 'ok',
      entryId: `fvtt-${fid('prone')}`,
      matchedBy: 'name',
      packVerified: false,
    });
    expect(resolve(uuid('feat-effects', 'Item', 'Effect: Walking. The Paths'))).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('dotname')}`,
      documentType: 'Item',
      matchedBy: 'name',
      packVerified: false,
    });
    expect(resolve(uuid('feats-srd', 'Item', "Assassin's Strike"))).toMatchObject({
      status: 'ok',
      entryId: `fvtt-${fid('apostrophe')}`,
      matchedBy: 'name',
    });
    expect(resolve(uuid('feats-srd', 'Item', 'Assassin’s Strike'))).toMatchObject({
      status: 'ok',
      entryId: `fvtt-${fid('apostrophe')}`,
      matchedBy: 'name',
    });
    expect(resolve(uuid('feat-effects', 'Item', 'Effect: Walking the Cardinal Paths'))).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('colon')}`,
      documentType: 'Item',
      matchedBy: 'name',
      packVerified: false,
    });
    // Pack-confirmed by the renamed id and by name.
    expect(resolve(uuid('menace-under-otari-bestiary', 'Actor', 'Hidden Pit (BB)'))).toEqual({
      status: 'ok',
      entryId: `fvtt-menace-under-otari-bestiary-${hiddenRenamedId}`,
      documentType: 'Actor',
      matchedBy: 'name',
      packVerified: true,
    });
    // Surrounding whitespace is ignored.
    expect(resolve(`  ${uuid('conditionitems', 'Item', 'Prone')}  `)).toMatchObject({
      status: 'ok',
      entryId: `fvtt-${fid('prone')}`,
    });
    // Foundry ids keep their case.
    expect(
      resolve(uuid('menace-under-otari-bestiary', 'Actor', hiddenRenamedId.toLowerCase())),
    ).toEqual({ status: 'missing' });
  });

  it('handles same-name entries, multiple candidates and pack categories without guessing', () => {
    expect(resolve(uuid('feats-srd', 'Item', 'Shield Block'))).toMatchObject({
      status: 'ambiguous',
      candidates: [
        expect.objectContaining({ entryId: `fvtt-${fid('shFeat1')}`, documentType: 'Item' }),
        expect.objectContaining({ entryId: `fvtt-${fid('shFeat2')}`, documentType: 'Item' }),
      ],
    });
    expect(resolve(uuid('classfeatures', 'Item', 'Shield Block'))).toMatchObject({
      status: 'ambiguous',
      candidates: expect.arrayContaining([
        expect.objectContaining({ entryId: `fvtt-${fid('shFeat1')}` }),
        expect.objectContaining({ entryId: `fvtt-${fid('shFeat2')}` }),
      ]),
    });
    expect(resolve(uuid('bestiary-ability-glossary-srd', 'Item', 'Shield Block'))).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('shAction')}`,
      documentType: 'Item',
      matchedBy: 'name',
      packVerified: false,
    });
    expect(resolve(uuid('conditionitems', 'Item', 'Shield Block'))).toEqual({
      status: 'missing',
    });
    expect(resolve(uuid('bestiary-ability-glossary-srd', 'Item', 'Reactive Strike'))).toMatchObject(
      {
        status: 'ambiguous',
        candidates: expect.arrayContaining([
          expect.objectContaining({ entryId: `fvtt-${fid('react1')}` }),
          expect.objectContaining({ entryId: `fvtt-${fid('react2')}` }),
        ]),
      },
    );
    expect(resolve(uuid('kingmaker-features', 'Item', 'Engaged'))).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('engaged')}`,
      documentType: 'Item',
      matchedBy: 'name',
      packVerified: false,
    });
    // Unknown pack never resolves by a global name match alone.
    expect(resolve(uuid('mystery-pack', 'Item', 'Prone'))).toMatchObject({
      status: 'ambiguous',
      candidates: [expect.objectContaining({ entryId: `fvtt-${fid('prone')}` })],
    });
  });

  it('distinguishes names similar to Foundry ids and never substitutes an approximate name', () => {
    expect(resolve(uuid('spells-srd', 'Item', 'Prestidigitation'))).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('spellPresti')}`,
      documentType: 'Item',
      matchedBy: 'name',
      packVerified: false,
    });
    expect(resolve(uuid('spells-srd', 'Item', 'Prestidigitatio'))).toEqual({
      status: 'missing',
    });
    expect(resolve(uuid('equipment-effects', 'Item', 'QRezZjISFbIWF9Wp'))).toEqual({
      status: 'missing',
    });
  });

  it('rejects incompatible document types and unsupported UUID kinds', () => {
    expect(resolve(uuid('menace-under-otari-bestiary', 'Item', hiddenRenamedId))).toEqual({
      status: 'missing',
    });
    expect(resolve(uuid('bestiary', 'Item', mixedId))).toEqual({ status: 'missing' });
    expect(resolve(uuid('spells-srd', 'Item', mixedId))).toEqual({
      status: 'ok',
      entryId: `fvtt-spells-srd-${mixedId}`,
      documentType: 'Item',
      matchedBy: 'pack-id',
      packVerified: true,
    });
    expect(resolve(uuid('bestiary', 'Actor', mixedId))).toEqual({
      status: 'ok',
      entryId: `fvtt-bestiary-${mixedId}`,
      documentType: 'Actor',
      matchedBy: 'pack-id',
      packVerified: true,
    });

    for (const value of [
      'Actor.abc',
      'Item.abc',
      'Item.abc.Item.def',
      'Token.abc.Item.def',
      'JournalEntry.abc',
      'JournalEntry.abc.JournalEntryPage.def',
      'Scene.abc',
      'Macro.abc',
      'Compendium.pf2e.journals.JournalEntry.abc',
      'Compendium.pf2e.journals.JournalEntry.abc.JournalEntryPage.def',
      'Compendium.pf2e.action-macros.Macro.Withstand',
      'Compendium.pf2e.rollable-tables.RollTable.Wellspring Surges',
      `Compendium.pf2e.pathfinder-monster-core.Actor.${fid('actorNorm')}.Item.${fid('prone')}`,
      `Compendium.pf2e.conditionitems.Item.${fid('prone')}.Item.${fid('prone')}`,
      '{item|flags.system.rulesSelections.feat}',
      '{actor|flags.system.rulesSelections.feat}',
      'Compendium.dnd5e.items.Item.Sword',
    ]) {
      expect(resolve(value), value).toEqual({ status: 'unsupported' });
    }
  });

  it('returns invalid for malformed or empty references', () => {
    for (const value of [
      '',
      '   ',
      'not-a-uuid',
      'Compendium',
      'Compendium.pf2e',
      'Compendium.pf2e.conditionitems',
      'Compendium.pf2e.conditionitems.Item',
      'Compendium.pf2e.conditionitems.Item.',
      'Compendium.pf2e..Item.Prone',
      'Compendium.pf2e.conditionitems..Prone',
      '@UUID[Compendium.pf2e.conditionitems.Item.Prone]',
      'slug:unknown-category:prone',
    ]) {
      expect(resolve(value), value).toEqual({ status: 'invalid' });
    }
  });

  it('resolves explicit slug references with ambiguity checks', () => {
    expect(resolve('slug:condition:prone')).toEqual({
      status: 'ok',
      entryId: `fvtt-${fid('prone')}`,
      documentType: 'Item',
      matchedBy: 'slug',
      packVerified: false,
    });
    expect(resolve('slug:feat:shield-block')).toMatchObject({
      status: 'ambiguous',
      candidates: expect.arrayContaining([
        expect.objectContaining({ entryId: `fvtt-${fid('shFeat1')}` }),
        expect.objectContaining({ entryId: `fvtt-${fid('shFeat2')}` }),
      ]),
    });
    expect(resolve('slug:feat:none')).toEqual({ status: 'missing' });
  });

  it('builds the resolution index once and does not load segments or mutate entries', async () => {
    const entries = fixtureEntries();
    const snapshot = JSON.stringify(entries);
    const { fetchImpl, calls } = buildFixtureSegmented(entries);
    const runtime = new SegmentedCompendiumRuntime(fetchImpl);
    await runtime.load('https://x.test/systems/pf2e/compendium.json');
    expect(runtime.uuidResolutionIndexBuilds).toBe(0);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe('https://x.test/systems/pf2e/casting-times.json');

    const first = runtime.resolveUuid(uuid('conditionitems', 'Item', 'Prone'));
    const second = runtime.resolveUuid(uuid('feats-srd', 'Item', 'Shield Block'));
    const again = runtime.resolveUuid(uuid('conditionitems', 'Item', 'Prone'));
    expect(first).toEqual(again);
    expect(second.status).toBe('ambiguous');
    expect(runtime.uuidResolutionIndexBuilds).toBe(1);
    expect(calls.filter((url) => url.includes('/compendium/'))).toEqual([]);
    expect(calls).toHaveLength(2);

    const direct = new Pf2eBilingualCompendium(entries);
    direct.resolveUuid(uuid('conditionitems', 'Item', 'Prone'));
    direct.resolveUuid(uuid('feats-srd', 'Item', 'Shield Block'));
    expect(direct.uuidResolutionIndexBuilds).toBe(1);
    expect(JSON.stringify(entries)).toBe(snapshot);
  });

  it('returns identical results through the Worker protocol and inline runtime', async () => {
    const entries = fixtureEntries();
    const inline = createCompendiumRuntimeClient({
      fetchImpl: buildFixtureSegmented(entries).fetchImpl,
      workerFactory: null,
    });
    await inline.load('https://x.test/systems/pf2e/compendium.json');

    const workerFiles = buildFixtureSegmented(entries);
    const workerRuntime = new SegmentedCompendiumRuntime(workerFiles.fetchImpl);
    const sentOps: string[] = [];
    const worker = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage(message: CompendiumWorkerRequest) {
        const cloned = structuredClone(message);
        sentOps.push(cloned.op);
        void handleCompendiumRequest(workerRuntime, cloned).then(
          (result) =>
            this.onmessage?.({
              data: { id: cloned.id, ok: true, result: structuredClone(result) },
            }),
          (err: unknown) =>
            this.onmessage?.({
              data: {
                id: cloned.id,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              },
            }),
        );
      },
      terminate: () => {},
    };
    const viaWorker = createCompendiumRuntimeClient({
      fetchImpl: workerFiles.fetchImpl,
      workerFactory: () => worker as unknown as Worker,
    });
    await viaWorker.load('https://x.test/systems/pf2e/compendium.json');

    const samples = [
      uuid('conditionitems', 'Item', 'Prone'),
      uuid('feats-srd', 'Item', 'Shield Block'),
      uuid('kingmaker-features', 'Item', 'Engaged'),
      uuid('feats-srd', 'Item', collisionId),
      collisionId,
      uuid('equipment-effects', 'Item', 'QRezZjISFbIWF9Wp'),
      'Compendium.pf2e.journals.JournalEntry.abc',
      '{item|flags.system.rulesSelections.feat}',
      'not-a-uuid',
      'slug:feat:shield-block',
    ];
    for (const sample of samples) {
      const [inlineResult, workerResult] = await Promise.all([
        inline.resolveUuid(sample),
        viaWorker.resolveUuid(sample),
      ]);
      expect(workerResult, sample).toEqual(inlineResult);
    }
    expect(sentOps.filter((op) => op === 'resolveUuid').length).toBeGreaterThanOrEqual(samples.length);
    expect(workerFiles.calls.filter((url) => url.includes('/compendium/'))).toEqual([]);
    inline.dispose();
    viaWorker.dispose();
  });

  it('works through the store before the browser is opened and keeps instantiateEntry intact', async () => {
    const entries = fixtureEntries();
    const { fetchImpl, calls } = buildFixtureSegmented(entries);
    const store = new LazyPf2eCompendiumStore({
      compendiumUrl: 'https://x.test/systems/pf2e/compendium.json',
      fetchImpl,
    });
    expect(store.isLoaded()).toBe(false);
    const results = await Promise.all([
      store.resolveUuid(uuid('conditionitems', 'Item', 'Prone')),
      store.resolveUuid(uuid('conditionitems', 'Item', 'Prone')),
      store.resolveUuid(uuid('menace-under-otari-bestiary', 'Actor', 'Hidden Pit (BB)')),
    ]);
    expect(store.isLoaded()).toBe(true);
    expect(results[0]).toMatchObject({ status: 'ok', entryId: `fvtt-${fid('prone')}` });
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toMatchObject({
      status: 'ok',
      entryId: `fvtt-menace-under-otari-bestiary-${hiddenRenamedId}`,
      packVerified: true,
    });
    expect(calls.filter((url) => url.includes('/compendium/'))).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe('https://x.test/systems/pf2e/casting-times.json');

    // Synchronous entry lookup and instantiateEntry keep their original behavior.
    const stored = await store.getEntry(`fvtt-${fid('prone')}`);
    expect(stored?.nameEn).toBe('Prone');
    const doc = store.compendium.instantiateDocument(stored!, 'en');
    expect(doc.name).toBe('Prone');
    store.dispose();
    await expect(store.resolveUuid(uuid('conditionitems', 'Item', 'Prone'))).resolves.toEqual({
      status: 'unavailable',
    });
  });

  it('supports the built-in core fallback and distinguishes unavailable from missing', async () => {
    const coreStore = new LazyPf2eCompendiumStore();
    const fireball = await coreStore.resolveUuid('Compendium.pf2e.spells-srd.Item.Fireball');
    expect(fireball).toMatchObject({
      status: 'ok',
      documentType: 'Item',
      matchedBy: 'name',
      packVerified: false,
    });
    await expect(
      coreStore.resolveUuid('Compendium.pf2e.spells-srd.Item.Definitely Missing Document'),
    ).resolves.toEqual({ status: 'missing' });
    // Existing instantiateEntry still works after UUID resolution.
    const instantiated = await coreStore.instantiateEntry('core-spell-fireball');
    expect(instantiated?.kind).toBe('Item');
    coreStore.dispose();

    const unavailableStore = new LazyPf2eCompendiumStore({
      compendiumUrl: 'https://x.test/systems/pf2e/compendium.json',
      fetchImpl: (async () => {
        throw new Error('offline');
      }) as typeof fetch,
    });
    await expect(
      unavailableStore.resolveUuid('Compendium.pf2e.spells-srd.Item.Definitely Missing Document'),
    ).resolves.toEqual({ status: 'unavailable' });
    unavailableStore.dispose();
  });

  it('exposes optional candidate metadata from summaries for the choice dialog', () => {
    const local = new Pf2eBilingualCompendium([
      entry('meta1', {
        category: 'feat',
        nameEn: 'Shield Block',
        nameRu: 'Блок щитом',
        source: 'Test Source',
        level: 4,
        img: 'icons/feats/shield.webp',
      }),
      entry('meta2', {
        category: 'feat',
        nameEn: 'Shield Block',
        nameRu: 'Блок щитом',
        source: 'Test Source',
        level: 4,
      }),
    ]);
    expect(local.resolveUuid(uuid('feats-srd', 'Item', 'Shield Block'))).toMatchObject({
      status: 'ambiguous',
      candidates: expect.arrayContaining([
        expect.objectContaining({
          entryId: `fvtt-${fid('meta1')}`,
          name: 'Блок щитом',
          altName: 'Shield Block',
          category: 'feat',
          source: 'Test Source',
          level: 4,
          icon: 'icons/feats/shield.webp',
        }),
        expect.objectContaining({
          entryId: `fvtt-${fid('meta2')}`,
          name: 'Блок щитом',
          altName: 'Shield Block',
          category: 'feat',
          source: 'Test Source',
          level: 4,
        }),
      ]),
    });
  });

  it('does not reuse a stale index after reload', async () => {
    const entriesA = fixtureEntries();
    const { fetchImpl } = buildFixtureSegmented(entriesA);
    const runtime = new SegmentedCompendiumRuntime(fetchImpl);
    await runtime.load('https://x.test/systems/pf2e/compendium.json');
    expect(runtime.resolveUuid(uuid('conditionitems', 'Item', 'Prone')).status).toBe('ok');
    expect(runtime.uuidResolutionIndexBuilds).toBe(1);

    const { index } = buildFixtureSegmented([entriesA[1]!]);
    runtime.loadData(structuredClone(index), 'https://x.test/systems/pf2e/compendium.json');
    expect(runtime.uuidResolutionIndexBuilds).toBe(0);
    expect(runtime.resolveUuid(uuid('conditionitems', 'Item', 'Prone'))).toEqual({
      status: 'missing',
    });
    expect(runtime.uuidResolutionIndexBuilds).toBe(1);
  });
});
