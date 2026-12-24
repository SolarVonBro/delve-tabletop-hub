import type { ActorDocument, ItemDocument } from '@delve/shared';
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
import type { IwrProfile } from '../combat/iwr.js';
import {
  applyModifierAdjustments,
  mergeIwrWithSynthetics,
  processRuleElements,
  resolveWeaponValues,
  type Pf2eAuraDefinition,
  type RuleElementSynthetics,
  type SyntheticStrikeEntry,
} from '../rules/elements/index.js';
import {
  buildRollOptions,
  collectBySelector,
  evaluatePredicate,
  getWeaponAttackDomains,
  getWeaponDamageDomains,
  inspectStatistic,
  itemTags,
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
import {
  applyActorTraits,
  registerConditionModifiers,
  type Pf2ePrepareOptions,
} from './prepareCharacter.js';
import { preparePf2eItem } from './prepareItem.js';
import { applyActiveEffectLikes, collectRuleBatches } from './ruleBatches.js';
import { alterItem, selectBaseSpeed } from './strikeRules.js';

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
  readonly slug: string;
  readonly name: string;
  /** Icon of an attack that a rule gives; it is not an item of the actor. */
  readonly img?: string;
  readonly weaponType: 'melee' | 'ranged';
  readonly attackModifier: number;
  readonly map: readonly [number, number, number];
  readonly damageRolls: ReadonlyArray<{ readonly damage: string; readonly damageType: string }>;
  readonly attackEffects: readonly string[];
  /** Materials the attack counts as (`AdjustStrike`). */
  readonly materials: readonly string[];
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
  readonly speeds: Record<string, number>;
  readonly spellDC: number | null;
  readonly spellAttack: number | null;
  readonly recallKnowledgeDC: number;
  readonly rarity: Rarity;
  readonly effectiveSize: CreatureSize;
  /** Traits after `ActorTraits` rules. */
  readonly traits: readonly string[];
  readonly strikes: readonly PreparedNpcStrike[];
  readonly iwr: IwrProfile;
  readonly auras: readonly Pf2eAuraDefinition[];
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: readonly string[];
}

function adjustDamageFormulaString(formula: string, delta: number): string {
  if (delta === 0) return formula;
  // "2d8+7" with +3 reads "2d8 + 10"
  const [, dice = formula, sign = '+', flat = '0'] =
    /^(.*\dd\d+)\s*([+-])\s*(\d+)$/.exec(formula.trim()) ?? [];
  const total = Number(`${sign}${flat}`) + delta;
  return total === 0 ? dice : `${dice} ${total > 0 ? '+' : '-'} ${Math.abs(total)}`;
}

const isRangedNpcAttack = (item: ItemDocument): boolean => {
  const { weaponType, traits } = item.system as unknown as MeleeSystemData;
  return weaponType === 'ranged' || traits.value.some((t) => t.toLowerCase().startsWith('range-'));
};

/** `item:*` options an NPC attack has besides the common ones (`melee/document.ts`). */
function npcItemOptions(item: ItemDocument): string[] {
  const { damageRolls } = item.system as unknown as MeleeSystemData;
  const isRanged = isRangedNpcAttack(item);
  const traits = (item.system as unknown as MeleeSystemData).traits.value;
  return [
    'item:equipped',
    isRanged ? 'item:ranged' : 'item:melee',
    ...(traits.some((t) => t.startsWith('thrown')) ? ['item:thrown'] : []),
    ...(damageRolls[0] ? [`item:damage:type:${damageRolls[0].damageType}`] : []),
  ];
}

const REACH_OF_SIZE: Readonly<Record<CreatureSize, number>> = {
  tiny: 0,
  sm: 5,
  med: 5,
  lg: 5,
  huge: 10,
  grg: 15,
};
/** Reach of an attack with the `reach` trait. */
const LONG_REACH_OF_SIZE: Readonly<Record<CreatureSize, number | null>> = {
  tiny: null,
  sm: 10,
  med: 10,
  lg: 15,
  huge: 20,
  grg: 25,
};

/** An attack of a `Strike` rule as an NPC attack (`WeaponPF2e#toNPCAttacks`). */
function npcAttackOf(
  strike: SyntheticStrikeEntry,
  npc: {
    readonly abilities: Readonly<Record<string, number>>;
    readonly level: number;
    readonly baseLevel: number;
    readonly size: CreatureSize;
  },
): ItemDocument {
  const fixed = strike.attackModifierOverride;
  const isRanged = strike.range !== null;
  // Without a fixed modifier the numbers are those of a dangerous creature of this level
  const dice = fixed
    ? strike.damage.dice
    : Math.max(1, Math.min(4, Math.round((npc.baseLevel + 2) / 4)));
  const ability = npc.abilities[isRanged && !strike.traits.includes('thrown') ? 'dex' : 'str'] ?? 0;
  const flat = fixed ? (strike.damage.modifier ?? 0) : ability + (npc.level > 1 ? dice : 0);
  const reach = REACH_OF_SIZE[npc.size];
  const longReach = LONG_REACH_OF_SIZE[npc.size];
  const traits = strike.traits.flatMap((t) =>
    t === 'reach'
      ? longReach
        ? [`reach-${longReach}`]
        : []
      : t === 'thrown' && strike.range
        ? [`thrown-${strike.range}`]
        : [t],
  );
  if (!isRanged && reach !== 5 && !traits.some((t) => t.startsWith('reach'))) {
    traits.push(`reach-${reach}`);
  }
  if (isRanged && !traits.some((t) => t.startsWith('thrown-'))) {
    traits.push(`range-increment-${strike.range}`);
  }
  return preparePf2eItem({
    id: `rule-strike-${strike.slug}`,
    type: 'melee',
    name: strike.label,
    img: strike.img ?? null,
    flags: {},
    ownership: {},
    items: [],
    system: {
      slug: strike.slug,
      weaponType: isRanged ? 'ranged' : 'melee',
      bonus: fixed || Math.round(1.5 * npc.level + 7),
      damageRolls: [
        {
          damage: `${dice}${strike.damage.die}${flat === 0 ? '' : flat > 0 ? ` + ${flat}` : ` - ${-flat}`}`,
          damageType: strike.damage.damageType,
        },
      ],
      traits: { value: traits, rarity: 'common' },
      category: strike.category,
      group: strike.group,
      baseItem: strike.baseType,
      otherTags: strike.otherTags,
      rangeIncrement: strike.range,
    },
  } as unknown as ItemDocument);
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
  const { drainedValue } = registerConditionModifiers(activeConditions, domainMap);

  const drainedHpPenalty = drainedValue > 0 ? Math.max(1, effectiveLevel) * drainedValue : 0;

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

  const synthetics = processRuleElements({
    actorLevel: effectiveLevel,
    abilities: sys.abilities,
    rollOptions: baseRollOptions,
    toggles: { ...sys.rollOptionToggles, ...options.toggles },
    batches: collectRuleBatches({
      source: `npc:${actor.name}`,
      level: effectiveLevel,
      rules: sys.rules,
      items: preparedItems,
    }),
    actorData: {
      attributes: { ...sys.attributes, hp: { ...sys.attributes.hp } },
    },
  });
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
  const effectiveSize = synthetics.sizeOverride ?? sys.traits.size;
  const mergedIwr = mergeIwrWithSynthetics(sys.attributes.iwr, synthetics);
  const adjusted = (selector: string, mods: readonly Pf2eModifierInput[]): Pf2eModifierInput[] =>
    applyModifierAdjustments(selector, mods, synthetics.modifierAdjustments, rollOptions);

  const hpMods = adjusted('hp', collectBySelector(domainMap, 'hp'));
  const hpExtra =
    hpMods.length > 0 ? inspectStatistic('hp', 'ОЗ', hpMods, rollOptions).totalModifier : 0;
  const maxHp = Math.max(1, sys.attributes.hp.max + deltas.hpDelta + hpExtra - drainedHpPenalty);
  const currentHp = Math.min(sys.attributes.hp.value, maxHp);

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

  const prepareStrike = (source: ItemDocument, rule?: SyntheticStrikeEntry): PreparedNpcStrike => {
    const aliases = rule?.itemId ? [rule.itemId] : [];
    const { category, group, baseItem } = source.system as {
      category?: string;
      group?: string;
      baseItem?: string | null;
    };
    const altered = alterItem({
      item: source,
      synthetics,
      rollOptions,
      aliases,
      isStrike: true,
      extraItemOptions: npcItemOptions(source),
    });
    const ms = altered.item.system as unknown as MeleeSystemData;
    const slug = ms.slug || slugifyPf2e(source.name);
    const traits = ms.traits.value.map((t) => t.toLowerCase());
    const isRanged = isRangedNpcAttack(altered.item);
    const attackAttr = isRanged || traits.includes('finesse') ? 'dex' : 'str';
    const itemOpts = new Set([
      ...rollOptions,
      ...buildRollOptions({ item: altered.item }),
      ...npcItemOptions(altered.item),
      ...aliases.map((id) => `item:id:${id}`),
      'action:strike',
      'self:action:slug:strike',
      ...traits,
    ]);
    const info = {
      category: category ?? (traits.includes('unarmed') ? 'unarmed' : null),
      group,
      baseType: baseItem,
      tags: itemTags(altered.item),
      isRanged,
      aliases,
    };
    const base = ms.damageRolls[0];
    const firstDie = /^(\d+)(d\d+)/.exec(base?.damage.replace(/\s/g, '') ?? '');
    const weaponData = {
      level: 0,
      system: {
        level: { value: 0 },
        damage: {
          dice: Number(firstDie?.[1] ?? 0),
          die: firstDie?.[2] ?? null,
          damageType: base?.damageType ?? null,
        },
        runes: { potency: 0, striking: 0, property: [] },
        splashDamage: { value: 0 },
      },
      flags: { system: { attackItemBonus: 0 }, pf2e: { attackItemBonus: 0 } },
    };
    const modifiersOf = (selector: string, domains: readonly string[]): Pf2eModifierInput[] =>
      applyModifierAdjustments(
        selector,
        resolveWeaponValues(
          domains.flatMap((domain) => domainMap.get(domain) ?? []),
          weaponData,
        ),
        synthetics.modifierAdjustments,
        itemOpts,
        domains,
      );

    const attackDomains = getWeaponAttackDomains(source.id, slug, attackAttr, info);
    const report = inspectStatistic(
      'strike-attack-roll',
      source.name,
      [
        {
          slug: `npc-strike-${source.id}`,
          label: source.name,
          type: 'untyped',
          modifier: ms.bonus,
          stackable: true,
        },
        ...makeTemplateMod('strike-attack-roll'),
        ...modifiersOf('strike-attack-roll', attackDomains),
      ],
      itemOpts,
      { selectorOptions: { extraDomains: attackDomains, attribute: attackAttr } },
    );

    // Apply strike-damage modifiers (e.g., Enfeebled -N on melee NPC strikes, FlatModifier REs)
    const dmgMods = modifiersOf(
      'strike-damage',
      getWeaponDamageDomains(source.id, slug, isRanged ? undefined : 'str', info),
    );
    const extraDmgDelta =
      dmgMods.length > 0
        ? inspectStatistic('strike-damage', `${source.name} Damage`, dmgMods, itemOpts)
            .totalModifier
        : 0;
    const totalDmgDelta = deltas.damageDelta + extraDmgDelta;

    return {
      itemId: source.id,
      slug,
      name: source.name,
      img: rule ? (source.img ?? undefined) : undefined,
      weaponType: isRanged ? 'ranged' : 'melee',
      attackModifier: report.totalModifier,
      map: traits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
      damageRolls: ms.damageRolls.map((dr, idx) => ({
        damage: idx === 0 ? adjustDamageFormulaString(dr.damage, totalDmgDelta) : dr.damage,
        damageType: dr.damageType,
      })),
      attackEffects: ms.attackEffects,
      materials: altered.materials,
      traits,
      inspector: report,
    };
  };
  const strikes: PreparedNpcStrike[] = [
    ...preparedItems.filter((it) => it.type === 'melee').map((it) => prepareStrike(it)),
    // Attacks of `Strike` rules become NPC attacks; the last rule with a slug wins
    ...[...new Map(synthetics.strikes.map((s) => [s.slug, s] as const)).values()]
      .filter((s) => evaluatePredicate(s.predicate, rollOptions))
      .map((s) =>
        prepareStrike(
          npcAttackOf(s, {
            abilities: sys.abilities,
            level: effectiveLevel,
            baseLevel: sys.details.level,
            size: effectiveSize,
          }),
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
      fromLand
        ? (domainMap.get(`${st}-speed`) ?? [])
        : collectBySelector(domainMap, `${st}-speed`),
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
    speeds,
    spellDC,
    spellAttack,
    recallKnowledgeDC,
    rarity: sys.traits.rarity,
    effectiveSize,
    traits: sys.traits.value,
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
      ...sourceSys,
      derived,
    },
  };
}
