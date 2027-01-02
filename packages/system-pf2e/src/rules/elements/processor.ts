import { LIGHT_ANIMATION_TYPES, createDocument, type TokenDocument } from '@delve/shared';
import {
  ATTRIBUTE_ABBREVIATIONS,
  BASE_WEAPONS,
  WEAPON_GROUP_LABELS,
  CREATURE_SIZES,
  DAMAGE_TYPES,
  PROFICIENCY_RANK_SLUGS,
  SPEED_TYPES,
  slugifyPf2e,
  type AttributeSlug,
  type CreatureSize,
  type DamageCategory,
  type DamageType,
  type ProficiencyRank,
  type ProficiencyRankSlug,
  type SenseAcuity,
  type SpeedType,
} from '../../constants/index.js';
import type { IwrException } from '../../damage/iwr.js';
import {
  AURA_APPEARANCE,
  RULE_ELEMENT_KEY_ALIASES,
  TOKEN_LIGHT,
  cleanFields,
  defaultPriority,
  filledFields,
  isObject,
  ruleFailures,
} from './schema/index.js';
import {
  MODIFIER_TYPES,
  evaluatePredicate,
  type ModifierType,
  type Pf2eModifierInput,
  type RawPredicate,
} from '../modifiers/index.js';
import {
  INFUSED_REAGENTS,
  RULE_ELEMENT_KEYS,
  createEmptyRuleSynthetics,
  type ActiveEffectLikeEntry,
  type BaseRuleElementSource,
  type BattleFormState,
  type BattleFormStrikeSpec,
  type CraftableItems,
  type DamageAlterationEntry,
  type DegreeAdjustmentAmount,
  type DegreeAdjustmentKey,
  type MartialProficiencyEntry,
  type ModifierAdjustmentMode,
  type Pf2eAuraEffectEntry,
  type Pf2eAuraDefinition,
  type PreparedFormulaData,
  type RemoveAfterRoll,
  type RollNoteEntry,
  type RuleText,
  type RuleChangeMode,
  type RuleElementKey,
  type RuleElementSynthetics,
  type StrikeAdjustmentEntry,
} from './types.js';
import {
  applyDotPathChange,
  interpolatePredicate,
  resolveRuleNumber,
  resolveRuleString,
  type DamageDieSize,
  type RuleValueContext,
} from './valueResolver.js';
import {
  pickRollOptionSelection,
  rollOptionFlagKey,
  rollOptionFlagValue,
  rollOptionSuboptionList,
  rollOptionSuboptionValue,
} from './rollOptionSelection.js';

/**
 * PF2e Remaster Rule Elements Processor:
 * Evaluates raw Foundry-compatible `rules[]` from actors and items in deterministic priority order,
 * producing `RuleElementSynthetics` that directly feed character/NPC stats, strikes, IWR, auras,
 * battle forms, token overrides, and combat automation.
 */

export interface RuleElementSourceBatch {
  readonly source: string;
  readonly itemLevel?: number;
  readonly itemId?: string;
  readonly itemName?: string;
  /** Slug of the item, or the one made of its name. */
  readonly itemSlug?: string;
  readonly itemDescription?: string;
  readonly itemImg?: string | null;
  /** Counter value of an effect. */
  readonly itemBadge?: number;
  readonly rules: readonly Record<string, unknown>[];
  readonly selections?: Readonly<Record<string, unknown>>;
  /** Items the item granted, by the flag of the rule. */
  readonly itemGrants?: Readonly<Record<string, { readonly id: string }>>;
}

/** Ranks of a character: rules read them and change them in their order. */
export interface RankKeeper {
  /** Puts the options that tell the ranks (`skill:athletics:rank:2`) up to date. */
  sync(options: Set<string>): void;
  change(
    change: Pick<ActiveEffectLikeEntry, 'path' | 'mode' | 'value'>,
    options: Set<string>,
  ): void;
  addMartial(entry: MartialProficiencyEntry, options: Set<string>): void;
}

export interface ProcessRuleElementsInput {
  readonly actorLevel: number;
  readonly abilities: Readonly<Record<string, number>>;
  readonly rollOptions: ReadonlySet<string>;
  readonly toggles?: Readonly<Record<string, boolean>>;
  readonly suboptionSelections?: Readonly<Record<string, string>>;
  readonly batches: readonly RuleElementSourceBatch[];
  /** Token the roll is made against: rules about a marked token count only for it. */
  readonly targetTokenId?: string;
  /** System data that formulas may read (`@actor.attributes.hp.max`). */
  readonly actorData?: Readonly<Record<string, unknown>>;
  readonly ranks?: RankKeeper;
  /** How many of the item the creature carries: some resources are counted in items. */
  readonly quantityOf?: (uuid: string) => number;
}

/** Light and ring of a token nobody has changed. */
const PLAIN_TOKEN = createDocument('Token', {});

const VALID_KEYS = new Set<string>(RULE_ELEMENT_KEYS);
const CHANGE_MODES = new Set<string>([
  'add',
  'subtract',
  'remove',
  'multiply',
  'override',
  'upgrade',
  'downgrade',
]);
const asChangeMode = (raw: unknown, fallback: RuleChangeMode): RuleChangeMode =>
  typeof raw === 'string' && CHANGE_MODES.has(raw) ? (raw as RuleChangeMode) : fallback;

const isLocalizationKey = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:PF2E|SF2E|TYPES)\./.test(value);

/** Domains a rule is about: `selector` or `selectors`, one or several. */
function selectorsOf(
  raw: BaseRuleElementSource,
  ctx: RuleValueContext,
  fallback: string,
): string[] {
  const list = [raw.selector ?? raw.selectors ?? fallback].flat();
  return list.map((s) => resolveRuleString(s, ctx)).filter(Boolean);
}

/**
 * A text of a rule in both languages: `text` with `textRu` and `textEn` that the compendium build
 * resolves from localization keys. A key that was not resolved gives the fallback.
 */
function ruleText(
  raw: BaseRuleElementSource,
  field: string,
  ctx: RuleValueContext,
  fallback: string,
): RuleText {
  const own = isLocalizationKey(raw[field]) ? undefined : raw[field];
  const pick = (...values: unknown[]): string =>
    resolveRuleString(values.find((v) => typeof v === 'string' && v) ?? fallback, ctx, fallback);
  return {
    ru: pick(raw[`${field}Ru`], own, raw[`${field}En`]),
    en: pick(raw[`${field}En`], own, raw[`${field}Ru`]),
  };
}

/** Only effects end by themselves. */
function removalOf(raw: BaseRuleElementSource, ctx: RuleValueContext): RemoveAfterRoll | undefined {
  const rule = raw.removeAfterRoll;
  if (rule === true || rule === 'if-enabled') return rule;
  return Array.isArray(rule) ? interpolatePredicate(asPredicate(rule), ctx) : undefined;
}

/** `@weapon`, `@spell`, `@blast` and `@target` exist only while a roll is prepared. */
const ROLL_REFERENCE = /[@{](?:weapon|spell|blast|target)[.|]/;
const dependsOnRoll = (value: unknown): boolean =>
  ROLL_REFERENCE.test(JSON.stringify(value ?? null));
const VALID_MOD_TYPES = new Set<string>(MODIFIER_TYPES);
const VALID_DAMAGE_TYPES = new Set<string>(DAMAGE_TYPES);
const VALID_SIZES = new Set<string>(CREATURE_SIZES);
const VALID_SPEEDS = new Set<string>(SPEED_TYPES);
const VALID_DIES = new Set<string>(['d4', 'd6', 'd8', 'd10', 'd12']);

/** Kinds of rules that work while the changes to the creature are applied, and those after all the rest. */
const EARLY_RULES: ReadonlySet<RuleElementKey> = new Set([
  'ActiveEffectLike',
  'ActorTraits',
  'CraftingAbility',
  'GrantItem',
  'ItemAlteration',
  'MartialProficiency',
  'RollOption',
  'SpecialResource',
]);
const LATE_RULES: ReadonlySet<RuleElementKey> = new Set([
  'Aura',
  'EphemeralEffect',
  'Immunity',
  'Resistance',
  'SpecialStatistic',
  'TokenEffectIcon',
  'TokenImage',
  'TokenLight',
  'TokenName',
  'Weakness',
]);
const NAMED_PHASES: Readonly<Record<string, number>> = {
  applyAEs: 1,
  beforeDerived: 2,
  afterDerived: 3,
  beforeRoll: 4,
};

/** The phase a rule works in; priorities order the rules of one phase (hooks of `RuleElement`). */
function phaseOf(key: RuleElementKey, raw: Readonly<Record<string, unknown>>): number {
  // Every other rule may ask for what was chosen
  if (key === 'ChoiceSet') return 0;
  if (key === 'ActiveEffectLike' || key === 'RollOption') {
    return NAMED_PHASES[String(raw.phase)] ?? 1;
  }
  return EARLY_RULES.has(key) ? 1 : LATE_RULES.has(key) ? 3 : 2;
}

/** `advanced-alchemy` is `advancedAlchemy` in the paths of changes. */
const camelKey = (slug: string): string =>
  slug.replace(/-+([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());

/** Slug of a `CraftingAbility` rule: that of its resource unless it has its own. */
export const craftingRuleSlug = (rule: Readonly<Record<string, unknown>>): string =>
  [rule.slug, rule.resource].find((it): it is string => typeof it === 'string' && it !== '') ?? '';

const isPreparedFormula = (value: unknown): value is PreparedFormulaData =>
  typeof (value as PreparedFormulaData | null)?.uuid === 'string';

/** `rules/rule-element/crafting-ability.ts`: rules with the same slug add to one ability. */
function addCraftingAbility(
  syn: RuleElementSynthetics,
  raw: BaseRuleElementSource,
  ctx: RuleValueContext,
  actorLevel: number,
  itemName: string | undefined,
  source: string,
): void {
  const slug = resolveRuleString(craftingRuleSlug(raw), ctx);
  if (!slug) return;
  const sizes = (raw.batchSizes ?? {}) as { default?: unknown; other?: unknown };
  const others = (Array.isArray(sizes.other) ? sizes.other : []) as readonly {
    quantity?: unknown;
    definition?: unknown;
  }[];
  const craftable: CraftableItems[] = [
    { predicate: interpolatePredicate(asPredicate(raw.craftableItems), ctx) },
    ...others.map(({ quantity, definition }) => ({
      predicate: interpolatePredicate(asPredicate(definition), ctx),
      batchSize: Math.max(1, Number(quantity) || 1),
    })),
  ].filter(({ predicate }) => predicate.length > 0);
  const optional = (value: unknown): number | null =>
    value === undefined || value === null ? null : Math.floor(resolveRuleNumber(value, ctx, 0));
  const maxSlots = optional(raw.maxSlots);
  const maxItemLevel = optional(raw.maxItemLevel) ?? 0;
  const isAlchemical = raw.isAlchemical === true;
  const batchSize = Number(sizes.default) || (isAlchemical ? 2 : 1);
  const prepared = (Array.isArray(raw.prepared) ? raw.prepared : []).filter(isPreparedFormula);

  const known = syn.craftingAbilities.find((it) => it.slug === slug);
  if (!known) {
    const name = ruleText(raw, 'label', ctx, itemName ?? titleOf(slug));
    const isDailyPrep = isAlchemical || raw.isDailyPrep === true;
    syn.craftingAbilities.push({
      slug,
      labelRu: name.ru,
      labelEn: name.en,
      resource: isAlchemical
        ? INFUSED_REAGENTS
        : typeof raw.resource === 'string' && raw.resource
          ? raw.resource
          : null,
      isAlchemical,
      isDailyPrep,
      isPrepared: isDailyPrep || raw.isPrepared === true,
      maxSlots,
      maxItemLevel: maxItemLevel || actorLevel,
      batchSize,
      craftableItems: craftable,
      prepared,
      source,
    });
    syn.rollOptions.add(`crafting:entry:${slug}`);
    return;
  }
  if (raw.label) {
    const name = ruleText(raw, 'label', ctx, known.labelEn);
    known.labelRu = name.ru;
    known.labelEn = name.en;
  }
  known.craftableItems.push(...craftable);
  known.batchSize = Math.max(known.batchSize, Number(sizes.default) || 1);
  known.maxItemLevel = Math.max(known.maxItemLevel, maxItemLevel);
  if (maxSlots !== null) known.maxSlots = Math.max(known.maxSlots ?? 0, maxSlots);
  if (known.prepared.length === 0) known.prepared = prepared;
}

/** Names the Russian translation of the system does not have yet. */
const RESOURCE_NAMES_RU: Readonly<Record<string, string>> = {
  'versatile-vials': 'Универсальные пробирки',
};

/** Changes by path (`system.crafting.entries.cauldron.batchSize`) and the final numbers. */
function finishCrafting(syn: RuleElementSynthetics, quantityOf: (uuid: string) => number): void {
  const abilities = Object.fromEntries(syn.craftingAbilities.map((it) => [camelKey(it.slug), it]));
  const resources = Object.fromEntries(syn.specialResources.map((it) => [camelKey(it.slug), it]));
  for (const { path, mode, value } of syn.activeEffectLikes) {
    const [, root, key, field] =
      /^system\.(crafting\.entries|resources)\.([^.]+)\.([^.]+)$/.exec(path) ?? [];
    const target = root === 'resources' ? resources[key!] : abilities[key ?? ''];
    if (!target || !field) continue;
    if (root === 'resources' && field !== 'max') continue;
    applyDotPathChange(target as unknown as Record<string, unknown>, field, mode, value);
  }
  for (const it of syn.craftingAbilities) {
    if (it.maxSlots !== null) it.maxSlots = Math.max(0, Math.floor(it.maxSlots));
    it.craftableItems.sort((a, b) => (b.batchSize ?? 1) - (a.batchSize ?? 1));
  }
  for (const it of syn.specialResources) {
    it.max = Math.max(0, Math.floor(it.max));
    const value = it.itemUUID ? quantityOf(it.itemUUID) : it.value;
    it.value = Math.max(0, Math.min(it.max, value));
  }
}

const titleOf = (slug: string): string =>
  slug.replace(/-/g, ' ').replace(/^./, (ch) => ch.toUpperCase());

function asPredicate(raw: unknown): RawPredicate {
  return Array.isArray(raw) ? (raw as RawPredicate) : [];
}

function asStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string');
}

/** Names that depend on an answer: `PF2E.Weapon.Base.longsword`, the group of Fighter Weapon Mastery. */
function weaponsText(key: string): { readonly ru: string; readonly en: string } | undefined {
  const base = /^PF2E\.Weapon\.Base\.(.+)$/.exec(key)?.[1];
  if (base) return BASE_WEAPONS.find((w) => w.value === base);
  const [, kind, slug = ''] = /\.FighterWeaponMasteryLegend\.(\w+)\.(.+)$/.exec(key) ?? [];
  const group = (WEAPON_GROUP_LABELS as Readonly<Record<string, { ru: string; en: string }>>)[slug];
  if (!group) return undefined;
  const many = slug === 'brawling' ? group.en : slug === 'knife' ? 'Knives' : `${group.en}s`;
  return kind === 'Advanced'
    ? { ru: `Экзотическое оружие: ${group.ru}`, en: `Advanced ${many}` }
    : { ru: `Простое и воинское оружие: ${group.ru}`, en: `Simple & Martial ${many}` };
}

/** An object that a rule puts on the actor, such as a lore: its rank may be a formula. */
function resolveObject(value: unknown, ctx: RuleValueContext): unknown {
  const { rank } = (value ?? {}) as { rank?: unknown };
  const resolved = interpolatePredicate(value, ctx);
  return typeof rank === 'string'
    ? { ...(resolved as object), rank: resolveRuleNumber(rank, ctx) }
    : resolved;
}

function asDieSize(raw: unknown, fallback: DamageDieSize = 'd6'): DamageDieSize {
  if (typeof raw === 'string' && VALID_DIES.has(raw)) return raw as DamageDieSize;
  return fallback;
}

const damageTypeOf = (raw: unknown, ctx: RuleValueContext): DamageType | null => {
  const type = typeof raw === 'string' ? resolveRuleString(raw, ctx) : '';
  return VALID_DAMAGE_TYPES.has(type) ? (type as DamageType) : null;
};

const damageCategoryOf = (raw: unknown): DamageCategory | null =>
  raw === 'persistent' || raw === 'precision' || raw === 'splash' ? raw : null;

function asDamageType(raw: unknown, fallback: DamageType = 'bludgeoning'): DamageType {
  if (typeof raw === 'string' && VALID_DAMAGE_TYPES.has(raw)) return raw as DamageType;
  return fallback;
}

/** A text value, or the number it stands for when it is a formula. */
function resolveFormulaOrText(raw: string, ctx: RuleValueContext): string | number {
  const formula = resolveRuleNumber(raw, ctx, Number.NaN);
  return /@|\(/.test(raw) && Number.isFinite(formula) ? formula : resolveRuleString(raw, ctx);
}

function addModifier(syn: RuleElementSynthetics, domain: string, mod: Pf2eModifierInput): void {
  let list = syn.modifiers.get(domain);
  if (!list) {
    list = [];
    syn.modifiers.set(domain, list);
  }
  list.push(mod);
}

/** Value that `alterations` give to a granted condition. */
function grantedBadge(alterations: unknown, ctx: RuleValueContext): number | undefined {
  const change = (Array.isArray(alterations) ? alterations : []).find(
    (a: { property?: unknown } | null) => a?.property === 'badge-value',
  ) as { value?: unknown } | undefined;
  const value = change ? resolveRuleNumber(change.value, ctx, Number.NaN) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Evaluates all Rule Elements across actor and active items in strict PF2e phase order.
 */
export function processRuleElements(input: ProcessRuleElementsInput): RuleElementSynthetics {
  const syn = createEmptyRuleSynthetics();
  for (const opt of input.rollOptions) syn.rollOptions.add(opt);

  interface QueuedRule {
    readonly key: RuleElementKey;
    readonly phase: number;
    readonly priority: number;
    readonly order: number;
    readonly source: string;
    readonly batch: RuleElementSourceBatch;
    readonly raw: BaseRuleElementSource;
    readonly selections: Readonly<Record<string, unknown>>;
  }

  const queue: QueuedRule[] = [];
  let order = 0;
  /** Items with an open question: until it is answered, none of their rules work. */
  const waiting = new Set<RuleElementSourceBatch>();

  for (const batch of input.batches) {
    if (batch.selections) {
      for (const [k, v] of Object.entries(batch.selections)) {
        syn.choiceSelections[k] = v;
      }
    }
    for (const rawObj of batch.rules) {
      if (!rawObj || typeof rawObj !== 'object') continue;
      if (rawObj.ignored === true) {
        if (rawObj.key === 'ChoiceSet' && rawObj.allowNoSelection !== true) waiting.add(batch);
        continue;
      }
      const key =
        typeof rawObj.key === 'string'
          ? (RULE_ELEMENT_KEY_ALIASES[rawObj.key] ?? rawObj.key)
          : rawObj.key;
      if (typeof key !== 'string' || !VALID_KEYS.has(key)) {
        if (typeof key === 'string') {
          syn.errors.push({
            key,
            source: batch.source,
            message: `Unknown Rule Element key "${key}".`,
          });
        }
        continue;
      }
      const typedKey = key as RuleElementKey;
      // A rule with an error in it does nothing (`RuleElement.invalid`); its card says what is wrong
      const failures = ruleFailures(rawObj);
      if (failures.length > 0) {
        for (const { path, en } of failures) {
          syn.errors.push({ key, source: batch.source, message: path ? `${path}: ${en}` : en });
        }
        continue;
      }
      queue.push({
        key: typedKey,
        phase: phaseOf(typedKey, rawObj),
        priority: typeof rawObj.priority === 'number' ? rawObj.priority : defaultPriority(rawObj),
        order: order++,
        source: batch.source,
        batch,
        raw: rawObj as BaseRuleElementSource,
        selections: batch.selections ?? {},
      });
    }
  }

  const actorFlags: Record<string, unknown> = {};
  /** Answers typed in by the player, by the flag of the choice. */
  const labels = new Map<RuleElementSourceBatch, Record<string, string>>();
  /** A RollOption suboption chosen on the item: `{item|flags.system.rulesSelections.x}` reads it. */
  const chosenSelections = new Map<RuleElementSourceBatch, Record<string, unknown>>();
  /**
   * `#setFlag(false)` of the reference: an inactive rule writes `null` only when the item has no
   * stored selection (`??= null`) and never overwrites an existing one.
   */
  const recordInactiveSelection = (
    batch: RuleElementSourceBatch,
    flagKey: string,
    selection: string | undefined,
  ): void => {
    if (!selection) return;
    const chosen = chosenSelections.get(batch) ?? {};
    const existing = Object.prototype.hasOwnProperty.call(chosen, flagKey)
      ? chosen[flagKey]
      : batch.selections?.[flagKey];
    if (existing !== undefined && existing !== null) return;
    chosenSelections.set(batch, { ...chosen, [flagKey]: null });
  };
  input.ranks?.sync(syn.rollOptions);
  queue.sort((a, b) => a.phase - b.phase || a.priority - b.priority || a.order - b.order);

  for (const entry of queue) {
    const { key, raw, source, batch } = entry;
    if (waiting.has(batch)) continue;
    const ctx: RuleValueContext = {
      actorLevel: input.actorLevel,
      itemLevel: batch.itemLevel ?? input.actorLevel,
      itemId: batch.itemId,
      itemBadge: batch.itemBadge,
      itemName: batch.itemName,
      itemDescription: batch.itemDescription,
      itemGrants: batch.itemGrants,
      actorFlags,
      extraData: input.actorData ? { actor: input.actorData } : undefined,
      abilities: input.abilities,
      selections: {
        ...syn.choiceSelections,
        ...entry.selections,
        ...chosenSelections.get(batch),
      },
      selectionLabels: labels.get(batch),
    };

    try {
      const predicate = interpolatePredicate(asPredicate(raw.predicate), ctx);

      // Rules whose predicates are checked dynamically at roll-time keep their predicate on the synthetic.
      // Rules that mutate actor state during preparation evaluate their predicate right now against live rollOptions.
      const isPrepTimePredicated =
        key === 'ChoiceSet' ||
        key === 'RollOption' ||
        key === 'GrantItem' ||
        key === 'ActiveEffectLike' ||
        key === 'BattleForm' ||
        key === 'CreatureSize' ||
        key === 'BaseSpeed' ||
        key === 'Sense' ||
        key === 'DexterityModifierCap' ||
        key === 'Immunity' ||
        key === 'Weakness' ||
        key === 'Resistance' ||
        key === 'FastHealing' ||
        key === 'TempHP' ||
        key === 'LoseHitPoints' ||
        key === 'ActorTraits' ||
        key === 'MartialProficiency' ||
        key === 'SpecialStatistic' ||
        key === 'SpecialResource' ||
        key === 'CraftingAbility' ||
        key === 'TokenImage' ||
        key === 'TokenName' ||
        key === 'TokenLight' ||
        key === 'TokenEffectIcon' ||
        key === 'TokenMark';

      const predicatePassed =
        predicate.length === 0 || evaluatePredicate(predicate, syn.rollOptions);
      if (
        isPrepTimePredicated &&
        predicate.length > 0 &&
        !predicatePassed &&
        key !== 'RollOption'
      ) {
        continue;
      }

      const label = isLocalizationKey(raw.label)
        ? resolveRuleString(raw.labelRu ?? raw.labelEn ?? batch.itemName ?? key, ctx, key)
        : resolveRuleString(raw.label ?? raw.labelRu ?? raw.slug ?? key, ctx, key);
      const slug = resolveRuleString(
        raw.slug ?? slugifyPf2e(isLocalizationKey(raw.label) ? raw.label.split('.').pop()! : label),
        ctx,
        slugifyPf2e(key),
      );
      /** Name of the rule in texts for the players: that of its item unless it has its own. */
      const named = ruleText(raw, 'label', ctx, batch.itemName ?? titleOf(slug));

      switch (key) {
        // 1. ChoiceSet
        case 'ChoiceSet': {
          const flag = typeof raw.flag === 'string' && raw.flag ? raw.flag : slug;
          const prompt = resolveRuleString(
            raw.prompt ?? 'PF2E.UI.RuleElements.ChoiceSet.Prompt',
            ctx,
          );
          const rawChoices = Array.isArray(raw.choices) ? raw.choices : [];
          const choices = rawChoices
            .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
            .map((c) => ({
              label: String(c.label ?? c.value ?? ''),
              value: c.value ?? String(c.label ?? ''),
            }));
          const selection = raw.selection ?? entry.selections[flag] ?? null;
          const rollOptionPrefix =
            typeof raw.rollOption === 'string' && raw.rollOption ? raw.rollOption : undefined;
          if (selection === null) {
            if (raw.allowNoSelection !== true) waiting.add(batch);
          } else {
            syn.choiceSelections[flag] = selection;
            if (typeof raw.customLabel === 'string') {
              labels.set(batch, { ...labels.get(batch), [flag]: raw.customLabel });
            }
            if (raw.actorFlag === true) actorFlags[flag] = selection;
            if (rollOptionPrefix && typeof selection !== 'object') {
              // The option of a chosen item got its slug when the item was created
              const isItem = /^(?:Compendium\.|Item\.|slug:)/.test(String(selection));
              syn.rollOptions.add(
                isItem ? rollOptionPrefix : `${rollOptionPrefix}:${String(selection)}`,
              );
            }
          }
          syn.choiceSets.push({
            flag,
            prompt,
            choices,
            selection,
            rollOptionPrefix,
            source,
          });
          break;
        }

        // 2. RollOption
        case 'RollOption': {
          const domain = resolveRuleString(raw.domain ?? 'all', ctx, 'all');
          const option = resolveRuleString(raw.option ?? slug, ctx, slug);
          const toggleable = Boolean(raw.toggleable);
          const flagKey = option ? rollOptionFlagKey(option) : '';
          const rawSuboptions = rollOptionSuboptionList(raw);
          const rawSuboptionValues = rawSuboptions.map(rollOptionSuboptionValue);
          // A failed rule predicate does not create a toggle, but `#setFlag(false)` still runs
          if (!predicatePassed) {
            if (toggleable && option) {
              let initialSelection = typeof raw.selection === 'string' ? raw.selection : undefined;
              if (
                rawSuboptions.length > 0 &&
                (initialSelection === undefined || !rawSuboptionValues.includes(initialSelection))
              ) {
                initialSelection = rawSuboptionValues[0];
              }
              recordInactiveSelection(batch, flagKey, initialSelection);
            }
            break;
          }
          const known = toggleable
            ? syn.rollOptionToggles.find((e) => e.option === option && e.domain === domain)
            : undefined;
          // Rules of one family fill one list of suboptions, and the first of them makes the toggle
          if (raw.mergeable === true && known) break;
          const alwaysActive = toggleable && raw.alwaysActive === true;
          const disabledIf = interpolatePredicate(asPredicate(raw.disabledIf), ctx);
          const enabled =
            disabledIf.length === 0 || !evaluatePredicate(disabledIf, syn.rollOptions);
          const active =
            alwaysActive ||
            (!toggleable
              ? raw.value !== false
              : !enabled && typeof raw.disabledValue === 'boolean'
                ? raw.disabledValue
                : (input.toggles?.[option] ?? raw.value === true));
          const family =
            raw.mergeable === true
              ? [
                  entry,
                  ...queue.filter(
                    (other) =>
                      other !== entry &&
                      other.key === 'RollOption' &&
                      other.raw.mergeable === true &&
                      other.raw.option === raw.option &&
                      (other.raw.domain ?? 'all') === (raw.domain ?? 'all') &&
                      !waiting.has(other.batch) &&
                      evaluatePredicate(
                        interpolatePredicate(asPredicate(other.raw.predicate), ctx),
                        syn.rollOptions,
                      ),
                  ),
                ]
              : [entry];
          const suboptionsOf = (rule: QueuedRule) =>
            rollOptionSuboptionList(rule.raw)
              .filter((s) =>
                evaluatePredicate(
                  interpolatePredicate(asPredicate(s.predicate), ctx),
                  syn.rollOptions,
                ),
              )
              .map((s) => {
                const value = rollOptionSuboptionValue(s);
                const own = { ...ctx, itemId: rule.batch.itemId, itemName: rule.batch.itemName };
                return { value, text: ruleText(s as BaseRuleElementSource, 'label', own, value) };
              });
          const ownSuboptions = suboptionsOf(entry);
          // The rule's own suboptions all failed their predicates: the rule is ignored completely
          if (rawSuboptions.length > 0 && ownSuboptions.length === 0) break;
          const suboptions = [
            ...new Map(family.flatMap(suboptionsOf).map((s) => [s.value, s] as const)).values(),
          ];
          if (suboptions.length === 0 && rawSuboptions.length > 0) break;
          const existingSelection = Object.prototype.hasOwnProperty.call(
            chosenSelections.get(batch) ?? {},
            flagKey,
          )
            ? chosenSelections.get(batch)![flagKey]
            : entry.selections?.[flagKey];
          const selectedSub = pickRollOptionSelection({
            available: suboptions.map((s) => s.value),
            externalSelection: input.suboptionSelections?.[option],
            ruleSelections: family.map((rule) => rule.raw.selection),
            storedSelection: existingSelection,
          });
          if (toggleable && option) {
            if (active) {
              if (selectedSub) {
                chosenSelections.set(batch, {
                  ...chosenSelections.get(batch),
                  [flagKey]: rollOptionFlagValue(selectedSub),
                });
              }
            } else {
              recordInactiveSelection(batch, flagKey, selectedSub);
            }
          }

          if (raw.removeAfterRoll === true && option && batch.itemId) {
            syn.spentByRoll.push({ domain, option, itemId: batch.itemId });
          }
          if (active && option) {
            syn.rollOptions.add(option);
            if (selectedSub) {
              syn.rollOptions.add(`${option}:${selectedSub}`);
            }
          }
          syn.rollOptionToggles.push({
            domain,
            option,
            label,
            text: named,
            toggleable,
            value: active,
            suboptions,
            selectedSuboption: selectedSub,
            placement: typeof raw.placement === 'string' ? raw.placement : 'actions',
            alwaysActive,
            enabled,
            itemId: batch.itemId,
            source,
          });
          break;
        }

        // 4. FlatModifier
        case 'FlatModifier': {
          const selectors = selectorsOf(raw, ctx, 'all');
          const deferred = dependsOnRoll(raw.value);
          const rawType =
            typeof raw.type === 'string' && VALID_MOD_TYPES.has(raw.type)
              ? (raw.type as ModifierType)
              : 'untyped';
          // A modifier of the type "ability" is worth that attribute unless it says otherwise
          const ability =
            typeof raw.ability === 'string' && raw.ability in ctx.abilities
              ? (raw.ability as AttributeSlug)
              : null;
          const limited = (value: number): number => {
            const low =
              raw.min === undefined ? -Infinity : resolveRuleNumber(raw.min, ctx, -Infinity);
            const high =
              raw.max === undefined ? Infinity : resolveRuleNumber(raw.max, ctx, Infinity);
            return Math.max(low, Math.min(high, value));
          };
          const modVal = deferred
            ? 0
            : limited(
                raw.value === undefined && ability
                  ? (ctx.abilities[ability] ?? 0)
                  : resolveRuleNumber(raw.value, ctx, 0),
              );
          const removeAfterRoll = removalOf(raw, ctx);
          const damageType = damageTypeOf(raw.damageType, ctx);
          // Bleed damage is always persistent, splash damage is never doubled
          const damageCategory =
            damageType === 'bleed' ? 'persistent' : damageCategoryOf(raw.damageCategory);
          const critical =
            typeof raw.critical === 'boolean'
              ? raw.critical
              : damageCategory === 'splash'
                ? false
                : null;

          for (const sel of selectors) {
            if (!sel) continue;
            addModifier(syn, sel, {
              slug,
              label: named.ru,
              labelRu: named.ru,
              labelEn: named.en,
              ...(ability ? { ability } : {}),
              ...(raw.force === true ? { force: true } : {}),
              ...(batch.itemId ? { itemId: batch.itemId } : {}),
              ...(removeAfterRoll ? { removeAfterRoll } : {}),
              ...(Array.isArray(raw.tags) ? { tags: asStringArray(raw.tags) } : {}),
              selector: sel,
              modifier: modVal,
              type: rawType,
              predicate,
              stackable: Boolean(raw.stackable),
              damageType,
              damageCategory,
              critical,
              hideIfDisabled: Boolean(raw.hideIfDisabled),
              ...(deferred
                ? { deferred: { value: raw.value, min: raw.min, max: raw.max, context: ctx } }
                : {}),
              source,
            });
          }
          break;
        }

        // 5. AdjustModifier
        case 'AdjustModifier': {
          const selectors = selectorsOf(raw, ctx, 'all');
          const mode = (
            typeof raw.mode === 'string' ? raw.mode : 'override'
          ) as ModifierAdjustmentMode;
          const value = raw.value !== undefined ? resolveRuleNumber(raw.value, ctx) : undefined;
          const suppress = Boolean(raw.suppress || mode === 'suppress');
          const targetSlug = typeof raw.slug === 'string' && raw.slug ? slug : undefined;
          const relabel =
            typeof raw.relabel === 'string' ? ruleText(raw, 'relabel', ctx, named.en) : undefined;
          const damageType = damageTypeOf(raw.damageType, ctx);
          for (const selector of selectors) {
            syn.modifierAdjustments.push({
              slug,
              selector,
              targetSlug,
              ...(relabel ? { relabel } : {}),
              ...(damageType ? { damageType } : {}),
              ...(typeof raw.maxApplications === 'number'
                ? { maxApplications: raw.maxApplications }
                : {}),
              mode,
              value,
              suppress,
              predicate,
              source,
            });
          }
          break;
        }

        // 6. AdjustDegreeOfSuccess
        case 'AdjustDegreeOfSuccess': {
          const selectors = selectorsOf(raw, ctx, 'saving-throw');
          const adjObj =
            typeof raw.adjustment === 'object' && raw.adjustment !== null
              ? (raw.adjustment as Partial<Record<DegreeAdjustmentKey, DegreeAdjustmentAmount>>)
              : {};
          for (const selector of selectors) {
            syn.degreeOfSuccessAdjustments.push({
              label: named,
              selector,
              adjustments: adjObj,
              predicate,
              source,
            });
          }
          break;
        }

        // 7. RollTwice (Fortune / Misfortune)
        case 'RollTwice': {
          const selectors = selectorsOf(raw, ctx, 'check');
          const removeAfterRoll = removalOf(raw, ctx);
          const keep = raw.keep === 'lower' ? 'lower' : 'higher';
          for (const selector of selectors) {
            syn.rollTwice.push({
              selector,
              keep,
              predicate,
              source,
              itemId: batch.itemId,
              removeAfterRoll,
            });
          }
          break;
        }

        // 8. MultipleAttackPenalty (e.g. Flurry Ranger -3/-6 or -2/-4 Agile)
        case 'MultipleAttackPenalty': {
          const value = resolveRuleNumber(raw.value, ctx, -5);
          for (const selector of selectorsOf(raw, ctx, 'attack')) {
            syn.multipleAttackPenalties.push({ selector, value, label: named, predicate, source });
          }
          break;
        }

        // 9. Note
        case 'Note': {
          const text = ruleText(raw, 'text', ctx, '');
          if (!text.ru) break;
          const title = raw.title ? ruleText(raw, 'title', ctx, named.en) : undefined;
          const visibility =
            raw.visibility === 'gm' || raw.visibility === 'owner' ? raw.visibility : undefined;
          const outcome = Array.isArray(raw.outcome)
            ? (raw.outcome as RollNoteEntry['outcome'])
            : undefined;
          for (const selector of selectorsOf(raw, ctx, 'all')) {
            syn.rollNotes.push({ selector, title, text, outcome, visibility, predicate, source });
          }
          break;
        }

        // 10. Strike (Natural / Unarmed / Impulse Strike)
        case 'Strike': {
          // The built-in unarmed attack already is a fist
          if (raw.fist === true) break;
          const named = [raw.label, raw.labelRu].find((l) => typeof l === 'string' && l);
          const strikeSlug =
            typeof raw.slug === 'string' && raw.slug
              ? resolveRuleString(raw.slug, ctx)
              : slugifyPf2e(
                  isLocalizationKey(named)
                    ? String(named).split('.').pop()!
                    : resolveRuleString(named ?? batch.itemName ?? key, ctx),
                );
          const strikeLabel = isLocalizationKey(named)
            ? titleOf(strikeSlug)
            : resolveRuleString(named ?? batch.itemName ?? titleOf(strikeSlug), ctx);
          const dmgObj = (raw.damage as Record<string, unknown> | undefined) ?? {};
          const base = (dmgObj.base as Record<string, unknown> | undefined) ?? dmgObj;
          const dice = Math.max(1, resolveRuleNumber(base.dice ?? 1, ctx, 1));
          const die = asDieSize(base.die, 'd4');
          const damageType = asDamageType(
            resolveRuleString(base.damageType ?? 'bludgeoning', ctx, 'bludgeoning'),
            'bludgeoning',
          );
          const dmgMod =
            base.modifier !== undefined ? resolveRuleNumber(base.modifier, ctx, 0) : undefined;
          const category =
            raw.category === 'simple' || raw.category === 'martial' || raw.category === 'advanced'
              ? raw.category
              : 'unarmed';
          const rangeObj = raw.range as { increment?: number | null } | number | null | undefined;
          const range =
            typeof rangeObj === 'number'
              ? rangeObj
              : rangeObj && rangeObj.increment !== null
                ? resolveRuleNumber(rangeObj.increment, ctx, 5)
                : null;
          syn.strikes.push({
            slug: strikeSlug,
            label: strikeLabel,
            category,
            group: typeof raw.group === 'string' ? resolveRuleString(raw.group, ctx) : 'brawling',
            ability:
              typeof raw.ability === 'string' && raw.ability
                ? (resolveRuleString(raw.ability, ctx) as AttributeSlug)
                : null,
            damage: { dice, die, damageType, modifier: dmgMod },
            range,
            traits: asStringArray(raw.traits).map((t) => t.toLowerCase()),
            attackModifierOverride:
              raw.attackModifier !== undefined && raw.attackModifier !== null
                ? resolveRuleNumber(raw.attackModifier, ctx)
                : undefined,
            ownIfHigher: raw.ownIfHigher !== false,
            baseType: typeof raw.baseType === 'string' ? raw.baseType : null,
            otherTags: asStringArray(raw.otherTags),
            handsHeld: raw.handsHeld === 2 ? 2 : 1,
            graspingAppendage:
              typeof raw.graspingAppendage === 'boolean' ? raw.graspingAppendage : undefined,
            replaceAll: raw.replaceAll === true,
            replaceBasicUnarmed: raw.replaceBasicUnarmed === true,
            img: typeof raw.img === 'string' && raw.img ? raw.img : (batch.itemImg ?? undefined),
            itemId: batch.itemId,
            predicate,
            source,
          });
          break;
        }

        // 11. AdjustStrike
        case 'AdjustStrike': {
          const mode = asChangeMode(raw.mode, 'add');
          const property = (
            typeof raw.property === 'string' ? raw.property : 'traits'
          ) as StrikeAdjustmentEntry['property'];
          const value =
            property === 'range-increment'
              ? resolveRuleNumber(raw.value, ctx, 0)
              : typeof raw.value === 'number'
                ? raw.value
                : resolveRuleString(raw.value ?? '', ctx);
          syn.strikeAdjustments.push({
            mode,
            property,
            value,
            definition: interpolatePredicate(asPredicate(raw.definition), ctx),
            predicate,
            source,
          });
          break;
        }

        // 12. DamageDice
        case 'DamageDice': {
          const damageType = damageTypeOf(raw.damageType, ctx);
          const category = damageType === 'bleed' ? 'persistent' : damageCategoryOf(raw.category);
          const own =
            typeof raw.override === 'object' && raw.override !== null
              ? (raw.override as Readonly<Record<string, unknown>>)
              : null;
          const later = [raw.diceNumber, own?.diceNumber].some(dependsOnRoll);
          const numberOf = (value: unknown): number =>
            dependsOnRoll(value) ? 0 : Math.max(0, Math.trunc(resolveRuleNumber(value ?? 0, ctx)));
          const newType = damageTypeOf(own?.damageType, ctx);
          const override = own && {
            ...(own.upgrade === true ? { upgrade: true } : {}),
            ...(own.downgrade === true ? { downgrade: true } : {}),
            ...(newType ? { damageType: newType } : {}),
            ...(own.diceNumber === undefined ? {} : { diceNumber: numberOf(own.diceNumber) }),
            ...(own.dieSize === undefined
              ? {}
              : { dieSize: asDieSize(resolveRuleString(own.dieSize, ctx)) }),
          };
          for (const selector of selectorsOf(raw, ctx, 'strike-damage')) {
            syn.damageDice.push({
              slug,
              selector,
              label: named,
              diceNumber: numberOf(raw.diceNumber),
              dieSize: raw.dieSize ? asDieSize(resolveRuleString(raw.dieSize, ctx)) : null,
              damageType,
              category,
              critical:
                typeof raw.critical === 'boolean'
                  ? raw.critical
                  : category === 'splash'
                    ? false
                    : null,
              tags: asStringArray(raw.tags),
              hideIfDisabled: raw.hideIfDisabled === true,
              override,
              ...(later
                ? {
                    deferred: {
                      diceNumber: raw.diceNumber,
                      overrideNumber: own?.diceNumber,
                      context: ctx,
                    },
                  }
                : {}),
              predicate: raw.battleForm === true ? [...predicate, 'battle-form'] : predicate,
              source,
            });
          }
          break;
        }

        // 13. DamageAlteration
        case 'DamageAlteration': {
          syn.damageAlterations.push({
            slug: typeof raw.slug === 'string' && raw.slug ? slug : null,
            selectors: selectorsOf(raw, ctx, 'strike-damage'),
            mode: asChangeMode(raw.mode, 'add'),
            property: (typeof raw.property === 'string'
              ? raw.property
              : 'damage-type') as DamageAlterationEntry['property'],
            value: raw.value ?? null,
            context: ctx,
            ...(typeof raw.relabel === 'string'
              ? { relabel: ruleText(raw, 'relabel', ctx, named.en) }
              : {}),
            predicate,
            source,
          });
          break;
        }

        // 14. CriticalSpecialization
        case 'CriticalSpecialization': {
          const part = (value: unknown): Readonly<Record<string, unknown>> | null =>
            typeof value === 'object' && value !== null
              ? (value as Readonly<Record<string, unknown>>)
              : null;
          const dice = part(raw.damageDice);
          const bonus = part(raw.modifier);
          const typed = (own: Readonly<Record<string, unknown>>) => ({
            damageType: damageTypeOf(own.damageType, ctx),
            category: damageCategoryOf(own.category),
          });
          syn.criticalSpecializations.push({
            alternate: raw.alternate === true,
            ...(typeof raw.text === 'string' ? { text: ruleText(raw, 'text', ctx, named.en) } : {}),
            ...(dice
              ? {
                  damageDice: {
                    number: dice.number,
                    faces: Number(dice.faces) || 6,
                    ...typed(dice),
                  },
                }
              : {}),
            ...(bonus
              ? {
                  modifier: {
                    type: (VALID_MOD_TYPES.has(String(bonus.type))
                      ? bonus.type
                      : 'untyped') as ModifierType,
                    value: bonus.value,
                    ...typed(bonus),
                  },
                }
              : {}),
            context: ctx,
            predicate,
            source,
          });
          break;
        }

        // 15–17. Immunity, weakness, resistance
        case 'Immunity':
        case 'Weakness':
        case 'Resistance': {
          const types = (Array.isArray(raw.type) ? raw.type : [raw.type ?? ''])
            .map((t) => resolveRuleString(t, ctx).toLowerCase())
            .filter(Boolean);
          const value = Math.floor(resolveRuleNumber(raw.value, ctx, 0));
          const entriesOf = (list: unknown): IwrException[] =>
            (Array.isArray(list) ? list : []).flatMap((entry: unknown): IwrException[] => {
              if (typeof entry === 'string') return [resolveRuleString(entry, ctx).toLowerCase()];
              const { definition, label } = (entry ?? {}) as Record<string, unknown>;
              return definition
                ? [
                    {
                      definition: interpolatePredicate(asPredicate(definition), ctx),
                      label: String(label ?? ''),
                    },
                  ]
                : [];
            });
          const exceptions = entriesOf(raw.exceptions);
          for (const type of types) {
            const entry = {
              type,
              exceptions,
              ...(raw.mode === 'remove' ? { mode: 'remove' as const } : {}),
              ...(raw.override === true ? { override: true } : {}),
              ...(type === 'custom'
                ? {
                    definition: interpolatePredicate(asPredicate(raw.definition), ctx),
                    label: ruleText(raw, 'label', ctx, named.en),
                  }
                : {}),
              source,
            };
            if (key === 'Immunity') syn.immunities.push(entry);
            else if (value <= 0 && raw.mode !== 'remove') continue;
            else if (key === 'Resistance') {
              syn.resistances.push({ ...entry, value, doubleVs: entriesOf(raw.doubleVs) });
            } else {
              const once = typeof raw.applyOnce === 'boolean' ? { applyOnce: raw.applyOnce } : {};
              syn.weaknesses.push({ ...entry, value, ...once });
            }
          }
          break;
        }

        // 18. FastHealing
        case 'FastHealing': {
          const fhType = raw.type === 'regeneration' ? 'regeneration' : 'fast-healing';
          const value = Math.max(1, resolveRuleNumber(raw.value, ctx, 1));
          const deactivatedBy = asStringArray(raw.deactivatedBy).map((d) => d.toLowerCase());
          syn.fastHealing.push({
            type: fhType,
            value,
            ...(typeof raw.value === 'string' && /^[\dd+\s-]*\dd\d[\dd+\s-]*$/.test(raw.value)
              ? { formula: raw.value }
              : {}),
            deactivatedBy,
            name: named,
            ...(raw.details ? { details: ruleText(raw, 'details', ctx, named.en) } : {}),
            source,
          });
          break;
        }

        // 19. TempHP
        case 'TempHP': {
          const value = Math.max(0, resolveRuleNumber(raw.value, ctx, 0));
          // Our constructor writes a list, the rules data an object
          const list = asStringArray(raw.events);
          const own = (raw.events ?? {}) as { onCreate?: unknown; onTurnStart?: unknown };
          const onTurnStart = own.onTurnStart === true || list.includes('turn-start');
          const onCreate =
            own.onCreate === true ||
            list.includes('immediate') ||
            (own.onCreate === undefined && !onTurnStart);
          if (value > 0) {
            syn.tempHp.push({ value, onCreate, onTurnStart, itemId: batch.itemId, source });
          }
          break;
        }

        case 'LoseHitPoints': {
          const value = Math.trunc(Math.abs(resolveRuleNumber(raw.value, ctx, 0)));
          const recoverable = raw.recoverable !== false;
          if (value > 0) {
            syn.hitPointLosses.push({ value, recoverable, itemId: batch.itemId, source });
          }
          break;
        }

        case 'ActorTraits': {
          const slugs = (list: unknown): string[] =>
            asStringArray(list)
              .map((t) => resolveRuleString(t, ctx).toLowerCase())
              .filter(Boolean);
          for (const trait of slugs(raw.add)) {
            syn.actorTraits.add.add(trait);
            syn.actorTraits.remove.delete(trait);
            syn.rollOptions.add(`self:trait:${trait}`);
          }
          for (const trait of slugs(raw.remove)) {
            syn.actorTraits.remove.add(trait);
            syn.actorTraits.add.delete(trait);
            syn.rollOptions.delete(`self:trait:${trait}`);
          }
          break;
        }

        // Read by the roll itself
        case 'SubstituteRoll': {
          for (const selector of selectorsOf(raw, ctx, 'check')) {
            syn.substituteRolls.push({
              slug,
              label: named,
              selector,
              value: resolveRuleNumber(raw.value, ctx, 0),
              required: raw.required === true,
              effectType: raw.effectType === 'misfortune' ? 'misfortune' : 'fortune',
              predicate,
              source,
              itemId: batch.itemId,
              removeAfterRoll: removalOf(raw, ctx),
            });
          }
          break;
        }

        // 20. DexterityModifierCap
        case 'DexterityModifierCap': {
          const cap = resolveRuleNumber(raw.value, ctx, 0);
          (syn as { dexterityModifierCap: number | null }).dexterityModifierCap =
            syn.dexterityModifierCap === null ? cap : Math.min(syn.dexterityModifierCap, cap);
          break;
        }

        // 21. Aura
        case 'Aura': {
          const steps = Math.ceil(resolveRuleNumber(raw.radius, ctx, 5) / 5) * 5;
          // An aura without a slug has that of its item: unnamed auras of two items are two auras
          const auraSlug = raw.slug ? slug : (batch.itemSlug ?? slug);
          const rawEffects = (Array.isArray(raw.effects) ? raw.effects : []).filter(isObject);
          const helpful = rawEffects.every((effect) => effect.affects !== 'enemies');
          const effects = rawEffects.map((effect): Pf2eAuraEffectEntry => {
            const events = asStringArray(effect.events) as Pf2eAuraEffectEntry['events'];
            return {
              uuid: resolveRuleString(effect.uuid ?? '', ctx),
              affects:
                effect.affects === 'allies' || effect.affects === 'enemies'
                  ? effect.affects
                  : 'all',
              includesSelf:
                typeof effect.includesSelf === 'boolean' ? effect.includesSelf : helpful,
              removeOnExit: effect.removeOnExit !== false,
              events: events.length > 0 ? events : ['enter'],
              predicate: asPredicate(effect.predicate),
            };
          });
          const look = filledFields(
            AURA_APPEARANCE,
            isObject(raw.appearance) ? cleanFields(AURA_APPEARANCE, raw.appearance) : {},
          ) as unknown as Pf2eAuraDefinition['appearance'];
          const texture = look.texture?.src
            ? { ...look.texture, src: resolveRuleString(look.texture.src, ctx) }
            : null;
          const aura: Pf2eAuraDefinition = {
            slug: auraSlug,
            label: raw.label ? label : (batch.itemName ?? label),
            radius: Math.max(5, Math.min(240, steps)),
            traits: [...new Set(asStringArray(raw.traits).map((trait) => trait.toLowerCase()))]
              .filter((trait) => trait !== 'aura')
              .sort(),
            level:
              raw.level === undefined || raw.level === null
                ? null
                : Math.trunc(resolveRuleNumber(raw.level, ctx, input.actorLevel)),
            effects,
            appearance: { ...look, texture: texture?.alpha ? texture : null },
            sources: [source],
          };

          // Another rule with the slug changes the aura that is there, or takes its place
          const at = syn.auras.findIndex((other) => other.slug === auraSlug);
          const existing = syn.auras[at];
          if (!existing) {
            syn.auras.push(aura);
          } else if (raw.mergeExisting === false) {
            syn.auras[at] = aura;
          } else {
            const uuids = new Set(effects.map((effect) => effect.uuid));
            syn.auras[at] = {
              ...existing,
              radius: aura.radius,
              appearance: aura.appearance,
              traits: [...new Set([...existing.traits, ...aura.traits])].sort(),
              effects: [...existing.effects.filter((it) => !uuids.has(it.uuid)), ...effects],
              sources: [...existing.sources, source],
            };
          }
          break;
        }

        // 22. EphemeralEffect
        case 'EphemeralEffect': {
          const uuid = resolveRuleString(raw.uuid ?? '', ctx);
          if (!uuid) break;
          syn.ephemeralEffects.push({
            selectors: selectorsOf(raw, ctx, 'attack-roll'),
            affects: raw.affects === 'origin' ? 'origin' : 'target',
            uuid,
            alterations: Array.isArray(raw.alterations)
              ? raw.alterations.filter(
                  (a): a is Record<string, unknown> => typeof a === 'object' && a !== null,
                )
              : [],
            predicate,
            source,
          });
          break;
        }

        // 23. GrantItem
        case 'GrantItem': {
          const gSlug = resolveRuleString(raw.slug ?? raw.uuid ?? '', ctx);
          if (gSlug) {
            syn.grantedItems.push({
              slug: gSlug,
              uuid: typeof raw.uuid === 'string' ? raw.uuid : undefined,
              allowDuplicate: raw.allowDuplicate !== false,
              inMemoryOnly: raw.inMemoryOnly === true,
              badge: grantedBadge(raw.alterations, ctx),
              source,
            });
          }
          break;
        }

        // 24. ActiveEffectLike
        case 'ActiveEffectLike': {
          const path = resolveRuleString(raw.path ?? '', ctx);
          const mode = (
            typeof raw.mode === 'string' ? raw.mode : 'override'
          ) as ActiveEffectLikeEntry['mode'];
          if (path) {
            const resolvedVal =
              typeof raw.value === 'number' || typeof raw.value === 'boolean'
                ? raw.value
                : typeof raw.value === 'object' && raw.value !== null && 'brackets' in raw.value
                  ? resolveRuleNumber(raw.value, ctx)
                  : typeof raw.value === 'string'
                    ? resolveFormulaOrText(raw.value, ctx)
                    : resolveObject(raw.value, ctx);
            const flag = /^flags\.(?:system|pf2e)\.(.+)$/.exec(path)?.[1];
            if (flag) applyDotPathChange(actorFlags, flag, mode, resolvedVal);
            syn.activeEffectLikes.push({
              path,
              mode,
              value: resolvedVal,
              priority: entry.priority,
              source,
            });
            input.ranks?.change({ path, mode, value: resolvedVal }, syn.rollOptions);
          }
          break;
        }

        // 25. ItemAlteration
        case 'ItemAlteration': {
          // The predicate asks about the altered item, so it is tested with each item
          const itemId =
            typeof raw.itemId === 'string' ? resolveRuleString(raw.itemId, ctx) : undefined;
          const itemType =
            itemId === undefined
              ? resolveRuleString(raw.itemType ?? 'weapon', ctx, 'weapon')
              : null;
          const mode = asChangeMode(raw.mode, 'override');
          const property = resolveRuleString(raw.property ?? 'traits', ctx, 'traits');
          const value =
            typeof raw.value === 'string'
              ? resolveFormulaOrText(raw.value, ctx)
              : typeof raw.value !== 'object' || raw.value === null || Array.isArray(raw.value)
                ? raw.value
                : 'brackets' in raw.value
                  ? resolveRuleNumber(raw.value, ctx)
                  : 'trait' in raw.value && 'annotation' in raw.value
                    ? `${String(raw.value.trait)}-${
                        /^d\d+$/.test(String(raw.value.annotation))
                          ? String(raw.value.annotation)
                          : resolveRuleNumber(raw.value.annotation, ctx)
                      }`
                    : raw.value;
          syn.itemAlterations.push({
            itemType,
            itemId,
            mode,
            property,
            value,
            predicate,
            parentBadge: ctx.itemBadge,
            source,
          });
          break;
        }

        // 26. MartialProficiency
        case 'MartialProficiency': {
          const sameAs = typeof raw.sameAs === 'string' ? raw.sameAs : undefined;
          // A proficiency that follows another one has no rank of its own
          const own = raw.value ?? (sameAs ? 0 : 1);
          const rank = Math.max(0, Math.min(4, resolveRuleNumber(own, ctx, 1))) as ProficiencyRank;
          const cap = PROFICIENCY_RANK_SLUGS.indexOf(raw.maxRank as ProficiencyRankSlug);
          const weapon = weaponsText(resolveRuleString(raw.label ?? '', ctx));
          const entryOf: MartialProficiencyEntry = {
            slug,
            label,
            labelRu: weapon?.ru ?? named.ru,
            labelEn: weapon?.en ?? named.en,
            kind: raw.kind === 'defense' ? 'defense' : 'attack',
            rank,
            definition: interpolatePredicate(asPredicate(raw.definition), ctx),
            sameAs,
            ...(cap > 0 ? { maxRank: cap as ProficiencyRank } : {}),
            visible: raw.visible !== false,
            source,
          };
          syn.martialProficiencies.push(entryOf);
          input.ranks?.addMartial(entryOf, syn.rollOptions);
          break;
        }

        // 27. SpecialStatistic
        case 'SpecialStatistic': {
          const statType =
            raw.type === 'simple' || raw.type === 'check' || raw.type === 'attack-roll'
              ? raw.type
              : raw.itemCasting
                ? 'attack-roll'
                : 'check';
          const attribute = ATTRIBUTE_ABBREVIATIONS.find((a) => a === raw.attribute) ?? null;
          const base =
            typeof raw.baseModifier === 'object' && raw.baseModifier !== null
              ? Object.entries(raw.baseModifier)
              : [['mod', raw.baseModifier] as const];
          const baseModifier = Object.fromEntries(
            base
              .filter(([, value]) => value !== undefined && value !== null)
              .map(([key, value]) => [key, resolveRuleNumber(value, ctx)]),
          ) as RuleElementSynthetics['specialStatistics'][number]['baseModifier'];
          const casting = raw.itemCasting as
            { predicate?: unknown; tradition?: unknown } | undefined;
          syn.specialStatistics.push({
            slug,
            label,
            labelRu: named.ru,
            labelEn: named.en,
            type: statType,
            extends: typeof raw.extends === 'string' && raw.extends ? raw.extends : null,
            attribute,
            baseModifier,
            ...(casting
              ? {
                  itemCasting: {
                    predicate: interpolatePredicate(asPredicate(casting.predicate), ctx),
                    tradition: typeof casting.tradition === 'string' ? casting.tradition : null,
                  },
                }
              : {}),
            source,
          });
          break;
        }

        // 28. SpecialResource
        case 'SpecialResource': {
          const max = Math.max(0, Math.floor(resolveRuleNumber(raw.max ?? 1, ctx, 1)));
          const known = syn.specialResources.find((it) => it.slug === slug);
          if (known) {
            known.max = Math.max(known.max, max);
            break;
          }
          syn.specialResources.push({
            slug,
            labelRu: raw.labelRu ? named.ru : (RESOURCE_NAMES_RU[slug] ?? named.ru),
            labelEn: named.en,
            value:
              raw.value === undefined || raw.value === null
                ? Number.POSITIVE_INFINITY
                : resolveRuleNumber(raw.value, ctx, 0),
            max,
            level:
              raw.level === undefined || raw.level === null
                ? null
                : resolveRuleNumber(raw.level, ctx),
            itemUUID: typeof raw.itemUUID === 'string' && raw.itemUUID ? raw.itemUUID : null,
            renews: raw.renew !== false,
            source,
          });
          break;
        }

        // 29. CraftingAbility
        case 'CraftingAbility':
          addCraftingAbility(syn, raw, ctx, input.actorLevel, batch.itemName, source);
          break;

        // 30. BattleForm
        case 'BattleForm': {
          const ov =
            (raw.overrides as Record<string, unknown> | undefined) ??
            (raw as Record<string, unknown>);
          const acObj = ov.armorClass as
            { modifier?: unknown; ignoreCheckPenalty?: boolean } | number | undefined;
          const ac =
            typeof acObj === 'number' ? acObj : resolveRuleNumber(acObj?.modifier ?? 16, ctx, 16);
          const tempHp = resolveRuleNumber(ov.tempHP ?? raw.tempHP ?? 0, ctx, 0);
          const rawSize =
            typeof ov.size === 'string' && VALID_SIZES.has(ov.size)
              ? (ov.size as CreatureSize)
              : null;
          const speeds: Partial<Record<SpeedType, number>> = {};
          const rawSpeeds = (ov.speeds as Record<string, unknown> | undefined) ?? {};
          for (const [spKey, spVal] of Object.entries(rawSpeeds)) {
            if (VALID_SPEEDS.has(spKey)) {
              speeds[spKey as SpeedType] = Math.max(0, resolveRuleNumber(spVal, ctx, 0));
            }
          }
          const senses: Array<{
            readonly type: string;
            readonly acuity: SenseAcuity;
            readonly range: number | null;
          }> = [];
          const rawSenses = ov.senses;
          if (rawSenses && typeof rawSenses === 'object' && !Array.isArray(rawSenses)) {
            for (const [sType, sConf] of Object.entries(rawSenses as Record<string, unknown>)) {
              const conf = (sConf as Record<string, unknown> | null) ?? {};
              senses.push({
                type: sType,
                acuity:
                  conf.acuity === 'imprecise' || conf.acuity === 'vague' ? conf.acuity : 'precise',
                range: typeof conf.range === 'number' ? conf.range : null,
              });
            }
          }
          const skills: Record<string, number> = {};
          const rawSkills = (ov.skills as Record<string, unknown> | undefined) ?? {};
          for (const [sk, sv] of Object.entries(rawSkills)) {
            const val =
              typeof sv === 'object' && sv !== null && 'modifier' in sv
                ? resolveRuleNumber((sv as Record<string, unknown>).modifier, ctx, 0)
                : resolveRuleNumber(sv, ctx, 0);
            skills[sk] = val;
          }
          const strikes: BattleFormStrikeSpec[] = [];
          const rawStrikes = (ov.strikes as Record<string, unknown> | undefined) ?? {};
          for (const [stSlug, stRaw] of Object.entries(rawStrikes)) {
            if (!stRaw || typeof stRaw !== 'object') continue;
            const sObj = stRaw as Record<string, unknown>;
            const dmg = (sObj.damage as Record<string, unknown> | undefined) ?? {};
            strikes.push({
              slug: stSlug,
              label: resolveRuleString(sObj.label ?? stSlug, ctx, stSlug),
              modifier: resolveRuleNumber(sObj.modifier ?? 0, ctx, 0),
              damage: {
                dice: Math.max(1, resolveRuleNumber(dmg.dice ?? 1, ctx, 1)),
                die: asDieSize(dmg.die ?? 'd8', 'd8'),
                damageType: asDamageType(dmg.damageType ?? 'bludgeoning'),
                modifier: resolveRuleNumber(dmg.modifier ?? 0, ctx, 0),
              },
              traits: asStringArray(sObj.traits).map((t) => t.toLowerCase()),
              range: typeof sObj.range === 'number' ? sObj.range : null,
            });
          }

          (syn as { battleForm: BattleFormState | null }).battleForm = {
            label,
            ac,
            acModifierCheckOwnBonus: raw.ownModifier !== false,
            tempHp,
            size: rawSize,
            speeds,
            senses,
            skills,
            strikes,
            ownUnarmedModifierBonus: resolveRuleNumber(raw.ownUnarmedModifierBonus ?? 0, ctx, 0),
            canCast: Boolean(raw.canCast),
            canSpeak: Boolean(raw.canSpeak),
            hasHands: Boolean(raw.hasHands),
            source,
          };
          syn.rollOptions.add('self:effect:polymorph');
          syn.rollOptions.add('self:effect:battle-form');
          if (tempHp > 0) {
            syn.tempHp.push({
              value: tempHp,
              onCreate: true,
              onTurnStart: false,
              itemId: batch.itemId,
              source,
            });
          }
          break;
        }

        // 31. CreatureSize
        case 'CreatureSize': {
          const val = resolveRuleString(raw.value ?? '', ctx);
          if (VALID_SIZES.has(val)) {
            (syn as { sizeOverride: CreatureSize | null }).sizeOverride = val as CreatureSize;
          }
          break;
        }

        // 32. BaseSpeed
        case 'BaseSpeed': {
          const spType = resolveRuleString(raw.selector ?? 'land', ctx, 'land').replace(
            /-speed$/,
            '',
          );
          if (VALID_SPEEDS.has(spType)) {
            syn.baseSpeeds.push({
              type: spType as SpeedType,
              value: raw.value,
              force: raw.force === true,
              context: ctx,
              source,
            });
          }
          break;
        }

        // 33. Sense
        case 'Sense': {
          const selector = resolveRuleString(raw.selector ?? 'darkvision', ctx, 'darkvision');
          const acuity: SenseAcuity =
            raw.acuity === 'imprecise' || raw.acuity === 'vague' ? raw.acuity : 'precise';
          const range =
            raw.range !== undefined && raw.range !== null
              ? resolveRuleNumber(raw.range, ctx, 30)
              : null;
          syn.senses.push({ selector, acuity, range, source });
          break;
        }

        // 34. TokenImage
        case 'TokenImage': {
          const changes = syn.tokenOverrides as {
            -readonly [
              K in keyof RuleElementSynthetics['tokenOverrides']
            ]: RuleElementSynthetics['tokenOverrides'][K];
          };
          const image = resolveRuleString(raw.value ?? '', ctx);
          const ring = isObject(raw.ring) ? raw.ring : {};
          const subject = isObject(ring.subject) ? ring.subject : {};
          const subjectImage = resolveRuleString(subject.texture ?? '', ctx);
          if (image) {
            changes.image = image;
            if (typeof raw.tint === 'string') changes.tint = raw.tint;
            if (typeof raw.scale === 'number') changes.scale = raw.scale;
          }
          if (subjectImage) {
            const colors = isObject(ring.colors) ? ring.colors : {};
            const plain = PLAIN_TOKEN.ring;
            changes.ring = {
              enabled: true,
              subjectSrc: subjectImage,
              subjectScale: typeof subject.scale === 'number' ? subject.scale : 1,
              ringColor: typeof colors.ring === 'string' ? colors.ring : plain.ringColor,
              backgroundColor:
                typeof colors.background === 'string' ? colors.background : plain.backgroundColor,
              effects: typeof ring.effects === 'number' ? ring.effects : 1,
            };
          }
          if (!image && !subjectImage) {
            throw new Error('either a texture source or subject texture must be provided');
          }
          if (typeof raw.alpha === 'number') changes.alpha = raw.alpha;
          break;
        }

        // 35. TokenName
        case 'TokenName': {
          const name = resolveRuleString(raw.value ?? '', ctx);
          if (name) {
            (syn.tokenOverrides as { name?: string }).name = name;
          }
          break;
        }

        // 36. TokenLight
        case 'TokenLight': {
          const light = filledFields(
            TOKEN_LIGHT,
            isObject(raw.value) ? cleanFields(TOKEN_LIGHT, raw.value) : {},
          );
          const kind = isObject(light.animation) ? light.animation : {};
          const hex = resolveRuleString(light.color ?? '', ctx);
          (
            syn.tokenOverrides as { light?: RuleElementSynthetics['tokenOverrides']['light'] }
          ).light = {
            ...PLAIN_TOKEN.light,
            ...light,
            // The light of a token of the rule replaces the whole of its own light
            bright: Math.max(0, resolveRuleNumber(light.bright, ctx, 0)),
            dim: Math.max(0, resolveRuleNumber(light.dim, ctx, 0)),
            color: /^#[0-9a-f]{6}$/i.test(hex) ? hex : null,
            animation: {
              type: LIGHT_ANIMATION_TYPES.find((type) => type === kind.type) ?? 'none',
              speed: Number(kind.speed ?? 5),
              intensity: Number(kind.intensity ?? 5),
              reverse: kind.reverse === true,
            },
          } as TokenDocument['light'];
          break;
        }

        // 37. TokenEffectIcon
        case 'TokenEffectIcon': {
          const img = resolveRuleString(raw.value ?? '', ctx);
          syn.tokenOverrides.effectIcons.push({ slug, img, label });
          break;
        }

        // 38. TokenMark (Hunt Prey, Exploit Vulnerability, etc.)
        case 'TokenMark': {
          const targetTokenId = resolveRuleString(raw.targetTokenId ?? raw.uuid ?? '', ctx);
          if (slug) {
            (
              syn.tokenOverrides.marks as Array<{
                slug: string;
                targetTokenId: string;
                label: string;
              }>
            ).push({ slug, targetTokenId, label });
            if (
              targetTokenId &&
              input.targetTokenId &&
              targetTokenId.endsWith(input.targetTokenId)
            ) {
              syn.rollOptions.add(`target:mark:${slug}`);
            }
          }
          break;
        }
      }
    } catch (err) {
      syn.errors.push({
        key,
        source,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  finishCrafting(syn, input.quantityOf ?? (() => 0));
  return syn;
}
