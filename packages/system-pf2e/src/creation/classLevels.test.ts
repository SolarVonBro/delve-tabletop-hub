import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ActorItemQuestion, ActorItemsChange } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor, type CharacterDerivedData } from '../actors/index.js';
import { Pf2eBilingualCompendium, type Pf2eCompendiumEntry } from '../compendium/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { NO_FEAT_SETTINGS } from '../feats/index.js';
import { createPf2eActor } from '../schemas/index.js';
import { importFoundryPf2eActor } from '../tools/index.js';
import { createActorItemsProvider } from './index.js';

type Raw = Record<string, unknown>;

const uuid = (name: string): string => `Compendium.pf2e.classfeatures.Item.${name}`;
const given = (name: string, level: number) => ({ uuid: uuid(name), name, level });

const entry = (
  category: Pf2eCompendiumEntry['category'],
  nameEn: string,
  { level = 1, rules = [], ...system }: { level?: number; rules?: Raw[] } & Raw = {},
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
    traits: [],
    source: 'Test',
    rules,
    system,
  };
};
const feature = (nameEn: string, level = 1, more: Raw = {}): Pf2eCompendiumEntry =>
  entry('feat', nameEn, { category: 'classfeature', level, ...more });
const raises = (proficiencies: Raw): Raw => ({ subfeatures: { proficiencies } });

const ENTRIES = [
  entry('class', 'Fighter', {
    keyAbilityOptions: ['str', 'dex'],
    hp: 10,
    perception: 2,
    savingThrows: { fortitude: 2, reflex: 2, will: 1 },
    attacks: { unarmed: 2, simple: 2, martial: 2, advanced: 1 },
    defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 },
    trainedSkills: ['athletics'],
    items: [
      given('Reactive Strike', 1),
      given('Bravery', 3),
      given('Old Trick', 3),
      given('Weapon Mastery', 5),
    ],
  }),
  entry('class', 'Wizard', {
    keyAbilityOptions: ['int'],
    hp: 6,
    spellcasting: 1,
    trainedSkills: ['arcana'],
    classFeatLevels: [2, 4],
    items: [given('Arcane School', 1), given('Expert Spellcaster', 7)],
  }),
  entry('background', 'Farmhand', {
    trainedSkills: ['athletics'],
    trainedLore: ['Farming Lore'],
    trainedLoreRu: ['Знание (земледелие)'],
    items: [given('Assurance', 1)],
  }),
  // Only a feature that makes a subclass may switch others off
  entry('class', 'Rogue', {
    keyAbilityOptions: ['dex'],
    items: [given('New Trick', 1), given('Old Trick', 3)],
  }),
  entry('background', 'Guard', { trainedSkills: ['intimidation'] }),
  feature('Reactive Strike'),
  feature('Bravery', 3, raises({ will: { rank: 2, attribute: null } })),
  feature('Old Trick', 3),
  feature('New Trick', 1, { subfeatures: { suppressedFeatures: ['old-trick'] } }),
  feature('Weapon Mastery', 5, {
    rules: [
      {
        key: 'ChoiceSet',
        flag: 'group',
        prompt: 'Pick',
        choices: [
          { label: 'Sword', value: 'sword' },
          { label: 'Bow', value: 'bow' },
        ],
      },
      {
        key: 'MartialProficiency',
        slug: 'mastery',
        label:
          'PF2E.SpecificRule.FighterWeaponMasteryLegend.SimpleMartial.{item|flags.system.rulesSelections.group}',
        definition: ['item:group:{item|flags.system.rulesSelections.group}'],
        value: 3,
      },
    ],
  }),
  feature('Arcane School'),
  feature('Expert Spellcaster', 7, raises({ spellcasting: { rank: 2, attribute: null } })),
  entry('feat', 'Assurance', { category: 'skill' }),
];

const maker = new Pf2eBilingualCompendium();
const make = (nameEn: string, locale: 'ru' | 'en' = 'en'): ItemDocument =>
  maker.instantiateDocument(
    ENTRIES.find((e) => e.nameEn === nameEn)!,
    locale,
  ) as ItemDocument;

let dualClass = false;
let loads = 0;
beforeEach(() => {
  dualClass = false;
  loads = 0;
  pf2eEffectLibrary.setSource({
    listCategory: async (category: string) => ENTRIES.filter((e) => e.category === category),
    getEntries: async (ids: readonly string[]) => {
      loads += 1;
      return ENTRIES.filter((e) => ids.includes(e.id));
    },
  });
});
afterEach(() => pf2eEffectLibrary.setSource(null));

const prepare = (actor: ActorDocument): ActorDocument => preparePf2eActor(actor, { dualClass });
const provider = createActorItemsProvider({
  prepare,
  settings: () => ({ ...NO_FEAT_SETTINGS, dualClass }),
});
const derived = (actor: ActorDocument): CharacterDerivedData =>
  prepare(actor).system.derived as unknown as CharacterDerivedData;

const hero = (level = 1): ActorDocument =>
  createPf2eActor('character', 'Hero', {
    details: { level },
    abilities: { str: 4, dex: 2, con: 1, int: 3, wis: 0, cha: 0 },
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
const answering = (value: unknown) => async (question: ActorItemQuestion) => {
  asked.push(question);
  return value === null ? null : ({ kind: 'value', value } as const);
};
const add = async (
  actor: ActorDocument,
  name: string,
  answer: unknown = 'sword',
  locale: 'ru' | 'en' = 'en',
) =>
  applied(
    actor,
    await provider.addItem({ actor, item: make(name, locale), locale, choose: answering(answer) }),
  );
const notices: string[] = [];
const at = async (actor: ActorDocument, level: number, answer: unknown = 'sword') => {
  const next = {
    ...actor,
    system: { ...actor.system, details: { ...(actor.system.details as Raw), level } },
  };
  const change = await provider.refreshItems!({
    actor: next,
    locale: 'en',
    choose: answering(answer),
  });
  notices.splice(0, notices.length, ...(change?.notices ?? []).map((n) => n.text));
  return applied(next, change);
};
const names = (actor: ActorDocument): string[] => actor.items.map((it) => it.name);

describe('features of a class', () => {
  it('come up to the level of the character and carry the id of the class', async () => {
    const actor = await add(hero(3), 'Fighter');
    expect(names(actor)).toEqual(['Fighter', 'Reactive Strike', 'Bravery', 'Old Trick']);
    const [cls, ...features] = actor.items;
    expect(features.every((it) => it.system.location === cls!.id)).toBe(true);
    expect(features.map((it) => it.system.levelTaken)).toEqual([1, 3, 3]);
  });

  it('come with a higher level, once, and go with a lower one', async () => {
    const low = await add(hero(1), 'Fighter');
    const high = await at(low, 5);
    expect(names(high)).toEqual([
      'Fighter',
      'Reactive Strike',
      'Bravery',
      'Old Trick',
      'Weapon Mastery (Sword)',
    ]);
    expect(asked).toHaveLength(1);
    expect(await provider.refreshItems!({ actor: high, locale: 'en' })).toBeNull();
    expect(names(await at(high, 1))).toEqual(['Fighter', 'Reactive Strike']);
    expect(names(await at(await at(high, 1), 3))).toEqual(names(await at(high, 3)));
  });

  it('come without the choice when the question of a new level is closed', async () => {
    const actor = await at(await add(hero(4), 'Fighter'), 5, null);
    expect(names(actor)).toContain('Weapon Mastery');
    expect(notices.join()).toContain('Weapon Mastery');
    expect(derived(actor).martial.attacks.some((it) => it.slug === 'mastery')).toBe(false);
  });

  it('leave with the class, together with those of another class in its place', async () => {
    const fighter = await add(hero(3), 'Fighter');
    expect(names(await add(fighter, 'Wizard'))).toEqual(['Wizard', 'Arcane School']);
    const change = provider.removeItems({
      actor: fighter,
      ids: [fighter.items[0]!.id],
      locale: 'en',
    });
    expect(applied(fighter, change).items).toEqual([]);
  });

  it('are not asked of the compendium while the level stays', async () => {
    const actor = await add(hero(3), 'Fighter');
    loads = 0;
    expect(await provider.refreshItems!({ actor, locale: 'en' })).toBeNull();
    expect(loads).toBe(0);
  });

  it('are switched off by those that replace them', async () => {
    const actor = await add(hero(3), 'Rogue');
    const old = actor.items.find((it) => it.name === 'Old Trick')!;
    expect(derived(actor).suppressed).toEqual([old.id]);
  });
});

describe('ranks of a character', () => {
  it('come from the class and its features, not from the actor', async () => {
    const actor = await add(hero(3), 'Fighter');
    const d = derived(actor);
    expect(d.ranks).toMatchObject({
      perception: 2,
      fortitude: 2,
      reflex: 2,
      will: 2,
      spellcasting: 0,
    });
    expect(derived(await at(actor, 1)).ranks.will).toBe(1);
    expect(d.skills.athletics).toMatchObject({ rank: 1, autoRank: 1 });
    expect(d.martial.attacks.map((it) => [it.slug, it.rank])).toEqual([
      ['unarmed', 2],
      ['simple', 2],
      ['martial', 2],
      ['advanced', 1],
    ]);
    expect(actor.system.proficiencies).toEqual(hero().system.proficiencies);
  });

  it('name the group chosen for a proficiency of a rule', async () => {
    const mastery = derived(await add(hero(5), 'Fighter')).martial.attacks.find(
      (it) => it.slug === 'mastery',
    );
    expect(mastery).toMatchObject({
      rank: 3,
      bonus: 11,
      custom: false,
      labelEn: 'Simple & Martial Swords',
      labelRu: 'Простое и воинское оружие: Меч',
    });
  });

  it('keep the key attribute within what the class offers', async () => {
    const wizard = derived(await add(hero(), 'Wizard'));
    expect(wizard).toMatchObject({ keyOptions: ['int'], keyAttribute: 'int' });
    // 10 + 3 for training at level 1 + 3 for Intelligence
    expect(wizard.classDC.dc).toBe(16);
    expect(wizard.baseSpellcasting).toEqual({ rank: 1, bonus: 3 });
  });

  it('take the best of two classes, each with its own DC', async () => {
    dualClass = true;
    const both = await add(await add(hero(7), 'Fighter'), 'Wizard');
    expect(names(both)).toEqual(expect.arrayContaining(['Bravery', 'Expert Spellcaster']));
    const d = derived(both);
    expect(d.ranks).toMatchObject({ perception: 2, spellcasting: 2 });
    expect(d.classDCs.map(({ slug, attribute, primary }) => [slug, attribute, primary])).toEqual([
      ['fighter', 'str', true],
      ['wizard', 'int', false],
    ]);
    dualClass = false;
    expect(derived(both).classDCs.map((dc) => dc.slug)).toEqual(['fighter']);
  });
});

describe('background', () => {
  it('trains skills, gives its feat and its lore in the language of the table', async () => {
    const actor = await add(hero(), 'Farmhand', null, 'ru');
    const lore = actor.items.find((it) => it.type === 'lore')!;
    expect(lore).toMatchObject({ name: 'Знание (земледелие)', system: { slug: 'farming-lore' } });
    expect(names(actor)).toContain('Assurance (ru)');
    const d = derived(actor);
    expect(d.skills.athletics.rank).toBe(1);
    expect(d.loreSkills).toMatchObject([{ slug: 'farming-lore', itemId: lore.id, rank: 1 }]);
    expect(d.rollOptions).toContain('skill:farming-lore:rank:1');

    const guard = await add(actor, 'Guard');
    expect(names(guard)).toEqual(['Guard']);
    expect(derived(guard).skills.athletics.rank).toBe(0);
  });
});

describe('proficiencies added by the player', () => {
  const armed = (custom: unknown[]): ActorDocument => {
    const actor = hero();
    return {
      ...actor,
      system: {
        ...actor.system,
        proficiencies: { ...(actor.system.proficiencies as Raw), custom },
      },
    };
  };

  it('are listed and may be changed', () => {
    const d = derived(armed([{ slug: 'weapon-group-sword', rank: 2 }]));
    expect(d.martial.attacks.find((it) => it.slug === 'weapon-group-sword')).toMatchObject({
      custom: true,
      rank: 2,
      labelRu: 'Меч',
    });
  });
});

describe('heroes of a new world', () => {
  const file = fileURLToPath(
    new URL('../../../../apps/client/src/state/starterHeroes.json', import.meta.url),
  );
  const heroes = JSON.parse(readFileSync(file, 'utf8')) as Record<
    string,
    { skills: Raw; items: Record<'ru' | 'en', ItemDocument[]> }
  >;

  it('are complete: nothing is left to add at their level', async () => {
    for (const [key, { skills, items }] of Object.entries(heroes)) {
      for (const locale of ['ru', 'en'] as const) {
        const actor = {
          ...createPf2eActor('character', key, {
            details: { level: 1 },
            proficiencies: { skills },
          }),
          items: items[locale],
        };
        for (const type of ['ancestry', 'heritage', 'background', 'class']) {
          expect(actor.items.filter((it) => it.type === type)).toHaveLength(1);
        }
        const change = await provider.refreshItems!({ actor, locale });
        expect(change?.create ?? []).toEqual([]);
        expect(derived(actor).ranks.perception).toBe(key === 'mira' ? 1 : 2);
      }
    }
  });
});

describe('import of a character from Foundry', () => {
  it('keeps the class with its features and does not add them again', async () => {
    const { actor, warnings } = importFoundryPf2eActor({
      name: 'Brana',
      type: 'character',
      system: { details: { level: { value: 3 }, languages: { value: ['elven'] } } },
      items: [
        {
          _id: 'classid000000000',
          name: 'Fighter',
          type: 'class',
          system: {
            keyAbility: { value: ['str'], selected: 'str' },
            hp: 10,
            perception: 2,
            savingThrows: { fortitude: 2, reflex: 2, will: 1 },
            attacks: { unarmed: 2, simple: 2, martial: 2, advanced: 1 },
            defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 },
            items: { a: given('Reactive Strike', 1) },
          },
        },
        {
          _id: 'featureid0000000',
          name: 'Reactive Strike',
          type: 'feat',
          _stats: { compendiumSource: uuid('Reactive Strike') },
          system: { category: 'classfeature', level: { value: 1 }, location: 'classid000000000' },
        },
        {
          _id: 'slotfeat00000000',
          name: 'Sudden Charge',
          type: 'feat',
          system: { category: 'class', level: { value: 1, taken: 1 }, location: 'class-1' },
        },
      ],
    });
    expect(warnings).toEqual([]);
    expect(actor.items.map((it) => it.id)).toEqual([
      'classid000000000',
      'featureid0000000',
      'slotfeat00000000',
    ]);
    expect(actor.items[1]!.system.location).toBe('classid000000000');
    expect(actor.items[2]!.system).toMatchObject({ location: 'class-1', levelTaken: 1 });
    const d = actor.system.derived as unknown as CharacterDerivedData;
    expect(d.ranks).toMatchObject({ perception: 2, will: 1 });
    expect(d.languages.known).toContain('elven');
    const change = await provider.refreshItems!({ actor, locale: 'en' });
    expect(change?.create ?? []).toEqual([]);
  });
});
