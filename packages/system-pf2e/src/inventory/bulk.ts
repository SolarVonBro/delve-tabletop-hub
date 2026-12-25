import type { CarryType, CreatureSize } from '../constants/index.js';
import { calculateCoinsBulk, type Coins } from './coins.js';
import { getMaterialSpec } from './runes.js';

/**
 * Bulk, containers, encumbrance and investiture as in `foundryvtt/pf2e` (`actor/inventory/bulk.ts`,
 * `item/physical/bulk.ts`, `item/container/document.ts`):
 * - All Bulk is counted in whole **Light Units** (`1B = 10L`, `L = 1`, `— = 0`), without rounding errors;
 *   ten Light make 1 Bulk, fewer do not count against the limits.
 * - Ammunition weighs by the stack (10 arrows = L), and equal stacks are counted together wherever they
 *   lie loose or in a quiver; 1000 coins = 1 Bulk.
 * - A container takes the ignored Bulk off its contents, unless it is overfilled or is an extradimensional
 *   space inside another one.
 * - Items are weighed for the size of their carrier: a Large sword is heavier for a Medium creature.
 * - Encumbered above `5 + STR`, the maximum is `10 + STR`; dropped items are not carried.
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
  /** Bulk while equipped, when it differs (a Backpack is `'-'` on the back and `'L'` otherwise). */
  readonly wornBulk?: BulkValue | null;
  /** In use now (`isEquipped`); by default, what is worn. */
  readonly equipped?: boolean;
  readonly size?: CreatureSize;
  /** Stacks of one kind are counted together. */
  readonly stackGroup?: string | null;
  /** Items attached to this one. */
  readonly subitems?: readonly BulkInventoryItem[];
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
  /** `false` for a quiver or a bandolier: what lies in it is at hand. */
  readonly stowing?: boolean;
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
  /** Above 100 = overfilled. */
  readonly percentFull: number;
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
  /** What the two limits are made of. */
  readonly strengthMod: number;
  readonly encumberedAddend: number;
  readonly maxAddend: number;
  /** How far the load is on the way to the maximum, up to 100. */
  readonly maxPercentage: number;
  readonly containers: readonly ContainerBulkSummary[];
  /** Light units of every stack; of a container with its contents. */
  readonly itemLightUnits: Readonly<Record<string, number>>;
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
  /** The limit itself, when a feat replaces it. */
  readonly investedMax?: number;
}

const SIZE_STEPS: readonly CreatureSize[] = ['tiny', 'med', 'lg', 'huge', 'grg'];
const sizeStep = (size: CreatureSize | undefined): number =>
  Math.max(0, SIZE_STEPS.indexOf(!size || size === 'sm' ? 'med' : size));

/** Bulk of an item of one size for a creature of another (`Bulk#convertToSize`). */
export function convertBulkToSize(
  lightUnits: number,
  itemSize: CreatureSize | undefined,
  carrierSize: CreatureSize | undefined,
): number {
  let out = lightUnits;
  const steps = sizeStep(itemSize) - sizeStep(carrierSize);
  for (let i = 0; i < steps; i++) out = out === 0 ? 1 : out < 10 ? 10 : out * 2;
  for (let i = 0; i > steps; i--) {
    out = out <= 1 ? 0 : out <= 10 ? 1 : Math.floor(out / 20) * LIGHT_UNITS_PER_BULK;
  }
  return out;
}

/** Bulk of one unit where it is now, for its carrier. */
function unitLightUnits(item: BulkInventoryItem, size: CreatureSize | undefined): number {
  const isEquipped = item.equipped ?? item.carryType === 'worn';
  const raw = isEquipped && item.wornBulk != null ? item.wornBulk : item.bulk;
  const own = applyMaterialBulkReduction(parseBulkToLightUnits(raw), item.materialType);
  return size === undefined ? own : convertBulkToSize(own, item.size, size);
}

const quantityOf = (item: BulkInventoryItem): number => Math.max(0, Math.trunc(item.quantity));
const stackSizeOf = (item: BulkInventoryItem): number =>
  Math.max(1, Math.trunc(item.stackSize ?? 1));
const isContainer = (item: BulkInventoryItem): boolean =>
  Boolean(item.isContainer || item.type === 'backpack');

/** The Bulk column, encumbrance and investiture of everything a creature has with it. */
export function calculateInventoryBulk(
  items: readonly BulkInventoryItem[],
  coins: Partial<Coins>,
  strengthMod: number,
  options: BulkCalculationOptions = {},
): InventoryBulkSummary {
  const warnings: InventoryWarning[] = [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const childrenByContainer = new Map<string, BulkInventoryItem[]>();
  const rootItems: BulkInventoryItem[] = [];

  for (const item of items) {
    const parent = item.containerId ? byId.get(item.containerId) : undefined;
    if (!parent) {
      rootItems.push(item);
      continue;
    }
    const seen = new Set<string>([item.id]);
    let cur: string | null = parent.id;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      cur = byId.get(cur)?.containerId ?? null;
    }
    if (cur) {
      warnings.push({
        code: 'container-cycle',
        itemId: item.id,
        messageRu: `Обнаружена циклическая вложенность контейнера «${item.name}».`,
        messageEn: `Circular container nesting detected for "${item.name}".`,
      });
      rootItems.push(item);
      continue;
    }
    childrenByContainer.set(parent.id, [...(childrenByContainer.get(parent.id) ?? []), item]);
  }
  const cycleIds = new Set(warnings.map((w) => w.itemId));

  const { size } = options;
  const itemLightUnits: Record<string, number> = {};
  const containerSummaries: ContainerBulkSummary[] = [];

  const ownLight = (item: BulkInventoryItem): number =>
    Math.floor(quantityOf(item) / stackSizeOf(item)) * unitLightUnits(item, size) +
    (item.subitems ?? []).reduce((sum, sub) => sum + ownLight(sub), 0);

  /** The Bulk of things that lie together. */
  const totalOf = (list: readonly BulkInventoryItem[]): number => {
    const stacks = new Map<string, { quantity: number; per: number; unit: number }>();
    let total = 0;
    const add = (item: BulkInventoryItem): void => {
      // A quiver is not a place of its own: the arrows count with the others
      if (isContainer(item) && item.stowing === false) {
        (childrenByContainer.get(item.id) ?? []).forEach(add);
        return;
      }
      const per = stackSizeOf(item);
      if (isContainer(item) || per === 1) {
        total += itemLightUnits[item.id] ?? 0;
        return;
      }
      const unit = unitLightUnits(item, size);
      const key = `${item.stackGroup ?? ''}-${per}-${unit}`;
      const quantity = (stacks.get(key)?.quantity ?? 0) + quantityOf(item);
      stacks.set(key, { quantity, per, unit });
    };
    list.forEach(add);
    for (const { quantity, per, unit } of stacks.values())
      total += Math.floor(quantity / per) * unit;
    return total;
  };

  const evaluate = (item: BulkInventoryItem, insideExtradimensional: boolean): void => {
    const own = ownLight(item);
    if (!isContainer(item)) {
      itemLightUnits[item.id] = own;
      return;
    }
    const isExtradimensional = item.extradimensional === true;
    const isParadox = isExtradimensional && insideExtradimensional;
    if (isParadox) {
      warnings.push({
        code: 'extradimensional-nesting',
        itemId: item.id,
        messageRu: `Экстрамерный контейнер «${item.name}» лежит внутри другого экстрамерного пространства: он не уменьшает вес.`,
        messageEn: `Extradimensional container "${item.name}" is inside another extradimensional space: it does not reduce Bulk.`,
      });
    }
    const children = childrenByContainer.get(item.id) ?? [];
    for (const child of children) evaluate(child, insideExtradimensional || isExtradimensional);

    const contentsLight = totalOf(children);
    const contentsBulk = Math.floor(contentsLight / LIGHT_UNITS_PER_BULK);
    const capacityBulk = Math.max(0, item.bulkCapacity ?? 4);
    const filled =
      capacityBulk > 0 ? (contentsLight / (capacityBulk * LIGHT_UNITS_PER_BULK)) * 100 : 0;
    const percentFull = Math.floor(filled > 100 ? (contentsBulk / capacityBulk) * 100 : filled);
    const isOverCapacity = percentFull > 100;
    if (isOverCapacity) {
      warnings.push({
        code: 'container-over-capacity',
        itemId: item.id,
        messageRu: `Контейнер «${item.name}» переполнен (${formatLightUnitsAsBulk(contentsLight, 'ru')} / ${capacityBulk}).`,
        messageEn: `Container "${item.name}" exceeds capacity (${formatLightUnitsAsBulk(contentsLight, 'en')} / ${capacityBulk}).`,
      });
    }
    const ignored =
      isOverCapacity || isParadox
        ? 0
        : Math.min(contentsLight, Math.round((item.bulkReduction ?? 0) * LIGHT_UNITS_PER_BULK));
    const effectiveCarriedLight = own + contentsLight - ignored;
    itemLightUnits[item.id] = effectiveCarriedLight;
    containerSummaries.push({
      id: item.id,
      name: item.name,
      contentsLightUnits: contentsLight,
      contentsBulk,
      capacityBulk,
      reductionAppliedLightUnits: ignored,
      extradimensional: isExtradimensional,
      isOverCapacity,
      effectiveCarriedLightUnits: effectiveCarriedLight,
      percentFull,
    });
  };

  // Members of a ring of containers are shown loose, without looking into them again
  for (const root of rootItems) {
    if (cycleIds.has(root.id)) itemLightUnits[root.id] = ownLight(root);
    else evaluate(root, false);
  }

  const coinsBulk = calculateCoinsBulk(coins);
  const totalLightUnits =
    totalOf(rootItems.filter((item) => item.carryType !== 'dropped')) +
    coinsBulk * LIGHT_UNITS_PER_BULK;

  const carriedBulk = Math.floor(totalLightUnits / LIGHT_UNITS_PER_BULK);
  const remainderLight = totalLightUnits % LIGHT_UNITS_PER_BULK;

  const encumberedAddend = options.encumberedBonus ?? 0;
  const maxAddend = options.maxBulkBonus ?? 0;
  const encumberedAfter = Math.floor(5 + strengthMod + encumberedAddend);
  const maxBulk = Math.floor(10 + strengthMod + maxAddend);
  const maxPercentage = Math.max(
    0,
    Math.min(100, Math.floor((totalLightUnits / Math.max(1, maxBulk * 10 + 10)) * 100)),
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
  const investedMax = Math.max(0, (options.investedMax ?? 10) + (options.investedMaxBonus ?? 0));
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
    strengthMod,
    encumberedAddend,
    maxAddend,
    maxPercentage,
    containers: containerSummaries,
    itemLightUnits,
    warnings,
    formattedRu: formatLightUnitsAsBulk(totalLightUnits, 'ru'),
    formattedEn: formatLightUnitsAsBulk(totalLightUnits, 'en'),
  };
}
