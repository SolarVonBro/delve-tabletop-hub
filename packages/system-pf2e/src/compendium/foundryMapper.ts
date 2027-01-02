import {
  ACTION_TYPES,
  ARMOR_ITEM_CATEGORIES,
  ARMOR_GROUPS,
  ATTRIBUTE_ABBREVIATIONS,
  CONSUMABLE_CATEGORIES,
  CARRY_TYPES,
  CREATURE_SIZES,
  DAMAGE_CATEGORIES,
  DAMAGE_TYPES,
  FEAT_CATEGORIES,
  MAGIC_TRADITIONS,
  RARITIES,
  SAVE_TYPES,
  SENSE_ACUITIES,
  SPELLCASTING_TYPES,
  SPELL_PASSIVE_DEFENSES,
  WEAPON_CATEGORIES,
  TREASURE_CATEGORIES,
  WEAPON_GROUPS,
  isCoreSkillSlug,
  slugifyLoreSkill,
  slugifyPf2e,
  type MagicTradition,
  type Rarity,
} from '../constants/index.js';
import { normalizeConditionSlug } from '../conditions/catalog.js';
import { adjustedFeat } from '../feats/featData.js';
import { normalizeAmmoType } from '../inventory/ammoTypes.js';
import { MATERIAL_GRADES } from '../inventory/materials.js';
import { REINFORCING_RUNES, RESILIENT_RUNES, STRIKING_RUNES } from '../inventory/runes.js';
import { DAMAGE_KINDS, DAMAGE_MATERIALS } from '../damage/values.js';
import type { Pf2eItemType } from '../schemas/index.js';
import { extractEntryFacets } from './facets.js';
import type { CompendiumCategory, Pf2eCompendiumEntry, Pf2eEmbeddedItem } from './types.js';

/**
 * Maps raw `foundryvtt/pf2e` pack documents onto Delve PF2e data models.
 *
 * Foundry keeps most scalars wrapped (`level.value`, `bulk.value`, `price.value.gp`, keyed
 * `damageRolls` objects, NPC `abilities.str.mod`); Delve schemas are flat and validated, so a raw
 * Foundry `system` cannot be passed through. Every value is coerced against the Delve enums here —
 * the compendium build validates the result by instantiating each entry.
 */

type Raw = Record<string, unknown>;

/** Russian names and texts from combined Delve Wiki + Babele (`pf2ru-translation`) layers. */
export interface FoundryRuOverlay {
  /** Foundry `_id` of an item, spell, condition or effect -> Russian name / description. */
  readonly byId?: ReadonlyMap<string, RuText>;
  /** Foundry `_id` of an NPC -> Russian name, notes and per-ability names. */
  readonly npcById?: ReadonlyMap<string, RuNpcText>;
  /** Bestiary glossary ability slug -> Russian name / description (Darkvision, Attack of Opportunity…). */
  readonly abilityBySlug?: ReadonlyMap<string, RuText>;
  /** Babele pack translations keyed by `${canonicalPack}::${nameEnLower}`. */
  readonly babeleByPackAndName?: ReadonlyMap<string, RuBabeleEntry>;
  /** Babele fallback keyed by `${nameEnLower}` when the same entry appears in another pack. */
  readonly babeleByName?: ReadonlyMap<string, RuBabeleEntry>;
  /** The same of actors alone: a creature called Balance is not the action of that name. */
  readonly babeleActorByName?: ReadonlyMap<string, RuBabeleEntry>;
  /** Russian names of the lore skills of backgrounds and creatures, by English name. */
  readonly loreNames?: ReadonlyMap<string, string>;
}

export interface RuText {
  readonly name?: string;
  readonly desc?: string;
}

/**
 * The first translation that is not cut short: the glossary of the wiki ends long texts with an ellipsis.
 * A cut one is still better than none.
 */
const wholeText = (...texts: readonly (string | undefined)[]): string | undefined =>
  texts.find((text) => text && !/…\s*$/.test(text)) ?? texts.find(Boolean);

export interface RuNpcText extends RuText {
  /** English ability / strike name -> Russian name. */
  readonly itemNames?: ReadonlyMap<string, string>;
}

export interface RuBabeleEntry extends RuText {
  readonly disable?: string;
  readonly routine?: string;
  readonly reset?: string;
  readonly stealthDetails?: string;
  readonly blurb?: string;
  readonly items?: ReadonlyMap<string, RuText>;
}

export interface FoundryMapContext {
  /** Pack folder the document came from (`pathfinder-monster-core`, `spells`…). */
  readonly pack: string;
  readonly overlay?: FoundryRuOverlay;
}

/** Foundry document types that become compendium entries. */
export const FOUNDRY_ITEM_TYPES: ReadonlySet<string> = new Set([
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'book',
  'ammo',
  'backpack',
  'treasure',
  'kit',
  'spell',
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
  'campaignFeature',
]);

/** Canonicalizes Foundry pack folder names <-> Babele pack file names (`spells` <-> `spells-srd`). */
export const FOUNDRY_PACK_ALIASES: Readonly<Record<string, string>> = {
  actionspf2e: 'actions',
  ancestryfeatures: 'ancestry-features',
  classfeatures: 'class-features',
  conditionitems: 'conditions',
  'equipment-srd': 'equipment',
  'fall-of-plaguestone-bestiary': 'fall-of-plaguestone',
  'feats-srd': 'feats',
  'pf2e-macros': 'macros',
  'spells-srd': 'spells',
};

export function canonicalFoundryPack(pack: string): string {
  const key = pack.trim().toLowerCase();
  return FOUNDRY_PACK_ALIASES[key] ?? key;
}

export const FOUNDRY_ACTOR_TYPES: ReadonlySet<string> = new Set([
  'npc',
  'hazard',
  'vehicle',
  'familiar',
]);

/** Licenses under which Foundry marks open game content; anything else is skipped. */
export const OPEN_CONTENT_LICENSES: ReadonlySet<string> = new Set(['ORC', 'OGL']);

// ---------------------------------------------------------------------------
// Scalar helpers
// ---------------------------------------------------------------------------

function obj(v: unknown): Raw {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {};
}

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

function num(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

function int(v: unknown, fallback = 0, min = -Infinity, max = Infinity): number {
  const n = Math.trunc(num(v, fallback));
  return Math.min(max, Math.max(min, n));
}

function oneOf<T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly unknown[]).includes(v) ? (v as T) : fallback;
}

function oneOfOrNull<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return (allowed as readonly unknown[]).includes(v) ? (v as T) : null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];
}

function wrapped(v: unknown): unknown {
  return v && typeof v === 'object' && 'value' in (v as Raw) ? (v as Raw).value : v;
}

function rulesOf(sys: Raw): Record<string, unknown>[] {
  return Array.isArray(sys.rules)
    ? (sys.rules.filter((r) => r && typeof r === 'object') as Record<string, unknown>[])
    : [];
}

function rarityOf(traits: Raw): Rarity {
  return oneOf(traits.rarity, RARITIES, 'common');
}

function traitsOf(sys: Raw): { value: string[]; rarity: Rarity } {
  const t = obj(sys.traits);
  return { value: strings(t.value), rarity: rarityOf(t) };
}

function sizeOf(traits: Raw, fallback: (typeof CREATURE_SIZES)[number] = 'med') {
  return oneOf(wrapped(traits.size), CREATURE_SIZES, fallback);
}

function publicationOf(sys: Raw): Raw {
  return obj(sys.publication ?? obj(sys.details).publication);
}

function sourceOf(sys: Raw): string {
  return str(publicationOf(sys).title) || 'Pathfinder Second Edition';
}

function levelOf(sys: Raw): number {
  const raw = wrapped(sys.level) ?? wrapped(obj(sys.details).level);
  return int(raw, 0, -1, 30);
}

function coinsOf(v: unknown): { pp: number; gp: number; sp: number; cp: number } {
  const o = obj(v);
  return {
    pp: int(o.pp, 0, 0),
    gp: int(o.gp, 0, 0),
    sp: int(o.sp, 0, 0),
    cp: int(o.cp, 0, 0),
  };
}

function priceOf(sys: Raw) {
  const p = obj(sys.price);
  return {
    value: coinsOf(p.value),
    per: int(p.per, 1, 1),
    ...(p.sizeSensitive === false ? { sizeSensitive: false } : {}),
  };
}

function priceCopper(sys: Raw): number {
  const c = coinsOf(obj(sys.price).value);
  return c.pp * 1000 + c.gp * 100 + c.sp * 10 + c.cp;
}

function bulkOf(v: unknown): '-' | 'L' | number {
  const b = num(wrapped(v), 0);
  if (b <= 0) return '-';
  if (b < 1) return 'L';
  return Math.round(b);
}

/** `bulk` is what an item weighs put away, `wornBulk` what it weighs in use, when that is different. */
function weightOf(sys: Raw): Raw {
  const { value, heldOrStowed } = obj(sys.bulk);
  const inUse = bulkOf(sys.bulk);
  if (typeof heldOrStowed !== 'number' || heldOrStowed === value) return { bulk: inUse };
  return { bulk: bulkOf(heldOrStowed), wornBulk: inUse };
}

const isOwnSize = (size: unknown): boolean =>
  size !== 'med' && (CREATURE_SIZES as readonly unknown[]).includes(size);

/** Where a creature of the bestiary or a ready character has the item. */
function placeOf(sys: Raw): Raw {
  const { carryType, handsHeld, inSlot, invested } = obj(sys.equipped);
  const place = oneOfOrNull(carryType, CARRY_TYPES);
  return {
    ...(place && place !== 'worn' ? { carryType: place } : {}),
    ...(place === 'held' ? { handsHeld: int(handsHeld, 1, 1, 2), equipped: true } : {}),
    ...(place === 'worn' && inSlot === true ? { equipped: true } : {}),
    ...(invested === true ? { invested: true } : {}),
    ...(str(sys.containerId) ? { containerId: str(sys.containerId) } : {}),
  };
}

function physicalBase(sys: Raw) {
  const material = obj(sys.material);
  const materialEffects = strings(material.effects);
  const hp = obj(sys.hp);
  const ident = obj(sys.identification);
  const unid = obj(ident.unidentified);
  const isUnid = ident.status === 'unidentified';
  const rawSubitems = Array.isArray(sys.subitems) ? sys.subitems.map(obj) : [];
  const subitems = rawSubitems
    .map((sub) => {
      const subType = str(sub.type);
      const subName = str(sub.name) || subType;
      const mapped = mapFoundryActorItem(subType, subName, obj(sub.system));
      if (!mapped) return null;
      const subImg = validPf2eImg(sub.img);
      return {
        ...(str(sub._id) ? { id: str(sub._id) } : {}),
        name: subName,
        type: mapped.type,
        ...(subImg ? { img: subImg } : {}),
        system: mapped.system,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return {
    level: int(wrapped(sys.level), 0, 0, 30),
    quantity: int(sys.quantity, 1, 0),
    ...weightOf(sys),
    ...placeOf(sys),
    price: priceOf(sys),
    ...(isOwnSize(sys.size) ? { size: sys.size } : {}),
    ...(str(wrapped(sys.usage)) ? { usage: str(wrapped(sys.usage)) } : {}),
    ...(str(sys.baseItem) ? { baseItem: str(sys.baseItem) } : {}),
    ...(sys.specific ? { specific: true } : {}),
    ...(subitems.length > 0 ? { subitems } : {}),
    ...(isUnid
      ? {
          identified: false,
          unidentified: true,
          identification: {
            status: 'unidentified',
            unidentified: {
              name: str(unid.name),
              img: validPf2eImg(unid.img) ?? '',
              description: str(obj(obj(unid.data).description).value),
            },
          },
        }
      : {}),
    ...apexOf(sys),
    material: {
      type: str(material.type) || null,
      grade: oneOfOrNull(material.grade, MATERIAL_GRADES),
      ...(materialEffects.length > 0 ? { effects: materialEffects } : {}),
    },
    hardness: int(sys.hardness, 0, 0),
    hp: { value: int(hp.value, 0, 0), max: int(hp.max, 0, 0) },
  };
}

function actionsCount(v: unknown): number | null {
  const n = num(wrapped(v), 0);
  return n >= 1 && n <= 3 ? Math.trunc(n) : null;
}

/** Boosts or flaws of an ancestry or a background, with the choices of an imported character. */
function attributeSlotsOf(v: unknown): Raw[] {
  return Object.values(obj(v))
    .map((raw) => ({
      value: strings(obj(raw).value).filter(isAttribute),
      selected: obj(raw).selected,
    }))
    .filter(({ value }) => value.length > 0)
    .map(({ value, selected }) => ({
      value,
      selected: value.length > 1 ? (value.find((a) => a === selected) ?? null) : null,
    }));
}

/** An apex item: the attribute it raises, and whether it is the one that does. */
function apexOf(sys: Raw): Raw {
  const { attribute, selected } = obj(sys.apex);
  return isAttribute(str(attribute)) ? { apex: { attribute, selected: selected === true } } : {};
}

function isAttribute(a: string): boolean {
  return (ATTRIBUTE_ABBREVIATIONS as readonly string[]).includes(a);
}

function iwrOf(attrs: Raw) {
  const exceptions = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const list = (v: unknown) => (Array.isArray(v) ? v.map(obj) : []);
  return {
    immunities: list(attrs.immunities)
      .filter((i) => str(i.type))
      .map((i) => ({ type: str(i.type), exceptions: exceptions(i.exceptions) })),
    weaknesses: list(attrs.weaknesses)
      .filter((i) => str(i.type))
      .map((i) => ({
        type: str(i.type),
        value: int(i.value, 0, 0),
        exceptions: exceptions(i.exceptions),
      })),
    resistances: list(attrs.resistances)
      .filter((i) => str(i.type))
      .map((i) => ({
        type: str(i.type),
        value: int(i.value, 0, 0),
        exceptions: exceptions(i.exceptions),
        doubleVs: exceptions(i.doubleVs),
      })),
  };
}

// ---------------------------------------------------------------------------
// Item systems
// ---------------------------------------------------------------------------

const DIE_SIZES = ['d4', 'd6', 'd8', 'd10', 'd12'] as const;
const AREA_TYPES = ['burst', 'cone', 'emanation', 'line', 'square'] as const;
const EFFECT_UNITS = ['rounds', 'minutes', 'hours', 'days', 'encounter', 'unlimited'] as const;
const EFFECT_EXPIRY = ['turn-start', 'turn-end', 'round-end'] as const;
const ACTION_CATEGORIES = ['interaction', 'defensive', 'offensive', 'familiar'] as const;

function handsOf(sys: Raw): '0' | '1' | '1+' | '2' {
  const usage = str(wrapped(sys.usage));
  if (usage === 'held-in-two-hands') return '2';
  if (usage === 'held-in-one-plus-hands') return '1+';
  if (usage === 'worngloves' || usage === 'worn') return '0';
  return '1';
}

/** The melee form of a combination weapon. */
function meleeUsageOf(sys: Raw): Raw {
  const usage = obj(sys.meleeUsage);
  const damage = obj(usage.damage);
  const die = oneOfOrNull(damage.die, DIE_SIZES);
  return die
    ? {
        meleeUsage: {
          damage: { die, type: oneOf(damage.type, DAMAGE_TYPES, 'bludgeoning') },
          group: oneOfOrNull(usage.group, WEAPON_GROUPS),
          traits: strings(usage.traits),
        },
      }
    : {};
}

/** Forms of a modular weapon that differ from the usual three damage types. */
function modularOf(sys: Raw): Raw {
  const { modular } = obj(obj(sys.traits).config);
  return Array.isArray(modular)
    ? {
        modular: modular.map(obj).map((form) => ({
          damageType: oneOf(form.damageType, DAMAGE_TYPES, 'bludgeoning'),
          traits: strings(form.traits),
        })),
      }
    : {};
}

const weaponRunesOf = (raw: unknown): Raw => {
  const runes = obj(raw);
  return {
    potency: int(runes.potency, 0, 0, 4),
    striking: STRIKING_RUNES[int(runes.striking, 0, 0, STRIKING_RUNES.length - 1)] ?? '',
    property: strings(runes.property),
  };
};

function weaponSystem(sys: Raw): Raw {
  const damage = obj(sys.damage);
  const persistent = obj(damage.persistent);
  const range = num(sys.range, 0);
  return {
    ...physicalBase(sys),
    category: oneOf(sys.category, WEAPON_CATEGORIES, 'simple'),
    group: oneOfOrNull(sys.group, WEAPON_GROUPS),
    bonus: { value: int(wrapped(sys.bonus), 0) },
    bonusDamage: { value: int(wrapped(sys.bonusDamage), 0) },
    splashDamage: { value: int(wrapped(sys.splashDamage), 0, 0) },
    ...(obj(sys.usage).canBeAmmo === true ? { canBeAmmo: true } : {}),
    damage: {
      dice: int(damage.dice, 1, 0, 12),
      die: oneOfOrNull(damage.die, DIE_SIZES),
      damageType: oneOf(damage.damageType, DAMAGE_TYPES, 'bludgeoning'),
      persistent:
        num(persistent.number, 0) > 0
          ? {
              number: int(persistent.number, 1, 1),
              faces: num(persistent.faces, 0) > 0 ? int(persistent.faces, 4) : null,
              type: oneOf(persistent.type, DAMAGE_TYPES, 'untyped'),
            }
          : null,
    },
    range: range > 0 ? Math.trunc(range) : null,
    reload: str(wrapped(sys.reload)) || '-',
    baseItem: str(sys.baseItem) || null,
    ammo: sys.ammo
      ? {
          baseType: normalizeAmmoType(str(obj(sys.ammo).baseType)) || null,
          builtIn: obj(sys.ammo).builtIn === true,
          capacity:
            typeof obj(sys.ammo).capacity === 'number' ? int(obj(sys.ammo).capacity, 1, 1) : null,
        }
      : null,
    expend: typeof sys.expend === 'number' ? int(sys.expend, 1, 0) : null,
    hands: handsOf(sys),
    ...meleeUsageOf(sys),
    ...modularOf(sys),
    runes: weaponRunesOf(sys.runes),
  };
}

function armorSystem(sys: Raw): Raw {
  const runes = obj(sys.runes);
  return {
    ...physicalBase(sys),
    category: oneOf(sys.category, ARMOR_ITEM_CATEGORIES, 'light'),
    group: oneOfOrNull(sys.group, ARMOR_GROUPS),
    baseItem: str(sys.baseItem) || null,
    acBonus: int(sys.acBonus, 0, 0, 12),
    dexCap: int(sys.dexCap, 5, 0, 10),
    checkPenalty: int(sys.checkPenalty, 0, -10, 0),
    speedPenalty: int(sys.speedPenalty, 0, -30, 0),
    // A threshold of 0 is still one: a weak wearer does not meet it
    strength: typeof sys.strength === 'number' ? int(sys.strength, 0, -5, 10) : null,
    runes: {
      potency: int(runes.potency, 0, 0, 4),
      resilient: RESILIENT_RUNES[int(runes.resilient, 0, 0, RESILIENT_RUNES.length - 1)] ?? '',
      property: strings(runes.property),
    },
  };
}

function shieldSystem(sys: Raw): Raw {
  const hp = obj(sys.hp);
  const max = int(hp.max, 1, 1);
  const runes = obj(sys.runes);
  return {
    ...physicalBase(sys),
    baseItem: str(sys.baseItem) || null,
    ...(Object.keys(obj(obj(sys.traits).integrated)).length > 0
      ? { integrated: { runes: weaponRunesOf(obj(obj(sys.traits).integrated).runes) } }
      : {}),
    acBonus: int(sys.acBonus, 2, 0, 6),
    speedPenalty: int(sys.speedPenalty, 0, -30, 0),
    hardness: int(sys.hardness, 0, 0),
    hp: { value: int(hp.value, max, 0), max },
    runes: {
      reinforcing:
        REINFORCING_RUNES[int(runes.reinforcing, 0, 0, REINFORCING_RUNES.length - 1)] ?? '',
    },
  };
}

const usesOf = (sys: Raw): Raw => {
  const uses = obj(sys.uses);
  const max = int(uses.max, 1, 1);
  return { value: int(uses.value, max, 0), max, autoDestroy: uses.autoDestroy !== false };
};

const ammoSystem = (sys: Raw): Raw => ({
  ...physicalBase(sys),
  baseItem: normalizeAmmoType(str(sys.baseItem)) || null,
  craftableAs: Array.isArray(sys.craftableAs) ? strings(sys.craftableAs) : null,
  uses: usesOf(sys),
});

const bookSystem = (sys: Raw): Raw => ({
  ...physicalBase(sys),
  category: oneOf(sys.category, ['formula', 'spell'] as const, 'formula'),
  capacity: int(sys.capacity, 0, 0),
  contents: strings(sys.contents),
});

const SPELL_SOURCE = /^Compendium\.pf2e\.[\w-]+\.Item\.([A-Za-z0-9]{16})$/;

/** The spell of a scroll or a wand, with the entry it was copied from. */
function heldSpellOf(raw: Raw): Raw | null {
  if (raw.type !== 'spell') return null;
  const name = str(raw.name) || 'Spell';
  const mapped = mapFoundryActorItem('spell', name, obj(raw.system));
  if (!mapped) return null;
  const { entryId: _, ...system } = mapped.system;
  const img = validPf2eImg(raw.img);
  const sourceId = str(obj(raw._stats).compendiumSource) || str(obj(obj(raw.flags).core).sourceId);
  return {
    name,
    ...(img ? { img } : {}),
    type: 'spell',
    system,
    ...(SPELL_SOURCE.test(sourceId) ? { flags: { core: { sourceId } } } : {}),
  };
}

function consumableSystem(sys: Raw): Raw {
  const damage = obj(sys.damage);
  const spell = heldSpellOf(obj(sys.spell));
  return {
    ...physicalBase(sys),
    category: oneOf(sys.category, CONSUMABLE_CATEGORIES, 'other'),
    uses: usesOf(sys),
    ...(spell ? { spell } : {}),
    damage: str(damage.formula)
      ? {
          formula: str(damage.formula),
          type: oneOf(damage.type, DAMAGE_TYPES, 'untyped'),
          kind: oneOf(damage.kind, DAMAGE_KINDS, 'damage'),
        }
      : null,
  };
}

function backpackSystem(sys: Raw): Raw {
  const bulk = obj(sys.bulk);
  return {
    ...physicalBase(sys),
    wornBulk: null,
    ...weightOf(sys),
    usage: str(wrapped(sys.usage)) || 'worn',
    stowing: sys.stowing !== false,
    bulkCapacity: Math.max(0, num(bulk.capacity, 4)),
    bulkReduction: Math.max(0, num(bulk.ignored, 0)),
  };
}

function treasureSystem(sys: Raw): Raw {
  const category = oneOfOrNull(sys.category, TREASURE_CATEGORIES);
  return {
    ...physicalBase(sys),
    category,
    stackGroup: category === 'coin' ? 'coins' : category === 'gem' ? 'gems' : null,
  };
}

function kitSystem(sys: Raw): Raw {
  const out: Array<{ uuid: string; name: string; quantity: number; parent: number | null }> = [];
  const walk = (items: unknown, parent: number | null) => {
    for (const raw of Object.values(obj(items))) {
      const it = obj(raw);
      const name = str(it.name);
      if (!name) continue;
      const index = out.push({
        uuid: str(it.uuid),
        name,
        quantity: int(it.quantity, 1, 1),
        parent,
      });
      if (it.isContainer) walk(it.items, index - 1);
    }
  };
  walk(sys.items, null);
  return { price: priceOf(sys), items: out };
}

const areaOf = (raw: unknown): Raw | null => {
  const area = obj(raw);
  const type = oneOfOrNull(area.type, AREA_TYPES);
  const details = str(area.details);
  return type
    ? { type, value: Math.max(0, num(area.value, 5)), ...(details ? { details } : {}) }
    : null;
};

/** Keys of a damage part that the source really has: a layer changes only those. */
function damagePartOf(raw: Raw): Raw {
  return {
    ...('formula' in raw ? { formula: str(raw.formula).trim() || '0' } : {}),
    ...('type' in raw ? { type: oneOf(raw.type, DAMAGE_TYPES, 'untyped') } : {}),
    ...('category' in raw ? { category: oneOfOrNull(raw.category, DAMAGE_CATEGORIES) } : {}),
    ...('materials' in raw
      ? { materials: strings(raw.materials).filter((m) => oneOfOrNull(m, DAMAGE_MATERIALS)) }
      : {}),
    ...('kinds' in raw
      ? { kinds: strings(raw.kinds).filter((k) => oneOfOrNull(k, DAMAGE_KINDS)) }
      : {}),
    ...('applyMod' in raw ? { applyMod: raw.applyMod === true } : {}),
  };
}

const defenseOf = (raw: unknown): Raw => {
  const defense = obj(raw);
  const save = obj(defense.save);
  return {
    defenseSave: oneOfOrNull(save.statistic, SAVE_TYPES),
    basicSave: Boolean(save.basic),
    defensePassive: oneOfOrNull(obj(defense.passive).statistic, SPELL_PASSIVE_DEFENSES),
  };
};

/** `kind` is what the spell itself has: a variant may name only the parts it changes. */
function spellHeighteningOf(raw: unknown, kind?: unknown): Raw | null {
  const heightening = obj(raw);
  const type = heightening.type ?? (Object.keys(heightening).length > 0 ? kind : null);
  if (type === 'interval') {
    return {
      type,
      ...('interval' in heightening || kind === undefined
        ? { interval: int(heightening.interval, 1, 1) }
        : {}),
      ...(num(heightening.area, 0) > 0 ? { area: num(heightening.area, 0) } : {}),
      damage: Object.fromEntries(
        Object.entries(obj(heightening.damage)).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      ),
    };
  }
  if (type !== 'fixed') return null;
  return {
    type,
    levels: Object.fromEntries(
      Object.entries(obj(heightening.levels)).map(([rank, layer]) => [
        rank,
        spellLayerOf(obj(layer)),
      ]),
    ),
  };
}

/** What a higher rank or a variant of a spell changes. */
function spellLayerOf(raw: Raw, heighteningType?: unknown): Raw {
  const duration = obj(raw.duration);
  return {
    ...('target' in raw ? { target: str(wrapped(raw.target)) } : {}),
    ...('range' in raw ? { range: str(wrapped(raw.range)) } : {}),
    ...('time' in raw ? { time: str(wrapped(raw.time)) || '2' } : {}),
    ...('value' in duration ? { duration: str(duration.value) } : {}),
    ...('sustained' in duration ? { sustained: Boolean(duration.sustained) } : {}),
    ...('area' in raw ? { area: areaOf(raw.area) } : {}),
    ...(Array.isArray(obj(raw.traits).value) ? { traits: strings(obj(raw.traits).value) } : {}),
    ...('defense' in raw ? defenseOf(raw.defense) : {}),
    ...('damage' in raw
      ? {
          damage: Object.fromEntries(
            Object.entries(obj(raw.damage)).map(([id, part]) =>
              id.startsWith('-=')
                ? [id.slice(2), null]
                : [id, part ? damagePartOf(obj(part)) : null],
            ),
          ),
        }
      : {}),
    ...('heightening' in raw
      ? { heightening: spellHeighteningOf(raw.heightening, heighteningType ?? null) }
      : {}),
  };
}

function spellSystem(sys: Raw, traits: string[]): Raw {
  const ritual = obj(sys.ritual);
  const rank = int(wrapped(sys.level), 1, 1, 10);
  const cost = str(wrapped(sys.cost));
  const requirements = str(sys.requirements);
  return {
    rank,
    traditions: strings(obj(sys.traits).traditions).filter((t) =>
      (MAGIC_TRADITIONS as readonly string[]).includes(t),
    ),
    time: str(wrapped(sys.time)) || '2',
    range: str(wrapped(sys.range)),
    area: areaOf(sys.area),
    target: str(wrapped(sys.target)),
    ...(cost ? { cost } : {}),
    ...(requirements ? { requirements } : {}),
    duration: str(wrapped(sys.duration)),
    sustained: Boolean(obj(sys.duration).sustained),
    ...defenseOf(sys.defense),
    isCantrip: traits.includes('cantrip'),
    isFocus: traits.includes('focus'),
    isRitual: sys.ritual != null || traits.includes('ritual'),
    damage: Object.fromEntries(
      Object.entries(obj(sys.damage)).map(([id, part]) => [
        id,
        {
          formula: '0',
          type: 'untyped',
          category: null,
          materials: [],
          ...damagePartOf(obj(part)),
        },
      ]),
    ),
    heightening: spellHeighteningOf(sys.heightening),
    variants: Object.entries(obj(sys.overlays))
      .map(([id, raw]) => ({ id, overlay: obj(raw) }))
      .filter(({ overlay }) => overlay.overlayType === 'override')
      .map(({ id, overlay }) => ({
        id,
        name: str(overlay.name),
        sort: int(overlay.sort, 0),
        system: spellLayerOf(obj(overlay.system), obj(sys.heightening).type),
      })),
    counteraction: sys.counteraction === true,
    ritual: sys.ritual
      ? {
          primary: str(obj(ritual.primary).check),
          secondary: str(obj(ritual.secondary).checks),
          casters: int(obj(ritual.secondary).casters, 0, 0),
        }
      : null,
    entryId: str(wrapped(sys.location)) || null,
    ...spellLocationOf(obj(sys.location)),
  };
}

/** How the owner of the spell knows it: its rank, signature mark and uses. */
function spellLocationOf(location: Raw): Raw {
  const heightened = int(location.heightenedLevel, 0, 0, 10);
  const uses = obj(location.uses);
  const max = int(uses.max, 0, 0);
  return {
    ...(heightened > 0 ? { heightenedRank: heightened } : {}),
    ...(location.signature === true ? { signature: true } : {}),
    ...(max > 0 ? { uses: { value: int(uses.value, max, 0, max), max } } : {}),
  };
}

/** The effect an action or feat puts on its user (`system.selfEffect`). */
function selfEffectOf(sys: Raw): Raw {
  const effect = obj(sys.selfEffect);
  const uuid = str(effect.uuid);
  return uuid ? { selfEffect: { uuid, name: str(effect.name) } } : {};
}

/** `items` of an ancestry, a background or a class, by level. */
const givenItemsOf = (sys: Raw): Raw[] =>
  Object.values(obj(sys.items))
    .map(obj)
    .filter((it) => str(it.uuid))
    .map((it) => ({ uuid: str(it.uuid), name: str(it.name), level: int(it.level, 1, 0, 20) }))
    .sort((a, b) => a.level - b.level);

/** `system.subfeatures`, only the parts that say something. */
function subfeaturesOf(raw: Raw): Raw {
  const out: Raw = {};
  const keyOptions = strings(raw.keyOptions).filter(isAttribute);
  if (keyOptions.length > 0) out.keyOptions = keyOptions;
  const languages = obj(raw.languages);
  const [slots, granted] = [int(languages.slots, 0, 0), strings(languages.granted)];
  if (slots > 0 || granted.length > 0) out.languages = { slots, granted };
  const proficiencies = Object.entries(obj(raw.proficiencies)).map(([slug, value]) => {
    const attribute = str(obj(value).attribute);
    return [
      slug,
      { rank: rankOf(obj(value).rank, 1), attribute: isAttribute(attribute) ? attribute : null },
    ] as const;
  });
  if (proficiencies.length > 0) out.proficiencies = Object.fromEntries(proficiencies);
  const senses = Object.entries(obj(raw.senses)).map(([type, value]) => {
    const sense = obj(value);
    const range = num(sense.range, 0);
    const special = obj(sense.special);
    const clauses = ['ancestry', 'llv', 'second'].filter((key) => special[key] === true);
    return [
      type,
      {
        acuity: oneOf(sense.acuity, SENSE_ACUITIES, 'precise'),
        range: range > 0 ? Math.trunc(range) : null,
        special: clauses.length > 0 ? Object.fromEntries(clauses.map((key) => [key, true])) : null,
      },
    ] as const;
  });
  if (senses.length > 0) out.senses = Object.fromEntries(senses);
  const suppressed = strings(raw.suppressedFeatures);
  if (suppressed.length > 0) out.suppressedFeatures = suppressed;
  return out;
}

function featSystem(sys: Raw): Raw {
  const maxTakable = num(sys.maxTakable, 1);
  const subfeatures = subfeaturesOf(obj(sys.subfeatures));
  return {
    category: oneOf(
      adjustedFeat(str(sys.category), traitsOf(sys).value).category,
      FEAT_CATEGORIES,
      'general',
    ),
    level: int(wrapped(sys.level), 1, 0, 20),
    prerequisites: (Array.isArray(wrapped(sys.prerequisites))
      ? (wrapped(sys.prerequisites) as unknown[])
      : []
    )
      .map((p) => str(obj(p).value))
      .filter(Boolean),
    actionType: oneOf(wrapped(sys.actionType), ACTION_TYPES, 'passive'),
    actions: actionsCount(sys.actions),
    maxTakable: Number.isFinite(maxTakable) && maxTakable >= 1 ? Math.trunc(maxTakable) : null,
    onlyLevel1: Boolean(sys.onlyLevel1),
    frequency: frequencyOf(sys),
    ...(Object.keys(subfeatures).length > 0 ? { subfeatures } : {}),
    ...selfEffectOf(sys),
  };
}

function ancestrySystem(sys: Raw): Raw {
  const voluntary = obj(sys.voluntary);
  const vision = str(sys.vision);
  const senses =
    vision === 'darkvision' || vision === 'low-light-vision'
      ? [{ type: vision, acuity: 'precise', range: null }]
      : [];
  return {
    hp: int(sys.hp, 8, 1, 20),
    size: oneOf(sys.size, CREATURE_SIZES, 'med'),
    reach: int(sys.reach, 5, 0),
    speed: int(sys.speed, 25, 0),
    boosts: attributeSlotsOf(sys.boosts),
    flaws: attributeSlotsOf(sys.flaws),
    ...(Array.isArray(sys.alternateAncestryBoosts)
      ? {
          alternateAncestryBoosts: strings(sys.alternateAncestryBoosts)
            .filter(isAttribute)
            .slice(0, 2),
        }
      : {}),
    ...(strings(voluntary.flaws).length > 0 || voluntary.legacy === true
      ? {
          voluntary: {
            legacy: voluntary.legacy === true,
            boost: isAttribute(str(voluntary.boost)) ? voluntary.boost : null,
            flaws: strings(voluntary.flaws).filter(isAttribute),
          },
        }
      : {}),
    languages: strings(obj(sys.languages).value),
    additionalLanguagesCount: int(obj(sys.additionalLanguages).count, 0, 0),
    ...(strings(obj(sys.additionalLanguages).value).length > 0
      ? { additionalLanguages: strings(obj(sys.additionalLanguages).value) }
      : {}),
    senses,
    items: givenItemsOf(sys),
  };
}

function backgroundSystem(sys: Raw): Raw {
  const trained = obj(sys.trainedSkills);
  return {
    boosts: attributeSlotsOf(sys.boosts),
    trainedSkills: strings(trained.value),
    trainedLore: strings(trained.lore).filter((name) => name.trim()),
    items: givenItemsOf(sys),
  };
}

const RANKS = [0, 1, 2, 3, 4] as const;

function rankOf(v: unknown, fallback: (typeof RANKS)[number]) {
  return oneOf(int(v, fallback, 0, 4), RANKS, fallback);
}

const levelsOf = (raw: unknown): number[] => {
  const { value } = obj(raw);
  const list = Array.isArray(value) ? value.map((v) => int(v, 0, 0, 20)).filter((v) => v > 0) : [];
  return [...new Set(list)].sort((a, b) => a - b);
};

function classSystem(sys: Raw): Raw {
  const saves = obj(sys.savingThrows);
  const attacks = obj(sys.attacks);
  const defenses = obj(sys.defenses);
  const keys = strings(obj(sys.keyAbility).value).filter(isAttribute);
  const { selected } = obj(sys.keyAbility);
  return {
    hp: int(sys.hp, 8, 4, 16),
    keyAbilityOptions: keys.length > 0 ? keys : ['str'],
    ...(isAttribute(str(selected)) ? { keyAbility: selected } : {}),
    perception: rankOf(sys.perception, 1),
    savingThrows: {
      fortitude: rankOf(saves.fortitude, 1),
      reflex: rankOf(saves.reflex, 1),
      will: rankOf(saves.will, 1),
    },
    attacks: {
      simple: rankOf(attacks.simple, 1),
      martial: rankOf(attacks.martial, 0),
      advanced: rankOf(attacks.advanced, 0),
      unarmed: rankOf(attacks.unarmed, 1),
      ...(str(obj(attacks.other).name) || int(obj(attacks.other).rank, 0) > 0
        ? {
            other: {
              name: str(obj(attacks.other).name),
              rank: rankOf(obj(attacks.other).rank, 0),
            },
          }
        : {}),
    },
    defenses: {
      unarmored: rankOf(defenses.unarmored, 1),
      light: rankOf(defenses.light, 0),
      medium: rankOf(defenses.medium, 0),
      heavy: rankOf(defenses.heavy, 0),
    },
    spellcasting: rankOf(sys.spellcasting, 0),
    trainedSkills: strings(obj(sys.trainedSkills).value),
    trainedSkillsAdditional: int(obj(sys.trainedSkills).additional, 3, 0),
    items: givenItemsOf(sys),
    ancestryFeatLevels: levelsOf(sys.ancestryFeatLevels),
    classFeatLevels: levelsOf(sys.classFeatLevels),
    generalFeatLevels: levelsOf(sys.generalFeatLevels),
    skillFeatLevels: levelsOf(sys.skillFeatLevels),
    skillIncreaseLevels: levelsOf(sys.skillIncreaseLevels),
  };
}

function deitySystem(sys: Raw): Raw {
  const what = strings(obj(sys.sanctification).what);
  const domains = obj(sys.domains);
  const spells: Record<string, string> = {};
  for (const [rank, uuid] of Object.entries(obj(sys.spells))) {
    const clean = str(uuid);
    if (clean) spells[rank] = clean;
  }
  const skills = strings(sys.skill);
  const attribute = strings(sys.attribute).filter(isAttribute);
  return {
    category: oneOf(
      sys.category,
      ['deity', 'pantheon', 'covenant', 'philosophy'] as const,
      'deity',
    ),
    sanctification:
      what.includes('holy') && what.includes('unholy')
        ? 'either'
        : what.includes('holy')
          ? 'holy'
          : what.includes('unholy')
            ? 'unholy'
            : 'none',
    ...(what.length > 0
      ? {
          sanctificationModal: oneOf(
            obj(sys.sanctification).modal,
            ['can', 'must'] as const,
            'can',
          ),
        }
      : {}),
    ...(attribute.length > 0 ? { attribute } : {}),
    domains: strings(domains.primary),
    alternateDomains: strings(domains.alternate),
    font: strings(sys.font).filter((f) => f === 'heal' || f === 'harm'),
    favoredWeapons: strings(sys.weapons),
    ...(skills.length > 0 ? { skills } : {}),
    spells,
  };
}

/** How often an action or feat may be used; the uses start full. */
function frequencyOf(sys: Raw): Raw | null {
  const freq = obj(sys.frequency);
  const max = int(freq.max, 0, 0);
  return max >= 1 ? { value: max, max, per: str(freq.per) || 'day' } : null;
}

function actionSystem(sys: Raw): Raw {
  return {
    actionType: oneOf(wrapped(sys.actionType), ACTION_TYPES, 'action'),
    actions: actionsCount(sys.actions),
    category: oneOfOrNull(sys.category, ACTION_CATEGORIES),
    frequency: frequencyOf(sys),
    ...(sys.deathNote === true ? { deathNote: true } : {}),
    ...selfEffectOf(sys),
  };
}

function conditionSystem(sys: Raw): Raw {
  const value = obj(sys.value);
  const persistent = obj(sys.persistent);
  const formula = str(persistent.formula);
  return {
    value: {
      isValued: Boolean(value.isValued),
      value: value.isValued ? int(value.value, 1, 1) : null,
    },
    active: true,
    persistent: formula
      ? {
          formula,
          damageType: oneOf(persistent.damageType, DAMAGE_TYPES, 'bleed'),
          dc: int(persistent.dc, 15, 1),
        }
      : null,
  };
}

function effectSystem(sys: Raw): Raw {
  const duration = obj(sys.duration);
  const badge = obj(sys.badge);
  const badgeType =
    badge.type === 'counter' || badge.type === 'formula' || badge.type === 'value'
      ? badge.type
      : null;
  const labels = strings(badge.labels);
  return {
    level: int(wrapped(sys.level), 1, 0, 30),
    duration: {
      value: int(duration.value, -1),
      unit: oneOf(duration.unit, EFFECT_UNITS, 'unlimited'),
      expiry: oneOf(duration.expiry, EFFECT_EXPIRY, 'turn-start'),
      sustained: Boolean(duration.sustained),
    },
    start: { value: 0, initiative: null },
    tokenIconShow: obj(sys.tokenIcon).show !== false,
    badge: badgeType
      ? {
          type: badgeType,
          value: int(badge.value, 1),
          // Rolled when the effect is put on a creature, and again at a moment of the encounter
          ...(badgeType === 'formula'
            ? {
                formula: String(badge.value ?? '1'),
                ...(badge.evaluate === false ? { evaluate: false } : {}),
                ...(typeof badge.reevaluate === 'string' ? { reevaluate: badge.reevaluate } : {}),
              }
            : {}),
          ...(typeof badge.min === 'number' ? { min: int(badge.min, 1) } : {}),
          ...(typeof badge.max === 'number' ? { max: int(badge.max, 1) } : {}),
          ...(badge.loop === true ? { loop: true } : {}),
          ...(labels.length > 0 ? { labels } : {}),
        }
      : null,
    expired: false,
    unidentified: Boolean(sys.unidentified),
  };
}

const AFFLICTION_UNITS = ['rounds', 'minutes', 'hours', 'days', 'unlimited'] as const;

/** Lists of an affliction are arrays or, in older data, objects with keys of their own. */
const listed = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : Object.values(obj(value))).map(obj);

function afflictionSystem(sys: Raw): Raw {
  const save = obj(sys.save);
  const onset = obj(sys.onset);
  const spanOf = (raw: unknown): { value: number; unit: (typeof AFFLICTION_UNITS)[number] } => {
    const { value, unit } = obj(raw);
    const known = oneOf(unit, AFFLICTION_UNITS, 'unlimited');
    return { value: known === 'unlimited' ? -1 : int(value, 1, 0), unit: known };
  };
  const conditionsOf = (raw: unknown): Raw[] =>
    Array.isArray(raw)
      ? raw.map(obj)
      : Object.entries(obj(raw)).map(([slug, data]) => ({ slug, ...obj(data) }));
  return {
    level: int(wrapped(sys.level), 1, 0, 30),
    save: { type: oneOf(save.type, SAVE_TYPES, 'fortitude'), value: int(save.value, 15, 0) },
    onset: str(onset.unit) ? { value: int(onset.value, 1, 0), unit: str(onset.unit) } : null,
    duration: { ...spanOf(sys.duration), expiry: str(obj(sys.duration).expiry) || null },
    stages: listed(sys.stages).map((stage) => ({
      damage: listed(stage.damage)
        .filter((part) => str(part.formula))
        .map((part) => ({
          formula: str(part.formula),
          damageType: str(part.damageType) || str(part.type) || 'untyped',
          category: str(part.category) || null,
        })),
      conditions: conditionsOf(stage.conditions).flatMap(({ slug: raw, value, linked }) => {
        const slug = normalizeConditionSlug(str(raw));
        return slug
          ? [{ slug, value: typeof value === 'number' ? value : null, linked: linked !== false }]
          : [];
      }),
      effects: listed(stage.effects).flatMap(({ uuid }) =>
        str(uuid) ? [{ uuid: str(uuid) }] : [],
      ),
      duration: spanOf(stage.duration),
    })),
    unidentified: Boolean(sys.unidentified),
  };
}

function campaignFeatureSystem(sys: Raw): Raw {
  const prerequisites = (
    Array.isArray(wrapped(sys.prerequisites)) ? (wrapped(sys.prerequisites) as unknown[]) : []
  )
    .map((p) => str(obj(p).value))
    .filter(Boolean);
  const frequency = frequencyOf(sys);
  return {
    campaign: str(sys.campaign) || 'kingmaker',
    category: str(sys.category) || 'kingdom-feat',
    level: int(wrapped(sys.level), 1, 0, 20),
    ...(prerequisites.length > 0 ? { prerequisites } : {}),
    actionType: oneOf(wrapped(sys.actionType), ACTION_TYPES, 'passive'),
    actions: actionsCount(sys.actions),
    ...(frequency ? { frequency } : {}),
  };
}

function rangeIncrementOf(traits: string[]): number | null {
  for (const t of traits) {
    const m = /^range(?:-increment)?-(\d+)$/.exec(t);
    if (m) return Number(m[1]);
  }
  return null;
}

function meleeSystem(sys: Raw, traits: string[]): Raw {
  const own = obj(sys.range);
  const increment = rangeIncrementOf(traits) ?? (int(own.increment, 0, 0) || null);
  const max = int(own.max, 0, 0) || null;
  const reload = traits.map((t) => /^reload-(.+)$/.exec(t)?.[1]).find(Boolean);
  return {
    weaponType: increment || max ? 'ranged' : 'melee',
    bonus: int(wrapped(sys.bonus), 0),
    damageRolls: Object.values(obj(sys.damageRolls))
      .map(obj)
      .filter((d) => str(d.damage))
      .map((d) => ({
        damage: str(d.damage),
        damageType: oneOf(d.damageType, DAMAGE_TYPES, 'bludgeoning'),
        category: oneOfOrNull(d.category, DAMAGE_CATEGORIES),
      })),
    attackEffects: strings(obj(sys.attackEffects).value),
    rangeIncrement: increment,
    rangeMax: increment ? null : max,
    reload: reload ?? '-',
    ...modularOf(sys),
    ...(sys.subjectToMAP === false ? { subjectToMAP: false } : {}),
  };
}

function spellcastingEntrySystem(sys: Raw): Raw {
  const slots: Record<
    string,
    { value: number; max: number; preparedIds: string[]; expended?: boolean[] }
  > = {};
  const type = oneOf(wrapped(sys.prepared), SPELLCASTING_TYPES, 'innate');
  const flexible = type === 'prepared' && obj(sys.prepared).flexible === true;
  const proficiencySlug = str(obj(sys.proficiency).slug);
  for (const [key, raw] of Object.entries(obj(sys.slots))) {
    const rank = /^slot(\d+)$/.exec(key)?.[1];
    if (rank === undefined) continue;
    const slot = obj(raw);
    const max = int(slot.max, 0, 0);
    const listed = (Array.isArray(slot.prepared) ? slot.prepared : []).map((p) => ({
      id: str(obj(p).id),
      expended: obj(p).expended === true,
    }));
    // An empty slot keeps its place between the prepared ones
    const prepared = listed.some((p) => p.id) ? listed : [];
    const spent = prepared.filter((p) => p.expended).length;
    if (max > 0 || prepared.length > 0) {
      slots[String(Number(rank))] = {
        value:
          type === 'spontaneous' || flexible
            ? int(slot.value, max, 0, max)
            : Math.max(0, max - spent),
        max,
        preparedIds: prepared.map((p) => p.id),
        ...(spent > 0 ? { expended: prepared.map((p) => p.expended) } : {}),
      };
    }
  }
  return {
    tradition:
      type === 'items'
        ? oneOfOrNull(wrapped(sys.tradition), MAGIC_TRADITIONS)
        : oneOf(wrapped(sys.tradition), MAGIC_TRADITIONS, 'arcane'),
    preparedType: type,
    ...(type === 'items' && obj(sys.prepared).validItems === 'scroll'
      ? { validItems: 'scroll' }
      : {}),
    ...(flexible ? { flexible } : {}),
    ...(obj(sys.showSlotlessLevels).value === false ? { showSlotless: false } : {}),
    ...(proficiencySlug ? { proficiencySlug } : {}),
    attribute: oneOf(wrapped(sys.ability), ATTRIBUTE_ABBREVIATIONS, 'cha'),
    proficiencyRank: 1,
    ...(num(obj(sys.spelldc).dc, 0) > 0
      ? { spellDC: int(obj(sys.spelldc).dc, 10), spellAttack: int(obj(sys.spelldc).value, 0) }
      : {}),
    slots,
    autoHeightenRank: (() => {
      const r = int(wrapped(sys.autoHeightenLevel), 0, 0, 10);
      return r >= 1 ? r : null;
    })(),
  };
}

const itemSlug = (type: string, name: string, sys: Raw): string =>
  str(sys.slug) || (type === 'lore' ? slugifyLoreSkill(name) : slugifyPf2e(name));

/** An item of an actor: its own data and what every item has. */
export function mapFoundryActorItem(
  type: string,
  name: string,
  sys: Raw,
): { type: Pf2eItemType; system: Raw } | null {
  const mapped = mapFoundryItemSystem(type, sys);
  return (
    mapped && {
      type: mapped.type,
      system: {
        slug: itemSlug(type, name, sys),
        traits: traitsOf(sys),
        rules: rulesOf(sys),
        description: descriptionOf(type, sys),
        ...mapped.system,
      },
    }
  );
}

/** Delve item type + system for a Foundry item, or `null` when the type is not imported. */
export function mapFoundryItemSystem(
  rawType: string,
  sys: Raw,
): { type: Pf2eItemType; system: Raw } | null {
  const mapped = mapItemSystem(rawType, sys);
  if (!mapped) return null;
  // Tags by which rules find items, such as `handwraps-of-mighty-blows`
  const otherTags = strings(obj(sys.traits).otherTags);
  const pub = publicationOf(sys);
  const publication =
    str(pub.title) || str(pub.authors) || str(pub.license)
      ? {
          title: str(pub.title),
          authors: str(pub.authors),
          license: str(pub.license) || 'ORC',
          remaster: pub.remaster === true,
        }
      : null;
  return {
    ...mapped,
    system: {
      ...mapped.system,
      ...(otherTags.length > 0 ? { otherTags } : {}),
      ...(publication ? { publication } : {}),
    },
  };
}

function mapItemSystem(rawType: string, sys: Raw): { type: Pf2eItemType; system: Raw } | null {
  const traits = traitsOf(sys).value;
  switch (rawType) {
    case 'weapon':
      return { type: 'weapon', system: weaponSystem(sys) };
    case 'armor':
      return { type: 'armor', system: armorSystem(sys) };
    case 'shield':
      return { type: 'shield', system: shieldSystem(sys) };
    case 'equipment':
      return {
        type: 'equipment',
        system: { ...physicalBase(sys), usage: str(wrapped(sys.usage)) || 'worn' },
      };
    case 'consumable':
      return { type: 'consumable', system: consumableSystem(sys) };
    case 'ammo':
      return { type: 'ammo', system: ammoSystem(sys) };
    case 'book':
      return { type: 'book', system: bookSystem(sys) };
    case 'backpack':
      return { type: 'backpack', system: backpackSystem(sys) };
    case 'treasure':
      return { type: 'treasure', system: treasureSystem(sys) };
    case 'kit':
      return { type: 'kit', system: kitSystem(sys) };
    case 'spell':
      return { type: 'spell', system: spellSystem(sys, traits) };
    case 'feat':
      return { type: 'feat', system: featSystem(sys) };
    case 'ancestry':
      return { type: 'ancestry', system: ancestrySystem(sys) };
    case 'heritage': {
      const anc = obj(sys.ancestry);
      const slug = str(anc.slug) || null;
      const name = str(anc.name);
      const uuid = str(anc.uuid);
      return {
        type: 'heritage',
        system: {
          ancestrySlug: slug,
          ...(slug || name || uuid ? { ancestry: { name, slug: slug ?? '', uuid } } : {}),
        },
      };
    }
    case 'background':
      return { type: 'background', system: backgroundSystem(sys) };
    case 'class':
      return { type: 'class', system: classSystem(sys) };
    case 'deity':
      return { type: 'deity', system: deitySystem(sys) };
    case 'action':
      return { type: 'action', system: actionSystem(sys) };
    case 'condition':
      return { type: 'condition', system: conditionSystem(sys) };
    case 'effect':
      return { type: 'effect', system: effectSystem(sys) };
    case 'affliction':
      return { type: 'affliction', system: afflictionSystem(sys) };
    case 'campaignFeature':
      return { type: 'campaignFeature', system: campaignFeatureSystem(sys) };
    case 'melee':
      return { type: 'melee', system: meleeSystem(sys, traits) };
    case 'spellcastingEntry':
      return { type: 'spellcastingEntry', system: spellcastingEntrySystem(sys) };
    case 'lore':
      return { type: 'lore', system: { proficient: 1, mod: int(wrapped(sys.mod), 0) } };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Actor systems
// ---------------------------------------------------------------------------

function speedsOf(speed: Raw) {
  const out = { land: int(speed.value, 0, 0), fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' };
  for (const raw of Array.isArray(speed.otherSpeeds) ? speed.otherSpeeds : []) {
    const s = obj(raw);
    const type = str(s.type);
    if (type === 'fly' || type === 'swim' || type === 'climb' || type === 'burrow') {
      out[type] = int(s.value, 0, 0);
    }
  }
  out.notes = str(speed.details);
  return out;
}

/** Skills of a stat block with their notes and special cases; its lores stay items. */
function npcSkills(skills: Raw): Raw {
  return Object.fromEntries(
    Object.entries(skills)
      .filter(([slug]) => isCoreSkillSlug(slug))
      .map(([slug, raw]) => {
        const { base, note, special } = obj(raw);
        const cases = (Array.isArray(special) ? special : []).map(obj).map((it) => ({
          label: str(it.label),
          base: int(it.base, 0),
          ...(Array.isArray(it.predicate) && it.predicate.length > 0
            ? { predicate: it.predicate }
            : {}),
        }));
        return [
          slug,
          {
            base: base === null ? null : int(base, 0),
            ...(str(note) ? { note: str(note) } : {}),
            ...(cases.length > 0 ? { special: cases } : {}),
          },
        ];
      }),
  );
}

/** `system` of a creature; its public notes travel as the description of the entry. */
export function npcSystem(sys: Raw, items: Raw[]): Raw {
  const details = obj(sys.details);
  const attrs = obj(sys.attributes);
  const traits = obj(sys.traits);
  const hp = obj(attrs.hp);
  const saves = obj(sys.saves);
  const perception = obj(sys.perception);
  const abilities = obj(sys.abilities);
  const caster = items
    .filter((i) => i.type === 'spellcastingEntry')
    .map((i) => obj(obj(i.system).spelldc))[0];
  const max = int(hp.max, 1, 1);
  const publication = publicationOf(sys);
  const focus = obj(obj(sys.resources).focus);
  const ritualDC = int(obj(obj(sys.spellcasting).rituals).dc, 0, 0);
  const initiative = str(obj(sys.initiative).statistic);
  const languages = obj(details.languages);
  return {
    details: {
      level: int(wrapped(details.level), 0, -1, 30),
      adjustment: oneOf(attrs.adjustment, ['elite', 'weak'], 'normal'),
      blurb: str(details.blurb),
      // The notes travel as the entry description and are put back on import.
      publicNotes: '',
      languages: strings(languages.value),
      languageDetails: str(languages.details),
      source: sourceOf(sys),
      publication: {
        title: str(publication.title),
        authors: str(publication.authors),
        license: str(publication.license),
        remaster: publication.remaster === true,
      },
      ...(str(details.privateNotes) ? { privateNotes: str(details.privateNotes) } : {}),
    },
    abilities: Object.fromEntries(
      ATTRIBUTE_ABBREVIATIONS.map((a) => [a, int(obj(abilities[a]).mod, 0, -10, 20)]),
    ),
    traits: { value: strings(traits.value), rarity: rarityOf(traits), size: sizeOf(traits) },
    attributes: {
      ac: int(wrapped(attrs.ac), 10, 1),
      acDetails: str(obj(attrs.ac).details),
      hp: {
        value: int(hp.value, max, 0),
        max,
        temp: 0,
        details: str(hp.details),
      },
      hardness: int(wrapped(attrs.hardness), 0, 0),
      perception: int(perception.mod, 0),
      perceptionDetails: str(perception.details),
      vision: perception.vision !== false,
      ...(initiative && initiative !== 'perception' ? { initiativeStatistic: initiative } : {}),
      saves: {
        fortitude: int(obj(saves.fortitude).value, 0),
        reflex: int(obj(saves.reflex).value, 0),
        will: int(obj(saves.will).value, 0),
        details: str(obj(attrs.allSaves).value),
      },
      speed: speedsOf(obj(attrs.speed)),
      spellDC: caster && num(caster.dc, 0) > 0 ? int(caster.dc, 10) : null,
      spellAttack: caster && num(caster.dc, 0) > 0 ? int(caster.value, 0) : null,
      ...(ritualDC > 0 ? { ritualDC } : {}),
      ...(int(focus.max, 0) > 0
        ? { focusPoints: { value: int(focus.max, 0, 0, 3), max: int(focus.max, 0, 0, 3) } }
        : {}),
      iwr: iwrOf(attrs),
    },
    skills: npcSkills(obj(sys.skills)),
    senses: (Array.isArray(perception.senses) ? perception.senses : [])
      .map(obj)
      .filter((s) => str(s.type))
      .map((s) => ({
        type: str(s.type),
        acuity: oneOf(s.acuity, SENSE_ACUITIES, 'precise'),
        range: num(s.range, 0) > 0 ? num(s.range, 0) : null,
      })),
  };
}

export function hazardSystem(sys: Raw): Raw {
  const details = obj(sys.details);
  const attrs = obj(sys.attributes);
  const traits = obj(sys.traits);
  const hp = obj(attrs.hp);
  const stealth = obj(attrs.stealth);
  const saves = obj(sys.saves);
  const publication = publicationOf(sys);
  const save = (k: string): number | null => {
    const raw = obj(saves[k]).value;
    return typeof raw === 'number' && Number.isFinite(raw) ? Math.trunc(raw) : null;
  };
  const stealthValue =
    typeof stealth.value === 'number' && Number.isFinite(stealth.value)
      ? Math.trunc(stealth.value)
      : null;
  const emitsRaw = attrs.emitsSound;
  const emitsSound =
    emitsRaw === true || emitsRaw === 'always'
      ? 'always'
      : emitsRaw === false || emitsRaw === 'never'
        ? 'never'
        : 'encounter';
  return {
    details: {
      level: int(wrapped(details.level), 0, -1, 30),
      ...(typeof details.isComplex === 'boolean' ? { isComplex: details.isComplex } : {}),
      disable: str(details.disable),
      routine: str(details.routine),
      reset: str(details.reset),
      description: '',
      publication: {
        title: str(publication.title),
        authors: str(publication.authors),
        license: str(publication.license),
        remaster: publication.remaster === true,
      },
    },
    traits: { value: strings(traits.value), rarity: rarityOf(traits), size: sizeOf(traits) },
    attributes: {
      stealth: {
        value: stealthValue,
        details: str(stealth.details),
      },
      ac: int(wrapped(attrs.ac), 0, 0),
      hardness: int(attrs.hardness, 0, 0),
      hp: {
        value: int(hp.value, 0, 0),
        max: int(hp.max, 0, 0),
        temp: int(hp.temp, 0, 0),
        details: str(hp.details),
        brokenThreshold: int(hp.brokenThreshold, 0, 0) || null,
      },
      saves: { fortitude: save('fortitude'), reflex: save('reflex'), will: save('will') },
      emitsSound,
      iwr: iwrOf(attrs),
    },
  };
}

export function vehicleSystem(sys: Raw): Raw {
  const details = obj(sys.details);
  const attrs = obj(sys.attributes);
  const traits = obj(sys.traits);
  const hp = obj(attrs.hp);
  const space = obj(details.space);
  const publication = obj(details.publication);
  const max = int(hp.max, 0, 0);
  const pilotingDC = /DC\s*(\d+)/i.exec(str(details.pilotingCheck))?.[1];
  const emitsRaw = attrs.emitsSound;
  const emitsSound =
    emitsRaw === true || emitsRaw === 'always'
      ? 'always'
      : emitsRaw === false || emitsRaw === 'never'
        ? 'never'
        : 'encounter';
  const passengersRaw = details.passengers;
  const passengers =
    typeof passengersRaw === 'number'
      ? passengersRaw > 0
        ? String(passengersRaw)
        : ''
      : str(passengersRaw);
  return {
    details: {
      level: int(wrapped(details.level), 0, -1, 30),
      crew: str(details.crew),
      passengers,
      pilotingCheck: str(details.pilotingCheck),
      pilotingDC: int(pilotingDC, 15, 0),
      space: {
        long: int(space.long, 10, 5, 300),
        wide: int(space.wide, 5, 5, 300),
        high: int(space.high, 5, 1, 300),
      },
      speed: str(details.speed),
      collisionDC: int(wrapped(attrs.collisionDC ?? details.collisionDC), 15),
      collisionDamage: str(wrapped(attrs.collisionDamage ?? details.collisionDamage)),
      price: int(details.price, 0, 0),
      description: '',
      publication: {
        title: str(publication.title),
        authors: str(publication.authors),
        license: str(publication.license),
        remaster: publication.remaster === true,
      },
    },
    traits: { value: strings(traits.value), rarity: rarityOf(traits), size: sizeOf(traits, 'lg') },
    attributes: {
      ac: int(wrapped(attrs.ac), 10),
      fortitude: int(wrapped(obj(sys.saves).fortitude) ?? attrs.fortitude, 0),
      hardness: int(attrs.hardness, 0, 0),
      hp: {
        value: int(hp.value, max, 0),
        max,
        temp: int(hp.temp, 0, 0),
        details: str(hp.details),
        brokenThreshold: int(hp.brokenThreshold, 0, 0) || Math.floor(max / 2),
      },
      emitsSound,
      iwr: iwrOf(attrs),
    },
  };
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

function descriptionOf(rawType: string, sys: Raw): string {
  const details = obj(sys.details);
  if (rawType === 'npc') return str(details.publicNotes);
  if (rawType === 'hazard' || rawType === 'vehicle') return str(details.description);
  if (rawType === 'familiar') return str(details.description) || str(details.publicNotes);
  return str(obj(sys.description).value ?? sys.description);
}

function categoryOf(
  rawType: string,
  sys: Raw,
  mappedType: Pf2eItemType | null,
): CompendiumCategory {
  if (
    rawType === 'npc' ||
    rawType === 'hazard' ||
    rawType === 'vehicle' ||
    rawType === 'familiar'
  ) {
    return rawType;
  }
  if (rawType === 'equipment' && str(wrapped(sys.usage)).startsWith('etched-onto')) return 'rune';
  return (mappedType ?? 'equipment') as CompendiumCategory;
}

/** Keeps only shipped open-source `systems/pf2e/icons/...` artwork (excluding Paizo iconics). */
function validPf2eImg(rawImg: unknown): string | undefined {
  const s = str(rawImg).trim();
  if (!s) return undefined;
  const m = /^\/?systems\/pf2e\/icons\/(.+)$/i.exec(s);
  if (!m?.[1]) return undefined;
  const rel = m[1];
  if (rel.startsWith('iconics/') || rel.startsWith('pathfinder-society/')) return undefined;
  return `systems/pf2e/icons/${rel}`;
}

function lookupBabele(
  overlay: FoundryMapContext['overlay'],
  pack: string,
  nameEn: string,
  isActor: boolean,
): RuBabeleEntry | undefined {
  if (!overlay) return undefined;
  const lower = nameEn.trim().toLowerCase();
  const canon = canonicalFoundryPack(pack);
  const byName = isActor ? overlay.babeleActorByName : overlay.babeleByName;
  return overlay.babeleByPackAndName?.get(`${canon}::${lower}`) ?? byName?.get(lower);
}

/**
 * Items of an actor with the spells of its scrolls and wands next to them (Foundry keeps them inside): as
 * items of their own they are translated and share their texts. `withEmbeddedSpells` puts them back.
 */
export function withHeldSpells(items: readonly Raw[]): Raw[] {
  return items.flatMap((raw) => {
    const spell = raw.type === 'consumable' ? obj(obj(raw.system).spell) : {};
    if (spell.type !== 'spell' || !raw._id) return [raw];
    const system = {
      ...obj(spell.system),
      location: { ...obj(obj(spell.system).location), value: raw._id },
    };
    return [
      { ...raw, system: { ...obj(raw.system), spell: null } },
      { ...spell, _id: `${str(raw._id)}-spell`, system },
    ];
  });
}

/** The spell of a scroll with its Russian name and text, by the spell it was copied from. */
function withRussianSpell(spell: Raw, overlay: FoundryMapContext['overlay']): Raw {
  const id = SPELL_SOURCE.exec(str(obj(obj(spell.flags).core).sourceId))?.[1];
  const wiki = id ? overlay?.byId?.get(id) : undefined;
  const babele = overlay?.babeleByName?.get(str(spell.name).toLowerCase());
  const nameRu = wiki?.name ?? babele?.name;
  const descriptionRu = wholeText(wiki?.desc, babele?.desc);
  return {
    ...spell,
    ...(nameRu ? { nameRu } : {}),
    system: { ...obj(spell.system), ...(descriptionRu ? { descriptionRu } : {}) },
  };
}

function embeddedItemsOf(
  items: Raw[],
  overlay: FoundryMapContext['overlay'],
  npcId: string,
  babeleActor?: RuBabeleEntry,
) {
  const out: Pf2eEmbeddedItem[] = [];
  const npcRu = overlay?.npcById?.get(npcId);
  for (const raw of withHeldSpells(items)) {
    const type = str(raw.type);
    const sys = obj(raw.system);
    const name = str(raw.name) || type;
    const mapped = mapFoundryActorItem(type, name, sys);
    if (!mapped) continue;
    const slug = itemSlug(type, name, sys);
    const source = str(obj(raw._stats).compendiumSource) || str(obj(obj(raw.flags).core).sourceId);
    const sourceId = /\.Item\.([A-Za-z0-9]{16})$/.exec(source)?.[1];
    const glossary = overlay?.abilityBySlug?.get(slug);
    const itemRu = overlay?.byId?.get(str(raw._id));
    const sourceRu = sourceId ? overlay?.byId?.get(sourceId) : undefined;
    const babeleEmbedded = babeleActor?.items?.get(name.toLowerCase());
    const babeleGlobal = overlay?.babeleByName?.get(name.toLowerCase());
    const nameRu =
      npcRu?.itemNames?.get(name) ??
      itemRu?.name ??
      sourceRu?.name ??
      babeleEmbedded?.name ??
      (type === 'lore' ? overlay?.loreNames?.get(name) : undefined) ??
      glossary?.name ??
      babeleGlobal?.name;
    const descRu = wholeText(
      itemRu?.desc,
      sourceRu?.desc,
      babeleEmbedded?.desc,
      glossary?.desc,
      babeleGlobal?.desc,
    );
    const img = validPf2eImg(raw.img);
    const linkedWeapon = str(obj(obj(raw.flags).pf2e).linkedWeapon);
    out.push({
      id: str(raw._id) || undefined,
      name,
      ...(nameRu ? { nameRu } : {}),
      ...(img ? { img } : {}),
      ...(sourceId ? { sourceRef: `fvtt-${sourceId}` } : {}),
      type: mapped.type,
      system: {
        ...mapped.system,
        ...(type === 'melee' && linkedWeapon ? { linkedWeapon } : {}),
        ...(descRu ? { descriptionRu: descRu } : {}),
      },
    });
  }
  return out;
}

/**
 * Converts one Foundry pack document into a bilingual compendium entry.
 * Returns `null` for documents that are not open content or not a supported type.
 */
export function mapFoundryDocument(doc: Raw, ctx: FoundryMapContext): Pf2eCompendiumEntry | null {
  const rawType = str(doc.type);
  const sys = obj(doc.system);
  const license = str(publicationOf(sys).license);
  if (!OPEN_CONTENT_LICENSES.has(license)) return null;
  const isActor = FOUNDRY_ACTOR_TYPES.has(rawType);
  if (!isActor && !FOUNDRY_ITEM_TYPES.has(rawType)) return null;

  const foundryId = str(doc._id);
  const nameEn = str(doc.name).trim();
  if (!foundryId || !nameEn) return null;

  const overlay = ctx.overlay;
  const own = traitsOf(sys);
  const traits =
    rawType === 'feat'
      ? { ...own, value: [...adjustedFeat(str(sys.category), own.value).traits] }
      : own;
  const slug = str(sys.slug) || slugifyPf2e(nameEn);
  const descEn = descriptionOf(rawType, sys);
  const wikiRu = isActor ? overlay?.npcById?.get(foundryId) : overlay?.byId?.get(foundryId);
  const babeleRu = lookupBabele(overlay, ctx.pack, nameEn, isActor);
  const glossary = !isActor ? overlay?.abilityBySlug?.get(slug) : undefined;
  const nameRu = wikiRu?.name || babeleRu?.name || glossary?.name || nameEn;
  const descRu = wholeText(wikiRu?.desc, babeleRu?.desc, glossary?.desc) ?? '';
  const items = Array.isArray(doc.items) ? doc.items.map(obj) : [];

  let system: Raw;
  let category: CompendiumCategory;
  let embeddedItems: Pf2eEmbeddedItem[] | undefined;
  if (isActor) {
    system =
      rawType === 'npc'
        ? npcSystem(sys, items)
        : rawType === 'hazard'
          ? hazardSystem(sys)
          : rawType === 'vehicle'
            ? vehicleSystem(sys)
            : { details: {} };
    if (rawType === 'hazard' && babeleRu) {
      const details = obj(system.details);
      const attrs = obj(system.attributes);
      const stealth = obj(attrs.stealth);
      if (babeleRu.disable) details.disable = babeleRu.disable;
      if (babeleRu.routine) details.routine = babeleRu.routine;
      if (babeleRu.reset) details.reset = babeleRu.reset;
      if (babeleRu.stealthDetails) stealth.details = babeleRu.stealthDetails;
    } else if (rawType === 'npc' && babeleRu?.blurb) {
      const details = obj(system.details);
      if (!details.blurb) details.blurb = babeleRu.blurb;
    }
    category = rawType as CompendiumCategory;
    embeddedItems = embeddedItemsOf(items, overlay, foundryId, babeleRu);
  } else {
    const mapped = mapFoundryItemSystem(rawType, sys);
    if (!mapped) return null;
    system = mapped.system;
    if (system.spell) system = { ...system, spell: withRussianSpell(obj(system.spell), overlay) };
    category = categoryOf(rawType, sys, mapped.type);
    if (rawType === 'background' && overlay?.loreNames) {
      const names = overlay.loreNames;
      system.trainedLoreRu = strings(system.trainedLore).map((name) => names.get(name) ?? name);
    }
  }

  const spellRank = rawType === 'spell' ? int(wrapped(sys.level), 1, 1, 10) : undefined;
  const traditions =
    rawType === 'spell'
      ? strings(obj(sys.traits).traditions).filter((t): t is MagicTradition =>
          (MAGIC_TRADITIONS as readonly string[]).includes(t),
        )
      : undefined;
  const price = isActor ? 0 : priceCopper(sys);
  const img = validPf2eImg(doc.img);

  const entry: Pf2eCompendiumEntry = {
    id: `fvtt-${foundryId}`,
    slug,
    documentType: isActor ? 'Actor' : 'Item',
    ...(isActor ? { actorType: rawType as Pf2eCompendiumEntry['actorType'] } : {}),
    category,
    nameRu,
    nameEn,
    descRu,
    descEn,
    level: spellRank ?? levelOf(sys),
    ...(spellRank !== undefined ? { rank: spellRank } : {}),
    rarity: traits.rarity,
    traits: traits.value,
    ...(traditions ? { traditions } : {}),
    ...(price > 0 ? { priceCp: price } : {}),
    source: sourceOf(sys),
    ...(img ? { img } : {}),
    rules: rulesOf(sys),
    system,
    ...(embeddedItems && embeddedItems.length > 0 ? { embeddedItems } : {}),
  };

  return {
    ...entry,
    facets: extractEntryFacets(entry),
  };
}

// ---------------------------------------------------------------------------
// Optional module packs: Rollable Tables & Critical Hit / Fumble Decks
// ---------------------------------------------------------------------------

export interface Pf2eRollTableExtra {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly formula: string;
  readonly replacement: boolean;
  readonly results: readonly {
    readonly range: readonly [number, number];
    readonly weight: number;
    readonly text: string;
    readonly documentUuid?: string;
    readonly img?: string;
  }[];
}

export interface Pf2eCriticalDeckCardExtra {
  readonly id: string;
  readonly deck: 'critical-hit' | 'critical-fumble';
  readonly name: string;
  readonly html: string;
}

/** Converts a Foundry `rollable-tables` JSON document into a compact RollTable extra entry. */
export function mapFoundryRollTable(doc: Raw): Pf2eRollTableExtra | null {
  const id = str(doc._id);
  const name = str(doc.name).trim();
  const formula = str(doc.formula).trim();
  if (!id || !name || !formula || !Array.isArray(doc.results)) return null;
  const results = doc.results
    .map(obj)
    .map((r) => {
      const rangeArr = Array.isArray(r.range) ? r.range : [1, 1];
      const lo = int(rangeArr[0], 1, 1);
      const hi = int(rangeArr[1], lo, lo);
      const img = validPf2eImg(r.img);
      const uuid = str(r.documentUuid);
      return {
        range: [lo, hi] as readonly [number, number],
        weight: int(r.weight, 1, 1),
        text: str(r.name) || str(r.text) || str(r.description),
        ...(uuid ? { documentUuid: uuid } : {}),
        ...(img ? { img } : {}),
      };
    })
    .filter((r) => r.text.length > 0);
  if (results.length === 0) return null;
  return {
    id: `fvtt-rt-${id}`,
    name,
    description: str(doc.description),
    formula,
    replacement: doc.replacement !== false,
    results,
  };
}

/** Converts a Foundry `criticaldeck` JournalEntry card into a compact Cards extra entry. */
export function mapFoundryCriticalDeckCard(doc: Raw): Pf2eCriticalDeckCardExtra | null {
  const id = str(doc._id);
  const name = str(doc.name).trim();
  if (!id || !name || !Array.isArray(doc.pages)) return null;
  const firstPage = obj(doc.pages[0]);
  const html = str(obj(firstPage.text).content);
  if (!html) return null;
  const deck =
    /fumble/i.test(name) || /fumble-deck/i.test(html) ? 'critical-fumble' : 'critical-hit';
  return {
    id: `fvtt-cd-${id}`,
    deck,
    name,
    html,
  };
}

// ---------------------------------------------------------------------------
// Shared embedded items
// ---------------------------------------------------------------------------

/**
 * The embedded item an NPC would carry if it took the referenced entry unchanged — the same shape
 * `mapFoundryDocument` produces, so a compacted item expands back to exactly what it was.
 */
export function embeddedFromEntry(
  ref: Pf2eCompendiumEntry,
  item: Pf2eEmbeddedItem,
): Pf2eEmbeddedItem {
  return {
    ...(item.id ? { id: item.id } : {}),
    name: item.name,
    ...(item.nameRu ? { nameRu: item.nameRu } : {}),
    type: item.type,
    system: {
      slug: ref.slug,
      traits: { value: [...ref.traits], rarity: ref.rarity },
      rules: [...ref.rules],
      description: ref.descEn,
      ...(ref.descRu ? { descriptionRu: ref.descRu } : {}),
      ...ref.system,
      ...item.system,
    },
  };
}

/** Restores compacted embedded items (`sourceRef` + changed fields) from their source entries. */
export function expandEmbeddedRefs(
  entry: Pf2eCompendiumEntry,
  resolve: (id: string) => Pf2eCompendiumEntry | null | undefined,
): Pf2eCompendiumEntry {
  if (!entry.embeddedItems?.some((ei) => ei.sourceRef && ei.compact)) return entry;
  return {
    ...entry,
    embeddedItems: entry.embeddedItems.map((ei) => {
      if (!ei.sourceRef || !ei.compact) return ei;
      const ref = resolve(ei.sourceRef);
      if (!ref || ref.partial) return ei;
      const { compact: _compact, sourceRef: _ref, ...rest } = ei;
      return embeddedFromEntry(ref, rest);
    }),
  };
}

/** Ids of the entries a compacted entry needs before it can be imported. */
export function embeddedRefIds(entry: Pf2eCompendiumEntry): string[] {
  const ids = new Set<string>();
  for (const ei of entry.embeddedItems ?? []) {
    if (ei.sourceRef && ei.compact) ids.add(ei.sourceRef);
  }
  return [...ids];
}
