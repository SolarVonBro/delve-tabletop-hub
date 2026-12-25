import {
  createDocument,
  s,
  type ActorDocument,
  type Infer,
  type ItemDocument,
} from '@delve/shared';
import type { ActorTypeDefinition } from '@delve/sdk';
import {
  ATTRIBUTE_ABBREVIATIONS,
  EXPLORATION_ACTIVITIES,
  PROFICIENCY_RANK_VALUES,
  SAVE_TYPES,
  SKILL_SLUGS,
  type ProficiencyRank,
  type SkillSlug,
} from '../constants/index.js';
import {
  Pf2eActorTraitsSchema,
  Pf2eAttributesMapSchema,
  Pf2eCoinsSchema,
  Pf2eCustomModifierSchema,
  Pf2eIwrBlockSchema,
  Pf2eProficiencyRankSchema,
  Pf2eRulesArraySchema,
  Pf2eSenseEntrySchema,
  Pf2eSpeedsSchema,
} from './common.js';

/**
 * All 7 Pathfinder 2e Remaster Actor Types (100% parity with docs/PF2E_SYSTEM_SPEC.md §1).
 */
export const PF2E_ACTOR_TYPES = [
  'character',
  'npc',
  'hazard',
  'loot',
  'vehicle',
  'familiar',
  'party',
] as const;
export type Pf2eActorType = (typeof PF2E_ACTOR_TYPES)[number];

function createDefaultSkillRanks(): Record<SkillSlug, ProficiencyRank> {
  const out = {} as Record<SkillSlug, ProficiencyRank>;
  for (const slug of SKILL_SLUGS) out[slug] = 0;
  return out;
}

const CharacterSkillsSchema = s
  .object({
    acrobatics: Pf2eProficiencyRankSchema,
    arcana: Pf2eProficiencyRankSchema,
    athletics: Pf2eProficiencyRankSchema,
    crafting: Pf2eProficiencyRankSchema,
    deception: Pf2eProficiencyRankSchema,
    diplomacy: Pf2eProficiencyRankSchema,
    intimidation: Pf2eProficiencyRankSchema,
    medicine: Pf2eProficiencyRankSchema,
    nature: Pf2eProficiencyRankSchema,
    occultism: Pf2eProficiencyRankSchema,
    performance: Pf2eProficiencyRankSchema,
    religion: Pf2eProficiencyRankSchema,
    society: Pf2eProficiencyRankSchema,
    stealth: Pf2eProficiencyRankSchema,
    survival: Pf2eProficiencyRankSchema,
    thievery: Pf2eProficiencyRankSchema,
  })
  .default(createDefaultSkillRanks);

// 1. character (PC levels 1..20)
export const CharacterSystemSchema = s.object(
  {
    details: s
      .object({
        level: s.number({ int: true, min: 1, max: 20 }).default(1),
        xp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(0),
            max: s.number({ int: true, min: 1 }).default(1000),
          })
          .default(() => ({ value: 0, max: 1000 })),
        keyAttribute: s.enum(ATTRIBUTE_ABBREVIATIONS).default('str'),
        ancestryHp: s.number({ int: true, min: 0 }).default(8),
        classHp: s.number({ int: true, min: 0 }).default(8),
        languages: s.array(s.string()).default(() => ['common']),
        biography: s.string().default(''),
        deity: s.string().default(''),
        age: s.string().default(''),
        height: s.string().default(''),
        weight: s.string().default(''),
        gender: s.string().default(''),
        ethnicity: s.string().default(''),
        nationality: s.string().default(''),
        edicts: s.string().default(''),
        anathema: s.string().default(''),
        appearance: s.string().default(''),
        campaignNotes: s.string().default(''),
        allies: s.string().default(''),
        enemies: s.string().default(''),
        organizations: s.string().default(''),
        alliance: s.enum(['party', 'opposition'] as const).nullable().default('party'),
      })
      .default(() => ({
        level: 1,
        xp: { value: 0, max: 1000 },
        keyAttribute: 'str' as const,
        ancestryHp: 8,
        classHp: 8,
        languages: ['common'],
        biography: '',
        deity: '',
        age: '',
        height: '',
        weight: '',
        gender: '',
        ethnicity: '',
        nationality: '',
        edicts: '',
        anathema: '',
        appearance: '',
        campaignNotes: '',
        allies: '',
        enemies: '',
        organizations: '',
        alliance: 'party' as const,
      })),
    abilities: Pf2eAttributesMapSchema,
    traits: Pf2eActorTraitsSchema,
    attributes: s
      .object({
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(16),
            temp: s.number({ int: true, min: 0 }).default(0),
            /** Item that gave the temporary hit points. */
            tempSource: s.string().nullable().optional(),
            flatBonus: s.number({ int: true }).default(0),
            /** Vitality harms it and void heals it: the undead, dhampirs. */
            negativeHealing: s.boolean().default(false),
          })
          .default(() => ({ value: 16, temp: 0, flatBonus: 0, negativeHealing: false })),
        hardness: s.number({ int: true, min: 0 }).default(0),
        sp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(0),
            max: s.number({ int: true, min: 0 }).default(0),
          })
          .default(() => ({ value: 0, max: 0 })),
        heroPoints: s
          .object({
            value: s.number({ int: true, min: 0, max: 3 }).default(1),
            max: s.number({ int: true, min: 1, max: 3 }).default(3),
          })
          .default(() => ({ value: 1, max: 3 })),
        /** Take the place of Hero Points for a character with a mythic calling. */
        mythicPoints: s
          .object({
            value: s.number({ int: true, min: 0, max: 3 }).default(0),
            max: s.number({ int: true, min: 0, max: 3 }).default(0),
          })
          .default(() => ({ value: 0, max: 0 })),
        focusPoints: s
          .object({
            value: s.number({ int: true, min: 0, max: 3 }).default(0),
            max: s.number({ int: true, min: 0, max: 3 }).default(0),
          })
          .default(() => ({ value: 0, max: 0 })),
        speed: Pf2eSpeedsSchema,
        initiativeStatistic: s.string().default('perception'),
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        hp: { value: 16, temp: 0, flatBonus: 0, negativeHealing: false },
        hardness: 0,
        sp: { value: 0, max: 0 },
        heroPoints: { value: 1, max: 3 },
        mythicPoints: { value: 0, max: 0 },
        focusPoints: { value: 0, max: 0 },
        speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        initiativeStatistic: 'perception',
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    proficiencies: s
      .object({
        perception: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        classDC: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        saves: s
          .object({
            fortitude: s.enum(PROFICIENCY_RANK_VALUES).default(1),
            reflex: s.enum(PROFICIENCY_RANK_VALUES).default(1),
            will: s.enum(PROFICIENCY_RANK_VALUES).default(1),
          })
          .default(() => ({ fortitude: 1 as const, reflex: 1 as const, will: 1 as const })),
        attacks: s
          .object({
            unarmed: s.enum(PROFICIENCY_RANK_VALUES).default(1),
            simple: s.enum(PROFICIENCY_RANK_VALUES).default(1),
            martial: s.enum(PROFICIENCY_RANK_VALUES).default(1),
            advanced: s.enum(PROFICIENCY_RANK_VALUES).default(0),
          })
          .default(() => ({
            unarmed: 1 as const,
            simple: 1 as const,
            martial: 1 as const,
            advanced: 0 as const,
          })),
        defenses: s
          .object({
            unarmored: s.enum(PROFICIENCY_RANK_VALUES).default(1),
            light: s.enum(PROFICIENCY_RANK_VALUES).default(1),
            medium: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            heavy: s.enum(PROFICIENCY_RANK_VALUES).default(0),
          })
          .default(() => ({
            unarmored: 1 as const,
            light: 1 as const,
            medium: 0 as const,
            heavy: 0 as const,
          })),
        skills: CharacterSkillsSchema,
        custom: s
          .array(
            s.object({
              id: s.string({ nonEmpty: true }),
              label: s.string({ nonEmpty: true }),
              category: s.enum(['weapon', 'armor', 'other'] as const).default('weapon'),
              rank: Pf2eProficiencyRankSchema,
            }),
          )
          .default(() => []),
      })
      .default(() => ({
        perception: 1 as const,
        classDC: 1 as const,
        saves: { fortitude: 1 as const, reflex: 1 as const, will: 1 as const },
        attacks: {
          unarmed: 1 as const,
          simple: 1 as const,
          martial: 1 as const,
          advanced: 0 as const,
        },
        defenses: {
          unarmored: 1 as const,
          light: 1 as const,
          medium: 0 as const,
          heavy: 0 as const,
        },
        skills: createDefaultSkillRanks(),
        custom: [],
      })),
    build: s
      .object({
        attributeBoosts: s
          .object({
            ancestry: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            ancestryFlaws: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            background: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            class: s.enum(ATTRIBUTE_ABBREVIATIONS).nullable().default(null),
            free1: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            level5: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            level10: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            level15: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            level20: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            voluntaryFlaws: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
            voluntaryBoost: s.enum(ATTRIBUTE_ABBREVIATIONS).nullable().default(null),
            manualMode: s.boolean().default(false),
          })
          .default(() => ({
            ancestry: [],
            ancestryFlaws: [],
            background: [],
            class: null,
            free1: [],
            level5: [],
            level10: [],
            level15: [],
            level20: [],
            voluntaryFlaws: [],
            voluntaryBoost: null,
            manualMode: false,
          })),
      })
      .default(() => ({
        attributeBoosts: {
          ancestry: [],
          ancestryFlaws: [],
          background: [],
          class: null,
          free1: [],
          level5: [],
          level10: [],
          level15: [],
          level20: [],
          voluntaryFlaws: [],
          voluntaryBoost: null,
          manualMode: false,
        },
      })),
    crafting: s
      .object({
        formulas: s
          .array(
            s.object({
              id: s.string({ nonEmpty: true }),
              name: s.string({ nonEmpty: true }),
              level: s.number({ int: true, min: 0, max: 30 }).default(1),
              priceCp: s.number({ int: true, min: 0 }).default(0),
              slug: s.string().default(''),
              img: s.string().default(''),
            }),
          )
          .default(() => []),
        versatileVials: s
          .object({
            value: s.number({ int: true, min: 0 }).default(0),
            max: s.number({ int: true, min: 0 }).default(0),
          })
          .default(() => ({ value: 0, max: 0 })),
        dailyInfusions: s
          .object({
            value: s.number({ int: true, min: 0 }).default(0),
            max: s.number({ int: true, min: 0 }).default(0),
          })
          .default(() => ({ value: 0, max: 0 })),
      })
      .default(() => ({
        formulas: [],
        versatileVials: { value: 0, max: 0 },
        dailyInfusions: { value: 0, max: 0 },
      })),
    weaponModes: s
      .record(
        s.object({
          twoHand: s.boolean().default(false),
          versatile: s.string().nullable().default(null),
          modular: s.string().nullable().default(null),
          doubleBarrel: s.boolean().optional(),
          thrown: s.boolean().default(false),
          ammo: s.number({ int: true, min: 0 }).nullable().default(null),
          loaded: s.boolean().default(true),
        }),
      )
      .default(() => ({})),
    senses: s.array(Pf2eSenseEntrySchema).default(() => []),
    coins: Pf2eCoinsSchema,
    exploration: s
      .array(s.union([s.enum(EXPLORATION_ACTIVITIES), s.string({ nonEmpty: true })]))
      .default(() => []),
    conditions: s
      .record(s.union([s.number({ int: true, min: 0 }), s.boolean()]))
      .default(() => ({})),
    rollOptionToggles: s.record(s.boolean()).default(() => ({})),
    customModifiers: s.array(Pf2eCustomModifierSchema).default(() => []),
    rules: Pf2eRulesArraySchema,
  },
  { passthrough: true },
);
export type CharacterSystemData = Infer<typeof CharacterSystemSchema>;

// 2. npc (Creatures & NPCs, levels -1..25+, Weak/Elite templates)
export const NpcSystemSchema = s.object(
  {
    details: s
      .object({
        level: s.number({ int: true, min: -1, max: 30 }).default(1),
        adjustment: s.enum(['normal', 'weak', 'elite'] as const).default('normal'),
        blurb: s.string().default(''),
        publicNotes: s.string().default(''),
        languages: s.array(s.string()).default(() => ['common']),
        source: s.string().default(''),
        recallKnowledgeSkills: s.array(s.string()).default(() => []),
        alliance: s.enum(['party', 'opposition'] as const).nullable().default('opposition'),
      })
      .default(() => ({
        level: 1,
        adjustment: 'normal' as const,
        blurb: '',
        publicNotes: '',
        languages: ['common'],
        source: '',
        recallKnowledgeSkills: [],
        alliance: 'opposition' as const,
      })),
    abilities: Pf2eAttributesMapSchema,
    traits: Pf2eActorTraitsSchema,
    attributes: s
      .object({
        ac: s.number({ int: true, min: 1 }).default(15),
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(20),
            max: s.number({ int: true, min: 1 }).default(20),
            temp: s.number({ int: true, min: 0 }).default(0),
            /** Item that gave the temporary hit points. */
            tempSource: s.string().nullable().optional(),
            details: s.string().default(''),
            /** Vitality harms it and void heals it: the undead, dhampirs. */
            negativeHealing: s.boolean().default(false),
          })
          .default(() => ({ value: 20, max: 20, temp: 0, details: '', negativeHealing: false })),
        hardness: s.number({ int: true, min: 0 }).default(0),
        perception: s.number({ int: true }).default(5),
        /** What initiative is rolled with; Perception unless said otherwise. */
        initiativeStatistic: s.string().optional(),
        saves: s
          .object({
            fortitude: s.number({ int: true }).default(5),
            reflex: s.number({ int: true }).default(5),
            will: s.number({ int: true }).default(5),
            details: s.string().default(''),
          })
          .default(() => ({ fortitude: 5, reflex: 5, will: 5, details: '' })),
        speed: Pf2eSpeedsSchema,
        spellDC: s.number({ int: true }).nullable().default(null),
        spellAttack: s.number({ int: true }).nullable().default(null),
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        ac: 15,
        hp: { value: 20, max: 20, temp: 0, details: '', negativeHealing: false },
        hardness: 0,
        perception: 5,
        saves: { fortitude: 5, reflex: 5, will: 5, details: '' },
        speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        spellDC: null,
        spellAttack: null,
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    skills: s.record(s.number({ int: true })).default(() => ({})),
    senses: s.array(Pf2eSenseEntrySchema).default(() => []),
    coins: Pf2eCoinsSchema,
    conditions: s
      .record(s.union([s.number({ int: true, min: 0 }), s.boolean()]))
      .default(() => ({})),
    rollOptionToggles: s.record(s.boolean()).default(() => ({})),
    customModifiers: s.array(Pf2eCustomModifierSchema).default(() => []),
    rules: Pf2eRulesArraySchema,
  },
  { passthrough: true },
);
export type NpcSystemData = Infer<typeof NpcSystemSchema>;

// 3. hazard (Simple & Complex traps, haunts, environmental hazards)
export const HazardSystemSchema = s.object(
  {
    details: s
      .object({
        level: s.number({ int: true, min: -1, max: 30 }).default(1),
        isComplex: s.boolean().default(false),
        disable: s.string().default(''),
        disableChecks: s
          .array(
            s.object({
              skill: s.string({ nonEmpty: true }),
              dc: s.number({ int: true, min: 1 }),
              minRank: s.enum(PROFICIENCY_RANK_VALUES).default(1),
              notes: s.string().default(''),
            }),
          )
          .default(() => []),
        routine: s.string().default(''),
        reset: s.string().default(''),
        description: s.string().default(''),
        regionId: s.string().nullable().default(null),
      })
      .default(() => ({
        level: 1,
        isComplex: false,
        disable: '',
        disableChecks: [],
        routine: '',
        reset: '',
        description: '',
        regionId: null,
      })),
    traits: Pf2eActorTraitsSchema,
    attributes: s
      .object({
        stealth: s
          .object({
            value: s.number({ int: true }).default(5),
            dc: s.number({ int: true, min: 1 }).default(15),
            minRank: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            details: s.string().default(''),
          })
          .default(() => ({ value: 5, dc: 15, minRank: 0 as const, details: '' })),
        ac: s.number({ int: true, min: 0 }).default(15),
        hardness: s.number({ int: true, min: 0 }).default(5),
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(20),
            max: s.number({ int: true, min: 0 }).default(20),
            brokenThreshold: s.number({ int: true, min: 0 }).nullable().default(null),
          })
          .default(() => ({ value: 20, max: 20, brokenThreshold: null })),
        saves: s
          .object({
            fortitude: s.number({ int: true }).nullable().default(5),
            reflex: s.number({ int: true }).nullable().default(5),
            will: s.number({ int: true }).nullable().default(null),
          })
          .default(() => ({ fortitude: 5, reflex: 5, will: null })),
        emitsSound: s.enum(['encounter', 'always', 'never'] as const).default('encounter'),
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        stealth: { value: 5, dc: 15, minRank: 0 as const, details: '' },
        ac: 15,
        hardness: 5,
        hp: { value: 20, max: 20, brokenThreshold: null },
        saves: { fortitude: 5, reflex: 5, will: null },
        emitsSound: 'encounter' as const,
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    rules: Pf2eRulesArraySchema,
  },
  { passthrough: true },
);
export type HazardSystemData = Infer<typeof HazardSystemSchema>;

// 4. loot (Chest/Loot pile AND Merchant shop)
export const LootSystemSchema = s.object(
  {
    lootSheetType: s.enum(['Loot', 'Merchant'] as const).default('Loot'),
    hiddenWhenEmpty: s.boolean().default(false),
    description: s.string().default(''),
    coins: Pf2eCoinsSchema,
    merchant: s
      .object({
        /** Price multiplier when players buy from merchant (1.0 = list price, 1.1 = +10% markup). */
        buyMultiplier: s.number({ min: 0 }).default(1),
        /** Price multiplier when players sell to merchant (PF2e default = 0.5, i.e. 50%). */
        sellMultiplier: s.number({ min: 0 }).default(0.5),
        unlimitedStock: s.boolean().default(false),
        infiniteFunds: s.boolean().default(false),
      })
      .default(() => ({
        buyMultiplier: 1,
        sellMultiplier: 0.5,
        unlimitedStock: false,
        infiniteFunds: false,
      })),
  },
  { passthrough: true },
);
export type LootSystemData = Infer<typeof LootSystemSchema>;

// 5. vehicle (Ships, wagons, siege engines, airships)
export const VehicleSystemSchema = s.object(
  {
    details: s
      .object({
        level: s.number({ int: true, min: 0, max: 30 }).default(1),
        crew: s.string().default('1 pilot'),
        crewCount: s.number({ int: true, min: 0 }).default(1),
        passengers: s.number({ int: true, min: 0 }).default(2),
        crewActorIds: s.array(s.string()).default(() => []),
        passengerActorIds: s.array(s.string()).default(() => []),
        pilotingCheck: s.string().default('Driving Lore'),
        pilotingDC: s.number({ int: true, min: 1 }).default(15),
        space: s
          .object({
            long: s.number({ min: 0 }).default(10),
            wide: s.number({ min: 0 }).default(5),
            high: s.number({ min: 0 }).default(5),
          })
          .default(() => ({ long: 10, wide: 5, high: 5 })),
        speed: s.string().default('25 ft'),
        speeds: Pf2eSpeedsSchema,
        collisionDC: s.number({ int: true, min: 1 }).default(15),
        collisionDamage: s.string().default('2d6'),
        price: Pf2eCoinsSchema,
        description: s.string().default(''),
      })
      .default(() => ({
        level: 1,
        crew: '1 pilot',
        crewCount: 1,
        passengers: 2,
        crewActorIds: [],
        passengerActorIds: [],
        pilotingCheck: 'Driving Lore',
        pilotingDC: 15,
        space: { long: 10, wide: 5, high: 5 },
        speed: '25 ft',
        speeds: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        collisionDC: 15,
        collisionDamage: '2d6',
        price: { pp: 0, gp: 0, sp: 0, cp: 0 },
        description: '',
      })),
    traits: Pf2eActorTraitsSchema,
    attributes: s
      .object({
        ac: s.number({ int: true, min: 1 }).default(12),
        fortitude: s.number({ int: true }).default(6),
        hardness: s.number({ int: true, min: 0 }).default(5),
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(30),
            max: s.number({ int: true, min: 1 }).default(30),
            brokenThreshold: s.number({ int: true, min: 0 }).nullable().default(null),
          })
          .default(() => ({ value: 30, max: 30, brokenThreshold: null })),
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        ac: 12,
        fortitude: 6,
        hardness: 5,
        hp: { value: 30, max: 30, brokenThreshold: null },
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    rules: Pf2eRulesArraySchema,
  },
  { passthrough: true },
);
export type VehicleSystemData = Infer<typeof VehicleSystemSchema>;

// 6. familiar (Bound to a master character, auto-inherits level/AC/saves/modifiers)
export const FamiliarSystemSchema = s.object(
  {
    master: s
      .object({
        id: s.string().nullable().default(null),
        ability: s.enum(ATTRIBUTE_ABBREVIATIONS).default('int'),
      })
      .default(() => ({ id: null, ability: 'int' as const })),
    details: s
      .object({
        creatureType: s.string().default('animal'),
        abilityCount: s.number({ int: true, min: 0, max: 12 }).default(2),
        specificFamiliarSlug: s.string().nullable().default(null),
        abilities: s.array(s.string()).default(() => []),
        description: s.string().default(''),
      })
      .default(() => ({
        creatureType: 'animal',
        abilityCount: 2,
        specificFamiliarSlug: null,
        abilities: [],
        description: '',
      })),
    traits: s
      .object({
        value: s.array(s.string()).default(() => ['minion']),
        rarity: s.enum(['common', 'uncommon', 'rare', 'unique'] as const).default('common'),
        size: s.enum(['tiny', 'sm', 'med', 'lg', 'huge', 'grg'] as const).default('tiny'),
      })
      .default(() => ({ value: ['minion'], rarity: 'common' as const, size: 'tiny' as const })),
    attributes: s
      .object({
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(5),
            temp: s.number({ int: true, min: 0 }).default(0),
            /** Item that gave the temporary hit points. */
            tempSource: s.string().nullable().optional(),
          })
          .default(() => ({ value: 5, temp: 0 })),
        speed: Pf2eSpeedsSchema,
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        hp: { value: 5, temp: 0 },
        speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    senses: s.array(Pf2eSenseEntrySchema).default(() => []),
    conditions: s
      .record(s.union([s.number({ int: true, min: 0 }), s.boolean()]))
      .default(() => ({})),
    rules: Pf2eRulesArraySchema,
  },
  { passthrough: true },
);
export type FamiliarSystemData = Infer<typeof FamiliarSystemSchema>;

// 7. party (Party overview, shared stash, XP/treasure distribution, scene transfer, Rest)
export const PartySystemSchema = s.object(
  {
    details: s
      .object({
        description: s.string().default(''),
        campaignName: s.string().default(''),
        memberIds: s.array(s.string()).default(() => []),
        active: s.boolean().default(true),
      })
      .default(() => ({
        description: '',
        campaignName: '',
        memberIds: [],
        active: true,
      })),
    coins: Pf2eCoinsSchema,
  },
  { passthrough: true },
);
export type PartySystemData = Infer<typeof PartySystemSchema>;

export const PF2E_ACTOR_SCHEMAS = {
  character: CharacterSystemSchema,
  npc: NpcSystemSchema,
  hazard: HazardSystemSchema,
  loot: LootSystemSchema,
  vehicle: VehicleSystemSchema,
  familiar: FamiliarSystemSchema,
  party: PartySystemSchema,
} as const;

export interface Pf2eActorSystemMap {
  character: CharacterSystemData;
  npc: NpcSystemData;
  hazard: HazardSystemData;
  loot: LootSystemData;
  vehicle: VehicleSystemData;
  familiar: FamiliarSystemData;
  party: PartySystemData;
}

export const ACTOR_LABELS: Record<Pf2eActorType, { ru: string; en: string }> = {
  character: { ru: 'Персонаж', en: 'Character' },
  npc: { ru: 'Существо / NPC', en: 'Creature / NPC' },
  hazard: { ru: 'Опасность / Ловушка', en: 'Hazard' },
  loot: { ru: 'Сундук / Торговец', en: 'Loot / Merchant' },
  vehicle: { ru: 'Транспорт', en: 'Vehicle' },
  familiar: { ru: 'Фамильяр', en: 'Familiar' },
  party: { ru: 'Партия', en: 'Party' },
};

export const PF2E_ACTOR_DEFINITIONS: readonly ActorTypeDefinition[] = PF2E_ACTOR_TYPES.map(
  (type) => {
    const schema = PF2E_ACTOR_SCHEMAS[type];
    return {
      type,
      label: ACTOR_LABELS[type].ru,
      labelEn: ACTOR_LABELS[type].en,
      schema,
      defaults: () => schema.parse({}) as Record<string, unknown>,
    };
  },
);

// Helper to ensure SAVE_TYPES stays cleanly imported/aligned if needed
export const PF2E_SAVE_KEYS = SAVE_TYPES;

type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends Record<string, unknown>
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

/**
 * Strongly-typed factory creating a validated `@delve/shared` `ActorDocument` for any of the 7 PF2e actor types.
 */
export function createPf2eActor<T extends Pf2eActorType>(
  type: T,
  name: string,
  systemOverrides?: DeepPartial<Pf2eActorSystemMap[T]>,
  items: ItemDocument[] = [],
  docOverrides: { id?: string; img?: string; gmNotes?: string } = {},
): ActorDocument {
  const schema = PF2E_ACTOR_SCHEMAS[type];
  const system = schema.parse(systemOverrides ?? {}) as Record<string, unknown>;

  const sizeRaw = ((system.traits as { size?: string } | undefined)?.size ?? 'med') as string;
  const dim =
    type === 'familiar'
      ? 0.5
      : type === 'vehicle'
        ? 2
        : sizeRaw === 'tiny'
          ? 0.5
          : sizeRaw === 'lg'
            ? 2
            : sizeRaw === 'huge'
              ? 3
              : sizeRaw === 'grg'
                ? 4
                : 1;
  const scale = sizeRaw === 'sm' ? 0.8 : 1;
  const linkableSize =
    type === 'character' || type === 'npc' || type === 'familiar' || type === 'vehicle';

  return createDocument(
    'Actor',
    {
      name,
      type,
      img: docOverrides.img ?? '',
      gmNotes: docOverrides.gmNotes ?? '',
      system,
      items,
      prototypeToken: {
        name,
        actorLink:
          type === 'character' || type === 'familiar' || type === 'party' || type === 'loot',
        width: dim,
        height: dim,
        depth: dim,
        texture: { scaleX: scale, scaleY: scale },
        sight: {
          enabled: type === 'character' || type === 'familiar' || type === 'party',
          range: type === 'party' ? 1 : 0,
        },
        disposition:
          type === 'character' || type === 'familiar' || type === 'party'
            ? 'friendly'
            : type === 'npc' || type === 'hazard'
              ? 'hostile'
              : 'neutral',
        flags: {
          pf2e: {
            linkToActorSize: linkableSize,
            autoscale: linkableSize,
          },
        },
      },
    },
    docOverrides.id ? { id: docOverrides.id } : undefined,
  );
}
