import { cloneDefault, createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { IwrProfile } from '../damage/iwr.js';
import {
  ATTRIBUTE_LABELS,
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  SPEED_LABELS,
  SPEED_TYPES,
  condenseSenses,
  languageSlug,
  type CreatureSize,
  type ProficiencyRank,
  type SaveType,
  type SkillSlug,
  type SpeedType,
} from '../constants/index.js';
import type { DyingLimits } from '../combat/dying.js';
import {
  addCoins,
  bulkItemOf,
  calculateInventoryBulk,
  coinsToCopper,
  assetValue,
  isPhysicalItem,
  normalizeCoins,
  splitCoinsEvenly,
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
  type PartySystemData,
  type Pf2eCustomModifierData,
  type Pf2eSenseEntry,
  type VehicleSystemData,
} from '../schemas/index.js';
import {
  applyModifierAdjustments,
  mergeIwrWithSynthetics,
  processRuleElements,
  type Pf2eAuraDefinition,
  type RuleElementSynthetics,
  type TokenOverridesState,
} from '../rules/elements/index.js';
import {
  buildRollOptions,
  collectBySelector,
  inspectStatistic,
  setHitPointOptions,
  type Pf2eModifierInput,
  type RawPredicate,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import {
  applyActorTraits,
  prepareCharacterData,
  registerConditionModifiers,
  type CharacterDerivedData,
  type DomainModifiers,
  type Pf2ePrepareOptions,
} from './prepareCharacter.js';
import { ConditionState, conditionIcons, type LinkedCondition } from './conditionState.js';
import { prepareNpcData, type NpcDerivedData } from './prepareNpc.js';
import { ACTOR_SOURCE, traitImmunities } from './traitImmunities.js';
import { prepareNpcStrike, type NpcStrikeSetup, type PreparedNpcStrike } from './npcStrikes.js';
import { preparePf2eItem } from './prepareItem.js';
import { sanctified } from './sanctification.js';
import {
  addMemoryConditions,
  collectRuleBatches,
  conditionValues,
  dyingLimits,
} from './ruleBatches.js';
import { selectBaseSpeed } from './strikeRules.js';

// ---------------------------------------------------------------------------
// 1. HAZARD (Simple & Complex)
// ---------------------------------------------------------------------------
export interface HazardDerivedData {
  readonly level: number;
  readonly isComplex: boolean;
  readonly hasHealth: boolean;
  readonly hasDefenses: boolean;
  /** `null` when the hazard has no stealth statistic. */
  readonly stealth: RollInspectionReport | null;
  readonly stealthBonus: number | null;
  readonly stealthDC: number | null;
  /** `null` when the hazard has no defenses (`!hasDefenses`). */
  readonly ac: RollInspectionReport | null;
  readonly hardness: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly brokenThreshold: number;
  readonly isBroken: boolean;
  readonly isDestroyed: boolean;
  readonly saves: Partial<Record<SaveType, RollInspectionReport>>;
  readonly traits: readonly string[];
  readonly strikes: readonly PreparedNpcStrike[];
  readonly iwr: IwrProfile;
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
  readonly domainModifiers: DomainModifiers;
}

function hazardCustomMod(raw: Pf2eCustomModifierData): Pf2eModifierInput {
  return {
    slug: raw.slug,
    label: raw.label,
    labelRu: raw.labelRu,
    labelEn: raw.labelEn,
    selector: raw.selector,
    modifier: raw.modifier,
    type: raw.type,
    ability: raw.ability ?? null,
    predicate: (raw.predicate ?? []) as RawPredicate,
    enabled: raw.enabled,
    stackable: raw.stackable,
    source: raw.source ?? 'actor',
  };
}

export function prepareHazardData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
): ActorDocument {
  const sys: HazardSystemData = HazardSystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));
  const hasHealth = sys.attributes.hp.max > 0;
  const hasDefenses = hasHealth || sys.attributes.ac > 0;
  const hardness = Math.abs(sys.attributes.hardness);
  const bt = sys.attributes.hp.brokenThreshold ?? Math.floor(sys.attributes.hp.max / 2);

  const { level } = sys.details;
  const toggles = { ...sys.rollOptionToggles, ...options.toggles };
  const rollOptions = buildRollOptions({
    self: { type: 'hazard', level, traits: sys.traits.value },
    toggles,
    extra: options.extraRollOptions,
  });
  setHitPointOptions(rollOptions, {
    value: sys.attributes.hp.value,
    max: sys.attributes.hp.max,
    temp: sys.attributes.hp.temp,
  });

  const synthetics = processRuleElements({
    actorLevel: level,
    abilities: {},
    rollOptions,
    toggles,
    targetTokenId: options.targetTokenId,
    batches: collectRuleBatches({
      source: `hazard:${actor.name}`,
      level,
      rules: sys.rules,
      items: preparedItems,
    }),
    actorData: { attributes: { ...sys.attributes, hp: { ...sys.attributes.hp } } },
  });
  for (const option of synthetics.rollOptions) rollOptions.add(option);
  for (const trait of synthetics.actorTraits.remove) rollOptions.delete(`self:trait:${trait}`);
  const traits = applyActorTraits(sys.traits.value, synthetics);

  const domainMap = new Map<string, Pf2eModifierInput[]>();
  const addMod = (mod: Pf2eModifierInput): void => {
    const domain = mod.selector ?? 'all';
    const list = domainMap.get(domain);
    if (list) list.push(mod);
    else domainMap.set(domain, [mod]);
  };
  for (const cm of sys.customModifiers) addMod(hazardCustomMod(cm));
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addMod({ ...mod, selector: domain });
  }
  const adjusted = (selector: string, mods: readonly Pf2eModifierInput[]): Pf2eModifierInput[] =>
    applyModifierAdjustments(selector, mods, synthetics.modifierAdjustments, rollOptions);

  // Stealth (`HazardPF2e#prepareDerivedData`): `null` means no stealth statistic (even for complex hazards).
  const stealthBase = sys.attributes.stealth.value;
  const stealth: RollInspectionReport | null =
    stealthBase !== null
      ? inspectStatistic(
          'stealth',
          'Скрытность',
          [
            {
              slug: 'base',
              label: 'Модификатор',
              labelRu: 'Базовое значение',
              labelEn: 'Base Modifier',
              type: 'untyped',
              modifier: stealthBase,
              stackable: true,
            },
            ...adjusted('stealth', collectBySelector(domainMap, 'stealth')),
          ],
          rollOptions,
        )
      : null;

  // Armor Class (only when the hazard has defenses)
  const ac: RollInspectionReport | null = hasDefenses
    ? inspectStatistic(
        'ac',
        'Класс Брони',
        [
          {
            slug: 'base',
            label: 'Базовый КБ',
            labelRu: 'Базовый КБ',
            labelEn: 'Base AC',
            type: 'untyped',
            modifier: sys.attributes.ac,
            stackable: true,
          },
          ...adjusted('ac', collectBySelector(domainMap, 'ac')),
        ],
        rollOptions,
        { baseValue: 0 },
      )
    : null;

  // Saving Throws (`null` = hazard does not have that save; `+0` is preserved)
  const saves: Partial<Record<SaveType, RollInspectionReport>> = {};
  for (const sv of SAVE_TYPES) {
    const base = sys.attributes.saves[sv];
    if (base === null) continue;
    saves[sv] = inspectStatistic(
      sv,
      SAVE_LABELS[sv].ru,
      [
        {
          slug: 'base',
          label: 'Модификатор',
          labelRu: 'Базовое значение',
          labelEn: 'Base Modifier',
          type: 'untyped',
          modifier: base,
          stackable: true,
        },
        ...adjusted(sv, collectBySelector(domainMap, sv)),
      ],
      rollOptions,
    );
  }

  // Hazards have object immunities by default (`HazardPF2e#prepareBaseData` & `#prepareData`)
  const hasWrittenObjImm = sys.attributes.iwr.immunities.some(
    (im) => im.type === 'object-immunities',
  );
  const ownIwr = hasWrittenObjImm
    ? sys.attributes.iwr
    : {
        ...sys.attributes.iwr,
        immunities: [
          { type: 'object-immunities', exceptions: [], source: `${ACTOR_SOURCE}hazard` },
          ...sys.attributes.iwr.immunities,
        ],
      };
  const mergedIwr = mergeIwrWithSynthetics(ownIwr, synthetics);
  const wrTypes = new Set([
    ...mergedIwr.weaknesses.map((w) => w.type),
    ...mergedIwr.resistances.map((r) => r.type),
  ]);
  const implicitExceptions = (
    ['bleed', 'mental', 'poison', 'spirit', 'vitality', 'void'] as const
  ).filter((type) => wrTypes.has(type));
  const iwr: IwrProfile =
    implicitExceptions.length === 0
      ? mergedIwr
      : {
          ...mergedIwr,
          immunities: mergedIwr.immunities.map((im) =>
            im.type === 'object-immunities'
              ? {
                  ...im,
                  exceptions: [
                    ...(im.exceptions ?? []),
                    ...implicitExceptions.filter((ex) => !(im.exceptions ?? []).includes(ex)),
                  ],
                }
              : im,
          ),
        };

  const items = preparedItems.map((it) => sanctified(it, traits));
  const setup: NpcStrikeSetup = {
    items,
    synthetics,
    rollOptions,
    domainMap,
    damageDelta: 0,
    extraModifiers: [],
  };

  const derived: HazardDerivedData = {
    level,
    isComplex: sys.details.isComplex,
    hasHealth,
    hasDefenses,
    stealth,
    stealthBonus: stealth ? stealth.totalModifier : null,
    stealthDC: stealth ? stealth.totalModifier + 10 : null,
    ac,
    hardness,
    hp: sys.attributes.hp.value,
    maxHp: sys.attributes.hp.max,
    brokenThreshold: bt,
    isBroken: hasHealth && sys.attributes.hp.value <= bt,
    isDestroyed: hasHealth && sys.attributes.hp.value <= 0,
    saves,
    traits,
    strikes: items.filter((it) => it.type === 'melee').map((it) => prepareNpcStrike(it, setup)),
    iwr,
    synthetics,
    rollOptions: [...rollOptions],
    domainModifiers: domainMap,
  };

  return {
    ...actor,
    items,
    system: {
      ...sys,
      details: { ...sys.details, alliance: null },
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
  /** Bulk of things is reckoned as a Medium creature feels it. */
  readonly effectiveSize: 'med';
}

function getItemUnitPriceCp(item: ItemDocument): number {
  const price = item.system.price as { value?: Partial<Coins>; per?: number } | undefined;
  if (!price?.value) return 0;
  const per = Math.max(1, price.per ?? 1);
  return coinsToCopper(price.value) / per;
}

const extractBulkItems = (items: readonly ItemDocument[]): BulkInventoryItem[] =>
  items.map((item) => bulkItemOf(item));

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
    effectiveSize: 'med',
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

// ---------------------------------------------------------------------------
// 3. VEHICLE
// ---------------------------------------------------------------------------
export interface ParsedPilotingOption {
  readonly label: string;
  readonly checkType: string;
  readonly dc: number;
}

export interface VehicleDerivedData {
  readonly level: number;
  readonly ac: number;
  readonly acReport: RollInspectionReport;
  readonly fortitude: number;
  readonly fortitudeReport: RollInspectionReport;
  readonly hitPoints: RollInspectionReport;
  readonly hardness: number;
  readonly hp: number;
  readonly currentHp: number;
  readonly maxHp: number;
  readonly tempHp: number;
  readonly brokenThreshold: number;
  readonly isBroken: boolean;
  readonly isDestroyed: boolean;
  readonly pilotingCheck: string;
  readonly pilotingDC: number;
  readonly pilotingOptions: readonly ParsedPilotingOption[];
  readonly collisionDC: number;
  readonly collisionDamage: string;
  readonly effectiveSize: CreatureSize;
  readonly traits: readonly string[];
  readonly iwr: IwrProfile;
  readonly bulk: InventoryBulkSummary;
  readonly speeds: Partial<Record<SpeedType, number>>;
  readonly driveSpeed: number | null;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly tokenOverrides: TokenOverridesState;
  /** Conditions something else keeps on it: they are not stored. */
  readonly linkedConditions: readonly LinkedCondition[];
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
  readonly domainModifiers: DomainModifiers;
}

const SPEED_TEXT_MAP: Readonly<Record<string, SpeedType>> = {
  land: 'land',
  fly: 'fly',
  swim: 'swim',
  climb: 'climb',
  burrow: 'burrow',
  полёт: 'fly',
  полет: 'fly',
  плавание: 'swim',
  лазание: 'climb',
  копание: 'burrow',
};

/** Extracts movement speeds from free-text vehicle speed strings like `"swim 40 feet (rowed, wind)"`. */
export function parseVehicleSpeedText(
  speedText: string,
  fallback?: Partial<Record<SpeedType, number>>,
): Partial<Record<SpeedType, number>> {
  const out: Partial<Record<SpeedType, number>> = {};
  const trimmed = speedText.trim();
  if (trimmed) {
    const typedRe = /\b(land|fly|swim|climb|burrow|пол[её]т|плавание|лазание|копание)\s+(\d+)/gi;
    let match: RegExpExecArray | null;
    while ((match = typedRe.exec(trimmed)) !== null) {
      const kind = SPEED_TEXT_MAP[match[1]!.toLowerCase()];
      const value = Number.parseInt(match[2]!, 10);
      if (kind && Number.isFinite(value) && value > 0) {
        out[kind] = value;
      }
    }
    if (Object.keys(out).length === 0) {
      const plain = /^(\d+)/.exec(trimmed) ?? /(\d+)\s*(?:ft|feet|фт|фут)/i.exec(trimmed);
      if (plain?.[1]) {
        const value = Number.parseInt(plain[1], 10);
        if (Number.isFinite(value) && value > 0) out.land = value;
      }
    }
  }
  if (Object.keys(out).length === 0 && fallback) {
    for (const kind of SPEED_TYPES) {
      const v = fallback[kind];
      if (typeof v === 'number' && v > 0) out[kind] = v;
    }
  }
  return out;
}

const PILOTING_SKILL_ALIASES: ReadonlyArray<readonly [RegExp, string]> = SKILL_SLUGS.map((slug) => [
  new RegExp(`\\b(?:${SKILL_DEFINITIONS[slug].en}|${SKILL_DEFINITIONS[slug].ru})\\b`, 'i'),
  slug,
]);

/** Parses `"Sailing Lore (DC 26), Diplomacy (DC 28), or Intimidation (DC 28)"` into clickable check prompts. */
export function parsePilotingChecks(text: string, fallbackDc = 15): ParsedPilotingOption[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const options: ParsedPilotingOption[] = [];
  const dcRe = /([^,;(]+?)\s*\(\s*(?:DC|КС)\s*(\d+)[^)]*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = dcRe.exec(trimmed)) !== null) {
    const rawLabel = m[1]!
      .trim()
      .replace(/^(?:and|or|и|или)\s+/i, '')
      .trim();
    const dc = Number.parseInt(m[2]!, 10);
    if (!rawLabel || !Number.isFinite(dc)) continue;
    const matched = PILOTING_SKILL_ALIASES.find(([re]) => re.test(rawLabel));
    options.push({
      label: rawLabel,
      checkType: matched ? matched[1] : 'piloting',
      dc,
    });
  }
  if (options.length > 0) return options;
  const matched = PILOTING_SKILL_ALIASES.find(([re]) => re.test(trimmed));
  const inlineDc = /(?:DC|КС)\s*(\d+)/i.exec(trimmed)?.[1];
  const dc = inlineDc ? Number.parseInt(inlineDc, 10) : fallbackDc;
  return [
    {
      label: trimmed,
      checkType: matched ? matched[1] : 'piloting',
      dc: Number.isFinite(dc) && dc > 0 ? dc : 15,
    },
  ];
}

function normalizeVehicleRawSystem(
  raw: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const details =
    raw.details && typeof raw.details === 'object'
      ? { ...(raw.details as Record<string, unknown>) }
      : undefined;
  if (details) {
    if (typeof details.passengers === 'number') {
      details.passengers = details.passengers > 0 ? String(details.passengers) : '';
    }
    if (details.price && typeof details.price === 'object') {
      const p = details.price as Record<string, unknown>;
      const gp = Number(p.gp ?? 0) + Number(p.pp ?? 0) * 10;
      details.price = Number.isFinite(gp) && gp >= 0 ? Math.trunc(gp) : 0;
    }
    return { ...raw, details };
  }
  return raw;
}

export function prepareVehicleData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
): ActorDocument {
  const sys: VehicleSystemData = VehicleSystemSchema.parse(
    normalizeVehicleRawSystem(actor.system as Record<string, unknown> | undefined),
  );
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));
  const { level } = sys.details;
  const toggles = { ...sys.rollOptionToggles, ...options.toggles };

  const conditionState = new ConditionState(sys.conditions, preparedItems);
  const conditions = conditionState.active;

  const baseMaxHp = Math.max(0, sys.attributes.hp.max);
  const baseBt = sys.attributes.hp.brokenThreshold ?? Math.floor(baseMaxHp / 2);
  const hasExplicitBroken = Boolean(conditions.broken);
  const prelimBroken = (baseMaxHp > 0 && sys.attributes.hp.value <= baseBt) || hasExplicitBroken;
  const condsWithBroken: Record<string, number | boolean> = prelimBroken
    ? { ...conditions, broken: true }
    : conditions;

  const ruleBatches = collectRuleBatches({
    source: `vehicle:${actor.name}`,
    level,
    rules: sys.rules,
    items: preparedItems,
  });

  const optionsNow = (): Set<string> => {
    const opts = buildRollOptions({
      self: {
        type: 'vehicle',
        level,
        size: sys.traits.size,
        traits: sys.traits.value,
        conditions: condsWithBroken,
      },
      toggles,
      extra: options.extraRollOptions,
    });
    setHitPointOptions(opts, {
      value: sys.attributes.hp.value,
      max: baseMaxHp,
      temp: sys.attributes.hp.temp,
    });
    return opts;
  };

  const runRules = (current: ReadonlySet<string>): RuleElementSynthetics =>
    processRuleElements({
      actorLevel: level,
      abilities: {},
      rollOptions: current,
      toggles,
      targetTokenId: options.targetTokenId,
      batches: ruleBatches,
      actorData: {
        attributes: {
          ...sys.attributes,
          hp: { ...sys.attributes.hp, brokenThreshold: baseBt },
        },
        details: sys.details,
        conditions: conditionValues(condsWithBroken),
      },
    });

  addMemoryConditions(ruleBatches, conditionState, new Set(), () => runRules(optionsNow()));
  const linkedConditions = conditionState.linked();
  if (prelimBroken) condsWithBroken.broken = true;

  const rollOptions = optionsNow();
  const synthetics = runRules(rollOptions);
  synthetics.tokenOverrides.effectIcons.push(...conditionIcons(linkedConditions, actor));
  for (const option of synthetics.rollOptions) rollOptions.add(option);
  for (const trait of synthetics.actorTraits.remove) rollOptions.delete(`self:trait:${trait}`);
  const traits = applyActorTraits(sys.traits.value, synthetics);
  const effectiveSize: CreatureSize = synthetics.sizeOverride ?? sys.traits.size;

  const domainMap = new Map<string, Pf2eModifierInput[]>();
  const addMod = (mod: Pf2eModifierInput): void => {
    const domain = mod.selector ?? 'all';
    const list = domainMap.get(domain);
    if (list) list.push(mod);
    else domainMap.set(domain, [mod]);
  };
  for (const cm of sys.customModifiers) addMod(hazardCustomMod(cm));
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addMod({ ...mod, selector: domain });
  }
  registerConditionModifiers(conditions, domainMap);

  const adjusted = (selector: string, mods: readonly Pf2eModifierInput[]): Pf2eModifierInput[] =>
    applyModifierAdjustments(selector, mods, synthetics.modifierAdjustments, rollOptions);

  // Hit Points (`VehiclePF2e#prepareDerivedData` -> `HitPointsStatistic`)
  const hitPoints = inspectStatistic(
    'hp',
    'Очки здоровья',
    [
      {
        slug: 'base',
        label: 'Базовые ОЗ',
        labelRu: 'Базовые ОЗ',
        labelEn: 'Base HP',
        type: 'untyped',
        modifier: baseMaxHp,
        stackable: true,
      },
      ...adjusted('hp', collectBySelector(domainMap, 'hp')),
    ],
    rollOptions,
    { baseValue: 0 },
  );
  const maxHp = Math.max(0, hitPoints.totalModifier);
  const brokenThreshold = sys.attributes.hp.brokenThreshold ?? Math.floor(maxHp / 2);
  const hp = Math.min(sys.attributes.hp.value, maxHp > 0 ? maxHp : sys.attributes.hp.value);
  const isBroken = (maxHp > 0 && hp <= brokenThreshold) || Boolean(conditions.broken);
  const isDestroyed = maxHp > 0 && hp <= 0;

  // Canonical `VehiclePF2e#prepareDerivedData`: when broken, inject -2 untyped modifier on AC and saving throws.
  if (isBroken) {
    rollOptions.add('self:condition:broken');
    for (const selector of ['ac', 'saving-throw'] as const) {
      addMod({
        slug: 'broken',
        label: 'Сломан',
        labelRu: 'Сломан',
        labelEn: 'Broken',
        selector,
        type: 'untyped',
        modifier: -2,
        stackable: true,
        source: 'condition:broken',
      });
    }
  }

  // Armor Class (`VehiclePF2e#prepareDerivedData` -> `ArmorStatistic`)
  const acReport = inspectStatistic(
    'ac',
    'Класс Брони',
    [
      {
        slug: 'base',
        label: 'Базовый КБ',
        labelRu: 'Базовый КБ',
        labelEn: 'Base AC',
        type: 'untyped',
        modifier: sys.attributes.ac,
        stackable: true,
      },
      ...adjusted('ac', collectBySelector(domainMap, 'ac')),
    ],
    rollOptions,
    { baseValue: 0 },
  );

  // Fortitude Save (`VehiclePF2e#prepareSaves`)
  const fortitudeReport = inspectStatistic(
    'fortitude',
    SAVE_LABELS.fortitude.ru,
    [
      {
        slug: 'base',
        label: 'Модификатор',
        labelRu: 'Базовое значение',
        labelEn: 'Base Modifier',
        type: 'untyped',
        modifier: sys.attributes.fortitude,
        stackable: true,
      },
      ...adjusted('fortitude', collectBySelector(domainMap, 'fortitude')),
    ],
    rollOptions,
  );

  // Object Immunities (`VehicleSystemData#prepareBaseData`) + implicit exceptions for matching W/R
  const hasWrittenObjImm = sys.attributes.iwr.immunities.some(
    (im) => im.type === 'object-immunities',
  );
  const ownIwr = hasWrittenObjImm
    ? sys.attributes.iwr
    : {
        ...sys.attributes.iwr,
        immunities: [
          { type: 'object-immunities', exceptions: [], source: `${ACTOR_SOURCE}vehicle` },
          ...sys.attributes.iwr.immunities,
        ],
      };
  const mergedIwr = mergeIwrWithSynthetics(ownIwr, synthetics);
  const wrTypes = new Set([
    ...mergedIwr.weaknesses.map((w) => w.type),
    ...mergedIwr.resistances.map((r) => r.type),
  ]);
  const implicitExceptions = (
    ['bleed', 'mental', 'poison', 'spirit', 'vitality', 'void'] as const
  ).filter((type) => wrTypes.has(type));
  const iwr: IwrProfile =
    implicitExceptions.length === 0
      ? mergedIwr
      : {
          ...mergedIwr,
          immunities: mergedIwr.immunities.map((im) =>
            im.type === 'object-immunities'
              ? {
                  ...im,
                  exceptions: [
                    ...(im.exceptions ?? []),
                    ...implicitExceptions.filter((ex) => !(im.exceptions ?? []).includes(ex)),
                  ],
                }
              : im,
          ),
        };

  // Cargo / Inventory bulk
  const bulk = calculateInventoryBulk(
    extractBulkItems(preparedItems.filter(isPhysicalItem)),
    sys.coins,
    0,
  );

  // Drive & parsed movement speeds (`VehicleSystemData#prepareBaseData`)
  const speeds = parseVehicleSpeedText(sys.details.speed, sys.details.speeds);
  const parsedDrive = Math.floor(Number.parseInt(sys.details.speed, 10));
  const driveSpeed =
    Number.isFinite(parsedDrive) && parsedDrive > 0
      ? parsedDrive
      : (Object.values(speeds).find((v) => typeof v === 'number' && v > 0) ?? null);

  const pilotingOptions = parsePilotingChecks(sys.details.pilotingCheck, sys.details.pilotingDC);
  const effectivePilotingDc = pilotingOptions[0]?.dc ?? sys.details.pilotingDC;

  const derived: VehicleDerivedData = {
    level,
    ac: acReport.totalModifier,
    acReport,
    fortitude: fortitudeReport.totalModifier,
    fortitudeReport,
    hitPoints,
    hardness: Math.max(0, sys.attributes.hardness),
    hp,
    currentHp: hp,
    maxHp,
    tempHp: sys.attributes.hp.temp,
    brokenThreshold,
    isBroken,
    isDestroyed,
    pilotingCheck: sys.details.pilotingCheck,
    pilotingDC: effectivePilotingDc,
    pilotingOptions,
    collisionDC: sys.details.collisionDC,
    collisionDamage: sys.details.collisionDamage,
    effectiveSize,
    traits,
    iwr,
    bulk,
    speeds,
    driveSpeed,
    auras: synthetics.auras,
    tokenOverrides: synthetics.tokenOverrides,
    linkedConditions,
    synthetics,
    rollOptions: Array.from(rollOptions).sort(),
    domainModifiers: domainMap,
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
  readonly masterAttributeModifier: number;
  readonly level: number;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly tempHp: number;
  readonly hitPoints: RollInspectionReport;
  readonly dying: DyingLimits;
  readonly ac: RollInspectionReport;
  readonly saves: Record<SaveType, RollInspectionReport>;
  readonly perception: RollInspectionReport;
  /** Level alone (`FamiliarPF2e#attackStatistic`). */
  readonly attack: RollInspectionReport;
  readonly skills: Record<SkillSlug, RollInspectionReport>;
  readonly speeds: Partial<Record<SpeedType, number>>;
  readonly speedReports: Partial<Record<SpeedType, RollInspectionReport>>;
  readonly senses: readonly Pf2eSenseEntry[];
  readonly effectiveSize: CreatureSize;
  readonly traits: readonly string[];
  readonly iwr: IwrProfile;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly tokenOverrides: TokenOverridesState;
  /** Conditions something else keeps on it: they are not stored. */
  readonly linkedConditions: readonly LinkedCondition[];
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
  readonly domainModifiers: DomainModifiers;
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
    rawMaster && rawMaster.type === 'character' ? prepareCharacterData(rawMaster, options) : null;
  const masterDerived =
    (preparedMaster?.system.derived as CharacterDerivedData | undefined) ?? null;

  // FamiliarPF2e: level is master.level ?? 0; alliance mirrors master ?? 'party'
  const level = masterDerived?.level ?? 0;
  const masterAlliance =
    (preparedMaster?.system.details as { alliance?: unknown } | undefined)?.alliance ?? 'party';
  const masterAttributeModifier =
    sys.master.ability && masterDerived ? (masterDerived.abilities[sys.master.ability] ?? 0) : 0;

  const conditionState = new ConditionState(sys.conditions, preparedItems);
  const conditions = conditionState.active;

  const baseTraits = [...new Set(['minion', ...sys.traits.value])];
  const toggles = { ...sys.rollOptionToggles, ...options.toggles };
  const suboptionSelections = sys.suboptionSelections;

  // Without a master the rules of a familiar do nothing (`FamiliarPF2e#prepareRuleElements`)
  const ruleBatches = preparedMaster
    ? collectRuleBatches({
        source: `familiar:${actor.name}`,
        level,
        rules: sys.rules,
        items: preparedItems,
      })
    : [];
  const optionsNow = (): Set<string> =>
    buildRollOptions({
      self: {
        type: 'familiar',
        level,
        size: sys.traits.size,
        traits: baseTraits,
        conditions,
      },
      toggles,
      extra: options.extraRollOptions,
    });
  const runRules = (current: ReadonlySet<string>): RuleElementSynthetics =>
    processRuleElements({
      actorLevel: level,
      abilities: masterDerived?.abilities ?? {},
      rollOptions: current,
      toggles,
      suboptionSelections,
      targetTokenId: options.targetTokenId,
      batches: ruleBatches,
      actorData: {
        attributes: { ...sys.attributes, hp: { ...sys.attributes.hp } },
        conditions: conditionValues(conditions),
        masterAttributeModifier,
        masterAbilityModifier: masterAttributeModifier,
      },
    });
  addMemoryConditions(ruleBatches, conditionState, new Set(), () => runRules(optionsNow()));
  const linkedConditions = conditionState.linked();

  const domains = new Map<string, Pf2eModifierInput[]>();
  const addDomainMod = (mod: Pf2eModifierInput): void => {
    const domain = mod.selector ?? 'all';
    const list = domains.get(domain);
    if (list) list.push(mod);
    else domains.set(domain, [mod]);
  };
  for (const cm of sys.customModifiers) addDomainMod(hazardCustomMod(cm));
  const { drainedValue } = registerConditionModifiers(conditions, domains);

  const rollOptions = optionsNow();
  const synthetics = runRules(rollOptions);
  synthetics.tokenOverrides.effectIcons.push(...conditionIcons(linkedConditions, actor));
  for (const opt of synthetics.rollOptions) rollOptions.add(opt);
  for (const trait of synthetics.actorTraits.remove) rollOptions.delete(`self:trait:${trait}`);
  for (const [domain, list] of synthetics.modifiers) {
    for (const mod of list) addDomainMod({ ...mod, selector: domain });
  }

  /** Modifiers of a statistic; a familiar never benefits from item bonuses (`CRB pg 217`). */
  const domainMods = (
    selector: string,
    own: readonly Pf2eModifierInput[] = collectBySelector(domains, selector),
  ): Pf2eModifierInput[] =>
    applyModifierAdjustments(selector, own, synthetics.modifierAdjustments, rollOptions).map((m) =>
      m.type === 'item' && m.modifier > 0 ? { ...m, enabled: false } : m,
    );

  // Hit Points (`HitPointsStatistic(this, { baseMax: level * 5 })`)
  const baseMaxHp = level * 5;
  const hpMods: Pf2eModifierInput[] = [
    ...(baseMaxHp > 0
      ? [
          {
            slug: 'base',
            label: 'Базовое',
            labelRu: 'Базовое',
            labelEn: 'Base',
            type: 'untyped' as const,
            modifier: baseMaxHp,
            stackable: true,
          },
        ]
      : []),
    ...(drainedValue > 0 && level > 0
      ? [
          {
            slug: 'drained',
            label: 'Истощение',
            labelRu: 'Истощение',
            labelEn: 'Drained',
            type: 'untyped' as const,
            modifier: -drainedValue * level,
            stackable: true,
          },
        ]
      : []),
    ...domainMods('hp'),
  ];
  const hitPoints = inspectStatistic('hp', 'ОЗ', hpMods, rollOptions);
  const maxHp =
    level > 0 ? Math.max(1, hitPoints.totalModifier) : Math.max(0, hitPoints.totalModifier);
  const currentHp = Math.max(0, Math.min(sys.attributes.hp.value, maxHp));
  const tempHp = sys.attributes.hp.temp;
  setHitPointOptions(rollOptions, { value: currentHp, max: maxHp, temp: tempHp });

  // Armor Class (`FamiliarPF2e#prepareDerivedData`): master AC without status/circumstance
  const acMods: Pf2eModifierInput[] = [
    ...(masterDerived
      ? [
          {
            slug: 'base',
            label: 'КБ хозяина',
            labelRu: 'КБ хозяина',
            labelEn: "Master's Armor Class",
            type: 'untyped' as const,
            modifier: stripTransientModTypes(masterDerived.ac.appliedModifiers),
            stackable: true,
          },
        ]
      : []),
    ...domainMods('ac'),
  ];
  const ac = inspectStatistic('ac', 'Класс Брони', acMods, rollOptions, { baseValue: 10 });

  // Saving Throws: master saves without status/circumstance
  const saves = {} as Record<SaveType, RollInspectionReport>;
  for (const save of SAVE_TYPES) {
    const masterMod = masterDerived
      ? stripTransientModTypes(masterDerived.saves[save].appliedModifiers)
      : 0;
    saves[save] = inspectStatistic(
      save,
      SAVE_LABELS[save].ru,
      [
        {
          slug: 'base',
          label: `Спасбросок хозяина (${SAVE_LABELS[save].ru})`,
          labelRu: `Спасбросок хозяина (${SAVE_LABELS[save].ru})`,
          labelEn: `Master's ${SAVE_LABELS[save].en}`,
          type: 'untyped',
          modifier: masterMod,
          stackable: true,
        },
        ...domainMods(save),
      ],
      rollOptions,
    );
  }

  // Master level & attribute modifier (at least +3 for Perception, Acrobatics, Stealth)
  const masterLevel = options.proficiencyWithoutLevel ? 0 : level;
  const masterLevelMod: Pf2eModifierInput = {
    slug: 'master-level',
    label: 'Уровень хозяина',
    labelRu: 'Уровень хозяина',
    labelEn: "Master's Level",
    type: 'untyped',
    modifier: masterLevel,
    stackable: true,
  };
  const attributeMod: Pf2eModifierInput =
    masterAttributeModifier > 2 && sys.master.ability
      ? {
          slug: 'master-attribute',
          label: `Характеристика хозяина (${ATTRIBUTE_LABELS[sys.master.ability].ru})`,
          labelRu: `Характеристика хозяина (${ATTRIBUTE_LABELS[sys.master.ability].ru})`,
          labelEn: `Master's ${ATTRIBUTE_LABELS[sys.master.ability].en}`,
          type: 'untyped',
          modifier: masterAttributeModifier,
          stackable: true,
        }
      : {
          slug: 'minimum-attribute',
          label: 'Мин. модификатор',
          labelRu: 'Мин. модификатор',
          labelEn: 'Minimum Attribute Modifier',
          type: 'untyped',
          modifier: 3,
          stackable: true,
        };

  const perception = inspectStatistic(
    'perception',
    'Внимание',
    [masterLevelMod, attributeMod, ...domainMods('perception')],
    rollOptions,
  );
  const attack = inspectStatistic(
    'attack-roll',
    'Проверка атаки',
    [masterLevelMod, ...domainMods('attack-roll')],
    rollOptions,
  );

  const skills = {} as Record<SkillSlug, RollInspectionReport>;
  for (const slug of SKILL_SLUGS) {
    const baseMods =
      slug === 'acrobatics' || slug === 'stealth'
        ? [masterLevelMod, attributeMod]
        : [masterLevelMod];
    skills[slug] = inspectStatistic(
      slug,
      SKILL_DEFINITIONS[slug].ru,
      [...baseMods, ...domainMods(slug)],
      rollOptions,
    );
  }

  // Movement (`CreaturePF2e#prepareMovementData`): base 25 ft land + BaseSpeed rules
  const speeds: Partial<Record<SpeedType, number>> = {};
  const speedReports: Partial<Record<SpeedType, RollInspectionReport>> = {};
  for (const st of SPEED_TYPES) {
    const { value, fromLand } = selectBaseSpeed(
      st,
      st === 'land' ? 25 : 0,
      synthetics.baseSpeeds,
      speeds.land ?? 0,
    );
    if (value <= 0) continue;
    const selector = `${st}-speed`;
    const spMods = domainMods(
      selector,
      fromLand ? (domains.get(selector) ?? []) : collectBySelector(domains, selector),
    );
    const report = inspectStatistic(
      selector,
      SPEED_LABELS[st].ru,
      [
        {
          slug: 'base',
          label: 'Базовая скорость',
          labelRu: 'Базовая скорость',
          labelEn: 'Base Speed',
          type: 'untyped',
          modifier: value,
          stackable: true,
        },
        ...spMods,
      ],
      rollOptions,
    );
    speedReports[st] = report;
    speeds[st] = Math.max(5, report.totalModifier);
    rollOptions.add(`speed:${st}`);
  }

  // Senses (`FamiliarSystemData#prepareBaseData`): low-light vision + Sense rules
  const senseMap = new Map<string, Pf2eSenseEntry>();
  for (const entry of [
    { type: 'low-light-vision', acuity: 'precise' as const, range: null },
    ...sys.senses,
    ...synthetics.senses.map((sr) => ({
      type: sr.selector,
      acuity: sr.acuity,
      range: sr.range,
    })),
  ]) {
    senseMap.set(entry.type, entry);
  }
  const senses = Array.from(senseMap.values());

  const traits = applyActorTraits(baseTraits, synthetics).sort();
  const baseIwr: IwrProfile = {
    ...sys.attributes.iwr,
    immunities: [
      ...sys.attributes.iwr.immunities,
      ...traitImmunities(traits, sys.attributes.iwr.immunities),
    ],
  };

  const derived: FamiliarDerivedData = {
    masterId: preparedMaster?.id ?? null,
    masterName: preparedMaster?.name ?? null,
    masterAttributeModifier,
    level,
    maxHp,
    currentHp,
    tempHp,
    hitPoints,
    dying: dyingLimits(synthetics.activeEffectLikes),
    ac,
    saves,
    perception,
    attack,
    skills,
    speeds,
    speedReports,
    senses,
    abilityLimit: masterDerived?.familiarAbilities ?? 0,
    usedAbilities: preparedItems.filter((it) => it.type === 'action').length,
    effectiveSize: synthetics.sizeOverride ?? sys.traits.size,
    traits,
    iwr: mergeIwrWithSynthetics(baseIwr, synthetics),
    auras: synthetics.auras,
    tokenOverrides: synthetics.tokenOverrides,
    linkedConditions,
    synthetics,
    rollOptions: [...rollOptions].sort(),
    domainModifiers: domains,
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sys,
      details: {
        ...sys.details,
        alliance: masterAlliance,
        level,
      },
      attributes: {
        ...sys.attributes,
        hp: {
          ...sys.attributes.hp,
          // Keep source hp.value intact while unbound (matching Foundry _source) so binding a master restores initial HP
          value: preparedMaster ? currentHp : sys.attributes.hp.value,
          max: maxHp,
        },
      },
      derived,
    },
  };
}

// ---------------------------------------------------------------------------
// 5. PARTY (Overview, Exploration, Shared Stash, Active Party, XP Distribution)
// ---------------------------------------------------------------------------
const PARTY_CREATURE_TYPES = new Set(['character', 'npc', 'familiar']);

const PARTY_KNOWLEDGE_SKILLS: readonly SkillSlug[] = [
  'arcana',
  'crafting',
  'medicine',
  'nature',
  'occultism',
  'religion',
  'society',
];

/** Max speed for daily hexploration activities (`CONFIG.PF2E.hexplorationActivities`). */
export const HEXPLORATION_ACTIVITIES: readonly {
  readonly maxSpeed: number;
  readonly activities: number;
}[] = [
  { maxSpeed: 10, activities: 0.5 },
  { maxSpeed: 25, activities: 1 },
  { maxSpeed: 40, activities: 2 },
  { maxSpeed: 55, activities: 3 },
  { maxSpeed: Infinity, activities: 4 },
];

export function hexplorationActivitiesForSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 0;
  return HEXPLORATION_ACTIVITIES.find((entry) => speed <= entry.maxSpeed)?.activities ?? 4;
}

/** Resolves the active Party actor from world actors (`activeParty` setting -> `details.active` -> first party). */
export function resolveActiveParty(
  actors: readonly ActorDocument[],
  activePartyId?: string | null,
): ActorDocument | null {
  const parties = actors.filter((a) => a.type === 'party');
  if (parties.length === 0) return null;
  if (activePartyId) {
    const bySetting = parties.find((a) => a.id === activePartyId);
    if (bySetting) return bySetting;
  }
  return (
    parties.find((a) => (a.system.details as { active?: unknown } | undefined)?.active === true) ??
    parties[0]!
  );
}

export interface PartyMemberSkillEntry {
  readonly slug: string;
  readonly label?: string;
  readonly mod: number;
  readonly rank: ProficiencyRank;
  readonly proficient: boolean;
}

export interface PartyMemberExplorationActivity {
  readonly id: string;
  readonly name: string;
  readonly img: string;
  readonly traits: readonly string[];
  readonly description: string;
}

export interface PartyMemberSummary {
  readonly id: string;
  readonly name: string;
  readonly actorType: 'character' | 'npc' | 'familiar';
  readonly img: string;
  readonly level: number;
  readonly blurb: string;
  readonly blurbKind: 'character' | 'familiar' | 'npc' | 'none';
  readonly ancestryName: string;
  readonly className: string;
  readonly masterName: string;
  readonly genderPronouns: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly tempHp: number;
  readonly ac: number;
  readonly perception: number;
  readonly perceptionDc: number;
  readonly perceptionRank: ProficiencyRank;
  readonly perceptionReport: RollInspectionReport;
  readonly fortitude: number;
  readonly reflex: number;
  readonly will: number;
  readonly landSpeed: number;
  readonly travelSpeed: number;
  readonly speeds: Partial<Record<SpeedType, number>>;
  readonly carriedBulk: number;
  readonly carriedLightUnits: number;
  readonly hasBulk: boolean;
  readonly isEncumbered: boolean;
  readonly coinsCp: number;
  readonly totalWealthCp: number;
  readonly languages: readonly string[];
  /** Condensed senses with full acuity & range (`condenseSenses`). */
  readonly senseEntries: readonly Pf2eSenseEntry[];
  /** Slugs of condensed senses (kept for backward compatibility). */
  readonly senses: readonly string[];
  /** Top 4 proficient non-lore skills (`overview.hbs`). */
  readonly bestSkills: readonly PartyMemberSkillEntry[];
  readonly skills: Record<SkillSlug, PartyMemberSkillEntry>;
  readonly loreSkills: readonly PartyMemberSkillEntry[];
  /** Active exploration activities for character members (`exploration.hbs`). */
  readonly activities: readonly PartyMemberExplorationActivity[];
  /** Names of active exploration activities (kept for backward compatibility). */
  readonly exploration: readonly string[];
}

export interface PartySummarySkill {
  readonly slug: string;
  readonly label?: string;
  readonly mod: number;
  readonly rank: ProficiencyRank;
  readonly members: readonly {
    readonly id: string;
    readonly name: string;
    readonly mod: number;
    readonly rank: ProficiencyRank;
  }[];
}

export interface PartyExplorationSummary {
  readonly speed: number;
  readonly feetPerMinute: number;
  readonly milesPerHour: number;
  readonly milesPerDay: number;
  readonly activities: number;
}

export interface PartyDerivedData {
  readonly memberCount: number;
  readonly members: readonly PartyMemberSummary[];
  readonly averageLevel: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly travelSpeed: number;
  readonly explorationSummary: PartyExplorationSummary;
  readonly allLanguages: readonly string[];
  readonly languageSpeakers: Readonly<Record<string, readonly string[]>>;
  readonly allSenses: readonly string[];
  readonly skillsSummary: readonly PartySummarySkill[];
  readonly knowledgeRegular: readonly PartySummarySkill[];
  readonly knowledgeLore: readonly PartySummarySkill[];
  readonly highestPerception: number | null;
  readonly lowestPerception: number | null;
  /** Alias for `stashBulk` so `Pf2eCharInventoryTab` (`GearDerived`) works directly. */
  readonly bulk: InventoryBulkSummary;
  readonly effectiveSize: CreatureSize;
  readonly stashBulk: InventoryBulkSummary;
  readonly stashCoinsCp: number;
  readonly stashWealthCp: number;
  readonly totalPartyCoinsCp: number;
  readonly totalPartyWealthCp: number;
  readonly totalPartyLightUnits: number;
  readonly orphaned: readonly ItemDocument[];
}

function actorWealthCp(actor: ActorDocument): { coinsCp: number; totalWealthCp: number } {
  const coinsCp = coinsToCopper(normalizeCoins(actor.system.coins as Partial<Coins> | undefined));
  const itemsCp = (actor.items ?? [])
    .filter((it) => isPhysicalItem(it))
    .reduce((sum, it) => sum + assetValue(it), 0);
  return { coinsCp, totalWealthCp: coinsCp + itemsCp };
}

function travelSpeedOf(speeds: Partial<Record<string, number>>): number {
  const land = Number(speeds.land ?? 0);
  if (land > 0) return land;
  const best = Math.max(0, ...Object.values(speeds).map((v) => Number(v ?? 0)));
  return Number.isFinite(best) ? best : 0;
}

function normalizeLanguageList(raw: readonly string[]): string[] {
  const out = new Set<string>();
  for (const entry of raw) {
    const slug = languageSlug(entry);
    if (slug) out.add(slug);
  }
  return [...out];
}

function extractItemTraits(item: ItemDocument): string[] {
  const traits = (item.system.traits as { value?: unknown } | undefined)?.value;
  return Array.isArray(traits) ? traits.map(String) : [];
}

function extractItemDescription(item: ItemDocument): string {
  const desc = item.system.description;
  if (typeof desc === 'string') return desc;
  if (desc && typeof desc === 'object' && 'value' in desc) {
    return String((desc as { value?: unknown }).value ?? '');
  }
  return '';
}

function summarizePartyMember(
  raw: ActorDocument,
  options: Pf2ePrepareOptions,
): PartyMemberSummary | null {
  if (!PARTY_CREATURE_TYPES.has(raw.type)) return null;

  if (raw.type === 'character') {
    const prepared = prepareCharacterData(raw, options);
    const d = prepared.system.derived as CharacterDerivedData;
    const activeIds = Array.isArray(prepared.system.exploration)
      ? (prepared.system.exploration as string[])
      : [];
    const activities: PartyMemberExplorationActivity[] = activeIds
      .map((id) => prepared.items.find((it) => it.id === id))
      .filter((it): it is ItemDocument => Boolean(it))
      .map((it) => ({
        id: it.id,
        name: it.name,
        img: it.img || '',
        traits: extractItemTraits(it),
        description: extractItemDescription(it),
      }));

    const ancestryName =
      prepared.items.find((it) => it.type === 'ancestry')?.name ??
      String((prepared.system.details as { ancestry?: unknown } | undefined)?.ancestry ?? '');
    const className =
      prepared.items.find((it) => it.type === 'class')?.name ??
      String((prepared.system.details as { class?: unknown } | undefined)?.class ?? '');
    const rawGender = (prepared.system.details as { gender?: unknown } | undefined)?.gender;
    const genderPronouns =
      typeof rawGender === 'string'
        ? rawGender.trim()
        : String((rawGender as { value?: unknown } | undefined)?.value ?? '').trim();

    const skills = {} as Record<SkillSlug, PartyMemberSkillEntry>;
    for (const slug of SKILL_SLUGS) {
      const st = d.skills[slug];
      skills[slug] = {
        slug,
        mod: st.totalModifier,
        rank: st.rank,
        proficient: st.rank > 0,
      };
    }
    const bestSkills = Object.values(skills)
      .filter((s) => s.proficient)
      .sort((a, b) => b.mod - a.mod || b.rank - a.rank)
      .slice(0, 4);
    const loreSkills: PartyMemberSkillEntry[] = d.loreSkills.map((ls) => ({
      slug: ls.slug,
      label: ls.labelRu || ls.labelEn || ls.slug,
      mod: ls.totalModifier,
      rank: ls.rank,
      proficient: ls.rank > 0,
    }));

    const langs = normalizeLanguageList(d.languages.known);
    const senseEntries = condenseSenses(d.senses);
    const { coinsCp, totalWealthCp } = actorWealthCp(prepared);

    return {
      id: prepared.id,
      name: prepared.name,
      actorType: 'character',
      img: prepared.img || '',
      level: d.level,
      blurb: [ancestryName, className].filter(Boolean).join(' '),
      blurbKind: ancestryName || className ? 'character' : 'none',
      ancestryName,
      className,
      masterName: '',
      genderPronouns,
      hp: d.currentHp,
      maxHp: d.maxHp,
      tempHp: d.tempHp,
      ac: d.ac.dc,
      perception: d.perception.totalModifier,
      perceptionDc: d.perception.dc,
      perceptionRank: d.ranks.perception,
      perceptionReport: d.perception,
      fortitude: d.saves.fortitude.totalModifier,
      reflex: d.saves.reflex.totalModifier,
      will: d.saves.will.totalModifier,
      landSpeed: d.speeds.land,
      travelSpeed: travelSpeedOf(d.speeds),
      speeds: d.speeds,
      carriedBulk: d.bulk.carriedBulk,
      carriedLightUnits: d.bulk.totalLightUnits,
      hasBulk: true,
      isEncumbered: d.bulk.isEncumbered,
      coinsCp,
      totalWealthCp,
      languages: langs,
      senseEntries,
      senses: senseEntries.map((s) => s.type),
      bestSkills,
      skills,
      loreSkills,
      activities,
      exploration: activities.map((a) => a.name),
    };
  }

  if (raw.type === 'npc') {
    const prepared = prepareNpcData(raw, options);
    const d = prepared.system.derived as NpcDerivedData;
    const details = (prepared.system.details ?? {}) as {
      blurb?: unknown;
      languages?: unknown;
    };
    const blurb = typeof details.blurb === 'string' ? details.blurb.trim() : '';
    const rawLangs = Array.isArray(details.languages) ? details.languages.map(String) : [];
    const langs = normalizeLanguageList(rawLangs);
    const senseEntries = condenseSenses(d.senses);
    const { coinsCp, totalWealthCp } = actorWealthCp(prepared);

    const skills = {} as Record<SkillSlug, PartyMemberSkillEntry>;
    const proficientCore: PartyMemberSkillEntry[] = [];
    for (const slug of SKILL_SLUGS) {
      const trained = d.skills[slug];
      const fallback = d.otherSkills[slug];
      const mod = trained?.totalModifier ?? fallback?.totalModifier ?? 0;
      const entry: PartyMemberSkillEntry = {
        slug,
        mod,
        rank: trained ? 1 : 0,
        proficient: Boolean(trained),
      };
      skills[slug] = entry;
      if (trained) proficientCore.push(entry);
    }
    const bestSkills = proficientCore.sort((a, b) => b.mod - a.mod).slice(0, 4);
    const loreSkills: PartyMemberSkillEntry[] = Object.entries(d.skills)
      .filter(([slug]) => !(SKILL_SLUGS as readonly string[]).includes(slug))
      .map(([slug, rep]) => ({
        slug,
        label: d.skillInfo[slug]?.labelRu || rep.label || slug,
        mod: rep.totalModifier,
        rank: 1 as ProficiencyRank,
        proficient: true,
      }));

    const tempHp = Number(
      (prepared.system.attributes as { hp?: { temp?: unknown } } | undefined)?.hp?.temp ?? 0,
    );
    const speeds: Partial<Record<SpeedType, number>> = {};
    for (const st of SPEED_TYPES) {
      const val = Number(d.speeds[st] ?? 0);
      if (val > 0) speeds[st] = val;
    }

    return {
      id: prepared.id,
      name: prepared.name,
      actorType: 'npc',
      img: prepared.img || '',
      level: d.effectiveLevel,
      blurb,
      blurbKind: blurb ? 'npc' : 'none',
      ancestryName: '',
      className: '',
      masterName: '',
      genderPronouns: '',
      hp: d.currentHp,
      maxHp: d.maxHp,
      tempHp: Number.isFinite(tempHp) ? Math.max(0, Math.trunc(tempHp)) : 0,
      ac: d.ac.dc,
      perception: d.perception.totalModifier,
      perceptionDc: d.perception.dc,
      perceptionRank: 0,
      perceptionReport: d.perception,
      fortitude: d.saves.fortitude.totalModifier,
      reflex: d.saves.reflex.totalModifier,
      will: d.saves.will.totalModifier,
      landSpeed: speeds.land ?? 0,
      travelSpeed: travelSpeedOf(speeds),
      speeds,
      carriedBulk: d.bulk.carriedBulk,
      carriedLightUnits: d.bulk.totalLightUnits,
      hasBulk: true,
      isEncumbered: d.bulk.isEncumbered,
      coinsCp,
      totalWealthCp,
      languages: langs,
      senseEntries,
      senses: senseEntries.map((s) => s.type),
      bestSkills,
      skills,
      loreSkills,
      activities: [],
      exploration: [],
    };
  }

  // Familiar
  const prepared = prepareFamiliarData(raw, options);
  const d = prepared.system.derived as FamiliarDerivedData;
  const senseEntries = condenseSenses(d.senses);
  const skills = {} as Record<SkillSlug, PartyMemberSkillEntry>;
  for (const slug of SKILL_SLUGS) {
    const rep = d.skills[slug];
    skills[slug] = {
      slug,
      mod: rep.totalModifier,
      rank: 0,
      proficient: slug === 'acrobatics' || slug === 'stealth' || rep.appliedModifiers.length > 1,
    };
  }
  const bestSkills = Object.values(skills)
    .filter((s) => s.proficient)
    .sort((a, b) => b.mod - a.mod)
    .slice(0, 4);

  return {
    id: prepared.id,
    name: prepared.name,
    actorType: 'familiar',
    img: prepared.img || '',
    level: d.level,
    blurb: d.masterName ?? '',
    blurbKind: d.masterName ? 'familiar' : 'none',
    ancestryName: '',
    className: '',
    masterName: d.masterName ?? '',
    genderPronouns: '',
    hp: d.currentHp,
    maxHp: d.maxHp,
    tempHp: d.tempHp,
    ac: d.ac.dc,
    perception: d.perception.totalModifier,
    perceptionDc: d.perception.dc,
    perceptionRank: 0,
    perceptionReport: d.perception,
    fortitude: d.saves.fortitude.totalModifier,
    reflex: d.saves.reflex.totalModifier,
    will: d.saves.will.totalModifier,
    landSpeed: d.speeds.land ?? 0,
    travelSpeed: travelSpeedOf(d.speeds),
    speeds: d.speeds,
    carriedBulk: 0,
    carriedLightUnits: 0,
    hasBulk: false,
    isEncumbered: false,
    coinsCp: 0,
    totalWealthCp: 0,
    languages: [],
    senseEntries,
    senses: senseEntries.map((s) => s.type),
    bestSkills,
    skills,
    loreSkills: [],
    activities: [],
    exploration: [],
  };
}

export function preparePartyData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
  explicitMembers?: readonly ActorDocument[],
): ActorDocument {
  const sys: PartySystemData = PartySystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));
  const orphaned = preparedItems.filter((it) => !isPhysicalItem(it));

  const rawMembers: ActorDocument[] = explicitMembers
    ? [...explicitMembers]
    : sys.details.memberIds
        .map((id) => resolveActorFromContext(id, options.worldActors))
        .filter((a): a is ActorDocument => a !== null);

  const seenIds = new Set<string>();
  const members: PartyMemberSummary[] = [];
  for (const m of rawMembers) {
    if (seenIds.has(m.id)) continue;
    seenIds.add(m.id);
    const summary = summarizePartyMember(m, options);
    if (summary) members.push(summary);
  }
  members.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const langSpeakersMap = new Map<string, string[]>();
  const senseSet = new Set<string>();
  const { coinsCp: stashCoinsCp, totalWealthCp: stashWealthCp } = actorWealthCp({
    ...actor,
    items: preparedItems,
    system: sys,
  });
  let totalCoinsCp = stashCoinsCp;
  let totalWealthCp = stashWealthCp;

  const stashBulk = calculateInventoryBulk(extractBulkItems(preparedItems), sys.coins, 0);
  let totalLightUnits = stashBulk.totalLightUnits;

  for (const m of members) {
    for (const lang of m.languages) {
      const list = langSpeakersMap.get(lang) ?? [];
      list.push(m.id);
      langSpeakersMap.set(lang, list);
    }
    for (const s of m.senses) senseSet.add(s);
    totalCoinsCp += m.coinsCp;
    totalWealthCp += m.totalWealthCp;
    totalLightUnits += m.carriedLightUnits;
  }

  const allLanguages = [...langSpeakersMap.keys()].sort((a, b) =>
    a === 'common' ? -1 : b === 'common' ? 1 : a.localeCompare(b),
  );
  const languageSpeakers: Record<string, string[]> = {};
  for (const lang of allLanguages) {
    languageSpeakers[lang] = langSpeakersMap.get(lang) ?? [];
  }

  // Best party modifier for each core skill + member breakdown (`PartySheetPF2e##prepareOverviewSummary`)
  const bestSkillOf = (slug: SkillSlug): PartySummarySkill => {
    const list = members
      .map((m) => ({
        id: m.id,
        name: m.name,
        mod: m.skills[slug].mod,
        rank: m.skills[slug].rank,
      }))
      .sort((a, b) => b.mod - a.mod || b.rank - a.rank || a.name.localeCompare(b.name, 'ru'));
    const top = list[0];
    return {
      slug,
      mod: top?.mod ?? 0,
      rank: top?.rank ?? 0,
      members: list,
    };
  };
  const skillsSummary: PartySummarySkill[] = SKILL_SLUGS.map(bestSkillOf);
  const knowledgeRegular: PartySummarySkill[] = PARTY_KNOWLEDGE_SKILLS.map(bestSkillOf);

  const loreMap = new Map<
    string,
    { label: string; members: { id: string; name: string; mod: number; rank: ProficiencyRank }[] }
  >();
  for (const m of members) {
    for (const ls of m.loreSkills) {
      const bucket = loreMap.get(ls.slug) ?? { label: ls.label ?? ls.slug, members: [] };
      bucket.members.push({ id: m.id, name: m.name, mod: ls.mod, rank: ls.rank });
      loreMap.set(ls.slug, bucket);
    }
  }
  const knowledgeLore: PartySummarySkill[] = [...loreMap.entries()]
    .map(([slug, { label, members: list }]) => {
      const sorted = [...list].sort(
        (a, b) => b.mod - a.mod || b.rank - a.rank || a.name.localeCompare(b.name, 'ru'),
      );
      const top = sorted[0]!;
      return { slug, label, mod: top.mod, rank: top.rank, members: sorted };
    })
    .sort((a, b) => (a.label ?? a.slug).localeCompare(b.label ?? b.slug, 'ru'));

  // Average level follows PartySystemData: characters only (fallback to all members or 1)
  const pcLevels = members.filter((m) => m.actorType === 'character').map((m) => m.level);
  const levels = pcLevels.length > 0 ? pcLevels : members.map((m) => m.level);
  const percs = members.map((m) => m.perception);
  const averageLevel =
    levels.length > 0 ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : 1;

  const travelSpeed = members.length === 0 ? 0 : Math.min(...members.map((m) => m.travelSpeed));
  const explorationSummary: PartyExplorationSummary = {
    speed: travelSpeed,
    feetPerMinute: travelSpeed * 10,
    milesPerHour: Number((travelSpeed / 10).toFixed(2)),
    milesPerDay: Number((travelSpeed * 0.8).toFixed(1)),
    activities: hexplorationActivitiesForSpeed(travelSpeed),
  };

  const derived: PartyDerivedData = {
    memberCount: members.length,
    members,
    averageLevel,
    minLevel: levels.length > 0 ? Math.min(...levels) : 1,
    maxLevel: levels.length > 0 ? Math.max(...levels) : 1,
    travelSpeed,
    explorationSummary,
    allLanguages,
    languageSpeakers,
    allSenses: Array.from(senseSet).sort(),
    skillsSummary,
    knowledgeRegular,
    knowledgeLore,
    highestPerception: percs.length > 0 ? Math.max(...percs) : null,
    lowestPerception: percs.length > 0 ? Math.min(...percs) : null,
    bulk: stashBulk,
    effectiveSize: 'med',
    stashBulk,
    stashCoinsCp,
    stashWealthCp,
    totalPartyCoinsCp: totalCoinsCp,
    totalPartyWealthCp: totalWealthCp,
    totalPartyLightUnits: totalLightUnits,
    orphaned,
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
