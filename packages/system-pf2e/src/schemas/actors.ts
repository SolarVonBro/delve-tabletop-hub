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

const text = () => s.string().default('');

/** Sections of a biography that its owner may open to the others. */
export const BIOGRAPHY_SECTIONS = ['appearance', 'backstory', 'personality', 'campaign'] as const;
export type BiographySection = (typeof BIOGRAPHY_SECTIONS)[number];

const BiographyVisibilitySchema = s
  .object({
    appearance: s.boolean().default(false),
    backstory: s.boolean().default(false),
    personality: s.boolean().default(false),
    campaign: s.boolean().default(false),
  })
  .default(() => ({ appearance: false, backstory: false, personality: false, campaign: false }));

const BiographyObjectSchema = s.object({
  appearance: text(),
  backstory: text(),
  birthPlace: text(),
  attitude: text(),
  beliefs: text(),
  edicts: s.array(s.string()).default(() => []),
  anathema: s.array(s.string()).default(() => []),
  likes: text(),
  dislikes: text(),
  catchphrases: text(),
  campaignNotes: text(),
  allies: text(),
  enemies: text(),
  organizations: text(),
  visibility: BiographyVisibilitySchema,
});
export type CharacterBiography = Infer<typeof BiographyObjectSchema>;

/** A biography that is only a text, as an importer may bring it, is the backstory. */
const BiographySchema = s
  .union([BiographyObjectSchema, s.string()])
  .default(() => BiographyObjectSchema.parse({}))
  .transform((value): CharacterBiography =>
    typeof value === 'string' ? BiographyObjectSchema.parse({ backstory: value }) : value,
  );

export const PFS_FACTIONS = ['EA', 'GA', 'HH', 'RO', 'VS', 'VW'] as const;
export type PfsFaction = (typeof PFS_FACTIONS)[number];

const reputation = () => s.number({ int: true }).nullable().default(null);
/** Pathfinder Society (`system.pfs` of `foundryvtt/pf2e`). */
const PathfinderSocietySchema = s.object({
  playerNumber: s.number({ int: true, min: 0, max: 99999999 }).nullable().default(null),
  characterNumber: s.number({ int: true, min: 0, max: 9999 }).nullable().default(null),
  levelBump: s.boolean().default(false),
  currentFaction: s.enum(PFS_FACTIONS).nullable().default(null),
  reputation: s
    .object({
      EA: reputation(),
      GA: reputation(),
      HH: reputation(),
      RO: reputation(),
      VS: reputation(),
      VW: reputation(),
    })
    .default(() => ({ EA: null, GA: null, HH: null, RO: null, VS: null, VW: null })),
});

/** A half is the first of the two boosts that raise a modifier above +4. */
const manualModifier = () => s.number({ min: -10, max: 20 }).default(0);
const ManualAttributesSchema = s.object({
  str: manualModifier(),
  dex: manualModifier(),
  con: manualModifier(),
  int: manualModifier(),
  wis: manualModifier(),
  cha: manualModifier(),
});
const freeBoosts = () => s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []);
const noBoosts = () => ({ 1: [], 5: [], 10: [], 15: [], 20: [] });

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
        biography: BiographySchema,
        deity: s.string().default(''),
        age: s.string().default(''),
        height: s.string().default(''),
        weight: s.string().default(''),
        gender: s.string().default(''),
        ethnicity: s.string().default(''),
        nationality: s.string().default(''),
        alliance: s
          .enum(['party', 'opposition'] as const)
          .nullable()
          .default('party'),
      })
      .default(() => ({
        level: 1,
        xp: { value: 0, max: 1000 },
        keyAttribute: 'str' as const,
        ancestryHp: 8,
        classHp: 8,
        languages: ['common'],
        biography: BiographySchema.parse(undefined),
        deity: '',
        age: '',
        height: '',
        weight: '',
        gender: '',
        ethnicity: '',
        nationality: '',
        alliance: 'party' as const,
      })),
    pfs: PathfinderSocietySchema.default(() => PathfinderSocietySchema.parse({})),
    /** Attribute modifiers entered by hand; `null` = they come from the boosts. */
    abilities: ManualAttributesSchema.nullable().default(null),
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
        /** Resolve of the Stamina variant; `null` = the full pool. */
        resolve: s
          .object({ value: s.number({ int: true, min: 0 }).nullable().default(null) })
          .default(() => ({ value: null })),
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
        resolve: { value: null },
        heroPoints: { value: 1, max: 3 },
        mythicPoints: { value: 0, max: 0 },
        focusPoints: { value: 0, max: 0 },
        speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        initiativeStatistic: 'perception',
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    proficiencies: s
      .object({
        perception: s.enum(PROFICIENCY_RANK_VALUES).default(0),
        classDC: s.enum(PROFICIENCY_RANK_VALUES).default(0),
        saves: s
          .object({
            fortitude: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            reflex: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            will: s.enum(PROFICIENCY_RANK_VALUES).default(0),
          })
          .default(() => ({ fortitude: 0 as const, reflex: 0 as const, will: 0 as const })),
        attacks: s
          .object({
            unarmed: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            simple: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            martial: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            advanced: s.enum(PROFICIENCY_RANK_VALUES).default(0),
          })
          .default(() => ({
            unarmed: 0 as const,
            simple: 0 as const,
            martial: 0 as const,
            advanced: 0 as const,
          })),
        defenses: s
          .object({
            unarmored: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            light: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            medium: s.enum(PROFICIENCY_RANK_VALUES).default(0),
            heavy: s.enum(PROFICIENCY_RANK_VALUES).default(0),
          })
          .default(() => ({
            unarmored: 0 as const,
            light: 0 as const,
            medium: 0 as const,
            heavy: 0 as const,
          })),
        skills: CharacterSkillsSchema,
        /** Weapon groups and base weapons the player has added: `weapon-group-sword`, `weapon-base-longsword`. */
        custom: s
          .array(
            s.object({
              slug: s.string({ nonEmpty: true }),
              rank: Pf2eProficiencyRankSchema,
            }),
          )
          .default(() => []),
      })
      .default(() => ({
        perception: 0 as const,
        classDC: 0 as const,
        saves: { fortitude: 0 as const, reflex: 0 as const, will: 0 as const },
        attacks: {
          unarmed: 0 as const,
          simple: 0 as const,
          martial: 0 as const,
          advanced: 0 as const,
        },
        defenses: {
          unarmored: 0 as const,
          light: 0 as const,
          medium: 0 as const,
          heavy: 0 as const,
        },
        skills: createDefaultSkillRanks(),
        custom: [],
      })),
    build: s
      .object({
        /** What the player chose beyond the ancestry, the background and the class. */
        attributes: s
          .object({
            /** Free boosts by the level that gives them. */
            boosts: s
              .object({
                1: freeBoosts(),
                5: freeBoosts(),
                10: freeBoosts(),
                15: freeBoosts(),
                20: freeBoosts(),
              })
              .default(noBoosts),
            /** Attribute apex of Automatic Bonus Progression. */
            apex: s.enum(ATTRIBUTE_ABBREVIATIONS).nullable().default(null),
          })
          .default(() => ({ boosts: noBoosts(), apex: null })),
      })
      .default(() => ({ attributes: { boosts: noBoosts(), apex: null } })),
    crafting: s
      .object({
        /** Known formulas in the order of the player: links to items (`Compendium.…`, `Item.<id>`). */
        formulas: s.array(s.object({ uuid: s.string().default('') })).default(() => []),
        /** What characters made before versatile vials craft with; rules set the maximum. */
        infusedReagents: s
          .object({
            value: s.number({ int: true, min: 0 }).default(0),
            max: s.number({ min: 0 }).default(0),
          })
          .default(() => ({ value: 0, max: 0 })),
        /** Things are made at once and for nothing. */
        freeCrafting: s.boolean().default(false),
        /** Things are made for infused reagents. */
        quickAlchemy: s.boolean().default(false),
        /** Everything prepared for the day has been made. */
        dailyComplete: s.boolean().default(false),
      })
      .default(() => ({
        formulas: [],
        infusedReagents: { value: 0, max: 0 },
        freeCrafting: false,
        quickAlchemy: false,
        dailyComplete: false,
      })),
    weaponModes: s
      .record(
        s.object({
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
    /** Ids of the items with the exploration trait that the character does now. */
    exploration: s.array(s.string({ nonEmpty: true })).default(() => []),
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

/** A skill of a stat block (`NPCSkillData`); without a number the creature uses its attribute. */
export const NpcSkillSchema = s.object({
  base: s.number({ int: true }).nullable().default(0),
  note: s.string().default(''),
  /** Modifiers for special cases: "+12 to Swim". */
  special: s
    .array(
      s.object({
        label: s.string().default(''),
        base: s.number({ int: true }).default(0),
        predicate: s.array(s.unknown()).default(() => []),
      }),
    )
    .default(() => []),
});
export type NpcSkillData = Infer<typeof NpcSkillSchema>;

/** Where a creature was published. */
const PublicationSchema = s
  .object({
    title: s.string().default(''),
    authors: s.string().default(''),
    license: s.string().default(''),
    remaster: s.boolean().default(false),
  })
  .default(() => ({ title: '', authors: '', license: '', remaster: false }));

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
        /** "telepathy 100 feet", "can't speak any language". */
        languageDetails: s.string().default(''),
        source: s.string().default(''),
        publication: PublicationSchema,
        alliance: s
          .enum(['party', 'opposition'] as const)
          .nullable()
          .default('opposition'),
      })
      .default(() => ({
        level: 1,
        adjustment: 'normal' as const,
        blurb: '',
        publicNotes: '',
        languages: ['common'],
        languageDetails: '',
        source: '',
        publication: { title: '', authors: '', license: '', remaster: false },
        alliance: 'opposition' as const,
      })),
    abilities: Pf2eAttributesMapSchema,
    traits: Pf2eActorTraitsSchema,
    attributes: s
      .object({
        ac: s.number({ int: true, min: 1 }).default(15),
        acDetails: s.string().default(''),
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(20),
            max: s.number({ int: true, min: 1 }).default(20),
            temp: s.number({ int: true, min: 0 }).default(0),
            /** Item that gave the temporary hit points. */
            tempSource: s.string().nullable().optional(),
            details: s.string().default(''),
          })
          .default(() => ({ value: 20, max: 20, temp: 0, details: '' })),
        hardness: s.number({ int: true, min: 0 }).default(0),
        perception: s.number({ int: true }).default(5),
        perceptionDetails: s.string().default(''),
        /** `false`: the creature has no eyes to see with. */
        vision: s.boolean().default(true),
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
        /** DC of its rituals; `null` = it knows none. */
        ritualDC: s.number({ int: true, min: 0 }).nullable().default(null),
        focusPoints: s
          .object({
            value: s.number({ int: true, min: 0 }).default(0),
            max: s.number({ int: true, min: 0, max: 3 }).default(0),
          })
          .default(() => ({ value: 0, max: 0 })),
        /** Only a creature with the Mythic trait has them. */
        mythicPoints: s
          .object({ value: s.number({ int: true, min: 0, max: 3 }).default(3) })
          .default(() => ({ value: 3 })),
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        ac: 15,
        acDetails: '',
        hp: { value: 20, max: 20, temp: 0, details: '' },
        hardness: 0,
        perception: 5,
        perceptionDetails: '',
        vision: true,
        saves: { fortitude: 5, reflex: 5, will: 5, details: '' },
        speed: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        spellDC: null,
        spellAttack: null,
        ritualDC: null,
        focusPoints: { value: 0, max: 0 },
        mythicPoints: { value: 3 },
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    /** Core skills only: every lore is an item of the creature. */
    skills: s.record(NpcSkillSchema).default(() => ({})),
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
        routine: s.string().default(''),
        reset: s.string().default(''),
        description: s.string().default(''),
        publication: PublicationSchema,
      })
      .default(() => ({
        level: 1,
        isComplex: false,
        disable: '',
        routine: '',
        reset: '',
        description: '',
        publication: { title: '', authors: '', license: '', remaster: false },
      })),
    traits: Pf2eActorTraitsSchema,
    attributes: s
      .object({
        stealth: s
          .object({
            value: s.number({ int: true }).nullable().default(null),
            details: s.string().default(''),
          })
          .default(() => ({ value: null, details: '' })),
        ac: s.number({ int: true, min: 0 }).default(0),
        hardness: s.number({ int: true, min: 0 }).default(0),
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(0),
            max: s.number({ int: true, min: 0 }).default(0),
            temp: s.number({ int: true, min: 0 }).default(0),
            details: s.string().default(''),
            brokenThreshold: s.number({ int: true, min: 0 }).nullable().default(null),
          })
          .default(() => ({ value: 0, max: 0, temp: 0, details: '', brokenThreshold: null })),
        saves: s
          .object({
            fortitude: s.number({ int: true }).nullable().default(null),
            reflex: s.number({ int: true }).nullable().default(null),
            will: s.number({ int: true }).nullable().default(null),
          })
          .default(() => ({ fortitude: null, reflex: null, will: null })),
        emitsSound: s.enum(['encounter', 'always', 'never'] as const).default('encounter'),
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        stealth: { value: null, details: '' },
        ac: 0,
        hardness: 0,
        hp: { value: 0, max: 0, temp: 0, details: '', brokenThreshold: null },
        saves: { fortitude: null, reflex: null, will: null },
        emitsSound: 'encounter' as const,
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    rollOptionToggles: s.record(s.boolean()).default(() => ({})),
    customModifiers: s.array(Pf2eCustomModifierSchema).default(() => []),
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
        level: s.number({ int: true, min: -1, max: 30 }).default(1),
        crew: s.string().default(''),
        passengers: s.string().default(''),
        pilotingCheck: s.string().default(''),
        pilotingDC: s.number({ int: true, min: 0 }).default(15),
        space: s
          .object({
            long: s.number({ int: true, min: 5, max: 300 }).default(10),
            wide: s.number({ int: true, min: 5, max: 300 }).default(5),
            high: s.number({ int: true, min: 1, max: 300 }).default(5),
          })
          .default(() => ({ long: 10, wide: 5, high: 5 })),
        speed: s.string().default('25 ft'),
        speeds: Pf2eSpeedsSchema,
        collisionDC: s.number({ int: true }).default(15),
        collisionDamage: s.string().default('2d6'),
        price: s.number({ int: true, min: 0 }).default(0),
        description: s.string().default(''),
        publication: PublicationSchema,
      })
      .default(() => ({
        level: 1,
        crew: '',
        passengers: '',
        pilotingCheck: '',
        pilotingDC: 15,
        space: { long: 10, wide: 5, high: 5 },
        speed: '25 ft',
        speeds: { land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        collisionDC: 15,
        collisionDamage: '2d6',
        price: 0,
        description: '',
        publication: { title: '', authors: '', license: '', remaster: false },
      })),
    traits: s
      .object({
        value: s.array(s.string()).default(() => []),
        rarity: s.enum(['common', 'uncommon', 'rare', 'unique'] as const).default('common'),
        size: s.enum(['tiny', 'sm', 'med', 'lg', 'huge', 'grg'] as const).default('lg'),
      })
      .default(() => ({ value: [], rarity: 'common' as const, size: 'lg' as const })),
    attributes: s
      .object({
        ac: s.number({ int: true }).default(12),
        fortitude: s.number({ int: true }).default(6),
        hardness: s.number({ int: true, min: 0 }).default(5),
        hp: s
          .object({
            value: s.number({ int: true, min: 0 }).default(30),
            max: s.number({ int: true, min: 0 }).default(30),
            temp: s.number({ int: true, min: 0 }).default(0),
            details: s.string().default(''),
            brokenThreshold: s.number({ int: true, min: 0 }).nullable().default(null),
          })
          .default(() => ({ value: 30, max: 30, temp: 0, details: '', brokenThreshold: null })),
        emitsSound: s.enum(['encounter', 'always', 'never'] as const).default('encounter'),
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        ac: 12,
        fortitude: 6,
        hardness: 5,
        hp: { value: 30, max: 30, temp: 0, details: '', brokenThreshold: null },
        emitsSound: 'encounter' as const,
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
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
export type VehicleSystemData = Infer<typeof VehicleSystemSchema>;

// 6. familiar (Bound to a master character, auto-inherits level/AC/saves/modifiers)
export const FamiliarSystemSchema = s.object(
  {
    master: s
      .object({
        id: s.string().nullable().default(null),
        ability: s.enum(ATTRIBUTE_ABBREVIATIONS).nullable().default(null),
      })
      .default(() => ({ id: null, ability: null })),
    details: s
      .object({
        creature: s.string().default(''),
      })
      .default(() => ({
        creature: '',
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
        iwr: Pf2eIwrBlockSchema,
      })
      .default(() => ({
        hp: { value: 5, temp: 0 },
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      })),
    senses: s.array(Pf2eSenseEntrySchema).default(() => []),
    conditions: s
      .record(s.union([s.number({ int: true, min: 0 }), s.boolean()]))
      .default(() => ({})),
    rollOptionToggles: s.record(s.boolean()).default(() => ({})),
    suboptionSelections: s.record(s.string()).default(() => ({})),
    customModifiers: s.array(Pf2eCustomModifierSchema).default(() => []),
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
