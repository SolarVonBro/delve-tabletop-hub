import type { EncounterView } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  PROFICIENCY_RANK_LABELS,
  SAVE_ATTRIBUTE_MAP,
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  SPEED_LABELS,
  SPEED_TYPES,
  calculateProficiencyBonus,
  slugifyLoreSkill,
  slugifyPf2e,
  type AttributeSlug,
  type CreatureSize,
  type DamageType,
  type ProficiencyRank,
  type SaveType,
  type SkillSlug,
  type SpeedType,
} from '../constants/index.js';
import type { IwrProfile } from '../damage/iwr.js';
import { collectConditionModifiers } from '../conditions/index.js';
import {
  isSharedModifier,
  prepareStrikeDamage,
  type PreparedStrikeDamage,
  type StrikeDamageSource,
} from '../damage/strikeDamage.js';
import {
  calculateInventoryBulk,
  STRIKING_RUNES,
  weaponAmmoState,
  type BulkInventoryItem,
  type InventoryBulkSummary,
} from '../inventory/index.js';
import {
  applyModifierAdjustments,
  mergeIwrWithSynthetics,
  processRuleElements,
  resolveDeferredValues,
  stepDamageDie,
  type BattleFormState,
  type Pf2eAuraDefinition,
  type RuleElementSynthetics,
  type SyntheticStrikeEntry,
  type TokenOverridesState,
} from '../rules/elements/index.js';
import {
  addShieldOptions,
  buildOf,
  buildRollOptions,
  collectBySelector,
  evaluatePredicate,
  getWeaponAttackDomains,
  getWeaponDamageDomains,
  inspectStatistic,
  itemTags,
  resolveStatisticModifiers,
  setHitPointOptions,
  type Pf2eModifierInput,
  type RawPredicate,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import { computeSpellcastingStatistics, type SpellcastingStatistics } from '../magic/index.js';
import {
  CharacterSystemSchema,
  type AncestrySystemData,
  type ArmorSystemData,
  type BackpackSystemData,
  type CharacterSystemData,
  type ClassSystemData,
  type EquipmentSystemData,
  type LoreSystemData,
  type Pf2eCustomModifierData,
  type Pf2eSenseEntry,
  type ShieldSystemData,
  type SpellcastingEntrySystemData,
  type WeaponSystemData,
} from '../schemas/index.js';
import {
  calculateStaminaPools,
  mergeDualClassProfiles,
  type MergedDualClassProfile,
} from '../variants/index.js';
import { calculateAbpBonuses } from './dcMath.js';
import { heldShield, shieldState } from './defenses.js';
import { preparePf2eItem, type PreparedItemDerived } from './prepareItem.js';
import type { DyingLimits } from '../combat/dying.js';
import {
  PHYSICAL_ITEM_TYPES,
  applyActiveEffectLikes,
  collectRuleBatches,
  dyingLimits,
} from './ruleBatches.js';
import {
  UNARMED_ALIASES,
  alterItem,
  selectBaseSpeed,
  strikeWeapon,
  upgradeFatalTrait,
} from './strikeRules.js';

export interface Pf2ePrepareOptions {
  /** Variant rule: Proficiency Without Level. */
  readonly proficiencyWithoutLevel?: boolean;
  /** Variant rule: Automatic Bonus Progression. */
  readonly automaticBonusProgression?: boolean;
  /** Variant rule: Stamina (SP + HP split + Resolve Points). */
  readonly stamina?: boolean;
  /** Variant rule: Dual Class (merges 2 embedded `class` items). */
  readonly dualClass?: boolean;
  /** Additional RollOptions injected at preparation time. */
  readonly extraRollOptions?: readonly string[];
  /** The running encounter: rules may count on the round or on the place in the order. */
  readonly encounter?: EncounterView | null;
  /** Token the actor belongs to, when it is not linked. */
  readonly tokenId?: string | null;
  /** Token a roll is made against (`TokenMark` rules). */
  readonly targetTokenId?: string;
  /** Override toggles merged on top of `actor.system.rollOptionToggles`. */
  readonly toggles?: Readonly<Record<string, boolean>>;
  /** Optional map of all actors in the world (for Familiar master & Party member resolution). */
  readonly worldActors?: ReadonlyMap<string, ActorDocument> | readonly ActorDocument[];
}

export interface PreparedSkillStatistic {
  readonly slug: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly attribute: AttributeSlug;
  readonly rank: ProficiencyRank;
  readonly totalModifier: number;
  readonly dc: number;
  readonly isLore: boolean;
  readonly inspector: RollInspectionReport;
}

const FIST_ICON = 'systems/pf2e/icons/features/classes/powerful-fist.webp';

export interface PreparedWeaponStrike {
  readonly itemId: string;
  readonly slug: string;
  readonly name: string;
  readonly category: string;
  readonly group: string | null;
  readonly traits: readonly string[];
  readonly isRanged: boolean;
  readonly range: number | null;
  readonly reload?: string;
  readonly hands?: string;
  readonly twoHandDie?: string | null;
  readonly usingTwoHand?: boolean;
  readonly versatileTypes?: readonly DamageType[];
  readonly activeDamageType?: DamageType;
  readonly isModular?: boolean;
  /** Both barrels can be fired at once (`double-barrel`). */
  readonly hasDoubleBarrel?: boolean;
  readonly usingDoubleBarrel?: boolean;
  /** Icon of an attack that is not an item. */
  readonly img?: string;
  /** Traits of the action besides those of the weapon: Holy, Unholy. */
  readonly actionTraits?: readonly string[];
  /** Materials the attack counts as. */
  readonly materials?: readonly string[];
  readonly thrownRange?: number | null;
  /** The thrown usage of a melee weapon; it has the same `itemId` as its melee attack. */
  readonly usingThrown?: boolean;
  /** Other ways to attack with the same weapon (`altUsages` of `foundryvtt/pf2e`). */
  readonly altUsages?: readonly PreparedWeaponStrike[];
  readonly attackAttribute: AttributeSlug;
  readonly proficiencyRank: ProficiencyRank;
  readonly attackModifier: number;
  readonly map: readonly [number, number, number];
  readonly damage: PreparedStrikeDamage;
  readonly inspector: RollInspectionReport;
}

export interface PreparedShieldSummary {
  readonly itemId: string;
  readonly name: string;
  readonly acBonus: number;
  readonly hardness: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly brokenThreshold: number;
  readonly raised: boolean;
  readonly broken: boolean;
  readonly destroyed: boolean;
}

export interface CharacterDerivedData {
  readonly level: number;
  readonly abilities: Record<AttributeSlug, number>;
  readonly apexApplied: AttributeSlug | null;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly tempHp: number;
  readonly stamina: {
    readonly value: number;
    readonly max: number;
    readonly maxResolve: number;
  } | null;
  readonly ac: RollInspectionReport;
  readonly armorCategory: string;
  readonly armorDexCap: number | null;
  readonly armorCheckPenalty: number;
  readonly armorSpeedPenalty: number;
  readonly shield: PreparedShieldSummary | null;
  readonly hardness: number;
  readonly dying: DyingLimits;
  /** Vitality harms it and void heals it. */
  readonly negativeHealing: boolean;
  readonly perception: RollInspectionReport;
  readonly classDC: RollInspectionReport;
  readonly saves: Record<SaveType, RollInspectionReport>;
  readonly skills: Record<SkillSlug, PreparedSkillStatistic>;
  readonly loreSkills: readonly PreparedSkillStatistic[];
  readonly speeds: Record<SpeedType, number>;
  readonly senses: readonly Pf2eSenseEntry[];
  readonly bulk: InventoryBulkSummary;
  readonly strikes: readonly PreparedWeaponStrike[];
  readonly spellcasting: readonly SpellcastingStatistics[];
  readonly initiative: RollInspectionReport;
  readonly initiativeModifier: number;
  readonly initiativeStatistic: string;
  /** Modifiers of initiative alone, whatever statistic it is rolled with. */
  readonly initiativeBonuses: readonly Pf2eModifierInput[];
  readonly effectiveSize: CreatureSize;
  /** Traits after `ActorTraits` rules. */
  readonly traits: readonly string[];
  readonly focusMax: number;
  readonly iwr: IwrProfile;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly battleForm: BattleFormState | null;
  readonly tokenOverrides: TokenOverridesState;
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
  /** Modifiers of rules, conditions and the player by what they apply to. */
  readonly domainModifiers: DomainModifiers;
}

export type DomainModifiers = ReadonlyMap<string, readonly Pf2eModifierInput[]>;

/** Id of the attack every character has. */
export const UNARMED_STRIKE_ID = 'unarmed-fist';

/** Own traits after `ActorTraits` rules. */
export function applyActorTraits(
  traits: readonly string[],
  synthetics: RuleElementSynthetics,
): string[] {
  const { add, remove } = synthetics.actorTraits;
  return [...new Set([...traits, ...add])].filter((t) => !remove.has(t));
}

/** Actor data that formulas of rules read besides the level and the abilities. */
function ruleActorData(
  sys: CharacterSystemData,
  armor: ArmorSystemData | undefined,
  shield: PreparedItemDerived | undefined,
): Record<string, unknown> {
  return {
    attributes: {
      hp: { value: sys.attributes.hp.value, temp: sys.attributes.hp.temp },
      shield: { hardness: shield?.shield?.effectiveHardness ?? 0 },
    },
    armor: { system: { runes: { potency: armor?.runes.potency ?? 0 } } },
  };
}

function toModifierInput(raw: Pf2eCustomModifierData, fallbackSource?: string): Pf2eModifierInput {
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
    source: raw.source ?? fallbackSource,
    damageType: raw.damageType ?? null,
    damageCategory: raw.damageCategory ?? null,
    critical: raw.critical ?? null,
  };
}

function addToDomainMap(map: Map<string, Pf2eModifierInput[]>, mod: Pf2eModifierInput): void {
  const domain = mod.selector ?? 'all';
  let list = map.get(domain);
  if (!list) {
    list = [];
    map.set(domain, list);
  }
  list.push(mod);
}

/**
 * Registers all 42 PF2e Remaster conditions (with transitive dependency chains) into `domainMap`.
 */
export function registerConditionModifiers(
  conditions: Readonly<Record<string, number | boolean>>,
  domainMap: Map<string, Pf2eModifierInput[]>,
): { drainedValue: number } {
  const expanded = collectConditionModifiers(conditions, domainMap);
  return { drainedValue: expanded.drainedValue };
}

/** The Ponderous trait of armor (`createPonderousPenalty`); the check penalty counts without the Strength for it. */
const ponderousPenalty = (checkPenalty: number): Pf2eModifierInput => ({
  slug: 'ponderous',
  label: 'Тяжеловесное',
  labelRu: 'Тяжеловесное',
  labelEn: 'Ponderous',
  type: 'untyped',
  modifier: checkPenalty || -1,
});

/**
 * Full PF2e Remaster Character Preparation Pipeline:
 * Derives attributes (including Apex), TEML proficiencies, AC, saves, perception,
 * 16 core skills + Lore skills, speeds, senses, HP, Bulk/containers/encumbrance/invested,
 * weapons & strikes, and Roll Inspector reports for every statistic.
 */
export function prepareCharacterData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
): ActorDocument {
  const sys: CharacterSystemData = CharacterSystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));
  const level = sys.details.level;
  const pwl = options.proficiencyWithoutLevel ?? false;
  const abp = options.automaticBonusProgression ? calculateAbpBonuses(level) : null;

  // 1. Extract structural items (Ancestry, Class[es], Armor, Shield, Apex, Feats, Lore, Spellcasting, Conditions)
  let ancestryItem: AncestrySystemData | null = null;
  const classItems: ClassSystemData[] = [];
  let equippedArmor: {
    item: ItemDocument;
    sys: ArmorSystemData;
    derived: PreparedItemDerived;
  } | null = null;
  let equippedShield: {
    item: ItemDocument;
    sys: ShieldSystemData;
    derived: PreparedItemDerived;
  } | null = null;
  const shieldItem = heldShield(preparedItems);
  const { hp: storedHp } = sys.attributes;
  const storedMax = Number((storedHp as { max?: unknown }).max) || storedHp.value;
  const rollHp = storedMax > 0 ? { value: storedHp.value, max: storedMax, temp: storedHp.temp } : undefined;
  let apexAttr: AttributeSlug | null = null;
  let hasUntrainedImprovisation = false;

  const loreItems: Array<{ item: ItemDocument; sys: LoreSystemData }> = [];
  const spellcastingItems: Array<{ item: ItemDocument; sys: SpellcastingEntrySystemData }> = [];
  const activeConditions: Record<string, number | boolean> = { ...sys.conditions };
  const domainModifiers = new Map<string, Pf2eModifierInput[]>();

  // Actor-level custom modifiers
  for (const cm of sys.customModifiers) {
    addToDomainMap(domainModifiers, toModifierInput(cm, 'actor'));
  }

  for (const item of preparedItems) {
    const isys = item.system as Record<string, unknown>;
    const derived = (isys.derived as PreparedItemDerived | undefined) ?? undefined;

    if (item.type === 'ancestry') {
      ancestryItem = isys as unknown as AncestrySystemData;
    } else if (item.type === 'class') {
      classItems.push(isys as unknown as ClassSystemData);
    } else if (item.type === 'spellcastingEntry') {
      spellcastingItems.push({ item, sys: isys as unknown as SpellcastingEntrySystemData });
    } else if (item.type === 'armor' && isys.equipped === true && derived) {
      equippedArmor = { item, sys: isys as unknown as ArmorSystemData, derived };
    } else if (item === shieldItem && derived) {
      equippedShield = { item, sys: isys as unknown as ShieldSystemData, derived };
    } else if (item.type === 'equipment') {
      const eq = isys as unknown as EquipmentSystemData;
      if (eq.invested && eq.apexAttribute && !apexAttr && eq.carryType !== 'dropped') {
        apexAttr = eq.apexAttribute;
      }
    } else if (item.type === 'lore') {
      loreItems.push({ item, sys: isys as unknown as LoreSystemData });
    } else if (item.type === 'feat') {
      const slug = typeof isys.slug === 'string' && isys.slug ? isys.slug : slugifyPf2e(item.name);
      if (slug === 'untrained-improvisation') hasUntrainedImprovisation = true;
    } else if (item.type === 'condition' && isys.active !== false) {
      const slug = typeof isys.slug === 'string' && isys.slug ? isys.slug : slugifyPf2e(item.name);
      const valObj = isys.value as { isValued?: boolean; value?: number | null } | undefined;
      const condVal = valObj?.isValued && typeof valObj.value === 'number' ? valObj.value : true;
      const prev = activeConditions[slug];
      if (typeof condVal === 'number') {
        activeConditions[slug] = typeof prev === 'number' ? Math.max(prev, condVal) : condVal;
      } else if (!prev) {
        activeConditions[slug] = true;
      }
    }

    // Item-level custom modifiers (only active for non-physical or equipped/invested physical items)
    const isPhysical = PHYSICAL_ITEM_TYPES.has(item.type);
    const itemActive =
      !isPhysical ||
      (isys.carryType !== 'dropped' &&
        (isys.equipped === true || isys.invested === true || item.type === 'backpack'));
    if (itemActive && Array.isArray(isys.customModifiers)) {
      for (const rawMod of isys.customModifiers as Pf2eCustomModifierData[]) {
        addToDomainMap(domainModifiers, toModifierInput(rawMod, `item:${item.name}`));
      }
    }
  }

  // Resolve single class or Dual Class merged profile
  const classItem: ClassSystemData | MergedDualClassProfile | null =
    options.dualClass && classItems.length >= 2
      ? mergeDualClassProfiles(classItems[0]!, classItems[1]!)
      : (classItems[0] ?? null);

  // 2. Attributes (with Apex item rule: +1 or raise to +4, whichever is higher)
  const abilities: Record<AttributeSlug, number> = { ...sys.abilities };
  if (apexAttr) {
    abilities[apexAttr] = Math.max(abilities[apexAttr] + 1, 4);
  }

  // 3. Collect Bulk & Inventory summary
  const bulkItems: BulkInventoryItem[] = [];
  for (const item of preparedItems) {
    if (!PHYSICAL_ITEM_TYPES.has(item.type)) continue;
    const isys = item.system as Record<string, unknown>;
    const mat = (isys.material as { type?: string | null } | undefined)?.type ?? null;
    const isBackpack = item.type === 'backpack';
    const bp = isBackpack ? (isys as unknown as BackpackSystemData) : null;

    bulkItems.push({
      id: item.id,
      name: item.name,
      type: item.type,
      bulk: (isys.bulk as '-' | 'L' | number) ?? '-',
      wornBulk: (isys.wornBulk as '-' | 'L' | number | null | undefined) ?? null,
      quantity: typeof isys.quantity === 'number' ? isys.quantity : 1,
      stackSize: typeof isys.stackSize === 'number' ? isys.stackSize : 1,
      carryType: (isys.carryType as BulkInventoryItem['carryType']) ?? 'worn',
      containerId: (isys.containerId as string | null) ?? null,
      invested: Boolean(isys.invested),
      materialType: mat,
      isContainer: isBackpack,
      bulkCapacity: bp?.bulkCapacity,
      bulkReduction: bp?.bulkReduction,
      extradimensional: bp?.extradimensional,
    });
  }

  // Pre-build initial RollOptions to resolve Bulk/Invested modifiers (e.g. Hefty Hauler)
  const effectiveSize = ancestryItem?.size ?? sys.traits.size;
  const build = buildOf(actor.items ?? []);
  const prelimOptions = buildRollOptions({
    self: {
      type: 'character',
      ...build,
      level,
      size: effectiveSize,
      traits: sys.traits.value,
      conditions: activeConditions,
      armorCategory: equippedArmor?.sys.category ?? 'unarmored',
      shield: shieldState(shieldItem, []),
      hp: rollHp,
    },
    toggles: { ...sys.rollOptionToggles, ...options.toggles },
    extra: options.extraRollOptions,
  });

  const encumberedBonus = resolveStatisticModifiers(
    'bulk-encumbered',
    'Encumbered Limit',
    collectBySelector(domainModifiers, 'bulk-encumbered'),
    prelimOptions,
  ).totalModifier;
  const maxBulkBonus = resolveStatisticModifiers(
    'bulk-max',
    'Max Bulk Limit',
    collectBySelector(domainModifiers, 'bulk-max'),
    prelimOptions,
  ).totalModifier;
  const investedMaxBonus = resolveStatisticModifiers(
    'invested-max',
    'Max Invested Items',
    collectBySelector(domainModifiers, 'invested-max'),
    prelimOptions,
  ).totalModifier;

  let bulkSummary = calculateInventoryBulk(bulkItems, sys.coins, abilities.str, {
    size: effectiveSize,
    encumberedBonus,
    maxBulkBonus,
    investedMaxBonus,
  });

  const baseConditionEncumbered = Boolean(activeConditions['encumbered']);
  if (bulkSummary.isEncumbered) {
    activeConditions['encumbered'] = true;
  }

  // 4. Rules of the actor and of all active items
  const ruleBatches = collectRuleBatches({
    source: `actor:${actor.name}`,
    level,
    rules: sys.rules,
    items: preparedItems,
  });

  // Filter out any condition the actor is explicitly immune to via `attributes.iwr.immunities`
  const baseImmuneSet = new Set(
    (sys.attributes.iwr.immunities ?? []).map((im) => im.type.toLowerCase()),
  );
  if (baseImmuneSet.size > 0) {
    for (const cKey of Object.keys(activeConditions)) {
      if (baseImmuneSet.has(cKey.toLowerCase())) {
        delete activeConditions[cKey];
      }
    }
  }

  // Register condition & armor property rune modifiers
  const { drainedValue } = registerConditionModifiers(activeConditions, domainModifiers);
  if (equippedArmor?.derived.armor) {
    for (const runeMod of equippedArmor.derived.armor.runes.extraModifiers) {
      addToDomainMap(domainModifiers, runeMod);
    }
  }

  // 5. Build RollOptions & process the Rule Elements
  const preRuleOptions = buildRollOptions({
    self: {
      type: 'character',
      ...build,
      level,
      size: effectiveSize,
      traits: sys.traits.value,
      conditions: activeConditions,
      armorCategory: equippedArmor?.sys.category ?? 'unarmored',
      shield: shieldState(shieldItem, []),
      hp: rollHp,
      encumbered: bulkSummary.isEncumbered,
    },
    toggles: { ...sys.rollOptionToggles, ...options.toggles },
    extra: options.extraRollOptions,
  });

  const synthetics = processRuleElements({
    actorLevel: level,
    abilities,
    rollOptions: preRuleOptions,
    toggles: { ...sys.rollOptionToggles, ...options.toggles },
    targetTokenId: options.targetTokenId,
    batches: ruleBatches,
    actorData: ruleActorData(sys, equippedArmor?.sys, equippedShield?.derived),
  });

  // Merge Rule Element modifiers & RollOptions
  const finalRollOptions = new Set<string>(preRuleOptions);
  for (const opt of synthetics.rollOptions) finalRollOptions.add(opt);
  for (const trait of synthetics.actorTraits.remove) finalRollOptions.delete(`self:trait:${trait}`);
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addToDomainMap(domainModifiers, { ...mod, selector: domain });
  }

  // Apply ActiveEffectLike dot-path updates onto a working copy of sys
  const workingSys = structuredClone(sys);
  applyActiveEffectLikes(workingSys, synthetics.activeEffectLikes);
  workingSys.traits.value = applyActorTraits(workingSys.traits.value, synthetics);
  if (workingSys.attributes.hp.negativeHealing) finalRollOptions.add('self:negative-healing');

  // `ItemAlteration` rules may change the armor and the shield in use
  if (equippedArmor) {
    const { item } = alterItem({ item: equippedArmor.item, synthetics, rollOptions: finalRollOptions });
    equippedArmor = {
      item,
      sys: item.system as unknown as ArmorSystemData,
      derived: item.system.derived as PreparedItemDerived,
    };
  }
  if (equippedShield) {
    const { item } = alterItem({ item: equippedShield.item, synthetics, rollOptions: finalRollOptions });
    equippedShield = {
      item,
      sys: item.system as unknown as ShieldSystemData,
      derived: item.system.derived as PreparedItemDerived,
    };
  }

  const finalEffectiveSize: CreatureSize =
    synthetics.battleForm?.size ?? synthetics.sizeOverride ?? effectiveSize;
  const mergedIwr = mergeIwrWithSynthetics(workingSys.attributes.iwr, synthetics);

  // Re-evaluate Bulk thresholds after Rule Elements (e.g. Hefty Hauler, Enlarge, Invested-Max feats)
  const finalEncumberedBonus = resolveStatisticModifiers(
    'bulk-encumbered',
    'Encumbered Bulk Limit',
    collectBySelector(domainModifiers, 'bulk-encumbered'),
    finalRollOptions,
  ).totalModifier;
  const finalMaxBulkBonus = resolveStatisticModifiers(
    'bulk-max',
    'Max Bulk Limit',
    collectBySelector(domainModifiers, 'bulk-max'),
    finalRollOptions,
  ).totalModifier;
  const finalInvestedMaxBonus = resolveStatisticModifiers(
    'invested-max',
    'Max Invested Items',
    collectBySelector(domainModifiers, 'invested-max'),
    finalRollOptions,
  ).totalModifier;

  if (
    finalEncumberedBonus !== encumberedBonus ||
    finalMaxBulkBonus !== maxBulkBonus ||
    finalInvestedMaxBonus !== investedMaxBonus ||
    finalEffectiveSize !== effectiveSize
  ) {
    bulkSummary = calculateInventoryBulk(bulkItems, workingSys.coins, abilities.str, {
      size: finalEffectiveSize,
      encumberedBonus: finalEncumberedBonus,
      maxBulkBonus: finalMaxBulkBonus,
      investedMaxBonus: finalInvestedMaxBonus,
    });
    if (!baseConditionEncumbered && !bulkSummary.isEncumbered && activeConditions['encumbered']) {
      delete activeConditions['encumbered'];
      finalRollOptions.delete('self:condition:encumbered');
    } else if (bulkSummary.isEncumbered && !activeConditions['encumbered']) {
      activeConditions['encumbered'] = true;
      finalRollOptions.add('self:condition:encumbered');
    }
  }

  // 6. Armor & Shield Derived Mechanics
  const armorCategory = equippedArmor?.sys.category ?? 'unarmored';
  const armorDerived = equippedArmor?.derived.armor;
  let armorDexCap = equippedArmor ? equippedArmor.sys.dexCap : null;
  if (synthetics.dexterityModifierCap !== null) {
    armorDexCap =
      armorDexCap === null
        ? synthetics.dexterityModifierCap
        : Math.min(armorDexCap, synthetics.dexterityModifierCap);
  }
  const meetsArmorStr =
    !equippedArmor ||
    armorDerived?.adjustedStrengthReq === null ||
    armorDerived?.adjustedStrengthReq === undefined ||
    abilities.str >= armorDerived.adjustedStrengthReq;

  const armorCheckPenalty =
    equippedArmor && armorDerived && !meetsArmorStr ? armorDerived.adjustedCheckPenalty : 0;

  // PF2e rule: meeting armor Strength requirement reduces its Speed penalty by 5 ft (toward 0)
  const rawArmorSpeedPenalty = armorDerived ? armorDerived.adjustedSpeedPenalty : 0;
  const armorSpeedPenalty =
    rawArmorSpeedPenalty < 0 && meetsArmorStr
      ? Math.min(0, rawArmorSpeedPenalty + 5)
      : rawArmorSpeedPenalty;

  const shieldSummary = shieldState(equippedShield?.item ?? null, synthetics.activeEffectLikes);
  if (shieldSummary) addShieldOptions(finalRollOptions, shieldSummary);

  // 7. Armor Class (AC)
  const defenseRank = Math.max(
    workingSys.proficiencies.defenses[armorCategory],
    classItem?.defenses[armorCategory] ?? 0,
  ) as ProficiencyRank;
  const acMods: Pf2eModifierInput[] = [];
  const effectiveAcDex =
    armorDexCap !== null ? Math.min(abilities.dex, armorDexCap) : abilities.dex;
  acMods.push({
    slug: 'dex-ac',
    label: ATTRIBUTE_LABELS.dex.ru,
    labelRu: ATTRIBUTE_LABELS.dex.ru,
    labelEn: ATTRIBUTE_LABELS.dex.en,
    type: 'ability',
    ability: 'dex',
    modifier: effectiveAcDex,
  });
  const acProfBonus = calculateProficiencyBonus(level, defenseRank, {
    proficiencyWithoutLevel: pwl,
  });
  if (acProfBonus !== 0 || defenseRank > 0) {
    acMods.push({
      slug: 'proficiency-ac',
      label: PROFICIENCY_RANK_LABELS[defenseRank].ru,
      labelRu: PROFICIENCY_RANK_LABELS[defenseRank].ru,
      labelEn: PROFICIENCY_RANK_LABELS[defenseRank].en,
      type: 'proficiency',
      modifier: acProfBonus,
    });
  }
  if (equippedArmor && armorDerived) {
    // Under ABP, armor potency runes are replaced by ABP defense potency; base armor AC still applies
    const armorItemTotal = abp
      ? equippedArmor.sys.acBonus + abp.defensePotency
      : armorDerived.totalAcBonus;
    if (armorItemTotal > 0) {
      acMods.push({
        slug: 'armor-item-ac',
        label: equippedArmor.item.name,
        labelRu: equippedArmor.item.name,
        labelEn: equippedArmor.item.name,
        type: 'item',
        modifier: armorItemTotal,
        source: `item:${equippedArmor.item.id}`,
      });
    }
  } else if (abp && abp.defensePotency > 0) {
    acMods.push({
      slug: 'abp-defense-potency',
      label: 'Потенция защиты (ABP)',
      labelRu: 'Потенция защиты (ABP)',
      labelEn: 'Defense Potency (ABP)',
      type: 'item',
      modifier: abp.defensePotency,
    });
  }
  if (shieldSummary && shieldSummary.raised && shieldSummary.acBonus > 0) {
    acMods.push({
      slug: 'shield-raised-ac',
      label: `${shieldSummary.name} (поднят)`,
      labelRu: `${shieldSummary.name} (поднят)`,
      labelEn: `${shieldSummary.name} (Raised)`,
      type: 'circumstance',
      modifier: shieldSummary.acBonus,
      source: `item:${shieldSummary.itemId}`,
    });
  }
  acMods.push(...collectBySelector(domainModifiers, 'ac'));
  const adjustedAcMods = applyModifierAdjustments(
    'ac',
    acMods,
    synthetics.modifierAdjustments,
    finalRollOptions,
  );
  const acReport = synthetics.battleForm
    ? inspectStatistic(
        'ac',
        `Класс Брони (${synthetics.battleForm.label})`,
        applyModifierAdjustments(
          'ac',
          [
            {
              slug: 'battle-form-ac',
              label: synthetics.battleForm.label,
              type: 'untyped',
              modifier: synthetics.battleForm.ac,
              stackable: true,
            },
            ...collectBySelector(domainModifiers, 'ac').filter(
              (m) => m.type === 'status' || m.type === 'circumstance',
            ),
          ],
          synthetics.modifierAdjustments,
          finalRollOptions,
        ),
        finalRollOptions,
        { baseValue: 0 },
      )
    : inspectStatistic('ac', 'Класс Брони', adjustedAcMods, finalRollOptions, {
        baseValue: 10,
      });

  // 8. Saving Throws (Fortitude / Reflex / Will)
  const resilientBonus = abp ? abp.savingThrows : (armorDerived?.resilientSaveBonus ?? 0);

  const saves = {} as Record<SaveType, RollInspectionReport>;
  for (const save of SAVE_TYPES) {
    const attr = SAVE_ATTRIBUTE_MAP[save];
    const rank = Math.max(
      workingSys.proficiencies.saves[save],
      classItem?.savingThrows[save] ?? 0,
    ) as ProficiencyRank;
    const mods: Pf2eModifierInput[] = [
      {
        slug: `ability-${attr}`,
        label: ATTRIBUTE_LABELS[attr].ru,
        labelRu: ATTRIBUTE_LABELS[attr].ru,
        labelEn: ATTRIBUTE_LABELS[attr].en,
        type: 'ability',
        ability: attr,
        modifier: abilities[attr],
      },
      {
        slug: `proficiency-${save}`,
        label: PROFICIENCY_RANK_LABELS[rank].ru,
        labelRu: PROFICIENCY_RANK_LABELS[rank].ru,
        labelEn: PROFICIENCY_RANK_LABELS[rank].en,
        type: 'proficiency',
        modifier: calculateProficiencyBonus(level, rank, { proficiencyWithoutLevel: pwl }),
      },
    ];
    if (resilientBonus > 0) {
      mods.push({
        slug: abp ? 'abp-resilient' : 'armor-resilient',
        label: abp ? 'Стойкость (ABP)' : 'Руна стойкости',
        labelRu: abp ? 'Стойкость (ABP)' : 'Руна стойкости',
        labelEn: abp ? 'Saving Throws (ABP)' : 'Resilient Rune',
        type: 'item',
        modifier: resilientBonus,
      });
    }
    mods.push(...collectBySelector(domainModifiers, save));
    saves[save] = inspectStatistic(
      save,
      SAVE_LABELS[save].ru,
      applyModifierAdjustments(save, mods, synthetics.modifierAdjustments, finalRollOptions),
      finalRollOptions,
    );
  }

  // 9. Perception
  const percRank = Math.max(
    workingSys.proficiencies.perception,
    classItem?.perception ?? 0,
  ) as ProficiencyRank;
  const percMods: Pf2eModifierInput[] = [
    {
      slug: 'ability-wis',
      label: ATTRIBUTE_LABELS.wis.ru,
      labelRu: ATTRIBUTE_LABELS.wis.ru,
      labelEn: ATTRIBUTE_LABELS.wis.en,
      type: 'ability',
      ability: 'wis',
      modifier: abilities.wis,
    },
    {
      slug: 'proficiency-perception',
      label: PROFICIENCY_RANK_LABELS[percRank].ru,
      labelRu: PROFICIENCY_RANK_LABELS[percRank].ru,
      labelEn: PROFICIENCY_RANK_LABELS[percRank].en,
      type: 'proficiency',
      modifier: calculateProficiencyBonus(level, percRank, { proficiencyWithoutLevel: pwl }),
    },
  ];
  if (abp && abp.perception > 0) {
    percMods.push({
      slug: 'abp-perception',
      label: 'Внимание (ABP)',
      labelRu: 'Внимание (ABP)',
      labelEn: 'Perception (ABP)',
      type: 'item',
      modifier: abp.perception,
    });
  }
  percMods.push(...collectBySelector(domainModifiers, 'perception'));
  const perceptionReport = inspectStatistic(
    'perception',
    'Внимание',
    applyModifierAdjustments(
      'perception',
      percMods,
      synthetics.modifierAdjustments,
      finalRollOptions,
    ),
    finalRollOptions,
  );

  // 10. Class DC
  const keyAttr = sys.details.keyAttribute;
  const classDcRank = Math.max(
    workingSys.proficiencies.classDC,
    classItem?.classDC ?? 0,
  ) as ProficiencyRank;
  const classDcMods: Pf2eModifierInput[] = [
    {
      slug: `ability-${keyAttr}`,
      label: ATTRIBUTE_LABELS[keyAttr].ru,
      labelRu: ATTRIBUTE_LABELS[keyAttr].ru,
      labelEn: ATTRIBUTE_LABELS[keyAttr].en,
      type: 'ability',
      ability: keyAttr,
      modifier: abilities[keyAttr],
    },
    {
      slug: 'proficiency-class-dc',
      label: PROFICIENCY_RANK_LABELS[classDcRank].ru,
      labelRu: PROFICIENCY_RANK_LABELS[classDcRank].ru,
      labelEn: PROFICIENCY_RANK_LABELS[classDcRank].en,
      type: 'proficiency',
      modifier: calculateProficiencyBonus(level, classDcRank, { proficiencyWithoutLevel: pwl }),
    },
    ...collectBySelector(domainModifiers, 'class-dc', { attribute: keyAttr }),
  ];
  const classDcReport = inspectStatistic('class-dc', 'КС класса', classDcMods, finalRollOptions, {
    baseValue: 10,
    selectorOptions: { attribute: keyAttr },
  });

  // 11. All 16 Core Skills
  const skills = {} as Record<SkillSlug, PreparedSkillStatistic>;
  for (const slug of SKILL_SLUGS) {
    const def = SKILL_DEFINITIONS[slug];
    const rank = workingSys.proficiencies.skills[slug];
    const mods: Pf2eModifierInput[] = [
      {
        slug: `ability-${def.attribute}`,
        label: ATTRIBUTE_LABELS[def.attribute].ru,
        labelRu: ATTRIBUTE_LABELS[def.attribute].ru,
        labelEn: ATTRIBUTE_LABELS[def.attribute].en,
        type: 'ability',
        ability: def.attribute,
        modifier: abilities[def.attribute],
      },
      {
        slug: `proficiency-${slug}`,
        label: PROFICIENCY_RANK_LABELS[rank].ru,
        labelRu: PROFICIENCY_RANK_LABELS[rank].ru,
        labelEn: PROFICIENCY_RANK_LABELS[rank].en,
        type: 'proficiency',
        modifier: calculateProficiencyBonus(level, rank, {
          proficiencyWithoutLevel: pwl,
          untrainedImprovisation: hasUntrainedImprovisation,
        }),
      },
    ];
    if (def.armorCheckPenalty && armorCheckPenalty < 0) {
      mods.push({
        slug: 'armor-check-penalty',
        label: 'Штраф проверки брони',
        labelRu: 'Штраф проверки брони',
        labelEn: 'Armor Check Penalty',
        type: 'untyped',
        modifier: armorCheckPenalty,
      });
    }
    mods.push(...collectBySelector(domainModifiers, slug));
    const report = inspectStatistic(
      slug,
      def.ru,
      applyModifierAdjustments(slug, mods, synthetics.modifierAdjustments, finalRollOptions),
      finalRollOptions,
    );
    const battleFormSkillMin = synthetics.battleForm?.skills[slug];
    const effectiveSkillMod =
      typeof battleFormSkillMin === 'number'
        ? Math.max(report.totalModifier, battleFormSkillMin)
        : report.totalModifier;
    skills[slug] = {
      slug,
      labelRu: def.ru,
      labelEn: def.en,
      attribute: def.attribute,
      rank,
      totalModifier: effectiveSkillMod,
      dc: 10 + effectiveSkillMod,
      isLore: false,
      inspector: report,
    };
  }

  // 12. Arbitrary Lore Skills (from embedded `lore` items)
  const loreSkills: PreparedSkillStatistic[] = loreItems.map(({ item, sys: lsys }) => {
    const slug = lsys.slug ? slugifyLoreSkill(lsys.slug) : slugifyLoreSkill(item.name);
    const rank = lsys.proficient;
    const mods: Pf2eModifierInput[] = [
      {
        slug: 'ability-int',
        label: ATTRIBUTE_LABELS.int.ru,
        labelRu: ATTRIBUTE_LABELS.int.ru,
        labelEn: ATTRIBUTE_LABELS.int.en,
        type: 'ability',
        ability: 'int',
        modifier: abilities.int,
      },
      {
        slug: `proficiency-${slug}`,
        label: PROFICIENCY_RANK_LABELS[rank].ru,
        labelRu: PROFICIENCY_RANK_LABELS[rank].ru,
        labelEn: PROFICIENCY_RANK_LABELS[rank].en,
        type: 'proficiency',
        modifier: calculateProficiencyBonus(level, rank, {
          proficiencyWithoutLevel: pwl,
          untrainedImprovisation: hasUntrainedImprovisation,
        }),
      },
      ...collectBySelector(domainModifiers, slug),
    ];
    const report = inspectStatistic(slug, item.name, mods, finalRollOptions);
    return {
      slug,
      labelRu: item.name,
      labelEn: item.name,
      attribute: 'int',
      rank,
      totalModifier: report.totalModifier,
      dc: report.dc,
      isLore: true,
      inspector: report,
    };
  });

  // 13. Hit Points
  const ancestryHp = ancestryItem?.hp ?? sys.details.ancestryHp;
  const classHp = classItem?.hp ?? sys.details.classHp;
  const hpExtra = resolveStatisticModifiers(
    'hp',
    'ОЗ',
    collectBySelector(domainModifiers, 'hp'),
    finalRollOptions,
  ).totalModifier;
  const drainedLoss = drainedValue * level;
  let maxHp: number;
  let staminaDerived: CharacterDerivedData['stamina'] = null;

  if (options.stamina) {
    const pools = calculateStaminaPools({
      ancestryHp,
      classHp,
      conMod: abilities.con,
      keyAttributeMod: abilities[keyAttr],
      level,
      flatHpBonus: workingSys.attributes.hp.flatBonus + hpExtra,
    });
    maxHp = Math.max(1, pools.maxHp - drainedLoss);
    const spVal = Math.min(workingSys.attributes.sp.value, pools.maxSp);
    staminaDerived = { value: spVal, max: pools.maxSp, maxResolve: pools.maxResolve };
  } else {
    maxHp = Math.max(
      1,
      ancestryHp +
        Math.max(1, classHp + abilities.con) * level +
        workingSys.attributes.hp.flatBonus +
        hpExtra -
        drainedLoss,
    );
  }
  const currentHp = Math.min(workingSys.attributes.hp.value, maxHp);
  setHitPointOptions(finalRollOptions, {
    value: currentHp,
    max: maxHp,
    temp: workingSys.attributes.hp.temp,
  });
  // `TempHP` rules act when their item appears or a turn starts (`itemEvents.ts`), not here
  const effectiveTempHp = workingSys.attributes.hp.temp;

  // 14. Speeds (Land / Fly / Swim / Climb / Burrow — merged with BaseSpeed & BattleForm)
  const ownSpeeds: Record<SpeedType, number> = {
    ...workingSys.attributes.speed,
    land: ancestryItem?.speed ?? workingSys.attributes.speed.land,
  };
  const speeds = {} as Record<SpeedType, number>;
  for (const st of SPEED_TYPES) {
    const formSpeed = synthetics.battleForm?.speeds[st];
    const { value: baseVal, fromLand } =
      typeof formSpeed === 'number'
        ? { value: formSpeed, fromLand: false }
        : selectBaseSpeed(st, ownSpeeds[st], synthetics.baseSpeeds, speeds.land ?? 0);
    if (baseVal <= 0) {
      speeds[st] = 0;
      continue;
    }
    const speedMods: Pf2eModifierInput[] = [];
    if (armorSpeedPenalty < 0 && !fromLand) {
      speedMods.push({
        slug: 'armor-speed-penalty',
        label: 'Штраф скорости брони',
        labelRu: 'Штраф скорости брони',
        labelEn: 'Armor Speed Penalty',
        type: 'untyped',
        modifier: armorSpeedPenalty,
      });
    }
    if (equippedShield && equippedShield.sys.speedPenalty < 0 && !fromLand) {
      speedMods.push({
        slug: 'shield-speed-penalty',
        label: 'Штраф скорости щита',
        labelRu: 'Штраф скорости щита',
        labelEn: 'Shield Speed Penalty',
        type: 'untyped',
        modifier: equippedShield.sys.speedPenalty,
      });
    }
    // A Speed computed from the land Speed already contains the modifiers for all Speeds
    speedMods.push(
      ...applyModifierAdjustments(
        `${st}-speed`,
        fromLand
          ? (domainModifiers.get(`${st}-speed`) ?? [])
          : collectBySelector(domainModifiers, `${st}-speed`),
        synthetics.modifierAdjustments,
        finalRollOptions,
      ),
    );
    const delta = resolveStatisticModifiers(
      `${st}-speed`,
      SPEED_LABELS[st].ru,
      speedMods,
      finalRollOptions,
    ).totalModifier;
    speeds[st] = Math.max(5, baseVal + delta);
  }

  // 15. Senses (merged from ancestry + character + Sense Rule Elements + BattleForm)
  const senseMap = new Map<string, Pf2eSenseEntry>();
  for (const sEntry of [
    ...(ancestryItem?.senses ?? []),
    ...workingSys.senses,
    ...synthetics.senses.map((sr) => ({
      type: sr.selector,
      acuity: sr.acuity,
      range: sr.range,
    })),
    ...(synthetics.battleForm?.senses ?? []),
  ]) {
    senseMap.set(sEntry.type, sEntry);
  }
  const senses = Array.from(senseMap.values());

  // 16. Weapon Strikes (held weapons, attacks of `Strike` rules, the unarmed attack)
  const strikes: PreparedWeaponStrike[] = [];
  const isHandwraps = (it: ItemDocument): boolean =>
    itemTags(it).includes('handwraps-of-mighty-blows') || it.system.slug === 'handwraps-of-mighty-blows';
  const weaponItems = preparedItems.filter(
    (it) =>
      it.type === 'weapon' &&
      !isHandwraps(it) &&
      (it.system.equipped === true || it.system.carryType === 'held'),
  );
  // Handwraps lend their runes to every unarmed attack
  const handwraps = preparedItems.find(
    (it) =>
      it.type === 'weapon' &&
      isHandwraps(it) &&
      it.system.equipped === true &&
      it.system.invested === true,
  );
  const unarmedRunes = (handwraps?.system.runes as WeaponSystemData['runes'] | undefined) ?? null;
  const strikeOptions = new Set([
    ...finalRollOptions,
    'action:strike',
    'self:action:slug:strike',
  ]);
  const deity = preparedItems.find((it) => it.type === 'deity')?.system as
    { favoredWeapons?: string[] } | undefined;

  const prepareWeaponStrike = (
    wItem: ItemDocument,
    usingThrown: boolean,
    rule?: SyntheticStrikeEntry,
  ): PreparedWeaponStrike => {
    const isFist = wItem.id === UNARMED_STRIKE_ID;
    const aliases = isFist ? UNARMED_ALIASES : rule?.itemId ? [rule.itemId] : [];
    const baseItem = (wItem.system.baseItem as string | null | undefined) ?? null;
    const altered = alterItem({
      item: wItem,
      synthetics,
      rollOptions: strikeOptions,
      aliases,
      isStrike: true,
      extraItemOptions: [
        ...(isFist ? ['item:slug:basic-unarmed'] : []),
        ...(baseItem && deity?.favoredWeapons?.includes(baseItem) ? ['item:deity-favored'] : []),
      ],
    });
    const ws = altered.item.system as unknown as WeaponSystemData;
    const wd = (altered.item.system.derived as PreparedItemDerived).weapon!;
    const wSlug = ws.slug || slugifyPf2e(wItem.name);
    const mode = sys.weaponModes[wItem.id];

    // Parse interactive PF2e weapon traits (two-hand-dX, versatile-X, modular, thrown-X)
    let twoHandDie: string | null = null;
    const versatileTypes: DamageType[] = [];
    let isModular = false;
    let thrownRange: number | null = null;
    const VERS_MAP: Record<string, DamageType> = {
      b: 'bludgeoning',
      p: 'piercing',
      s: 'slashing',
      acid: 'acid',
      cold: 'cold',
      electricity: 'electricity',
      fire: 'fire',
      force: 'force',
      sonic: 'sonic',
      vitality: 'vitality',
      void: 'void',
      spirit: 'spirit',
    };
    for (const tr of wd.effectiveTraits) {
      const th = /^two-hand-(d\d+)$/i.exec(tr);
      if (th?.[1]) twoHandDie = th[1].toLowerCase();
      const vs = /^versatile-([a-z]+)$/i.exec(tr);
      if (vs?.[1] && VERS_MAP[vs[1].toLowerCase()]) {
        const dt = VERS_MAP[vs[1].toLowerCase()]!;
        if (!versatileTypes.includes(dt)) versatileTypes.push(dt);
      }
      if (tr === 'modular') isModular = true;
      const thr = /^thrown(?:-(\d+))?$/i.exec(tr);
      if (thr && !wd.isRanged) thrownRange = thr[1] ? Number(thr[1]) : 10;
    }

    const usingTwoHand = Boolean(twoHandDie && mode?.twoHand);
    const effectiveIsRanged = wd.isRanged || usingThrown;
    const hasDoubleBarrel =
      wd.effectiveTraits.includes('double-barrel') && wd.isRanged && !wd.isThrown;
    const usingDoubleBarrel = hasDoubleBarrel && mode?.doubleBarrel === true;
    const firesBoth = usingDoubleBarrel && !altered.dieUpgraded;
    const baseDie =
      usingTwoHand && twoHandDie ? (twoHandDie as typeof ws.damage.die) : ws.damage.die;
    const effectiveDie = firesBoth && baseDie ? stepDamageDie(baseDie, 1) : baseDie;
    const effectiveDamageType: DamageType =
      mode?.versatile && versatileTypes.includes(mode.versatile as DamageType)
        ? (mode.versatile as DamageType)
        : isModular &&
            mode?.modular &&
            ['bludgeoning', 'piercing', 'slashing'].includes(mode.modular)
          ? (mode.modular as DamageType)
          : ws.damage.damageType;

    const isBrutal = wd.effectiveTraits.includes('brutal');
    const attackAttr: AttributeSlug =
      rule?.ability ??
      (effectiveIsRanged
        ? isBrutal && abilities.str > abilities.dex
          ? 'str'
          : 'dex'
        : wd.isFinesse && abilities.dex > abilities.str
          ? 'dex'
          : 'str');

    const attackRank = Math.max(
      workingSys.proficiencies.attacks[ws.category],
      classItem?.attacks[ws.category] ?? 0,
    ) as ProficiencyRank;

    const ownTraits = firesBoth ? upgradeFatalTrait(wd.effectiveTraits) : wd.effectiveTraits;
    const traits = usingThrown
      ? ownTraits.map((tr) => (/^thrown-\d+$/.test(tr) ? 'thrown' : tr))
      : ownTraits;
    // Neither striking runes nor their substitute change a weapon without a die or with several dice
    const diceCount = !ws.damage.die
      ? ws.damage.dice
      : abp && rule?.attackModifierOverride === undefined
        ? ws.damage.dice === 1
          ? abp.weaponDice
          : ws.damage.dice
        : wd.effectiveDice;
    const ammoId = usingThrown ? null : weaponAmmoState(wItem, preparedItems)?.selected?.id;
    const ownRange = usingThrown ? thrownRange : ws.range;
    // The Impossible rune doubles the range increment the weapon has by itself
    const baseRange = Number((wItem.system as { range?: unknown }).range) || 0;
    const range =
      ownRange && baseRange > 0 && !usingThrown && wd.runes.activePropertyRunes.includes('impossible')
        ? baseRange * 2 + Math.abs(ownRange - baseRange)
        : ownRange;
    const itemRollOpts = new Set([
      ...strikeOptions,
      ...buildRollOptions({
        item: {
          ...altered.item,
          system: {
            ...ws,
            range,
            traits: { ...ws.traits, value: [...traits] },
            damage: {
              ...ws.damage,
              dice: diceCount,
              die: effectiveDie,
              damageType: effectiveDamageType,
            },
          },
        },
      }),
      ...aliases.map((id) => `item:id:${id}`),
      ...(isFist ? ['item:slug:basic-unarmed'] : []),
      ...(baseItem && deity?.favoredWeapons?.includes(baseItem) ? ['item:deity-favored'] : []),
      ...(thrownRange !== null && usingThrown ? ['item:thrown-melee'] : []),
      `item:proficiency:rank:${attackRank}`,
      ...traits,
      effectiveIsRanged ? 'ranged' : 'melee',
      ...(ammoId ? [`item:ammo:id:${ammoId}`] : []),
    ]);

    const domainInfo = {
      category: ws.category,
      group: ws.group,
      baseType: baseItem,
      tags: itemTags(altered.item),
      isRanged: effectiveIsRanged,
      proficiencyRank: attackRank,
      aliases,
    };
    const potencyBonus = abp ? abp.attackPotency : wd.runes.attackItemBonus;
    /** `@weapon` of rules about this attack. */
    const weaponData = {
      level: (ws as { level?: number }).level ?? 0,
      system: {
        level: { value: (ws as { level?: number }).level ?? 0 },
        damage: { dice: diceCount, die: effectiveDie, damageType: effectiveDamageType },
        runes: { ...ws.runes, striking: Math.max(0, STRIKING_RUNES.indexOf(ws.runes.striking)) },
        splashDamage: { value: ws.damage.splash },
      },
      flags: {
        system: { attackItemBonus: potencyBonus },
        pf2e: { attackItemBonus: potencyBonus },
      },
    };
    const modifiersOf = (domains: readonly string[]): Pf2eModifierInput[] =>
      resolveDeferredValues(
        domains.flatMap((domain) => domainModifiers.get(domain) ?? []),
        { weapon: weaponData },
      );

    const attackDomains = getWeaponAttackDomains(wItem.id, wSlug, attackAttr, domainInfo);
    const ownMods: Pf2eModifierInput[] = [
      {
        slug: `ability-${attackAttr}`,
        label: ATTRIBUTE_LABELS[attackAttr].ru,
        labelRu: ATTRIBUTE_LABELS[attackAttr].ru,
        labelEn: ATTRIBUTE_LABELS[attackAttr].en,
        type: 'ability',
        ability: attackAttr,
        modifier: abilities[attackAttr],
      },
      {
        slug: `proficiency-${ws.category}`,
        label: PROFICIENCY_RANK_LABELS[attackRank].ru,
        labelRu: PROFICIENCY_RANK_LABELS[attackRank].ru,
        labelEn: PROFICIENCY_RANK_LABELS[attackRank].en,
        type: 'proficiency',
        modifier: calculateProficiencyBonus(level, attackRank, { proficiencyWithoutLevel: pwl }),
      },
    ];

    if (potencyBonus > 0) {
      ownMods.push({
        slug: abp ? 'abp-attack-potency' : 'weapon-potency',
        label: abp ? 'Потенция атаки (ABP)' : `Руна потенции +${potencyBonus}`,
        labelRu: abp ? 'Потенция атаки (ABP)' : `Руна потенции +${potencyBonus}`,
        labelEn: abp ? 'Attack Potency (ABP)' : `+${potencyBonus} Weapon Potency`,
        type: 'item',
        modifier: potencyBonus,
      });
    }

    const inspectAttack = (mods: readonly Pf2eModifierInput[]): RollInspectionReport =>
      inspectStatistic(
        `${wSlug}-attack`,
        wItem.name,
        applyModifierAdjustments(
          'strike-attack-roll',
          mods,
          synthetics.modifierAdjustments,
          itemRollOpts,
          attackDomains,
        ),
        itemRollOpts,
        { selectorOptions: { extraDomains: attackDomains, attribute: attackAttr } },
      );
    const attackMods = modifiersOf(attackDomains);
    let atkReport = inspectAttack([...ownMods, ...attackMods]);
    const fixed = rule?.attackModifierOverride;
    if (rule && fixed !== undefined) {
      const fixedReport = inspectAttack([
        {
          slug: 'attack-modifier',
          label: wItem.name,
          type: 'untyped',
          modifier: fixed,
          stackable: true,
        },
        ...attackMods.filter(isSharedModifier),
      ]);
      if (!rule.ownIfHigher || atkReport.totalModifier <= fixedReport.totalModifier) {
        atkReport = fixedReport;
      }
    }

    // Damage: the attack by itself; what the target changes is added when it is rolled
    const usesStr = !effectiveIsRanged || wd.isThrown || wd.isPropulsive;
    const damageDomains = getWeaponDamageDomains(
      wItem.id,
      wSlug,
      usesStr ? 'str' : undefined,
      domainInfo,
    );
    const materials = [...new Set([...wd.runes.materials, ...altered.materials])];
    const damageSource: StrikeDamageSource = {
      itemId: wItem.id,
      isNpc: false,
      isRanged: effectiveIsRanged,
      traits,
      group: ws.group,
      base: {
        dice: effectiveDie ? diceCount : 0,
        die: effectiveDie,
        modifier: effectiveDie ? ws.damage.bonus : ws.damage.bonus || diceCount,
        damageType: effectiveDamageType,
        category: null,
      },
      persistent: ws.damage.persistent,
      secondary: [],
      splash: ws.damage.splash,
      ownDice: ws.damage.dice,
      strikingDice: Math.max(0, diceCount - ws.damage.dice),
      potency: potencyBonus,
      runes: wd.runes.activePropertyRunes,
      materials,
      attribute: usesStr
        ? {
            slug: 'str',
            label: ATTRIBUTE_LABELS.str.ru,
            labelRu: ATTRIBUTE_LABELS.str.ru,
            labelEn: ATTRIBUTE_LABELS.str.en,
            type: 'ability',
            ability: 'str',
            modifier:
              wd.isPropulsive && abilities.str > 0 ? Math.floor(abilities.str / 2) : abilities.str,
          }
        : null,
      bonuses: damageDomains.flatMap((domain) => domainModifiers.get(domain) ?? []),
      domains: damageDomains,
      options: [...itemRollOpts],
      weapon: weaponData,
      dieUpgraded: altered.dieUpgraded || firesBoth,
      ...(fixed === undefined ? {} : { closed: 'fixed' as const }),
    };

    return {
      itemId: wItem.id,
      slug: wSlug,
      name: wItem.name,
      img: rule ? (wItem.img ?? undefined) : wItem.id === UNARMED_STRIKE_ID ? FIST_ICON : undefined,
      category: ws.category,
      group: ws.group,
      traits,
      isRanged: effectiveIsRanged,
      range,
      reload: ws.reload,
      hands: usingTwoHand ? '2' : ws.hands,
      twoHandDie,
      usingTwoHand,
      versatileTypes,
      activeDamageType: effectiveDamageType,
      isModular,
      hasDoubleBarrel,
      usingDoubleBarrel,
      thrownRange,
      usingThrown,
      attackAttribute: attackAttr,
      proficiencyRank: attackRank,
      attackModifier: atkReport.totalModifier,
      map: traits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
      actionTraits: wd.runes.actionTraits,
      materials,
      damage: prepareStrikeDamage(damageSource, synthetics, itemRollOpts),
      inspector: atkReport,
    };
  };
  const addStrike = (wItem: ItemDocument, rule?: SyntheticStrikeEntry): void => {
    const strike = prepareWeaponStrike(wItem, false, rule);
    strikes.push(
      strike.thrownRange
        ? { ...strike, altUsages: [prepareWeaponStrike(wItem, true, rule)] }
        : strike,
    );
  };

  // Attacks given by rules; the last rule with a slug wins, and one of them may exclude the others
  const ruleStrikes = [
    ...new Map(
      synthetics.strikes
        .filter((s) => evaluatePredicate(s.predicate, finalRollOptions))
        .map((s) => [s.slug, s] as const),
    ).values(),
  ];
  const exclusive = ruleStrikes.find((s) => s.replaceAll);
  if (!exclusive) for (const wItem of weaponItems) addStrike(wItem);

  // Built-in PF2e Remaster Unarmed Fist strike (always available unless overridden by explicit fist weapon)
  const hasOwnFist =
    strikes.some((s) => s.slug === 'fist') ||
    ruleStrikes.some((s) => s.slug === 'fist' || s.replaceBasicUnarmed);
  if (!hasOwnFist && !exclusive) {
    addStrike(
      strikeWeapon(
        {
          slug: 'fist',
          label: 'Кулак',
          category: 'unarmed',
          group: 'brawling',
          ability: null,
          damage: { dice: 1, die: 'd4', damageType: 'bludgeoning' },
          range: null,
          traits: ['agile', 'finesse', 'nonlethal', 'unarmed'],
          ownIfHigher: true,
          baseType: 'fist',
          otherTags: [],
          handsHeld: 1,
          replaceAll: false,
          replaceBasicUnarmed: false,
          predicate: [],
          source: 'actor',
        },
        unarmedRunes,
        UNARMED_STRIKE_ID,
      ),
    );
  }
  for (const rule of exclusive ? [exclusive] : ruleStrikes) {
    addStrike(strikeWeapon(rule, unarmedRunes), rule);
  }

  // BattleForm overrides strikes when active (Wild Shape / Animal Form / Dragon Form!)
  if (synthetics.battleForm && synthetics.battleForm.strikes.length > 0) {
    const bfStrikes: PreparedWeaponStrike[] = synthetics.battleForm.strikes.map((bfs) => {
      const bfReport = inspectStatistic(
        `${bfs.slug}-attack`,
        bfs.label,
        [
          {
            slug: `battle-form-strike-${bfs.slug}`,
            label: synthetics.battleForm!.label,
            type: 'untyped',
            modifier: bfs.modifier,
            stackable: true,
          },
          ...collectBySelector(domainModifiers, 'strike-attack-roll').filter(
            (m) => m.type === 'status' || m.type === 'circumstance',
          ),
        ],
        finalRollOptions,
      );
      const isRanged = bfs.range !== null && bfs.range > 0;
      const itemId = `battle-form-${bfs.slug}`;
      const damageDomains = getWeaponDamageDomains(itemId, bfs.slug, isRanged ? undefined : 'str', {
        category: 'unarmed',
        group: 'brawling',
        baseType: null,
        tags: [],
        isRanged,
      });
      const options = [
        ...strikeOptions,
        'battle-form',
        'item:type:weapon',
        `item:id:${itemId}`,
        `item:slug:${bfs.slug}`,
        'item:category:unarmed',
        'item:group:brawling',
        `item:${isRanged ? 'ranged' : 'melee'}`,
        `item:damage:type:${bfs.damage.damageType}`,
        ...bfs.traits.flatMap((trait) => [trait, `item:trait:${trait}`]),
      ];
      const damageSource: StrikeDamageSource = {
        itemId,
        isNpc: false,
        isRanged,
        traits: bfs.traits,
        group: 'brawling',
        base: {
          dice: bfs.damage.die ? bfs.damage.dice : 0,
          die: bfs.damage.die,
          modifier: bfs.damage.modifier,
          damageType: bfs.damage.damageType,
          category: null,
        },
        persistent: null,
        secondary: [],
        splash: 0,
        ownDice: bfs.damage.dice,
        strikingDice: 0,
        potency: 0,
        runes: [],
        materials: [],
        attribute: null,
        bonuses: damageDomains.flatMap((domain) => domainModifiers.get(domain) ?? []),
        domains: damageDomains,
        options,
        weapon: {
          level: 0,
          system: {
            level: { value: 0 },
            damage: bfs.damage,
            runes: { potency: 0, striking: 0, property: [] },
            splashDamage: { value: 0 },
          },
          flags: { system: { attackItemBonus: 0 }, pf2e: { attackItemBonus: 0 } },
        },
        dieUpgraded: false,
        closed: 'battle-form',
      };
      return {
        itemId,
        slug: bfs.slug,
        name: bfs.label,
        category: 'unarmed',
        group: 'brawling',
        traits: bfs.traits,
        isRanged,
        range: bfs.range,
        attackAttribute: 'str',
        proficiencyRank: 1,
        attackModifier: bfReport.totalModifier,
        map: bfs.traits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
        damage: prepareStrikeDamage(damageSource, synthetics, options),
        inspector: bfReport,
      };
    });
    strikes.splice(0, strikes.length, ...bfStrikes);
  }

  // 16b. Spellcasting Entries (Spell Attack & Spell DC through Modifier/Inspector Engine)
  const spellcasting: SpellcastingStatistics[] = spellcastingItems.map(({ item, sys: scSys }) =>
    computeSpellcastingStatistics({
      entryId: item.id,
      name: item.name,
      tradition: scSys.tradition,
      preparedType: scSys.preparedType,
      attribute: scSys.attribute,
      attributeMod: abilities[scSys.attribute],
      proficiencyRank: scSys.proficiencyRank,
      actorLevel: level,
      proficiencyWithoutLevel: pwl,
      extraAttackModifiers: applyModifierAdjustments(
        'spell-attack-roll',
        collectBySelector(domainModifiers, 'spell-attack-roll', { attribute: scSys.attribute }),
        synthetics.modifierAdjustments,
        finalRollOptions,
      ),
      extraDcModifiers: applyModifierAdjustments(
        'spell-dc',
        collectBySelector(domainModifiers, 'spell-dc', { attribute: scSys.attribute }),
        synthetics.modifierAdjustments,
        finalRollOptions,
      ),
      extraCounteractModifiers: applyModifierAdjustments(
        'counteract',
        collectBySelector(domainModifiers, 'counteract', { attribute: scSys.attribute }),
        synthetics.modifierAdjustments,
        finalRollOptions,
      ),
      rollOptions: finalRollOptions,
    }),
  );

  // 17. Initiative (defaults to Perception, or any core/lore skill chosen by character)
  // Resolved in a single StatisticModifier combining the base statistic's modifiers + `initiative`-specific
  // modifiers so broad penalties (e.g. Frightened) are NEVER double-counted and circumstance bonuses stack cleanly!
  const initStat = workingSys.attributes.initiativeStatistic || 'perception';
  let baseInitReport: RollInspectionReport = perceptionReport;
  if (initStat !== 'perception') {
    const coreSkill = skills[initStat as SkillSlug];
    if (coreSkill) {
      baseInitReport = coreSkill.inspector;
    } else {
      const loreMatch = loreSkills.find((l) => l.slug === initStat);
      if (loreMatch) baseInitReport = loreMatch.inspector;
    }
  }
  const initSpecificMods = [
    ...(domainModifiers.get('initiative') ?? []),
    ...(equippedArmor?.sys.traits.value.includes('ponderous')
      ? [ponderousPenalty(meetsArmorStr ? 0 : armorCheckPenalty)]
      : []),
  ];
  const initCombinedMods: Pf2eModifierInput[] = [
    ...baseInitReport.appliedModifiers.map((m) => ({
      slug: m.slug,
      label: m.label,
      labelRu: m.labelRu,
      labelEn: m.labelEn,
      modifier: m.modifier,
      type: m.type,
      ability: m.ability,
      selector: m.selector,
      stackable: m.stackable,
      source: m.source,
    })),
    ...baseInitReport.suppressedModifiers.map((m) => ({
      slug: m.slug,
      label: m.label,
      labelRu: m.labelRu,
      labelEn: m.labelEn,
      modifier: m.modifier,
      type: m.type,
      ability: m.ability,
      selector: m.selector,
      predicate: m.predicate,
      enabled: m.enabled,
      stackable: m.stackable,
      source: m.source,
    })),
    ...initSpecificMods,
  ];
  const initiativeReport = inspectStatistic(
    'initiative',
    'Инициатива',
    initCombinedMods,
    finalRollOptions,
    { selectorOptions: { extraDomains: [initStat] } },
  );
  const initiativeModifier = initiativeReport.totalModifier;

  // Ensure every core attribute key is represented
  for (const attr of ATTRIBUTE_ABBREVIATIONS) {
    if (!Number.isFinite(abilities[attr])) abilities[attr] = 0;
  }

  const derived: CharacterDerivedData = {
    level,
    abilities,
    apexApplied: apexAttr,
    maxHp,
    currentHp,
    tempHp: effectiveTempHp,
    stamina: staminaDerived,
    ac: acReport,
    armorCategory,
    armorDexCap,
    armorCheckPenalty,
    armorSpeedPenalty,
    shield: shieldSummary,
    hardness: workingSys.attributes.hardness,
    dying: dyingLimits(synthetics.activeEffectLikes),
    negativeHealing: workingSys.attributes.hp.negativeHealing,
    perception: perceptionReport,
    classDC: classDcReport,
    saves,
    skills,
    loreSkills,
    speeds,
    senses,
    bulk: bulkSummary,
    strikes,
    spellcasting,
    initiative: initiativeReport,
    initiativeModifier,
    initiativeStatistic: initStat,
    initiativeBonuses: initSpecificMods,
    effectiveSize: finalEffectiveSize,
    traits: workingSys.traits.value,
    focusMax: workingSys.attributes.focusPoints.max,
    iwr: mergedIwr,
    auras: synthetics.auras,
    battleForm: synthetics.battleForm,
    tokenOverrides: synthetics.tokenOverrides,
    synthetics,
    rollOptions: Array.from(finalRollOptions).sort(),
    domainModifiers,
  };

  // What rules change stays in `derived`: this system data may be edited and saved again
  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sys,
      attributes: {
        ...sys.attributes,
        hp: { ...sys.attributes.hp, value: currentHp, max: maxHp },
        ...(staminaDerived ? { sp: { value: staminaDerived.value, max: staminaDerived.max } } : {}),
      },
      derived,
    },
  };
}
