import { OWNERSHIP_LEVELS, type ActorDocument } from '@delve/shared';
import {
  ATTRIBUTE_LABELS,
  SAVE_LABELS,
  SAVE_TYPES,
  SPEED_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  slugifyLoreSkill,
  slugifyPf2e,
  type CreatureSize,
  type SaveType,
  type AttributeSlug,
  type SkillSlug,
  type Rarity,
} from '../constants/index.js';
import type { IwrProfile } from '../damage/iwr.js';
import { rec } from '../hud/shared.js';
import {
  applyModifierAdjustments,
  mergeIwrWithSynthetics,
  processRuleElements,
  type Pf2eAuraDefinition,
  type RuleElementSynthetics,
} from '../rules/elements/index.js';
import {
  addShieldOptions,
  buildRollOptions,
  collectBySelector,
  evaluatePredicate,
  inspectStatistic,
  type Pf2eModifierInput,
  type RawPredicate,
  setHitPointOptions,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import {
  NpcSystemSchema,
  type LoreSystemData,
  type NpcSkillData,
  type NpcSystemData,
  type SpellcastingEntrySystemData,
  type Pf2eCustomModifierData,
  type Pf2eSenseEntry,
} from '../schemas/index.js';
import {
  applyActorTraits,
  registerConditionModifiers,
  type DomainModifiers,
  type Pf2ePrepareOptions,
  type PreparedShieldSummary,
} from './prepareCharacter.js';
import {
  bulkItemOf,
  calculateInventoryBulk,
  isPhysicalItem,
  type InventoryBulkSummary,
} from '../inventory/index.js';
import { heldShield, shieldState } from './defenses.js';
import { bulkLimits, encumberedIcon, imposeEncumbered, withModifiers } from './encumbrance.js';
import { preparePf2eItem } from './prepareItem.js';
import { creatureKnowledge, type CreatureKnowledge } from './recallKnowledge.js';
import { traitImmunities } from './traitImmunities.js';
import type { DyingLimits } from '../combat/dying.js';
import {
  addMemoryConditions,
  applyActiveEffectLikes,
  collectRuleBatches,
  conditionValues,
  dyingLimits,
  effectOptions,
  trackedOptions,
} from './ruleBatches.js';
import {
  npcAttackOf,
  prepareNpcStrike,
  type NpcStrikeSetup,
  type PreparedNpcStrike,
} from './npcStrikes.js';
import { selectBaseSpeed } from './strikeRules.js';

export type NpcAdjustment = 'normal' | 'weak' | 'elite';

export interface NpcAdjustmentDeltas {
  readonly adjustment: NpcAdjustment;
  readonly levelDelta: number;
  readonly statDelta: number;
  readonly damageDelta: number;
  readonly limitedDamageDelta: number;
  readonly hpDelta: number;
}

/**
 * Exact PF2e Remaster GM Core Weak (−1) and Elite (+1) Template Adjustments:
 * - Elite:
 *   - Level: <= 0 -> +2; >= 1 -> +1
 *   - AC, Attacks, DCs, Saves, Perception, Skills: +2
 *   - Strike Damage: +2 (+4 for limited-use abilities)
 *   - HP: base level <= 1 -> +10; 2..4 -> +15; 5..19 -> +20; 20+ -> +30
 * - Weak:
 *   - Level: === 1 -> -2 (becomes -1); otherwise -> -1
 *   - AC, Attacks, DCs, Saves, Perception, Skills: -2
 *   - Strike Damage: -2 (-4 for limited-use abilities)
 *   - HP: base level <= 0 -> 0; 1..2 -> -10; 3..5 -> -15; 6..20 -> -20; 21+ -> -30
 */
export function calculateNpcAdjustmentDeltas(
  baseLevel: number,
  adjustment: NpcAdjustment,
): NpcAdjustmentDeltas {
  if (adjustment === 'normal') {
    return {
      adjustment,
      levelDelta: 0,
      statDelta: 0,
      damageDelta: 0,
      limitedDamageDelta: 0,
      hpDelta: 0,
    };
  }

  const lv = Math.trunc(baseLevel);

  if (adjustment === 'elite') {
    const levelDelta = lv <= 0 ? 2 : 1;
    const hpDelta = lv <= 1 ? 10 : lv <= 4 ? 15 : lv <= 19 ? 20 : 30;
    return {
      adjustment,
      levelDelta,
      statDelta: 2,
      damageDelta: 2,
      limitedDamageDelta: 4,
      hpDelta,
    };
  }

  // Weak template
  const levelDelta = lv === 1 ? -2 : -1;
  const hpDelta = lv <= 0 ? 0 : lv <= 2 ? -10 : lv <= 5 ? -15 : lv <= 20 ? -20 : -30;
  return {
    adjustment,
    levelDelta,
    statDelta: -2,
    damageDelta: -2,
    limitedDamageDelta: -4,
    hpDelta,
  };
}

/**
 * `system` of a creature with another adjustment: its hit points move together with their maximum
 * (`NPCPF2e#applyAdjustment`).
 */
export function withNpcAdjustment(
  system: Record<string, unknown>,
  adjustment: NpcAdjustment,
): Record<string, unknown> {
  const { details, attributes } = NpcSystemSchema.parse(system);
  const deltaOf = (it: NpcAdjustment) => calculateNpcAdjustmentDeltas(details.level, it).hpDelta;
  const value = attributes.hp.value - deltaOf(details.adjustment) + deltaOf(adjustment);
  return {
    ...system,
    details: { ...(system.details as object | undefined), adjustment },
    attributes: {
      ...(system.attributes as object | undefined),
      hp: { ...attributes.hp, value: Math.max(0, value) },
    },
  };
}

/** Id for the spells of a creature without a spellcasting entry. */
export const NO_ENTRY = 'none';

export interface NpcSpellcasting {
  readonly entryId: string;
  readonly spellAttack: RollInspectionReport;
  readonly spellDC: RollInspectionReport;
  readonly counteract: RollInspectionReport;
}

/** What the stat block says about a skill besides its number. */
export interface NpcSkillInfo {
  readonly labelRu: string;
  readonly labelEn: string;
  /** Item of a lore. */
  readonly itemId?: string;
  readonly note: string;
  /** Modifiers of the special cases: what the skill would be with them now. */
  readonly special: readonly { readonly label: string; readonly modifier: number }[];
}

export interface TroopThreshold {
  readonly hp: number;
  readonly segments: number;
}

/**
 * Matches Foundry `thresholds.findLast((t) => t.hp >= currentHp)`:
 * returns the active segment bracket for the troop's current hit points.
 */
export function troopThresholdForHp(
  thresholds: readonly TroopThreshold[],
  currentHp: number,
): TroopThreshold | null {
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (thresholds[i]!.hp >= currentHp) return thresholds[i]!;
  }
  return thresholds[0] ?? null;
}

/** True when `actor` is an NPC with the `troop` trait and at least 3 max HP (`hp.thresholds !== null`). */
export function isTroopNpc(actor: ActorDocument | null | undefined): boolean {
  if (actor?.type !== 'npc') return false;
  const derived = actor.system.derived as { thresholds?: readonly unknown[] } | undefined;
  if (Array.isArray(derived?.thresholds)) return derived.thresholds.length > 0;
  const traits = (actor.system.traits as { value?: unknown } | undefined)?.value;
  const maxHp = Number(
    (actor.system.attributes as { hp?: { max?: unknown } } | undefined)?.hp?.max ?? 0,
  );
  return Array.isArray(traits) && traits.includes('troop') && maxHp >= 3;
}

export interface NpcDerivedData {
  readonly baseLevel: number;
  readonly effectiveLevel: number;
  readonly adjustment: NpcAdjustment;
  readonly adjustmentDeltas: NpcAdjustmentDeltas;
  readonly maxHp: number;
  /** What the maximum consists of. */
  readonly maxHpReport: RollInspectionReport;
  readonly currentHp: number;
  /** Hit points at which a troop loses a part of itself. */
  readonly thresholds: readonly TroopThreshold[];
  readonly ac: RollInspectionReport;
  readonly perception: RollInspectionReport;
  readonly saves: Record<SaveType, RollInspectionReport>;
  /** Skills and lores the stat block names. */
  readonly skills: Record<string, RollInspectionReport>;
  readonly skillInfo: Record<string, NpcSkillInfo>;
  /** The other core skills: the creature uses its attribute. */
  readonly otherSkills: Partial<Record<SkillSlug, RollInspectionReport>>;
  /** With those that rules give. */
  readonly senses: readonly Pf2eSenseEntry[];
  readonly speeds: Record<string, number>;
  readonly speedReports: Record<string, RollInspectionReport>;
  readonly spellDC: number | null;
  readonly spellAttack: number | null;
  /** Both with the conditions and rules that change them, for every spellcasting entry. */
  readonly spellcasting: readonly NpcSpellcasting[];
  readonly knowledge: CreatureKnowledge;
  readonly rarity: Rarity;
  readonly effectiveSize: CreatureSize;
  /** Traits after `ActorTraits` rules. */
  readonly traits: readonly string[];
  readonly strikes: readonly PreparedNpcStrike[];
  /** Its load; the limits are those of its Strength. */
  readonly bulk: InventoryBulkSummary;
  /** The weight of the gear made it encumbered: nobody put the condition on it. */
  readonly encumbered: boolean;
  readonly tokenOverrides: RuleElementSynthetics['tokenOverrides'];
  readonly iwr: IwrProfile;
  readonly shield: PreparedShieldSummary | null;
  readonly hardness: number;
  readonly dying: DyingLimits;
  /** Vitality harms it and void heals it. */
  readonly negativeHealing: boolean;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
  readonly domainModifiers: DomainModifiers;
}

interface SkillSource extends NpcSkillData {
  readonly slug: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly itemId?: string;
}

/** Skills of the stat block and its lores; of two lores with one name the better counts. */
function skillSources(sys: NpcSystemData, items: ActorDocument['items']): SkillSource[] {
  const core = SKILL_SLUGS.flatMap((slug) => {
    const stored = sys.skills[slug];
    const { ru, en } = SKILL_DEFINITIONS[slug];
    return stored ? [{ ...stored, slug, labelRu: ru, labelEn: en }] : [];
  });
  const lores = new Map<string, SkillSource>();
  for (const item of items) {
    if (item.type !== 'lore') continue;
    const { slug: own, mod } = item.system as unknown as LoreSystemData;
    const slug = slugifyLoreSkill(own || item.name);
    if ((lores.get(slug)?.base ?? -Infinity) >= mod) continue;
    lores.set(slug, {
      slug,
      labelRu: item.name,
      labelEn: item.name,
      itemId: item.id,
      base: mod,
      note: '',
      special: [],
    });
  }
  return [...core, ...lores.values()];
}

/** Slugs of the modifiers for special cases of a skill. */
export const SKILL_VARIANT = 'variant-';
/** Roll option of a check with a special case: its number in the list follows. */
export const SKILL_CASE_OPTION = 'skill-variant:';

function toMod(raw: Pf2eCustomModifierData, source: string): Pf2eModifierInput {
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
    source: raw.source ?? source,
  };
}

/** A creature with no side of its own is with the party when a player owns it (`NPCPF2e#prepareBaseData`). */
const isOwnedBySomebody = ({ ownership }: ActorDocument): boolean =>
  [ownership.default, ...Object.values(ownership.users)].some(
    (level) => (level ?? 0) >= OWNERSHIP_LEVELS.OWNER,
  );

/**
 * Prepares derived statistics for an NPC / Creature (`npc`) actor,
 * applying Weak (−1) / Elite (+1) templates non-destructively from base stats,
 * resolving conditions & modifiers through the Roll Inspector, and scaling strikes & Recall Knowledge DC.
 */
export function prepareNpcData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
): ActorDocument {
  const parsed: NpcSystemData = NpcSystemSchema.parse(actor.system ?? {});
  const sourceSys: NpcSystemData =
    rec(actor.system.details).alliance === undefined && isOwnedBySomebody(actor)
      ? { ...parsed, details: { ...parsed.details, alliance: 'party' } }
      : parsed;
  let sys = sourceSys;
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));

  const deltas = calculateNpcAdjustmentDeltas(sys.details.level, sys.details.adjustment);
  const effectiveLevel = sys.details.level + deltas.levelDelta;

  const domainMap = new Map<string, Pf2eModifierInput[]>();
  const addMod = (m: Pf2eModifierInput): void => {
    const d = m.selector ?? 'all';
    let list = domainMap.get(d);
    if (!list) {
      list = [];
      domainMap.set(d, list);
    }
    list.push(m);
  };

  for (const cm of sys.customModifiers) addMod(toMod(cm, 'npc'));

  const activeConditions: Record<string, number | boolean> = { ...sys.conditions };
  for (const item of preparedItems) {
    if (item.type === 'condition' && item.system.active !== false) {
      const slug =
        typeof item.system.slug === 'string' && item.system.slug
          ? item.system.slug
          : slugifyPf2e(item.name);
      const valObj = item.system.value as { isValued?: boolean; value?: number | null } | undefined;
      activeConditions[slug] =
        valObj?.isValued && typeof valObj.value === 'number' ? valObj.value : true;
    }
  }
  const written = sys.attributes.iwr;
  const ownIwr: IwrProfile = {
    ...written,
    immunities: [...written.immunities, ...traitImmunities(sys.traits.value, written.immunities)],
  };
  const npcImmuneSet = new Set(ownIwr.immunities.map((im) => im.type.toLowerCase()));
  if (npcImmuneSet.size > 0) {
    for (const cKey of Object.keys(activeConditions)) {
      if (npcImmuneSet.has(cKey.toLowerCase())) delete activeConditions[cKey];
    }
  }
  const ruleBatches = collectRuleBatches({
    source: `npc:${actor.name}`,
    level: effectiveLevel,
    rules: sys.rules,
    items: preparedItems,
  });
  const optionsNow = (): Set<string> =>
    buildRollOptions({
      self: {
        type: 'npc',
        level: effectiveLevel,
        size: sys.traits.size,
        traits: sys.traits.value,
        conditions: activeConditions,
        shield: shieldState(heldShield(preparedItems), []),
        hp: sys.attributes.hp,
      },
      toggles: { ...sys.rollOptionToggles, ...options.toggles },
      extra: [
        ...(options.extraRollOptions ?? []),
        ...trackedOptions(preparedItems),
        ...effectOptions(preparedItems),
      ],
    });
  const runRules = (rollOptions: ReadonlySet<string>): RuleElementSynthetics =>
    processRuleElements({
      actorLevel: effectiveLevel,
      abilities: sys.abilities,
      rollOptions,
      toggles: { ...sys.rollOptionToggles, ...options.toggles },
      targetTokenId: options.targetTokenId,
      batches: ruleBatches,
      actorData: {
        attributes: { ...sys.attributes, hp: { ...sys.attributes.hp } },
        conditions: conditionValues(activeConditions),
      },
    });
  addMemoryConditions(ruleBatches, activeConditions, npcImmuneSet, () => runRules(optionsNow()));
  const carried = preparedItems.filter(isPhysicalItem).map(bulkItemOf);
  const encumbered = imposeEncumbered(activeConditions, options.encumbrance, npcImmuneSet, () => {
    const rollOptions = optionsNow();
    const { modifiers, activeEffectLikes, sizeOverride } = runRules(rollOptions);
    const own = structuredClone(sys);
    applyActiveEffectLikes(own, activeEffectLikes);
    return calculateInventoryBulk(carried, own.coins, own.abilities.str, {
      size: sizeOverride ?? own.traits.size,
      ...bulkLimits(withModifiers(domainMap, modifiers), rollOptions, activeEffectLikes),
    }).isEncumbered;
  });
  const { drainedValue } = registerConditionModifiers(activeConditions, domainMap);

  const drainedHpPenalty = drainedValue > 0 ? Math.max(1, effectiveLevel) * drainedValue : 0;

  const baseRollOptions = optionsNow();
  const synthetics = runRules(baseRollOptions);
  if (encumbered) synthetics.tokenOverrides.effectIcons.push(encumberedIcon());
  const rollOptions = new Set<string>(baseRollOptions);
  for (const opt of synthetics.rollOptions) rollOptions.add(opt);
  for (const trait of synthetics.actorTraits.remove) rollOptions.delete(`self:trait:${trait}`);
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addMod({ ...mod, selector: domain });
  }
  const changedSys = structuredClone(sys);
  // Vitality harms the undead and void heals them; a rule may say so about anybody
  const vitals = Object.assign(changedSys.attributes.hp, {
    negativeHealing: sys.traits.value.includes('undead'),
  });
  applyActiveEffectLikes(changedSys, synthetics.activeEffectLikes);
  changedSys.traits.value = applyActorTraits(changedSys.traits.value, synthetics);
  sys = changedSys;
  const { negativeHealing } = vitals;
  if (negativeHealing) rollOptions.add('self:negative-healing');
  const shield = shieldState(heldShield(preparedItems), synthetics.activeEffectLikes);
  if (shield) addShieldOptions(rollOptions, shield);
  const effectiveSize = synthetics.sizeOverride ?? sys.traits.size;
  const mergedIwr = mergeIwrWithSynthetics(ownIwr, synthetics);
  const adjusted = (selector: string, mods: readonly Pf2eModifierInput[]): Pf2eModifierInput[] =>
    applyModifierAdjustments(selector, mods, synthetics.modifierAdjustments, rollOptions);

  const templateLabels =
    sys.details.adjustment === 'elite'
      ? { ru: 'Шаблон: Элитный', en: 'Elite Adjustment' }
      : { ru: 'Шаблон: Слабый', en: 'Weak Adjustment' };
  const templateMod = (selector: string, modifier: number): Pf2eModifierInput[] =>
    modifier !== 0
      ? [
          {
            slug: `npc-template-${sys.details.adjustment}`,
            label: templateLabels.ru,
            labelRu: templateLabels.ru,
            labelEn: templateLabels.en,
            selector,
            type: 'untyped',
            modifier,
            stackable: true,
          },
        ]
      : [];
  const makeTemplateMod = (selector: string): Pf2eModifierInput[] =>
    templateMod(selector, deltas.statDelta);
  const flat = (slug: string, ru: string, en: string, modifier: number): Pf2eModifierInput => ({
    slug,
    label: ru,
    labelRu: ru,
    labelEn: en,
    type: 'untyped',
    modifier,
    stackable: true,
  });

  const maxHpReport = inspectStatistic(
    'hp',
    'ОЗ',
    [
      flat('npc-base-hp', 'Базовые ОЗ', 'Base HP', sys.attributes.hp.max),
      ...templateMod('hp', deltas.hpDelta),
      ...adjusted('hp', collectBySelector(domainMap, 'hp')),
      ...(drainedHpPenalty > 0 ? [flat('drained', 'Истощён', 'Drained', -drainedHpPenalty)] : []),
    ],
    rollOptions,
  );
  const maxHp = Math.max(1, maxHpReport.totalModifier);
  const currentHp = Math.min(sys.attributes.hp.value, maxHp);
  setHitPointOptions(rollOptions, { value: currentHp, max: maxHp, temp: sys.attributes.hp.temp });
  const thresholds: TroopThreshold[] =
    sys.traits.value.includes('troop') && maxHp >= 3
      ? [
          { hp: maxHp, segments: 4 },
          { hp: Math.floor((maxHp * 2) / 3), segments: 3 },
          { hp: Math.floor(maxHp / 3), segments: 2 },
        ]
      : [];

  const acReport = inspectStatistic(
    'ac',
    'Класс Брони',
    [
      {
        slug: 'npc-base-ac',
        label: 'Базовый КБ',
        labelRu: 'Базовый КБ',
        labelEn: 'Base AC',
        type: 'untyped',
        modifier: sys.attributes.ac,
        stackable: true,
      },
      ...makeTemplateMod('ac'),
      ...adjusted('ac', collectBySelector(domainMap, 'ac')),
    ],
    rollOptions,
    { baseValue: 0 },
  );

  const perceptionReport = inspectStatistic(
    'perception',
    'Внимание',
    [
      {
        slug: 'npc-base-perception',
        label: 'Базовое Внимание',
        labelRu: 'Базовое Внимание',
        labelEn: 'Base Perception',
        type: 'untyped',
        modifier: sys.attributes.perception,
        stackable: true,
      },
      ...makeTemplateMod('perception'),
      ...adjusted('perception', collectBySelector(domainMap, 'perception')),
    ],
    rollOptions,
  );

  const saves = {} as Record<SaveType, RollInspectionReport>;
  for (const save of SAVE_TYPES) {
    saves[save] = inspectStatistic(
      save,
      SAVE_LABELS[save].ru,
      [
        {
          slug: `npc-base-${save}`,
          label: `Баз. ${SAVE_LABELS[save].ru}`,
          labelRu: `Баз. ${SAVE_LABELS[save].ru}`,
          labelEn: `Base ${SAVE_LABELS[save].en}`,
          type: 'untyped',
          modifier: sys.attributes.saves[save],
          stackable: true,
        },
        ...makeTemplateMod(save),
        ...adjusted(save, collectBySelector(domainMap, save)),
      ],
      rollOptions,
    );
  }

  const skillReport = (
    { slug, labelRu, base, special }: Pick<SkillSource, 'slug' | 'labelRu' | 'base' | 'special'>,
    attribute: AttributeSlug,
  ): RollInspectionReport => {
    const { ru, en } = ATTRIBUTE_LABELS[attribute];
    const own: Pf2eModifierInput[] =
      base === null
        ? [
            {
              ...flat(attribute, ru, en, sys.abilities[attribute]),
              type: 'ability',
              ability: attribute,
            },
          ]
        : [
            flat(`npc-base-skill-${slug}`, 'Базовое значение', 'Base Modifier', base),
            ...makeTemplateMod(slug),
            ...special.flatMap((it, i): Pf2eModifierInput[] =>
              it.predicate.length > 0
                ? [
                    {
                      ...flat(`${SKILL_VARIANT}${i}`, it.label, it.label, it.base - base),
                      predicate: it.predicate as RawPredicate,
                      hideIfDisabled: true,
                    },
                  ]
                : [],
            ),
          ];
    const selectorOptions = { attribute };
    return inspectStatistic(
      slug,
      labelRu,
      [...own, ...adjusted(slug, collectBySelector(domainMap, slug, selectorOptions))],
      rollOptions,
      { selectorOptions },
    );
  };
  const skills: Record<string, RollInspectionReport> = {};
  const skillInfo: Record<string, NpcSkillInfo> = {};
  for (const source of skillSources(sys, preparedItems)) {
    const { slug, labelRu, labelEn, itemId, note, special, base } = source;
    const report = skillReport(source, SKILL_DEFINITIONS[slug as SkillSlug]?.attribute ?? 'int');
    skills[slug] = report;
    const active = report.appliedModifiers
      .filter((m) => m.slug.startsWith(SKILL_VARIANT))
      .reduce((sum, m) => sum + m.modifier, 0);
    const other = report.totalModifier - active - (base ?? 0);
    skillInfo[slug] = {
      labelRu,
      labelEn,
      ...(itemId ? { itemId } : {}),
      note,
      special:
        base === null ? [] : special.map((it) => ({ label: it.label, modifier: it.base + other })),
    };
  }
  const otherSkills: Partial<Record<SkillSlug, RollInspectionReport>> = {};
  for (const slug of SKILL_SLUGS) {
    if (skills[slug]) continue;
    const { ru, attribute } = SKILL_DEFINITIONS[slug];
    otherSkills[slug] = skillReport({ slug, labelRu: ru, base: null, special: [] }, attribute);
  }

  const strikeSetup: NpcStrikeSetup = {
    items: preparedItems,
    synthetics,
    rollOptions,
    domainMap,
    damageDelta: deltas.damageDelta,
    extraModifiers: makeTemplateMod('strike-attack-roll'),
  };
  const strikes: PreparedNpcStrike[] = [
    ...preparedItems
      .filter((it) => it.type === 'melee')
      .map((it) => prepareNpcStrike(it, strikeSetup)),
    // Attacks of `Strike` rules become NPC attacks; the last rule with a slug wins
    ...[...new Map(synthetics.strikes.map((s) => [s.slug, s] as const)).values()]
      .filter((s) => evaluatePredicate(s.predicate, rollOptions))
      .map((s) =>
        prepareNpcStrike(
          npcAttackOf(s, {
            abilities: sys.abilities,
            level: effectiveLevel,
            baseLevel: sys.details.level,
            size: effectiveSize,
          }),
          strikeSetup,
          s,
        ),
      ),
  ];

  // Derive NPC speeds respecting `speed` / `<type>-speed` modifiers (e.g. Encumbered -10 ft)
  const rawSpeedObj = (sys.attributes.speed ?? {}) as Record<string, unknown>;
  const speeds: Record<string, number> = {};
  const speedReports: Record<string, RollInspectionReport> = {};
  for (const st of SPEED_TYPES) {
    const own = Number(rawSpeedObj[st] ?? 0);
    const { value: baseVal, fromLand } = selectBaseSpeed(
      st,
      Number.isFinite(own) ? own : 0,
      synthetics.baseSpeeds,
      speeds.land ?? 0,
    );
    if (baseVal <= 0) continue;
    const spMods = adjusted(
      `${st}-speed`,
      fromLand ? (domainMap.get(`${st}-speed`) ?? []) : collectBySelector(domainMap, `${st}-speed`),
    );
    const report = inspectStatistic(
      `${st}-speed`,
      st,
      [flat('npc-base-speed', 'Базовая скорость', 'Base Speed', baseVal), ...spMods],
      rollOptions,
    );
    speedReports[st] = report;
    speeds[st] = Math.max(5, report.totalModifier);
    rollOptions.add(`speed:${st}`);
  }
  if (!speeds.land && typeof rawSpeedObj.land === 'number' && rawSpeedObj.land === 0) {
    speeds.land = 0;
  }

  const spellReport = (
    selector: 'spell-attack-roll' | 'spell-dc' | 'counteract',
    value: number,
    [ru, en]: readonly [string, string],
  ): RollInspectionReport =>
    inspectStatistic(
      selector,
      ru,
      [
        {
          slug: `npc-base-${selector}`,
          label: ru,
          labelRu: ru,
          labelEn: en,
          type: 'untyped',
          modifier: value,
        },
        ...makeTemplateMod(selector),
        ...adjusted(selector, collectBySelector(domainMap, selector)),
      ],
      rollOptions,
    );
  const spellReports = (
    attack: number | null,
    dc: number | null,
  ): Omit<NpcSpellcasting, 'entryId'> | null => {
    if (attack === null && dc === null) return null;
    const attackLabel = ['Базовая атака заклинанием', 'Base Spell Attack'] as const;
    return {
      spellAttack: spellReport('spell-attack-roll', attack ?? 0, attackLabel),
      spellDC: spellReport('spell-dc', dc ?? 0, ['Базовая КС заклинаний', 'Base Spell DC']),
      // A creature has no proficiency of its own: its attack modifier counts
      counteract: spellReport('counteract', attack ?? 0, attackLabel),
    };
  };
  const senses = new Map<string, Pf2eSenseEntry>(
    [
      ...sys.senses,
      ...synthetics.senses.map(({ selector: type, acuity, range }) => ({ type, acuity, range })),
      ...(synthetics.battleForm?.senses ?? []),
    ].map((sense) => [sense.type, sense]),
  );
  const { spellAttack: ownAttack, spellDC: ownDC } = sys.attributes;
  const ownReports = spellReports(ownAttack, ownDC);
  const spellcasting: NpcSpellcasting[] = [
    ...preparedItems
      .filter((it) => it.type === 'spellcastingEntry')
      .map((it) => {
        const entry = it.system as Partial<SpellcastingEntrySystemData>;
        const reports = spellReports(entry.spellAttack ?? ownAttack, entry.spellDC ?? ownDC);
        return { entryId: it.id, reports };
      }),
    { entryId: NO_ENTRY, reports: ownReports },
  ].flatMap(({ entryId, reports }) => (reports ? [{ entryId, ...reports }] : []));
  const spellDC = ownDC !== null ? (ownReports?.spellDC.totalModifier ?? null) : null;
  const spellAttack = ownAttack !== null ? (ownReports?.spellAttack.totalModifier ?? null) : null;

  const bulk = calculateInventoryBulk(carried, sys.coins, sys.abilities.str, {
    size: effectiveSize,
    ...bulkLimits(domainMap, rollOptions, synthetics.activeEffectLikes),
  });

  const knowledge = creatureKnowledge(effectiveLevel, sys.traits.rarity, sys.traits.value, {
    proficiencyWithoutLevel: options.proficiencyWithoutLevel,
  });

  const derived: NpcDerivedData = {
    baseLevel: sys.details.level,
    effectiveLevel,
    adjustment: sys.details.adjustment,
    adjustmentDeltas: deltas,
    maxHp,
    maxHpReport,
    currentHp,
    thresholds,
    ac: acReport,
    perception: perceptionReport,
    saves,
    skills,
    skillInfo,
    otherSkills,
    senses: [...senses.values()],
    speeds,
    speedReports,
    spellDC,
    spellAttack,
    spellcasting,
    knowledge,
    rarity: sys.traits.rarity,
    effectiveSize,
    traits: sys.traits.value,
    strikes,
    bulk,
    encumbered,
    tokenOverrides: synthetics.tokenOverrides,
    iwr: mergedIwr,
    shield,
    hardness: sys.attributes.hardness,
    dying: dyingLimits(synthetics.activeEffectLikes),
    negativeHealing,
    auras: synthetics.auras,
    synthetics,
    rollOptions: Array.from(rollOptions).sort(),
    domainModifiers: domainMap,
  };

  return {
    ...actor,
    items: preparedItems,
    system: {
      ...sourceSys,
      derived,
    },
  };
}
