import { CREATURE_SIZE_DATA, type CarryType, type CreatureSize } from '../constants/index.js';
import { calculateCoinsBulk, type Coins } from './coins.js';
import { getMaterialSpec } from './runes.js';

/**
 * Exact PF2e Remaster Bulk, Containers, Encumbrance & Invested Engine:
 * - Zero floating-point error: all Bulk is computed in integer **Light Units** (`1B = 10L`, `L = 1`, `— = 0`).
 * - `10L = 1B`; partial Light (`< 10L`) does NOT round up to full Bulk (`floor(totalLight / 10)`).
 * - `1000 coins = 1B` (regardless of denomination).
 * - Regular containers (e.g. Backpack): ignore up to `bulkReduction` (2B) of contents ONLY when worn.
 * - Extradimensional containers (e.g. Spacious Pouch): contents add 0 Bulk to actor (checked against
 *   internal capacity) and trigger a structured `extradimensional-nesting` warning if nested!
 * - Encumbered when carried Bulk > `5 + STR`; max Bulk = `10 + STR` (scaled by creature size & modifiers).
 * - Invested items tracked against limit (default `10`).
 */

export type BulkValue = '-' | 'L' | number;

export const LIGHT_UNITS_PER_BULK = 10;

export function parseBulkToLightUnits(raw: BulkValue | string | null | undefined): number {
  if (raw === null || raw === undefined || raw === '' || raw === '-' || raw === '—') {
    return 0;
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    // Allow 0.1 as shorthand for Light (L), integers as full Bulk
    if (Math.abs(raw - 0.1) < 1e-6) return 1;
    return Math.round(raw * LIGHT_UNITS_PER_BULK);
  }
  const s = raw.trim().toUpperCase();
  if (s === 'L' || s === 'Л') return 1;
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) {
    if (Math.abs(num - 0.1) < 1e-6) return 1;
    return Math.round(num * LIGHT_UNITS_PER_BULK);
  }
  return 0;
}

/**
 * Applies PF2e precious-material Bulk reduction (Dawnsilver / Duskwood / Noqual):
 * - >= 2B -> reduced by 1B
 * - 1B -> reduced to L (1 light unit)
 * - L or negligible -> unchanged
 */
export function applyMaterialBulkReduction(
  lightUnits: number,
  materialType?: string | null,
): number {
  const mat = getMaterialSpec(materialType);
  if (!mat?.reducesBulk) return lightUnits;
  if (lightUnits >= 2 * LIGHT_UNITS_PER_BULK) {
    return lightUnits - LIGHT_UNITS_PER_BULK;
  }
  if (lightUnits >= LIGHT_UNITS_PER_BULK) {
    return 1; // 1B -> L
  }
  return lightUnits;
}

export function formatLightUnitsAsBulk(lightUnits: number, locale: 'ru' | 'en' = 'ru'): string {
  const safe = Math.max(0, Math.trunc(lightUnits));
  if (safe === 0) return '—';
  const full = Math.floor(safe / LIGHT_UNITS_PER_BULK);
  const light = safe % LIGHT_UNITS_PER_BULK;
  const lightUnit = locale === 'ru' ? 'Л' : 'L';
  if (full === 0) return `${light}${lightUnit}`;
  if (light === 0) return `${full}`;
  return `${full} ${light}${lightUnit}`;
}

export interface BulkInventoryItem {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly bulk: BulkValue;
  /** Optional bulk override when worn (e.g. Backpack is `'-'` when worn, `'L'` when stowed). */
  readonly wornBulk?: BulkValue | null;
  readonly quantity: number;
  /** Number of items per `bulk` unit (default `1`, e.g. `10` for arrows where 10 arrows = L). */
  readonly stackSize?: number;
  readonly carryType: CarryType;
  readonly containerId: string | null;
  readonly invested?: boolean;
  readonly materialType?: string | null;
  // Container-only fields (for `backpack`)
  readonly isContainer?: boolean;
  readonly bulkCapacity?: number;
  readonly bulkReduction?: number;
  readonly extradimensional?: boolean;
}

export type InventoryWarningCode =
  | 'extradimensional-nesting'
  | 'container-over-capacity'
  | 'container-cycle'
  | 'over-encumbered'
  | 'over-bulk-limit'
  | 'over-invested';

export interface InventoryWarning {
  readonly code: InventoryWarningCode;
  readonly itemId?: string;
  readonly messageRu: string;
  readonly messageEn: string;
}

export interface ContainerBulkSummary {
  readonly id: string;
  readonly name: string;
  readonly contentsLightUnits: number;
  readonly contentsBulk: number;
  readonly capacityBulk: number;
  readonly reductionAppliedLightUnits: number;
  readonly extradimensional: boolean;
  readonly isOverCapacity: boolean;
  readonly effectiveCarriedLightUnits: number;
}

export interface InventoryBulkSummary {
  readonly totalLightUnits: number;
  /** Full Bulk integer (`floor(totalLightUnits / 10)`), used for encumbrance checks. */
  readonly carriedBulk: number;
  /** Remainder Light units (`0..9`). */
  readonly remainderLight: number;
  readonly coinsBulk: number;
  readonly encumberedAfter: number;
  readonly maxBulk: number;
  readonly isEncumbered: boolean;
  readonly isOverLimit: boolean;
  readonly investedCount: number;
  readonly investedMax: number;
  readonly isOverInvested: boolean;
  readonly containers: readonly ContainerBulkSummary[];
  readonly warnings: readonly InventoryWarning[];
  readonly formattedRu: string;
  readonly formattedEn: string;
}

export interface BulkCalculationOptions {
  readonly size?: CreatureSize;
  /** Extra bonus to encumbered threshold (e.g. Hefty Hauler `+2`). */
  readonly encumberedBonus?: number;
  /** Extra bonus to max Bulk limit (e.g. Hefty Hauler `+2`). */
  readonly maxBulkBonus?: number;
  /** Extra bonus to Invested item limit (default base `10`). */
  readonly investedMaxBonus?: number;
}

function computeSingleItemLightUnits(item: BulkInventoryItem): number {
  const qty = Math.max(0, Math.trunc(item.quantity));
  if (qty === 0) return 0;

  const rawBulk =
    item.carryType === 'worn' && item.wornBulk !== undefined && item.wornBulk !== null
      ? item.wornBulk
      : item.bulk;

  const perUnitLight = applyMaterialBulkReduction(
    parseBulkToLightUnits(rawBulk),
    item.materialType,
  );
  if (perUnitLight === 0) return 0;

  const stackSize = Math.max(1, Math.trunc(item.stackSize ?? 1));
  if (stackSize > 1) {
    return Math.floor(qty / stackSize) * perUnitLight;
  }
  return qty * perUnitLight;
}

/**
 * Computes full PF2e Remaster inventory Bulk, container reductions, extradimensional pouches,
 * coin Bulk, encumbrance thresholds, invested item count, and structural warnings.
 */
export function calculateInventoryBulk(
  items: readonly BulkInventoryItem[],
  coins: Partial<Coins>,
  strengthMod: number,
  options: BulkCalculationOptions = {},
): InventoryBulkSummary {
  const warnings: InventoryWarning[] = [];
  const byId = new Map<string, BulkInventoryItem>();
  const childrenByContainer = new Map<string, BulkInventoryItem[]>();

  for (const item of items) {
    byId.set(item.id, item);
  }

  // Detect container cycles and build parent -> children adjacency
  const rootItems: BulkInventoryItem[] = [];
  const brokenCycleIds = new Set<string>();

  for (const item of items) {
    if (!item.containerId || !byId.has(item.containerId)) {
      rootItems.push(item);
      continue;
    }

    // Walk up ancestor chain to detect cycles
    const seen = new Set<string>([item.id]);
    let cur: string | null = item.containerId;
    let hasCycle = false;
    while (cur) {
      if (seen.has(cur)) {
        hasCycle = true;
        break;
      }
      seen.add(cur);
      cur = byId.get(cur)?.containerId ?? null;
    }

    if (hasCycle) {
      brokenCycleIds.add(item.id);
      warnings.push({
        code: 'container-cycle',
        itemId: item.id,
        messageRu: `Обнаружена циклическая вложенность контейнера «${item.name}».`,
        messageEn: `Circular container nesting detected for "${item.name}".`,
      });
      rootItems.push(item);
      continue;
    }

    let list = childrenByContainer.get(item.containerId);
    if (!list) {
      list = [];
      childrenByContainer.set(item.containerId, list);
    }
    list.push(item);
  }

  const containerSummaries: ContainerBulkSummary[] = [];

  // Recursive evaluator: returns carried light units contributed to parent (or actor if top-level)
  const evaluateNode = (
    item: BulkInventoryItem,
    insideExtradimensional: boolean,
    parentDropped: boolean,
  ): number => {
    const isDropped = parentDropped || item.carryType === 'dropped';
    const selfLight = isDropped ? 0 : computeSingleItemLightUnits(item);

    const isContainer = Boolean(item.isContainer || item.type === 'backpack');
    if (!isContainer) {
      return selfLight;
    }

    const isExtradimensional = Boolean(item.extradimensional);
    if (isExtradimensional && insideExtradimensional) {
      warnings.push({
        code: 'extradimensional-nesting',
        itemId: item.id,
        messageRu: `Опасность! Экстрамерный контейнер «${item.name}» помещён внутрь другого экстрамерного пространства.`,
        messageEn: `Warning! Extradimensional container "${item.name}" is nested inside another extradimensional space.`,
      });
    }

    const children = childrenByContainer.get(item.id) ?? [];
    let contentsLight = 0;
    for (const child of children) {
      contentsLight += evaluateNode(
        child,
        insideExtradimensional || isExtradimensional,
        isDropped,
      );
    }

    const capacityBulk = Math.max(0, item.bulkCapacity ?? 4);
    const contentsBulk = Math.floor(contentsLight / LIGHT_UNITS_PER_BULK);
    const isOverCapacity =
      capacityBulk > 0 && contentsLight > capacityBulk * LIGHT_UNITS_PER_BULK;

    if (isOverCapacity) {
      warnings.push({
        code: 'container-over-capacity',
        itemId: item.id,
        messageRu: `Контейнер «${item.name}» переполнен (${formatLightUnitsAsBulk(contentsLight, 'ru')} / ${capacityBulk}).`,
        messageEn: `Container "${item.name}" exceeds capacity (${formatLightUnitsAsBulk(contentsLight, 'en')} / ${capacityBulk}).`,
      });
    }

    let effectiveContentsLight = contentsLight;
    let reductionAppliedLight = 0;

    if (isDropped) {
      effectiveContentsLight = 0;
    } else if (isExtradimensional) {
      // Extradimensional container negates all internal weight for the carrier!
      reductionAppliedLight = contentsLight;
      effectiveContentsLight = 0;
    } else if (item.carryType === 'worn' && (item.bulkReduction ?? 0) > 0) {
      // Regular Backpack reduces up to `bulkReduction` (2B = 20L) ONLY when worn
      const maxRedLight = Math.round((item.bulkReduction ?? 0) * LIGHT_UNITS_PER_BULK);
      reductionAppliedLight = Math.min(contentsLight, maxRedLight);
      effectiveContentsLight = contentsLight - reductionAppliedLight;
    }

    const effectiveCarriedLight = selfLight + effectiveContentsLight;

    containerSummaries.push({
      id: item.id,
      name: item.name,
      contentsLightUnits: contentsLight,
      contentsBulk,
      capacityBulk,
      reductionAppliedLightUnits: reductionAppliedLight,
      extradimensional: isExtradimensional,
      isOverCapacity,
      effectiveCarriedLightUnits: effectiveCarriedLight,
    });

    return effectiveCarriedLight;
  };

  let totalLightUnits = 0;
  for (const root of rootItems) {
    totalLightUnits += evaluateNode(root, false, false);
  }

  const coinsBulk = calculateCoinsBulk(coins);
  totalLightUnits += coinsBulk * LIGHT_UNITS_PER_BULK;

  const carriedBulk = Math.floor(totalLightUnits / LIGHT_UNITS_PER_BULK);
  const remainderLight = totalLightUnits % LIGHT_UNITS_PER_BULK;

  const sizeMult = CREATURE_SIZE_DATA[options.size ?? 'med'].bulkMultiplier;
  const encumberedAfter = Math.max(
    0,
    Math.floor((5 + strengthMod + (options.encumberedBonus ?? 0)) * sizeMult),
  );
  const maxBulk = Math.max(
    1,
    Math.floor((10 + strengthMod + (options.maxBulkBonus ?? 0)) * sizeMult),
  );

  const isEncumbered = carriedBulk > encumberedAfter;
  const isOverLimit = carriedBulk > maxBulk;

  if (isOverLimit) {
    warnings.push({
      code: 'over-bulk-limit',
      messageRu: `Превышен предел нагрузки (${carriedBulk} / ${maxBulk})! Персонаж не может нести столько снаряжения.`,
      messageEn: `Exceeded maximum Bulk limit (${carriedBulk} / ${maxBulk})!`,
    });
  } else if (isEncumbered) {
    warnings.push({
      code: 'over-encumbered',
      messageRu: `Персонаж перегружен (${carriedBulk} > ${encumberedAfter}): неуклюжесть 1 и −10 фт к скорости.`,
      messageEn: `Character is Encumbered (${carriedBulk} > ${encumberedAfter}): Clumsy 1 and -10 ft speed penalty.`,
    });
  }

  // Count invested items (non-dropped)
  let investedCount = 0;
  for (const item of items) {
    if (item.invested && item.carryType !== 'dropped') {
      investedCount++;
    }
  }
  const investedMax = Math.max(0, 10 + (options.investedMaxBonus ?? 0));
  const isOverInvested = investedCount > investedMax;

  if (isOverInvested) {
    warnings.push({
      code: 'over-invested',
      messageRu: `Превышен лимит вложенных предметов (${investedCount} / ${investedMax}).`,
      messageEn: `Exceeded invested item limit (${investedCount} / ${investedMax}).`,
    });
  }

  return {
    totalLightUnits,
    carriedBulk,
    remainderLight,
    coinsBulk,
    encumberedAfter,
    maxBulk,
    isEncumbered,
    isOverLimit,
    investedCount,
    investedMax,
    isOverInvested,
    containers: containerSummaries,
    warnings,
    formattedRu: formatLightUnitsAsBulk(totalLightUnits, 'ru'),
    formattedEn: formatLightUnitsAsBulk(totalLightUnits, 'en'),
  };
}
