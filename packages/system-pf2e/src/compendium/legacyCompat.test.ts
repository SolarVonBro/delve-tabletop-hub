import { describe, expect, it } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor, preparePf2eItem } from '../actors/index.js';
import {
  ammoKindsOf,
  ammoStackOf,
  isAmmoFor,
  isAmmoItem,
  weaponAmmoRules,
} from '../inventory/index.js';
import { LazyPf2eCompendiumStore } from '../ui/lazyCompendiumStore.js';
import {
  Pf2eBilingualCompendium,
  expandEmbeddedRefs,
  normalizeLegacyCompendiumEntry,
  type Pf2eCompendiumEntry,
  type Pf2eEmbeddedItem,
} from './index.js';
import { createPf2eItem } from '../schemas/index.js';
import {
  buildSegmentedCompendiumFixture,
  makeCompendiumEntry,
} from '../../tests/compendiumTestFixtures.js';

const LEGACY_AMMO_ID = 'fvtt-ammoLegacyAAAAAA';
const LEGACY_OTHER_ID = 'fvtt-treasOtherAAAAAA';
const LEGACY_ART_ID = 'fvtt-treasArtAAAAAAA';
const MODERN_COIN_ID = 'fvtt-coinModernAAAAAA';
const MODERN_GEM_ID = 'fvtt-gemModernAAAAAAA';
const MODERN_AMMO_ID = 'fvtt-ammoModernAAAAAA';
const MODERN_POTION_ID = 'fvtt-potionModernAAAA';
const UNKNOWN_TREASURE_ID = 'fvtt-treasUnknownAAA';
const UNKNOWN_CONSUMABLE_ID = 'fvtt-consUnknownAAAAA';

const physical = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  level: 1,
  quantity: 2,
  bulk: 'L',
  price: { value: { pp: 0, gp: 0, sp: 2, cp: 0 }, per: 1 },
  material: { type: null, grade: null },
  hardness: 0,
  hp: { value: 0, max: 0 },
  ...extra,
});

function entryOf(overrides: Partial<Pf2eCompendiumEntry>): Pf2eCompendiumEntry {
  return makeCompendiumEntry(0, {
    documentType: 'Item',
    partial: false,
    descEn: '<p>English description</p>',
    descRu: '<p>Русское описание</p>',
    rules: [],
    ...overrides,
  });
}

function legacyAmmoEntry(
  id = LEGACY_AMMO_ID,
  extra: Partial<Pf2eCompendiumEntry> = {},
): Pf2eCompendiumEntry {
  const base = entryOf({
    id,
    slug: 'arrows',
    category: 'consumable',
    nameEn: 'Arrows',
    nameRu: 'Стрелы',
    level: 0,
    traits: ['consumable', 'magical'],
    priceCp: 1,
    source: 'Core Rulebook',
    rules: [{ key: 'Note', selector: 'x', text: 'rule' }],
    system: physical({
      level: 0,
      quantity: 20,
      price: { value: { pp: 0, gp: 0, sp: 1, cp: 0 }, per: 10 },
      category: 'ammo',
      baseItem: 'arrows',
      craftableAs: null,
      uses: { value: 1, max: 1, autoDestroy: true },
      spellId: null,
      damage: null,
      otherTags: ['legacy-tag'],
    }),
  });
  return { ...base, ...extra, system: { ...base.system, ...(extra.system ?? {}) } };
}

function treasureEntry(
  id: string,
  category: string,
  overrides: Partial<Pf2eCompendiumEntry> = {},
): Pf2eCompendiumEntry {
  const base = entryOf({
    id,
    slug: id,
    category: 'treasure',
    nameEn: 'Legacy Treasure',
    nameRu: 'Старое сокровище',
    level: 0,
    traits: [],
    source: 'Core Rulebook',
    system: physical({
      level: 0,
      quantity: 3,
      bulk: 1,
      price: { value: { pp: 0, gp: 10, sp: 0, cp: 0 }, per: 1 },
      category,
      denomination: null,
      stackGroup: category === 'coin' ? 'coins' : category === 'gem' ? 'gems' : null,
    }),
  });
  return { ...base, ...overrides, system: { ...base.system, ...(overrides.system ?? {}) } };
}

function actorEntry(
  id: string,
  nameEn: string,
  embeddedItems: readonly Pf2eEmbeddedItem[],
): Pf2eCompendiumEntry {
  return entryOf({
    id,
    slug: id.replace(/^fvtt-/, '').toLowerCase(),
    documentType: 'Actor',
    actorType: 'npc',
    category: 'npc',
    nameEn,
    nameRu: `${nameEn} (RU)`,
    level: 1,
    traits: ['goblin', 'humanoid'],
    source: 'Bestiary',
    system: { details: { level: 1, publicNotes: '' } },
    embeddedItems,
  });
}

function fixtureEntries(): Pf2eCompendiumEntry[] {
  return [
    legacyAmmoEntry(),
    treasureEntry(LEGACY_OTHER_ID, 'other', {
      nameEn: 'Legacy Violin',
      nameRu: 'Старая скрипка',
    }),
    treasureEntry(LEGACY_ART_ID, 'art', {
      nameEn: 'Legacy Statue',
      nameRu: 'Старая статуя',
    }),
    treasureEntry(MODERN_COIN_ID, 'coin', {
      nameEn: 'Gold Coin',
      nameRu: 'Золотая монета',
      system: { denomination: 'gp', stackGroup: 'coins' },
    }),
    treasureEntry(MODERN_GEM_ID, 'gem', {
      nameEn: 'Ruby',
      nameRu: 'Рубин',
      system: { denomination: null, stackGroup: 'gems' },
    }),
    entryOf({
      id: MODERN_AMMO_ID,
      slug: 'bolts',
      category: 'ammo',
      nameEn: 'Bolts',
      nameRu: 'Болты',
      level: 0,
      traits: ['consumable'],
      system: {
        ...physical({
          level: 0,
          baseItem: 'bolts',
          craftableAs: null,
          uses: { value: 1, max: 1, autoDestroy: true },
        }),
      },
    }),
    entryOf({
      id: MODERN_POTION_ID,
      slug: 'minor-healing-potion',
      category: 'consumable',
      nameEn: 'Minor Healing Potion',
      nameRu: 'Малое зелье лечения',
      system: physical({
        category: 'potion',
        uses: { value: 1, max: 1, autoDestroy: true },
        damage: null,
      }),
    }),
    treasureEntry(UNKNOWN_TREASURE_ID, 'relic'),
    entryOf({
      id: UNKNOWN_CONSUMABLE_ID,
      slug: 'unknown-consumable',
      category: 'consumable',
      nameEn: 'Unknown Consumable',
      nameRu: 'Неизвестный расходник',
      system: physical({ category: 'ammo-v2' }),
    }),
  ];
}

function compactArrowsItem(id: string, overrides: Record<string, unknown> = {}): Pf2eEmbeddedItem {
  return {
    id,
    name: 'Arrows',
    nameRu: 'Стрелы',
    type: 'consumable',
    sourceRef: LEGACY_AMMO_ID,
    compact: true,
    system: {
      quantity: 20,
      carryType: 'stowed',
      ...overrides,
    },
  };
}

async function openStore(entries: readonly Pf2eCompendiumEntry[]) {
  const fixture = buildSegmentedCompendiumFixture(entries);
  const store = new LazyPf2eCompendiumStore({
    compendiumUrl: fixture.indexUrl,
    fetchImpl: fixture.fetchImpl,
  });
  await store.ensureLoaded();
  return { store, fixture };
}

describe('legacy compendium compatibility normalizer', () => {
  it('converts legacy consumable ammunition to ammo and preserves significant data', () => {
    const source = legacyAmmoEntry(LEGACY_AMMO_ID, {
      system: {
        identification: {
          status: 'unidentified',
          unidentified: { name: '???', img: '', description: 'hidden' },
        },
        identified: false,
        unidentified: true,
        baseItem: 'magazine-repeating-crossbow',
        craftableAs: ['arrows', 'bolts'],
      },
    });
    const snapshot = JSON.stringify(source);

    const normalized = normalizeLegacyCompendiumEntry(source);
    expect(normalized).not.toBe(source);
    expect(normalized.category).toBe('ammo');
    expect(normalized.system).toMatchObject({
      level: 0,
      quantity: 20,
      bulk: 'L',
      price: { value: { pp: 0, gp: 0, sp: 1, cp: 0 }, per: 10 },
      baseItem: 'repeating-crossbow-magazine',
      craftableAs: ['arrows', 'bolts'],
      uses: { value: 1, max: 1, autoDestroy: true },
      otherTags: ['legacy-tag'],
      identified: false,
      unidentified: true,
      identification: {
        status: 'unidentified',
        unidentified: { name: '???', img: '', description: 'hidden' },
      },
    });
    expect('category' in normalized.system).toBe(false);
    expect('spellId' in normalized.system).toBe(false);
    expect('damage' in normalized.system).toBe(false);
    expect(normalized.nameRu).toBe('Стрелы');
    expect(normalized.descRu).toBe('<p>Русское описание</p>');
    expect(normalized.descEn).toBe('<p>English description</p>');
    expect(normalized.rules).toEqual(source.rules);
    expect(normalized.traits).toEqual(source.traits);

    expect(JSON.stringify(source)).toBe(snapshot);
    expect(normalizeLegacyCompendiumEntry(normalized)).toBe(normalized);
  });

  it('keeps modern ammo, ordinary consumables and modern coin/gem unchanged', () => {
    const entries = fixtureEntries();
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    // Correct modern treasures, ammunition and normal consumables stay untouched.
    for (const id of [MODERN_AMMO_ID, MODERN_POTION_ID, MODERN_COIN_ID, MODERN_GEM_ID]) {
      const entry = byId.get(id)!;
      expect(normalizeLegacyCompendiumEntry(entry)).toBe(entry);
    }
    const coin = byId.get(MODERN_COIN_ID)!;
    const compendium = new Pf2eBilingualCompendium(entries);
    const coinDoc = compendium.instantiateDocument(coin, 'en') as ItemDocument;
    expect(coinDoc.type).toBe('treasure');
    expect(coinDoc.system).toMatchObject({
      category: 'coin',
      stackGroup: 'coins',
      denomination: 'gp',
      quantity: 3,
    });
  });

  it('maps legacy treasure other to null and art to art-object without losing fields', () => {
    const other = treasureEntry(LEGACY_OTHER_ID, 'other', {
      system: {
        identification: {
          status: 'identified',
          unidentified: { name: '', img: '', description: '' },
        },
      },
    });
    const art = treasureEntry(LEGACY_ART_ID, 'art');
    const otherSnapshot = JSON.stringify(other);
    const artSnapshot = JSON.stringify(art);

    const normalizedOther = normalizeLegacyCompendiumEntry(other);
    expect(normalizedOther).not.toBe(other);
    expect(normalizedOther.system.category).toBeNull();
    expect(normalizedOther.system).toMatchObject({
      quantity: 3,
      bulk: 1,
      price: { value: { pp: 0, gp: 10, sp: 0, cp: 0 }, per: 1 },
      stackGroup: null,
    });
    expect(normalizedOther.system.identification).toEqual(other.system.identification);
    expect(JSON.stringify(other)).toBe(otherSnapshot);
    expect(normalizeLegacyCompendiumEntry(normalizedOther)).toBe(normalizedOther);

    const normalizedArt = normalizeLegacyCompendiumEntry(art);
    expect(normalizedArt.system.category).toBe('art-object');
    expect(JSON.stringify(art)).toBe(artSnapshot);
    expect(normalizeLegacyCompendiumEntry(normalizedArt)).toBe(normalizedArt);
  });

  it('leaves unsupported unknown categories untouched and rejected by strict schemas', () => {
    const entries = fixtureEntries();
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const unknownTreasure = byId.get(UNKNOWN_TREASURE_ID)!;
    const unknownConsumable = byId.get(UNKNOWN_CONSUMABLE_ID)!;
    const snapshotT = JSON.stringify(unknownTreasure);
    const snapshotC = JSON.stringify(unknownConsumable);

    expect(normalizeLegacyCompendiumEntry(unknownTreasure)).toBe(unknownTreasure);
    expect(normalizeLegacyCompendiumEntry(unknownConsumable)).toBe(unknownConsumable);
    expect(JSON.stringify(unknownTreasure)).toBe(snapshotT);
    expect(JSON.stringify(unknownConsumable)).toBe(snapshotC);

    const compendium = new Pf2eBilingualCompendium(entries);
    expect(() => compendium.instantiateDocument(unknownTreasure, 'en')).toThrow(
      /Expected one of: art-object, coin, gem, material/,
    );
    expect(() => compendium.instantiateDocument(unknownConsumable, 'en')).toThrow(
      /Expected one of: catalyst, drug, elixir/,
    );
  });

  it('instantiates standalone legacy Items through the direct production path', () => {
    const entries = fixtureEntries();
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const compendium = new Pf2eBilingualCompendium(entries);

    const ammo = compendium.instantiateDocument(byId.get(LEGACY_AMMO_ID)!, 'ru') as ItemDocument;
    expect(ammo.type).toBe('ammo');
    expect(ammo.name).toBe('Стрелы');
    expect(ammo.system.description).toContain('Русское описание');
    expect(ammo.system.descriptionEn).toContain('English description');
    expect(ammo.system).toMatchObject({
      slug: 'arrows',
      traits: { value: ['consumable', 'magical'], rarity: 'common' },
      rules: [{ key: 'Note', selector: 'x', text: 'rule' }],
      baseItem: 'arrows',
      craftableAs: null,
      quantity: 20,
      level: 0,
    });
    expect(ammo.flags.core?.sourceId).toBe('Compendium.pf2e.equipment-srd.Item.ammoLegacyAAAAAA');
    expect(() => preparePf2eItem(ammo, null)).not.toThrow();
    const preparedAmmo = preparePf2eItem(ammo, null);
    expect(preparedAmmo.type).toBe('ammo');

    const ammoEn = compendium.instantiateDocument(byId.get(LEGACY_AMMO_ID)!, 'en') as ItemDocument;
    expect(ammoEn.name).toBe('Arrows');
    expect(ammoEn.system.description).toContain('English description');

    const other = compendium.instantiateDocument(byId.get(LEGACY_OTHER_ID)!, 'ru') as ItemDocument;
    expect(other.type).toBe('treasure');
    expect(other.system.category).toBeNull();
    expect(other.system.quantity).toBe(3);
    expect(other.system.price).toEqual({
      value: { pp: 0, gp: 10, sp: 0, cp: 0 },
      per: 1,
    });
    expect(() => preparePf2eItem(other, null)).not.toThrow();

    const art = compendium.instantiateDocument(byId.get(LEGACY_ART_ID)!, 'en') as ItemDocument;
    expect(art.system.category).toBe('art-object');
    expect(() => preparePf2eItem(art, null)).not.toThrow();
  });

  it('normalizes expanded embedded items and preserves local overrides, identifiers and links', () => {
    const ref = legacyAmmoEntry();
    const weaponId = 'weaponItem000001';
    const meleeId = 'meleeItem0000001';
    const bow = createPf2eItem('weapon', 'Shortbow', {
      slug: 'shortbow',
      traits: { value: ['deadly-d10'], rarity: 'common' },
      damage: { dice: 1, die: 'd6', damageType: 'piercing', persistent: null },
      bonus: { value: 7 },
      range: 60,
      reload: '0',
      ammo: { baseType: 'arrows', builtIn: false, capacity: null },
      expend: null,
      hands: '1+',
    });
    const weapon: Pf2eEmbeddedItem = {
      id: weaponId,
      name: 'Shortbow',
      nameRu: 'Короткий лук',
      type: 'weapon',
      system: { ...bow.system, descriptionRu: 'Короткий лук' },
    };
    const meleeDoc = createPf2eItem('melee', 'Dogslicer', {
      slug: 'dogslicer',
      traits: { value: ['agile'], rarity: 'common' },
      weaponType: 'melee',
      bonus: 7,
      damageRolls: [{ damage: '1d6', damageType: 'slashing', category: null }],
      attackEffects: [],
      rangeIncrement: null,
      rangeMax: null,
      reload: '-',
      linkedWeapon: weaponId,
    });
    const melee: Pf2eEmbeddedItem = {
      id: meleeId,
      name: 'Dogslicer',
      nameRu: 'Псорез',
      type: 'melee',
      system: { ...meleeDoc.system, descriptionRu: 'Клинок' },
    };
    const compactArrow = compactArrowsItem('ammoItem00000001', {
      quantity: 20,
      carryType: 'stowed',
      containerId: 'bagItem000000001',
      equipped: false,
    });
    const actor = actorEntry('fvtt-goblinWarriorAA', 'Goblin Warrior', [
      weapon,
      melee,
      compactArrow,
    ]);
    const actorSnapshot = JSON.stringify(actor);

    const expanded = expandEmbeddedRefs(actor, (id) => (id === ref.id ? ref : null));
    const expandedArrows = expanded.embeddedItems!.find((item) => item.id === 'ammoItem00000001')!;
    expect(expandedArrows.compact).toBeUndefined();
    expect(expandedArrows.type).toBe('consumable');
    expect(expandedArrows.system.category).toBe('ammo');

    const normalized = normalizeLegacyCompendiumEntry(expanded);
    expect(normalized).not.toBe(expanded);
    const normalizedArrows = normalized.embeddedItems!.find(
      (item) => item.id === 'ammoItem00000001',
    )!;
    expect(normalizedArrows.type).toBe('ammo');
    expect(normalizedArrows.id).toBe('ammoItem00000001');
    expect(normalizedArrows.nameRu).toBe('Стрелы');
    expect(normalizedArrows.system).toMatchObject({
      baseItem: 'arrows',
      craftableAs: null,
      uses: { value: 1, max: 1, autoDestroy: true },
      quantity: 20,
      carryType: 'stowed',
      containerId: 'bagItem000000001',
      equipped: false,
      description: '<p>English description</p>',
      descriptionRu: '<p>Русское описание</p>',
      rules: [{ key: 'Note', selector: 'x', text: 'rule' }],
    });
    expect(normalized.embeddedItems!.find((item) => item.id === meleeId)!.system.linkedWeapon).toBe(
      weaponId,
    );
    expect(normalizeLegacyCompendiumEntry(normalized)).toBe(normalized);
    expect(JSON.stringify(actor)).toBe(actorSnapshot);
    expect(JSON.stringify(ref)).toBe(JSON.stringify(legacyAmmoEntry()));

    const compendium = new Pf2eBilingualCompendium();
    const doc = compendium.instantiateDocument(expanded, 'ru') as ActorDocument;
    const items = doc.items as ItemDocument[];
    expect(items.map((item) => item.id).sort()).toEqual(
      [weaponId, meleeId, 'ammoItem00000001'].sort(),
    );
    const arrows = items.find((item) => item.id === 'ammoItem00000001')!;
    expect(arrows.type).toBe('ammo');
    expect(arrows.system.quantity).toBe(20);
    expect(arrows.system.carryType).toBe('stowed');
    expect(arrows.system.containerId).toBe('bagItem000000001');
    expect(arrows.system.description).toContain('Русское описание');
    expect(items.find((item) => item.id === meleeId)!.system.linkedWeapon).toBe(weaponId);
    expect(() => preparePf2eActor(doc)).not.toThrow();
  });

  it('keeps two actors sharing one legacy source independent and never mutates the cache', async () => {
    const source = legacyAmmoEntry();
    const actorA = actorEntry('fvtt-actorSharedAAAA', 'Actor A', [
      compactArrowsItem('sharedAmmo000001', { quantity: 20, carryType: 'held', equipped: true }),
    ]);
    const actorB = actorEntry('fvtt-actorSharedBBBB', 'Actor B', [
      compactArrowsItem('sharedAmmo000001', { quantity: 10, carryType: 'held', equipped: true }),
    ]);
    const entries = [source, actorA, actorB];
    const { store } = await openStore(entries);

    const cachedActorBefore = JSON.stringify(await store.getEntry(actorA.id));
    const cachedSourceBefore = JSON.stringify(await store.getEntry(source.id));

    const firstImport = await store.instantiateEntry(actorA.id, 'en');
    const secondImport = await store.instantiateEntry(actorB.id, 'en');
    expect(firstImport?.kind).toBe('Actor');
    expect(secondImport?.kind).toBe('Actor');
    const firstDoc = firstImport!.doc as ActorDocument;
    const secondDoc = secondImport!.doc as ActorDocument;
    const firstItem = firstDoc.items.find((item) => item.id === 'sharedAmmo000001')!;
    const secondItem = secondDoc.items.find((item) => item.id === 'sharedAmmo000001')!;
    expect(firstItem.type).toBe('ammo');
    expect(secondItem.type).toBe('ammo');
    expect(firstItem.system.quantity).toBe(20);
    expect(secondItem.system.quantity).toBe(10);

    // Mutating the document of one actor must not reach the other actor or the compendium cache.
    firstItem.system.quantity = 1;
    firstItem.system.carryType = 'worn';
    expect(secondItem.system.quantity).toBe(10);
    expect(secondItem.system.carryType).toBe('held');
    expect(JSON.stringify(await store.getEntry(actorA.id))).toBe(cachedActorBefore);
    expect(JSON.stringify(await store.getEntry(source.id))).toBe(cachedSourceBefore);

    const again = await store.instantiateEntry(actorA.id, 'en');
    const againItem = (again!.doc as ActorDocument).items.find(
      (item) => item.id === 'sharedAmmo000001',
    )!;
    expect(againItem.system.quantity).toBe(20);
    expect(againItem.system.carryType).toBe('held');
  });

  it('runs through UUID resolution, preview and import with full local fixtures', async () => {
    const source = legacyAmmoEntry();
    const actor = actorEntry('fvtt-previewNpcAAAA', 'Preview NPC', [
      compactArrowsItem('previewAmmo00001', { quantity: 7 }),
    ]);
    const entries = [
      ...fixtureEntries(),
      actor,
      treasureEntry('fvtt-previewTreasAAA', 'other', {
        system: { quantity: 5 },
      }),
    ];
    const { store } = await openStore(entries);

    const resolved = await store.resolveUuid('Compendium.pf2e.equipment-srd.Item.ammoLegacyAAAAAA');
    expect(resolved).toMatchObject({ status: 'ok', entryId: source.id });
    if (resolved.status !== 'ok') throw new Error('unexpected resolution');

    const fullSource = await store.getEntry(source.id);
    expect(fullSource).not.toBeNull();
    const sourceSnapshot = JSON.stringify(fullSource);
    const preview = store.previewSourceForEntry(fullSource!, 'ru');
    expect(preview?.item?.type).toBe('ammo');
    expect(preview?.item?.name).toBe('Стрелы');
    expect(JSON.stringify(await store.getEntry(source.id))).toBe(sourceSnapshot);

    const fullActor = await store.getEntry(actor.id);
    const actorPreview = store.previewSourceForEntry(fullActor!, 'ru');
    expect(actorPreview?.actor?.type).toBe('npc');

    const imported = await store.instantiateEntry(resolved.entryId, 'ru');
    expect(imported?.kind).toBe('Item');
    expect((imported!.doc as ItemDocument).type).toBe('ammo');

    const importedActor = await store.instantiateEntry(actor.id, 'ru');
    expect(importedActor?.kind).toBe('Actor');
    const ammo = (importedActor!.doc as ActorDocument).items.find(
      (item) => item.id === 'previewAmmo00001',
    )!;
    expect(ammo.type).toBe('ammo');
    expect(ammo.system.quantity).toBe(7);
    expect(ammo.name).toBe('Стрелы');

    const importedOther = await store.instantiateEntry('fvtt-previewTreasAAA', 'en');
    expect(importedOther?.kind).toBe('Item');
    expect((importedOther!.doc as ItemDocument).system.category).toBeNull();
    expect((importedOther!.doc as ItemDocument).system.quantity).toBe(5);

    const unknownPreview = store.previewSourceForEntry(
      (await store.getEntry(UNKNOWN_TREASURE_ID))!,
      'en',
    );
    expect(unknownPreview).toBeUndefined();
  });
});

describe('legacy ammunition field safety', () => {
  const withoutField = (entry: Pf2eCompendiumEntry, field: string): Pf2eCompendiumEntry => {
    const system = { ...(entry.system as Record<string, unknown>) };
    delete system[field];
    return { ...entry, system };
  };

  it('converts legacy ammo when spellId is null or absent', () => {
    const withNull = legacyAmmoEntry();
    const nullSnapshot = JSON.stringify(withNull);
    const normalizedNull = normalizeLegacyCompendiumEntry(withNull);
    expect(normalizedNull).not.toBe(withNull);
    expect(normalizedNull.category).toBe('ammo');
    expect('spellId' in normalizedNull.system).toBe(false);
    expect(JSON.stringify(withNull)).toBe(nullSnapshot);
    expect(normalizeLegacyCompendiumEntry(normalizedNull)).toBe(normalizedNull);

    const source = legacyAmmoEntry();
    const missing = withoutField(source, 'spellId');
    expect('spellId' in missing.system).toBe(false);
    const missingSnapshot = JSON.stringify(missing);
    const normalizedMissing = normalizeLegacyCompendiumEntry(missing);
    expect(normalizedMissing).not.toBe(missing);
    expect(normalizedMissing.category).toBe('ammo');
    expect('spellId' in normalizedMissing.system).toBe(false);
    expect(JSON.stringify(missing)).toBe(missingSnapshot);
    expect(normalizeLegacyCompendiumEntry(normalizedMissing)).toBe(normalizedMissing);
  });

  it('converts legacy ammo when damage is null or absent', () => {
    const withNull = legacyAmmoEntry();
    const nullSnapshot = JSON.stringify(withNull);
    const normalizedNull = normalizeLegacyCompendiumEntry(withNull);
    expect(normalizedNull).not.toBe(withNull);
    expect(normalizedNull.category).toBe('ammo');
    expect('damage' in normalizedNull.system).toBe(false);
    expect(JSON.stringify(withNull)).toBe(nullSnapshot);

    const source = legacyAmmoEntry();
    const missing = withoutField(source, 'damage');
    expect('damage' in missing.system).toBe(false);
    const missingSnapshot = JSON.stringify(missing);
    const normalizedMissing = normalizeLegacyCompendiumEntry(missing);
    expect(normalizedMissing).not.toBe(missing);
    expect(normalizedMissing.category).toBe('ammo');
    expect('damage' in normalizedMissing.system).toBe(false);
    expect(JSON.stringify(missing)).toBe(missingSnapshot);
    expect(normalizeLegacyCompendiumEntry(normalizedMissing)).toBe(normalizedMissing);
  });

  it('does not silently drop a non-empty spellId and leaves strict validation to reject it', () => {
    const source = legacyAmmoEntry(LEGACY_AMMO_ID, {
      system: { spellId: 'Compendium.pf2e.spells-srd.Item.someSpell' },
    });
    const snapshot = JSON.stringify(source);
    const normalized = normalizeLegacyCompendiumEntry(source);
    expect(normalized).toBe(source);
    expect(normalized.category).toBe('consumable');
    expect(normalized.system.spellId).toBe('Compendium.pf2e.spells-srd.Item.someSpell');
    expect(normalized.system.category).toBe('ammo');
    expect(JSON.stringify(source)).toBe(snapshot);
    expect(normalizeLegacyCompendiumEntry(normalized)).toBe(normalized);

    const compendium = new Pf2eBilingualCompendium([source]);
    expect(() => compendium.instantiateDocument(source, 'en')).toThrow(
      /Expected one of: catalyst, drug, elixir/,
    );
    expect(JSON.stringify(source)).toBe(snapshot);
  });

  it('does not silently drop non-empty damage and leaves strict validation to reject it', () => {
    const source = legacyAmmoEntry(LEGACY_AMMO_ID, {
      system: { damage: { formula: '1d6', type: 'fire', kind: 'damage' } },
    });
    const snapshot = JSON.stringify(source);
    const normalized = normalizeLegacyCompendiumEntry(source);
    expect(normalized).toBe(source);
    expect(normalized.category).toBe('consumable');
    expect(normalized.system.damage).toEqual({ formula: '1d6', type: 'fire', kind: 'damage' });
    expect(normalized.system.category).toBe('ammo');
    expect(JSON.stringify(source)).toBe(snapshot);
    expect(normalizeLegacyCompendiumEntry(normalized)).toBe(normalized);

    const compendium = new Pf2eBilingualCompendium([source]);
    expect(() => compendium.instantiateDocument(source, 'en')).toThrow(
      /Expected one of: catalyst, drug, elixir/,
    );
    expect(JSON.stringify(source)).toBe(snapshot);
  });

  it('preserves valid craftableAs lists, including an empty list', () => {
    for (const craftableAs of [null, [], ['arrows'], ['arrows', 'bolts']] as const) {
      const list = craftableAs === null ? null : [...craftableAs];
      const source = legacyAmmoEntry(LEGACY_AMMO_ID, { system: { craftableAs: list } });
      const snapshot = JSON.stringify(source);
      const normalized = normalizeLegacyCompendiumEntry(source);
      expect(normalized).not.toBe(source);
      expect(normalized.category).toBe('ammo');
      expect(normalized.system.craftableAs).toEqual(craftableAs);
      if (Array.isArray(craftableAs)) {
        expect(normalized.system.craftableAs).not.toBe(source.system.craftableAs);
      }
      expect(JSON.stringify(source)).toBe(snapshot);
      expect(normalizeLegacyCompendiumEntry(normalized)).toBe(normalized);
    }
  });

  it('leaves unknown craftableAs structures untouched instead of rewriting them', () => {
    const variants: unknown[] = [
      { arrows: true },
      ['arrows', 42],
      [null],
      ['arrows', ''],
      [''],
      'arrows',
      42,
    ];
    for (const craftableAs of variants) {
      const source = legacyAmmoEntry(LEGACY_AMMO_ID, { system: { craftableAs } });
      const snapshot = JSON.stringify(source);
      const normalized = normalizeLegacyCompendiumEntry(source);
      expect(normalized).toBe(source);
      expect(normalized.category).toBe('consumable');
      expect(normalized.system.category).toBe('ammo');
      expect(normalized.system.craftableAs).toEqual(craftableAs);
      expect(JSON.stringify(source)).toBe(snapshot);
      expect(normalizeLegacyCompendiumEntry(normalized)).toBe(normalized);

      const compendium = new Pf2eBilingualCompendium([source]);
      expect(() => compendium.instantiateDocument(source, 'en')).toThrow(
        /Expected one of: catalyst, drug, elixir/,
      );
      expect(JSON.stringify(source)).toBe(snapshot);
    }
  });

  it('leaves unsupported legacy embedded ammunition untouched for strict validation', () => {
    const actor = actorEntry('fvtt-actorUnsafeAAAA', 'Unsafe NPC', [
      {
        id: 'unsafeAmmo000001',
        name: 'Arrows',
        nameRu: 'Стрелы',
        type: 'consumable',
        system: {
          quantity: 10,
          category: 'ammo',
          baseItem: 'arrows',
          craftableAs: null,
          spellId: 'Compendium.pf2e.spells-srd.Item.someSpell',
          damage: { formula: '1d6', type: 'fire', kind: 'damage' },
        },
      },
    ]);
    const snapshot = JSON.stringify(actor);
    const normalized = normalizeLegacyCompendiumEntry(actor);
    expect(normalized).toBe(actor);
    expect(normalized.embeddedItems![0]!.type).toBe('consumable');
    expect(normalized.embeddedItems![0]!.system.spellId).toBe(
      'Compendium.pf2e.spells-srd.Item.someSpell',
    );
    expect(normalized.embeddedItems![0]!.system.damage).toEqual({
      formula: '1d6',
      type: 'fire',
      kind: 'damage',
    });
    expect(JSON.stringify(actor)).toBe(snapshot);
    expect(normalizeLegacyCompendiumEntry(normalized)).toBe(normalized);

    const compendium = new Pf2eBilingualCompendium();
    expect(() => compendium.instantiateDocument(actor, 'en')).toThrow(
      /Expected one of: catalyst, drug, elixir/,
    );
    expect(JSON.stringify(actor)).toBe(snapshot);
  });
});

describe('legacy ammunition compatibility with weapons', () => {
  it('produces real ammo items that fit ranged weapons, stacks and special ammunition', () => {
    const entries = fixtureEntries();
    const compendium = new Pf2eBilingualCompendium(entries);
    const legacy = compendium.instantiateDocument(entries[0]!, 'en') as ItemDocument;
    expect(isAmmoItem(legacy)).toBe(true);
    expect(ammoStackOf(legacy)).toEqual({ group: 'arrows', size: 10 });

    const bow = createPf2eItem('weapon', 'Longbow', {
      category: 'martial',
      group: 'bow',
      damage: { dice: 1, die: 'd8', damageType: 'piercing', persistent: null },
      range: 100,
      reload: '0',
      ammo: { baseType: 'arrows', builtIn: false, capacity: null },
      hands: '1+',
      traits: { value: ['deadly-d10'], rarity: 'common' },
    });
    expect(weaponAmmoRules(bow)?.baseType).toBe('arrows');
    expect(isAmmoFor(legacy, bow)).toBe(true);

    const specialEntry = legacyAmmoEntry('fvtt-specialAmmoAAAA', {
      nameEn: 'Bane Ammunition',
      nameRu: 'Амуниция гибели',
      system: { baseItem: null, craftableAs: ['arrows'], quantity: 1 },
    });
    const special = compendium.instantiateDocument(specialEntry, 'en') as ItemDocument;
    expect(special.type).toBe('ammo');
    expect(isAmmoFor(special, bow)).toBe(true);
    const kinds = ammoKindsOf(special, [bow]);
    expect(kinds).not.toBeNull();
    expect(kinds!.some((kind) => kind.slug === 'arrows')).toBe(true);
  });
});
