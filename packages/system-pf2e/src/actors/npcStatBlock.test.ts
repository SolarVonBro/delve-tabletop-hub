import { describe, expect, it } from 'vitest';
import type { ActorDocument } from '@delve/shared';
import { initiativeStatistics } from '../checks/initiative.js';
import { getStatistic } from '../hud/stats.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { statBlockTextRu, translateStatBlock } from '../compendium/statBlockTexts.js';
import {
  creatureKnowledge,
  preparePf2eActor,
  withNpcAdjustment,
  type NpcDerivedData,
} from './index.js';

const npc = (system: Record<string, unknown>, items: ActorDocument['items'] = []): ActorDocument =>
  createPf2eActor('npc', 'Creature', system, items);
const derivedOf = (actor: ActorDocument): NpcDerivedData =>
  preparePf2eActor(actor).system.derived as NpcDerivedData;
const traits = (...value: string[]) => ({ value, rarity: 'common', size: 'med' });

describe('What the traits of a creature do by themselves', () => {
  it('heals the undead with void and leaves the living alone', () => {
    const undead = derivedOf(npc({ traits: traits('undead') }));
    expect(undead.negativeHealing).toBe(true);
    expect(undead.rollOptions).toContain('self:negative-healing');
    expect(derivedOf(npc({ traits: traits('human') })).negativeHealing).toBe(false);
  });

  it('gives constructs, the mindless and swarms their immunities with the trait as the source', () => {
    const golem = derivedOf(
      npc({
        traits: traits('construct', 'mindless'),
        attributes: { iwr: { immunities: [{ type: 'bleed' }], weaknesses: [], resistances: [] } },
        conditions: { sickened: 2, prone: true },
      }),
    );
    const sources = golem.iwr.immunities.map((it) => [
      it.type,
      (it as { source?: string }).source ?? '',
    ]);
    expect(sources).toHaveLength(16);
    expect(sources).toContainEqual(['bleed', '']);
    expect(sources).toContainEqual(['mental', 'trait:mindless']);
    expect(sources).toContainEqual(['poison', 'trait:construct']);
    // The condition it is immune to does nothing: its Fortitude is as written
    expect(golem.saves.fortitude.totalModifier).toBe(5);

    const swarm = derivedOf(npc({ traits: traits('swarm') }));
    expect(swarm.iwr.immunities.map((it) => it.type)).toEqual(['grabbed', 'prone', 'restrained']);
    expect(derivedOf(npc({ traits: traits('construct', 'eidolon') })).iwr.immunities).toEqual([]);
  });
});

describe('Elite and Weak adjustments', () => {
  const hpOf = (system: Record<string, unknown>): number =>
    (system.attributes as { hp: { value: number } }).hp.value;
  const at = (level: number, value: number) =>
    npc({ details: { level }, attributes: { hp: { value, max: 20 } } }).system;

  it('moves the hit points together with the maximum and back', () => {
    const elite = withNpcAdjustment(at(1, 14), 'elite');
    expect(hpOf(elite)).toBe(24);
    expect(hpOf(withNpcAdjustment(elite, 'weak'))).toBe(4);
    expect(hpOf(withNpcAdjustment(elite, 'normal'))).toBe(14);
    expect(hpOf(withNpcAdjustment(at(1, 4), 'weak'))).toBe(0);
  });

  it('takes no hit points from a weak creature of level 0 and lower', () => {
    const weak = npc({ ...withNpcAdjustment(at(0, 20), 'weak') });
    expect(hpOf(weak.system)).toBe(20);
    expect(derivedOf(weak).maxHp).toBe(20);
  });
});

describe('Recall Knowledge', () => {
  it('moves along the difficulty scale for a lore instead of taking a number off', () => {
    const { skills, standard, lore } = creatureKnowledge(10, 'rare', ['undead', 'beast', 'fire']);
    expect(skills).toEqual(['religion', 'arcana', 'nature']);
    expect(standard).toEqual({
      dc: 32,
      start: 'very-hard',
      attempts: [32, 37, null, null, null, null],
    });
    expect(lore.map((it) => it.dc)).toEqual([29, 27]);
    expect(creatureKnowledge(10, 'unique', []).lore.map((it) => it.dc)).toEqual([32, 29]);
    expect(creatureKnowledge(10, 'common', []).lore[1]).toEqual({
      dc: 22,
      start: 'very-easy',
      attempts: [22, 25, 27, 29, 32, 37],
    });
  });

  it('names no skill for a creature without a fitting trait', () => {
    expect(creatureKnowledge(1, 'common', ['giant']).skills).toEqual([]);
  });
});

describe('Skills of a stat block', () => {
  const swimmer = (extra: Record<string, unknown> = {}) =>
    npc(
      {
        details: { level: 3, ...extra },
        abilities: { str: 4, dex: 2 },
        skills: {
          athletics: {
            base: 10,
            note: 'Climb only',
            special: [
              { label: 'to Swim', base: 14, predicate: ['action:swim'] },
              { label: 'in mud', base: 12 },
            ],
          },
          stealth: { base: null },
        },
      },
      [
        createPf2eItem('lore', 'Bridge Lore', { mod: 7 }),
        createPf2eItem('lore', 'Bridge Lore', { mod: 5 }),
      ],
    );

  it('keeps notes, special cases and lores with their names', () => {
    const { skills, skillInfo } = derivedOf(swimmer());
    expect(Object.keys(skills)).toEqual(['athletics', 'stealth', 'bridge-lore']);
    expect(skillInfo.athletics).toMatchObject({
      note: 'Climb only',
      special: [
        { label: 'to Swim', modifier: 14 },
        { label: 'in mud', modifier: 12 },
      ],
    });
    expect(skills['bridge-lore']?.totalModifier).toBe(7);
    expect(skillInfo['bridge-lore']?.labelEn).toBe('Bridge Lore');
    // Without a number of its own the creature uses the attribute
    expect(skills.stealth?.totalModifier).toBe(2);
  });

  it('lets the creature roll initiative with a lore', () => {
    const { options } = initiativeStatistics(swimmer(), 'en')!;
    expect(options).toContainEqual({ value: 'bridge-lore', label: 'Bridge Lore' });
  });

  it('adds what changes the skill to its special cases too', () => {
    const { skills, skillInfo } = derivedOf(swimmer({ adjustment: 'elite' }));
    expect(skills.athletics?.totalModifier).toBe(12);
    expect(skillInfo.athletics?.special.map((it) => it.modifier)).toEqual([16, 14]);
  });

  it('counts a special case only when its predicate holds', () => {
    const swimming = preparePf2eActor(swimmer(), { extraRollOptions: ['action:swim'] });
    const { skills, skillInfo } = swimming.system.derived as NpcDerivedData;
    expect(skills.athletics?.totalModifier).toBe(14);
    expect(skillInfo.athletics?.special[0]?.modifier).toBe(14);
  });

  it('lets conditions worsen skills that the stat block does not name', () => {
    const actor = npc({ abilities: { dex: 3 }, conditions: { clumsy: 1 } });
    expect(getStatistic(preparePf2eActor(actor), 'thievery', 'en')?.mod).toBe(2);
  });
});

describe('Attacks of a stat block', () => {
  it('takes a thrown weapon for a ranged attack with its increment', () => {
    const spear = (...value: string[]) =>
      createPf2eItem('melee', 'Spear', { traits: { value, rarity: 'common' } });
    const { strikes } = derivedOf(npc({}, [spear('magical'), spear('thrown-20')]));
    expect(strikes.map((it) => [it.weaponType, it.rangeIncrement])).toEqual([
      ['melee', null],
      ['ranged', 20],
    ]);
  });
});

describe('Notes of stat blocks in Russian', () => {
  it('translates what it knows and leaves the rest as it was', () => {
    expect(statBlockTextRu('telepathy 100 feet, Truespeech')).toBe(
      'телепатия 100 фт, истинная речь',
    );
    expect(statBlockTextRu('+1 status to all saves vs. magic')).toBe(
      '+1 состояния ко всем спасброскам против магии',
    );
    expect(statBlockTextRu('regeneration 20 (deactivated by acid or fire)')).toBe(
      'регенерация 20 (прекращается кислотой или огнём)',
    );
    expect(statBlockTextRu('Kimchi Jar Shell, void healing')).toBe(
      'Kimchi Jar Shell, лечение пустотой',
    );
  });

  it('leaves the record it translates as it was', () => {
    const record = { attributes: { hp: { details: 'regeneration 20' }, saves: { details: '' } } };
    const system: Record<string, unknown> = { ...record };
    translateStatBlock(system);
    expect(system.attributes).toMatchObject({ hp: { details: 'регенерация 20' } });
    expect(record.attributes.hp.details).toBe('regeneration 20');
  });
});
