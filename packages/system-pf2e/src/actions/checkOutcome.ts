import { dyingLimitsOf } from '../combat/dying.js';
import type {
  ActorDocument,
  DegreeOfSuccess,
  ItemDocument,
  RollCheckRef,
  TokenDocument,
} from '@delve/shared';
import type {
  CheckOutcomeChange,
  CheckOutcomeInput,
  CheckOutcomeResult,
  CheckTargetInput,
  SheetModifierEntry,
  SheetRollRequest,
} from '@delve/sdk';
import { livePreparation, preparePf2eActor, type NpcDerivedData } from '../actors/index.js';
import {
  AFFLICTION_SAVE,
  afflictionDc,
  afflictionName,
  stageAfterSave,
} from '../combat/afflictions.js';
import { readPersistentDamage } from '../combat/persistence.js';
import { persistentTypeName, RECOVERY_DC } from '../combat/persistentDamage.js';
import { sufferedPersistentDamage } from '../combat/persistentRecovery.js';
import {
  CONDITION_CATALOG,
  normalizeConditionSlug,
  type ConditionMap,
} from '../conditions/index.js';
import { SKILL_SLUGS } from '../constants/index.js';
import {
  buildEffectItems,
  comesFrom,
  conditionTimers,
  itemSlugOf,
  pf2eEffectLibrary,
  slugRef,
  statusOf,
  withStatus,
} from '../effects/index.js';
import { num, publicImgOf, publicNameOf, rec, text } from '../hud/shared.js';
import { getStatistic } from '../hud/stats.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { TRICK_MAGIC_ITEM } from '../magic/index.js';
import { calculateDegreeOfSuccess } from '../rules/modifiers/index.js';
import { createPf2eItem } from '../schemas/index.js';
import { actionCheckOf, type OutcomeSink, type Until } from './actionChecks.js';

/** DC and consequences of an action aimed at another creature (`action-macros/**` of `foundryvtt/pf2e`). */

type Locale = 'ru' | 'en';

/** What the target, or what the check is about, adds to it. */
export interface CheckTargetResult {
  /** DC of the target; `null` when the action has none, and the check is then an ordinary roll. */
  readonly dc: number | null;
  readonly dcHidden?: boolean;
  /** Modifiers that depend on the target; they are not in the formula yet. */
  readonly modifiers?: readonly SheetModifierEntry[];
  /** Results that count as better ones: `{ success: 'criticalSuccess' }`. */
  readonly raise?: SheetRollRequest['raise'];
  /** Why the action makes no sense against this target. */
  readonly warning?: string;
}

type Who = 'self' | 'target';

const CREATURES = new Set(['character', 'npc', 'familiar']);

const prepared = (actor: ActorDocument | null): ActorDocument | null =>
  !actor || actor.system.derived !== undefined ? actor : preparePf2eActor(actor, livePreparation());

/** Conditions of a token and its actor by slug. */
export function conditionsOf(
  token: TokenDocument | null,
  actor: ActorDocument | null,
): ConditionMap {
  const map: ConditionMap = {};
  for (const [rawKey, val] of Object.entries(rec(actor?.system?.conditions))) {
    const slug = normalizeConditionSlug(rawKey);
    if (!slug) continue;
    if (typeof val === 'number' && val > 0) map[slug] = val;
    else if (val === true) map[slug] = true;
  }
  for (const raw of token?.statusEffects ?? []) {
    const [k, v] = raw.split(':');
    const slug = normalizeConditionSlug(k ?? '');
    if (!slug) continue;
    const n = v !== undefined && v !== '' ? Number(v) : NaN;
    map[slug] = Number.isFinite(n) && n > 0 ? n : true;
  }
  return map;
}

// ---------------------------------------------------------------------------
// Off-guard against one creature (Feint)
// ---------------------------------------------------------------------------
interface OffGuardAgainst {
  readonly token: string | null;
  readonly actor: string | null;
  readonly until: 'next-attack' | 'next-turn';
}

function offGuardAgainstOf(item: ItemDocument): OffGuardAgainst | null {
  const raw = rec(rec(rec(item.flags).pf2e).offGuardAgainst);
  if (item.type !== 'effect' || rec(item.system).expired === true || !raw.until) return null;
  return {
    token: text(raw.token) || null,
    actor: text(raw.actor) || null,
    until: raw.until === 'next-attack' ? 'next-attack' : 'next-turn',
  };
}

/** Effects that make `actor` off-guard against the melee attacks of this attacker only. */
export function feintEffectsAgainst(
  actor: ActorDocument | null,
  attacker: { readonly token: TokenDocument | null; readonly actor: ActorDocument | null },
): { readonly id: string; readonly until: OffGuardAgainst['until'] }[] {
  return (actor?.items ?? []).flatMap((item) => {
    const mark = offGuardAgainstOf(item);
    if (!mark) return [];
    const same = mark.token
      ? mark.token === attacker.token?.id
      : mark.actor !== null && mark.actor === attacker.actor?.id;
    return same ? [{ id: item.id, until: mark.until }] : [];
  });
}

// ---------------------------------------------------------------------------
// Before the roll
// ---------------------------------------------------------------------------
const KNOWLEDGE_SKILLS = [
  'arcana',
  'crafting',
  'medicine',
  'nature',
  'occultism',
  'religion',
  'society',
] as const;
const isLore = (slug: string): boolean =>
  slug !== 'perception' && !(SKILL_SLUGS as readonly string[]).includes(slug);

const knowledgeOf = (target: ActorDocument) => (target.system.derived as NpcDerivedData).knowledge;

const knowledgeDc = (target: ActorDocument, statistic: string): number => {
  const { standard, lore } = knowledgeOf(target);
  return (isLore(statistic) ? lore[0] : standard).dc;
};

/** Actions without a DC of the target that still do something to it. */
const TARGETED = new Set([
  'administer-first-aid',
  'recall-knowledge',
  'request',
  'treat-disease',
  'treat-poison',
  'treat-wounds',
]);

/** Statistic of the target that sets the DC; a check from a text names it itself. */
export const defenseOf = (check: RollCheckRef): string | undefined =>
  check.action === 'against-defense'
    ? check.variant
    : actionCheckOf(check.action, check.variant)?.against;

export function setsInitiative(check: RollCheckRef, traits: readonly string[]): boolean {
  const { statistic } = check;
  return (
    statistic !== undefined &&
    !check.initiative &&
    !['fortitude', 'reflex', 'will', 'unarmed'].includes(statistic) &&
    !traits.includes('downtime')
  );
}

export function concernsTarget(check: RollCheckRef): boolean {
  return (
    TARGETED.has(check.action) ||
    check.action === 'against-defense' ||
    defenseOf(check) !== undefined
  );
}

const afflictionOf = (actor: ActorDocument | null, check: RollCheckRef): ItemDocument | undefined =>
  actor?.items.find((it) => it.id === check.item && it.type === 'affliction');

export function resolveCheck(input: CheckTargetInput): CheckTargetResult | null {
  const { check } = input;
  const ru = (input.locale ?? 'ru') === 'ru';
  const target = prepared(input.targetActor);
  if (check.action === RECOVERY) {
    const suffered = sufferedPersistentDamage(prepared(input.actor));
    const entry = suffered.find(({ id }) => id === check.item);
    return entry ? { dc: entry.dc ?? RECOVERY_DC } : null;
  }
  if (check.action === AFFLICTION_SAVE) {
    const affliction = afflictionOf(input.actor, check);
    return affliction ? { dc: afflictionDc(affliction) } : null;
  }
  if (check.action === 'treat-wounds') {
    const { risky, mortal } = treatWoundsOptions(check.variant);
    return { dc: null, raise: risky || mortal ? { success: 'criticalSuccess' } : undefined };
  }
  if (!target || !CREATURES.has(target.type)) return null;
  const dcHidden = !input.targetHasPlayerOwner && input.getSetting?.('metagameShowDcs') !== true;
  const against = defenseOf(check);

  if (check.action === 'recall-knowledge') {
    const slug = check.statistic;
    return target.type === 'npc' && slug
      ? { dc: knowledgeDc(target, slug), dcHidden }
      : { dc: null, dcHidden };
  }
  if (check.action === 'administer-first-aid' && check.variant === 'stabilize') {
    const dying = num(conditionsOf(input.targetToken, target).dying);
    return dying > 0
      ? { dc: 5 + dyingLimitsOf(target).recoveryDC + dying, dcHidden }
      : { dc: null, dcHidden, warning: ru ? 'Цель не при смерти' : 'The target is not dying' };
  }
  // The action concerns nobody else: a chosen target has nothing to do with it
  if (!against) return concernsTarget(check) ? { dc: null, dcHidden } : null;

  const stat = getStatistic(target, against, ru ? 'ru' : 'en');
  const weakened =
    check.action === 'disarm' &&
    target.items.some((it) => itemSlugOf(it) === 'effect-disarm-success');
  return {
    dc: stat ? 10 + stat.mod : null,
    dcHidden,
    modifiers: weakened
      ? [
          {
            slug: 'weakened-grasp',
            label: ru ? 'Ослабленная хватка' : 'Weakened Grasp',
            type: 'circumstance',
            modifier: 2,
            enabled: true,
          },
        ]
      : undefined,
  };
}

// ---------------------------------------------------------------------------
// After the roll
// ---------------------------------------------------------------------------
const DEGREE_LABELS: Readonly<Record<DegreeOfSuccess, readonly [ru: string, en: string]>> = {
  criticalSuccess: ['критический успех', 'critical success'],
  success: ['успех', 'success'],
  failure: ['провал', 'failure'],
  criticalFailure: ['критический провал', 'critical failure'],
};

/** One d20 for every knowledge skill: totals for the card, results by attempt for the GM. */
function knowledgeReport(
  input: CheckOutcomeInput,
  locale: Locale,
): { lines: string[]; gmLines?: string[] } {
  const actor = prepared(input.actor);
  const target = prepared(input.targetActor);
  if (!actor) return { lines: [] };
  const statOf = (slug: string) => getStatistic(actor, slug, locale) ?? [];
  const lores = loreSlugs(actor).flatMap(statOf);
  const line = (s: { label: string; mod: number }): string => `${s.label}: ${input.total + s.mod}`;
  if (target?.type !== 'npc') {
    return { lines: [...KNOWLEDGE_SKILLS.flatMap(statOf), ...lores].map(line) };
  }
  const knowledge = knowledgeOf(target);
  const skills = knowledge.skills.flatMap(statOf);
  const results = (total: number, dcs: readonly (number | null)[]): string =>
    dcs
      .map((dc) =>
        dc === null
          ? '-'
          : DEGREE_LABELS[calculateDegreeOfSuccess(total, dc, input.total).degree][
              locale === 'ru' ? 0 : 1
            ],
      )
      .join(' / ');
  const dcText = (dcs: readonly (number | null)[]): string =>
    `${locale === 'ru' ? 'КС' : 'DC'} ${dcs.map((dc) => dc ?? '-').join(' / ')}`;
  const standard = knowledge.standard.attempts.slice(0, 4);
  const [general, specific] = knowledge.lore.map(({ attempts }) => attempts) as [
    readonly (number | null)[],
    readonly (number | null)[],
  ];
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  return {
    lines: [...skills, ...lores].map(line),
    gmLines: [
      `${t('Навыки по попыткам', 'Skills by attempt')}: ${dcText(standard)}`,
      ...skills.map((s) => `${line(s)} (${results(input.total + s.mod, standard)})`),
      ...(lores.length > 0
        ? [
            `${t('Общее знание', 'Unspecific lore')}: ${dcText(general)}`,
            `${t('Точное знание', 'Specific lore')}: ${dcText(specific)}`,
            ...lores.map(line),
          ]
        : []),
    ],
  };
}

function loreSlugs(actor: ActorDocument): string[] {
  const derived = rec(actor.system.derived);
  if (actor.type === 'character') {
    return (
      (derived.loreSkills as readonly { slug: string }[] | undefined)?.map((l) => l.slug) ?? []
    );
  }
  return actor.type === 'npc' ? Object.keys(rec(derived.skills)).filter(isLore) : [];
}

interface Side {
  readonly token: TokenDocument | null;
  readonly actor: ActorDocument | null;
  readonly conditions: ConditionMap;
  readonly immunities: ReadonlySet<string>;
  readonly set: Record<string, number | boolean | null>;
  readonly addItems: ItemDocument[];
  readonly removeItemIds: string[];
}

function sideOf(token: TokenDocument | null, rawActor: ActorDocument | null): Side {
  const actor = prepared(rawActor);
  const iwr = rec(rec(actor?.system.derived).iwr);
  const immunities = Array.isArray(iwr.immunities) ? iwr.immunities : [];
  return {
    token,
    actor,
    conditions: conditionsOf(token, actor),
    immunities: new Set(immunities.map((im) => text(rec(im).type))),
    set: {},
    addItems: [],
    removeItemIds: [],
  };
}

/** Traits that make a whole action useless against a creature immune to them. */
const IMMUNITY_TRAITS = [
  'mental',
  'emotion',
  'fear',
  'fear-effects',
  'auditory',
  'linguistic',
] as const;

/** Flat check against persistent damage (`ConditionPF2e#rollRecovery`). */
const RECOVERY = 'persistent-recovery';

function recoveryOutcome(
  { check, degree, actor }: CheckOutcomeInput,
  t: (ru: string, en: string) => string,
  locale: Locale,
): CheckOutcomeResult | null {
  const entries = readPersistentDamage(actor);
  const entry = entries.find(({ id }) => id === check.item);
  if (!entry || !degree?.toLowerCase().endsWith('success')) return null;
  const left = entries.filter((other) => other !== entry);
  const type = persistentTypeName(entry.damageType, locale);
  return {
    changes: [
      {
        who: 'self',
        system: { persistentDamage: left },
        ...(left.length === 0 ? { conditions: { 'persistent-damage': null } } : {}),
      },
    ],
    lines: [t(`Продолжительный урон прекратился: ${type}`, `Persistent damage ended: ${type}`)],
  };
}

/**
 * The affliction moves to another stage or ends. What the stage does to the creature follows from the
 * change of the item (`afflictionEvents.ts`).
 */
function afflictionOutcome(
  { check, degree, actor }: CheckOutcomeInput,
  t: (ru: string, en: string) => string,
  locale: Locale,
): CheckOutcomeResult | null {
  const item = afflictionOf(actor, check);
  if (!item || !degree) return null;
  const name = afflictionName(item, locale);
  const before = statusOf(item);
  const { stage, successes, repeats = false } = stageAfterSave(item, degree);
  if (stage === 0) {
    return {
      changes: [{ who: 'self', removeItemIds: [item.id] }],
      lines: [t(`Недуг прошёл: ${name}`, `The affliction is over: ${name}`)],
    };
  }
  const moved = withStatus(item, {
    stage,
    progress: successes,
    repeats: repeats ? before.repeats + 1 : before.repeats,
    // The time of the stage starts anew, that of the onset goes on
    entered: before.onset ? before.entered : null,
  });
  const line = (): string => {
    if (before.onset) {
      return t(
        `Недуг подействует, когда пройдёт инкубационный период: стадия ${stage}`,
        `The affliction takes hold after its onset: stage ${stage}`,
      );
    }
    if (repeats) return t(`Стадия ${stage} повторяется`, `Stage ${stage} repeats`);
    if (stage !== before.stage) {
      return t(`Стадия: ${before.stage} → ${stage}`, `Stage: ${before.stage} → ${stage}`);
    }
    return t(
      `Стадия прежняя: ${stage} (нужен ещё один успех подряд)`,
      `The stage stays: ${stage} (one more success in a row is needed)`,
    );
  };
  return {
    changes: [{ who: 'self', removeItemIds: [item.id], addItems: [moved] }],
    lines: [line()],
  };
}

interface LastingEffect {
  readonly slug: string;
  readonly description: string;
  readonly icon: string;
  readonly onToken: boolean;
  /** What our rules read from it. */
  readonly mark: Record<string, unknown>;
}

/** An effect of ours that lasts by the turns of the creature it comes from. */
function lastingEffect(
  name: string,
  until: Until,
  from: { readonly actor: ActorDocument | null; readonly token: TokenDocument | null },
  extra: LastingEffect,
): ItemDocument {
  const item = createPf2eItem(
    'effect',
    name,
    {
      slug: extra.slug,
      description: extra.description,
      duration: {
        value: until === 'turn-end' ? 0 : 1,
        unit: 'rounds',
        expiry: until === 'next-turn-start' ? 'turn-start' : 'turn-end',
        sustained: false,
      },
      tokenIconShow: extra.onToken,
    },
    { img: extra.icon },
  );
  const origin = { actor: from.actor?.id ?? null, token: from.token?.id ?? null, item: null };
  return {
    ...item,
    system: { ...item.system, context: { origin } },
    flags: { ...item.flags, pf2e: { ...extra.mark, untilNextTurn: until !== 'turn-end' } },
  };
}

/** A tricked scroll or wand can be used until the end of the turn without another check. */
function trickOutcome(
  { actor, token, check, degree }: CheckOutcomeInput,
  t: (ru: string, en: string) => string,
  locale: Locale,
): CheckOutcomeResult | null {
  const item = actor?.items.find((it) => it.id === check.item);
  if (!actor || !item || (degree !== 'success' && degree !== 'criticalSuccess')) return null;
  const isSame = (it: ItemDocument): boolean =>
    rec(rec(rec(it.flags).pf2e).trickedItem).item === item.id;
  const name = publicNameOf(item, locale);
  const effect = lastingEffect(
    `${TRICK_MAGIC_ITEM[locale]}: ${name}`,
    'turn-end',
    { actor, token },
    {
      slug: 'effect-trick-magic-item',
      description: t(
        `До конца хода можно применять предмет «${name}» без новой проверки.`,
        `${name} can be used without another check until the end of the turn.`,
      ),
      icon: publicImgOf(item),
      onToken: false,
      mark: { trickedItem: { item: item.id, skill: check.statistic } },
    },
  );
  return {
    changes: [
      {
        who: 'self',
        addItems: [effect],
        removeItemIds: actor.items.filter(isSame).map((it) => it.id),
      },
    ],
    lines: [
      t(`Предмет подчинился до конца хода: ${name}`, `Usable until the end of the turn: ${name}`),
    ],
  };
}

export function resolveCheckOutcome(input: CheckOutcomeInput): CheckOutcomeResult | null {
  const { check, degree } = input;
  const locale: Locale = input.locale ?? 'ru';
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);

  if (check.action === RECOVERY) return recoveryOutcome(input, t, locale);
  if (check.action === AFFLICTION_SAVE) return afflictionOutcome(input, t, locale);
  if (check.action === TRICK_MAGIC_ITEM.slug) return trickOutcome(input, t, locale);

  if (check.action === 'recall-knowledge' && !check.statistic) {
    return { changes: [], ...knowledgeReport(input, locale) };
  }

  const sides: Record<Who, Side> = {
    self: sideOf(input.token, input.actor),
    target: sideOf(input.targetToken, input.targetActor),
  };

  if (check.action === 'strike') {
    const spent = input.isMelee
      ? feintEffectsAgainst(sides.target.actor, sides.self).filter((e) => e.until === 'next-attack')
      : [];
    return spent.length > 0
      ? { changes: [{ who: 'target', removeItemIds: spent.map((e) => e.id) }], lines: [] }
      : null;
  }

  const def = actionCheckOf(check.action, check.variant);
  const choices = (degree && def?.options?.[degree]) ?? [];
  const chosen = choices.find((o) => o.id === input.option);
  if (input.option && !chosen) return null;
  const apply = chosen?.apply ?? (degree ? def?.outcome?.[degree] : undefined);
  const lines: string[] = [];
  const missing: string[] = [];
  const who = (side: Who): string =>
    side === 'target' ? t('Цель', 'Target') : t('Исполнитель', 'Self');
  const conditionName = (slug: string, value?: number): string => {
    const spec = CONDITION_CATALOG[normalizeConditionSlug(slug) ?? 'prone'];
    return `${locale === 'ru' ? spec.ru : spec.en}${value ? ` ${value}` : ''}`;
  };
  const usable = (side: Who): boolean => sides[side].actor !== null || sides[side].token !== null;

  const blocked = (def?.traits ?? []).find(
    (trait) =>
      (IMMUNITY_TRAITS as readonly string[]).includes(trait) &&
      (sides.target.immunities.has(trait) ||
        (trait === 'fear' && sides.target.immunities.has('fear-effects'))),
  );

  const setValue = (side: Who, slug: string, value: number | true): void => {
    if (!usable(side)) return;
    if (sides[side].immunities.has(slug)) {
      lines.push(`${who(side)}: ${t('невосприимчивость', 'immune')} (${conditionName(slug)})`);
      return;
    }
    sides[side].set[slug] = value;
    lines.push(`${who(side)}: ${conditionName(slug, value === true ? undefined : value)}`);
  };

  const other = (side: Who): Who => (side === 'self' ? 'target' : 'self');

  /** Timers of a condition that `by` has caused, or all of them. */
  const timersOf = (side: Who, slug: string, by?: Who): ItemDocument[] =>
    conditionTimers(sides[side].actor)
      .filter((c) => c.slug === slug)
      .map((c) => c.item)
      .filter((item) => !by || comesFrom(item, sides[by].token, sides[by].actor));

  /** An effect of ours that lasts by the turns of `by`. */
  const lasting = (
    name: string,
    { until, by }: { readonly until: Until; readonly by: Who },
    extra: LastingEffect,
  ): ItemDocument => lastingEffect(name, until, sides[by], extra);

  const sink: OutcomeSink = {
    holds: ['grabbed', 'restrained'].some(
      (slug) => sides.target.conditions[slug] && timersOf('target', slug, 'self').length > 0,
    ),
    has: (side, slug) => Boolean(sides[side].conditions[slug]),
    add(side, slug, value, lasts) {
      const { actor, conditions, immunities, addItems, removeItemIds } = sides[side];
      const now = conditions[slug];
      const enough = value === undefined ? Boolean(now) : num(now) >= value;
      // A condition nothing measures lasts anyway
      if (enough && timersOf(side, slug).length === 0) return;
      setValue(side, slug, enough && now ? now : (value ?? true));
      if (!actor || immunities.has(slug)) return;
      removeItemIds.push(...timersOf(side, slug, lasts?.by).map((it) => it.id));
      if (!lasts) return;
      addItems.push(
        lasting(conditionName(slug), lasts, {
          slug: `effect-${check.action}-${slug}`,
          description: '',
          icon: resolvePf2eIcon(`icons/conditions/${slug}.webp`, 'condition'),
          onToken: false,
          mark: { timedCondition: slug },
        }),
      );
    },
    release(side, by, ...slugs) {
      for (const slug of slugs) {
        const all = timersOf(side, slug);
        const own = timersOf(side, slug, by);
        if (all.length === own.length) sink.clear(side, slug);
        else sides[side].removeItemIds.push(...own.map((it) => it.id));
      }
    },
    change(side, slug, delta) {
      const next = Math.max(0, num(sides[side].conditions[slug]) + delta);
      if (next > 0) setValue(side, slug, next);
      else sink.clear(side, slug);
      return next;
    },
    clear(side, ...slugs) {
      for (const slug of slugs) {
        if (!sides[side].conditions[slug]) continue;
        sides[side].set[slug] = null;
        sides[side].removeItemIds.push(...timersOf(side, slug).map((it) => it.id));
        lines.push(`${who(side)}: ${t('снято', 'removed')} «${conditionName(slug)}»`);
      }
    },
    effect(side, slug, choices) {
      const { actor } = sides[side];
      if (!actor) return;
      const ref = slugRef('effect', slug);
      const entry = pf2eEffectLibrary.lookup(ref);
      if (entry === undefined) missing.push(ref);
      if (!entry) return;
      const { items } = buildEffectItems({
        entry,
        ref,
        actor,
        origin: side === 'self' ? actor : sides[other(side)].actor,
        originTokenId: input.token?.id ?? null,
        locale,
        choices,
        autoChoose: true,
      });
      const [first] = items ?? [];
      if (!first) return;
      sides[side].removeItemIds.push(
        ...actor.items.filter((it) => itemSlugOf(it) === slug).map((it) => it.id),
      );
      sides[side].addItems.push(...items!);
      lines.push(`${who(side)}: ${first.name}`);
    },
    offGuardAgainst(side, until) {
      const attacker = sides[other(side)];
      const { actor } = sides[side];
      if (!actor || sides[side].immunities.has('off-guard')) return;
      const name = t('Застигнут врасплох (Финт)', 'Off-Guard (Feint)');
      const next = until === 'next-attack';
      const item = lasting(
        name,
        // Both results are counted by the turns of the creature that Feints
        { until: next ? 'turn-end' : 'next-turn-end', by: 'self' },
        {
          slug: 'effect-feint-off-guard',
          description: next
            ? t(
                'Застигнут врасплох против следующей атаки ближнего боя того, кто совершил Финт.',
                'Off-guard against the next melee attack of the creature that Feinted.',
              )
            : t(
                'Застигнут врасплох против атак ближнего боя второго участника Финта.',
                'Off-guard against melee attacks of the other creature in the Feint.',
              ),
          icon: resolvePf2eIcon('icons/conditions/off-guard.webp', 'condition'),
          onToken: true,
          mark: {
            offGuardAgainst: {
              token: attacker.token?.id ?? null,
              actor: attacker.actor?.id ?? null,
              until,
            },
          },
        },
      );
      sides[side].removeItemIds.push(...feintEffectsAgainst(actor, attacker).map((e) => e.id));
      sides[side].addItems.push(item);
      lines.push(`${who(side)}: ${name}`);
    },
  };

  if (blocked && degree !== 'criticalFailure') {
    if (apply) {
      lines.push(`${who('target')}: ${t('невосприимчивость к действию', 'immune to the action')}`);
    }
  } else apply?.(sink);

  if (missing.length > 0) {
    return { changes: [], lines: [], pending: pf2eEffectLibrary.load(missing) };
  }

  const changes = (['self', 'target'] as const).flatMap((side): CheckOutcomeChange[] => {
    const { set, addItems } = sides[side];
    const removeItemIds = [...new Set(sides[side].removeItemIds)];
    const empty = Object.keys(set).length + addItems.length + removeItemIds.length === 0;
    return empty ? [] : [{ who: side, conditions: set, addItems, removeItemIds }];
  });
  return {
    changes,
    lines,
    manual: input.getSetting?.('automateActionResults') === false,
    rolls: degree && !chosen ? followUpRolls(check, degree, t) : [],
    ...(choices.length > 0 && !chosen
      ? { options: choices.map((o) => ({ id: o.id, label: t(...o.label) })) }
      : {}),
  };
}

/** What changes a Treat Wounds roll, in the variant of its check: `b10hr`. */
interface TreatWoundsOptions {
  readonly bonus: number;
  readonly magicHands: boolean;
  readonly risky: boolean;
  readonly mortal: boolean;
}

export const treatWoundsVariant = (o: TreatWoundsOptions): string =>
  `b${o.bonus}${o.magicHands ? 'h' : ''}${o.risky ? 'r' : ''}${o.mortal ? 'm' : ''}`;

function treatWoundsOptions(variant: string | undefined): TreatWoundsOptions {
  const [, bonus, hands, risky, mortal] = /^b(\d+)(h?)(r?)(m?)$/.exec(variant ?? '') ?? [];
  return {
    bonus: num(bonus),
    magicHands: Boolean(hands),
    risky: Boolean(risky),
    mortal: Boolean(mortal),
  };
}

function followUpRolls(
  check: CheckOutcomeInput['check'],
  degree: DegreeOfSuccess,
  t: (ru: string, en: string) => string,
): SheetRollRequest[] {
  const roll = (label: string, formula: string, damageType?: string): SheetRollRequest => ({
    label,
    formula,
    kind: 'damage',
    damageType,
    skipDialog: true,
  });
  if (check.action === 'trip' && degree === 'criticalSuccess') {
    return [roll(t('Сбить с ног: урон', 'Trip: damage'), '1d6', 'bludgeoning')];
  }
  if (check.action !== 'treat-wounds') return [];
  const { bonus: flat, magicHands, risky } = treatWoundsOptions(check.variant);
  const bonus = flat > 0 ? ` + ${flat}` : '';
  const die = magicHands ? 'd10' : 'd8';
  const rolls = risky ? [roll(t('Рискованная операция', 'Risky Surgery'), '1d8', 'slashing')] : [];
  if (degree === 'criticalSuccess' || degree === 'success') {
    rolls.push(
      roll(
        t('Лечить раны: исцеление', 'Treat Wounds: healing'),
        `${degree === 'success' ? 2 : 4}${die}${bonus}`,
        'healing',
      ),
    );
  } else if (degree === 'criticalFailure') {
    rolls.push(roll(t('Лечить раны: урон', 'Treat Wounds: damage'), '1d8'));
  }
  return rolls;
}
