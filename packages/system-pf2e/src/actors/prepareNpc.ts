import type { ActorDocument } from '@delve/shared';
import {
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  isCoreSkillSlug,
  slugifyPf2e,
  type SaveType,
} from '../constants/index.js';
import type { IwrProfile } from '../combat/iwr.js';
import {
  mergeIwrWithSynthetics,
  processRuleElements,
  type Pf2eAuraDefinition,
  type RuleElementSourceBatch,
  type RuleElementSynthetics,
} from '../rules/elements/index.js';
import {
  buildRollOptions,
  collectBySelector,
  inspectStatistic,
  type Pf2eModifierInput,
  type RawPredicate,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import {
  NpcSystemSchema,
  type MeleeSystemData,
  type NpcSystemData,
  type Pf2eCustomModifierData,
} from '../schemas/index.js';
import { calculateRecallKnowledgeDC } from './dcMath.js';
import { registerConditionModifiers, type Pf2ePrepareOptions } from './prepareCharacter.js';
import { preparePf2eItem } from './prepareItem.js';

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

export interface PreparedNpcStrike {
  readonly itemId: string;
  readonly name: string;
  readonly weaponType: 'melee' | 'ranged';
  readonly attackModifier: number;
  readonly map: readonly [number, number, number];
  readonly damageRolls: ReadonlyArray<{ readonly damage: string; readonly damageType: string }>;
  readonly attackEffects: readonly string[];
  readonly traits: readonly string[];
  readonly inspector: RollInspectionReport;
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
  readonly spellDC: number | null;
  readonly spellAttack: number | null;
  readonly recallKnowledgeDC: number;
  readonly strikes: readonly PreparedNpcStrike[];
  readonly iwr: IwrProfile;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
}

function adjustDamageFormulaString(formula: string, delta: number): string {
  if (delta === 0) return formula;
  return delta > 0 ? `${formula} + ${delta}` : `${formula} - ${Math.abs(delta)}`;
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
  const sys: NpcSystemData = NpcSystemSchema.parse(actor.system ?? {});
  const preparedItems = (actor.items ?? []).map((it) => preparePf2eItem(it, actor));

  const deltas = calculateNpcAdjustmentDeltas(sys.details.level, sys.details.adjustment);
  const effectiveLevel = sys.details.level + deltas.levelDelta;
  const maxHp = Math.max(1, sys.attributes.hp.max + deltas.hpDelta);
  const currentHp = Math.min(sys.attributes.hp.value, maxHp);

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
  registerConditionModifiers(activeConditions, domainMap);

  const baseRollOptions = buildRollOptions({
    self: {
      type: 'npc',
      level: effectiveLevel,
      size: sys.traits.size,
      traits: sys.traits.value,
      conditions: activeConditions,
    },
    toggles: { ...sys.rollOptionToggles, ...options.toggles },
    extra: options.extraRollOptions,
  });

  const npcRuleBatches: RuleElementSourceBatch[] = [];
  if (Array.isArray(sys.rules) && sys.rules.length > 0) {
    npcRuleBatches.push({
      source: `npc:${actor.name}`,
      itemLevel: effectiveLevel,
      rules: sys.rules,
    });
  }
  for (const item of preparedItems) {
    const isys = item.system as Record<string, unknown>;
    if (Array.isArray(isys.rules) && isys.rules.length > 0) {
      npcRuleBatches.push({
        source: `item:${item.name}`,
        itemLevel: effectiveLevel,
        rules: isys.rules as Record<string, unknown>[],
      });
    }
  }
  const synthetics = processRuleElements({
    actorLevel: effectiveLevel,
    abilities: sys.abilities,
    rollOptions: baseRollOptions,
    toggles: { ...sys.rollOptionToggles, ...options.toggles },
    batches: npcRuleBatches,
  });
  const rollOptions = new Set<string>(baseRollOptions);
  for (const opt of synthetics.rollOptions) rollOptions.add(opt);
  for (const [domain, list] of synthetics.modifiers.entries()) {
    for (const mod of list) addMod({ ...mod, selector: domain });
  }
  const mergedIwr = mergeIwrWithSynthetics(sys.attributes.iwr, synthetics);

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
      ...collectBySelector(domainMap, 'ac'),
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
      ...collectBySelector(domainMap, 'perception'),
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
        ...collectBySelector(domainMap, save),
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
        ...collectBySelector(domainMap, slug),
      ],
      rollOptions,
    );
  }

  const strikes: PreparedNpcStrike[] = preparedItems
    .filter((it) => it.type === 'melee')
    .map((mItem) => {
      const ms = mItem.system as unknown as MeleeSystemData;
      const traits = ms.traits.value.map((t) => t.toLowerCase());
      const isAgile = traits.includes('agile');
      const report = inspectStatistic(
        'strike-attack-roll',
        mItem.name,
        [
          {
            slug: `npc-strike-${mItem.id}`,
            label: mItem.name,
            type: 'untyped',
            modifier: ms.bonus,
            stackable: true,
          },
          ...makeTemplateMod('strike-attack-roll'),
          ...collectBySelector(domainMap, 'strike-attack-roll'),
        ],
        rollOptions,
      );

      return {
        itemId: mItem.id,
        name: mItem.name,
        weaponType: ms.weaponType,
        attackModifier: report.totalModifier,
        map: isAgile ? [0, -4, -8] : [0, -5, -10],
        damageRolls: ms.damageRolls.map((dr, idx) => ({
          damage: idx === 0 ? adjustDamageFormulaString(dr.damage, deltas.damageDelta) : dr.damage,
          damageType: dr.damageType,
        })),
        attackEffects: ms.attackEffects,
        traits,
        inspector: report,
      };
    });

  const spellDC =
    sys.attributes.spellDC !== null ? sys.attributes.spellDC + deltas.statDelta : null;
  const spellAttack =
    sys.attributes.spellAttack !== null ? sys.attributes.spellAttack + deltas.statDelta : null;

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
    spellDC,
    spellAttack,
    recallKnowledgeDC,
    strikes,
    iwr: mergedIwr,
    auras: synthetics.auras,
    synthetics,
    rollOptions: Array.from(rollOptions).sort(),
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
