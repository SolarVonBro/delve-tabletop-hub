import type {
  AttributeSlug,
  CreatureSize,
  DamageCategory,
  DamageType,
  ProficiencyRank,
  SaveType,
  SenseAcuity,
  SpeedType,
} from '../../constants/index.js';
import type { ModifierType, Pf2eModifierInput, RawPredicate } from '../modifiers/index.js';

/**
 * Complete catalog of all 38 official Pathfinder 2e Remaster Rule Element keys
 * (100% parity with docs/PF2E_SYSTEM_SPEC.md §4 and Foundry PF2e JSON compatibility).
 */
export const RULE_ELEMENT_KEYS = [
  // Modifiers & Rolls (7)
  'FlatModifier',
  'AdjustModifier',
  'AdjustDegreeOfSuccess',
  'RollTwice',
  'MultipleAttackPenalty',
  'Note',
  'Suboption',
  // Damage & Strikes (5)
  'Strike',
  'AdjustStrike',
  'DamageDice',
  'DamageAlteration',
  'CritSpec',
  // Defense & IWR (6)
  'Immunity',
  'Weakness',
  'Resistance',
  'FastHealing',
  'TempHP',
  'DexterityModifierCap',
  // Auras & Effects (5)
  'Aura',
  'EphemeralEffect',
  'GrantItem',
  'RollOption',
  'ChoiceSet',
  // Data & Item Alterations (6)
  'ActiveEffectLike',
  'ItemAlteration',
  'MartialProficiency',
  'SpecialStatistic',
  'SpecialResource',
  'CraftingAbility',
  // Form, Size, Speed, Senses & Token (9)
  'BattleForm',
  'CreatureSize',
  'BaseSpeed',
  'Sense',
  'TokenImage',
  'TokenName',
  'TokenLight',
  'TokenEffectIcon',
  'TokenMark',
] as const;

export type RuleElementKey = (typeof RULE_ELEMENT_KEYS)[number];

export interface BracketEntry<T = number | string> {
  readonly start?: number;
  readonly end?: number;
  readonly value: T;
}

export interface BracketedValue<T = number | string> {
  readonly field?: string;
  readonly brackets: readonly BracketEntry<T>[];
}

export type ResolvableValue<T = number | string> = T | BracketedValue<T>;

export interface BaseRuleElementSource {
  readonly key: RuleElementKey;
  readonly slug?: string;
  readonly label?: string;
  readonly labelRu?: string;
  readonly labelEn?: string;
  readonly predicate?: RawPredicate;
  readonly priority?: number;
  readonly ignored?: boolean;
  readonly [extra: string]: unknown;
}

// ---------------------------------------------------------------------------
// Synthetic outputs produced by the 38 Rule Elements during Actor preparation
// ---------------------------------------------------------------------------

export type ModifierAdjustmentMode =
  'override' | 'add' | 'upgrade' | 'downgrade' | 'multiply' | 'suppress';

export interface ModifierAdjustmentEntry {
  readonly slug: string;
  readonly selector: string;
  readonly targetSlug?: string;
  readonly mode: ModifierAdjustmentMode;
  readonly value?: number;
  readonly suppress?: boolean;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export type DegreeAdjustmentAmount =
  | 'one-degree-better'
  | 'one-degree-worse'
  | 'two-degrees-better'
  | 'two-degrees-worse'
  | 'to-critical-success'
  | 'to-success'
  | 'to-failure'
  | 'to-critical-failure';

export type DegreeAdjustmentKey =
  'all' | 'criticalFailure' | 'failure' | 'success' | 'criticalSuccess';

export interface DegreeOfSuccessAdjustmentEntry {
  readonly selector: string;
  readonly adjustments: Readonly<Partial<Record<DegreeAdjustmentKey, DegreeAdjustmentAmount>>>;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface RollTwiceEntry {
  readonly selector: string;
  readonly keep: 'higher' | 'lower';
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface MapRuleEntry {
  readonly selector: string;
  readonly value: number;
  readonly label: string;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface RollNoteEntry {
  readonly selector: string;
  readonly title?: string;
  readonly text: string;
  readonly outcome?: readonly ('criticalSuccess' | 'success' | 'failure' | 'criticalFailure')[];
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface SuboptionEntry {
  readonly option: string;
  readonly value: string;
  readonly label: string;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface SyntheticStrikeEntry {
  readonly slug: string;
  readonly label: string;
  readonly category: 'unarmed' | 'simple' | 'martial' | 'advanced';
  readonly group: string | null;
  readonly ability: AttributeSlug | null;
  readonly damage: {
    readonly dice: number;
    readonly die: 'd4' | 'd6' | 'd8' | 'd10' | 'd12';
    readonly damageType: DamageType;
    readonly modifier?: number;
  };
  readonly range: number | null;
  readonly traits: readonly string[];
  readonly attackModifierOverride?: number;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface StrikeAdjustmentEntry {
  readonly mode: 'add' | 'remove' | 'override' | 'upgrade' | 'downgrade';
  readonly property: 'traits' | 'weapon-traits' | 'materials' | 'range-increment' | 'damage-die';
  readonly value: string | number;
  readonly definition: RawPredicate;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface DamageDiceEntry {
  readonly slug: string;
  readonly selector: string;
  readonly label: string;
  readonly diceNumber: number;
  readonly dieSize: 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | null;
  readonly damageType: DamageType | null;
  readonly category: DamageCategory | null;
  readonly critical: boolean | null;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface DamageAlterationEntry {
  readonly selectors: readonly string[];
  readonly mode: 'override' | 'upgrade' | 'downgrade' | 'add' | 'remove';
  readonly property: 'dice-faces' | 'dice-number' | 'damage-type' | 'tags';
  readonly value: string | number;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface CritSpecEntry {
  readonly text?: string;
  readonly alternate: boolean;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface SyntheticImmunity {
  readonly type: string;
  readonly exceptions: readonly string[];
  readonly source: string;
}

export interface SyntheticWeakness {
  readonly type: string;
  readonly value: number;
  readonly exceptions: readonly string[];
  readonly source: string;
}

export interface SyntheticResistance {
  readonly type: string;
  readonly value: number;
  readonly exceptions: readonly string[];
  readonly doubleVs: readonly string[];
  readonly source: string;
}

export interface FastHealingEntry {
  readonly type: 'fast-healing' | 'regeneration';
  readonly value: number;
  readonly deactivatedBy: readonly string[];
  readonly details?: string;
  readonly source: string;
}

export interface TempHpEntry {
  readonly value: number;
  readonly events: readonly ('turn-start' | 'turn-end' | 'immediate')[];
  readonly source: string;
}

export interface Pf2eAuraSaveConfig {
  readonly saveType: SaveType;
  readonly dc: number;
  /** Effect slug applied on Failure (e.g. `frightened:1`). */
  readonly onFailure?: { readonly slug: string; readonly value?: number };
  /** Effect slug applied on Critical Failure (e.g. `frightened:2`). */
  readonly onCriticalFailure?: { readonly slug: string; readonly value?: number };
  /** Grants 24-hour temporary immunity on Success / Critical Success. */
  readonly immunityOnSuccess?: boolean;
  readonly immunityDurationSeconds?: number;
}

export interface Pf2eAuraEffectEntry {
  readonly slug: string;
  readonly label?: string;
  readonly value?: number;
  readonly affects: 'allies' | 'enemies' | 'all';
  readonly includesSelf: boolean;
  readonly removeOnExit: boolean;
  readonly events: readonly ('enter' | 'turn-start' | 'turn-end')[];
  readonly predicate: RawPredicate;
  readonly save?: Pf2eAuraSaveConfig;
}

export interface Pf2eAuraDefinition {
  readonly slug: string;
  readonly label: string;
  readonly radius: number;
  readonly traits: readonly string[];
  readonly level: number | null;
  readonly effects: readonly Pf2eAuraEffectEntry[];
  readonly appearance: {
    readonly borderColor: string;
    readonly fillColor: string;
    readonly fillOpacity: number;
    readonly borderStyle: 'solid' | 'dashed' | 'pulse' | 'runic';
    readonly visibility: 'all' | 'gm' | 'owner' | 'hover';
  };
  readonly wallsBlock: boolean;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface EphemeralEffectEntry {
  readonly selectors: readonly string[];
  readonly affects: 'target' | 'origin' | 'self';
  readonly slug: string;
  readonly value?: number;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface GrantedItemSpec {
  readonly slug: string;
  readonly uuid?: string;
  readonly allowDuplicate: boolean;
  readonly onDeleteActions?: 'cascade' | 'detach' | 'restrict';
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface RollOptionToggleEntry {
  readonly domain: string;
  readonly option: string;
  readonly label: string;
  readonly toggleable: boolean;
  readonly value: boolean;
  readonly suboptions: readonly { readonly label: string; readonly value: string }[];
  readonly selectedSuboption?: string;
  readonly source: string;
}

export interface ChoiceSetEntry {
  readonly flag: string;
  readonly prompt: string;
  readonly choices: readonly { readonly label: string; readonly value: string | number }[];
  readonly selection: string | number | null;
  readonly rollOptionPrefix?: string;
  readonly source: string;
}

export interface ActiveEffectLikeEntry {
  readonly path: string;
  readonly mode: 'add' | 'multiply' | 'override' | 'upgrade' | 'downgrade';
  readonly value: unknown;
  readonly priority: number;
  readonly source: string;
}

export interface ItemAlterationEntry {
  readonly itemType: string;
  readonly mode: 'add' | 'remove' | 'override' | 'upgrade' | 'downgrade';
  readonly property: string;
  readonly value: unknown;
  readonly predicate: RawPredicate;
  readonly source: string;
}

export interface MartialProficiencyEntry {
  readonly slug: string;
  readonly label: string;
  readonly rank: ProficiencyRank;
  readonly definition: RawPredicate;
  readonly sameAs?: string;
  readonly source: string;
}

export interface SpecialStatisticEntry {
  readonly slug: string;
  readonly label: string;
  readonly type: 'check' | 'simple' | 'attack-roll';
  readonly attribute: AttributeSlug;
  readonly rank: ProficiencyRank;
  readonly baseModifier?: number;
  readonly source: string;
}

export interface SpecialResourceEntry {
  readonly slug: string;
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly level?: number;
  readonly source: string;
}

export interface CraftingAbilityEntry {
  readonly slug: string;
  readonly label: string;
  readonly isAlchemical: boolean;
  readonly maxSlots: number;
  readonly maxItemLevel: number;
  readonly batchSizes: { readonly default: number; readonly other: number };
  readonly source: string;
}

export interface BattleFormStrikeSpec {
  readonly slug: string;
  readonly label: string;
  readonly modifier: number;
  readonly damage: {
    readonly dice: number;
    readonly die: 'd4' | 'd6' | 'd8' | 'd10' | 'd12';
    readonly damageType: DamageType;
    readonly modifier: number;
  };
  readonly traits: readonly string[];
  readonly range: number | null;
}

export interface BattleFormState {
  readonly label: string;
  readonly ac: number;
  readonly acModifierCheckOwnBonus: boolean;
  readonly tempHp: number;
  readonly size: CreatureSize | null;
  readonly speeds: Readonly<Partial<Record<SpeedType, number>>>;
  readonly senses: readonly {
    readonly type: string;
    readonly acuity: SenseAcuity;
    readonly range: number | null;
  }[];
  readonly skills: Readonly<Record<string, number>>;
  readonly strikes: readonly BattleFormStrikeSpec[];
  readonly ownUnarmedModifierBonus: number;
  readonly canCast: boolean;
  readonly canSpeak: boolean;
  readonly hasHands: boolean;
  readonly source: string;
}

export interface SenseRuleEntry {
  readonly selector: string;
  readonly acuity: SenseAcuity;
  readonly range: number | null;
  readonly source: string;
}

export interface TokenOverridesState {
  readonly image?: string;
  readonly scale?: number;
  readonly name?: string;
  readonly light?: {
    readonly bright: number;
    readonly dim: number;
    readonly color?: string | null;
    readonly alpha?: number;
  };
  readonly effectIcons: readonly {
    readonly slug: string;
    readonly img: string;
    readonly label: string;
  }[];
  readonly marks: readonly {
    readonly slug: string;
    readonly targetTokenId: string;
    readonly label: string;
  }[];
}

export interface RuleElementError {
  readonly key: string;
  readonly source: string;
  readonly message: string;
}

export interface RuleElementSynthetics {
  readonly modifiers: Map<string, Pf2eModifierInput[]>;
  readonly modifierAdjustments: ModifierAdjustmentEntry[];
  readonly degreeOfSuccessAdjustments: DegreeOfSuccessAdjustmentEntry[];
  readonly rollTwice: RollTwiceEntry[];
  readonly multipleAttackPenalties: MapRuleEntry[];
  readonly rollNotes: RollNoteEntry[];
  readonly suboptions: SuboptionEntry[];
  readonly strikes: SyntheticStrikeEntry[];
  readonly strikeAdjustments: StrikeAdjustmentEntry[];
  readonly damageDice: DamageDiceEntry[];
  readonly damageAlterations: DamageAlterationEntry[];
  readonly criticalSpecializations: CritSpecEntry[];
  readonly immunities: SyntheticImmunity[];
  readonly weaknesses: SyntheticWeakness[];
  readonly resistances: SyntheticResistance[];
  readonly fastHealing: FastHealingEntry[];
  readonly tempHp: TempHpEntry[];
  readonly dexterityModifierCap: number | null;
  readonly auras: Pf2eAuraDefinition[];
  readonly ephemeralEffects: EphemeralEffectEntry[];
  readonly grantedItems: GrantedItemSpec[];
  readonly rollOptions: Set<string>;
  readonly rollOptionToggles: RollOptionToggleEntry[];
  readonly choiceSets: ChoiceSetEntry[];
  readonly choiceSelections: Record<string, string | number>;
  readonly activeEffectLikes: ActiveEffectLikeEntry[];
  readonly itemAlterations: ItemAlterationEntry[];
  readonly martialProficiencies: MartialProficiencyEntry[];
  readonly specialStatistics: SpecialStatisticEntry[];
  readonly specialResources: SpecialResourceEntry[];
  readonly craftingAbilities: CraftingAbilityEntry[];
  readonly battleForm: BattleFormState | null;
  readonly sizeOverride: CreatureSize | null;
  readonly baseSpeeds: Partial<Record<SpeedType, number>>;
  readonly senses: SenseRuleEntry[];
  readonly tokenOverrides: TokenOverridesState;
  readonly errors: RuleElementError[];
}

export function createEmptyRuleSynthetics(): RuleElementSynthetics {
  return {
    modifiers: new Map(),
    modifierAdjustments: [],
    degreeOfSuccessAdjustments: [],
    rollTwice: [],
    multipleAttackPenalties: [],
    rollNotes: [],
    suboptions: [],
    strikes: [],
    strikeAdjustments: [],
    damageDice: [],
    damageAlterations: [],
    criticalSpecializations: [],
    immunities: [],
    weaknesses: [],
    resistances: [],
    fastHealing: [],
    tempHp: [],
    dexterityModifierCap: null,
    auras: [],
    ephemeralEffects: [],
    grantedItems: [],
    rollOptions: new Set(),
    rollOptionToggles: [],
    choiceSets: [],
    choiceSelections: {},
    activeEffectLikes: [],
    itemAlterations: [],
    martialProficiencies: [],
    specialStatistics: [],
    specialResources: [],
    craftingAbilities: [],
    battleForm: null,
    sizeOverride: null,
    baseSpeeds: {},
    senses: [],
    tokenOverrides: {
      effectIcons: [],
      marks: [],
    },
    errors: [],
  };
}

export type { ModifierType };
