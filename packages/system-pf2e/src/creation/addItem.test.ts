import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ActorItemAnswer, ActorItemQuestion, ActorItemsChange } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor, type CharacterDerivedData } from '../actors/index.js';
import {
  Pf2eBilingualCompendium,
  itemQueryRow,
  matchItemRows,
  type CompendiumItemQuery,
  type Pf2eCompendiumEntry,
} from '../compendium/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { NO_FEAT_SETTINGS } from '../feats/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { createActorItemsProvider } from './index.js';

type Rule = Record<string, unknown>;

const uuid = (pack: string, name: string): string => `Compendium.pf2e.${pack}.Item.${name}`;
const FEATS = 'feats-srd';
const FEATURES = 'classfeatures';

const entry = (
  category: Pf2eCompendiumEntry['category'],
  nameEn: string,
  rules: Rule[] = [],
  { traits = [], level = 1, ...system }: { traits?: string[]; level?: number } & Rule = {},
): Pf2eCompendiumEntry => {
  const slug = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return {
    id: `fvtt-${slug.replace(/-/g, '').padEnd(16, '0').slice(0, 16)}`,
    documentType: 'Item',
    category,
    slug,
    nameEn,
    nameRu: `${nameEn} (ru)`,
    descEn: '',
    descRu: '',
    level,
    rarity: 'common',
    traits,
    source: 'Test',
    rules,
    system,
  };
};

const choice = (flag: string, choices: unknown, more: Rule = {}): Rule => ({
  key: 'ChoiceSet',
  flag,
  prompt: 'Pick',
  choices,
  ...more,
});
const grant = (target: string, more: Rule = {}): Rule => ({
  key: 'GrantItem',
  uuid: target,
  ...more,
});
const TRAINED = { config: 'skills', predicate: [{ gte: ['skill:{choice|value}:rank', 1] }] };

const ENTRIES = [
  entry('spell', 'Ignition', [], { rank: 1, isCantrip: true }),
  entry('spell', 'Breathe Fire', [], { rank: 1 }),
  {
    ...entry('consumable', 'Scroll of 2nd-rank Spell', [], { category: 'scroll', level: 3 }),
    id: 'fvtt-Y7UD64foDbDMV9sx',
  },
  entry('class', 'Fighter', [], { keyAttribute: ['str'] }),
  entry('class', 'Wizard', [], { keyAttribute: ['int'] }),
  entry('class', 'Bard', [], { keyAttribute: ['cha'] }),
  entry('background', 'Farmhand', [
    grant(uuid(FEATS, 'Assurance'), { preselectChoices: { assurance: 'athletics' } }),
  ]),
  entry('background', 'Guard'),
  entry('effect', 'Shivers'),
  entry('effect', 'Visions'),
  entry('effect', 'Tremor', [
    choice('limb', [
      { value: 'arm', label: 'Arm' },
      { value: 'leg', label: 'Leg' },
    ]),
  ]),
  entry('feat', 'Assurance', [choice('assurance', TRAINED)], {
    category: 'skill',
    maxTakable: null,
  }),
  entry('feat', 'Natural Ambition', [
    choice(
      'pick',
      {
        itemType: 'feat',
        filter: [
          'item:level:1',
          'item:category:class',
          'item:trait:{actor|system.details.class.trait}',
        ],
      },
      { adjustName: false },
    ),
    grant('{item|flags.system.rulesSelections.pick}'),
  ]),
  entry('feat', 'Sudden Charge', [], { traits: ['fighter'], category: 'class' }),
  entry('feat', 'Power Attack', [], { traits: ['fighter'], category: 'class' }),
  entry('feat', 'Reach Spell', [], { traits: ['wizard'], category: 'class' }),
  entry('feat', 'Deep One', [
    grant(uuid(FEATS, 'Middle One')),
    grant(uuid('actionspf2e', 'Strange Trick'), { allowDuplicate: false }),
  ]),
  entry('feat', 'Middle One', [
    grant(uuid('actionspf2e', 'Strange Trick'), { allowDuplicate: false }),
  ]),
  entry('action', 'Strange Trick'),
  entry('feat', 'Gift Of Steel', [grant(uuid('equipment-srd', 'Longsword'))]),
  entry('weapon', 'Longsword', [], { category: 'martial' }),
  entry('feat', 'Bonded', [
    grant(uuid(FEATS, 'Bond'), { onDeleteActions: { grantee: 'restrict' } }),
  ]),
  entry('feat', 'Bond'),
  entry('feat', 'Element', [
    choice(
      'element',
      [
        { label: 'Fire', value: 'fire' },
        { label: 'Water', value: 'water' },
      ],
      { rollOption: 'element' },
    ),
    { key: 'FlatModifier', selector: 'ac', type: 'status', value: 3 },
  ]),
  entry('feat', 'Optional', [
    choice(
      'maybe',
      [
        { label: 'A', value: 'a' },
        { label: 'B', value: 'b' },
      ],
      { allowNoSelection: true },
    ),
  ]),
  entry('feat', 'Lore Master', [
    choice('lore', { config: 'specificLore' }, { allowCustom: true, customSuffix: 'lore' }),
  ]),
  entry('feat', 'Implement', [
    choice('thing', [], { allowedDrops: { label: 'a weapon', predicate: ['item:type:weapon'] } }),
  ]),
  entry('feat', 'Clan Weapon', [
    choice(
      'clan',
      [
        { label: 'Dagger', value: 'dagger' },
        { label: 'Pistol', value: 'pistol' },
      ],
      {
        allowedDrops: { label: 'a weapon', predicate: ['item:type:weapon'] },
      },
    ),
  ]),
  entry('feat', 'Creed', [
    grant(uuid(FEATURES, 'Second Creed'), {
      predicate: [{ gte: ['self:level', 5] }],
      reevaluateOnUpdate: true,
      flag: 'second',
    }),
  ]),
  entry('feat', 'Second Creed', [], { category: 'classfeature' }),
];

const source = {
  listCategory: async (category: string) => ENTRIES.filter((e) => e.category === category),
  getEntries: async (ids: readonly string[]) => ENTRIES.filter((e) => ids.includes(e.id)),
  queryItems: async (query: CompendiumItemQuery) =>
    matchItemRows(ENTRIES.filter((e) => e.category === query.category).map(itemQueryRow), query),
};
beforeEach(() => pf2eEffectLibrary.setSource(source));
afterEach(() => pf2eEffectLibrary.setSource(null));

let dualClass = false;
beforeEach(() => (dualClass = false));
const provider = createActorItemsProvider({
  prepare: (a) => preparePf2eActor(a),
  settings: () => ({ ...NO_FEAT_SETTINGS, dualClass }),
});

const maker = new Pf2eBilingualCompendium();
const make = (nameEn: string): ItemDocument =>
  maker.instantiateDocument(
    ENTRIES.find((e) => e.nameEn === nameEn)!,
    'en',
  ) as ItemDocument;

const hero = (
  level = 1,
  ranks: Record<string, number> = { athletics: 1, arcana: 1 },
): ActorDocument =>
  createPf2eActor('character', 'Hero', {
    details: { level },
    proficiencies: { skills: ranks },
  });

const applied = (actor: ActorDocument, change: ActorItemsChange | null): ActorDocument => {
  if (!change) return actor;
  const update = new Map(change.update.map((it) => [it.id, it]));
  return {
    ...actor,
    items: [
      ...actor.items
        .filter((it) => !change.remove.includes(it.id))
        .map((it) => update.get(it.id) ?? it),
      ...change.create,
    ],
  };
};

const asked: ActorItemQuestion[] = [];
beforeEach(() => void asked.splice(0));
/** Adds an item; `answers` are given in turn, by the label of the choice or as they are. */
async function add(
  actor: ActorDocument,
  item: string | ItemDocument,
  ...answers: (string | ActorItemAnswer | null)[]
): Promise<ActorDocument & { notices: string[]; cancelled: boolean }> {
  const change = await provider.addItem({
    actor,
    item: typeof item === 'string' ? make(item) : item,
    locale: 'en',
    choose: async (question) => {
      asked.push(question);
      const answer = answers.shift();
      if (typeof answer !== 'string') return answer ?? null;
      const found = question.choices.find((c) => c.label === answer);
      expect(
        found,
        `${answer} among ${question.choices.map((c) => c.label).join(', ')}`,
      ).toBeDefined();
      return { kind: 'value', value: found!.value };
    },
  });
  return {
    ...applied(actor, change),
    notices: (change?.notices ?? []).map((n) => n.text),
    cancelled: change === null,
  };
}
const remove = (actor: ActorDocument, name: string): ActorItemsChange =>
  provider.removeItems({
    actor,
    ids: [actor.items.find((it) => it.name === name)!.id],
    locale: 'en',
  });
const names = (actor: ActorDocument): string[] => actor.items.map((it) => it.name);
const derived = (actor: ActorDocument): CharacterDerivedData =>
  preparePf2eActor(actor).system.derived as unknown as CharacterDerivedData;

describe('questions of an added item', () => {
  it('asks, remembers the answer and names the item after it', async () => {
    const actor = await add(hero(), 'Assurance', 'Arcana');
    expect(asked[0]).toMatchObject({ itemName: 'Assurance', prompt: 'Pick' });
    // Only trained skills are offered
    expect(asked[0]!.choices.map((c) => c.value).sort()).toEqual(['arcana', 'athletics']);
    expect(names(actor)).toEqual(['Assurance (Arcana)']);
    expect(actor.items[0]!.flags.pf2e).toMatchObject({ rulesSelections: { assurance: 'arcana' } });
  });

  it('adds nothing when a question is closed, also that of a granted item', async () => {
    const before = hero();
    const actor = await add(before, 'Element', null);
    expect(actor.cancelled).toBe(true);
    expect(actor.items).toEqual(before.items);
  });

  it('takes the only answer without asking', async () => {
    const actor = await add(hero(1, { athletics: 1 }), 'Assurance');
    expect(asked).toEqual([]);
    expect(names(actor)).toEqual(['Assurance (Athletics)']);
  });

  it('offers what passes the filter in the compendium and grants the chosen feat', async () => {
    const fighter = await add(hero(), 'Fighter');
    const actor = await add(fighter, 'Natural Ambition', 'Sudden Charge');
    expect(asked[0]!.choices.map((c) => c.label)).toEqual(['Power Attack', 'Sudden Charge']);
    expect(asked[0]!.choices[0]).toMatchObject({
      ref: 'fvtt-powerattack00000',
      value: 'Compendium.pf2e.feats-srd.Item.powerattack00000',
    });
    expect(names(actor)).toEqual(['Fighter', 'Natural Ambition', 'Sudden Charge']);
  });

  it('leaves the rules of an item without an answer asleep', async () => {
    const ac = (a: ActorDocument) => derived(a).ac.totalModifier;
    const base = hero();
    const open = { ...base, items: [make('Element')] };
    expect(ac(open)).toBe(ac(base));
    const actor = await add(base, 'Element', 'Water');
    expect(ac(actor)).toBe(ac(base) + 3);
    expect(derived(actor).rollOptions).toContain('element:water');
  });

  it('may be left open when the rule allows it', async () => {
    const actor = await add(hero(), 'Optional', { kind: 'none' });
    expect(asked[0]!.noneLabel).toBeTruthy();
    expect(names(actor)).toEqual(['Optional']);
  });

  it('takes a typed answer', async () => {
    const actor = await add(hero(), 'Lore Master', { kind: 'custom', text: 'Cheese Rolling' });
    expect(asked[0]!.allowCustom).toBe(true);
    expect(names(actor)).toEqual(['Lore Master (Cheese Rolling)']);
    expect(actor.items[0]!.flags.pf2e).toMatchObject({
      rulesSelections: { lore: 'cheese-rolling-lore' },
    });
  });

  it('checks an item dropped on the question and asks again', async () => {
    const actor = await add(
      hero(),
      'Implement',
      { kind: 'drop', item: make('Guard') },
      { kind: 'drop', item: make('Longsword') },
      'Longsword',
    );
    expect(asked).toHaveLength(3);
    expect(asked[1]!.note).toContain('Guard');
    expect(asked[2]).not.toMatchObject({ dropLabel: expect.anything() });
    expect(names(actor)).toEqual(['Implement (Longsword)']);
  });

  it('records a dropped item by its slug when the listed answers are slugs', async () => {
    const drop = { kind: 'drop', item: make('Longsword') } as const;
    const actor = await add(hero(), 'Clan Weapon', drop, 'Longsword');
    expect(actor.items[0]!.flags.pf2e).toMatchObject({ rulesSelections: { clan: 'longsword' } });
  });
});

describe('granted items', () => {
  it('answers the question of a granted feat beforehand, whatever the character can do', async () => {
    const actor = await add(hero(1, {}), 'Farmhand');
    expect(asked).toEqual([]);
    expect(names(actor)).toEqual(['Farmhand', 'Assurance (Athletics)']);
  });

  it('adds what the granted item grants, but not twice', async () => {
    const actor = await add(hero(), 'Deep One');
    expect(names(actor)).toEqual(['Deep One', 'Middle One', 'Strange Trick']);
    expect(actor.notices.filter((text) => text.includes('Strange Trick'))).toHaveLength(1);
  });

  it('go together with what gave them, gear stays', async () => {
    const deep = await add(hero(), 'Deep One');
    expect(names(applied(deep, remove(deep, 'Deep One')))).toEqual([]);

    const armed = await add(hero(), 'Gift Of Steel');
    const change = remove(armed, 'Gift Of Steel');
    expect(change.remove).toHaveLength(1);
    const left = applied(armed, change);
    expect(names(left)).toEqual(['Longsword']);
    expect((left.items[0]!.flags.pf2e as Rule).grantedBy).toBeUndefined();
  });

  it('may be held by what gave them', async () => {
    const actor = await add(hero(), 'Bonded');
    const change = remove(actor, 'Bond');
    expect(change.remove).toEqual([]);
    expect(change.notices[0]).toMatchObject({ level: 'warning' });
    expect(names(applied(actor, remove(actor, 'Bonded')))).toEqual([]);
  });

  it('come and go with the level', async () => {
    const at = (actor: ActorDocument, level: number): ActorDocument => ({
      ...actor,
      system: { ...actor.system, details: { ...(actor.system.details as Rule), level } },
    });
    const refresh = async (actor: ActorDocument) =>
      applied(actor, await provider.refreshItems!({ actor, locale: 'en' }));
    const low = await add(hero(1), 'Creed');
    expect(names(low)).toEqual(['Creed']);
    expect(await provider.refreshItems!({ actor: low, locale: 'en' })).toBeNull();
    const high = await refresh(at(low, 5));
    expect(names(high)).toEqual(['Creed', 'Second Creed']);
    expect(await provider.refreshItems!({ actor: high, locale: 'en' })).toBeNull();
    expect(names(await refresh(at(high, 1)))).toEqual(['Creed']);
  });
});

describe('conditions', () => {
  const condition = (slug: string, system: Rule = {}): ItemDocument =>
    createPf2eItem('condition', slug, { slug, ...system } as never);
  const giveTo = async (system: Rule, item: ItemDocument) => {
    const actor = createPf2eActor('npc', 'Ogre', system as never);
    const change = await provider.addItem({ actor, item, locale: 'en', choose: async () => null });
    expect(change?.create).toEqual([]);
    return change!;
  };

  it('are kept with the state of the creature and add up', async () => {
    const frightened = condition('frightened', { value: { isValued: true, value: 2 } });
    expect((await giveTo({}, frightened)).system).toEqual({ conditions: { frightened: 2 } });
    const more = await giveTo({ conditions: { frightened: 1, prone: true } }, frightened);
    expect(more.system).toEqual({ conditions: { frightened: 3, prone: true } });
    expect((await giveTo({}, condition('prone'))).system).toEqual({ conditions: { prone: true } });
  });

  it('of the own making of the world stay items', async () => {
    const actor = createPf2eActor('npc', 'Ogre');
    const item = condition('homesick');
    const change = await provider.addItem({ actor, item, locale: 'en', choose: async () => null });
    expect(change?.create).toHaveLength(1);
  });

  it('bring persistent damage along, or ask for it in its window', async () => {
    const burning = condition('persistent-damage', {
      persistent: { formula: '1d6', damageType: 'fire', dc: 10 },
    });
    const old = { id: 'old', formula: '2', damageType: 'bleed', dc: 15 };
    const change = await giveTo(
      { conditions: { 'persistent-damage': true }, persistentDamage: [old] },
      burning,
    );
    expect(change.system).toMatchObject({
      conditions: { 'persistent-damage': true },
      persistentDamage: [old, { formula: '1d6', damageType: 'fire', dc: 10 }],
    });
    const bare = await giveTo({}, condition('persistent-damage'));
    expect(bare).toMatchObject({ panel: { id: 'persistent-damage', arg: '' } });
    expect(bare.system).toBeUndefined();
  });
});

describe('afflictions', () => {
  const plague = (): ItemDocument =>
    createPf2eItem('affliction', 'Plague', {
      onset: { value: 1, unit: 'days' },
      status: { onset: false, stage: 2, progress: 1 },
      stages: [
        { effects: [{ uuid: uuid('other-effects', 'Shivers') }] },
        {
          effects: [
            { uuid: uuid('other-effects', 'Shivers') },
            { uuid: uuid('other-effects', 'Visions') },
          ],
        },
        {},
      ],
    } as never);
  const at = (actor: ActorDocument, status: Rule): ActorDocument => ({
    ...actor,
    items: actor.items.map((it) =>
      it.type === 'affliction' ? { ...it, system: { ...it.system, status } } : it,
    ),
  });
  const refresh = async (actor: ActorDocument) =>
    applied(actor, await provider.refreshItems!({ actor, locale: 'en' }));

  it('begin anew on every creature', async () => {
    const [item] = (await add(hero(), plague())).items;
    expect(item!.system.status).toEqual({ onset: true, stage: 1, progress: 0 });
  });

  it('put the effects of a stage on the creature for as long as it lasts', async () => {
    const sick = await add(hero(), plague());
    expect(names(await refresh(sick))).toEqual(['Plague']);

    const second = await refresh(at(sick, { onset: false, stage: 2 }));
    expect(names(second)).toEqual(['Plague', 'Shivers', 'Visions']);
    expect(second.items[1]!.system.duration).toMatchObject({ unit: 'unlimited' });
    expect(await provider.refreshItems!({ actor: second, locale: 'en' })).toBeNull();
    // Nobody can take them off meanwhile
    expect(remove(second, 'Visions').remove).toEqual([]);

    const first = await refresh(at(second, { onset: false, stage: 1 }));
    expect(names(first)).toEqual(['Plague', 'Shivers']);
    expect(first.items[1]!.id).toBe(second.items[1]!.id);
    expect(names(await refresh(at(first, { onset: false, stage: 3 })))).toEqual(['Plague']);
    expect(names(applied(first, remove(first, 'Plague')))).toEqual([]);
  });
});

describe('choices of the effects of a stage', () => {
  it('are left to the user; a closed question is not asked again until the stage is entered anew', async () => {
    const fever = createPf2eItem('affliction', 'Fever', {
      stages: [{ effects: [{ uuid: uuid('other-effects', 'Tremor') }] }, {}],
    } as never);
    const sick = await add(hero(), fever);
    const asked: string[] = [];
    const given = await provider.refreshItems!({
      actor: sick,
      locale: 'en',
      choose: async ({ itemName, choices }) => {
        asked.push(itemName);
        return { kind: 'value', value: choices[1]!.value };
      },
    });
    expect(asked).toEqual(['Tremor']);
    expect(given!.create[0]!.system.rules).toMatchObject([{ selection: 'leg' }]);

    let questions = 0;
    const refuse = async (actor: ActorDocument): Promise<ActorDocument> => {
      const change = await provider.refreshItems!({
        actor,
        locale: 'en',
        choose: async () => {
          questions += 1;
          return null;
        },
      });
      for (const { text } of change?.notices ?? []) {
        expect(text).toContain('change the stage of the affliction');
      }
      return change ? applied(actor, change) : actor;
    };
    const atStage = (actor: ActorDocument, stage: number): ActorDocument => ({
      ...actor,
      items: actor.items.map((it) => ({
        ...it,
        system: { ...it.system, status: { onset: false, stage, progress: 0 } },
      })),
    });
    const declined = await refuse(await refuse(sick));
    expect([names(declined), questions]).toEqual([['Fever'], 1]);
    const back = await refuse(atStage(await refuse(atStage(declined, 2)), 1));
    expect([names(back), questions]).toEqual([['Fever'], 2]);
  });
});

describe('conditions that rules keep on the creature', () => {
  const clumsy = (value: number, more: Rule = {}): Rule =>
    grant(uuid('conditionitems', 'Clumsy'), {
      inMemoryOnly: true,
      alterations: [{ mode: 'override', property: 'badge-value', value }],
      ...more,
    });
  const wearing = (...rules: Rule[]): ActorDocument => {
    const item = make('Bond');
    return { ...hero(), items: [{ ...item, system: { ...item.system, rules } }] };
  };
  const ac = (actor: ActorDocument) => derived(actor).ac.totalModifier;

  it('count while the rule works and are not stored', async () => {
    const plain = ac(hero());
    expect(ac(wearing(clumsy(2)))).toBe(plain - 2);
    expect(derived(wearing(clumsy(2))).rollOptions).toContain('self:condition:clumsy');
    expect(ac(wearing(clumsy(2, { predicate: ['self:trait:unholy'] })))).toBe(plain);
    // The worse of two counts
    expect(ac(wearing(clumsy(1), clumsy(3)))).toBe(plain - 3);
  });

  it('are not added as items', async () => {
    const item = wearing(clumsy(2)).items[0]!;
    expect(names(await add(hero(), item))).toEqual(['Bond']);
  });
});

describe('one of a kind', () => {
  it('puts a new background in place of the old one with all it gave', async () => {
    const farmer = await add(hero(), 'Farmhand');
    expect(names(await add(farmer, 'Guard'))).toEqual(['Guard']);
  });

  it('keeps two classes only under the dual class rule', async () => {
    const fighter = await add(hero(), 'Fighter');
    expect(names(await add(fighter, 'Wizard'))).toEqual(['Wizard']);
    dualClass = true;
    const both = await add(fighter, 'Wizard');
    expect(names(both)).toEqual(['Fighter', 'Wizard']);
    expect(names(await add(both, 'Bard'))).toEqual(['Fighter', 'Bard']);
    expect(names(await add(both, 'Fighter')).sort()).toEqual(['Fighter', 'Wizard']);
  });

  it('refuses what an actor of this type cannot have', async () => {
    const npc = createPf2eActor('npc', 'Wolf');
    const actor = await add(npc, 'Fighter');
    expect(actor.items).toEqual([]);
    expect(actor.notices).toHaveLength(1);
  });
});

describe('spells', () => {
  const spell = (name: string, system: Rule = {}): ItemDocument =>
    createPf2eItem('spell', name, { rank: 1, traditions: ['arcane'], ...system } as never);
  const caster = (id: string, preparedType: string, system: Rule = {}): ItemDocument =>
    createPf2eItem('spellcastingEntry', id, { preparedType, ...system } as never, { id });
  const mage = () =>
    createPf2eActor('character', 'Mage', {}, [
      caster('wiz', 'prepared', { slots: { '1': { value: 2, max: 2 } } }),
      caster('foc', 'focus'),
      caster('sor', 'spontaneous'),
    ]);
  const noQuestion = () => Promise.reject(new Error('no question expected'));
  const drop = async (item: ItemDocument, targetSlot: string) => {
    const actor = mage();
    const change = await provider.addItem({
      actor,
      item,
      targetSlot,
      locale: 'en',
      choose: noQuestion,
    });
    return { ...applied(actor, change), notices: change!.notices.map((n) => n.text) };
  };
  const last = (actor: ActorDocument): ItemDocument => actor.items.at(-1)!;

  it('go into the entry, the rank and the slot they were dropped on', async () => {
    const known = await drop(spell('Bolt'), 'spell:sor:3:');
    expect(last(known).system).toMatchObject({ entryId: 'sor', heightenedRank: 3 });
    const prepared = await drop(spell('Bolt'), 'spell:wiz:1:1');
    expect(last(prepared).system).toMatchObject({ entryId: 'wiz', heightenedRank: null });
    expect(prepared.items[0]!.system).toMatchObject({
      slots: { '1': { preparedIds: ['', last(prepared).id] } },
    });
  });

  it('that already name an entry of the character stay there', async () => {
    const actor = await add(mage(), spell('New Spell', { entryId: 'sor' }));
    expect(last(actor).system.entryId).toBe('sor');
  });

  it('are refused by an entry of another kind', async () => {
    const actor = await drop(spell('Ward', { isFocus: true }), 'spell:wiz:1:');
    expect(actor.items).toHaveLength(3);
    expect(actor.notices).toHaveLength(1);
  });

  it('without a place ask for an entry that can hold them', async () => {
    const actor = await add(mage(), spell('Ward', { isFocus: true }), 'foc');
    expect(asked[0]!.choices.map((c) => c.label)).toEqual(['foc', 'Create a spellcasting item…']);
    expect(last(actor).system.entryId).toBe('foc');
  });

  it('come with a staff at the ranks its text lists', async () => {
    const link = (name: string) => `@UUID[${uuid('spells-srd', name)}]{${name}}`;
    const staff = createPf2eItem('weapon', 'Staff of Fire', {
      traits: { value: ['magical', 'staff'], rarity: 'common' },
      description: `<ul><li><strong>Cantrip</strong> ${link('Ignition')}</li>
        <li><strong>2nd</strong> ${link('Breathe Fire')}, ${link('Lost Spell')}</li></ul>`,
    } as never);
    const actor = await add(mage(), staff);
    const [item, ...spells] = actor.items.slice(3);
    expect(spells.map((it) => [it.name, it.system.entryId, it.system.heightenedRank])).toEqual([
      ['Ignition', item!.id, null],
      ['Breathe Fire', item!.id, 2],
    ]);
  });

  /** Answers the window that makes an item of a spell. */
  const make = async (
    actor: ActorDocument,
    item: ItemDocument,
    value: Rule,
    targetSlot: string | null = 'inventory',
  ) => {
    const forms: NonNullable<ActorItemQuestion['form']>[] = [];
    const change = await provider.addItem({
      actor,
      item,
      targetSlot,
      locale: 'en',
      choose: ({ form }) => {
        forms.push(form!);
        return Promise.resolve({ kind: 'value', value });
      },
    });
    return { ...applied(actor, change), forms, notices: change!.notices.map((n) => n.text) };
  };

  it('become a scroll that holds them and is counted when it is made twice', async () => {
    const bolt = spell('Bolt', { rank: 2 });
    const scroll = await make(mage(), bolt, { kind: 'scroll', rank: '2', mystified: false });
    const [kind, rank, mystified] = scroll.forms[0]!.fields;
    expect(kind).toMatchObject({ options: [{ value: 'scroll' }, { value: 'wand' }] });
    expect(mystified).toMatchObject({ kind: 'checkbox', initial: false });
    // There is no wand of the tenth rank
    const ranks = rank!.kind === 'select' ? rank!.options : [];
    const of = (value: string) =>
      ranks.filter((it) => it.when!.kind === value).map((it) => Number(it.value));
    expect(of('scroll')).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(of('wand')).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    const [item] = scroll.items.slice(3);
    expect(scroll.items).toHaveLength(4);
    expect(item).toMatchObject({
      name: 'Scroll of Bolt (Rank 2)',
      system: { spell: { name: 'Bolt', type: 'spell', system: { rank: 2 } } },
    });
    const twice = await make(scroll, bolt, { kind: 'scroll', rank: '2', mystified: false });
    expect(twice.items).toHaveLength(4);
    expect(last(twice).system.quantity).toBe(2);
    // What nobody has identified lies apart
    const hidden = await make(twice, bolt, { kind: 'scroll', rank: '2', mystified: true });
    expect(hidden.items).toHaveLength(5);
    expect(last(hidden).system).toMatchObject({ identified: false });
  });

  it('become things of whoever holds things', async () => {
    const bolt = spell('Bolt', { rank: 2 });
    const answer = { kind: 'scroll', rank: '2', mystified: true };
    const chest = await make(createPf2eActor('loot', 'Chest'), bolt, answer, 'mystified');
    expect(chest.forms[0]!.fields.at(-1)).toMatchObject({ initial: true });
    expect(last(chest)).toMatchObject({ type: 'consumable', system: { identified: false } });
    // A chest has no other place for a spell, a creature has its spells
    expect(last(await make(createPf2eActor('loot', 'Chest'), bolt, answer, null)).type).toBe(
      'consumable',
    );
    for (const type of ['party', 'vehicle'] as const) {
      const holder = await make(createPf2eActor(type, 'Holder'), bolt, answer);
      expect(last(holder)).toMatchObject({
        type: 'consumable',
        system: { spell: { name: 'Bolt' } },
      });
    }
    // A creature without magic of its own has no other place for it, either
    const guard = createPf2eActor('npc', 'Guard');
    expect(last(await make(guard, bolt, answer)).type).toBe('consumable');
    expect(last(await make(guard, bolt, answer, null)).type).toBe('consumable');
    const entry = createPf2eItem('spellcastingEntry', 'Arcane', { preparedType: 'spontaneous' });
    const adept = { ...guard, items: [entry] };
    const learned = applied(
      adept,
      await provider.addItem({
        actor: adept,
        item: bolt,
        locale: 'en',
        choose: async () => ({ kind: 'value', value: entry.id }),
      }),
    );
    expect(last(learned)).toMatchObject({ type: 'spell', system: { entryId: entry.id } });
  });

  it('open and change inside of the scroll that holds them', async () => {
    const answer = { kind: 'scroll', rank: '2', mystified: false };
    const actor = await make(mage(), spell('Bolt', { rank: 1 }), answer);
    const holder = last(actor);
    const inside = provider.findNested!(actor.items, `${holder.id}-spell`)!;
    expect(inside).toMatchObject({ name: 'Bolt', type: 'spell' });
    const items = provider.replaceNested!(actor.items, { ...inside, name: 'Big Bolt' });
    expect(items).toHaveLength(actor.items.length);
    expect(items.at(-1)).toMatchObject({
      id: holder.id,
      name: holder.name,
      system: { spell: { name: 'Big Bolt', system: { rank: 1, heightenedRank: 2 } } },
    });
    expect(provider.findNested!(actor.items, 'nobody-spell')).toBeNull();
  });
});
