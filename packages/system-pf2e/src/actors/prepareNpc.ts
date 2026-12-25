import type { ActorDocument } from '@delve/shared';
import {
  SAVE_LABELS,
  SAVE_TYPES,
  SPEED_TYPES,
  SKILL_DEFINITIONS,
  isCoreSkillSlug,
  slugifyPf2e,
  type CreatureSize,
  type SaveType,
  type Rarity,
} from '../constants/index.js';
import type { IwrProfile } from '../damage/iwr.js';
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
  type NpcSystemData,
  type SpellcastingEntrySystemData,
  type Pf2eCustomModifierData,
} from '../schemas/index.js';
import { calculateRecallKnowledgeDC } from './dcMath.js';
import {
  applyActorTraits,
  registerConditionModifiers,
  type DomainModifiers,
  type Pf2ePrepareOptions,
  type PreparedShieldSummary,
} from './prepareCharacter.js';
import { heldShield, shieldState } from './defenses.js';
import { preparePf2eItem } from './prepareItem.js';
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
 *   - HP: base level <= 2 -> -10; 3..5 -> -15; 6..20 -> -20; 21+ -> -30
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
  const hpDelta = lv <= 2 ? -10 : lv <= 5 ? -15 : lv <= 20 ? -20 : -30;
  return {
    adjustment,
    levelDelta,
    statDelta: -2,
    damageDelta: -2,
    limitedDamageDelta: -4,
    hpDelta,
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

export interface NpcDerivedData {
  readonly baseLevel: number;
  readonly effectiveLevel: number;
  readonly adjustment: NpcAdjustment;
  readonly adjustmentDeltas: NpcAdjustmentDeltas;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly ac: RollInspectionReport;
  readonly perception: RollInspectionReport;
  readonly saves: Record<SaveType, RollInspectionReport>;
  readonly skills: Record<string, RollInspectionReport>;
  readonly speeds: Record<string, number>;
  readonly spellDC: number | null;
  readonly spellAttack: number | null;
  /** Both with the conditions and rules that change them, for every spellcasting entry. */
  readonly spellcasting: readonly NpcSpellcasting[];
  readonly recallKnowledgeDC: number;
  readonly rarity: Rarity;
  readonly effectiveSize: CreatureSize;
  /** Traits after `ActorTraits` rules. */
  readonly traits: readonly string[];
  readonly strikes: readonly PreparedNpcStrike[];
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

/**
 * Prepares derived statistics for an NPC / Creature (`npc`) actor,
 * applying Weak (−1) / Elite (+1) templates non-destructively from base stats,
 * resolving conditions & modifiers through the Roll Inspector, and scaling strikes & Recall Knowledge DC.
 */
export function prepareNpcData(
  actor: ActorDocument,
  options: Pf2ePrepareOptions = {},
): ActorDocument {
  const sourceSys: NpcSystemData = NpcSystemSchema.parse(actor.system ?? {});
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
  const npcImmuneSet = new Set(
    (sys.attributes.iwr.immunities ?? []).map((im) => im.type.toLowerCase()),
  );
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
  const { drainedValue } = registerConditionModifiers(activeConditions, domainMap);

  const drainedHpPenalty = drainedValue > 0 ? Math.max(1, effectiveLevel) * drainedValue : 0;

  const baseRollOptions = optionsNow();
  const synthetics = runRules(baseRollOptions);
  const rollOptions = new Set<string>(baseRollOptions);
  for (const opt of synthetics.rollOptions) rollOptions.add(opt);
  for (const trait of synthetics.actorTraits.remove) rollOptions.delete(`self:trait:${trait}`);
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addMod({ ...mod, selector: domain });
  }
  const changedSys = structuredClone(sys);
  applyActiveEffectLikes(changedSys, synthetics.activeEffectLikes);
  changedSys.traits.value = applyActorTraits(changedSys.traits.value, synthetics);
  sys = changedSys;
  if (sys.attributes.hp.negativeHealing) rollOptions.add('self:negative-healing');
  const shield = shieldState(heldShield(preparedItems), synthetics.activeEffectLikes);
  if (shield) addShieldOptions(rollOptions, shield);
  const effectiveSize = synthetics.sizeOverride ?? sys.traits.size;
  const mergedIwr = mergeIwrWithSynthetics(sys.attributes.iwr, synthetics);
  const adjusted = (selector: string, mods: readonly Pf2eModifierInput[]): Pf2eModifierInput[] =>
    applyModifierAdjustments(selector, mods, synthetics.modifierAdjustments, rollOptions);

  const hpMods = adjusted('hp', collectBySelector(domainMap, 'hp'));
  const hpExtra =
    hpMods.length > 0 ? inspectStatistic('hp', 'ОЗ', hpMods, rollOptions).totalModifier : 0;
  const maxHp = Math.max(1, sys.attributes.hp.max + deltas.hpDelta + hpExtra - drainedHpPenalty);
  const currentHp = Math.min(sys.attributes.hp.value, maxHp);
  setHitPointOptions(rollOptions, { value: currentHp, max: maxHp, temp: sys.attributes.hp.temp });

  const makeTemplateMod = (selector: string): Pf2eModifierInput[] =>
    deltas.statDelta !== 0
      ? [
          {
            slug: `npc-template-${sys.details.adjustment}`,
            label: sys.details.adjustment === 'elite' ? 'Шаблон: Элитный' : 'Шаблон: Слабый',
            labelRu: sys.details.adjustment === 'elite' ? 'Шаблон: Элитный' : 'Шаблон: Слабый',
            labelEn: sys.details.adjustment === 'elite' ? 'Elite Adjustment' : 'Weak Adjustment',
            selector,
            type: 'untyped',
            modifier: deltas.statDelta,
            stackable: true,
          },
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

  const skills: Record<string, RollInspectionReport> = {};
  for (const [slug, baseBonus] of Object.entries(sys.skills)) {
    const label = isCoreSkillSlug(slug) ? SKILL_DEFINITIONS[slug].ru : slug;
    skills[slug] = inspectStatistic(
      slug,
      label,
      [
        {
          slug: `npc-base-skill-${slug}`,
          label,
          type: 'untyped',
          modifier: baseBonus,
          stackable: true,
        },
        ...makeTemplateMod(slug),
        ...adjusted(slug, collectBySelector(domainMap, slug)),
      ],
      rollOptions,
    );
  }

  const strikeSetup: NpcStrikeSetup = {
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
    const spDelta =
      spMods.length > 0
        ? inspectStatistic(`${st}-speed`, st, spMods, rollOptions).totalModifier
        : 0;
    speeds[st] = Math.max(5, baseVal + spDelta);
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

  const recallKnowledgeDC = calculateRecallKnowledgeDC(effectiveLevel, sys.traits.rarity, {
    proficiencyWithoutLevel: options.proficiencyWithoutLevel,
  });

  const derived: NpcDerivedData = {
    baseLevel: sys.details.level,
    effectiveLevel,
    adjustment: sys.details.adjustment,
    adjustmentDeltas: deltas,
    maxHp,
    currentHp,
    ac: acReport,
    perception: perceptionReport,
    saves,
    skills,
    speeds,
    spellDC,
    spellAttack,
    spellcasting,
    recallKnowledgeDC,
    rarity: sys.traits.rarity,
    effectiveSize,
    traits: sys.traits.value,
    strikes,
    iwr: mergedIwr,
    shield,
    hardness: sys.attributes.hardness,
    dying: dyingLimits(synthetics.activeEffectLikes),
    negativeHealing: sys.attributes.hp.negativeHealing,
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
