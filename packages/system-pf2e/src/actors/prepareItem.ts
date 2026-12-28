import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  bulkItemOf,
  evaluateArmorRunes,
  evaluateShieldRunes,
  evaluateWeaponRunes,
  formatLightUnitsAsBulk,
  generatedName,
  isEquipped,
  isInvested,
  normalizePreciousMaterial,
  parseBulkToLightUnits,
  storedItem,
  valuationOf,
  type EvaluatedArmorRunes,
  type EvaluatedShieldRunes,
  type EvaluatedWeaponRunes,
  type ItemSource,
} from '../inventory/index.js';
import { PHYSICAL_ITEM_TYPES } from '../constants/index.js';
import { preparedFeat } from '../feats/featData.js';
import {
  PF2E_ITEM_SCHEMAS,
  type ArmorSystemData,
  type Pf2eItemType,
  type ShieldSystemData,
  type WeaponSystemData,
} from '../schemas/index.js';

export interface PreparedWeaponDerived {
  readonly runes: EvaluatedWeaponRunes;
  readonly effectiveDice: number;
  readonly effectiveTraits: readonly string[];
  readonly isAgile: boolean;
  readonly isFinesse: boolean;
  readonly isPropulsive: boolean;
  readonly isThrown: boolean;
  readonly isRanged: boolean;
  readonly mapPenalties: readonly [number, number, number];
}

export interface PreparedArmorDerived {
  readonly runes: EvaluatedArmorRunes;
  readonly totalAcBonus: number;
  readonly resilientSaveBonus: number;
  readonly effectiveTraits: readonly string[];
}

export interface PreparedShieldDerived {
  readonly runes: EvaluatedShieldRunes;
  readonly effectiveHardness: number;
  readonly effectiveMaxHp: number;
  readonly effectiveBrokenThreshold: number;
  readonly isBroken: boolean;
  readonly isDestroyed: boolean;
}

export interface PreparedItemDerived {
  /** What the document itself has, where preparation shows something else. */
  readonly source: ItemSource;
  readonly automaticPotency: AutomaticPotency | null;
  readonly effectiveBulkLightUnits: number;
  readonly effectiveBulkRu: string;
  readonly effectiveBulkEn: string;
  readonly normalizedMaterial: string | null;
  readonly weapon?: PreparedWeaponDerived;
  readonly armor?: PreparedArmorDerived;
  readonly shield?: PreparedShieldDerived;
}

/** Automatic Bonus Progression of the owner: takes the place of fundamental runes. */
export interface AutomaticPotency {
  readonly attack: number;
  readonly defense: number;
}

export interface PrepareItemOptions {
  /** Property runes a rule puts on a weapon; they need no free place. */
  readonly grantedRunes?: readonly string[];
  readonly automaticPotency?: AutomaticPotency | null;
}

type Raw = Record<string, unknown>;

/**
 * An item with the changes of a rule or of another use of it, prepared again: `change` gets the data as
 * stored, not what runes and materials have made of it.
 */
export function prepareAgain(
  prepared: ItemDocument,
  change: (item: ItemDocument) => ItemDocument,
  grantedRunes: readonly string[] = [],
): ItemDocument {
  const derived = prepared.system.derived as PreparedItemDerived | undefined;
  return preparePf2eItem(change(storedItem(prepared)), null, {
    grantedRunes,
    automaticPotency: derived?.automaticPotency ?? null,
  });
}

/**
 * The data of an item as the game uses it: checked against its schema, with the effect of runes and
 * precious materials on its numbers, traits, name, level, rarity and price. What was stored is kept in
 * `derived.source`.
 */
export function preparePf2eItem(
  anyItem: ItemDocument,
  _parentActor?: ActorDocument | null,
  { grantedRunes = [], automaticPotency = null }: PrepareItemOptions = {},
): ItemDocument {
  const item = storedItem(anyItem);
  const itemType = item.type as Pf2eItemType;
  const schema = PF2E_ITEM_SCHEMAS[itemType];
  const system: Raw = schema ? (schema.parse(item.system ?? {}) as Raw) : { ...item.system };

  const material = system.material as { type?: string | null; grade?: string | null } | undefined;
  const normalizedMaterial = normalizePreciousMaterial(material?.type);

  const parsed = { ...item, system };
  const rawTraits = system.traits as
    { value?: string[]; rarity?: string; otherTags?: string[] } | undefined;
  const mergedOtherTags = [
    ...new Set([
      ...(Array.isArray(system.otherTags) ? (system.otherTags as string[]) : []),
      ...(Array.isArray(rawTraits?.otherTags) ? rawTraits.otherTags : []),
    ]),
  ];
  if (mergedOtherTags.length > 0) {
    system.otherTags = mergedOtherTags;
    if (rawTraits) rawTraits.otherTags = mergedOtherTags;
  }
  const source: ItemSource = {
    name: item.name,
    level: system.level,
    price: system.price,
    traits: system.traits,
    ...(itemType === 'feat'
      ? {
          category: system.category,
          onlyLevel1: system.onlyLevel1,
          maxTakable: system.maxTakable,
        }
      : {}),
  };
  if (itemType === 'feat') Object.assign(system, preparedFeat(system));
  const isPhysical = PHYSICAL_ITEM_TYPES.has(itemType);
  const equipped = isEquipped(parsed);
  if (isPhysical) {
    system.invested = isInvested(parsed) === true;
    system.equipped = equipped;
  }
  const { bulk, wornBulk } = bulkItemOf(parsed);
  const effectiveBulkLightUnits = parseBulkToLightUnits(equipped ? (wornBulk ?? bulk) : bulk);
  const ownTraits = (rawTraits?.value ?? []).map((t) => t.toLowerCase());

  let weaponDerived: PreparedWeaponDerived | undefined;
  let armorDerived: PreparedArmorDerived | undefined;
  let shieldDerived: PreparedShieldDerived | undefined;
  let addedTraits: readonly string[] = [];
  let name = item.name;

  if (itemType === 'weapon') {
    const ws = system as unknown as WeaponSystemData;
    const runes = evaluateWeaponRunes({
      potency: ws.runes.potency,
      striking: ws.runes.striking,
      property: ws.runes.property,
      granted: grantedRunes,
      bonus: ws.bonus.value,
      traits: ownTraits,
      baseDice: ws.damage.die ? ws.damage.dice : null,
      materialType: normalizedMaterial,
      automaticPotency: automaticPotency?.attack ?? null,
    });
    addedTraits = runes.addedTraits;
    const traitSet = new Set<string>([...ownTraits, ...addedTraits]);
    const effectiveTraits = Array.from(traitSet);
    const isAgile = traitSet.has('agile');

    weaponDerived = {
      runes,
      effectiveDice: ws.damage.die ? runes.weaponDice : ws.damage.dice,
      effectiveTraits,
      isAgile,
      isFinesse: traitSet.has('finesse'),
      isPropulsive: traitSet.has('propulsive'),
      isThrown: effectiveTraits.some((t) => t === 'thrown' || t.startsWith('thrown-')),
      isRanged: typeof ws.range === 'number' && ws.range > 0,
      mapPenalties: isAgile ? [0, -4, -8] : [0, -5, -10],
    };
  } else if (itemType === 'armor') {
    const asys = system as unknown as ArmorSystemData;
    const evaluate = (invested: boolean): EvaluatedArmorRunes =>
      evaluateArmorRunes({
        potency: asys.runes.potency,
        resilient: asys.runes.resilient,
        property: asys.runes.property,
        invested,
        traits: ownTraits,
        materialType: normalizedMaterial,
        automaticPotency: automaticPotency?.defense ?? null,
      });
    addedTraits = evaluate(false).addedTraits;
    const worn = {
      ...parsed,
      system: { ...system, derived: {}, traits: { value: [...ownTraits, ...addedTraits] } },
    };
    const investment = isInvested(worn);
    system.invested = investment === true;
    const runes = evaluate(investment !== false);

    armorDerived = {
      runes,
      totalAcBonus: asys.acBonus + runes.acBonusAddition,
      resilientSaveBonus: runes.resilientSaveBonus,
      effectiveTraits: [...new Set([...ownTraits, ...addedTraits])],
    };
  } else if (itemType === 'shield') {
    const ssys = system as unknown as ShieldSystemData;
    const runes = evaluateShieldRunes({
      baseHardness: ssys.hardness,
      baseMaxHp: ssys.hp.max,
      reinforcing: ssys.runes.reinforcing,
      traits: ownTraits,
      baseItem: ssys.baseItem,
      materialType: normalizedMaterial,
      materialGrade: ssys.material.grade,
      specific: ssys.specific === true,
    });
    addedTraits = runes.addedTraits;
    const hp = Math.min(ssys.hp.value, runes.maxHp);
    system.hp = { ...ssys.hp, value: hp };

    shieldDerived = {
      runes,
      effectiveHardness: runes.hardness,
      effectiveMaxHp: runes.maxHp,
      effectiveBrokenThreshold: runes.brokenThreshold,
      isBroken: hp <= runes.brokenThreshold,
      isDestroyed: hp <= 0,
    };
  }

  if (isPhysical) {
    const { level, rarity, price } = valuationOf(parsed);
    const own = new Set(rawTraits?.value ?? []);
    system.level = level;
    system.price = { ...(system.price as Raw), value: price };
    system.traits = {
      ...rawTraits,
      rarity,
      value: [...own, ...addedTraits.filter((trait) => !own.has(trait))],
    };
    if (weaponDerived || armorDerived || shieldDerived) {
      const potency = itemType === 'armor' ? automaticPotency?.defense : automaticPotency?.attack;
      name = generatedName(parsed, potency ?? null);
    }
  }

  const derived: PreparedItemDerived = {
    source,
    automaticPotency,
    effectiveBulkLightUnits,
    effectiveBulkRu: formatLightUnitsAsBulk(effectiveBulkLightUnits, 'ru'),
    effectiveBulkEn: formatLightUnitsAsBulk(effectiveBulkLightUnits, 'en'),
    normalizedMaterial,
    weapon: weaponDerived,
    armor: armorDerived,
    shield: shieldDerived,
  };

  return { ...item, name, system: { ...system, derived } };
}
