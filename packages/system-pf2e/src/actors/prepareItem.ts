import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  applyMaterialBulkReduction,
  bulkItemOf,
  evaluateArmorRunes,
  evaluateShieldRunes,
  evaluateWeaponRunes,
  formatLightUnitsAsBulk,
  getMaterialSpec,
  isEquipped,
  isInvested,
  normalizePreciousMaterial,
  parseBulkToLightUnits,
  type EvaluatedArmorRunes,
  type EvaluatedShieldRunes,
  type EvaluatedWeaponRunes,
  type MaterialGrade,
} from '../inventory/index.js';
import { PHYSICAL_ITEM_TYPES } from '../constants/index.js';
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
  readonly adjustedStrengthReq: number | null;
  readonly adjustedCheckPenalty: number;
  readonly adjustedSpeedPenalty: number;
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
  readonly effectiveBulkLightUnits: number;
  readonly effectiveBulkRu: string;
  readonly effectiveBulkEn: string;
  readonly normalizedMaterial: string | null;
  readonly weapon?: PreparedWeaponDerived;
  readonly armor?: PreparedArmorDerived;
  readonly shield?: PreparedShieldDerived;
}

/**
 * Prepares derived data for any of the 23 PF2e item types:
 * - Validates and defaults system schema cleanly.
 * - Resolves Weapon/Armor/Shield Runes and Precious Materials (Dawnsilver, Duskwood, Orichalcum, etc.).
 * - Computes effective Bulk light units and weapon traits/MAP.
 */
export function preparePf2eItem(
  item: ItemDocument,
  _parentActor?: ActorDocument | null,
  /** Property runes a rule puts on a weapon; they need no free place. */
  grantedRunes: readonly string[] = [],
): ItemDocument {
  const itemType = item.type as Pf2eItemType;
  const schema = PF2E_ITEM_SCHEMAS[itemType];
  const system: Record<string, unknown> = schema
    ? (schema.parse(item.system ?? {}) as Record<string, unknown>)
    : { ...(item.system ?? {}) };

  const rawMaterial = (system.material as
    { type?: string | null; grade?: MaterialGrade | null } | undefined) ?? {
    type: null,
    grade: null,
  };
  const normalizedMaterial = normalizePreciousMaterial(rawMaterial.type);
  const matSpec = getMaterialSpec(normalizedMaterial);

  const parsed = { ...item, system };
  const equipped = isEquipped(parsed);
  if (PHYSICAL_ITEM_TYPES.has(itemType)) {
    system.invested = isInvested(parsed) === true;
    system.equipped = equipped;
  }
  const { bulk, wornBulk } = bulkItemOf(parsed);
  const effectiveBulkLightUnits = applyMaterialBulkReduction(
    parseBulkToLightUnits(equipped ? (wornBulk ?? bulk) : bulk),
    normalizedMaterial,
  );

  let weaponDerived: PreparedWeaponDerived | undefined;
  let armorDerived: PreparedArmorDerived | undefined;
  let shieldDerived: PreparedShieldDerived | undefined;

  if (itemType === 'weapon') {
    const ws = system as unknown as WeaponSystemData;
    const runes = evaluateWeaponRunes({
      potency: ws.runes.potency,
      striking: ws.runes.striking,
      property: ws.runes.property,
      granted: grantedRunes,
      baseDice: ws.damage.dice,
      materialType: normalizedMaterial,
      materialGrade: ws.material.grade,
    });
    const traitSet = new Set<string>([
      ...ws.traits.value.map((t) => t.toLowerCase()),
      ...runes.addedTraits,
    ]);
    const effectiveTraits = Array.from(traitSet);
    const isAgile = traitSet.has('agile');
    const isFinesse = traitSet.has('finesse');
    const isPropulsive = traitSet.has('propulsive');
    const isThrown = effectiveTraits.some((t) => t === 'thrown' || t.startsWith('thrown-'));
    const isRanged = typeof ws.range === 'number' && ws.range > 0;

    weaponDerived = {
      runes,
      effectiveDice: runes.weaponDice,
      effectiveTraits,
      isAgile,
      isFinesse,
      isPropulsive,
      isThrown,
      isRanged,
      mapPenalties: isAgile ? [0, -4, -8] : [0, -5, -10],
    };
  } else if (itemType === 'armor') {
    const asys = system as unknown as ArmorSystemData;
    const runes = evaluateArmorRunes({
      potency: asys.runes.potency,
      resilient: asys.runes.resilient,
      property: asys.runes.property,
      materialType: normalizedMaterial,
      materialGrade: asys.material.grade,
    });

    const adjustedStrengthReq =
      asys.strength === null ? null : asys.strength - (matSpec?.armorStrengthReduction ?? 0);
    const adjustedCheckPenalty = Math.min(
      0,
      asys.checkPenalty + (matSpec?.armorCheckPenaltyReduction ?? 0),
    );
    const adjustedSpeedPenalty = Math.min(
      0,
      asys.speedPenalty + (matSpec?.armorSpeedPenaltyReductionFt ?? 0),
    );
    const traitSet = new Set<string>([
      ...asys.traits.value.map((t) => t.toLowerCase()),
      ...runes.addedTraits,
    ]);

    armorDerived = {
      runes,
      totalAcBonus: asys.acBonus + runes.acBonusAddition,
      resilientSaveBonus: runes.resilientSaveBonus,
      adjustedStrengthReq,
      adjustedCheckPenalty,
      adjustedSpeedPenalty,
      effectiveTraits: Array.from(traitSet),
    };
  } else if (itemType === 'shield') {
    const ssys = system as unknown as ShieldSystemData;
    const runes = evaluateShieldRunes({
      baseHardness: ssys.hardness,
      baseMaxHp: ssys.hp.max,
      baseBrokenThreshold: ssys.brokenThreshold ?? undefined,
      reinforcing: ssys.runes.reinforcing,
    });

    shieldDerived = {
      runes,
      effectiveHardness: runes.hardness,
      effectiveMaxHp: runes.maxHp,
      effectiveBrokenThreshold: runes.brokenThreshold,
      isBroken: ssys.hp.value <= runes.brokenThreshold,
      isDestroyed: ssys.hp.value <= 0,
    };
  }

  const derived: PreparedItemDerived = {
    effectiveBulkLightUnits,
    effectiveBulkRu: formatLightUnitsAsBulk(effectiveBulkLightUnits, 'ru'),
    effectiveBulkEn: formatLightUnitsAsBulk(effectiveBulkLightUnits, 'en'),
    normalizedMaterial,
    weapon: weaponDerived,
    armor: armorDerived,
    shield: shieldDerived,
  };

  return {
    ...item,
    system: {
      ...system,
      derived,
    },
  };
}
