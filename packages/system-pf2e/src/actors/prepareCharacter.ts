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
import type { IwrProfile } from '../combat/iwr.js';
import { collectConditionModifiers } from '../conditions/index.js';
import {
  calculateInventoryBulk,
  type BulkInventoryItem,
  type InventoryBulkSummary,
  type WeaponPropertyRuneDamage,
} from '../inventory/index.js';
import {
  applyDotPathChange,
  applyModifierAdjustments,
  mergeIwrWithSynthetics,
  processRuleElements,
  stepDamageDie,
  type BattleFormState,
  type Pf2eAuraDefinition,
  type RuleElementSourceBatch,
  type RuleElementSynthetics,
  type TokenOverridesState,
} from '../rules/elements/index.js';
import {
  buildRollOptions,
  collectBySelector,
  evaluatePredicate,
  getWeaponAttackDomains,
  inspectStatistic,
  resolveStatisticModifiers,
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
import { preparePf2eItem, type PreparedItemDerived } from './prepareItem.js';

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

export interface PreparedStrikeDamage {
  readonly dice: number;
  readonly die: string;
  readonly flatBonus: number;
  readonly damageType: DamageType;
  readonly formula: string;
  readonly extraDamage: readonly WeaponPropertyRuneDamage[];
}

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
  readonly thrownRange?: number | null;
  readonly usingThrown?: boolean;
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
  readonly effectiveSize: CreatureSize;
  readonly iwr: IwrProfile;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly battleForm: BattleFormState | null;
  readonly tokenOverrides: TokenOverridesState;
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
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

const PHYSICAL_ITEM_TYPES = new Set([
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'backpack',
  'treasure',
]);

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
    } else if (item.type === 'shield' && isys.equipped === true && derived) {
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
  const prelimOptions = buildRollOptions({
    self: {
      type: 'character',
      level,
      size: effectiveSize,
      traits: sys.traits.value,
      conditions: activeConditions,
      armorCategory: equippedArmor?.sys.category ?? 'unarmored',
      shieldRaised: Boolean(equippedShield?.sys.raised && !equippedShield.derived.shield?.isBroken),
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

  // 4. Collect Rule Element batches from Actor + all active items and run all 38 Rule Elements!
  const ruleBatches: RuleElementSourceBatch[] = [];
  if (Array.isArray(sys.rules) && sys.rules.length > 0) {
    ruleBatches.push({ source: `actor:${actor.name}`, itemLevel: level, rules: sys.rules });
  }
  for (const item of preparedItems) {
    const isys = item.system as Record<string, unknown>;
    const isPhysical = PHYSICAL_ITEM_TYPES.has(item.type);
    const itemActive =
      !isPhysical ||
      (isys.carryType !== 'dropped' &&
        (isys.equipped === true || isys.invested === true || item.type === 'backpack'));
    if (!itemActive) continue;
    if (item.type === 'effect' && isys.expired === true) continue;
    if (item.type === 'condition' && isys.active === false) continue;

    if (Array.isArray(isys.rules) && isys.rules.length > 0) {
      const pf2eFlags = item.flags?.pf2e as
        { rulesSelections?: Record<string, string | number> } | undefined;
      ruleBatches.push({
        source: `item:${item.name}`,
        itemLevel: typeof isys.level === 'number' ? isys.level : level,
        rules: isys.rules as Record<string, unknown>[],
        selections: pf2eFlags?.rulesSelections,
      });
    }
  }

  // Register condition & armor property rune modifiers
  const { drainedValue } = registerConditionModifiers(activeConditions, domainModifiers);
  if (equippedArmor?.derived.armor) {
    for (const runeMod of equippedArmor.derived.armor.runes.extraModifiers) {
      addToDomainMap(domainModifiers, runeMod);
    }
  }

  // 5. Build RollOptions & process all 38 PF2e Rule Elements
  const preRuleOptions = buildRollOptions({
    self: {
      type: 'character',
      level,
      size: effectiveSize,
      traits: sys.traits.value,
      conditions: activeConditions,
      armorCategory: equippedArmor?.sys.category ?? 'unarmored',
      shieldRaised: Boolean(equippedShield?.sys.raised && !equippedShield.derived.shield?.isBroken),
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
    batches: ruleBatches,
  });

  // Merge Rule Element modifiers & RollOptions
  const finalRollOptions = new Set<string>(preRuleOptions);
  for (const opt of synthetics.rollOptions) finalRollOptions.add(opt);
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addToDomainMap(domainModifiers, { ...mod, selector: domain });
  }

  // Apply ActiveEffectLike dot-path updates onto a working copy of sys
  const workingSys = structuredClone(sys);
  for (const ael of synthetics.activeEffectLikes) {
    applyDotPathChange(
      workingSys as unknown as Record<string, unknown>,
      ael.path,
      ael.mode,
      ael.value,
    );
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

  const shieldDerived = equippedShield?.derived.shield;
  const shieldSummary: PreparedShieldSummary | null =
    equippedShield && shieldDerived
      ? {
          itemId: equippedShield.item.id,
          name: equippedShield.item.name,
          acBonus: equippedShield.sys.acBonus,
          hardness: shieldDerived.effectiveHardness,
          hp: equippedShield.sys.hp.value,
          maxHp: shieldDerived.effectiveMaxHp,
          brokenThreshold: shieldDerived.effectiveBrokenThreshold,
          raised: equippedShield.sys.raised && !shieldDerived.isBroken,
          broken: shieldDerived.isBroken,
          destroyed: shieldDerived.isDestroyed,
        }
      : null;

  // 7. Armor Class (AC)
  const defenseRank = Math.max(
    sys.proficiencies.defenses[armorCategory],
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
      sys.proficiencies.saves[save],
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
    sys.proficiencies.perception,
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
    sys.proficiencies.classDC,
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
    ...collectBySelector(domainModifiers, 'class-dc'),
  ];
  const classDcReport = inspectStatistic('class-dc', 'КС класса', classDcMods, finalRollOptions, {
    baseValue: 10,
  });

  // 11. All 16 Core Skills
  const skills = {} as Record<SkillSlug, PreparedSkillStatistic>;
  for (const slug of SKILL_SLUGS) {
    const def = SKILL_DEFINITIONS[slug];
    const rank = sys.proficiencies.skills[slug];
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
  const synthTempHp = synthetics.tempHp.reduce((best, t) => Math.max(best, t.value), 0);
  const effectiveTempHp = Math.max(workingSys.attributes.hp.temp, synthTempHp);

  // 14. Speeds (Land / Fly / Swim / Climb / Burrow — merged with BaseSpeed & BattleForm)
  const baseLand = ancestryItem?.speed ?? workingSys.attributes.speed.land;
  const baseSpeeds: Record<SpeedType, number> = {
    land: Math.max(baseLand, synthetics.baseSpeeds.land ?? 0),
    fly: Math.max(workingSys.attributes.speed.fly, synthetics.baseSpeeds.fly ?? 0),
    swim: Math.max(workingSys.attributes.speed.swim, synthetics.baseSpeeds.swim ?? 0),
    climb: Math.max(workingSys.attributes.speed.climb, synthetics.baseSpeeds.climb ?? 0),
    burrow: Math.max(workingSys.attributes.speed.burrow, synthetics.baseSpeeds.burrow ?? 0),
  };
  if (synthetics.battleForm) {
    for (const st of SPEED_TYPES) {
      const bfSp = synthetics.battleForm.speeds[st];
      if (typeof bfSp === 'number') baseSpeeds[st] = bfSp;
    }
  }
  const speeds = {} as Record<SpeedType, number>;
  for (const st of SPEED_TYPES) {
    const baseVal = baseSpeeds[st];
    if (baseVal <= 0) {
      speeds[st] = 0;
      continue;
    }
    const speedMods: Pf2eModifierInput[] = [];
    if (armorSpeedPenalty < 0) {
      speedMods.push({
        slug: 'armor-speed-penalty',
        label: 'Штраф скорости брони',
        labelRu: 'Штраф скорости брони',
        labelEn: 'Armor Speed Penalty',
        type: 'untyped',
        modifier: armorSpeedPenalty,
      });
    }
    if (equippedShield && equippedShield.sys.speedPenalty < 0) {
      speedMods.push({
        slug: 'shield-speed-penalty',
        label: 'Штраф скорости щита',
        labelRu: 'Штраф скорости щита',
        labelEn: 'Shield Speed Penalty',
        type: 'untyped',
        modifier: equippedShield.sys.speedPenalty,
      });
    }
    speedMods.push(...collectBySelector(domainModifiers, `${st}-speed`));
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

  // 16. Weapon Strikes (equipped/held weapons + default Unarmed Fist)
  const strikes: PreparedWeaponStrike[] = [];
  const weaponItems = preparedItems.filter(
    (it) => it.type === 'weapon' && (it.system.equipped === true || it.system.carryType === 'held'),
  );

  for (const wItem of weaponItems) {
    const ws = wItem.system as unknown as WeaponSystemData;
    const wd = (wItem.system.derived as PreparedItemDerived).weapon!;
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
      if (thr) thrownRange = thr[1] ? Number(thr[1]) : (ws.range ?? 10);
    }

    const usingTwoHand = Boolean(twoHandDie && mode?.twoHand);
    const usingThrown = Boolean(thrownRange !== null && mode?.thrown);
    const effectiveIsRanged = wd.isRanged || usingThrown;
    const effectiveDie = usingTwoHand && twoHandDie ? twoHandDie : ws.damage.die;
    const effectiveDamageType: DamageType =
      mode?.versatile && versatileTypes.includes(mode.versatile as DamageType)
        ? (mode.versatile as DamageType)
        : isModular &&
            mode?.modular &&
            ['bludgeoning', 'piercing', 'slashing'].includes(mode.modular)
          ? (mode.modular as DamageType)
          : ws.damage.damageType;

    const attackAttr: AttributeSlug = effectiveIsRanged
      ? 'dex'
      : wd.isFinesse
        ? abilities.dex > abilities.str
          ? 'dex'
          : 'str'
        : 'str';

    const attackRank = Math.max(
      sys.proficiencies.attacks[ws.category],
      classItem?.attacks[ws.category] ?? 0,
    ) as ProficiencyRank;

    const itemRollOpts = buildRollOptions({
      self: {
        type: 'character',
        level,
        size: effectiveSize,
        traits: sys.traits.value,
        conditions: activeConditions,
        armorCategory,
        shieldRaised: Boolean(shieldSummary?.raised),
        encumbered: bulkSummary.isEncumbered,
      },
      item: wItem,
      toggles: { ...sys.rollOptionToggles, ...options.toggles },
      extra: options.extraRollOptions,
    });

    const attackDomains = getWeaponAttackDomains(wItem.id, wSlug, attackAttr);
    const atkMods: Pf2eModifierInput[] = [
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

    const potencyBonus = abp ? abp.attackPotency : wd.runes.attackItemBonus;
    if (potencyBonus > 0) {
      atkMods.push({
        slug: abp ? 'abp-attack-potency' : 'weapon-potency',
        label: abp ? 'Потенция атаки (ABP)' : `Руна потенции +${potencyBonus}`,
        labelRu: abp ? 'Потенция атаки (ABP)' : `Руна потенции +${potencyBonus}`,
        labelEn: abp ? 'Attack Potency (ABP)' : `+${potencyBonus} Weapon Potency`,
        type: 'item',
        modifier: potencyBonus,
      });
    }

    for (const domain of attackDomains) {
      const list = domainModifiers.get(domain);
      if (list) atkMods.push(...list);
    }

    const atkReport = inspectStatistic(`${wSlug}-attack`, wItem.name, atkMods, itemRollOpts, {
      selectorOptions: { extraDomains: [`${wItem.id}-attack`], attribute: attackAttr },
    });

    // Damage calculation
    const diceCount = abp ? Math.max(ws.damage.dice, abp.weaponDice) : wd.effectiveDice;
    let strDamageBonus = 0;
    if (!effectiveIsRanged) {
      strDamageBonus = abilities.str;
    } else if (wd.isPropulsive) {
      strDamageBonus = abilities.str >= 0 ? Math.floor(abilities.str / 2) : abilities.str;
    } else if (wd.isThrown || usingThrown) {
      strDamageBonus = abilities.str;
    }
    const flatDmg = strDamageBonus + ws.damage.bonus;
    const dmgFormula =
      flatDmg === 0
        ? `${diceCount}${effectiveDie}`
        : flatDmg > 0
          ? `${diceCount}${effectiveDie} + ${flatDmg}`
          : `${diceCount}${effectiveDie} - ${Math.abs(flatDmg)}`;

    strikes.push({
      itemId: wItem.id,
      slug: wSlug,
      name: wItem.name,
      category: ws.category,
      group: ws.group,
      traits: wd.effectiveTraits,
      isRanged: effectiveIsRanged,
      range: usingThrown ? thrownRange : ws.range,
      reload: ws.reload,
      hands: usingTwoHand ? '2' : ws.hands,
      twoHandDie,
      usingTwoHand,
      versatileTypes,
      activeDamageType: effectiveDamageType,
      isModular,
      thrownRange,
      usingThrown,
      attackAttribute: attackAttr,
      proficiencyRank: attackRank,
      attackModifier: atkReport.totalModifier,
      map: wd.mapPenalties,
      damage: {
        dice: diceCount,
        die: effectiveDie,
        flatBonus: flatDmg,
        damageType: effectiveDamageType,
        formula: dmgFormula,
        extraDamage: wd.runes.extraDamage,
      },
      inspector: atkReport,
    });
  }

  // Built-in PF2e Remaster Unarmed Fist strike (always available unless overridden by explicit fist weapon)
  if (!strikes.some((s) => s.slug === 'fist')) {
    const fistAttr: AttributeSlug = abilities.dex > abilities.str ? 'dex' : 'str';
    const unarmedRank = Math.max(
      sys.proficiencies.attacks.unarmed,
      classItem?.attacks.unarmed ?? 0,
    ) as ProficiencyRank;
    const fistRollOpts = buildRollOptions({
      self: {
        type: 'character',
        level,
        size: effectiveSize,
        traits: sys.traits.value,
        conditions: activeConditions,
        armorCategory,
        shieldRaised: Boolean(shieldSummary?.raised),
        encumbered: bulkSummary.isEncumbered,
      },
      item: {
        id: 'unarmed-fist',
        slug: 'fist',
        type: 'weapon',
        category: 'unarmed',
        group: 'brawling',
        traits: ['agile', 'finesse', 'nonlethal', 'unarmed'],
        isMelee: true,
      },
      toggles: { ...sys.rollOptionToggles, ...options.toggles },
      extra: options.extraRollOptions,
    });
    const fistMods: Pf2eModifierInput[] = [
      {
        slug: `ability-${fistAttr}`,
        label: ATTRIBUTE_LABELS[fistAttr].ru,
        labelRu: ATTRIBUTE_LABELS[fistAttr].ru,
        labelEn: ATTRIBUTE_LABELS[fistAttr].en,
        type: 'ability',
        ability: fistAttr,
        modifier: abilities[fistAttr],
      },
      {
        slug: 'proficiency-unarmed',
        label: PROFICIENCY_RANK_LABELS[unarmedRank].ru,
        labelRu: PROFICIENCY_RANK_LABELS[unarmedRank].ru,
        labelEn: PROFICIENCY_RANK_LABELS[unarmedRank].en,
        type: 'proficiency',
        modifier: calculateProficiencyBonus(level, unarmedRank, { proficiencyWithoutLevel: pwl }),
      },
    ];
    if (abp && abp.attackPotency > 0) {
      fistMods.push({
        slug: 'abp-attack-potency',
        label: 'Потенция атаки (ABP)',
        labelRu: 'Потенция атаки (ABP)',
        labelEn: 'Attack Potency (ABP)',
        type: 'item',
        modifier: abp.attackPotency,
      });
    }
    for (const domain of getWeaponAttackDomains('unarmed-fist', 'fist', fistAttr)) {
      const list = domainModifiers.get(domain);
      if (list) fistMods.push(...list);
    }
    const fistReport = inspectStatistic('fist-attack', 'Кулак', fistMods, fistRollOpts, {
      selectorOptions: { extraDomains: ['unarmed-fist-attack'], attribute: fistAttr },
    });
    const fistDice = abp ? abp.weaponDice : 1;
    const fistFlat = abilities.str;
    const fistDmgFormula =
      fistFlat === 0
        ? `${fistDice}d4`
        : fistFlat > 0
          ? `${fistDice}d4 + ${fistFlat}`
          : `${fistDice}d4 - ${Math.abs(fistFlat)}`;

    strikes.push({
      itemId: 'unarmed-fist',
      slug: 'fist',
      name: 'Кулак',
      category: 'unarmed',
      group: 'brawling',
      traits: ['agile', 'finesse', 'nonlethal', 'unarmed'],
      isRanged: false,
      range: null,
      attackAttribute: fistAttr,
      proficiencyRank: unarmedRank,
      attackModifier: fistReport.totalModifier,
      map: [0, -4, -8],
      damage: {
        dice: fistDice,
        die: 'd4',
        flatBonus: fistFlat,
        damageType: 'bludgeoning',
        formula: fistDmgFormula,
        extraDamage: [],
      },
      inspector: fistReport,
    });
  }

  // Synthetic Strikes from `Strike` Rule Elements (e.g. Jaws, Claws, Elemental Blast)
  for (const synStrike of synthetics.strikes) {
    if (
      synStrike.predicate.length > 0 &&
      !evaluatePredicate(synStrike.predicate, finalRollOptions)
    ) {
      continue;
    }
    const sAttr: AttributeSlug =
      synStrike.ability ??
      (synStrike.traits.includes('finesse') && abilities.dex > abilities.str ? 'dex' : 'str');
    const sRank = Math.max(
      sys.proficiencies.attacks[synStrike.category],
      classItem?.attacks[synStrike.category] ?? 0,
    ) as ProficiencyRank;
    const sMods: Pf2eModifierInput[] =
      synStrike.attackModifierOverride !== undefined
        ? [
            {
              slug: `synthetic-strike-${synStrike.slug}`,
              label: synStrike.label,
              type: 'untyped',
              modifier: synStrike.attackModifierOverride,
              stackable: true,
            },
          ]
        : [
            {
              slug: `ability-${sAttr}`,
              label: ATTRIBUTE_LABELS[sAttr].ru,
              type: 'ability',
              ability: sAttr,
              modifier: abilities[sAttr],
            },
            {
              slug: `proficiency-${synStrike.category}`,
              label: PROFICIENCY_RANK_LABELS[sRank].ru,
              type: 'proficiency',
              modifier: calculateProficiencyBonus(level, sRank, { proficiencyWithoutLevel: pwl }),
            },
          ];
    for (const domain of getWeaponAttackDomains(`syn-${synStrike.slug}`, synStrike.slug, sAttr)) {
      const list = domainModifiers.get(domain);
      if (list) sMods.push(...list);
    }
    const sReport = inspectStatistic(
      `${synStrike.slug}-attack`,
      synStrike.label,
      sMods,
      finalRollOptions,
    );
    const flatDmg = synStrike.damage.modifier ?? abilities.str;
    const dmgFormula =
      flatDmg === 0
        ? `${synStrike.damage.dice}${synStrike.damage.die}`
        : flatDmg > 0
          ? `${synStrike.damage.dice}${synStrike.damage.die} + ${flatDmg}`
          : `${synStrike.damage.dice}${synStrike.damage.die} - ${Math.abs(flatDmg)}`;
    strikes.push({
      itemId: `rule-strike-${synStrike.slug}`,
      slug: synStrike.slug,
      name: synStrike.label,
      category: synStrike.category,
      group: synStrike.group,
      traits: synStrike.traits,
      isRanged: synStrike.range !== null && synStrike.range > 0,
      range: synStrike.range,
      attackAttribute: sAttr,
      proficiencyRank: sRank,
      attackModifier: sReport.totalModifier,
      map: synStrike.traits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
      damage: {
        dice: synStrike.damage.dice,
        die: synStrike.damage.die,
        flatBonus: flatDmg,
        damageType: synStrike.damage.damageType,
        formula: dmgFormula,
        extraDamage: [],
      },
      inspector: sReport,
    });
  }

  // Apply `AdjustStrike` Rule Elements (add/remove traits, upgrade damage die)
  if (synthetics.strikeAdjustments.length > 0) {
    for (let i = 0; i < strikes.length; i++) {
      const st = strikes[i]!;
      const stOpts = new Set(finalRollOptions);
      stOpts.add(`item:slug:${st.slug}`);
      stOpts.add(`item:category:${st.category}`);
      for (const t of st.traits) stOpts.add(`item:trait:${t}`);
      let nextTraits = [...st.traits];
      let nextDie = st.damage.die as 'd4' | 'd6' | 'd8' | 'd10' | 'd12';
      for (const adj of synthetics.strikeAdjustments) {
        if (adj.predicate.length > 0 && !evaluatePredicate(adj.predicate, stOpts)) continue;
        if (adj.definition.length > 0 && !evaluatePredicate(adj.definition, stOpts)) continue;
        if (
          (adj.property === 'traits' || adj.property === 'weapon-traits') &&
          typeof adj.value === 'string'
        ) {
          const tv = adj.value.toLowerCase();
          if (adj.mode === 'add' && !nextTraits.includes(tv)) nextTraits.push(tv);
          else if (adj.mode === 'remove') nextTraits = nextTraits.filter((t) => t !== tv);
        } else if (adj.property === 'damage-die' && adj.mode === 'upgrade') {
          nextDie = stepDamageDie(nextDie, 1);
        }
      }
      if (nextTraits.length !== st.traits.length || nextDie !== st.damage.die) {
        const flat = st.damage.flatBonus;
        const nextFormula =
          flat === 0
            ? `${st.damage.dice}${nextDie}`
            : flat > 0
              ? `${st.damage.dice}${nextDie} + ${flat}`
              : `${st.damage.dice}${nextDie} - ${Math.abs(flat)}`;
        strikes[i] = {
          ...st,
          traits: nextTraits,
          map: nextTraits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
          damage: { ...st.damage, die: nextDie, formula: nextFormula },
        };
      }
    }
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
      const flat = bfs.damage.modifier;
      const formula =
        flat === 0
          ? `${bfs.damage.dice}${bfs.damage.die}`
          : flat > 0
            ? `${bfs.damage.dice}${bfs.damage.die} + ${flat}`
            : `${bfs.damage.dice}${bfs.damage.die} - ${Math.abs(flat)}`;
      return {
        itemId: `battle-form-${bfs.slug}`,
        slug: bfs.slug,
        name: bfs.label,
        category: 'unarmed',
        group: 'brawling',
        traits: bfs.traits,
        isRanged: bfs.range !== null && bfs.range > 0,
        range: bfs.range,
        attackAttribute: 'str',
        proficiencyRank: 1,
        attackModifier: bfReport.totalModifier,
        map: bfs.traits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
        damage: {
          dice: bfs.damage.dice,
          die: bfs.damage.die,
          flatBonus: flat,
          damageType: bfs.damage.damageType,
          formula,
          extraDamage: [],
        },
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
        collectBySelector(domainModifiers, 'spell-attack-roll'),
        synthetics.modifierAdjustments,
        finalRollOptions,
      ),
      extraDcModifiers: applyModifierAdjustments(
        'spell-dc',
        collectBySelector(domainModifiers, 'spell-dc'),
        synthetics.modifierAdjustments,
        finalRollOptions,
      ),
      rollOptions: finalRollOptions,
    }),
  );

  // 17. Initiative (defaults to Perception, or any core/lore skill chosen by character)
  // Resolved in a single StatisticModifier combining the base statistic's modifiers + `initiative`-specific
  // modifiers so broad penalties (e.g. Frightened) are NEVER double-counted and circumstance bonuses stack cleanly!
  const initStat = sys.attributes.initiativeStatistic || 'perception';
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
  const initSpecificMods = domainModifiers.get('initiative') ?? [];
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
    effectiveSize: finalEffectiveSize,
    iwr: mergedIwr,
    auras: synthetics.auras,
    battleForm: synthetics.battleForm,
    tokenOverrides: synthetics.tokenOverrides,
    synthetics,
    rollOptions: Array.from(finalRollOptions).sort(),
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...workingSys,
      attributes: {
        ...workingSys.attributes,
        hp: {
          ...workingSys.attributes.hp,
          value: currentHp,
          max: maxHp,
          temp: effectiveTempHp,
        },
        ...(staminaDerived ? { sp: { value: staminaDerived.value, max: staminaDerived.max } } : {}),
      },
      derived,
    },
  };
}
