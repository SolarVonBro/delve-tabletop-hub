import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ActorItemAnswer, ActorItemQuestion, ActorItemsProvider } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor } from '../actors/index.js';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { NO_FEAT_SETTINGS } from '../feats/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { createActorItemsProvider } from './index.js';

type Raw = Record<string, unknown>;

const ID: Record<string, string> = {
  pack: 'packAAAAAAAAAAAA',
  torch: 'torchAAAAAAAAAAA',
  ration: 'rationAAAAAAAAAA',
  camp: 'campAAAAAAAAAAAA',
};
const uuid = (key: string): string => `Compendium.pf2e.equipment-srd.Item.${ID[key] ?? key}`;

const entry = (
  key: string,
  category: Pf2eCompendiumEntry['category'],
  nameEn: string,
  system: Raw,
): Pf2eCompendiumEntry => ({
  id: `fvtt-${ID[key]}`,
  documentType: 'Item',
  category,
  slug: key,
  nameEn,
  nameRu: `${nameEn} (ru)`,
  descEn: '',
  descRu: '',
  level: 0,
  rarity: 'common',
  traits: [],
  source: 'Test',
  rules: [],
  system,
});

const provider: ActorItemsProvider = createActorItemsProvider({
  prepare: (actor) => preparePf2eActor(actor),
  settings: () => NO_FEAT_SETTINGS,
});

const ENTRIES = [
  entry('pack', 'backpack', 'Backpack', { usage: 'wornbackpack', bulkCapacity: 4 }),
  entry('torch', 'equipment', 'Torch', { bulk: 'L' }),
  entry('ration', 'consumable', 'Rations', { bulk: 'L' }),
  entry('camp', 'kit', 'Camp Kit', {
    items: [{ uuid: uuid('torch'), name: 'Torch', quantity: 5, parent: null }],
  }),
];
beforeEach(() =>
  pf2eEffectLibrary.setSource({
    listCategory: async (category: string) => ENTRIES.filter((e) => e.category === category),
    getEntries: async (ids: readonly string[]) => ENTRIES.filter((e) => ids.includes(e.id)),
    queryItems: async () => [],
  } as never),
);
afterEach(() => pf2eEffectLibrary.setSource(null));

const make = (type: string, id: string, system: Raw = {}, name = id): ItemDocument =>
  createPf2eItem(type as never, name, system as never, { id }) as ItemDocument;
const who = (items: ItemDocument[] = [], system: Raw = {}): ActorDocument =>
  createPf2eActor('character', 'Hero', system as never, items);
const add = async (
  actor: ActorDocument,
  item: ItemDocument,
  more: Partial<Parameters<ActorItemsProvider['addItem']>[0]> = {},
) => (await provider.addItem({ actor, item, locale: 'en', choose: async () => null, ...more }))!;

describe('kits', () => {
  it('come as the things in them', async () => {
    const kit = make('kit', 'Adventurer', {
      items: [
        { uuid: uuid('pack'), name: 'Backpack', quantity: 1, parent: null },
        { uuid: uuid('ration'), name: 'Rations', quantity: 2, parent: 0 },
        { uuid: uuid('camp'), name: 'Camp Kit', quantity: 1, parent: 0 },
        { uuid: uuid('lost'), name: 'Lost Thing', quantity: 1, parent: null },
        { uuid: '', name: 'Homemade', quantity: 1, parent: null },
      ],
    });
    const { create, notices } = await add(who(), kit);
    const pack = create[0]!;
    expect(create.map((it) => [it.name, it.system.quantity, it.system.containerId])).toEqual([
      ['Backpack', 1, null],
      ['Rations', 2, pack.id],
      ['Torch', 5, pack.id],
      ['Homemade', 1, null],
    ]);
    expect(create[1]!.system.carryType).toBe('stowed');
    expect(notices.map((n) => n.text)).toEqual([
      'Lost Thing is not in the compendium and was not added.',
      'Adventurer: added (4).',
    ]);
  });
});

describe('coins', () => {
  const gold = (quantity: number): ItemDocument =>
    make('treasure', 'Gold Pieces', {
      category: 'coin',
      stackGroup: 'coins',
      quantity,
      price: { value: { gp: 1 }, per: 1 },
    });

  it('go into the purse', async () => {
    const { create, system } = await add(who([], { coins: { gp: 2, sp: 5 } }), gold(10));
    expect(create).toEqual([]);
    expect(system).toEqual({ coins: { pp: 0, gp: 12, sp: 5, cp: 0 } });
  });

  it('go into the purse when another creature gives them', async () => {
    const { create, system } = await add(who(), gold(3), { companions: [] });
    expect(create).toEqual([]);
    expect(system).toMatchObject({ coins: { gp: 3 } });
  });

  it('are not the same as gems', async () => {
    const gem = make('treasure', 'gem', { category: 'gem', price: { value: { gp: 5 } } });
    const { create, system } = await add(who(), gem);
    expect(create).toHaveLength(1);
    expect(system).toBeUndefined();
  });
});

describe('things put on the sheet', () => {
  it('lie at hand, not in use, made for the size of the creature', async () => {
    const cloak = make('equipment', 'cloak', {
      usage: 'worncloak',
      equipped: true,
      invested: true,
      carryType: 'held',
    });
    const { create } = await add(who([], { traits: { size: 'lg' } }), cloak);
    expect(create[0]!.system).toMatchObject({
      carryType: 'worn',
      equipped: false,
      invested: false,
      size: 'lg',
    });
    const small = await add(who([], { traits: { size: 'sm' } }), cloak);
    expect(small.create[0]!.system.size ?? 'med').toBe('med');
  });

  it('go into the container they were dropped on', async () => {
    const items = [make('backpack', 'bag'), make('backpack', 'quiver', { stowing: false })];
    const inBag = await add(who(items), make('equipment', 'rope'), { containerId: 'bag' });
    expect(inBag.create[0]!.system).toMatchObject({ containerId: 'bag', carryType: 'stowed' });
    const inQuiver = await add(who(items), make('equipment', 'rope'), { containerId: 'quiver' });
    expect(inQuiver.create[0]!.system).toMatchObject({ containerId: 'quiver', carryType: 'worn' });
    const nowhere = await add(who(items), make('equipment', 'rope'), { containerId: 'rope' });
    expect(nowhere.create[0]!.system.containerId).toBeNull();
  });
});

describe('special ammunition', () => {
  const special = () => make('ammo', 'silver', { baseItem: null, craftableAs: [], quantity: 5 });
  const asked: string[] = [];
  const choose =
    (value: string | null) =>
    async ({ prompt, choices }: ActorItemQuestion): Promise<ActorItemAnswer> => {
      asked.push(prompt, ...choices.map((it) => `${it.group}: ${it.label}`));
      return value ? { kind: 'value', value } : { kind: 'none' };
    };

  it('asks what it is made as and joins the same', async () => {
    const first = await add(who(), special(), { choose: choose('bolts') });
    expect(asked).toEqual(expect.arrayContaining(['General: Bolts', 'General: Arrows']));
    expect(first.create[0]!.system).toMatchObject({ baseItem: 'bolts', quantity: 5 });

    const more = await add(who([...first.create]), special(), { choose: choose('bolts') });
    expect(more.create).toEqual([]);
    expect(more.update[0]!.system.quantity).toBe(10);
  });

  it('may be left for later, a closed question adds nothing', async () => {
    const open = await add(who(), special(), { choose: choose(null) });
    expect(open.create[0]!.system.baseItem).toBeNull();
    expect(await add(who(), special())).toBeNull();
    const plain = make('ammo', 'arrows', { baseItem: 'arrows' });
    expect((await add(who(), plain)).create).toHaveLength(1);
  });
});

describe('things from another creature', () => {
  const take = (items: ItemDocument[], id: string, quantity?: number) =>
    provider.takeItem!({ actor: who(items), locale: 'en', id, quantity })!;
  const torch = (id: string, quantity: number) => make('equipment', id, { quantity }, 'Torch');

  it('join an equal stack unless they are to stay apart', async () => {
    const { given, left } = take([torch('a', 5)], 'a', 2);
    expect(left.update[0]!.system.quantity).toBe(3);
    const [item, ...companions] = given;
    const receiver = who([torch('b', 1)]);
    const joined = await add(receiver, item!, { companions });
    expect(joined.create).toEqual([]);
    expect(joined.update.map((it) => [it.id, it.system.quantity])).toEqual([['b', 3]]);
    const apart = await add(receiver, item!, { companions, newStack: true });
    expect(apart.create.map((it) => it.system.quantity)).toEqual([2]);
  });

  it('bring what is in them, a staff its spells as well', async () => {
    const { given, left } = take(
      [
        make('backpack', 'bag'),
        make('weapon', 'staff', { containerId: 'bag', carryType: 'stowed' }),
        make('spell', 'spell', { entryId: 'staff' }),
      ],
      'bag',
    );
    expect(left.remove).toEqual(['bag', 'staff', 'spell']);
    const [item, ...companions] = given;
    const { create } = await add(who(), item!, { companions });
    const [bag, staff, spell] = create;
    expect(create).toHaveLength(3);
    expect(staff!.system).toMatchObject({ containerId: bag!.id });
    expect(spell!.system.entryId).toBe(staff!.id);
  });
});
