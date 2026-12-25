import { describe, expect, it } from 'vitest';
import type { ItemDocument } from '@delve/shared';
import type { AttributeSlug } from '../constants/index.js';
import {
  AncestrySystemSchema,
  BackgroundSystemSchema,
  createPf2eActor,
  createPf2eItem,
  type AncestrySystemData,
} from '../schemas/index.js';
import {
  ancestryRow,
  apexRow,
  backgroundRow,
  levelRow,
  toggleAncestryBoost,
  toggleLegacyFlaws,
  toggleSlot,
  toggleVoluntary,
  voluntaryRow,
} from '../ui/character/attributeBuilder.js';
import { preparePf2eActor, type CharacterDerivedData } from './index.js';

type Raw = Record<string, unknown>;

const ALL: AttributeSlug[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const slot = (value: string[], selected: string | null = null): Raw => ({ value, selected });
const free = (selected: string | null = null): Raw => slot(ALL, selected);

/** Constitution and wisdom up, charisma down, one free boost. */
const dwarf = (system: Raw = {}): ItemDocument =>
  createPf2eItem('ancestry', 'Dwarf', {
    boosts: [slot(['con']), slot(['wis']), free('str')],
    flaws: [slot(['cha'])],
    ...system,
  });
const guard = createPf2eItem('background', 'Guard', {
  boosts: [slot(['str', 'cha'], 'str'), free('dex')],
});
const fighter = (keyAbility: string | null = 'str'): ItemDocument =>
  createPf2eItem('class', 'Fighter', { keyAbility, keyAbilityOptions: ['str', 'dex'] });

const derive = (
  items: ItemDocument[],
  level = 1,
  boosts: Raw = {},
  system: Raw = {},
  settings = {},
) =>
  preparePf2eActor(
    createPf2eActor(
      'character',
      'Hero',
      { details: { level }, build: { attributes: { boosts } }, ...system },
      items,
    ),
    settings,
  ).system.derived as unknown as CharacterDerivedData;

const FREE = ['str', 'dex', 'con', 'wis'];

describe('attributes from the ancestry, the background, the class and the levels', () => {
  it('add up, and count the boosts that are not used', () => {
    const d = derive([dwarf(), guard, fighter()], 1, { 1: FREE });
    expect(d.abilities).toEqual({ str: 4, dex: 2, con: 2, int: 0, wis: 2, cha: -1 });
    expect(d.attributes.unallocated).toBe(0);

    const empty = derive([
      dwarf({ boosts: [slot(['con']), slot(['wis']), free()] }),
      fighter(null),
    ]);
    expect(empty.abilities).toMatchObject({ con: 1, wis: 1, cha: -1, str: 0 });
    // One of the ancestry, the key attribute, four of the first level
    expect(empty.attributes.unallocated).toBe(6);
  });

  it('are worth a half from +4 on', () => {
    const at5 = derive([dwarf(), guard, fighter()], 5, { 1: FREE, 5: FREE });
    expect(at5.abilities).toMatchObject({ str: 4, dex: 3, con: 3, wis: 3 });
    expect(at5.attributes.partial).toEqual(['str']);
    const at10 = derive([dwarf(), guard, fighter()], 10, { 1: FREE, 5: FREE, 10: FREE });
    expect(at10.abilities.str).toBe(5);
    expect(at10.attributes.partial).toEqual([]);
  });

  it('take the boosts of a level only when it is reached, or one by one', () => {
    const boosts = { 1: FREE, 5: FREE };
    expect(derive([fighter()], 4, boosts).attributes.boosts[5]).toEqual([]);
    const gradual = derive([fighter()], 3, boosts, {}, { gradualAbilityBoosts: true });
    expect(gradual.attributes.boosts[5]).toEqual(['str', 'dex']);
  });

  it('follow two free boosts in place of the usual, and voluntary flaws', () => {
    const swapped = dwarf({
      alternateAncestryBoosts: ['int', 'cha'],
      voluntary: { legacy: false, boost: null, flaws: ['wis'] },
    });
    expect(derive([swapped]).abilities).toEqual({
      str: 0,
      dex: 0,
      con: 0,
      int: 1,
      wis: -1,
      cha: 1,
    });
    const legacy = dwarf({ voluntary: { legacy: true, boost: 'dex', flaws: ['int', 'wis'] } });
    expect(derive([legacy]).abilities).toMatchObject({ dex: 1, int: -1, wis: 0 });
  });

  it('may be typed in by hand', () => {
    const abilities = { str: 3, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
    const d = derive([dwarf(), fighter()], 1, { 1: FREE }, { abilities });
    expect(d.abilities).toEqual(abilities);
    expect(d.attributes).toMatchObject({ manual: true, unallocated: 0 });
  });

  it('are raised by one apex item, the chosen one', () => {
    const apex = (name: string, attribute: string, selected: boolean, invested = true) =>
      createPf2eItem('equipment', name, {
        apex: { attribute, selected },
        traits: { value: ['apex', 'invested'] },
        equipped: true,
        invested,
      });
    const belt = apex('Belt', 'str', false);
    const crown = apex('Crown', 'int', true);
    const d = derive([belt, crown], 17);
    expect(d.attributes).toMatchObject({ apex: 'int', apexItemId: crown.id });
    expect(d.attributes.apexOptions).toEqual([{ itemId: belt.id, attribute: 'str' }]);
    expect(d.abilities).toMatchObject({ int: 4, str: 0 });
    expect(derive([apex('Crown', 'int', true, false)], 17).attributes.apex).toBeNull();
  });
});

describe('Automatic Bonus Progression', () => {
  const at = (level: number, apex: string | null) =>
    derive([], level, {}, { build: { attributes: { apex } } }, { automaticBonusProgression: true });

  it('raises an attribute of choice from level 17 on', () => {
    expect(at(16, 'str').attributes.apex).toBeNull();
    expect(at(17, 'str').abilities.str).toBe(4);
    expect(at(17, null).attributes.unallocated).toBe(at(17, 'str').attributes.unallocated + 1);
    const open = apexRow(at(17, null).attributes, 17);
    expect(open).toMatchObject({ eligible: true, remaining: 1 });
    expect(open.boosts.str.disabled).toBe(false);
    expect(apexRow(at(17, 'str').attributes, 17).boosts.str.selected).toBe(true);
    expect(apexRow(at(16, null).attributes, 16)).toMatchObject({ eligible: false, remaining: 0 });
  });
});

describe('the attribute builder', () => {
  const ancestry = (system: Raw = {}): AncestrySystemData =>
    AncestrySystemSchema.parse(dwarf(system).system);
  const buildOf = (sys: AncestrySystemData) =>
    derive([createPf2eItem('ancestry', 'Dwarf', sys as unknown as Raw)]).attributes;
  const offered = (row: {
    boosts: Record<string, { disabled: boolean; selected: boolean } | null>;
  }) => ALL.filter((a) => row.boosts[a] && !row.boosts[a].disabled && !row.boosts[a].selected);

  it('offers only what the ancestry leaves open', () => {
    const open = ancestry({ boosts: [slot(['con']), slot(['wis']), free()] });
    const row = ancestryRow(open, buildOf(open));
    expect(row.remaining).toBe(1);
    expect(row.boosts.con).toMatchObject({ selected: true, locked: true });
    // Constitution and wisdom are raised already
    expect(offered(row)).toEqual(['str', 'dex', 'int', 'cha']);
    const next = { ...open, ...toggleAncestryBoost(open, 'int') };
    expect(offered(ancestryRow(next, buildOf(next)))).toEqual([]);
    expect(buildOf(next).boosts.ancestry).toEqual(['con', 'wis', 'int']);
  });

  it('asks for the boost of the background with a condition first', () => {
    const open = BackgroundSystemSchema.parse({ boosts: [slot(['str', 'cha']), free()] });
    expect(offered(backgroundRow(open))).toEqual(['str', 'cha']);
    const boosts = toggleSlot(open.boosts, 'cha');
    expect(boosts.map((it) => it.selected)).toEqual(['cha', null]);
    expect(offered(backgroundRow({ ...open, boosts }))).toEqual([
      'str',
      'dex',
      'con',
      'int',
      'wis',
    ]);
    expect(toggleSlot(boosts, 'cha').map((it) => it.selected)).toEqual([null, null]);
  });

  it('pays for two flaws of the old rule with a boost', () => {
    let sys = ancestry();
    const change = (patch: Partial<AncestrySystemData>): void => {
      sys = { ...sys, ...patch };
    };
    change(toggleLegacyFlaws(sys));
    change(toggleVoluntary(sys, 'con', 'flaw'));
    expect(voluntaryRow(sys, buildOf(sys)).boosts.dex?.disabled).toBe(true);
    // Constitution is raised by the ancestry, so both flaws may fall on it
    change(toggleVoluntary(sys, 'con', 'secondFlaw'));
    expect(sys.voluntary.flaws).toEqual(['con', 'con']);
    change(toggleVoluntary(sys, 'dex', 'boost'));
    expect(sys.voluntary.boost).toBe('dex');
    change(toggleVoluntary(sys, 'con', 'secondFlaw'));
    expect(sys.voluntary).toEqual({ legacy: true, boost: null, flaws: ['con'] });
  });

  it('marks a half of a boost and closes a full row', () => {
    const { attributes } = derive([dwarf(), guard, fighter()], 5, { 1: FREE, 5: ['str', 'dex'] });
    const row = levelRow(attributes, 5, false);
    expect(row).toMatchObject({ remaining: 2, eligible: true });
    expect(row.boosts.str).toMatchObject({ selected: true, partial: true });
    expect(row.boosts.dex.partial).toBe(false);
    expect(offered(levelRow(attributes, 1, false))).toEqual([]);
    expect(levelRow(attributes, 10, false).eligible).toBe(false);
  });
});
