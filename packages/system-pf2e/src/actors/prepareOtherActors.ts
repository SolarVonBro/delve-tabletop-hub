import { cloneDefault, createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { IwrProfile } from '../damage/iwr.js';
import {
  SKILL_SLUGS,
  SPEED_TYPES,
  type CreatureSize,
  type SaveType,
  type SkillSlug,
  type SpeedType,
} from '../constants/index.js';
import {
  addCoins,
  calculateInventoryBulk,
  coinsToCopper,
  copperToCoins,
  multiplyCoinsValue,
  normalizeCoins,
  splitCoinsEvenly,
  subtractCoins,
  type BulkInventoryItem,
  type Coins,
  type InventoryBulkSummary,
} from '../inventory/index.js';
import {
  FamiliarSystemSchema,
  HazardSystemSchema,
  LootSystemSchema,
  PartySystemSchema,
  VehicleSystemSchema,
  type FamiliarSystemData,
  type HazardSystemData,
  type LootSystemData,
  type NpcSystemData,
  type PartySystemData,
  type VehicleSystemData,
} from '../schemas/index.js';
import {
  applyModifierAdjustments,
  mergeIwrWithSynthetics,
  processRuleElements,
  type Pf2eAuraDefinition,
  type RuleElementSynthetics,
} from '../rules/elements/index.js';
import {
  buildRollOptions,
  collectBySelector,
  resolveStatisticModifiers,
  type Pf2eModifierInput,
} from '../rules/modifiers/index.js';
import {
  applyActorTraits,
  prepareCharacterData,
  registerConditionModifiers,
  type CharacterDerivedData,
  type Pf2ePrepareOptions,
} from './prepareCharacter.js';
import { prepareNpcStrike, type NpcStrikeSetup, type PreparedNpcStrike } from './npcStrikes.js';
import { preparePf2eItem } from './prepareItem.js';
import { collectRuleBatches } from './ruleBatches.js';
import { selectBaseSpeed } from './strikeRules.js';

// ---------------------------------------------------------------------------
// 1. HAZARD (Simple & Complex)
// ---------------------------------------------------------------------------
export interface HazardDerivedData {
  readonly level: number;
  readonly isComplex: boolean;
  readonly stealthBonus: number;
  readonly stealthDC: number;
  readonly ac: number;
  readonly hardness: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly brokenThreshold: number;
  readonly isBroken: boolean;
  readonly isDestroyed: boolean;
  readonly strikes: readonly PreparedNpcStrike[];
  readonly iwr: IwrProfile;
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
}

export function prepareHazardData(actor: ActorDocument, options: Pf2ePrepareOptions = {}): ActorDocument {
  const sys: HazardSystemData = HazardSystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));
  const bt = sys.attributes.hp.brokenThreshold ?? Math.floor(sys.attributes.hp.max / 2);

  const { level } = sys.details;
  const { rollOptionToggles } = sys as Partial<Pick<NpcSystemData, 'rollOptionToggles'>>;
  const toggles = { ...rollOptionToggles, ...options.toggles };
  const rollOptions = buildRollOptions({
    self: { type: 'hazard', level, traits: sys.traits.value },
    toggles,
    extra: options.extraRollOptions,
  });
  const synthetics = processRuleElements({
    actorLevel: level,
    abilities: {},
    rollOptions,
    toggles,
    targetTokenId: options.targetTokenId,
    batches: collectRuleBatches({ source: `hazard:${actor.name}`, level, rules: sys.rules, items: preparedItems }),
    actorData: { attributes: { ...sys.attributes, hp: { ...sys.attributes.hp } } },
  });
  for (const option of synthetics.rollOptions) rollOptions.add(option);
  const setup: NpcStrikeSetup = {
    synthetics,
    rollOptions,
    domainMap: synthetics.modifiers,
    damageDelta: 0,
    extraModifiers: [],
  };

  const derived: HazardDerivedData = {
    level,
    isComplex: sys.details.isComplex,
    stealthBonus: sys.attributes.stealth.value,
    stealthDC: sys.attributes.stealth.dc,
    ac: sys.attributes.ac,
    hardness: sys.attributes.hardness,
    hp: sys.attributes.hp.value,
    maxHp: sys.attributes.hp.max,
    brokenThreshold: bt,
    isBroken: sys.attributes.hp.max > 0 && sys.attributes.hp.value <= bt,
    isDestroyed: sys.attributes.hp.max > 0 && sys.attributes.hp.value <= 0,
    strikes: preparedItems.filter((it) => it.type === 'melee').map((it) => prepareNpcStrike(it, setup)),
    iwr: mergeIwrWithSynthetics(sys.attributes.iwr, synthetics),
    synthetics,
    rollOptions: [...rollOptions],
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sys,
      derived,
    },
  };
}

// ---------------------------------------------------------------------------
// 2. LOOT & MERCHANT (Chest / Corpse / Shop Transactions)
// ---------------------------------------------------------------------------
export interface LootDerivedData {
  readonly sheetType: 'Loot' | 'Merchant';
  readonly isMerchant: boolean;
  readonly itemCount: number;
  readonly itemsValueCp: number;
  readonly coinsValueCp: number;
  readonly totalValueCp: number;
  readonly isEmpty: boolean;
  readonly bulk: InventoryBulkSummary;
}

function getItemUnitPriceCp(item: ItemDocument): number {
  const price = item.system.price as { value?: Partial<Coins>; per?: number } | undefined;
  if (!price?.value) return 0;
  const per = Math.max(1, price.per ?? 1);
  return coinsToCopper(price.value) / per;
}

function extractBulkItems(items: readonly ItemDocument[]): BulkInventoryItem[] {
  return items.map((item) => {
    const isys = item.system as Record<string, unknown>;
    return {
      id: item.id,
      name: item.name,
      type: item.type,
      bulk: (isys.bulk as '-' | 'L' | number) ?? '-',
      wornBulk: (isys.wornBulk as '-' | 'L' | number | null | undefined) ?? null,
      quantity: typeof isys.quantity === 'number' ? isys.quantity : 1,
      stackSize: typeof isys.stackSize === 'number' ? isys.stackSize : 1,
      carryType: (isys.carryType as BulkInventoryItem['carryType']) ?? 'stowed',
      containerId: (isys.containerId as string | null) ?? null,
      invested: false,
      isContainer: item.type === 'backpack',
      bulkCapacity: typeof isys.bulkCapacity === 'number' ? isys.bulkCapacity : undefined,
      bulkReduction: typeof isys.bulkReduction === 'number' ? isys.bulkReduction : undefined,
      extradimensional: Boolean(isys.extradimensional),
    };
  });
}

export function prepareLootData(actor: ActorDocument): ActorDocument {
  const sys: LootSystemData = LootSystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));

  let itemsValueCp = 0;
  for (const item of preparedItems) {
    const qty = typeof item.system.quantity === 'number' ? item.system.quantity : 1;
    itemsValueCp += Math.round(getItemUnitPriceCp(item) * qty);
  }
  const coinsValueCp = coinsToCopper(sys.coins);
  const bulk = calculateInventoryBulk(extractBulkItems(preparedItems), sys.coins, 0);

  const derived: LootDerivedData = {
    sheetType: sys.lootSheetType,
    isMerchant: sys.lootSheetType === 'Merchant',
    itemCount: preparedItems.length,
    itemsValueCp,
    coinsValueCp,
    totalValueCp: itemsValueCp + coinsValueCp,
    isEmpty: preparedItems.length === 0 && coinsValueCp === 0,
    bulk,
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sys,
      derived,
    },
  };
}

export interface LootCoinSplitOutcome {
  readonly updatedLoot: ActorDocument;
  readonly updatedRecipients: readonly ActorDocument[];
  readonly sharePerRecipient: Coins;
  readonly remainder: Coins;
}

/** Splits coins stored on a Loot or Party actor evenly across recipients. */
export function splitActorCoins(
  sourceActor: ActorDocument,
  recipients: readonly ActorDocument[],
): LootCoinSplitOutcome {
  const src = cloneDefault(sourceActor);
  const sourceCoins = normalizeCoins(src.system.coins as Partial<Coins> | undefined);
  if (recipients.length === 0) {
    return {
      updatedLoot: src,
      updatedRecipients: [],
      sharePerRecipient: { pp: 0, gp: 0, sp: 0, cp: 0 },
      remainder: sourceCoins,
    };
  }

  const split = splitCoinsEvenly(sourceCoins, recipients.length);
  src.system.coins = split.remainder;

  const updatedRecipients = recipients.map((rec, idx) => {
    const clone = cloneDefault(rec);
    const cur = normalizeCoins(clone.system.coins as Partial<Coins> | undefined);
    clone.system.coins = addCoins(cur, split.shares[idx]!);
    return clone;
  });

  return {
    updatedLoot: src,
    updatedRecipients,
    sharePerRecipient: split.shares[0]!,
    remainder: split.remainder,
  };
}

export interface TransferItemOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly updatedSource: ActorDocument;
  readonly updatedTarget: ActorDocument;
  readonly transferredQuantity: number;
}

/** Transfers whole or partial quantity of an item from `source` actor to `target` actor. */
export function transferInventoryItem(
  sourceActor: ActorDocument,
  targetActor: ActorDocument,
  itemId: string,
  quantity?: number,
): TransferItemOutcome {
  const src = cloneDefault(sourceActor);
  const tgt = cloneDefault(targetActor);

  const idx = src.items.findIndex((i) => i.id === itemId);
  if (idx < 0) {
    return {
      ok: false,
      error: `Item "${itemId}" not found on source actor.`,
      updatedSource: src,
      updatedTarget: tgt,
      transferredQuantity: 0,
    };
  }

  const item = src.items[idx]!;
  const availQty = typeof item.system.quantity === 'number' ? item.system.quantity : 1;
  const moveQty = Math.min(availQty, Math.max(1, Math.trunc(quantity ?? availQty)));

  if (moveQty >= availQty) {
    src.items.splice(idx, 1);
    const moved = cloneDefault(item);
    moved.system.containerId = null;
    moved.system.equipped = false;
    moved.system.invested = false;
    tgt.items.push(moved);
  } else {
    item.system.quantity = availQty - moveQty;
    const splitItem = createDocument('Item', {
      name: item.name,
      type: item.type,
      img: item.img,
      system: {
        ...cloneDefault(item.system),
        quantity: moveQty,
        containerId: null,
        equipped: false,
        invested: false,
      },
    });
    tgt.items.push(splitItem);
  }

  return {
    ok: true,
    updatedSource: src,
    updatedTarget: tgt,
    transferredQuantity: moveQty,
  };
}

/** Auto-collects physical items and coins from defeated NPCs into a Loot chest actor. */
export function collectLootFromDefeated(
  lootActor: ActorDocument,
  defeatedActors: readonly ActorDocument[],
): { updatedLoot: ActorDocument; updatedDefeated: readonly ActorDocument[] } {
  const chest = cloneDefault(lootActor);
  let chestCoins = normalizeCoins(chest.system.coins as Partial<Coins> | undefined);

  const PHYSICAL = new Set([
    'weapon',
    'armor',
    'shield',
    'equipment',
    'consumable',
    'backpack',
    'treasure',
  ]);

  const updatedDefeated = defeatedActors.map((def) => {
    const clone = cloneDefault(def);
    const defCoins = normalizeCoins(clone.system.coins as Partial<Coins> | undefined);
    chestCoins = addCoins(chestCoins, defCoins);
    clone.system.coins = { pp: 0, gp: 0, sp: 0, cp: 0 };

    const remaining: ItemDocument[] = [];
    for (const item of clone.items) {
      if (PHYSICAL.has(item.type)) {
        const moved = cloneDefault(item);
        moved.system.equipped = false;
        moved.system.invested = false;
        moved.system.containerId = null;
        chest.items.push(moved);
      } else {
        remaining.push(item);
      }
    }
    clone.items = remaining;
    return clone;
  });

  chest.system.coins = chestCoins;
  return { updatedLoot: chest, updatedDefeated };
}

export interface MerchantTransactionOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly updatedMerchant: ActorDocument;
  readonly updatedCustomer: ActorDocument;
  readonly totalCost: Coins;
  readonly quantity: number;
}

/**
 * Buys an item from a Merchant (`loot` actor with `lootSheetType: 'Merchant'`)
 * with automatic buyMultiplier markup/discount and coin change-making.
 */
export function buyFromMerchant(
  merchantActor: ActorDocument,
  buyerActor: ActorDocument,
  itemId: string,
  quantity = 1,
): MerchantTransactionOutcome {
  const merchant = cloneDefault(merchantActor);
  const buyer = cloneDefault(buyerActor);
  const mSys = LootSystemSchema.parse(merchant.system ?? {});

  const idx = merchant.items.findIndex((i) => i.id === itemId);
  if (idx < 0) {
    return {
      ok: false,
      error: 'Item not found in merchant inventory.',
      updatedMerchant: merchant,
      updatedCustomer: buyer,
      totalCost: { pp: 0, gp: 0, sp: 0, cp: 0 },
      quantity: 0,
    };
  }

  const item = merchant.items[idx]!;
  const availQty = typeof item.system.quantity === 'number' ? item.system.quantity : 1;
  const buyQty = Math.max(1, Math.trunc(quantity));
  if (!mSys.merchant.unlimitedStock && buyQty > availQty) {
    return {
      ok: false,
      error: `Merchant only has ${availQty} in stock.`,
      updatedMerchant: merchant,
      updatedCustomer: buyer,
      totalCost: { pp: 0, gp: 0, sp: 0, cp: 0 },
      quantity: 0,
    };
  }

  const unitCp = getItemUnitPriceCp(item);
  const totalCost = multiplyCoinsValue(
    copperToCoins(Math.round(unitCp * buyQty)),
    mSys.merchant.buyMultiplier,
  );
  const buyerCoins = normalizeCoins(buyer.system.coins as Partial<Coins> | undefined);
  const payment = subtractCoins(buyerCoins, totalCost);

  if (!payment.ok) {
    return {
      ok: false,
      error: `Insufficient funds (short by ${payment.shortfallCp} cp).`,
      updatedMerchant: merchant,
      updatedCustomer: buyer,
      totalCost,
      quantity: 0,
    };
  }

  buyer.system.coins = payment.remaining;
  if (!mSys.merchant.infiniteFunds) {
    merchant.system.coins = addCoins(mSys.coins, totalCost);
  }

  if (mSys.merchant.unlimitedStock) {
    const purchased = createDocument('Item', {
      name: item.name,
      type: item.type,
      img: item.img,
      system: {
        ...cloneDefault(item.system),
        quantity: buyQty,
        equipped: false,
        containerId: null,
      },
    });
    buyer.items.push(purchased);
  } else {
    const moved = transferInventoryItem(merchant, buyer, itemId, buyQty);
    return {
      ok: moved.ok,
      error: moved.error,
      updatedMerchant: moved.updatedSource,
      updatedCustomer: moved.updatedTarget,
      totalCost,
      quantity: moved.transferredQuantity,
    };
  }

  return {
    ok: true,
    updatedMerchant: merchant,
    updatedCustomer: buyer,
    totalCost,
    quantity: buyQty,
  };
}

/**
 * Sells an item from a Character to a Merchant at `sellMultiplier` (default 50% PF2e rule),
 * verifying merchant funds unless `infiniteFunds` is enabled.
 */
export function sellToMerchant(
  merchantActor: ActorDocument,
  sellerActor: ActorDocument,
  itemId: string,
  quantity = 1,
): MerchantTransactionOutcome {
  const merchant = cloneDefault(merchantActor);
  const seller = cloneDefault(sellerActor);
  const mSys = LootSystemSchema.parse(merchant.system ?? {});

  const idx = seller.items.findIndex((i) => i.id === itemId);
  if (idx < 0) {
    return {
      ok: false,
      error: 'Item not found in seller inventory.',
      updatedMerchant: merchant,
      updatedCustomer: seller,
      totalCost: { pp: 0, gp: 0, sp: 0, cp: 0 },
      quantity: 0,
    };
  }

  const item = seller.items[idx]!;
  const availQty = typeof item.system.quantity === 'number' ? item.system.quantity : 1;
  const sellQty = Math.min(availQty, Math.max(1, Math.trunc(quantity)));
  const unitCp = getItemUnitPriceCp(item);
  const payout = multiplyCoinsValue(
    copperToCoins(Math.round(unitCp * sellQty)),
    mSys.merchant.sellMultiplier,
  );

  if (!mSys.merchant.infiniteFunds) {
    const payment = subtractCoins(mSys.coins, payout);
    if (!payment.ok) {
      return {
        ok: false,
        error: `Merchant cannot afford payout (short by ${payment.shortfallCp} cp).`,
        updatedMerchant: merchant,
        updatedCustomer: seller,
        totalCost: payout,
        quantity: 0,
      };
    }
    merchant.system.coins = payment.remaining;
  }

  const sellerCoins = normalizeCoins(seller.system.coins as Partial<Coins> | undefined);
  seller.system.coins = addCoins(sellerCoins, payout);

  const moved = transferInventoryItem(seller, merchant, itemId, sellQty);
  return {
    ok: moved.ok,
    error: moved.error,
    updatedMerchant: moved.updatedTarget,
    updatedCustomer: moved.updatedSource,
    totalCost: payout,
    quantity: moved.transferredQuantity,
  };
}

// ---------------------------------------------------------------------------
// 3. VEHICLE
// ---------------------------------------------------------------------------
export interface VehicleDerivedData {
  readonly level: number;
  readonly ac: number;
  readonly fortitude: number;
  readonly hardness: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly brokenThreshold: number;
  readonly isBroken: boolean;
  readonly isDestroyed: boolean;
  readonly pilotingCheck: string;
  readonly pilotingDC: number;
  readonly collisionDC: number;
  readonly collisionDamage: string;
}

export function prepareVehicleData(actor: ActorDocument): ActorDocument {
  const sys: VehicleSystemData = VehicleSystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));
  const bt = sys.attributes.hp.brokenThreshold ?? Math.floor(sys.attributes.hp.max / 2);

  const derived: VehicleDerivedData = {
    level: sys.details.level,
    ac: sys.attributes.ac,
    fortitude: sys.attributes.fortitude,
    hardness: sys.attributes.hardness,
    hp: sys.attributes.hp.value,
    maxHp: sys.attributes.hp.max,
    brokenThreshold: bt,
    isBroken: sys.attributes.hp.value <= bt,
    isDestroyed: sys.attributes.hp.value <= 0,
    pilotingCheck: sys.details.pilotingCheck,
    pilotingDC: sys.details.pilotingDC,
    collisionDC: sys.details.collisionDC,
    collisionDamage: sys.details.collisionDamage,
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sys,
      derived,
    },
  };
}

// ---------------------------------------------------------------------------
// 4. FAMILIAR (Auto-inherits level, HP, AC, saves, and check modifiers from Master)
// ---------------------------------------------------------------------------
export interface FamiliarDerivedData {
  readonly masterId: string | null;
  readonly masterName: string | null;
  readonly level: number;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly ac: number;
  readonly saves: Record<SaveType, number>;
  readonly perception: number;
  /** Level alone (`FamiliarPF2e#attackStatistic`). */
  readonly attack: number;
  readonly skills: Record<SkillSlug, number>;
  readonly speeds: Partial<Record<SpeedType, number>>;
  readonly effectiveSize: CreatureSize;
  readonly traits: readonly string[];
  readonly iwr: IwrProfile;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
  readonly abilityLimit: number;
  readonly usedAbilities: number;
}

function stripTransientModTypes(
  modifiers: ReadonlyArray<{ type: string; modifier: number; ignored: boolean }>,
): number {
  let sum = 0;
  for (const m of modifiers) {
    if (m.ignored) continue;
    // PF2e Familiar rule: familiar inherits master's AC & saves without circumstance or status bonuses/penalties
    if (m.type === 'circumstance' || m.type === 'status') continue;
    sum += m.modifier;
  }
  return sum;
}

function resolveActorFromContext(
  id: string | null,
  worldActors?: Pf2ePrepareOptions['worldActors'],
): ActorDocument | null {
  if (!id || !worldActors) return null;
  if (worldActors instanceof Map) {
    return worldActors.get(id) ?? null;
  }
  return (worldActors as readonly ActorDocument[]).find((a) => a.id === id) ?? null;
}

export function prepareFamiliarData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
  explicitMaster?: ActorDocument | null,
): ActorDocument {
  const sys: FamiliarSystemData = FamiliarSystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));

  const rawMaster = explicitMaster ?? resolveActorFromContext(sys.master.id, options.worldActors);
  const preparedMaster =
    rawMaster && rawMaster.type === 'character'
      ? prepareCharacterData(rawMaster, options)
      : rawMaster;
  const masterDerived =
    (preparedMaster?.system.derived as CharacterDerivedData | undefined) ?? null;

  const level = masterDerived?.level ?? 1;
  const conditions = { ...sys.conditions };
  for (const item of preparedItems) {
    if (item.type !== 'condition' || item.system.active === false) continue;
    const slug = typeof item.system.slug === 'string' ? item.system.slug : '';
    const valObj = item.system.value as { isValued?: boolean; value?: number | null } | undefined;
    if (slug) conditions[slug] = valObj?.isValued ? (valObj.value ?? 1) : true;
  }
  const domains = new Map<string, Pf2eModifierInput[]>();
  const { drainedValue } = registerConditionModifiers(conditions, domains);

  const rollOptions = buildRollOptions({
    self: {
      type: 'familiar',
      level,
      size: sys.traits.size,
      traits: sys.traits.value,
      conditions,
    },
    toggles: options.toggles,
    extra: options.extraRollOptions,
  });
  // Without a master the rules of a familiar do nothing
  const synthetics = processRuleElements({
    actorLevel: level,
    abilities: masterDerived?.abilities ?? {},
    rollOptions,
    toggles: options.toggles,
    batches: preparedMaster
      ? collectRuleBatches({
          source: `familiar:${actor.name}`,
          level,
          rules: sys.rules,
          items: preparedItems,
        })
      : [],
    actorData: { attributes: { ...sys.attributes } },
  });
  for (const opt of synthetics.rollOptions) rollOptions.add(opt);
  for (const trait of synthetics.actorTraits.remove) rollOptions.delete(`self:trait:${trait}`);
  for (const [domain, list] of synthetics.modifiers) {
    domains.set(domain, [...(domains.get(domain) ?? []), ...list]);
  }

  /** Sum of the modifiers of a statistic; a familiar never benefits from item bonuses. */
  const bonusTo = (selector: string, own = collectBySelector(domains, selector)): number => {
    const mods = applyModifierAdjustments(
      selector,
      own,
      synthetics.modifierAdjustments,
      rollOptions,
    ).filter((m) => !(m.type === 'item' && m.modifier > 0));
    return mods.length > 0
      ? resolveStatisticModifiers(selector, selector, mods, rollOptions).totalModifier
      : 0;
  };

  // The ability is either in the list of the sheet or an item with its own rule
  const hasTough =
    sys.details.abilities.some((a) => a.toLowerCase() === 'tough') &&
    !preparedItems.some((it) => it.system.slug === 'tough');
  const maxHp = Math.max(
    1,
    Math.max(5, level * (hasTough ? 7 : 5)) + bonusTo('hp') - drainedValue * level,
  );
  const currentHp = Math.min(sys.attributes.hp.value, maxHp);

  // Master AC & Saves without circumstance/status bonuses (exact PF2e Player Core Familiar rule)
  const ac =
    (masterDerived
      ? 10 + stripTransientModTypes(masterDerived.ac.appliedModifiers)
      : 10 + level + 2) + bonusTo('ac');

  const saveOf = (save: SaveType): number =>
    (masterDerived
      ? stripTransientModTypes(masterDerived.saves[save].appliedModifiers)
      : level + 2) + bonusTo(save);
  const saves: Record<SaveType, number> = {
    fortitude: saveOf('fortitude'),
    reflex: saveOf('reflex'),
    will: saveOf('will'),
  };

  const levelBonus = options.proficiencyWithoutLevel ? 0 : level;
  // At least +3, whatever the attribute of the master
  const attributeBonus = Math.max(3, masterDerived?.abilities[sys.master.ability] ?? 3);
  const skills = Object.fromEntries(
    SKILL_SLUGS.map((slug) => [
      slug,
      levelBonus +
        (slug === 'acrobatics' || slug === 'stealth' ? attributeBonus : 0) +
        bonusTo(slug),
    ]),
  ) as Record<SkillSlug, number>;

  const speeds: Partial<Record<SpeedType, number>> = {};
  for (const st of SPEED_TYPES) {
    const { value, fromLand } = selectBaseSpeed(
      st,
      sys.attributes.speed[st],
      synthetics.baseSpeeds,
      speeds.land ?? 0,
    );
    if (value <= 0) continue;
    const selector = `${st}-speed`;
    speeds[st] = Math.max(
      5,
      value + bonusTo(selector, fromLand ? (domains.get(selector) ?? []) : undefined),
    );
  }

  const derived: FamiliarDerivedData = {
    masterId: preparedMaster?.id ?? sys.master.id,
    masterName: preparedMaster?.name ?? null,
    level,
    maxHp,
    currentHp,
    ac,
    saves,
    perception: levelBonus + attributeBonus + bonusTo('perception'),
    attack: levelBonus + bonusTo('attack-roll'),
    skills,
    speeds,
    abilityLimit: sys.details.abilityCount,
    usedAbilities: sys.details.abilities.length,
    effectiveSize: synthetics.sizeOverride ?? sys.traits.size,
    traits: applyActorTraits(sys.traits.value, synthetics),
    iwr: mergeIwrWithSynthetics(sys.attributes.iwr, synthetics),
    auras: synthetics.auras,
    synthetics,
    rollOptions: [...rollOptions].sort(),
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sys,
      attributes: {
        ...sys.attributes,
        hp: {
          ...sys.attributes.hp,
          value: currentHp,
          max: maxHp,
        },
      },
      derived,
    },
  };
}

// ---------------------------------------------------------------------------
// 5. PARTY (Overview, Shared Stash, XP & Treasure Distribution, Scene Transfer)
// ---------------------------------------------------------------------------
export interface PartyMemberSummary {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly ac: number;
  readonly perception: number;
  readonly fortitude: number;
  readonly reflex: number;
  readonly will: number;
  readonly landSpeed: number;
  readonly carriedBulk: number;
  readonly isEncumbered: boolean;
  readonly languages: readonly string[];
  readonly senses: readonly string[];
  readonly exploration: readonly string[];
}

export interface PartyDerivedData {
  readonly memberCount: number;
  readonly members: readonly PartyMemberSummary[];
  readonly averageLevel: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly allLanguages: readonly string[];
  readonly allSenses: readonly string[];
  readonly highestPerception: number | null;
  readonly lowestPerception: number | null;
  readonly stashBulk: InventoryBulkSummary;
  readonly stashCoinsCp: number;
  readonly totalPartyCoinsCp: number;
}

export function preparePartyData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
  explicitMembers?: readonly ActorDocument[],
): ActorDocument {
  const sys: PartySystemData = PartySystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));

  const rawMembers: ActorDocument[] = explicitMembers
    ? [...explicitMembers]
    : sys.details.memberIds
        .map((id) => resolveActorFromContext(id, options.worldActors))
        .filter((a): a is ActorDocument => a !== null);

  const members: PartyMemberSummary[] = [];
  const langSet = new Set<string>();
  const senseSet = new Set<string>();
  let totalCoinsCp = coinsToCopper(sys.coins);

  for (const m of rawMembers) {
    if (m.type !== 'character') continue;
    const prepared = prepareCharacterData(m, options);
    const d = prepared.system.derived as CharacterDerivedData;
    const det = prepared.system.details as { languages?: string[] };
    const exploration = Array.isArray(prepared.system.exploration)
      ? (prepared.system.exploration as string[])
      : [];

    const langs = det.languages ?? [];
    for (const l of langs) langSet.add(l);
    const senseSlugs = d.senses.map((s) => s.type);
    for (const s of senseSlugs) senseSet.add(s);

    totalCoinsCp += coinsToCopper(
      normalizeCoins(prepared.system.coins as Partial<Coins> | undefined),
    );

    members.push({
      id: prepared.id,
      name: prepared.name,
      level: d.level,
      hp: d.currentHp,
      maxHp: d.maxHp,
      ac: d.ac.totalModifier,
      perception: d.perception.totalModifier,
      fortitude: d.saves.fortitude.totalModifier,
      reflex: d.saves.reflex.totalModifier,
      will: d.saves.will.totalModifier,
      landSpeed: d.speeds.land,
      carriedBulk: d.bulk.carriedBulk,
      isEncumbered: d.bulk.isEncumbered,
      languages: langs,
      senses: senseSlugs,
      exploration,
    });
  }

  const levels = members.map((m) => m.level);
  const percs = members.map((m) => m.perception);
  const averageLevel =
    levels.length > 0 ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : 1;

  const stashBulk = calculateInventoryBulk(extractBulkItems(preparedItems), sys.coins, 0);

  const derived: PartyDerivedData = {
    memberCount: members.length,
    members,
    averageLevel,
    minLevel: levels.length > 0 ? Math.min(...levels) : 1,
    maxLevel: levels.length > 0 ? Math.max(...levels) : 1,
    allLanguages: Array.from(langSet).sort(),
    allSenses: Array.from(senseSet).sort(),
    highestPerception: percs.length > 0 ? Math.max(...percs) : null,
    lowestPerception: percs.length > 0 ? Math.min(...percs) : null,
    stashBulk,
    stashCoinsCp: coinsToCopper(sys.coins),
    totalPartyCoinsCp: totalCoinsCp,
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sys,
      derived,
    },
  };
}

export interface PartyXpAwardOutcome {
  readonly updatedMembers: readonly ActorDocument[];
  readonly readyToLevelUpIds: readonly string[];
}

/** Distributes XP to all party character members and flags those reaching `xp.max` (1000 XP). */
export function distributePartyXp(
  members: readonly ActorDocument[],
  xpAward: number,
): PartyXpAwardOutcome {
  const safeXp = Math.max(0, Math.trunc(xpAward));
  const readyToLevelUpIds: string[] = [];

  const updatedMembers = members.map((member) => {
    const clone = cloneDefault(member);
    const details = (clone.system.details ?? {}) as {
      xp?: { value: number; max: number };
    };
    const xp = details.xp ?? { value: 0, max: 1000 };
    xp.value += safeXp;
    details.xp = xp;
    clone.system.details = details;
    if (xp.value >= xp.max) {
      readyToLevelUpIds.push(clone.id);
    }
    return clone;
  });

  return { updatedMembers, readyToLevelUpIds };
}

export interface PartyTokenPlacement {
  readonly actorId: string;
  readonly name: string;
  readonly sceneId: string;
  readonly x: number;
  readonly y: number;
  readonly disposition: 'friendly';
}

/** Computes neat grid-aligned token placements for transferring an entire Party to a target Scene. */
export function buildPartySceneTransfer(
  members: readonly ActorDocument[],
  targetSceneId: string,
  originX: number,
  originY: number,
  gridSize = 100,
): PartyTokenPlacement[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(members.length)));
  return members.map((member, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
      actorId: member.id,
      name: member.name,
      sceneId: targetSceneId,
      x: originX + col * gridSize,
      y: originY + row * gridSize,
      disposition: 'friendly',
    };
  });
}
