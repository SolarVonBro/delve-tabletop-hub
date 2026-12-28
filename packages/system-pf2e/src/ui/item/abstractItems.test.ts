// @vitest-environment happy-dom
import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { pushToast } from '@delve/ui';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import {
  add,
  drop,
  fromPack,
  open,
  openTab,
  options,
  pick,
  tabs,
  type Bench,
  type Raw,
} from './itemSheet.testkit.js';
import { traitOptions } from './itemSheet.js';

vi.mock('@delve/ui', async (original) => ({
  ...(await original<object>()),
  pushToast: vi.fn(),
}));
beforeEach(() => vi.mocked(pushToast).mockClear());

const at = (id: string): string => `[data-testid="${id}"]`;
const has = ({ wrapper }: Bench, id: string): boolean => wrapper.find(at(id)).exists();
const make = (type: string, system: Raw = {}, id = 'own'): ItemDocument =>
  createPf2eItem(type as 'feat', 'Thing', system, { id });
async function details(item: ItemDocument, more: Parameters<typeof open>[1] = {}): Promise<Bench> {
  const bench = open(item, more);
  await openTab(bench, more.locale === 'ru' ? 'Параметры' : 'Details');
  return bench;
}
const press = async ({ wrapper }: Bench, selector: string): Promise<void> => {
  await wrapper.get(selector).trigger('click');
  await flushPromises();
};
const check = async (bench: Bench, id: string, on: boolean): Promise<void> => {
  const box = bench.wrapper.get(at(id));
  await (box.element.tagName === 'INPUT' ? box : box.get('input')).setValue(on);
  await flushPromises();
};
const type = async ({ wrapper }: Bench, selector: string, value: string): Promise<void> => {
  const field = wrapper.get(selector);
  const input = field.element.tagName === 'INPUT' ? field : field.get('input');
  await input.setValue(value);
  await input.trigger('change');
  await input.trigger('blur');
  await flushPromises();
};
const refused = (): string[] => vi.mocked(pushToast).mock.calls.map(([it]) => it.title);

const UUID = 'Compendium.pf2e.feat-effects.Item.e1';
const effect = (): ItemDocument => fromPack(make('effect', {}, 'e1'), UUID);

describe('details of an action', () => {
  it('counts actions only when it takes them', async () => {
    const bench = await details(make('action', { actionType: 'action', actions: 2 }));
    await pick(bench, 'pf2e-item-actions', '3');
    expect(bench.system().actions).toBe(3);
    await pick(bench, 'pf2e-item-action-type', 'Reaction');
    expect(bench.system()).toMatchObject({ actionType: 'reaction', actions: null });
    expect(has(bench, 'pf2e-item-actions')).toBe(false);
    await pick(bench, 'pf2e-item-action-type', 'Action');
    expect(bench.system().actions).toBe(1);
    bench.wrapper.unmount();
  });

  it('is used at will until it gets a frequency', async () => {
    const bench = await details(make('action'));
    await press(bench, at('pf2e-item-frequency-add'));
    expect(bench.system().frequency).toEqual({ value: 1, max: 1, per: 'day' });
    await type(bench, `${at('pf2e-item-frequency')} input`, '3');
    expect(bench.system().frequency).toEqual({ value: 3, max: 3, per: 'day' });
    await press(bench, at('pf2e-item-frequency-remove'));
    expect(bench.system().frequency).toBeNull();
    bench.wrapper.unmount();
  });

  it('takes one effect, unless it is passive', async () => {
    const dropped = { e1: effect(), f: fromPack(make('feat', {}, 'f'), 'Compendium.x.Item.f') };
    const bench = await details(make('action'), { dropped });
    await drop(bench, at('pf2e-item-form-action'), 'e1');
    expect(bench.system().selfEffect).toEqual({ uuid: UUID, name: 'Thing' });
    await press(bench, `${at('pf2e-item-self-effect')} .name`);
    expect(bench.views).toEqual([UUID]);
    await press(bench, at('pf2e-item-self-effect-remove'));
    expect(bench.system().selfEffect).toBeNull();

    await drop(bench, at('pf2e-item-form-action'), 'f');
    expect(refused()).toHaveLength(1);
    await pick(bench, 'pf2e-item-action-type', 'Passive');
    expect(has(bench, 'pf2e-item-self-effect')).toBe(false);
    await drop(bench, at('pf2e-item-form-action'), 'e1');
    expect(bench.system().selfEffect).toBeNull();
    expect(refused()).toHaveLength(2);
    bench.wrapper.unmount();
  });

  it('can be used by a dying creature', async () => {
    const bench = await details(make('action'));
    await check(bench, 'pf2e-item-death-note', true);
    expect(bench.system().deathNote).toBe(true);
    bench.wrapper.unmount();
  });
});

describe('details of a feat', () => {
  const feat = (system: Raw = {}): ItemDocument =>
    make('feat', { category: 'ancestry', level: 1, ...system });

  it('is taken once, several times or without a limit', async () => {
    const bench = await details(feat());
    await pick(bench, 'pf2e-item-max-takable', 'Up to 3×');
    expect(bench.system().maxTakable).toBe(3);
    await pick(bench, 'pf2e-item-max-takable', 'No limit');
    expect(bench.system().maxTakable).toBeNull();
    await check(bench, 'pf2e-item-only-level-1', true);
    expect(bench.system()).toMatchObject({ onlyLevel1: true, maxTakable: 1 });
    bench.wrapper.unmount();
  });

  it('is of the first level for good with a lineage', async () => {
    const lineage = { traits: { value: ['lineage'], rarity: 'common' } };
    const bench = await details(feat(lineage));
    const box = bench.wrapper.get(at('pf2e-item-only-level-1'));
    const input = box.element.tagName === 'INPUT' ? box : box.get('input');
    expect(input.element).toMatchObject({ checked: true, disabled: true });
    bench.wrapper.unmount();

    const older = await details(feat({ level: 5, onlyLevel1: false }));
    expect(has(older, 'pf2e-item-only-level-1')).toBe(false);
    older.wrapper.unmount();
    const feature = await details(feat({ category: 'classfeature' }));
    expect(has(feature, 'pf2e-item-max-takable')).toBe(false);
    feature.wrapper.unmount();
  });

  it('keeps its prerequisites as they are typed', async () => {
    const bench = await details(feat());
    await add(bench, 'pf2e-item-prerequisites', 'Strength +2, trained in Athletics; Power Attack');
    expect(bench.system().prerequisites).toEqual([
      'Strength +2, trained in Athletics',
      'Power Attack',
    ]);
    await press(bench, `${at('pf2e-item-prerequisites')} [data-tag="Power Attack"] button`);
    expect(bench.system().prerequisites).toEqual(['Strength +2, trained in Athletics']);
    bench.wrapper.unmount();
  });

  it('gives languages, proficiencies and senses', async () => {
    const bench = await details(feat());
    const given = (): Raw => bench.system().subfeatures as Raw;
    await add(bench, 'pf2e-item-add-language', 'Open Slots');
    await add(bench, 'pf2e-item-add-language', 'Draconic');
    expect(given().languages).toEqual({ slots: 1, granted: ['draconic'] });

    await add(bench, 'pf2e-item-add-proficiency', 'Martial');
    await add(bench, 'pf2e-item-add-proficiency', 'Champion');
    expect(given().proficiencies).toMatchObject({ martial: { rank: 1 }, champion: { rank: 1 } });
    const champion = `${at('pf2e-item-proficiencies')} [data-slug="champion"]`;
    expect(bench.wrapper.findAll(`${champion} .select`)).toHaveLength(2);
    expect(
      bench.wrapper.findAll(`${at('pf2e-item-proficiencies')} [data-slug="martial"] .select`),
    ).toHaveLength(1);

    await add(bench, 'pf2e-item-add-sense', 'Scent');
    await add(bench, 'pf2e-item-add-sense', 'Darkvision');
    expect(given().senses).toMatchObject({
      scent: { acuity: 'imprecise', range: 30 },
      darkvision: { acuity: 'precise', range: null, special: null },
    });
    await press(bench, '[data-clause="ancestry"]');
    await press(bench, '[data-clause="llv"]');
    expect((given().senses as Record<string, Raw>).darkvision!.special).toEqual({
      ancestry: false,
      llv: true,
      second: false,
    });
    bench.wrapper.unmount();
  });

  it('puts class features out of use only as a subclass', async () => {
    const own = 'Compendium.pf2e.classfeatures.Item.own';
    const other = 'Compendium.pf2e.classfeatures.Item.other';
    const dropped = {
      own: fromPack(make('feat', { category: 'classfeature' }, 'own'), own),
      other: fromPack(make('feat', { category: 'classfeature' }, 'other'), other),
    };
    const form = at('pf2e-item-form-feat');
    const bench = await details(fromPack(feat({ category: 'classfeature' }), own), { dropped });
    await drop(bench, form, 'other');
    await drop(bench, form, 'other');
    await drop(bench, form, 'own');
    expect((bench.system().subfeatures as Raw).suppressedFeatures).toEqual([other]);
    expect(refused()).toEqual(['A feature cannot suppress itself.']);
    await add(bench, 'pf2e-item-key-options', 'Charisma');
    expect((bench.system().subfeatures as Raw).keyOptions).toEqual(['cha']);
    bench.wrapper.unmount();

    const plain = await details(feat(), { dropped });
    expect(has(plain, 'pf2e-item-suppressed')).toBe(false);
    await drop(plain, form, 'other');
    expect(refused()).toHaveLength(2);
    plain.wrapper.unmount();
  });

  it('loses what does not go with its new level', async () => {
    const bench = open(feat({ onlyLevel1: true }));
    await type(bench, at('pf2e-item-level'), '4');
    expect(bench.system()).toMatchObject({ level: 4, onlyLevel1: false });
    bench.wrapper.unmount();
  });
});

describe('details of an attack of a creature', () => {
  const melee = (system: Raw = {}): ItemDocument =>
    make('melee', {
      bonus: 10,
      damageRolls: [{ damage: '1d8+4', damageType: 'slashing' }],
      ...system,
    });

  it('has a range increment or a greatest range, never both', async () => {
    const bench = await details(melee());
    await type(bench, at('pf2e-item-range-increment'), '30');
    expect(bench.system()).toMatchObject({ rangeIncrement: 30, weaponType: 'ranged' });
    await type(bench, at('pf2e-item-range-max'), '60');
    expect(bench.system()).toMatchObject({ rangeIncrement: null, rangeMax: 60 });
    await type(bench, at('pf2e-item-range-max'), '');
    expect(bench.system()).toMatchObject({ rangeMax: null, weaponType: 'melee' });
    bench.wrapper.unmount();

    const thrown = await details(melee({ traits: { value: ['thrown-20'], rarity: 'common' } }));
    expect(has(thrown, 'pf2e-item-range-increment')).toBe(false);
    thrown.wrapper.unmount();
  });

  it('may ignore the multiple attack penalty and have effects of its creature', async () => {
    const owner = createPf2eActor('npc', 'Ogre', {}, [
      make('weapon', {}, 'w'),
      createPf2eItem('action', 'Swallow Whole', {}, { id: 'a' }),
    ]) as ActorDocument;
    const bench = await details(melee({ linkedWeapon: 'w' }), { owner });
    expect(bench.wrapper.get(at('pf2e-item-linked-weapon')).text()).toContain('Thing');
    await check(bench, 'pf2e-item-subject-to-map', false);
    expect(bench.system().subjectToMAP).toBe(false);
    await add(bench, 'pf2e-item-attack-effects', 'Improved Grab');
    await add(bench, 'pf2e-item-attack-effects', 'Swallow');
    expect(bench.system().attackEffects).toEqual(['improved-grab', 'swallow-whole']);
    bench.wrapper.unmount();
  });

  it('has forms only when it is modular', async () => {
    const plain = await details(melee());
    expect(has(plain, 'pf2e-item-modular')).toBe(false);
    plain.wrapper.unmount();
    const bench = await details(melee({ traits: { value: ['modular'], rarity: 'common' } }));
    await press(bench, `${at('pf2e-item-modular')} button`);
    expect(bench.system().modular).toEqual([{ damageType: 'bludgeoning', traits: [] }]);
    bench.wrapper.unmount();
  });
});

describe('details of ancestries, backgrounds and classes', () => {
  it('gives an ancestry languages to choose from', async () => {
    const bench = await details(make('ancestry', { languages: ['common'] }));
    await add(bench, 'pf2e-item-languages', 'Elven');
    await add(bench, 'pf2e-item-additionalLanguages', 'Goblin');
    await type(bench, at('pf2e-item-more-languages-count'), '2');
    expect(bench.system()).toMatchObject({
      languages: ['common', 'elven'],
      additionalLanguages: ['goblin'],
      additionalLanguagesCount: 2,
    });
    bench.wrapper.unmount();
  });

  it('writes the lores of a background one by one', async () => {
    const system = { trainedLore: ['Warfare Lore'], trainedLoreRu: ['Знание войны'] };
    const bench = await details(make('background', system), { locale: 'ru' });
    const names = (): string[] =>
      bench.wrapper
        .findAll<HTMLInputElement>(`${at('pf2e-item-lores')} input`)
        .map((it) => it.element.value);
    expect(names()).toEqual(['Знание войны']);
    await press(bench, at('pf2e-item-add-lore'));
    const last = bench.wrapper.findAll(`${at('pf2e-item-lores')} input`)[1]!;
    await last.setValue('Tavern Lore');
    await last.trigger('change');
    expect(bench.system()).toMatchObject({
      trainedLore: ['Warfare Lore', 'Tavern Lore'],
      trainedLoreRu: ['Знание войны', ''],
    });
    expect(names()).toEqual(['Знание войны', 'Tavern Lore']);
    await add(bench, 'pf2e-item-trained-skills', 'Атлетика');
    expect(bench.system().trainedSkills).toEqual(['athletics']);
    bench.wrapper.unmount();
  });

  it('sets the numbers of a class', async () => {
    const bench = await details(make('class', { classFeatLevels: [2, 10] }));
    await add(bench, 'pf2e-item-classFeatLevels', '4');
    expect(bench.system().classFeatLevels).toEqual([2, 4, 10]);
    const rank = bench.wrapper.get('[data-group="defenses"] [data-rank-of="heavy"]');
    await rank.get('button').trigger('click');
    await bench.wrapper
      .findAll('[role="option"]')
      .find((it) => it.text() === 'Expert')!
      .trigger('click');
    expect(bench.system().defenses).toMatchObject({ heavy: 2, unarmored: 1 });
    await type(bench, `${at('pf2e-item-other-weapons')} input`, 'Alchemical bombs');
    expect((bench.system().attacks as Raw).other).toEqual({ name: 'Alchemical bombs', rank: 0 });
    bench.wrapper.unmount();
  });
});

describe('details of a deity', () => {
  it('says whether the followers may or have to be sanctified', async () => {
    const bench = await details(make('deity', { sanctification: 'holy' }));
    expect(await options(bench, 'pf2e-item-sanctification')).toHaveLength(6);
    await pick(bench, 'pf2e-item-sanctification', 'Must choose unholy');
    expect(bench.system()).toMatchObject({ sanctification: 'unholy', sanctificationModal: 'must' });
    await pick(bench, 'pf2e-item-sanctification', 'None');
    expect(bench.system()).toMatchObject({ sanctification: 'none', sanctificationModal: 'can' });
    bench.wrapper.unmount();
  });

  it('has two divine skills at most', async () => {
    const bench = await details(make('deity'));
    await add(bench, 'pf2e-item-divine-skill', 'Crafting');
    await add(bench, 'pf2e-item-divine-skill', 'Performance');
    expect(bench.system().skills).toEqual(['crafting', 'performance']);
    expect(has(bench, 'pf2e-item-divine-skill-input')).toBe(false);
    bench.wrapper.unmount();
  });

  it('gives a spell of each rank, but no cantrips, focus spells and rituals', async () => {
    const spell = (id: string, system: Raw): ItemDocument =>
      fromPack(make('spell', system, id), `Compendium.pf2e.spells-srd.Item.${id}`);
    const cantrip = { traits: { value: ['cantrip'], rarity: 'common' } };
    const dropped = {
      a: spell('a', { rank: 1 }),
      b: spell('b', { rank: 3 }),
      c: spell('c', { rank: 1, ...cantrip }),
    };
    const form = at('pf2e-item-form-deity');
    const bench = await details(make('deity'), { dropped });
    await drop(bench, form, 'a');
    await drop(bench, form, 'b');
    const uuid = (id: string): string => `Compendium.pf2e.spells-srd.Item.${id}`;
    expect(bench.system().spells).toEqual({ '1': uuid('a'), '3': uuid('b') });
    await drop(bench, form, 'c');
    expect(refused()).toHaveLength(1);
    await type(bench, `${at('pf2e-item-cleric-spells')} [data-rank="3"] input`, '5');
    expect(bench.system().spells).toEqual({ '1': uuid('a'), '5': uuid('b') });
    bench.wrapper.unmount();
  });
});

it('shows only the name and the picture to whoever has limited access', () => {
  const bench = open({ ...make('effect'), system: {} }, { isGm: false, isLimited: true });
  expect(bench.wrapper.get(at('pf2e-item-limited')).text()).toContain('Thing');
  expect(tabs(bench.wrapper)).toEqual([]);
  bench.wrapper.unmount();
});

it('does not offer a calling the traits of a calling and of a class', () => {
  const offered = (category: string): string[] =>
    traitOptions('feat', 'en', category).map(({ value }) => value);
  expect(offered('calling')).toContain('mythic');
  expect(offered('calling')).not.toContain('calling');
  expect(offered('class')).toContain('calling');
});
