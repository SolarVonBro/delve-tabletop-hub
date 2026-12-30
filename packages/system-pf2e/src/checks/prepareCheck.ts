import type {
  ActorDocument,
  ChatCardOutcomeNote,
  RollCheckRef,
  RollDcInfo,
  SettledRoll,
} from '@delve/shared';
import type {
  CheckModifierRow,
  CheckPrepareInput,
  CheckSubstitutionRow,
  PendingCheck,
  PreparedCheck,
} from '@delve/sdk';
import { concernsTarget, conditionsOf, defenseOf, resolveCheck } from '../actions/checkOutcome.js';
import {
  UNARMED_STRIKE_ID,
  type CharacterDerivedData,
  type NpcDerivedData,
  SKILL_CASE_OPTION,
  SKILL_VARIANT,
} from '../actors/index.js';
import { AFFLICTION_SAVE } from '../combat/afflictions.js';
import { collectRequiredFlatChecks, rollRequiredFlatChecks } from '../combat/flatChecks.js';
import { formatTraitLabel } from '../compendium/index.js';
import { runesOf } from '../damage/strikeDamage.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { actionBonuses } from '../hud/actionRolls.js';
import { ELEMENTAL_BLAST, prepareBlast } from '../hud/blasts.js';
import { itemCastingById } from '../magic/index.js';
import { dcOfLink, optionsOfLink } from '../hud/checkLinks.js';
import { getStatistic } from '../hud/stats.js';
import { WEAPON_PROPERTY_RUNES } from '../inventory/index.js';
import {
  applyModifierAdjustments,
  type DegreeOfSuccessAdjustmentEntry,
  type RemoveAfterRoll,
  type RuleElementSynthetics,
} from '../rules/elements/index.js';
import {
  evaluatePredicate,
  expandSelector,
  modifierInputsOf,
  resolveStatisticModifiers,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import { buildContext, derivedOf, levelOf, type CheckContext } from './context.js';
import { initiativeBonuses } from './initiative.js';
import { inspection } from './inspection.js';
import {
  adjustDegree,
  DEGREES,
  mergeAdjustments,
  plainDegree,
  type DegreeAdjustments,
} from './degree.js';
import { modifierTypeOf } from './stacking.js';
import { findStrike, readyActor } from './strikes.js';

/**
 * One way for every check of the system, as `Statistic#roll` and `Check.roll` of `foundryvtt/pf2e`:
 * the statistic of the roller against this very target, the multiple attack and range penalties, fortune
 * and misfortune, substitutions, the DC, and after the roll the degree of success with its notes.
 */

type Locale = 'ru' | 'en';
type CheckKind =
  | 'initiative'
  | 'attack-roll'
  | 'skill-check'
  | 'saving-throw'
  | 'perception-check'
  | 'counteract-check'
  | 'flat-check';

const SAVES = ['fortitude', 'reflex', 'will'];

/** The statistic of a creature that a check is made with. */
interface RollSource {
  readonly kind: CheckKind;
  readonly slug: string;
  readonly modifiers: readonly Pf2eModifierInput[];
  readonly domains: readonly string[];
  /** Options of the item and of the statistic itself. */
  readonly options: readonly string[];
  /** Traits of the weapon or attack. */
  readonly itemTraits: readonly string[];
  /** Property runes of the weapon. */
  readonly runes?: readonly string[];
  /** Traits of the action that the weapon gives it: Holy, Unholy. */
  readonly actionTraits?: readonly string[];
  readonly isMelee: boolean;
  /** Feet of a range increment. */
  readonly increment: number | null;
  readonly isAttack: boolean;
}

/** The Keen rune: a natural 19 that hits is a critical hit. */
const KEEN: DegreeOfSuccessAdjustmentEntry = {
  selector: 'strike-attack-roll',
  label: { ru: WEAPON_PROPERTY_RUNES.keen!.ru, en: WEAPON_PROPERTY_RUNES.keen!.en },
  adjustments: { success: 'to-critical-success' },
  predicate: [
    'check:total:natural:19',
    { or: ['item:damage:type:slashing', 'item:damage:type:piercing'] },
  ],
  source: 'keen',
};

function strikeSource(actor: ActorDocument, itemId: string, usage?: string): RollSource | null {
  const found = findStrike(actor, itemId, usage);
  if (!found) return null;
  const { strike, isRanged, actionTraits, increment } = found;
  return {
    kind: 'attack-roll',
    slug: 'strike-attack-roll',
    modifiers: modifierInputsOf(strike.inspector),
    domains: strike.inspector.expandedDomains,
    options: strike.inspector.activeRollOptions,
    itemTraits: strike.traits,
    runes: strike.damage.source.runes,
    actionTraits,
    isMelee: !isRanged,
    increment,
    isAttack: true,
  };
}

function blastSource(actor: ActorDocument, check: RollCheckRef, locale: Locale): RollSource | null {
  const cost = check.options?.includes('action:cost:2') ? 2 : 1;
  const isMelee = check.variant !== 'ranged';
  const blast = prepareBlast(actor, check.item ?? '', isMelee, { cost }, locale);
  if (!blast) return null;
  const { data } = blast;
  return {
    kind: 'attack-roll',
    slug: `${ELEMENTAL_BLAST}-attack-roll`,
    modifiers: blast.attackModifiers,
    domains: blast.attackDomains,
    options: [...blast.options, ...blast.itemOptions],
    itemTraits: [],
    actionTraits: blast.traits,
    isMelee,
    increment: data.hasIncrement ? data.range : null,
    isAttack: true,
  };
}

/** A special case of a skill picked on the sheet takes the place of those that come by themselves. */
function skillCase(
  actor: ActorDocument,
  slug: string,
  check: RollCheckRef,
  modifiers: Pf2eModifierInput[],
): Pf2eModifierInput[] {
  const picked = check.options?.find((o) => o.startsWith(SKILL_CASE_OPTION));
  if (!picked) return modifiers;
  const { skills, skillInfo } = actor.system.derived as Partial<NpcDerivedData>;
  const special = skillInfo?.[slug]?.special[Number(picked.slice(SKILL_CASE_OPTION.length))];
  if (!special) return modifiers;
  const isCase = (m: { readonly slug: string }): boolean => m.slug.startsWith(SKILL_VARIANT);
  const plain = skills!
    [slug]!.appliedModifiers.filter((m) => !isCase(m))
    .reduce((sum, m) => sum + m.modifier, 0);
  return [
    ...modifiers.filter((m) => !isCase(m)),
    {
      slug: `${SKILL_VARIANT}picked`,
      label: special.label,
      type: 'untyped',
      modifier: special.modifier - plain,
    },
  ];
}

function sourceOf(actor: ActorDocument, check: RollCheckRef, locale: Locale): RollSource | null {
  const plain = { options: [], itemTraits: [], isMelee: false, increment: null, isAttack: false };
  if (check.action === 'flat-check' || check.action === 'persistent-recovery') {
    return {
      ...plain,
      kind: 'flat-check',
      slug: 'flat-check',
      modifiers: [],
      domains: ['flat-check'],
    };
  }
  if (check.action === 'strike') {
    return check.item ? strikeSource(actor, check.item, check.usage) : null;
  }
  if (check.action === ELEMENTAL_BLAST) return blastSource(actor, check, locale);
  if (check.action === 'spell-attack' || check.action === 'counteract') {
    const { spellcasting = [] } = actor.system.derived as Partial<
      CharacterDerivedData & NpcDerivedData
    >;
    const entry =
      spellcasting.find((e) => e.entryId === check.item) ?? itemCastingById(actor, check.item);
    if (check.action === 'counteract') {
      return entry
        ? {
            ...plain,
            kind: 'counteract-check',
            slug: 'counteract',
            modifiers: modifierInputsOf(entry.counteract),
            domains: ['counteract-check', ...entry.counteract.expandedDomains],
          }
        : null;
    }
    return entry
      ? {
          ...plain,
          kind: 'attack-roll',
          slug: 'spell-attack-roll',
          modifiers: modifierInputsOf(entry.spellAttack),
          domains: entry.spellAttack.expandedDomains,
          isAttack: true,
        }
      : null;
  }
  if (!check.statistic) return null;
  if (check.statistic === 'unarmed') {
    const fist = strikeSource(actor, UNARMED_STRIKE_ID);
    return fist && { ...fist, isMelee: false, itemTraits: [] };
  }
  const stat = getStatistic(actor, check.statistic, locale);
  if (!stat) return null;
  const { slug, report } = stat;
  const modifiers = report
    ? skillCase(actor, slug, check, modifierInputsOf(report))
    : stat.mod === 0
      ? []
      : [{ slug, label: stat.label, type: 'untyped' as const, modifier: stat.mod }];
  const domains = [...new Set([...(report?.expandedDomains ?? []), ...expandSelector(slug)])];
  if (check.initiative) {
    return {
      ...plain,
      kind: 'initiative',
      slug: 'initiative',
      modifiers: [...modifiers, ...initiativeBonuses(actor)],
      domains: [...new Set([...domains, 'initiative'])],
      options: [slug, `check:statistic:base:${slug}`],
    };
  }
  return {
    ...plain,
    kind: SAVES.includes(slug)
      ? 'saving-throw'
      : slug === 'perception'
        ? 'perception-check'
        : slug === 'attack-roll'
          ? 'attack-roll'
          : 'skill-check',
    slug,
    modifiers,
    domains,
  };
}

// --- Penalties -----------------------------------------------------------------------------------------

/** The least of the penalties the creature may take (`calculateMAPs`). */
function multipleAttackPenalty(
  step: 1 | 2,
  agile: boolean,
  synthetics: RuleElementSynthetics | undefined,
  domains: ReadonlySet<string>,
  options: ReadonlySet<string>,
): Pf2eModifierInput {
  const own = {
    value: agile ? -4 : -5,
    label: { ru: 'Штраф за множественные атаки', en: 'Multiple Attack Penalty' },
  };
  const best = (synthetics?.multipleAttackPenalties ?? [])
    .filter((rule) => domains.has(rule.selector))
    .filter((rule) => rule.predicate.length === 0 || evaluatePredicate(rule.predicate, options))
    .reduce((least, rule) => (rule.value > least.value ? rule : least), own);
  return {
    slug: 'multiple-attack-penalty',
    label: best.label.ru,
    labelRu: best.label.ru,
    labelEn: best.label.en,
    type: 'untyped',
    modifier: best.value * step,
  };
}

function rangePenalty(increments: number): Pf2eModifierInput {
  return {
    slug: 'range-penalty',
    label: 'Штраф за дистанцию',
    labelRu: 'Штраф за дистанцию',
    labelEn: 'Range Penalty',
    type: 'untyped',
    modifier: Math.max((increments - 1) * -2, -12),
    predicate: [{ nor: ['ignore-range-penalty', { gte: ['ignore-range-penalty', increments] }] }],
  };
}

// --- The DC --------------------------------------------------------------------------------------------

const DC_LABELS: Readonly<Record<string, readonly [ru: string, en: string]>> = {
  ac: ['КБ', 'AC'],
  acrobatics: ['КС Акробатики', 'Acrobatics DC'],
  athletics: ['КС Атлетики', 'Athletics DC'],
  deception: ['КС Обмана', 'Deception DC'],
  fortitude: ['КС Стойкости', 'Fortitude DC'],
  perception: ['КС Внимания', 'Perception DC'],
  reflex: ['КС Реакции', 'Reflex DC'],
  stealth: ['КС Скрытности', 'Stealth DC'],
  will: ['КС Воли', 'Will DC'],
};

const labelIn = (
  locale: Locale,
  m: { label: string; labelRu?: string; labelEn?: string },
): string => (locale === 'ru' ? m.labelRu : m.labelEn) || m.label;

function dcInfoOf(
  slug: string | undefined,
  dc: number,
  report: RollInspectionReport | undefined,
  locale: Locale,
  flanking: boolean,
): RollDcInfo {
  const label = DC_LABELS[slug ?? '']?.[locale === 'ru' ? 0 : 1] ?? (locale === 'ru' ? 'КС' : 'DC');
  const circumstances = (report?.appliedModifiers ?? [])
    .filter((m) => m.type === 'circumstance')
    .map((m) => ({
      label:
        flanking && m.slug.endsWith('off-guard')
          ? locale === 'ru'
            ? 'Застигнут врасплох (взят в тиски)'
            : 'Off-Guard (Flanked)'
          : labelIn(locale, m),
      value: m.modifier,
    }));
  return circumstances.length === 0
    ? { label }
    : {
        label,
        preadjusted: dc - circumstances.reduce((sum, c) => sum + c.value, 0),
        circumstances,
      };
}

function armorClass(actor: ActorDocument): { dc: number; report?: RollInspectionReport } | null {
  const { ac } = (actor.system.derived ?? {}) as { ac?: RollInspectionReport };
  if (ac && typeof ac === 'object') return { dc: ac.totalModifier, report: ac };
  const own = (actor.system.attributes as { ac?: unknown } | undefined)?.ac;
  return typeof own === 'number' ? { dc: own } : null;
}

// --- Fortune, misfortune and substitutions -------------------------------------------------------------

interface DicePlan {
  readonly dice: string;
  readonly tags: readonly string[];
  readonly options: readonly string[];
}

function planDice(
  rollTwice: PreparedCheck['rollTwice'],
  used: {
    readonly label: string;
    readonly value: number;
    readonly effect: 'fortune' | 'misfortune';
  } | null,
  locale: Locale,
): DicePlan {
  const name = (trait: string): string => formatTraitLabel(trait, locale);
  const effects = new Set([
    ...(rollTwice === 'normal' ? [] : [rollTwice]),
    ...(used ? [used.effect] : []),
  ]);
  if (effects.size === 2) {
    // They cancel each other
    return {
      dice: '1d20',
      tags: [name('fortune'), name('misfortune')],
      options: ['fortune', 'misfortune'],
    };
  }
  if (used) {
    return {
      dice: String(used.value),
      tags: [`${name(used.effect)} (${used.label})`],
      options: [used.effect],
    };
  }
  if (rollTwice === 'normal') return { dice: '1d20', tags: [], options: [] };
  return {
    dice: rollTwice === 'fortune' ? '2d20kh1' : '2d20kl1',
    tags: [name(rollTwice)],
    options: [rollTwice],
  };
}

// --- The check -----------------------------------------------------------------------------------------

const numberOption = (options: readonly string[], prefix: string): number | null => {
  const found = options.find((option) => option.startsWith(prefix));
  const value = found === undefined ? NaN : Number(found.slice(prefix.length));
  return Number.isFinite(value) ? value : null;
};

const formulaOf = (dice: string, total: number): string =>
  total === 0 ? dice : `${dice} ${total > 0 ? '+' : '-'} ${Math.abs(total)}`;

export function prepareCheck(input: CheckPrepareInput): PreparedCheck | PendingCheck | null {
  const { check, locale } = input;
  if (!input.self.actor) return null;
  const roller = readyActor(input.self.actor);
  const before = sourceOf(roller, check, locale);
  if (!before) return null;

  const isSave = before.kind === 'saving-throw';
  const { link } = input;
  // A saving throw has an origin only when it answers a card or the text of a creature
  const aimed =
    check.versus === 'text' ||
    (isSave ? check.card !== undefined : before.isAttack || concernsTarget(check));
  const opposer = aimed && input.target.actor ? readyActor(input.target.actor) : null;
  const isStrike = check.action === 'strike';
  const itemOptions = before.options.filter((o) => o.startsWith('item:'));
  const cardRank = /^card:save:[a-z]+:(\d+)$/.exec(check.card?.actionId ?? '')?.[1];
  const given = [...(check.options ?? []), ...(cardRank ? [`item:rank:${cardRank}`] : [])];
  const traits = [
    ...new Set([
      ...(before.isAttack ? ['attack'] : []),
      ...(before.actionTraits ?? []),
      ...(input.traits ?? []),
    ]),
  ].filter((trait) => !before.itemTraits.includes(trait));
  const base = [
    ...given,
    ...(link && check.action !== 'flat-check' ? optionsOfLink(link, traits) : []),
    ...(['statistic', 'flat-check', 'against-defense', AFFLICTION_SAVE].includes(check.action)
      ? []
      : [`action:${check.action}`, `self:action:slug:${check.action}`]),
    ...traits,
    ...(isStrike ? [] : traits.map((trait) => `item:trait:${trait}`)),
    `check:type:${before.kind.replace(/-check$/, '')}`,
    `check:statistic:${before.slug}`,
    ...(check.map ? [`map:increases:${check.map}`] : []),
  ];

  const context = buildContext(input, roller, opposer, {
    role:
      isSave || (check.versus === 'text' && link?.params['targetowner'] !== 'true')
        ? 'target'
        : 'origin',
    domains: before.domains,
    options: base,
    itemOptions,
    traits,
    melee: before.isMelee ? before.itemTraits : null,
  });
  if ('missing' in context) return { pending: pf2eEffectLibrary.load(context.missing) };
  const source = sourceOf(context.self, check, locale) ?? before;
  return assemble(input, context, source, { base, traits, aimed });
}

function assemble(
  input: CheckPrepareInput,
  context: CheckContext,
  source: RollSource,
  { base, traits, aimed }: { base: readonly string[]; traits: readonly string[]; aimed: boolean },
): PreparedCheck {
  const { check, locale, edits = {} } = input;
  const { synthetics } = derivedOf(context.self);
  const domains = new Set(source.domains);
  const increments =
    source.increment && context.distance !== null
      ? Math.max(1, Math.ceil(context.distance / source.increment))
      : null;
  const options = new Set([
    ...(derivedOf(context.self).rollOptions ?? []),
    ...source.options,
    ...base,
    ...context.options,
    ...(increments ? [`target:range-increment:${increments}`] : []),
    ...(input.reroll ? ['check:reroll'] : []),
    ...(input.reroll?.resource ? [`check:reroll:${input.reroll.resource}`] : []),
  ]);
  const passes = (predicate: RollRulePredicate): boolean =>
    predicate.length === 0 || evaluatePredicate(predicate, options);

  // The DC of the target; what the target adds to the check itself comes with it
  const against = source.isAttack && !defenseOf(check) ? 'ac' : defenseOf(check);
  const armor = against === 'ac' && context.opposer ? armorClass(context.opposer) : null;
  const target =
    armor ||
    check.card ||
    check.versus ||
    !(aimed || check.action === 'persistent-recovery' || check.action === AFFLICTION_SAVE)
      ? null
      : resolveCheck({
          check,
          actor: context.self,
          token: input.self.token,
          targetActor: context.opposer,
          targetToken: input.target.token,
          targetHasPlayerOwner: input.targetHasPlayerOwner === true,
          locale,
          getSetting: input.getSetting,
        });
  const ofLink = input.link
    ? dcOfLink(input.link, context.self, check.versus ? context.opposer : null, locale)
    : null;
  const adjusted = Number(input.link?.params['adjustment']) || 0;
  const theirs =
    ofLink ?? armor?.dc ?? (typeof target?.dc === 'number' ? target.dc + adjusted : null);
  // A reroll goes against the DC of the first roll
  const dc = input.reroll ? (input.dc ?? theirs ?? undefined) : (theirs ?? input.dc);
  const hides = input.link ? input.link.params['showdc'] !== 'all' : input.dcHidden === true;
  const dcReport =
    armor?.report ??
    (theirs !== null && against && context.opposer
      ? getStatistic(context.opposer, against, locale)?.report
      : undefined);
  // A text link explicitly marked GM-only stays hidden even when the roller owns its target.
  const linkShowdc = input.link?.params['showdc'];
  const explicitHidden = linkShowdc === 'gm' || linkShowdc === 'none';
  const dcHidden =
    explicitHidden ||
    ((ofLink === null ? theirs !== null || hides : hides) &&
      input.targetHasPlayerOwner !== true &&
      input.getSetting?.('metagameShowDcs') !== true);

  // Modifiers: those of the statistic, of the action, of the situation, of the roller
  const agile = source.itemTraits.includes('agile') || traits.includes('agile');
  const situational: Pf2eModifierInput[] = [
    ...actionBonuses(context.self, check, locale),
    ...(target?.modifiers ?? []).map((m) => ({
      slug: m.slug ?? check.action,
      label: m.label,
      type: modifierTypeOf(m.type ?? 'untyped'),
      modifier: m.modifier,
    })),
    ...(check.map ? [multipleAttackPenalty(check.map, agile, synthetics, domains, options)] : []),
    ...(increments && increments > 1 ? [rangePenalty(increments)] : []),
  ];
  const all = [
    ...source.modifiers,
    ...applyModifierAdjustments(
      source.slug,
      situational,
      synthetics?.modifierAdjustments ?? [],
      options,
      source.domains,
    ),
    ...(edits.added ?? []).map((m, i) => ({
      slug: `added-${i + 1}`,
      label: m.label,
      type: modifierTypeOf(m.type),
      modifier: m.value,
    })),
  ];
  const seen = new Map<string, number>();
  const named = all.map((m): Pf2eModifierInput => {
    const count = (seen.get(m.slug) ?? 0) + 1;
    seen.set(m.slug, count);
    const slug = count === 1 ? m.slug : `${m.slug}-${count}`;
    if (edits.on?.includes(slug)) return { ...m, slug, enabled: undefined, predicate: undefined };
    return edits.off?.includes(slug) ? { ...m, slug, enabled: false } : { ...m, slug };
  });

  // Rolling twice and numbers used instead of the die
  const twice = (synthetics?.rollTwice ?? []).filter(
    (r) => domains.has(r.selector) && passes(r.predicate),
  );
  const keeps = new Set(twice.map((r) => r.keep));
  const byRules = keeps.size === 1 ? (keeps.has('higher') ? 'fortune' : 'misfortune') : 'normal';
  const rollTwice = input.reroll ? 'normal' : (edits.rollTwice ?? byRules);
  const possible = [
    ...new Map(
      (synthetics?.substituteRolls ?? [])
        .filter((r) => domains.has(r.selector) && passes(r.predicate))
        .map((r) => [r.slug, r] as const),
    ).values(),
  ];
  const forced = possible.find((r) => r.required);
  const used =
    forced ??
    (edits.substitution ? possible.find((r) => r.slug === edits.substitution) : undefined) ??
    null;
  const substitutions = possible.map((r): CheckSubstitutionRow => ({
    slug: r.slug,
    label: r.label[locale],
    value: r.value,
    selected: r === used,
    required: r === forced,
  }));
  const plan = planDice(
    rollTwice,
    used && { label: used.label[locale], value: used.value, effect: used.effectType },
    locale,
  );
  for (const option of plan.options) options.add(option);
  if (used && !(plan.options.length === 2)) options.add(`substitute:${used.slug}`);

  const resolved = resolveStatisticModifiers(source.slug, '', named, options, {
    captureTraces: false,
  });
  const rows = resolved.modifiers.map((m): CheckModifierRow => {
    const ignored =
      m.suppressionReason === 'disabled' || m.suppressionReason === 'predicate-failed';
    return {
      slug: m.slug,
      label: labelIn(locale, m),
      type: m.type,
      modifier: m.modifier,
      enabled: !m.ignored,
      ignored,
      ...(m.ignored && m.hideIfDisabled && !edits.off?.includes(m.slug) ? { hidden: true } : {}),
    };
  });

  const spent = (): string[] => {
    if (input.reroll) return [];
    const effects = new Set(
      context.self.items.filter((it) => it.type === 'effect').map((it) => it.id),
    );
    const ends = (rule: RemoveAfterRoll | undefined, wasUsed: boolean): boolean =>
      rule === true ||
      (rule === 'if-enabled' ? wasUsed : rule !== undefined && evaluatePredicate(rule, options));
    const ids = [
      ...resolved.modifiers.flatMap((m) => (ends(m.removeAfterRoll, !m.ignored) ? m.itemId : [])),
      ...possible.flatMap((r) => (ends(r.removeAfterRoll, r === used) ? r.itemId : [])),
      // An effect that made the creature roll twice ends with that roll unless its rule says otherwise
      ...(plan.dice.startsWith('2d20')
        ? twice.flatMap((r) => (ends(r.removeAfterRoll ?? true, true) ? r.itemId : []))
        : []),
      ...(synthetics?.spentByRoll ?? [])
        .filter((r) => (r.domain === 'all' || domains.has(r.domain)) && options.has(r.option))
        .map((r) => r.itemId),
    ];
    return [...new Set(ids)].filter((id): id is string => id !== undefined && effects.has(id));
  };

  const settle: PreparedCheck['settle'] = ({ total, natural }) => {
    const after = [
      `check:total:${total}`,
      `check:total:natural:${natural ?? 0}`,
      `check:roll:total:natural:${natural ?? 0}`,
      ...(dc === undefined ? [] : [`check:total:delta:${total - dc}`]),
    ];
    const known = new Set([...options, ...after]);
    let result: SettledRoll = {};
    if (dc !== undefined) {
      const adjustments: DegreeAdjustments = {
        ...mergeAdjustments(
          [
            ...(synthetics?.degreeOfSuccessAdjustments ?? []).filter((r) =>
              domains.has(r.selector),
            ),
            ...(source.runes?.includes('keen') ? [KEEN] : []),
          ],
          known,
          locale,
        ),
        ...incapacitation(input, context, source, traits),
      };
      const plain = plainDegree(total, dc, natural);
      const { degree, label } = adjustDegree(plain, adjustments);
      const reached = DEGREES[degree]!;
      result = {
        degree: target?.raise?.[reached] ?? reached,
        unadjusted: DEGREES[plain],
        ...(label ? { adjustedBy: label } : {}),
      };
      known.add(
        `check:outcome:unadjusted:${DEGREES[plain]!.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
      );
    }
    const showsAll = input.getSetting?.('metagameShowResults') === false;
    const fits = (note: Pick<ChatCardOutcomeNote, 'outcomes'>): boolean =>
      showsAll || !result.degree || !note.outcomes || note.outcomes.includes(result.degree);
    const ruleNotes = (synthetics?.rollNotes ?? [])
      .filter((n) => domains.has(n.selector))
      .filter((n) => n.predicate.length === 0 || evaluatePredicate(n.predicate, known))
      .map((n): ChatCardOutcomeNote => ({
        text: n.text[locale],
        ...(n.title ? { title: n.title[locale] } : {}),
        ...(n.visibility ? { visibility: n.visibility } : {}),
        ...(n.outcome?.length ? { outcomes: n.outcome } : {}),
      }));
    const runeNotes = runesOf(source.runes ?? []).flatMap((rune) =>
      (rune.attackNotes ?? [])
        .filter((n) => !n.predicate || evaluatePredicate(n.predicate, known))
        .map((n): ChatCardOutcomeNote => ({
          title: rune[locale],
          text: n[locale],
          ...(n.outcomes ? { outcomes: n.outcomes } : {}),
        })),
    );
    const notes = [...(input.notes ?? []), ...runeNotes, ...ruleNotes].filter(fits);
    return {
      ...result,
      notes,
      spentItems: spent(),
      flatChecks: flatChecks(input, source, context, traits),
      inspect: inspection(
        source.kind,
        source.domains,
        options,
        [...known].filter((o) => !options.has(o)),
      ),
    };
  };

  const range = source.increment
    ? locale === 'ru'
      ? `Шаг дистанции ${source.increment} фт`
      : `Range Increment ${source.increment} ft.`
    : null;
  return {
    modifiers: rows,
    total: resolved.totalModifier,
    formula: formulaOf(plan.dice, resolved.totalModifier),
    substitutions,
    rollTwice,
    tags: [...(range ? [range] : []), ...plan.tags],
    traits,
    itemTraits: source.itemTraits,
    flanking: context.flanking,
    aimed: aimed && !check.card && !check.versus,
    ...(dc === undefined
      ? {}
      : {
          dc,
          dcHidden,
          dcInfo: dcInfoOf(
            theirs === null ? undefined : against,
            dc,
            dcReport,
            locale,
            context.flanking,
          ),
        }),
    ...(target?.warning ? { warning: target.warning } : {}),
    settle,
  };
}

type RollRulePredicate = Parameters<typeof evaluatePredicate>[0] & { readonly length: number };

/** The Incapacitation trait helps creatures above the level of the effect. */
function incapacitation(
  input: CheckPrepareInput,
  context: CheckContext,
  source: RollSource,
  traits: readonly string[],
): DegreeAdjustments {
  if (![...traits, ...source.itemTraits, ...(input.check.options ?? [])].includes('incapacitation'))
    return {};
  const given = [
    ...(input.check.options ?? []),
    ...(input.link ? optionsOfLink(input.link, traits) : []),
    `item:rank:${/^card:save:[a-z]+:(\d+)$/.exec(input.check.card?.actionId ?? '')?.[1] ?? ''}`,
  ].filter((option) => option !== 'item:rank:');
  const rank = numberOption(given, 'item:rank:');
  const isSave = source.kind === 'saving-throw';
  const level =
    rank !== null
      ? rank * 2
      : (numberOption(given, 'item:level:') ?? levelOf(isSave ? context.opposer : context.self));
  const label = formatTraitLabel('incapacitation', input.locale);
  if (isSave) {
    return levelOf(context.self) > level ? { all: { label, amount: 'one-degree-better' } } : {};
  }
  return context.opposer && levelOf(context.opposer) > level
    ? { all: { label, amount: 'one-degree-worse' } }
    : {};
}

/** Concealed and hidden targets, a stupefied caster and the like; only if the world wants it automatic. */
function flatChecks(
  input: CheckPrepareInput,
  source: RollSource,
  context: CheckContext,
  traits: readonly string[],
): SettledRoll['flatChecks'] {
  if (!source.isAttack || !context.opposer || input.getSetting?.('automaticFlatChecks') !== true)
    return undefined;
  const { results } = rollRequiredFlatChecks(
    collectRequiredFlatChecks({
      attackerConditions: conditionsOf(input.self.token, input.self.actor),
      targetConditions: conditionsOf(input.target.token, input.target.actor),
      isSpell: input.check.action === 'spell-attack',
      isManipulate: traits.includes('manipulate'),
      isAuditory: traits.includes('auditory'),
    }),
  );
  return results.length > 0
    ? results.map(({ reasonRu, reason, dc, rolled, passed }) => ({
        reasonRu,
        reasonEn: reason,
        dc,
        rolled,
        passed,
      }))
    : undefined;
}
