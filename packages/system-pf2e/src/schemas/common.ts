import { s, type Infer } from '@delve/shared';
import {
  ATTRIBUTE_ABBREVIATIONS,
  CARRY_TYPES,
  CREATURE_SIZES,
  DAMAGE_CATEGORIES,
  DAMAGE_TYPES,
  PROFICIENCY_RANK_VALUES,
  RARITIES,
  SENSE_ACUITIES,
  SENSE_TYPES,
} from '../constants/index.js';
import { MATERIAL_GRADES } from '../inventory/index.js';
import { MODIFIER_TYPES } from '../rules/modifiers/index.js';

/**
 * Reusable PF2e Remaster sub-schemas built with `@delve/shared` zero-dep DataModel.
 */

export const Pf2eCoinsSchema = s
  .object({
    pp: s.number({ int: true, min: 0 }).default(0),
    gp: s.number({ int: true, min: 0 }).default(0),
    sp: s.number({ int: true, min: 0 }).default(0),
    cp: s.number({ int: true, min: 0 }).default(0),
  })
  .default(() => ({ pp: 0, gp: 0, sp: 0, cp: 0 }));

export const Pf2ePriceSchema = s
  .object({
    value: Pf2eCoinsSchema,
    per: s.number({ int: true, min: 1 }).default(1),
    sizeSensitive: s.boolean().optional(),
  })
  .default(() => ({ value: { pp: 0, gp: 0, sp: 0, cp: 0 }, per: 1 }));

export const Pf2eBulkValueSchema = s
  .union([s.literal('-'), s.literal('L'), s.number({ min: 0 })])
  .default('-');

export const Pf2eTraitsSchema = s
  .object({
    value: s.array(s.string()).default(() => []),
    rarity: s.enum(RARITIES).default('common'),
    otherTags: s.array(s.string()).optional(),
  })
  .default(() => ({ value: [], rarity: 'common' as const }));

export const Pf2ePublicationSchema = s
  .object({
    title: s.string().default(''),
    authors: s.string().default(''),
    license: s.string().default('ORC'),
    remaster: s.boolean().default(true),
  })
  .default(() => ({ title: '', authors: '', license: 'ORC', remaster: true }));
export type Pf2ePublicationData = Infer<typeof Pf2ePublicationSchema>;

export const Pf2eIdentificationSchema = s
  .object({
    status: s.enum(['identified', 'unidentified'] as const).default('identified'),
    unidentified: s
      .object({
        name: s.string().default(''),
        img: s.string().default(''),
        description: s.string().default(''),
      })
      .default(() => ({ name: '', img: '', description: '' })),
  })
  .default(() => ({
    status: 'identified' as const,
    unidentified: { name: '', img: '', description: '' },
  }));

export const Pf2eActorTraitsSchema = s
  .object({
    value: s.array(s.string()).default(() => []),
    rarity: s.enum(RARITIES).default('common'),
    size: s.enum(CREATURE_SIZES).default('med'),
  })
  .default(() => ({ value: [], rarity: 'common' as const, size: 'med' as const }));

export const Pf2eMaterialSchema = s
  .object({
    type: s.string().nullable().default(null),
    grade: s.enum(MATERIAL_GRADES).nullable().default(null),
    effects: s.array(s.string()).optional(),
  })
  .default(() => ({ type: null, grade: null }));

export const Pf2eIwrImmunitySchema = s.object({
  type: s.string({ nonEmpty: true }),
  exceptions: s.array(s.string()).default(() => []),
});

export const Pf2eIwrWeaknessSchema = s.object({
  type: s.string({ nonEmpty: true }),
  value: s.number({ int: true, min: 0 }).default(0),
  exceptions: s.array(s.string()).default(() => []),
});

export const Pf2eIwrResistanceSchema = s.object({
  type: s.string({ nonEmpty: true }),
  value: s.number({ int: true, min: 0 }).default(0),
  exceptions: s.array(s.string()).default(() => []),
  doubleVs: s.array(s.string()).default(() => []),
});

export const Pf2eIwrBlockSchema = s
  .object({
    immunities: s.array(Pf2eIwrImmunitySchema).default(() => []),
    weaknesses: s.array(Pf2eIwrWeaknessSchema).default(() => []),
    resistances: s.array(Pf2eIwrResistanceSchema).default(() => []),
  })
  .default(() => ({ immunities: [], weaknesses: [], resistances: [] }));

export const Pf2eSenseEntrySchema = s.object({
  type: s.union([s.enum(SENSE_TYPES), s.string({ nonEmpty: true })]),
  acuity: s.enum(SENSE_ACUITIES).default('precise'),
  range: s.number({ min: 0 }).nullable().default(null),
});
export type Pf2eSenseEntry = Infer<typeof Pf2eSenseEntrySchema>;

export const Pf2eSpeedsSchema = s
  .object({
    land: s.number({ int: true, min: 0 }).default(25),
    fly: s.number({ int: true, min: 0 }).default(0),
    swim: s.number({ int: true, min: 0 }).default(0),
    climb: s.number({ int: true, min: 0 }).default(0),
    burrow: s.number({ int: true, min: 0 }).default(0),
    notes: s.string().default(''),
  })
  .default(() => ({ land: 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' }));
export type Pf2eSpeeds = Infer<typeof Pf2eSpeedsSchema>;

export const Pf2eAttributesMapSchema = s
  .object({
    str: s.number({ int: true, min: -10, max: 20 }).default(0),
    dex: s.number({ int: true, min: -10, max: 20 }).default(0),
    con: s.number({ int: true, min: -10, max: 20 }).default(0),
    int: s.number({ int: true, min: -10, max: 20 }).default(0),
    wis: s.number({ int: true, min: -10, max: 20 }).default(0),
    cha: s.number({ int: true, min: -10, max: 20 }).default(0),
  })
  .default(() => ({ str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }));
export type Pf2eAttributesMap = Infer<typeof Pf2eAttributesMapSchema>;

export const Pf2eProficiencyRankSchema = s.enum(PROFICIENCY_RANK_VALUES).default(0);

/**
 * Custom modifier entry storable on actors or items (resolved by the PF2e Modifier/Predicate engine).
 */
export const Pf2eCustomModifierSchema = s.object({
  slug: s.string({ nonEmpty: true }),
  label: s.string({ nonEmpty: true }),
  labelRu: s.string().optional(),
  labelEn: s.string().optional(),
  selector: s.string({ nonEmpty: true }),
  modifier: s.number(),
  type: s.enum(MODIFIER_TYPES).default('untyped'),
  ability: s.enum(ATTRIBUTE_ABBREVIATIONS).nullable().default(null),
  predicate: s.array(s.unknown()).default(() => []),
  enabled: s.boolean().default(true),
  stackable: s.boolean().default(false),
  source: s.string().optional(),
  damageType: s.enum(DAMAGE_TYPES).nullable().default(null),
  damageCategory: s.enum(DAMAGE_CATEGORIES).nullable().default(null),
  critical: s.boolean().nullable().default(null),
});
export type Pf2eCustomModifierData = Infer<typeof Pf2eCustomModifierSchema>;

/** Foundry-compatible raw Rule Element array (expanded in Phase 10). */
export const Pf2eRulesArraySchema = s.array(s.record(s.unknown())).default(() => []);

export const Pf2eBaseItemShape = {
  slug: s.string().default(''),
  description: s.string().default(''),
  descriptionEn: s.string().default(''),
  traits: Pf2eTraitsSchema,
  otherTags: s.array(s.string()).optional(),
  rules: Pf2eRulesArraySchema,
  customModifiers: s.array(Pf2eCustomModifierSchema).default(() => []),
  source: s.string().default(''),
  publication: Pf2ePublicationSchema,
};

export const Pf2ePhysicalItemShape = {
  ...Pf2eBaseItemShape,
  level: s.number({ int: true, min: 0, max: 30 }).default(0),
  quantity: s.number({ int: true, min: 0 }).default(1),
  bulk: Pf2eBulkValueSchema,
  wornBulk: Pf2eBulkValueSchema.nullable().default(null),
  stackSize: s.number({ int: true, min: 1 }).default(1),
  /** Size of the creature the item is made for; no value = Medium. */
  size: s.enum(CREATURE_SIZES).optional(),
  /** How it is worn or held (`worncloak`, `held-in-one-hand`); see `usageOf`. */
  usage: s.string().optional(),
  baseItem: s.string().nullable().optional(),
  specific: s.boolean().optional(),
  subitems: s.array(s.record(s.unknown())).optional(),
  price: Pf2ePriceSchema,
  carryType: s.enum(CARRY_TYPES).default('worn'),
  /** Hands on a held item: 1 or 2. */
  handsHeld: s.number({ int: true, min: 0, max: 2 }).optional(),
  /** Made for the day: crafted by an alchemist, summoned; gone after the daily preparations. */
  temporary: s.boolean().optional(),
  containerId: s.string().nullable().default(null),
  /** Lies in its slot; for what has no slot see `isEquipped`. */
  equipped: s.boolean().default(false),
  invested: s.boolean().default(false),
  identified: s.boolean().default(true),
  unidentified: s.boolean().optional(),
  identification: Pf2eIdentificationSchema,
  material: Pf2eMaterialSchema,
  hardness: s.number({ int: true, min: 0 }).default(0),
  hp: s
    .object({
      value: s.number({ int: true, min: 0 }).default(0),
      max: s.number({ int: true, min: 0 }).default(0),
    })
    .default(() => ({ value: 0, max: 0 })),
};
