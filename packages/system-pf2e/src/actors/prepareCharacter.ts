import type { EncounterView } from '@delve/sdk';
import type { ActorDocument, ItemDocument, StrikeUsage } from '@delve/shared';
import {
  ATTRIBUTE_LABELS,
  PROFICIENCY_RANK_LABELS,
  SAVE_ATTRIBUTE_MAP,
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  SPEED_LABELS,
  languageSlug,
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
  PHYSICAL_ITEM_TYPES,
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
  attachedWeapons,
  bulkItemOf,
  calculateInventoryBulk,
  handsHeld,
  handsOptions,
  handsState,
  isWielded,
  STRIKING_RUNES,
  weaponAmmoState,
  type HandsState,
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
  type StatisticModifierResult,
} from '../rules/modifiers/index.js';
import {
  computeSpellcastingStatistics,
  countFocusSpells,
  type SpellcastingStatistics,
} from '../magic/index.js';
import {
  CharacterSystemSchema,
  type AncestrySystemData,
  type ArmorSystemData,
  type CharacterSystemData,
  type ClassSystemData,
  type LoreSystemData,
  type Pf2eCustomModifierData,
  type Pf2eSenseEntry,
  type ShieldSystemData,
  type SpellcastingEntrySystemData,
  type WeaponSystemData,
} from '../schemas/index.js';
import { carriedQuantity } from '../crafting/resources.js';
import { calculateStaminaPools } from '../variants/index.js';
import { calculateAbpBonuses } from './dcMath.js';
import {
  CharacterBuild,
  keyOptionsOf,
  suppressedItems,
  type CharacterLanguages,
  type CharacterRanks,
  type ClassDcSource,
  type LiveRanks,
  type MartialProficiency,
  type RuleLore,
} from './characterBuild.js';
import { buildAttributes, type AttributeBuild } from './attributeBuild.js';
import { heldShield, shieldState } from './defenses.js';
import { preparePf2eItem, type PreparedItemDerived } from './prepareItem.js';
import type { DyingLimits } from '../combat/dying.js';
import {
  applyActiveEffectLikes,
  addMemoryConditions,
  areItemRulesActive,
  carryLimits,
  collectRuleBatches,
  conditionValues,
  effectOptions,
  trackedOptions,
  dyingLimits,
} from './ruleBatches.js';
import {
  UNARMED_ALIASES,
  alterItem,
  selectBaseSpeed,
  strikeWeapon,
  upgradeFatalTrait,
} from './strikeRules.js';

import {
  gripOf,
  isThrownUsage,
  meleeUsageOf,
  modularOptions,
  shieldWeapon,
  versatileTypeOf,
  weaponModeKey,
  type ModularOption,
} from './weaponUsages.js';

export interface Pf2ePrepareOptions {
  /** Variant rule: Proficiency Without Level. */
  readonly proficiencyWithoutLevel?: boolean;
  /** Variant rule: Automatic Bonus Progression. */
  readonly automaticBonusProgression?: boolean;
  /** Variant rule: Stamina (SP + HP split + Resolve Points). */
  readonly stamina?: boolean;
  /** Variant rule: Dual Class (merges 2 embedded `class` items). */
  readonly dualClass?: boolean;
  /** Variant rule: Gradual Attribute Boosts. */
  readonly gradualAbilityBoosts?: boolean;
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
  /** Item of a lore. */
  readonly itemId?: string;
  /** Rank that comes from the build, not from the increases of the player: it cannot be lower. */
  readonly autoRank?: ProficiencyRank;
  readonly inspector: RollInspectionReport;
}

/** The DC of a class, or of an archetype. */
export interface PreparedClassDc extends ClassDcSource {
  readonly report: RollInspectionReport;
}

/** Attacks with a hand itself: they need it empty (`graspingAppendage`). */
const isGrasping = (baseItem: unknown): boolean => baseItem === 'fist' || baseItem === 'claw';

const sortName = (name: string): string => name.toLocaleLowerCase().replace(/[-0-9\s]/g, '');

/** Usable attacks, then what is in the hands, the fist of everybody last, the rest by name. */
const byReadiness =
  (held: ReadonlySet<string>) =>
  (a: CharacterAttack, b: CharacterAttack): number =>
    Number(b.ready) - Number(a.ready) ||
    Number(held.has(b.itemId)) - Number(held.has(a.itemId)) ||
    Number(a.itemId === UNARMED_STRIKE_ID) - Number(b.itemId === UNARMED_STRIKE_ID) ||
    sortName(a.name).localeCompare(sortName(b.name), 'ru');

const FIST_ICON = 'systems/pf2e/icons/features/classes/powerful-fist.webp';

export interface PreparedWeaponStrike {
  readonly itemId: string;
  readonly slug: string;
  readonly name: string;
  /** Kept off the lists by the settings of the sheet; rolls and rules still find it. */
  readonly hidden?: boolean;
  readonly category: string;
  readonly group: string | null;
  readonly traits: readonly string[];
  readonly isRanged: boolean;
  readonly range: number | null;
  readonly reload?: string;
  readonly hands?: string;
  readonly twoHandDie?: string | null;
  readonly usingTwoHand?: boolean;
  /** The own damage type of the weapon and those of its versatile traits; empty without a choice. */
  readonly versatileTypes?: readonly DamageType[];
  readonly activeDamageType?: DamageType;
  /** Forms of a modular weapon. */
  readonly modularOptions?: readonly ModularOption[];
  /** Both barrels can be fired at once (`double-barrel`). */
  readonly hasDoubleBarrel?: boolean;
  readonly usingDoubleBarrel?: boolean;
  /** Icon of an attack that is not an item. */
  readonly img?: string;
  /** Traits of the action besides those of the weapon: Holy, Unholy. */
  readonly actionTraits?: readonly string[];
  /** Materials the attack counts as. */
  readonly materials?: readonly string[];
  /** Another usage of the weapon; it has the same `itemId` as the ordinary attack. */
  readonly usage?: StrikeUsage;
  /** Other ways to attack with the same weapon (`altUsages` of `foundryvtt/pf2e`). */
  readonly altUsages?: readonly PreparedWeaponStrike[];
  readonly attackAttribute: AttributeSlug;
  readonly proficiencyRank: ProficiencyRank;
  readonly attackModifier: number;
  readonly map: readonly [number, number, number];
  readonly damage: PreparedStrikeDamage;
  readonly inspector: RollInspectionReport;
}

/** An attack of the list on the sheet, usable now or not (`system.actions` of a character). */
export interface CharacterAttack {
  readonly itemId: string;
  readonly name: string;
  readonly ready: boolean;
  /** A claw or a bite that needs an empty hand has one. */
  readonly handsAvailable: boolean;
  /** The settings of the sheet keep it off the list. */
  readonly hidden: boolean;
  readonly stowed: boolean;
  /** `null` while the weapon cannot be used. */
  readonly strike: PreparedWeaponStrike | null;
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
  /** Where the attributes come from: boosts, flaws and the apex item. */
  readonly attributes: AttributeBuild;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly tempHp: number;
  /** What the maximum hit points are made of. */
  readonly hitPoints: RollInspectionReport;
  readonly stamina: {
    readonly value: number;
    readonly max: number;
    readonly resolve: number;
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
  /** Ranks with everything that the class and the rules give. */
  readonly ranks: CharacterRanks;
  /** Spellcasting without an attribute: what the class and archetypes give. */
  readonly baseSpellcasting: { readonly rank: ProficiencyRank; readonly bonus: number };
  /** Proficiencies with weapons and armor, those of rules and of the player included. */
  readonly martial: {
    readonly attacks: readonly MartialProficiency[];
    readonly defenses: readonly MartialProficiency[];
  };
  /** The DC of the class. */
  readonly classDC: RollInspectionReport;
  /** DCs of all classes and archetypes, the own one first. */
  readonly classDCs: readonly PreparedClassDc[];
  readonly keyAttribute: AttributeSlug;
  /** Attributes the class offers as the key one. */
  readonly keyOptions: readonly AttributeSlug[];
  readonly languages: CharacterLanguages;
  /** Features that another one has replaced (`suppressedFeatures`). */
  readonly suppressed: readonly string[];
  readonly saves: Record<SaveType, RollInspectionReport>;
  readonly skills: Record<SkillSlug, PreparedSkillStatistic>;
  readonly loreSkills: readonly PreparedSkillStatistic[];
  readonly speeds: Record<SpeedType, number>;
  /** What the Speeds are made of; only those the character has. */
  readonly speedReports: Partial<Record<SpeedType, StatisticModifierResult>>;
  readonly senses: readonly Pf2eSenseEntry[];
  readonly bulk: InventoryBulkSummary;
  readonly hands: HandsState;
  /** All attacks in the order of the sheet, also those that cannot be used now. */
  readonly attacks: readonly CharacterAttack[];
  /** Attacks that can be made now. */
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
  /** What characters made before versatile vials craft with. */
  readonly infusedReagentsMax: number;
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
  ranks: LiveRanks,
): Record<string, unknown> {
  return {
    ...ranks.data,
    attributes: {
      hp: { value: sys.attributes.hp.value, temp: sys.attributes.hp.temp },
      shield: { hardness: shield?.shield?.effectiveHardness ?? 0 },
      classDC: ranks.primaryClassDc,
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

const levelBump = (modifier: number): Pf2eModifierInput => ({
  slug: 'level-bump',
  label: 'Повышение уровня',
  labelRu: 'Повышение уровня',
  labelEn: 'Level Bump',
  type: 'untyped',
  modifier,
});

/** A part of the maximum hit points. */
const hitPointPart = (
  slug: string,
  ru: string,
  en: string,
  modifier: number,
): Pf2eModifierInput => ({
  slug,
  label: ru,
  labelRu: ru,
  labelEn: en,
  type: 'untyped',
  modifier,
});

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
  const stored: CharacterSystemData = CharacterSystemSchema.parse(actor.system ?? {});
  const sys: CharacterSystemData = { ...stored, traits: { ...stored.traits } };
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));
  const level = sys.details.level;
  const pwl = options.proficiencyWithoutLevel ?? false;
  const abp = options.automaticBonusProgression ? calculateAbpBonuses(level) : null;

  // 1. Extract structural items (Ancestry, Class[es], Armor, Shield, Apex, Feats, Lore, Spellcasting, Conditions)
  let ancestryItem: AncestrySystemData | null = null;
  const classItems: ItemDocument[] = [];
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
  const rollHp =
    storedMax > 0 ? { value: storedHp.value, max: storedMax, temp: storedHp.temp } : undefined;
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
      classItems.push(item);
    } else if (item.type === 'spellcastingEntry') {
      spellcastingItems.push({ item, sys: isys as unknown as SpellcastingEntrySystemData });
    } else if (item.type === 'armor' && isys.equipped === true && derived) {
      equippedArmor = { item, sys: isys as unknown as ArmorSystemData, derived };
    } else if (item === shieldItem && derived) {
      equippedShield = { item, sys: isys as unknown as ShieldSystemData, derived };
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
    if (Array.isArray(isys.customModifiers) && areItemRulesActive(item)) {
      for (const rawMod of isys.customModifiers as Pf2eCustomModifierData[]) {
        addToDomainMap(domainModifiers, toModifierInput(rawMod, `item:${item.name}`));
      }
    }
  }

  // A second class counts only with the variant rule
  const classes = classItems.slice(0, options.dualClass ? 2 : 1);

  // 2. Attributes: boosts of the ancestry, the background, the class and the levels, the apex item
  const suppressed = suppressedItems(preparedItems);
  const activeItems = preparedItems.filter((it) => !suppressed.has(it.id));
  const keyOptions = keyOptionsOf(activeItems, classes);
  const { abilities, build: attributes } = buildAttributes({
    sys,
    items: activeItems,
    classes,
    keyOptions,
    gradual: options.gradualAbilityBoosts ?? false,
    automaticBonus: options.automaticBonusProgression ?? false,
  });

  // What the ancestry, the class and the features make of the character
  const characterBuild = new CharacterBuild({
    sys,
    items: activeItems,
    classes,
    abilities,
    keyOptions,
    attributes,
  });
  sys.traits.value = [...characterBuild.traits];

  // 3. Collect Bulk & Inventory summary
  const bulkItems = preparedItems
    .filter((it) => PHYSICAL_ITEM_TYPES.has(it.type))
    .map((it) => bulkItemOf(it));

  // Pre-build initial RollOptions to resolve Bulk/Invested modifiers (e.g. Hefty Hauler)
  const effectiveSize = ancestryItem?.size ?? sys.traits.size;
  const build = buildOf(activeItems);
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
    items: activeItems,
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

  // 5. Build RollOptions & process the Rule Elements
  const hands = handsState(preparedItems);
  const optionsNow = (): Set<string> =>
    buildRollOptions({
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
      extra: [
        ...(options.extraRollOptions ?? []),
        ...trackedOptions(preparedItems),
        ...effectOptions(preparedItems),
        ...handsOptions(hands),
      ],
    });
  let liveRanks = characterBuild.start(level, pwl);
  const runRules = (rollOptions: ReadonlySet<string>): RuleElementSynthetics => {
    liveRanks = characterBuild.start(level, pwl);
    return processRuleElements({
      actorLevel: level,
      abilities,
      rollOptions,
      toggles: { ...sys.rollOptionToggles, ...options.toggles },
      targetTokenId: options.targetTokenId,
      batches: ruleBatches,
      ranks: liveRanks,
      quantityOf: (uuid) => carriedQuantity(actor.items, uuid),
      actorData: {
        ...ruleActorData(sys, equippedArmor?.sys, equippedShield?.derived, liveRanks),
        conditions: conditionValues(activeConditions),
        class: { slug: build.classSlug },
        details: {
          level: { value: level },
          class: { trait: build.classSlug },
          ancestry: { trait: build.ancestrySlug },
          keyability: { value: characterBuild.keyAttribute },
          deities: { primary: characterBuild.deity },
        },
      },
    });
  };
  addMemoryConditions(ruleBatches, activeConditions, baseImmuneSet, () => runRules(optionsNow()));

  // Register condition & armor property rune modifiers
  const { drainedValue } = registerConditionModifiers(activeConditions, domainModifiers);
  if (equippedArmor?.derived.armor) {
    for (const runeMod of equippedArmor.derived.armor.runes.extraModifiers) {
      addToDomainMap(domainModifiers, runeMod);
    }
  }

  const preRuleOptions = optionsNow();
  const synthetics = runRules(preRuleOptions);

  // Pathfinder Society: a character played at a table of a higher level
  if (sys.pfs.levelBump) {
    for (const selector of ['all', 'damage']) {
      addToDomainMap(domainModifiers, { ...levelBump(1), selector });
    }
  }

  // Merge Rule Element modifiers & RollOptions
  const finalRollOptions = new Set<string>(preRuleOptions);
  for (const opt of synthetics.rollOptions) finalRollOptions.add(opt);
  const final = liveRanks.finish(finalRollOptions, characterBuild.deity?.weapons ?? []);
  for (const trait of synthetics.actorTraits.remove) finalRollOptions.delete(`self:trait:${trait}`);
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addToDomainMap(domainModifiers, { ...mod, selector: domain });
  }

  // Apply ActiveEffectLike dot-path updates onto a working copy of sys
  const workingSys = structuredClone(sys);
  workingSys.attributes.focusPoints.max = countFocusSpells(actor.items);
  workingSys.crafting.infusedReagents.max = 0;
  applyActiveEffectLikes(workingSys, synthetics.activeEffectLikes);
  workingSys.traits.value = applyActorTraits(workingSys.traits.value, synthetics);
  if (workingSys.attributes.hp.negativeHealing) finalRollOptions.add('self:negative-healing');

  // `ItemAlteration` rules may change the armor and the shield in use
  if (equippedArmor) {
    const { item } = alterItem({
      item: equippedArmor.item,
      synthetics,
      rollOptions: finalRollOptions,
    });
    equippedArmor = {
      item,
      sys: item.system as unknown as ArmorSystemData,
      derived: item.system.derived as PreparedItemDerived,
    };
  }
  if (equippedShield) {
    const { item } = alterItem({
      item: equippedShield.item,
      synthetics,
      rollOptions: finalRollOptions,
    });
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

  const limits = carryLimits(synthetics.activeEffectLikes);
  bulkSummary = calculateInventoryBulk(bulkItems, workingSys.coins, abilities.str, {
    size: finalEffectiveSize,
    encumberedBonus: finalEncumberedBonus + limits.encumberedBonus,
    maxBulkBonus: finalMaxBulkBonus + limits.maxBulkBonus,
    investedMax: limits.investedMax,
    investedMaxBonus: finalInvestedMaxBonus,
  });
  if (!baseConditionEncumbered && !bulkSummary.isEncumbered && activeConditions['encumbered']) {
    delete activeConditions['encumbered'];
    finalRollOptions.delete('self:condition:encumbered');
  } else if (bulkSummary.isEncumbered && !activeConditions['encumbered']) {
    activeConditions['encumbered'] = true;
    finalRollOptions.add('self:condition:encumbered');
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
  const defenseRank = final.defenseRank(
    armorCategory,
    equippedArmor ? buildRollOptions({ item: equippedArmor.item }) : new Set(),
  );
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
    const rank = final.ranks[save];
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
  const percRank = final.ranks.perception;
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

  // 10. Class DCs: of the class and of the archetypes
  const keyAttr = characterBuild.keyAttribute;
  const inspectClassDc = (dc: ClassDcSource): PreparedClassDc => {
    const { slug, attribute, rank } = dc;
    const selectorOptions = { attribute, extraDomains: ['class', slug] };
    const mods: Pf2eModifierInput[] = [
      {
        slug: `ability-${attribute}`,
        label: ATTRIBUTE_LABELS[attribute].ru,
        labelRu: ATTRIBUTE_LABELS[attribute].ru,
        labelEn: ATTRIBUTE_LABELS[attribute].en,
        type: 'ability',
        ability: attribute,
        modifier: abilities[attribute],
      },
      {
        slug: 'proficiency-class-dc',
        label: PROFICIENCY_RANK_LABELS[rank].ru,
        labelRu: PROFICIENCY_RANK_LABELS[rank].ru,
        labelEn: PROFICIENCY_RANK_LABELS[rank].en,
        type: 'proficiency',
        modifier: calculateProficiencyBonus(level, rank, { proficiencyWithoutLevel: pwl }),
      },
      ...collectBySelector(domainModifiers, 'class-dc', selectorOptions),
    ];
    const report = inspectStatistic(
      'class-dc',
      'КС класса',
      applyModifierAdjustments('class-dc', mods, synthetics.modifierAdjustments, finalRollOptions),
      finalRollOptions,
      { baseValue: 10, selectorOptions },
    );
    return { ...dc, report };
  };
  const classDCs = final.classDCs
    .map(inspectClassDc)
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.slug.localeCompare(b.slug));
  // One without a class has a DC as well, untrained
  const classDcReport =
    classDCs.find((dc) => dc.primary)?.report ??
    inspectClassDc({
      slug: 'class',
      labelRu: 'КС класса',
      labelEn: 'Class DC',
      rank: sys.proficiencies.classDC,
      attribute: keyAttr,
      primary: true,
    }).report;

  // 11. All 16 Core Skills
  const skills = {} as Record<SkillSlug, PreparedSkillStatistic>;
  for (const slug of SKILL_SLUGS) {
    const def = SKILL_DEFINITIONS[slug];
    const { rank, auto } = final.skills[slug];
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
      autoRank: auto,
      totalModifier: effectiveSkillMod,
      dc: 10 + effectiveSkillMod,
      isLore: false,
      inspector: report,
    };
  }

  // 12. Lore skills: of items and of rules
  const ownLores = loreItems.map(({ item, sys: lsys }) => {
    const slug = slugifyLoreSkill(lsys.slug || item.name);
    // A rule about the same lore keeps the better rank
    const given = final.ruleLores.find((it) => it.slug === slug);
    return {
      slug,
      labelRu: item.name,
      labelEn: item.name,
      rank: given?.rank ?? lsys.proficient,
      attribute: given?.attribute ?? ('int' as const),
      itemId: item.id,
    };
  });
  const allLores: (RuleLore & { readonly itemId?: string })[] = [
    ...ownLores,
    ...final.ruleLores.filter(({ slug }) => !ownLores.some((it) => it.slug === slug)),
  ];
  const loreSkills: PreparedSkillStatistic[] = allLores.map((lore) => {
    const { slug, rank, attribute } = lore;
    const mods: Pf2eModifierInput[] = [
      {
        slug: `ability-${attribute}`,
        label: ATTRIBUTE_LABELS[attribute].ru,
        labelRu: ATTRIBUTE_LABELS[attribute].ru,
        labelEn: ATTRIBUTE_LABELS[attribute].en,
        type: 'ability',
        ability: attribute,
        modifier: abilities[attribute],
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
      ...collectBySelector(domainModifiers, slug, { attribute }),
    ];
    const report = inspectStatistic(slug, lore.labelRu, mods, finalRollOptions, {
      selectorOptions: { attribute },
    });
    return {
      ...lore,
      totalModifier: report.totalModifier,
      dc: report.dc,
      isLore: true,
      inspector: report,
    };
  });

  // 13. Hit Points
  const ancestryHp = ancestryItem?.hp ?? sys.details.ancestryHp;
  const classHp =
    classes.length > 0
      ? Math.max(...classes.map((it) => (it.system as unknown as ClassSystemData).hp))
      : sys.details.classHp;
  const pools = options.stamina
    ? calculateStaminaPools({
        ancestryHp,
        classHp,
        conMod: abilities.con,
        keyAttributeMod: abilities[keyAttr],
        level,
      })
    : null;
  const conHp = Math.max(1, classHp + abilities.con) - classHp;
  const hpParts: Pf2eModifierInput[] = [
    hitPointPart('hp-ancestry', 'ОЗ родословной', 'Ancestry HP', ancestryHp),
    ...(pools
      ? [hitPointPart('hp-class', 'ОЗ класса', 'Class HP', pools.maxHp - ancestryHp)]
      : [
          hitPointPart('hp-class', 'ОЗ класса', 'Class HP', classHp * level),
          hitPointPart('hp-con', ATTRIBUTE_LABELS.con.ru, ATTRIBUTE_LABELS.con.en, conHp * level),
        ]),
    hitPointPart('hp-bonus', 'Дополнительные ОЗ', 'Bonus HP', workingSys.attributes.hp.flatBonus),
    hitPointPart('drained', 'Истощение', 'Drained', -drainedValue * level),
  ].filter((part) => part.modifier !== 0);
  hpParts.push(...collectBySelector(domainModifiers, 'hp'));
  let hpReport = inspectStatistic('hp', 'ОЗ', hpParts, finalRollOptions);
  if (sys.pfs.levelBump) {
    hpParts.push(levelBump(Math.max(10, Math.floor(hpReport.totalModifier * 0.1))));
    hpReport = inspectStatistic('hp', 'ОЗ', hpParts, finalRollOptions);
  }
  const maxHp = Math.max(1, hpReport.totalModifier);
  const staminaDerived: CharacterDerivedData['stamina'] = pools && {
    value: Math.min(workingSys.attributes.sp.value, pools.maxSp),
    max: pools.maxSp,
    // One that never spent any has them all
    resolve: Math.min(workingSys.attributes.resolve.value ?? pools.maxResolve, pools.maxResolve),
    maxResolve: pools.maxResolve,
  };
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
  const speedReports: Partial<Record<SpeedType, StatisticModifierResult>> = {};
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
    const report = resolveStatisticModifiers(
      `${st}-speed`,
      SPEED_LABELS[st].ru,
      [
        {
          slug: 'base',
          label: 'Базовая скорость',
          labelRu: 'Базовая скорость',
          labelEn: 'Base Speed',
          type: 'untyped',
          modifier: baseVal,
        },
        ...speedMods,
      ],
      finalRollOptions,
    );
    speeds[st] = Math.max(5, report.totalModifier);
    speedReports[st] = report;
  }

  // 15. Senses (merged from ancestry + character + Sense Rule Elements + BattleForm)
  const senseMap = new Map<string, Pf2eSenseEntry>();
  for (const sEntry of [
    ...characterBuild.senses,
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
  const attacks: CharacterAttack[] = [];
  const isHandwraps = (it: ItemDocument): boolean =>
    itemTags(it).includes('handwraps-of-mighty-blows') ||
    it.system.slug === 'handwraps-of-mighty-blows';
  const weaponItems = [
    ...preparedItems.flatMap((it) => {
      if (it.type === 'shield') return shieldWeapon(it) ?? [];
      return it.type === 'weapon' && !isHandwraps(it) ? it : [];
    }),
    // A bayonet or a shield boss strikes with the item it is on
    ...attachedWeapons(preparedItems).map((it) => preparePf2eItem(it, actor)),
  ];
  // Handwraps lend their runes to every unarmed attack
  const handwraps = preparedItems.find(
    (it) =>
      it.type === 'weapon' &&
      isHandwraps(it) &&
      it.system.equipped === true &&
      it.system.invested === true,
  );
  const unarmedRunes = (handwraps?.system.runes as WeaponSystemData['runes'] | undefined) ?? null;
  const strikeOptions = new Set([...finalRollOptions, 'action:strike', 'self:action:slug:strike']);
  const deity = preparedItems.find((it) => it.type === 'deity')?.system as
    { favoredWeapons?: string[] } | undefined;

  const prepareWeaponStrike = (
    wItem: ItemDocument,
    usage?: StrikeUsage,
    rule?: SyntheticStrikeEntry,
  ): PreparedWeaponStrike => {
    const usingThrown = isThrownUsage(usage);
    const inHands = [`item:hands-held:${handsHeld(wItem)}`];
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
        ...inHands,
        ...(isFist ? ['item:slug:basic-unarmed'] : []),
        ...(baseItem && deity?.favoredWeapons?.includes(baseItem) ? ['item:deity-favored'] : []),
      ],
    });
    const ws = altered.item.system as unknown as WeaponSystemData;
    const wd = (altered.item.system.derived as PreparedItemDerived).weapon!;
    const wSlug = ws.slug || slugifyPf2e(wItem.name);
    const mode = sys.weaponModes[weaponModeKey(wItem.id, usage)];

    const effectiveIsRanged = wd.isRanged || usingThrown;
    const hasDoubleBarrel =
      wd.effectiveTraits.includes('double-barrel') && wd.isRanged && !wd.isThrown;
    const usingDoubleBarrel = hasDoubleBarrel && mode?.doubleBarrel === true;
    const firesBoth = usingDoubleBarrel && !altered.dieUpgraded;
    const grip = gripOf(altered.item, ws.damage.die, wd.effectiveTraits, wd.isRanged);
    const { twoHandDie, usingTwoHand } = grip;
    const effectiveDie = firesBoth && grip.die ? stepDamageDie(grip.die, 1) : grip.die;

    const ownType = ws.damage.damageType;
    const modular = modularOptions(altered.item, wd.effectiveTraits);
    const form =
      modular.find((option) => option.damageType === mode?.modular) ??
      modular.find((option) => option.damageType === ownType);
    const formType = form?.damageType ?? ownType;
    const versatile = [
      ...new Set([formType, ...wd.effectiveTraits.flatMap((tr) => versatileTypeOf(tr) ?? [])]),
    ];
    const effectiveDamageType =
      versatile.find((type) => mode?.versatile && type === mode.versatile) ?? formType;
    const thrownFeet = wd.isRanged
      ? undefined
      : wd.effectiveTraits.map((tr) => /^thrown(?:-(\d+))?$/i.exec(tr)).find(Boolean);
    const thrownRange = thrownFeet ? Number(thrownFeet[1] ?? 10) : null;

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

    const attackRank = final.attackRank(
      { category: ws.category, group: ws.group ?? null, base: baseItem },
      new Set([
        ...buildRollOptions({ item: altered.item }),
        ...(baseItem && deity?.favoredWeapons?.includes(baseItem) ? ['item:deity-favored'] : []),
      ]),
    );

    const gripTraits = [...new Set([...grip.traits, ...(form?.traits ?? [])])];
    const ownTraits = firesBoth ? upgradeFatalTrait(gripTraits) : gripTraits;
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
    const ammoId = usage ? null : weaponAmmoState(wItem, preparedItems)?.selected?.id;
    const ownRange = usingThrown ? thrownRange : ws.range;
    // The Impossible rune doubles the range increment the weapon has by itself
    const baseRange = Number((wItem.system as { range?: unknown }).range) || 0;
    const range =
      ownRange &&
      baseRange > 0 &&
      !usingThrown &&
      wd.runes.activePropertyRunes.includes('impossible')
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
      ...inHands,
      ...aliases.map((id) => `item:id:${id}`),
      ...(isFist ? ['item:slug:basic-unarmed'] : []),
      ...(baseItem && deity?.favoredWeapons?.includes(baseItem) ? ['item:deity-favored'] : []),
      ...(usingThrown ? ['item:thrown-melee'] : []),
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
      versatileTypes: versatile.length > 1 && !usingThrown ? versatile : [],
      activeDamageType: effectiveDamageType,
      modularOptions: modular,
      hasDoubleBarrel,
      usingDoubleBarrel,
      ...(usage ? { usage } : {}),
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
  /** A melee weapon with a thrown trait can also be thrown. */
  const canThrow = (wItem: ItemDocument, { isRanged, traits }: PreparedWeaponStrike): boolean =>
    !isRanged && wItem.type === 'weapon' && traits.some((tr) => /^thrown(?:-\d+)?$/i.test(tr));
  const addStrike = (
    wItem: ItemDocument,
    rule?: SyntheticStrikeEntry,
    { grasps = false, hidden = false } = {},
  ): void => {
    const { carryType, quantity, reload, traits } = wItem.system as unknown as WeaponSystemData;
    const handsAvailable = !grasps || hands.reallyFree > 0;
    const isAtHand =
      isWielded(wItem) ||
      // Bombs and darts are drawn and thrown in one motion
      (reload === '0' &&
        carryType === 'worn' &&
        traits.value.some((tr) => tr === 'thrown' || tr.startsWith('thrown-')) &&
        hands.reallyFree > 0);
    const ready = isAtHand && handsAvailable && (quantity ?? 1) > 0;
    const usages = (): PreparedWeaponStrike[] => {
      const melee = meleeUsageOf(wItem);
      const inMelee = melee && prepareWeaponStrike(melee, 'melee', rule);
      return [
        ...(canThrow(wItem, own!) ? [prepareWeaponStrike(wItem, 'thrown', rule)] : []),
        ...(inMelee ? [inMelee] : []),
        ...(inMelee && canThrow(melee, inMelee)
          ? [prepareWeaponStrike(melee, 'melee-thrown', rule)]
          : []),
      ];
    };
    const own = ready ? prepareWeaponStrike(wItem, undefined, rule) : null;
    const altUsages = own ? usages() : [];
    attacks.push({
      itemId: wItem.id,
      name: wItem.name,
      ready,
      handsAvailable,
      hidden: hidden || (carryType === 'stowed' && actor.flags?.pf2e?.hideStowed === true),
      stowed: carryType === 'stowed',
      strike: own && {
        ...own,
        ...(altUsages.length > 0 ? { altUsages } : {}),
        ...(hidden ? { hidden } : {}),
      },
    });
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
  if (!exclusive) {
    for (const wItem of weaponItems) {
      addStrike(wItem, undefined, { grasps: isGrasping(wItem.system.baseItem) });
    }
  }

  // Built-in PF2e Remaster Unarmed Fist strike (always available unless overridden by explicit fist weapon)
  const hasOwnFist =
    attacks.some((s) => s.strike?.slug === 'fist') ||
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
      undefined,
      { hidden: actor.flags?.pf2e?.showBasicUnarmed === false },
    );
  }
  for (const rule of exclusive ? [exclusive] : ruleStrikes) {
    addStrike(strikeWeapon(rule, unarmedRunes), rule, {
      grasps: rule.graspingAppendage ?? isGrasping(rule.baseType),
    });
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
    attacks.splice(
      0,
      attacks.length,
      ...bfStrikes.map((strike) => ({
        itemId: strike.itemId,
        name: strike.name,
        ready: true,
        handsAvailable: true,
        hidden: false,
        stowed: false,
        strike,
      })),
    );
  }
  attacks.sort(
    byReadiness(new Set(preparedItems.filter((it) => handsHeld(it) > 0).map((it) => it.id))),
  );
  const strikes = attacks.flatMap(({ strike }) => strike ?? []);

  // 16b. Spellcasting Entries (Spell Attack & Spell DC through Modifier/Inspector Engine)
  const spellcasting: SpellcastingStatistics[] = spellcastingItems.map(({ item, sys: stored }) => {
    // An entry extends the spellcasting proficiency or, when its ability says so, the DC of a class
    const classDc = classDCs.find((dc) => dc.slug === stored.proficiencySlug);
    const scSys = classDc ? { ...stored, attribute: classDc.attribute } : stored;
    const baseRank = classDc?.rank ?? final.ranks.spellcasting;
    return computeSpellcastingStatistics({
      entryId: item.id,
      name: item.name,
      tradition: scSys.tradition,
      preparedType: scSys.preparedType,
      attribute: scSys.attribute,
      attributeMod: abilities[scSys.attribute],
      proficiencyRank: Math.max(scSys.proficiencyRank, baseRank) as ProficiencyRank,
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
    });
  });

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

  const derived: CharacterDerivedData = {
    level,
    abilities,
    attributes,
    maxHp,
    currentHp,
    tempHp: effectiveTempHp,
    hitPoints: hpReport,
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
    ranks: final.ranks,
    baseSpellcasting: final.baseSpellcasting,
    martial: final.martial,
    classDC: classDcReport,
    classDCs,
    keyAttribute: keyAttr,
    keyOptions: characterBuild.keyOptions,
    languages: {
      ...final.languages,
      known: [
        ...new Set([
          ...final.languages.granted.map(({ slug }) => slug),
          ...sys.details.languages.map(languageSlug),
        ]),
      ],
    },
    suppressed: [...suppressed],
    saves,
    skills,
    loreSkills,
    speeds,
    speedReports,
    senses,
    bulk: bulkSummary,
    hands,
    attacks,
    strikes,
    spellcasting,
    initiative: initiativeReport,
    initiativeModifier,
    initiativeStatistic: initStat,
    initiativeBonuses: initSpecificMods,
    effectiveSize: finalEffectiveSize,
    traits: workingSys.traits.value,
    focusMax: Math.max(0, Math.min(3, workingSys.attributes.focusPoints.max)),
    infusedReagentsMax: Math.max(0, Math.floor(workingSys.crafting.infusedReagents.max)),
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
      ...stored,
      attributes: {
        ...sys.attributes,
        hp: { ...sys.attributes.hp, value: currentHp, max: maxHp },
        ...(staminaDerived ? { sp: { value: staminaDerived.value, max: staminaDerived.max } } : {}),
      },
      derived,
    },
  };
}
