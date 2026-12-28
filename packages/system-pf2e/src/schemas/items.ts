import { createDocument, s, type Infer, type ItemDocument } from '@delve/shared';
import type { ItemTypeDefinition } from '@delve/sdk';
import {
  ACTION_TYPES,
  ARMOR_ITEM_CATEGORIES,
  ARMOR_GROUPS,
  ATTRIBUTE_ABBREVIATIONS,
  CONSUMABLE_CATEGORIES,
  CREATURE_SIZES,
  DAMAGE_CATEGORIES,
  DAMAGE_TYPES,
  FEAT_CATEGORIES,
  MAGIC_TRADITIONS,
  PROFICIENCY_RANK_VALUES,
  SAVE_TYPES,
  SPELLCASTING_TYPES,
  SPELL_PASSIVE_DEFENSES,
  TREASURE_CATEGORIES,
  WEAPON_CATEGORIES,
  WEAPON_GROUPS,
  slugifyLoreSkill,
  slugifyPf2e,
} from '../constants/index.js';
import { DAMAGE_KINDS, DAMAGE_MATERIALS } from '../damage/values.js';
import {
  POTENCY_RANKS,
  REINFORCING_RUNES,
  RESILIENT_RUNES,
  STRIKING_RUNES,
} from '../inventory/index.js';
import {
  Pf2eBaseItemShape,
  Pf2eBulkValueSchema,
  Pf2ePhysicalItemShape,
  Pf2ePriceSchema,
  Pf2eSenseEntrySchema,
} from './common.js';

/**
 * All 25 item types of `foundryvtt/pf2e`.
 */
export const PF2E_ITEM_TYPES = [
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'ammo',
  'book',
  'backpack',
  'treasure',
  'kit',
  'spell',
  'spellcastingEntry',
  'feat',
  'ancestry',
  'heritage',
  'background',
  'class',
  'deity',
  'action',
  'condition',
  'effect',
  'affliction',
  'lore',
  'melee',
  'campaignFeature',
] as const;
export type Pf2eItemType = (typeof PF2E_ITEM_TYPES)[number];

const attribute = () => s.enum(ATTRIBUTE_ABBREVIATIONS);

/** An apex item raises an attribute; `selected`: which of several invested ones does it. */
const ApexSchema = s
  .object({ attribute: attribute(), selected: s.boolean().default(false) })
  .nullable()
  .default(null);
export type ApexData = Infer<typeof ApexSchema>;

/** One attribute boost or flaw: the attributes it may go to and the one the player chose. */
const AttributeSlotSchema = s.object({
  value: s.array(attribute()).default(() => []),
  selected: attribute().nullable().default(null),
});
const attributeSlots = () => s.array(AttributeSlotSchema).default(() => []);
export type AttributeSlot = Infer<typeof AttributeSlotSchema>;

const NumberValueSchema = s
  .object({ value: s.number({ int: true }).default(0) })
  .default(() => ({ value: 0 }));

/** Uses of a consumable or shots of a magazine. */
const UsesSchema = s
  .object({
    value: s.number({ int: true, min: 0 }).default(1),
    max: s.number({ int: true, min: 1 }).default(1),
    autoDestroy: s.boolean().default(true),
  })
  .default(() => ({ value: 1, max: 1, autoDestroy: true }));

// 1. weapon
export const WeaponSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    category: s.enum(WEAPON_CATEGORIES).default('martial'),
    group: s.enum(WEAPON_GROUPS).nullable().default('sword'),
    damage: s
      .object({
        dice: s.number({ int: true, min: 0, max: 12 }).default(1),
        /** Without a die `dice` is the damage itself: a blowgun deals 1. */
        die: s
          .enum(['d4', 'd6', 'd8', 'd10', 'd12'] as const)
          .nullable()
          .default('d8'),
        damageType: s.enum(DAMAGE_TYPES).default('slashing'),
        persistent: s
          .object({
            number: s.number({ int: true, min: 1 }).default(1),
            faces: s.number({ int: true }).nullable().default(null),
            type: s.enum(DAMAGE_TYPES).default('fire'),
          })
          .nullable()
          .default(null),
      })
      .default(() => ({
        dice: 1,
        die: 'd8' as const,
        damageType: 'slashing' as const,
        persistent: null,
      })),
    bonusDamage: NumberValueSchema,
    splashDamage: NumberValueSchema,
    /** Item bonus to attack rolls: alchemical bombs. */
    bonus: NumberValueSchema,
    range: s.number({ int: true, min: 0 }).nullable().default(null),
    reload: s.string().default('-'),
    /** True when the weapon can be loaded as ammunition (e.g. Dart). */
    canBeAmmo: s.boolean().optional(),
    /** Ammunition the weapon takes; absent on items made before it was stored. */
    ammo: s
      .object({
        baseType: s.string().nullable().default(null),
        builtIn: s.boolean().default(false),
        capacity: s.number({ int: true, min: 1 }).nullable().default(null),
      })
      .nullable()
      .optional(),
    /** Units of ammunition spent by one attack. */
    expend: s.number({ int: true, min: 0 }).nullable().optional(),
    /** Linked stack of the inventory, for a weapon without reload. */
    selectedAmmoId: s.string().nullable().optional(),
    hands: s.enum(['0', '1', '1+', '2'] as const).default('1'),
    runes: s
      .object({
        potency: s.enum(POTENCY_RANKS).default(0),
        striking: s.enum(STRIKING_RUNES).default(''),
        property: s.array(s.string()).default(() => []),
      })
      .default(() => ({ potency: 0 as const, striking: '' as const, property: [] })),
    apex: ApexSchema,
  },
  { passthrough: true },
);
export type WeaponSystemData = Infer<typeof WeaponSystemSchema>;

// 2. armor
export const ArmorSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    category: s.enum(ARMOR_ITEM_CATEGORIES).default('light'),
    group: s.enum(ARMOR_GROUPS).nullable().default('leather'),
    acBonus: s.number({ int: true, min: 0, max: 12 }).default(1),
    dexCap: s.number({ int: true, min: 0, max: 10 }).default(4),
    checkPenalty: s.number({ int: true, max: 0 }).default(0),
    speedPenalty: s.number({ int: true, max: 0 }).default(0),
    strength: s.number({ int: true, min: -5, max: 10 }).nullable().default(null),
    runes: s
      .object({
        potency: s.enum(POTENCY_RANKS).default(0),
        resilient: s.enum(RESILIENT_RUNES).default(''),
        property: s.array(s.string()).default(() => []),
      })
      .default(() => ({ potency: 0 as const, resilient: '' as const, property: [] })),
    apex: ApexSchema,
  },
  { passthrough: true },
);
export type ArmorSystemData = Infer<typeof ArmorSystemSchema>;

// 3. shield
export const ShieldSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    acBonus: s.number({ int: true, min: 0, max: 6 }).default(2),
    speedPenalty: s.number({ int: true, max: 0 }).default(0),
    hardness: s.number({ int: true, min: 0 }).default(5),
    hp: s
      .object({
        value: s.number({ int: true, min: 0 }).default(20),
        max: s.number({ int: true, min: 1 }).default(20),
      })
      .default(() => ({ value: 20, max: 20 })),
    runes: s
      .object({
        reinforcing: s.enum(REINFORCING_RUNES).default(''),
      })
      .default(() => ({ reinforcing: '' as const })),
    apex: ApexSchema,
  },
  { passthrough: true },
);
export type ShieldSystemData = Infer<typeof ShieldSystemSchema>;

// 4. equipment
export const EquipmentSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    usage: s.string().default('worn'),
    apex: ApexSchema,
  },
  { passthrough: true },
);
export type EquipmentSystemData = Infer<typeof EquipmentSystemSchema>;

// 5. consumable
export const ConsumableSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    category: s.enum(CONSUMABLE_CATEGORIES).default('other'),
    uses: UsesSchema,
    /** The spell of a scroll or a wand: `{ type, name, img, system, flags }` (`magic/embeddedSpell.ts`). */
    spell: s.record(s.unknown()).nullable().optional(),
    damage: s
      .object({
        formula: s.string({ nonEmpty: true }),
        type: s.enum(DAMAGE_TYPES).default('untyped'),
        kind: s.enum(DAMAGE_KINDS).default('damage'),
      })
      .nullable()
      .default(null),
  },
  { passthrough: true },
);
export type ConsumableSystemData = Infer<typeof ConsumableSystemSchema>;

export const AmmoSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    /** Kind of ammunition (`AMMO_TYPES`); `null` until it is chosen for special ammunition. */
    baseItem: s.string().nullable().default(null),
    /** Kinds that special ammunition can be made as, all with an empty list; `null` = ordinary. */
    craftableAs: s.array(s.string()).nullable().default(null),
    uses: UsesSchema,
  },
  { passthrough: true },
);
export type AmmoSystemData = Infer<typeof AmmoSystemSchema>;

export const BookSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    category: s.enum(['formula', 'spell'] as const).default('formula'),
    capacity: s.number({ int: true, min: 0 }).default(0),
    /** UUIDs of the formulas or the spells written in it. */
    contents: s.array(s.string()).default(() => []),
  },
  { passthrough: true },
);
export type BookSystemData = Infer<typeof BookSystemSchema>;

// 6. backpack (Container / Spacious Pouch)
export const BackpackSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    bulk: Pf2eBulkValueSchema.default('L'),
    wornBulk: Pf2eBulkValueSchema.nullable().default('-'),
    stowing: s.boolean().default(true),
    bulkCapacity: s.number({ min: 0 }).default(4),
    bulkReduction: s.number({ min: 0 }).default(2),
    /** The contents are not shown. */
    collapsed: s.boolean().optional(),
  },
  { passthrough: true },
);
export type BackpackSystemData = Infer<typeof BackpackSystemSchema>;

// 7. treasure
export const TreasureSystemSchema = s.object(
  {
    ...Pf2ePhysicalItemShape,
    category: s.enum(TREASURE_CATEGORIES).nullable().default(null),
    stackGroup: s
      .enum(['coins', 'gems'] as const)
      .nullable()
      .default(null),
  },
  { passthrough: true },
);
export type TreasureSystemData = Infer<typeof TreasureSystemSchema>;

// 8. kit
export const KitSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    price: Pf2ePriceSchema,
    /** `parent` = index of the entry of the container the item comes in. */
    items: s
      .array(
        s.object({
          uuid: s.string().default(''),
          name: s.string({ nonEmpty: true }),
          quantity: s.number({ int: true, min: 1 }).default(1),
          parent: s.number({ int: true, min: 0 }).nullable().default(null),
        }),
      )
      .default(() => []),
  },
  { passthrough: true },
);
export type KitSystemData = Infer<typeof KitSystemSchema>;

const SpellAreaSchema = s
  .object({
    type: s.enum(['burst', 'cone', 'emanation', 'line', 'square'] as const),
    value: s.number({ min: 0 }),
    details: s.string().optional(),
  })
  .nullable();

/** Parts a higher rank or a variant replaces (`SpellLayer`); absent keys stay as they are. */
const SpellLayerSchema = s.object(
  {
    target: s.string().optional(),
    range: s.string().optional(),
    time: s.string().optional(),
    cost: s.string().optional(),
    requirements: s.string().optional(),
    duration: s.string().optional(),
    sustained: s.boolean().optional(),
    area: SpellAreaSchema.optional(),
    traits: s.array(s.string()).optional(),
    traditions: s.array(s.enum(MAGIC_TRADITIONS)).optional(),
    defenseSave: s.enum(SAVE_TYPES).nullable().optional(),
    basicSave: s.boolean().optional(),
    defensePassive: s.enum(SPELL_PASSIVE_DEFENSES).nullable().optional(),
    damage: s
      .record(
        s
          .object({
            formula: s.string().optional(),
            type: s.enum(DAMAGE_TYPES).optional(),
            category: s.enum(DAMAGE_CATEGORIES).nullable().optional(),
            materials: s.array(s.enum(DAMAGE_MATERIALS)).optional(),
            kinds: s.array(s.enum(DAMAGE_KINDS)).optional(),
            applyMod: s.boolean().optional(),
          })
          .nullable(),
      )
      .optional(),
  },
  { passthrough: true },
);

const SpellHeighteningSchema = s
  .object({
    type: s.enum(['interval', 'fixed'] as const),
    interval: s.number({ int: true, min: 1 }).optional(),
    area: s.number({ min: 0 }).optional(),
    damage: s.record(s.string()).optional(),
    levels: s.record(SpellLayerSchema).optional(),
  })
  .nullable();

// 9. spell
export const SpellSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    rank: s.number({ int: true, min: 1, max: 10 }).default(1),
    traditions: s.array(s.enum(MAGIC_TRADITIONS)).default(() => []),
    time: s.string().default('2'),
    range: s.string().default(''),
    area: SpellAreaSchema.default(null),
    target: s.string().default(''),
    cost: s.string().default(''),
    requirements: s.string().default(''),
    duration: s.string().default(''),
    sustained: s.boolean().default(false),
    defenseSave: s.enum(SAVE_TYPES).nullable().default(null),
    basicSave: s.boolean().default(false),
    /** Defense a check against the target meets: `ac`, `fortitude-dc`. */
    defensePassive: s.enum(SPELL_PASSIVE_DEFENSES).nullable().default(null),
    isCantrip: s.boolean().default(false),
    isFocus: s.boolean().default(false),
    isRitual: s.boolean().default(false),
    damage: s
      .record(
        s.object({
          /** Empty until somebody writes the dice of a new part. */
          formula: s.string().default(''),
          type: s.enum(DAMAGE_TYPES).default('untyped'),
          category: s.enum(DAMAGE_CATEGORIES).nullable().default(null),
          materials: s.array(s.enum(DAMAGE_MATERIALS)).default(() => []),
          kinds: s.array(s.enum(DAMAGE_KINDS)).default(() => ['damage' as const]),
          applyMod: s.boolean().default(false),
        }),
      )
      .default(() => ({})),
    heightening: SpellHeighteningSchema.default(null),
    variants: s
      .array(
        s.object({
          id: s.string({ nonEmpty: true }),
          name: s.string().default(''),
          sort: s.number({ int: true }).default(0),
          system: SpellLayerSchema,
        }),
      )
      .default(() => []),
    /** The spell counteracts: its card has a button for the check. */
    counteraction: s.boolean().default(false),
    ritual: s
      .object({
        primary: s.string().default(''),
        secondary: s.string().default(''),
        casters: s.number({ int: true, min: 0 }).default(0),
      })
      .nullable()
      .default(null),
    /** Spellcasting entry the spell belongs to, or the staff that holds it. */
    entryId: s.string().nullable().default(null),
    /** Rank an innate or a spontaneous spell is known at when that is higher than its own. */
    heightenedRank: s.number({ int: true, min: 1, max: 10 }).nullable().default(null),
    /** Cast at any rank from the slots of a spontaneous caster; picked for the day by a flexible one. */
    signature: s.boolean().default(false),
    /** Uses of an innate spell. */
    uses: s
      .object({
        value: s.number({ int: true, min: 0 }).default(1),
        max: s.number({ int: true, min: 0 }).default(1),
      })
      .optional(),
  },
  { passthrough: true },
);
export type SpellSystemData = Infer<typeof SpellSystemSchema>;

// 10. spellcastingEntry
export const SpellcastingEntrySystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    /** `null`: that of the spell, for an entry that only scrolls and wands are read with. */
    tradition: s.enum(MAGIC_TRADITIONS).nullable().default('arcane'),
    preparedType: s.enum(SPELLCASTING_TYPES).default('prepared'),
    /** What such an entry is good for: scrolls alone or everything. */
    validItems: s.enum(['', 'scroll'] as const).default(''),
    /** A prepared caster that spends slots like a spontaneous one. */
    flexible: s.boolean().default(false),
    /** Ranks without slots and spells are listed as well. */
    showSlotless: s.boolean().default(true),
    /** Statistic its DC comes from: `''` = spellcasting, otherwise the class whose DC it uses. */
    proficiencySlug: s.string().default(''),
    attribute: s.enum(ATTRIBUTE_ABBREVIATIONS).default('int'),
    proficiencyRank: s.enum(PROFICIENCY_RANK_VALUES).default(1),
    /** Numbers of a creature that has several entries; `null` = those of the creature itself. */
    spellDC: s.number({ int: true }).nullable().default(null),
    spellAttack: s.number({ int: true }).nullable().default(null),
    slots: s
      .record(
        s.object({
          value: s.number({ int: true, min: 0 }).default(0),
          max: s.number({ int: true, min: 0 }).default(0),
          preparedIds: s.array(s.string()).default(() => []),
          /** Prepared casters: which prepared spell of the rank was spent, by position. */
          expended: s.array(s.boolean()).optional(),
        }),
      )
      .default(() => ({})),
    autoHeightenRank: s.number({ int: true, min: 1, max: 10 }).nullable().default(null),
  },
  { passthrough: true },
);
export type SpellcastingEntrySystemData = Infer<typeof SpellcastingEntrySystemSchema>;

/** An item of the compendium that an ancestry, a background or a class gives at a level. */
const GivenItemSchema = s.object({
  uuid: s.string({ nonEmpty: true }),
  name: s.string().default(''),
  level: s.number({ int: true, min: 0, max: 20 }).default(1),
});
const givenItems = () => s.array(GivenItemSchema).default(() => []);
export type GivenItem = Infer<typeof GivenItemSchema>;

/** What a feat or a feature does to the character besides its rules (`system.subfeatures`). */
const SubfeaturesSchema = s.object({
  keyOptions: s.array(s.enum(ATTRIBUTE_ABBREVIATIONS)).default(() => []),
  languages: s
    .object({
      slots: s.number({ int: true, min: 0 }).default(0),
      granted: s.array(s.string()).default(() => []),
    })
    .default(() => ({ slots: 0, granted: [] })),
  /** By save, weapon or armor category, `perception`, `spellcasting` or a class (its DC). */
  proficiencies: s
    .record(
      s.object({
        rank: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        attribute: s.enum(ATTRIBUTE_ABBREVIATIONS).nullable().default(null),
      }),
    )
    .default(() => ({})),
  senses: s
    .record(
      s.object({
        acuity: s.enum(['precise', 'imprecise', 'vague'] as const).default('precise'),
        range: s.number({ int: true, min: 0 }).nullable().default(null),
        /** Darkvision for those who see in dim light: by ancestry, by any source, or the feat taken twice. */
        special: s
          .object({
            ancestry: s.boolean().default(false),
            llv: s.boolean().default(false),
            second: s.boolean().default(false),
          })
          .nullable()
          .default(null),
      }),
    )
    .default(() => ({})),
  /** References to features that do nothing while the character has this one. */
  suppressedFeatures: s.array(s.string()).default(() => []),
});
export type Subfeatures = Infer<typeof SubfeaturesSchema>;

/** The effect that whoever uses the action or feat gets; a passive one gives none. */
const SelfEffectSchema = s
  .object({ uuid: s.string({ nonEmpty: true }), name: s.string().default('') })
  .nullable()
  .default(null);

/** How often an action or feat may be used: `per` is a period of the game or an ISO 8601 duration. */
const FrequencySchema = s
  .object({
    value: s.number({ int: true, min: 0 }).default(1),
    max: s.number({ int: true, min: 1 }).default(1),
    per: s.string().default('day'),
  })
  .nullable()
  .default(null);

// 11. feat
export const FeatSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    category: s.enum(FEAT_CATEGORIES).default('class'),
    // Boons and curses have level 0
    level: s.number({ int: true, min: 0, max: 20 }).default(1),
    prerequisites: s.array(s.string()).default(() => []),
    actionType: s.enum(ACTION_TYPES).default('passive'),
    actions: s.number({ int: true, min: 1, max: 3 }).nullable().default(null),
    maxTakable: s.number({ int: true, min: 1 }).nullable().default(1),
    onlyLevel1: s.boolean().default(false),
    frequency: FrequencySchema,
    selfEffect: SelfEffectSchema,
    /** Where the feat stands: a slot (`class-4`), a group, or the ancestry, background or class that gave it. */
    location: s.string().nullable().default(null),
    /** Level at which the character took it. */
    levelTaken: s.number({ int: true, min: 1, max: 20 }).nullable().default(null),
    subfeatures: SubfeaturesSchema.default(() => SubfeaturesSchema.parse({})),
  },
  { passthrough: true },
);
export type FeatSystemData = Infer<typeof FeatSystemSchema>;

// 12. ancestry
export const AncestrySystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    hp: s.number({ int: true, min: 1, max: 20 }).default(8),
    size: s.enum(CREATURE_SIZES).default('med'),
    reach: s.number({ int: true, min: 0 }).default(5),
    speed: s.number({ int: true, min: 0 }).default(25),
    boosts: attributeSlots(),
    flaws: attributeSlots(),
    /** Two free boosts in place of the boosts and flaws above; `null` = not used. */
    alternateAncestryBoosts: s.array(attribute()).nullable().default(null),
    /** Flaws the player takes on; under the legacy rule two of them pay for a boost. */
    voluntary: s
      .object({
        legacy: s.boolean().default(false),
        boost: attribute().nullable().default(null),
        flaws: s.array(attribute()).default(() => []),
      })
      .default(() => ({ legacy: false, boost: null, flaws: [] })),
    languages: s.array(s.string()).default(() => ['common']),
    additionalLanguagesCount: s.number({ int: true, min: 0 }).default(0),
    additionalLanguages: s.array(s.string()).default(() => []),
    senses: s.array(Pf2eSenseEntrySchema).default(() => []),
    items: givenItems(),
  },
  { passthrough: true },
);
export type AncestrySystemData = Infer<typeof AncestrySystemSchema>;

// 13. heritage
export const HeritageSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    ancestrySlug: s.string().nullable().default(null),
    ancestry: s
      .object({
        name: s.string().default(''),
        slug: s.string().default(''),
        uuid: s.string().default(''),
      })
      .nullable()
      .default(null),
  },
  { passthrough: true },
);
export type HeritageSystemData = Infer<typeof HeritageSystemSchema>;

// 14. background
export const BackgroundSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    boosts: attributeSlots(),
    trainedSkills: s.array(s.string()).default(() => []),
    /** English names: the slugs are made of them. */
    trainedLore: s.array(s.string()).default(() => []),
    trainedLoreRu: s.array(s.string()).default(() => []),
    items: givenItems(),
  },
  { passthrough: true },
);
export type BackgroundSystemData = Infer<typeof BackgroundSystemSchema>;

const EVEN_LEVELS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
const levels = (initial: readonly number[]) =>
  s.array(s.number({ int: true, min: 1, max: 20 })).default(() => [...initial]);

// 15. class
export const ClassSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    hp: s.number({ int: true, min: 4, max: 16 }).default(8),
    keyAbilityOptions: s.array(attribute()).default(() => ['str']),
    /** The key attribute the player chose. */
    keyAbility: attribute().nullable().default(null),
    perception: s.enum(PROFICIENCY_RANK_VALUES).default(1),
    savingThrows: s
      .object({
        fortitude: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        reflex: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        will: s.enum(PROFICIENCY_RANK_VALUES).default(1),
      })
      .default(() => ({ fortitude: 1 as const, reflex: 1 as const, will: 1 as const })),
    attacks: s
      .object({
        simple: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        martial: s.enum(PROFICIENCY_RANK_VALUES).default(0),
        advanced: s.enum(PROFICIENCY_RANK_VALUES).default(0),
        unarmed: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        other: s
          .object({
            name: s.string().default(''),
            rank: s.enum(PROFICIENCY_RANK_VALUES).default(0),
          })
          .optional(),
      })
      .default(() => ({
        simple: 1 as const,
        martial: 0 as const,
        advanced: 0 as const,
        unarmed: 1 as const,
      })),
    defenses: s
      .object({
        unarmored: s.enum(PROFICIENCY_RANK_VALUES).default(1),
        light: s.enum(PROFICIENCY_RANK_VALUES).default(0),
        medium: s.enum(PROFICIENCY_RANK_VALUES).default(0),
        heavy: s.enum(PROFICIENCY_RANK_VALUES).default(0),
      })
      .default(() => ({
        unarmored: 1 as const,
        light: 0 as const,
        medium: 0 as const,
        heavy: 0 as const,
      })),
    /** Rank of spell attacks and DCs. */
    spellcasting: s.enum(PROFICIENCY_RANK_VALUES).default(0),
    trainedSkills: s.array(s.string()).default(() => []),
    trainedSkillsAdditional: s.number({ int: true, min: 0 }).default(3),
    items: givenItems(),
    ancestryFeatLevels: levels([1, 5, 9, 13, 17]),
    classFeatLevels: levels([1, ...EVEN_LEVELS]),
    generalFeatLevels: levels([3, 7, 11, 15, 19]),
    skillFeatLevels: levels(EVEN_LEVELS),
    skillIncreaseLevels: levels([3, 5, 7, 9, 11, 13, 15, 17, 19]),
  },
  { passthrough: true },
);
export type ClassSystemData = Infer<typeof ClassSystemSchema>;

// 16. deity
export const DeitySystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    category: s.enum(['deity', 'pantheon', 'covenant', 'philosophy'] as const).default('deity'),
    sanctification: s.enum(['none', 'holy', 'unholy', 'either'] as const).default('none'),
    /** Whether followers may become holy or unholy, or have to. */
    sanctificationModal: s.enum(['can', 'must'] as const).default('can'),
    attribute: s.array(attribute()).default(() => []),
    domains: s.array(s.string()).default(() => []),
    alternateDomains: s.array(s.string()).default(() => []),
    font: s.array(s.enum(['heal', 'harm'] as const)).default(() => ['heal']),
    favoredWeapons: s.array(s.string()).default(() => []),
    /** Skills that the followers are trained in, usually one. */
    skills: s.array(s.string()).default(() => []),
    /** Cleric spells by their rank. */
    spells: s.record(s.string()).default(() => ({})),
  },
  { passthrough: true },
);
export type DeitySystemData = Infer<typeof DeitySystemSchema>;

// 17. action
export const ActionSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    actionType: s.enum(ACTION_TYPES).default('action'),
    actions: s.number({ int: true, min: 1, max: 3 }).nullable().default(1),
    category: s
      .enum(['interaction', 'defensive', 'offensive', 'familiar'] as const)
      .nullable()
      .default(null),
    frequency: FrequencySchema,
    selfEffect: SelfEffectSchema,
    /** The creature uses it as it dies. */
    deathNote: s.boolean().default(false),
  },
  { passthrough: true },
);
export type ActionSystemData = Infer<typeof ActionSystemSchema>;

// 18. condition
export const ConditionSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    value: s
      .object({
        isValued: s.boolean().default(false),
        value: s.number({ int: true, min: 1 }).nullable().default(null),
      })
      .default(() => ({ isValued: false, value: null })),
    active: s.boolean().default(true),
    persistent: s
      .object({
        formula: s.string({ nonEmpty: true }),
        damageType: s.enum(DAMAGE_TYPES).default('bleed'),
        dc: s.number({ int: true, min: 1 }).default(15),
      })
      .nullable()
      .default(null),
  },
  { passthrough: true },
);
export type ConditionSystemData = Infer<typeof ConditionSystemSchema>;

// 19. effect
export const EffectSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    level: s.number({ int: true, min: 0, max: 30 }).default(1),
    duration: s
      .object({
        value: s.number({ int: true }).default(-1),
        unit: s
          .enum(['rounds', 'minutes', 'hours', 'days', 'encounter', 'unlimited'] as const)
          .default('unlimited'),
        expiry: s
          .enum(['turn-start', 'turn-end', 'round-end'] as const)
          .nullable()
          .default('turn-start'),
        sustained: s.boolean().default(false),
      })
      .default(() => ({
        value: -1,
        unit: 'unlimited' as const,
        expiry: 'turn-start' as const,
        sustained: false,
      })),
    start: s
      .object({
        value: s.number().default(0),
        initiative: s.number().nullable().default(null),
        /** The effect the host wrote this for: a copy begins anew. */
        itemId: s.string().optional(),
      })
      .default(() => ({ value: 0, initiative: null })),
    tokenIconShow: s.boolean().default(true),
    badge: s
      .object({
        type: s.enum(['counter', 'formula', 'value'] as const),
        value: s.number({ int: true }).default(1),
        /** Of a value that is still to be rolled. */
        formula: s.string().optional(),
        evaluate: s.boolean().optional(),
        /** When the value is rolled again: the moment, or with its formula once it has been rolled. */
        reevaluate: s.unknown().optional(),
        min: s.number({ int: true }).optional(),
        max: s.number({ int: true }).optional(),
        loop: s.boolean().optional(),
        labels: s.array(s.string()).optional(),
      })
      .nullable()
      .default(null),
    expired: s.boolean().default(false),
    unidentified: s.boolean().default(false),
  },
  { passthrough: true },
);
export type EffectSystemData = Infer<typeof EffectSystemSchema>;

// 20. affliction
const AFFLICTION_UNITS = ['rounds', 'minutes', 'hours', 'days', 'unlimited'] as const;
const NO_LIMIT = { value: -1, unit: 'unlimited' as const };

export const AfflictionSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    level: s.number({ int: true, min: 0, max: 30 }).default(1),
    save: s
      .object({
        type: s.enum(SAVE_TYPES).default('fortitude'),
        value: s.number({ int: true, min: 0 }).default(15),
      })
      .default(() => ({ type: 'fortitude' as const, value: 15 })),
    /** The time before the first stage. */
    onset: s
      .object({
        value: s.number({ int: true }).default(1),
        unit: s.enum(['rounds', 'minutes', 'hours', 'days'] as const).default('minutes'),
      })
      .nullable()
      .default(null),
    /** After it the affliction ends by itself. */
    duration: s
      .object({
        value: s.number({ int: true }).default(-1),
        unit: s.enum(AFFLICTION_UNITS).default('unlimited'),
        expiry: s
          .enum(['turn-start', 'turn-end', 'round-end'] as const)
          .nullable()
          .default(null),
      })
      .default(() => ({ ...NO_LIMIT, expiry: null })),
    stages: s
      .array(
        s.object({
          damage: s
            .array(
              s.object({
                formula: s.string().default(''),
                damageType: s.string().default('untyped'),
                category: s
                  .enum(['precision', 'persistent', 'splash'] as const)
                  .nullable()
                  .default(null),
              }),
            )
            .default(() => []),
          conditions: s
            .array(
              s.object({
                slug: s.string(),
                value: s.number({ int: true, min: 1 }).nullable().default(null),
                linked: s.boolean().default(true),
              }),
            )
            .default(() => []),
          effects: s.array(s.object({ uuid: s.string() })).default(() => []),
          duration: s
            .object({
              value: s.number({ int: true }).default(-1),
              unit: s.enum(AFFLICTION_UNITS).default('unlimited'),
            })
            .default(() => ({ ...NO_LIMIT })),
        }),
      )
      .default(() => []),
    /** Where the creature is with it (`afflictionData.ts`). */
    status: s
      .object(
        {
          onset: s.boolean().default(true),
          stage: s.number({ int: true, min: 1 }).default(1),
          progress: s.number({ int: true, min: 0 }).default(0),
        },
        { passthrough: true },
      )
      .default(() => ({ onset: true, stage: 1, progress: 0 })),
    expired: s.boolean().default(false),
    unidentified: s.boolean().default(false),
  },
  { passthrough: true },
);
export type AfflictionSystemData = Infer<typeof AfflictionSystemSchema>;

// 21. lore
export const LoreSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    proficient: s.enum(PROFICIENCY_RANK_VALUES).default(1),
    /** Modifier in the stat block of a creature; characters have a proficiency instead. */
    mod: s.number({ int: true }).default(0),
  },
  { passthrough: true },
);
export type LoreSystemData = Infer<typeof LoreSystemSchema>;

// 22. melee (NPC / Creature Strike)
export const MeleeSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    weaponType: s.enum(['melee', 'ranged'] as const).default('melee'),
    bonus: s.number({ int: true }).default(0),
    damageRolls: s
      .array(
        s.object({
          damage: s.string({ nonEmpty: true }),
          damageType: s.enum(DAMAGE_TYPES).default('bludgeoning'),
          category: s.enum(DAMAGE_CATEGORIES).nullable().default(null),
        }),
      )
      .default(() => []),
    attackEffects: s.array(s.string()).default(() => []),
    /** Forms of an attack with the `modular` trait. */
    modular: s
      .array(
        s.object({
          damageType: s.enum(DAMAGE_TYPES).default('bludgeoning'),
          traits: s.array(s.string()).default(() => []),
        }),
      )
      .optional(),
    rangeIncrement: s.number({ int: true, min: 0 }).nullable().default(null),
    /** Greatest range of an attack without increments. */
    rangeMax: s.number({ int: true, min: 0 }).nullable().default(null),
    reload: s.string().default('-'),
    /** False for NPC attacks that explicitly ignore Multiple Attack Penalty. */
    subjectToMAP: s.boolean().default(true),
    /** Weapon of the creature that the attack was made from. */
    linkedWeapon: s.string().optional(),
    /** `false`: the runes and the material of that weapon are already in the numbers of the attack. */
    syncWeaponFeatures: s.boolean().optional(),
  },
  { passthrough: true },
);
export type MeleeSystemData = Infer<typeof MeleeSystemSchema>;

// 23. campaignFeature
export const CampaignFeatureSystemSchema = s.object(
  {
    ...Pf2eBaseItemShape,
    campaign: s.string().default('kingmaker'),
    category: s.string().default('kingdom-feat'),
    level: s.number({ int: true, min: 0, max: 20 }).default(1),
    prerequisites: s.array(s.string()).default(() => []),
    actionType: s.enum(ACTION_TYPES).default('passive'),
    actions: s.number({ int: true, min: 1, max: 3 }).nullable().default(null),
    frequency: FrequencySchema,
  },
  { passthrough: true },
);
export type CampaignFeatureSystemData = Infer<typeof CampaignFeatureSystemSchema>;

export const PF2E_ITEM_SCHEMAS = {
  weapon: WeaponSystemSchema,
  armor: ArmorSystemSchema,
  shield: ShieldSystemSchema,
  equipment: EquipmentSystemSchema,
  consumable: ConsumableSystemSchema,
  ammo: AmmoSystemSchema,
  book: BookSystemSchema,
  backpack: BackpackSystemSchema,
  treasure: TreasureSystemSchema,
  kit: KitSystemSchema,
  spell: SpellSystemSchema,
  spellcastingEntry: SpellcastingEntrySystemSchema,
  feat: FeatSystemSchema,
  ancestry: AncestrySystemSchema,
  heritage: HeritageSystemSchema,
  background: BackgroundSystemSchema,
  class: ClassSystemSchema,
  deity: DeitySystemSchema,
  action: ActionSystemSchema,
  condition: ConditionSystemSchema,
  effect: EffectSystemSchema,
  affliction: AfflictionSystemSchema,
  lore: LoreSystemSchema,
  melee: MeleeSystemSchema,
  campaignFeature: CampaignFeatureSystemSchema,
} as const;

export interface Pf2eItemSystemMap {
  weapon: WeaponSystemData;
  armor: ArmorSystemData;
  shield: ShieldSystemData;
  equipment: EquipmentSystemData;
  consumable: ConsumableSystemData;
  ammo: AmmoSystemData;
  book: BookSystemData;
  backpack: BackpackSystemData;
  treasure: TreasureSystemData;
  kit: KitSystemData;
  spell: SpellSystemData;
  spellcastingEntry: SpellcastingEntrySystemData;
  feat: FeatSystemData;
  ancestry: AncestrySystemData;
  heritage: HeritageSystemData;
  background: BackgroundSystemData;
  class: ClassSystemData;
  deity: DeitySystemData;
  action: ActionSystemData;
  condition: ConditionSystemData;
  effect: EffectSystemData;
  affliction: AfflictionSystemData;
  lore: LoreSystemData;
  melee: MeleeSystemData;
  campaignFeature: CampaignFeatureSystemData;
}

const ITEM_LABELS: Record<Pf2eItemType, { ru: string; en: string }> = {
  weapon: { ru: 'Оружие', en: 'Weapon' },
  armor: { ru: 'Броня', en: 'Armor' },
  shield: { ru: 'Щит', en: 'Shield' },
  equipment: { ru: 'Снаряжение', en: 'Equipment' },
  consumable: { ru: 'Расходник', en: 'Consumable' },
  ammo: { ru: 'Боеприпасы', en: 'Ammunition' },
  book: { ru: 'Книга', en: 'Book' },
  backpack: { ru: 'Контейнер / Рюкзак', en: 'Backpack / Container' },
  treasure: { ru: 'Сокровище / Монеты', en: 'Treasure' },
  kit: { ru: 'Набор', en: 'Kit' },
  spell: { ru: 'Заклинание', en: 'Spell' },
  spellcastingEntry: { ru: 'Источник магии', en: 'Spellcasting Entry' },
  feat: { ru: 'Черта', en: 'Feat' },
  ancestry: { ru: 'Родословная', en: 'Ancestry' },
  heritage: { ru: 'Наследие', en: 'Heritage' },
  background: { ru: 'Предыстория', en: 'Background' },
  class: { ru: 'Класс', en: 'Class' },
  deity: { ru: 'Божество', en: 'Deity' },
  action: { ru: 'Действие', en: 'Action' },
  condition: { ru: 'Состояние', en: 'Condition' },
  effect: { ru: 'Эффект', en: 'Effect' },
  affliction: { ru: 'Недуг', en: 'Affliction' },
  lore: { ru: 'Знание', en: 'Lore' },
  melee: { ru: 'Удар существа', en: 'Creature Strike' },
  campaignFeature: { ru: 'Особенность кампании', en: 'Campaign Feature' },
};

export const PF2E_ITEM_DEFINITIONS: readonly ItemTypeDefinition[] = PF2E_ITEM_TYPES.map((type) => {
  const schema = PF2E_ITEM_SCHEMAS[type];
  return {
    type,
    label: ITEM_LABELS[type].ru,
    labelEn: ITEM_LABELS[type].en,
    schema,
    defaults: () => schema.parse({}) as Record<string, unknown>,
  };
});

/**
 * Strongly-typed factory creating a validated `@delve/shared` `ItemDocument` for any of the 23 PF2e item types.
 */
export function createPf2eItem<T extends Pf2eItemType>(
  type: T,
  name: string,
  systemOverrides: Partial<Pf2eItemSystemMap[T]> = {},
  docOverrides: { id?: string; img?: string; gmNotes?: string } = {},
): ItemDocument {
  const schema = PF2E_ITEM_SCHEMAS[type];
  const defaultSlug = type === 'lore' ? slugifyLoreSkill(name) : slugifyPf2e(name);
  const system = schema.parse({
    slug: defaultSlug,
    ...systemOverrides,
  }) as Record<string, unknown>;

  return createDocument(
    'Item',
    {
      name,
      type,
      img: docOverrides.img ?? '',
      gmNotes: docOverrides.gmNotes ?? '',
      system,
    },
    docOverrides.id ? { id: docOverrides.id } : undefined,
  );
}
