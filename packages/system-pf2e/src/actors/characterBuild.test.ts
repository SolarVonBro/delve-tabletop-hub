import { describe, expect, it } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { getStatistic } from '../hud/stats.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { resolveActorChange } from './itemEvents.js';
import { preparePf2eActor, type CharacterDerivedData } from './index.js';

type Raw = Record<string, unknown>;

const feat = (name: string, system: Raw = {}): ItemDocument => createPf2eItem('feat', name, system);
const ruled = (name: string, ...rules: Raw[]): ItemDocument => feat(name, { rules });
const hero = (items: ItemDocument[] = [], system: Raw = {}, level = 1): ActorDocument =>
  createPf2eActor(
    'character',
    'Hero',
    {
      details: { level },
      abilities: { str: 4, dex: 2, con: 1, int: 3, wis: 0, cha: 2 },
      ...system,
    },
    items,
  );
const derived = (actor: ActorDocument): CharacterDerivedData =>
  preparePf2eActor(actor).system.derived as unknown as CharacterDerivedData;

const sword = (): ItemDocument =>
  createPf2eItem('weapon', 'Longsword', {
    category: 'martial',
    group: 'sword',
    baseItem: 'longsword',
    carryType: 'held',
    equipped: true,
  });
const strike = (actor: ActorDocument): number =>
  derived(actor).strikes.find((s) => s.name === 'Longsword')!.attackModifier;

describe('proficiency with weapons', () => {
  const armed = (...custom: { slug: string; rank: number }[]) =>
    strike(hero([sword()], { proficiencies: { custom } }));

  it('counts a group and a base weapon added by the player', () => {
    // Strength alone, then 1 for the level and 2 for each rank
    expect(armed()).toBe(4);
    expect(armed({ slug: 'weapon-group-sword', rank: 1 })).toBe(7);
    expect(
      armed({ slug: 'weapon-group-sword', rank: 1 }, { slug: 'weapon-base-longsword', rank: 2 }),
    ).toBe(9);
    expect(armed({ slug: 'weapon-group-bow', rank: 4 })).toBe(4);
  });

  it('counts what a rule defines, no better than its limit', () => {
    const familiar = ruled('Familiarity', {
      key: 'MartialProficiency',
      slug: 'swords',
      label: 'Swords',
      definition: ['item:group:sword'],
      sameAs: 'simple',
      maxRank: 'expert',
    });
    const at = (simple: number) =>
      strike(hero([sword(), familiar], { proficiencies: { attacks: { simple } } }));
    expect(at(1)).toBe(7);
    expect(at(4)).toBe(9);
  });
});

describe('ranks changed by rules', () => {
  it('are seen by the rules that come after', () => {
    const actor = hero([
      ruled(
        'Training',
        { key: 'ActiveEffectLike', mode: 'upgrade', path: 'system.skills.arcana.rank', value: 2 },
        {
          key: 'FlatModifier',
          selector: 'ac',
          value: 5,
          predicate: ['skill:arcana:rank:2'],
        },
      ),
    ]);
    expect(derived(actor).skills.arcana).toMatchObject({ rank: 2, autoRank: 2 });
    expect(derived(actor).ac.totalModifier).toBe(derived(hero()).ac.totalModifier + 5);
  });

  it('do not go below an increase of the player', () => {
    const training = ruled('Training', {
      key: 'ActiveEffectLike',
      mode: 'upgrade',
      path: 'system.skills.arcana.rank',
      value: 1,
    });
    const actor = hero([training], { proficiencies: { skills: { arcana: 3 } } });
    expect(derived(actor).skills.arcana).toMatchObject({ rank: 3, autoRank: 1 });
  });

  it('may bring a lore of their own, which grows with the level', () => {
    const esoteric = ruled('Esoteric Lore', {
      key: 'ActiveEffectLike',
      mode: 'override',
      path: 'system.skills.esoteric-lore',
      value: {
        attribute: 'cha',
        label: '{item|name}',
        rank: 'match(when(gte(@actor.level, 15), 4), when(gte(@actor.level, 7), 3),when(gte(@actor.level, 3), 2),1)',
      },
    });
    const lore = (level: number) => derived(hero([esoteric], {}, level)).loreSkills[0]!;
    expect(lore(1)).toMatchObject({ slug: 'esoteric-lore', labelEn: 'Esoteric Lore', rank: 1 });
    expect(lore(1).itemId).toBeUndefined();
    expect(lore(7)).toMatchObject({ rank: 3, totalModifier: 7 + 6 + 2 });
    expect(lore(20).rank).toBe(4);
  });
});

describe('statistics', () => {
  it('has a DC for every class and archetype', () => {
    const fighter = createPf2eItem('class', 'Fighter', {
      slug: 'fighter',
      keyAbilityOptions: ['str'],
    });
    const dedication = feat('Alchemist Dedication', {
      subfeatures: { proficiencies: { alchemist: { rank: 1, attribute: 'int' } } },
    });
    const actor = preparePf2eActor(hero([fighter, dedication]));
    const { classDCs } = actor.system.derived as unknown as CharacterDerivedData;
    expect(
      classDCs.map(({ slug, rank, primary, report }) => [slug, rank, primary, report.dc]),
    ).toEqual([
      ['fighter', 1, true, 17],
      ['alchemist', 1, false, 16],
    ]);
    expect(getStatistic(actor, 'alchemist', 'en')).toMatchObject({ mod: 6 });
    expect(getStatistic(actor, 'class-dc', 'en')).toMatchObject({ mod: 7 });
  });

  it('lets the spells of an entry use the DC of a class', () => {
    const dedication = feat('Alchemist Dedication', {
      subfeatures: { proficiencies: { alchemist: { rank: 2, attribute: 'int' } } },
    });
    const spells = (proficiencySlug: string) =>
      createPf2eItem('spellcastingEntry', 'Spells', { attribute: 'cha', proficiencySlug });
    const dc = (slug: string) => {
      const { spellcasting, classDCs } = derived(hero([dedication, spells(slug)]));
      return [spellcasting[0]!.spellDC.totalModifier, classDCs[0]!.report.dc];
    };
    const [own, classDc] = dc('alchemist');
    expect(own).toBe(classDc);
    expect(dc('')[0]).toBeLessThan(classDc!);
  });

  it('finds a statistic made by a rule', () => {
    const deviant = ruled('Deviant', {
      key: 'SpecialStatistic',
      slug: 'deviant',
      label: 'Deviant Ability',
      extends: 'arcana',
      baseModifier: { mod: 1 },
    });
    const actor = preparePf2eActor(hero([deviant], { proficiencies: { skills: { arcana: 1 } } }));
    const arcana = (actor.system.derived as unknown as CharacterDerivedData).skills.arcana
      .totalModifier;
    expect(getStatistic(actor, 'deviant', 'en')?.mod).toBe(arcana + 1);
  });
});

describe('hit points', () => {
  const at = (actor: ActorDocument, level: number, value: number): ActorDocument => ({
    ...actor,
    system: {
      ...actor.system,
      details: { ...(actor.system.details as Raw), level },
      attributes: { ...(actor.system.attributes as Raw), hp: { value, temp: 0, flatBonus: 0 } },
    },
  });
  const value = (from: ActorDocument, to: ActorDocument): unknown =>
    resolveActorChange(from, to, preparePf2eActor)?.hp.value;

  it('move with the maximum when the level changes, and nobody dies of it', () => {
    const base = hero();
    const max = (level: number): number => derived(at(base, level, 1)).maxHp;
    const step = max(4) - max(3);
    expect(value(at(base, 3, 20), at(base, 4, 20))).toBe(20 + step);
    expect(value(at(base, 4, 3), at(base, 3, 3))).toBe(1);
    // A change of hit points alone is left as it is
    expect(value(at(base, 3, 20), at(base, 3, 5)) ?? 5).toBe(5);
  });
});
