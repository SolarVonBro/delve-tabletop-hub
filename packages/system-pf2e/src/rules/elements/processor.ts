import {
  CREATURE_SIZES,
  DAMAGE_TYPES,
  SAVE_TYPES,
  SPEED_TYPES,
  slugifyPf2e,
  type AttributeSlug,
  type CreatureSize,
  type DamageCategory,
  type DamageType,
  type ProficiencyRank,
  type SaveType,
  type SenseAcuity,
  type SpeedType,
} from '../../constants/index.js';
import {
  MODIFIER_TYPES,
  evaluatePredicate,
  type ModifierType,
  type Pf2eModifierInput,
  type RawPredicate,
} from '../modifiers/index.js';
import {
  RULE_ELEMENT_KEYS,
  RULE_ELEMENT_KEY_ALIASES,
  createEmptyRuleSynthetics,
  type ActiveEffectLikeEntry,
  type BaseRuleElementSource,
  type BattleFormState,
  type BattleFormStrikeSpec,
  type DegreeAdjustmentAmount,
  type DegreeAdjustmentKey,
  type ModifierAdjustmentMode,
  type Pf2eAuraEffectEntry,
  type Pf2eAuraSaveConfig,
  type RollNoteEntry,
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
  readonly itemImg?: string | null;
  /** Counter value of an effect. */
  readonly itemBadge?: number;
  readonly rules: readonly Record<string, unknown>[];
  readonly selections?: Readonly<Record<string, string | number>>;
}

export interface ProcessRuleElementsInput {
  readonly actorLevel: number;
  readonly abilities: Readonly<Record<string, number>>;
  readonly rollOptions: ReadonlySet<string>;
  readonly toggles?: Readonly<Record<string, boolean>>;
  readonly suboptionSelections?: Readonly<Record<string, string>>;
  readonly batches: readonly RuleElementSourceBatch[];
  /** System data that formulas may read (`@actor.attributes.hp.max`). */
  readonly actorData?: Readonly<Record<string, unknown>>;
}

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

const isLocalizationKey = (value: unknown): boolean =>
  typeof value === 'string' && /^(?:PF2E|SF2E|TYPES)\./.test(value);

/** Rules about an attack name `@weapon`, which exists only while that attack is prepared. */
const WEAPON_REFERENCE = /[@{]weapon[.|]/;
const VALID_MOD_TYPES = new Set<string>(MODIFIER_TYPES);
const VALID_DAMAGE_TYPES = new Set<string>(DAMAGE_TYPES);
const VALID_SIZES = new Set<string>(CREATURE_SIZES);
const VALID_SPEEDS = new Set<string>(SPEED_TYPES);
const VALID_SAVES = new Set<string>(SAVE_TYPES);
const VALID_DIES = new Set<string>(['d4', 'd6', 'd8', 'd10', 'd12']);

const DEFAULT_PRIORITY_BY_KEY: Record<RuleElementKey, number> = {
  ChoiceSet: 5,
  RollOption: 10,
  Suboption: 12,
  GrantItem: 15,
  ActiveEffectLike: 20,
  ItemAlteration: 25,
  BattleForm: 30,
  ActorTraits: 51,
  CreatureSize: 35,
  BaseSpeed: 36,
  Sense: 37,
  DexterityModifierCap: 38,
  MartialProficiency: 40,
  SpecialStatistic: 42,
  SpecialResource: 44,
  CraftingAbility: 45,
  FlatModifier: 50,
  AdjustModifier: 55,
  AdjustDegreeOfSuccess: 56,
  RollTwice: 57,
  SubstituteRoll: 57,
  MultipleAttackPenalty: 58,
  Strike: 60,
  AdjustStrike: 62,
  DamageDice: 64,
  DamageAlteration: 66,
  CriticalSpecialization: 68,
  Note: 70,
  Immunity: 75,
  Weakness: 76,
  Resistance: 77,
  FastHealing: 78,
  TempHP: 79,
  LoseHitPoints: 79,
  Aura: 82,
  EphemeralEffect: 84,
  TokenImage: 90,
  TokenName: 91,
  TokenLight: 92,
  TokenEffectIcon: 93,
  TokenMark: 94,
};

const titleOf = (slug: string): string =>
  slug.replace(/-/g, ' ').replace(/^./, (ch) => ch.toUpperCase());

function asPredicate(raw: unknown): RawPredicate {
  return Array.isArray(raw) ? (raw as RawPredicate) : [];
}

function asStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string');
}

function asDieSize(raw: unknown, fallback: DamageDieSize = 'd6'): DamageDieSize {
  if (typeof raw === 'string' && VALID_DIES.has(raw)) return raw as DamageDieSize;
  return fallback;
}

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

/**
 * Evaluates all Rule Elements across actor and active items in strict PF2e phase order.
 */
export function processRuleElements(input: ProcessRuleElementsInput): RuleElementSynthetics {
  const syn = createEmptyRuleSynthetics();
  for (const opt of input.rollOptions) syn.rollOptions.add(opt);

  interface QueuedRule {
    readonly key: RuleElementKey;
    readonly priority: number;
    readonly order: number;
    readonly source: string;
    readonly batch: RuleElementSourceBatch;
    readonly raw: BaseRuleElementSource;
    readonly selections: Readonly<Record<string, string | number>>;
  }

  const queue: QueuedRule[] = [];
  let order = 0;

  for (const batch of input.batches) {
    if (batch.selections) {
      for (const [k, v] of Object.entries(batch.selections)) {
        syn.choiceSelections[k] = v;
      }
    }
    for (const rawObj of batch.rules) {
      if (!rawObj || typeof rawObj !== 'object') continue;
      if (rawObj.ignored === true) continue;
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
      const priority =
        typeof rawObj.priority === 'number' ? rawObj.priority : DEFAULT_PRIORITY_BY_KEY[typedKey];
      queue.push({
        key: typedKey,
        priority,
        order: order++,
        source: batch.source,
        batch,
        raw: rawObj as BaseRuleElementSource,
        selections: batch.selections ?? {},
      });
    }
  }

  const actorFlags: Record<string, unknown> = {};
  queue.sort((a, b) => a.priority - b.priority || a.order - b.order);

  for (const entry of queue) {
    const { key, raw, source, batch } = entry;
    const ctx: RuleValueContext = {
      actorLevel: input.actorLevel,
      itemLevel: batch.itemLevel ?? input.actorLevel,
      itemId: batch.itemId,
      itemBadge: batch.itemBadge,
      actorFlags,
      extraData: input.actorData ? { actor: input.actorData } : undefined,
      abilities: input.abilities,
      selections: { ...syn.choiceSelections, ...entry.selections },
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

      if (
        isPrepTimePredicated &&
        predicate.length > 0 &&
        !evaluatePredicate(predicate, syn.rollOptions)
      ) {
        continue;
      }

      const label = resolveRuleString(raw.label ?? raw.labelRu ?? raw.slug ?? key, ctx, key);
      const slug = resolveRuleString(raw.slug ?? slugifyPf2e(label), ctx, slugifyPf2e(key));

      switch (key) {
        // 1. ChoiceSet
        case 'ChoiceSet': {
          const flag = typeof raw.flag === 'string' && raw.flag ? raw.flag : slug;
          const prompt = resolveRuleString(raw.prompt ?? label, ctx, label);
          const rawChoices = Array.isArray(raw.choices) ? raw.choices : [];
          const choices = rawChoices
            .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
            .map((c) => ({
              label: String(c.label ?? c.value ?? ''),
              value: (typeof c.value === 'number' || typeof c.value === 'string'
                ? c.value
                : String(c.label ?? '')) as string | number,
            }));
          const rawSelection =
            raw.selection !== undefined && raw.selection !== null
              ? (raw.selection as string | number)
              : (syn.choiceSelections[flag] ?? choices[0]?.value ?? null);
          const rollOptionPrefix =
            typeof raw.rollOption === 'string' && raw.rollOption ? raw.rollOption : undefined;
          if (rawSelection !== null) {
            syn.choiceSelections[flag] = rawSelection;
            if (rollOptionPrefix) {
              syn.rollOptions.add(`${rollOptionPrefix}:${rawSelection}`);
            }
          }
          syn.choiceSets.push({
            flag,
            prompt,
            choices,
            selection: rawSelection,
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
          const defaultVal = raw.value !== false;
          const active =
            toggleable &&
            input.toggles &&
            Object.prototype.hasOwnProperty.call(input.toggles, option)
              ? Boolean(input.toggles[option])
              : defaultVal;
          const rawSubs = Array.isArray(raw.suboptions) ? raw.suboptions : [];
          const suboptions = rawSubs
            .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null)
            .map((s) => ({
              label: String(s.label ?? s.value ?? ''),
              value: String(s.value ?? ''),
            }));
          const selectedSub =
            input.suboptionSelections?.[option] ??
            (typeof raw.selection === 'string' ? raw.selection : suboptions[0]?.value);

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
            toggleable,
            value: active,
            suboptions,
            selectedSuboption: selectedSub,
            source,
          });
          break;
        }

        // 3. Suboption
        case 'Suboption': {
          const option = resolveRuleString(raw.option ?? 'stance', ctx);
          const value = resolveRuleString(raw.value ?? slug, ctx);
          if (option && value) {
            syn.suboptions.push({ option, value, label, predicate, source });
            if (input.suboptionSelections?.[option] === value) {
              syn.rollOptions.add(`${option}:${value}`);
            }
          }
          break;
        }

        // 4. FlatModifier
        case 'FlatModifier': {
          const selectors = Array.isArray(raw.selector)
            ? raw.selector.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'all', ctx, 'all')];
          const ofWeapon = WEAPON_REFERENCE.test(JSON.stringify(raw.value ?? null));
          const modVal = ofWeapon ? 0 : resolveRuleNumber(raw.value, ctx, 0);
          const rawType =
            typeof raw.type === 'string' && VALID_MOD_TYPES.has(raw.type)
              ? (raw.type as ModifierType)
              : 'untyped';
          const damageType =
            typeof raw.damageType === 'string' && VALID_DAMAGE_TYPES.has(raw.damageType)
              ? (raw.damageType as DamageType)
              : null;
          const damageCategory =
            raw.damageCategory === 'persistent' ||
            raw.damageCategory === 'precision' ||
            raw.damageCategory === 'splash'
              ? (raw.damageCategory as DamageCategory)
              : null;
          const critical = typeof raw.critical === 'boolean' ? raw.critical : null;

          for (const sel of selectors) {
            if (!sel) continue;
            addModifier(syn, sel, {
              slug,
              label,
              labelRu: typeof raw.labelRu === 'string' ? raw.labelRu : undefined,
              labelEn: typeof raw.labelEn === 'string' ? raw.labelEn : undefined,
              selector: sel,
              modifier: modVal,
              type: rawType,
              predicate,
              stackable: Boolean(raw.stackable),
              damageType,
              damageCategory,
              critical,
              hideIfDisabled: Boolean(raw.hideIfDisabled),
              ...(ofWeapon ? { weaponValue: { value: raw.value, context: ctx } } : {}),
              source,
            });
          }
          break;
        }

        // 5. AdjustModifier
        case 'AdjustModifier': {
          const selectors = Array.isArray(raw.selector)
            ? raw.selector.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'all', ctx, 'all')];
          const mode = (
            typeof raw.mode === 'string' ? raw.mode : 'override'
          ) as ModifierAdjustmentMode;
          const value = raw.value !== undefined ? resolveRuleNumber(raw.value, ctx) : undefined;
          const suppress = Boolean(raw.suppress || mode === 'suppress');
          const targetSlug =
            typeof raw.relabel === 'string'
              ? raw.relabel
              : typeof raw.slug === 'string'
                ? raw.slug
                : undefined;
          for (const selector of selectors) {
            syn.modifierAdjustments.push({
              slug,
              selector,
              targetSlug,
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
          const selectors = Array.isArray(raw.selector)
            ? raw.selector.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'saving-throw', ctx, 'saving-throw')];
          const adjObj =
            typeof raw.adjustment === 'object' && raw.adjustment !== null
              ? (raw.adjustment as Partial<Record<DegreeAdjustmentKey, DegreeAdjustmentAmount>>)
              : {};
          for (const selector of selectors) {
            syn.degreeOfSuccessAdjustments.push({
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
          const selectors = Array.isArray(raw.selector)
            ? raw.selector.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'd20', ctx, 'd20')];
          const keep = raw.keep === 'lower' ? 'lower' : 'higher';
          for (const selector of selectors) {
            syn.rollTwice.push({ selector, keep, predicate, source });
          }
          break;
        }

        // 8. MultipleAttackPenalty (e.g. Flurry Ranger -3/-6 or -2/-4 Agile)
        case 'MultipleAttackPenalty': {
          const selector = resolveRuleString(raw.selector ?? 'strike-attack-roll', ctx);
          const value = resolveRuleNumber(raw.value, ctx, -5);
          syn.multipleAttackPenalties.push({ selector, value, label, predicate, source });
          break;
        }

        // 9. Note
        case 'Note': {
          const selectors = Array.isArray(raw.selector)
            ? raw.selector.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'all', ctx, 'all')];
          const text = resolveRuleString(raw.text ?? label, ctx);
          const title =
            typeof raw.title === 'string' ? resolveRuleString(raw.title, ctx) : undefined;
          const outcome = Array.isArray(raw.outcome)
            ? (raw.outcome as RollNoteEntry['outcome'])
            : undefined;
          for (const selector of selectors) {
            syn.rollNotes.push({ selector, title, text, outcome, predicate, source });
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
          const die = asDieSize(base.die ?? 'd6', 'd6');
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
          const rangeObj = raw.range as { increment?: number } | number | null | undefined;
          const range =
            typeof rangeObj === 'number'
              ? rangeObj
              : typeof rangeObj?.increment === 'number'
                ? rangeObj.increment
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
          const selectors = Array.isArray(raw.selector)
            ? raw.selector.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'strike-damage', ctx, 'strike-damage')];
          const diceNumber = resolveRuleNumber(raw.diceNumber ?? 1, ctx, 1);
          const dieSize = raw.dieSize ? asDieSize(resolveRuleString(raw.dieSize, ctx), 'd6') : null;
          const rawDmgType = raw.damageType ? resolveRuleString(raw.damageType, ctx) : null;
          const damageType =
            rawDmgType && VALID_DAMAGE_TYPES.has(rawDmgType) ? (rawDmgType as DamageType) : null;
          const category =
            raw.category === 'persistent' ||
            raw.category === 'precision' ||
            raw.category === 'splash'
              ? (raw.category as DamageCategory)
              : null;
          const critical = typeof raw.critical === 'boolean' ? raw.critical : null;
          for (const selector of selectors) {
            syn.damageDice.push({
              slug,
              selector,
              label,
              diceNumber,
              dieSize,
              damageType,
              category,
              critical,
              predicate,
              source,
            });
          }
          break;
        }

        // 13. DamageAlteration
        case 'DamageAlteration': {
          const selectors = Array.isArray(raw.selectors)
            ? raw.selectors.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'strike-damage', ctx, 'strike-damage')];
          const mode = (typeof raw.mode === 'string' ? raw.mode : 'override') as
            'override' | 'upgrade' | 'downgrade' | 'add' | 'remove';
          const property = (typeof raw.property === 'string' ? raw.property : 'damage-type') as
            'dice-faces' | 'dice-number' | 'damage-type' | 'tags';
          const value =
            typeof raw.value === 'number' ? raw.value : resolveRuleString(raw.value ?? '', ctx);
          syn.damageAlterations.push({ selectors, mode, property, value, predicate, source });
          break;
        }

        // 14. CriticalSpecialization
        case 'CriticalSpecialization': {
          syn.criticalSpecializations.push({
            text: typeof raw.text === 'string' ? resolveRuleString(raw.text, ctx) : undefined,
            alternate: Boolean(raw.alternate),
            predicate,
            source,
          });
          break;
        }

        // 15. Immunity
        case 'Immunity': {
          const types = Array.isArray(raw.type)
            ? raw.type.map((t) => resolveRuleString(t, ctx))
            : [resolveRuleString(raw.type ?? '', ctx)];
          const exceptions = asStringArray(raw.exceptions).map((e) => e.toLowerCase());
          for (const type of types) {
            if (type) syn.immunities.push({ type: type.toLowerCase(), exceptions, source });
          }
          break;
        }

        // 16. Weakness
        case 'Weakness': {
          const types = Array.isArray(raw.type)
            ? raw.type.map((t) => resolveRuleString(t, ctx))
            : [resolveRuleString(raw.type ?? '', ctx)];
          const value = Math.max(0, resolveRuleNumber(raw.value, ctx, 0));
          const exceptions = asStringArray(raw.exceptions).map((e) => e.toLowerCase());
          for (const type of types) {
            if (type && value > 0) {
              syn.weaknesses.push({ type: type.toLowerCase(), value, exceptions, source });
            }
          }
          break;
        }

        // 17. Resistance
        case 'Resistance': {
          const types = Array.isArray(raw.type)
            ? raw.type.map((t) => resolveRuleString(t, ctx))
            : [resolveRuleString(raw.type ?? '', ctx)];
          const value = Math.max(0, resolveRuleNumber(raw.value, ctx, 0));
          const exceptions = asStringArray(raw.exceptions).map((e) => e.toLowerCase());
          const doubleVs = asStringArray(raw.doubleVs).map((e) => e.toLowerCase());
          for (const type of types) {
            if (type && value > 0) {
              syn.resistances.push({
                type: type.toLowerCase(),
                value,
                exceptions,
                doubleVs,
                source,
              });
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
            deactivatedBy,
            details: typeof raw.details === 'string' ? raw.details : undefined,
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
          syn.substituteRolls.push({
            slug,
            label,
            selector: resolveRuleString(raw.selector ?? 'check', ctx, 'check'),
            value: resolveRuleNumber(raw.value, ctx, 0),
            required: raw.required === true,
            effectType:
              raw.effectType === 'fortune' || raw.effectType === 'misfortune'
                ? raw.effectType
                : null,
            predicate,
            source,
          });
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
          const radius = Math.max(5, resolveRuleNumber(raw.radius, ctx, 10));
          const traits = asStringArray(raw.traits).map((t) => t.toLowerCase());
          const level =
            raw.level !== undefined ? resolveRuleNumber(raw.level, ctx, input.actorLevel) : null;
          const rawEffects = Array.isArray(raw.effects) ? raw.effects : [];
          const effects: Pf2eAuraEffectEntry[] = rawEffects
            .filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null)
            .map((e) => {
              const rawSave = e.save as Record<string, unknown> | undefined;
              let save: Pf2eAuraSaveConfig | undefined;
              if (rawSave && typeof rawSave === 'object') {
                const st =
                  typeof rawSave.saveType === 'string' && VALID_SAVES.has(rawSave.saveType)
                    ? (rawSave.saveType as SaveType)
                    : 'will';
                const dc = resolveRuleNumber(rawSave.dc, ctx, 15);
                const onFailure =
                  typeof rawSave.onFailure === 'object' && rawSave.onFailure !== null
                    ? {
                        slug: String((rawSave.onFailure as Record<string, unknown>).slug ?? ''),
                        value:
                          typeof (rawSave.onFailure as Record<string, unknown>).value === 'number'
                            ? ((rawSave.onFailure as Record<string, unknown>).value as number)
                            : undefined,
                      }
                    : undefined;
                const onCriticalFailure =
                  typeof rawSave.onCriticalFailure === 'object' &&
                  rawSave.onCriticalFailure !== null
                    ? {
                        slug: String(
                          (rawSave.onCriticalFailure as Record<string, unknown>).slug ?? '',
                        ),
                        value:
                          typeof (rawSave.onCriticalFailure as Record<string, unknown>).value ===
                          'number'
                            ? ((rawSave.onCriticalFailure as Record<string, unknown>)
                                .value as number)
                            : undefined,
                      }
                    : undefined;
                save = {
                  saveType: st,
                  dc,
                  onFailure,
                  onCriticalFailure,
                  immunityOnSuccess: rawSave.immunityOnSuccess !== false,
                  immunityDurationSeconds:
                    typeof rawSave.immunityDurationSeconds === 'number'
                      ? rawSave.immunityDurationSeconds
                      : 86400,
                };
              }

              const affects = e.affects === 'allies' || e.affects === 'enemies' ? e.affects : 'all';
              const evList = asStringArray(e.events);
              return {
                slug: String(e.slug ?? e.uuid ?? 'aura-effect'),
                label: typeof e.label === 'string' ? e.label : undefined,
                value: typeof e.value === 'number' ? e.value : undefined,
                affects,
                includesSelf: Boolean(e.includesSelf),
                removeOnExit: e.removeOnExit !== false,
                events: (evList.length > 0 ? evList : ['enter']) as (
                  'enter' | 'turn-start' | 'turn-end'
                )[],
                predicate: asPredicate(e.predicate),
                save,
              };
            });

          const app = (raw.appearance as Record<string, unknown> | undefined) ?? {};
          const borderObj = (app.border as Record<string, unknown> | undefined) ?? {};
          const highlightObj = (app.highlight as Record<string, unknown> | undefined) ?? {};
          const borderColor = String(borderObj.color ?? app.borderColor ?? '#c9b07a');
          const fillColor = String(highlightObj.color ?? app.fillColor ?? borderColor);
          const fillOpacity =
            typeof highlightObj.alpha === 'number'
              ? highlightObj.alpha
              : typeof app.fillOpacity === 'number'
                ? app.fillOpacity
                : 0.16;
          const borderStyle =
            app.borderStyle === 'dashed' ||
            app.borderStyle === 'pulse' ||
            app.borderStyle === 'runic'
              ? app.borderStyle
              : 'pulse';
          const visibility =
            app.visibility === 'gm' || app.visibility === 'owner' || app.visibility === 'hover'
              ? app.visibility
              : 'all';

          syn.auras.push({
            slug,
            label,
            radius,
            traits,
            level,
            effects,
            appearance: { borderColor, fillColor, fillOpacity, borderStyle, visibility },
            wallsBlock: raw.wallsBlock !== false,
            predicate,
            source,
          });
          break;
        }

        // 22. EphemeralEffect
        case 'EphemeralEffect': {
          const selectors = Array.isArray(raw.selectors)
            ? raw.selectors.map((s) => resolveRuleString(s, ctx))
            : [resolveRuleString(raw.selector ?? 'attack-roll', ctx, 'attack-roll')];
          const affects =
            raw.affects === 'origin' || raw.affects === 'self' ? raw.affects : 'target';
          const effSlug = resolveRuleString(raw.slug ?? raw.uuid ?? 'off-guard', ctx, 'off-guard');
          const value = raw.value !== undefined ? resolveRuleNumber(raw.value, ctx) : undefined;
          syn.ephemeralEffects.push({
            selectors,
            affects,
            slug: effSlug,
            value,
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
              allowDuplicate: Boolean(raw.allowDuplicate),
              onDeleteActions:
                raw.onDeleteActions === 'cascade' ||
                raw.onDeleteActions === 'detach' ||
                raw.onDeleteActions === 'restrict'
                  ? raw.onDeleteActions
                  : undefined,
              predicate,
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
                    : raw.value;
            const flag = /^flags\.(?:system|pf2e)\.(.+)$/.exec(path)?.[1];
            if (flag) applyDotPathChange(actorFlags, flag, mode, resolvedVal);
            syn.activeEffectLikes.push({
              path,
              mode,
              value: resolvedVal,
              priority: entry.priority,
              source,
            });
          }
          break;
        }

        // 25. ItemAlteration
        case 'ItemAlteration': {
          // The predicate asks about the altered item, so it is tested with each item
          const itemId =
            typeof raw.itemId === 'string' ? resolveRuleString(raw.itemId, ctx) : undefined;
          const itemType =
            itemId === undefined ? resolveRuleString(raw.itemType ?? 'weapon', ctx, 'weapon') : null;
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
          syn.itemAlterations.push({ itemType, itemId, mode, property, value, predicate, source });
          break;
        }

        // 26. MartialProficiency
        case 'MartialProficiency': {
          const rank = Math.max(
            0,
            Math.min(4, resolveRuleNumber(raw.value ?? 1, ctx, 1)),
          ) as ProficiencyRank;
          syn.martialProficiencies.push({
            slug,
            label,
            rank,
            definition: asPredicate(raw.definition),
            sameAs: typeof raw.sameAs === 'string' ? raw.sameAs : undefined,
            source,
          });
          break;
        }

        // 27. SpecialStatistic
        case 'SpecialStatistic': {
          const statType = raw.type === 'simple' || raw.type === 'attack-roll' ? raw.type : 'check';
          const attribute = (
            typeof raw.attribute === 'string' ? raw.attribute : 'con'
          ) as AttributeSlug;
          const rank = Math.max(
            0,
            Math.min(4, resolveRuleNumber(raw.rank ?? 1, ctx, 1)),
          ) as ProficiencyRank;
          const baseModifier =
            raw.baseModifier !== undefined ? resolveRuleNumber(raw.baseModifier, ctx) : undefined;
          syn.specialStatistics.push({
            slug,
            label,
            type: statType,
            attribute,
            rank,
            baseModifier,
            source,
          });
          break;
        }

        // 28. SpecialResource
        case 'SpecialResource': {
          const max = Math.max(0, resolveRuleNumber(raw.max ?? 1, ctx, 1));
          const value = Math.min(max, Math.max(0, resolveRuleNumber(raw.value ?? max, ctx, max)));
          const level = raw.level !== undefined ? resolveRuleNumber(raw.level, ctx) : undefined;
          syn.specialResources.push({ slug, label, value, max, level, source });
          break;
        }

        // 29. CraftingAbility
        case 'CraftingAbility': {
          const maxSlots = Math.max(0, resolveRuleNumber(raw.maxSlots ?? 4, ctx, 4));
          const maxItemLevel = Math.max(
            1,
            resolveRuleNumber(raw.maxItemLevel ?? input.actorLevel, ctx, input.actorLevel),
          );
          const bs = (raw.batchSizes as { default?: number; other?: number } | undefined) ?? {};
          syn.craftingAbilities.push({
            slug,
            label,
            isAlchemical: raw.isAlchemical !== false,
            maxSlots,
            maxItemLevel,
            batchSizes: { default: bs.default ?? 2, other: bs.other ?? 1 },
            source,
          });
          break;
        }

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
          const spType = resolveRuleString(raw.selector ?? 'land', ctx, 'land').replace(/-speed$/, '');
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
          const img = resolveRuleString(raw.value ?? '', ctx);
          if (img) {
            (syn.tokenOverrides as { image?: string; scale?: number }).image = img;
            if (typeof raw.scale === 'number') {
              (syn.tokenOverrides as { scale?: number }).scale = raw.scale;
            }
          }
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
          const val = (raw.value as Record<string, unknown> | undefined) ?? raw;
          const bright = Math.max(0, resolveRuleNumber(val.bright ?? 20, ctx, 20));
          const dim = Math.max(bright, resolveRuleNumber(val.dim ?? bright * 2, ctx, bright * 2));
          (
            syn.tokenOverrides as { light?: RuleElementSynthetics['tokenOverrides']['light'] }
          ).light = {
            bright,
            dim,
            color: typeof val.color === 'string' ? val.color : null,
            alpha: typeof val.alpha === 'number' ? val.alpha : 0.5,
          };
          break;
        }

        // 37. TokenEffectIcon
        case 'TokenEffectIcon': {
          const img = resolveRuleString(raw.value ?? '', ctx);
          (
            syn.tokenOverrides.effectIcons as Array<{ slug: string; img: string; label: string }>
          ).push({
            slug,
            img,
            label,
          });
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
            syn.rollOptions.add(`self:mark:${slug}`);
            if (targetTokenId) {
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

  return syn;
}
