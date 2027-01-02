import type {
  SheetRollRequest,
  TextAreaLink,
  TextCheckLink,
  TextLink,
  TextLinkViewer,
  TextSource,
  TokenHudInteractionResult,
} from '@delve/sdk';
import {
  isDcHidden,
  resolveFormulaData,
  type ActorDocument,
  type ItemDocument,
} from '@delve/shared';
import { calculateLevelBasedDC, livePreparation } from '../actors/index.js';
import { levelOf } from '../checks/context.js';
import { rollDataOf, slugOfItem } from '../checks/rollData.js';
import { SAVE_LABELS, SKILL_DEFINITIONS, slugifyPf2e } from '../constants/index.js';
import { parseTextDamage } from '../damage/inlineFormula.js';
import { applyModifierAdjustments, type RuleElementSynthetics } from '../rules/elements/index.js';
import {
  buildRollOptions,
  formatCheckFormula,
  resolveStatisticModifiers,
  type Pf2eModifierInput,
} from '../rules/modifiers/index.js';
import { statisticModifiers, totalOf } from './actionRolls.js';
import type { HudActionContext, HudLocale } from './shared.js';
import { dcOfStatistic, getStatistic, secretRollMode, statisticCheck } from './stats.js';

/**
 * `@Check[athletics|dc:20|traits:…]` in rules texts, as `TextEditorPF2e.#createCheck` of the system shows it
 * and `inline-roll-links.ts` rolls it.
 */

type Params = Readonly<Record<string, string>>;

const wordsOf = (text: string | undefined): string[] =>
  (text ?? '')
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);
const unique = (words: readonly string[]): string[] => [...new Set(words)];

export const linkSlug = (params: Params): string =>
  (params['type'] ?? params['value'] ?? '').trim().toLowerCase().replace(/\s+/g, '-');

const againstOf = (params: Params): string | undefined =>
  (params['against'] || params['defense'])?.trim().toLowerCase() || undefined;

const isSave = (slug: string): slug is keyof typeof SAVE_LABELS => slug in SAVE_LABELS;

/** The roller of a save is the target of the effect the text describes. */
const isRolledByTarget = (params: Params): boolean =>
  params['rollerrole'] === 'target' ||
  (params['rollerrole'] !== 'origin' && isSave(linkSlug(params)));

function statisticName(slug: string, locale: HudLocale): string {
  const known = isSave(slug)
    ? SAVE_LABELS[slug]
    : slug === 'perception'
      ? { ru: 'Внимание', en: 'Perception' }
      : slug === 'flat'
        ? { ru: 'Чистая проверка', en: 'Flat Check' }
        : (SKILL_DEFINITIONS as Record<string, { ru: string; en: string } | undefined>)[slug];
  if (known) return known[locale];
  return slug.replace(
    /(^|-)(\p{L})/gu,
    (_m, dash: string, ch: string) => (dash ? ' ' : '') + ch.toUpperCase(),
  );
}

function labelOf(params: Params, locale: HudLocale): string {
  const slug = linkSlug(params);
  const name = statisticName(slug, locale);
  if (params['basic'] !== 'true' || !isSave(slug)) return name;
  return locale === 'ru' ? `${name} (базовый спасбросок)` : `Basic ${name}`;
}

const ICONS: Readonly<Record<string, string>> = {
  fortitude: 'heart-pulse',
  reflex: 'footprints',
  will: 'brain',
  perception: 'eye',
};

const whole = (text: string | undefined): number | null =>
  text !== undefined && /^[+-]?\d+$/.test(text.trim()) ? Number(text) : null;

/** `resolve(@actor.level + 5)`: a number that the creature or the item of the text gives. */
function resolved(text: string, source: TextSource | undefined): number | null {
  const formula = /^resolve\((.+)\)$/.exec(text)?.[1];
  if (!formula || !source || (!source.actor && !source.item)) return null;
  const data = rollDataOf(source.actor, source.item, source.rank);
  const filled = resolveFormulaData(formula, data);
  if (filled.status !== 'resolved') return null;
  const term = parseTextDamage(filled.formula)?.base[0]?.terms;
  return term?.every(({ dice }) => !dice)
    ? term.reduce((sum, { modifier }) => sum + modifier, 0)
    : null;
}

/** The DC of the text as the creature has it now: elite, weak, frightened (`getCheckDC`). */
function ownDc(base: number, params: Params, { actor, item }: TextSource): number {
  const derived = actor?.system.derived as
    | {
        synthetics?: RuleElementSynthetics;
        rollOptions?: readonly string[];
        adjustment?: string;
        domainModifiers?: ReadonlyMap<string, readonly Pf2eModifierInput[]>;
      }
    | undefined;
  if (!actor || !derived) return base;
  const { synthetics, adjustment } = derived;
  const isFlat = linkSlug(params) === 'flat';
  const name = params['name'] ?? item?.name ?? linkSlug(params);
  const domains = isFlat
    ? ['inline-flat-check-dc']
    : [
        'all',
        'inline-dc',
        ...(item ? [`${item.id}-inline-dc`] : []),
        `${slugifyPf2e(name)}-inline-dc`,
      ];
  const options = new Set([
    ...(derived.rollOptions ?? []),
    ...itemOptions(item),
    `inline-dc:value:${base}`,
    ...wordsOf(params['traits']).flatMap((trait) => [trait, `item:trait:${trait}`]),
  ]);
  const template = isFlat ? 0 : adjustment === 'elite' ? 2 : adjustment === 'weak' ? -2 : 0;
  const modifiers: Pf2eModifierInput[] = [
    { slug: 'base', label: 'base', type: 'untyped', modifier: base - 10 + template },
    ...domains.flatMap((domain) => derived.domainModifiers?.get(domain) ?? []),
  ];
  const adjusted = applyModifierAdjustments(
    'inline-dc',
    modifiers,
    synthetics?.modifierAdjustments ?? [],
    options,
    domains,
  );
  return (
    10 +
    resolveStatisticModifiers('inline-dc', '', adjusted, options, { captureTraces: false })
      .totalModifier
  );
}

/** What the item of a text tells the predicates of rules. */
export const itemOptions = (item: ItemDocument | null): string[] => {
  if (!item) return [];
  return [
    ...[...buildRollOptions({ item })].filter((option) => option.startsWith('item:')),
    `item:${slugOfItem(item)}`,
  ];
};

const traitsOfItem = (item: ItemDocument | null): string[] => {
  const { traits } = (item?.system as { traits?: unknown } | undefined) ?? {};
  const list = Array.isArray(traits) ? traits : (traits as { value?: unknown } | undefined)?.value;
  return Array.isArray(list)
    ? list.filter((trait): trait is string => typeof trait === 'string')
    : [];
};

export const mergedTraits = (params: Params, item: ItemDocument | null): string[] => {
  const own = params['overridetraits'];
  return unique([
    ...wordsOf(params['traits']),
    ...(own ? wordsOf(own === 'true' ? '' : own) : traitsOfItem(item)),
  ]);
};

/** The link with everything its creature and item add. Doing it twice changes nothing. */
function settled(params: Params, viewer: TextLinkViewer): Record<string, string> {
  const { source = { actor: null, item: null } } = viewer;
  const { value: _value, defense: _defense, dc: text, adjustment, showdc, ...rest } = params;
  const isFixed = params['immutable'] === 'true';
  const base = text ? (whole(text) ?? resolved(text, source)) : null;
  const by = whole(adjustment) ?? 0;
  // What `resolve` gives is final already
  const dc =
    base === null
      ? null
      : (isFixed || whole(text) === null ? base : ownDc(base, params, source)) + by;
  const against = againstOf(params);
  const name = params['name'] ?? source.item?.name;
  const traits = mergedTraits(params, source.item);
  const options = unique([
    ...(params['basic'] === 'true' ? ['damaging-effect'] : []),
    ...wordsOf(params['options']),
  ]).sort();
  const known = ['all', 'gm', 'owner', 'none'].includes(showdc ?? '');
  return {
    ...rest,
    type: linkSlug(params),
    ...(dc !== null
      ? { dc: String(dc), immutable: 'true' }
      : {
          // An unresolved formula stays in the link: the creature of the roll may still resolve
          // it, and a reader without its context is never shown an invented number.
          ...(text ? { dc: text } : {}),
          ...(by ? { adjustment: String(by) } : {}),
        }),
    ...(against ? { against } : {}),
    ...(name ? { name } : {}),
    ...(traits.length > 0 ? { traits: traits.join(',') } : {}),
    ...(options.length > 0 ? { options: options.join(',') } : {}),
    showdc: known
      ? showdc!
      : source.hasPlayerOwner || viewer.getSetting?.('metagameShowDcs') === true
        ? 'all'
        : 'gm',
  };
}

/** The DC to show; one against the roller or the target nobody knows yet. */
function visibleDc(params: Params, { source }: TextLinkViewer, locale: HudLocale): number | null {
  const fixed = whole(params['dc']);
  if (fixed !== null) return fixed;
  const against = againstOf(params);
  if (!against || params['dc'] || !isRolledByTarget(params)) return null;
  const stat = source?.actor && getStatistic(source.actor, against, locale, source.item);
  return stat ? dcOfStatistic(stat) + (whole(params['adjustment']) ?? 0) : whole(params['shown']);
}

export function pf2eCheckLink(
  params: Params,
  locale: HudLocale,
  viewer: TextLinkViewer,
): TextCheckLink | null {
  const slug = linkSlug(params);
  if (!slug) return null;
  const known = settled(params, viewer);
  const label = labelOf(params, locale);
  const link = {
    icon: ICONS[slug] ?? 'dice-d20',
    name: known['name'] ?? statisticName(slug, locale),
    ...(params['roller'] === 'self' && viewer.source?.actor && !viewer.isGm && !viewer.mayAct
      ? { plain: true }
      : {}),
  };
  const dc = visibleDc(known, viewer, locale);
  const { showdc } = known;
  // The reader's own text hides nothing, unless it says so; for the others the link still carries `gm`
  const sees =
    showdc === 'all' ||
    (viewer.knowsDc === true && !params['showdc']) ||
    (showdc !== 'none' && viewer.isGm) ||
    (showdc === 'owner' && viewer.mayAct === true);
  if (dc === null) {
    return { ...link, label, params: known, ...(isDcHidden(known) ? { dcHidden: true } : {}) };
  }
  if (!sees) return { ...link, label, params: known, dcHidden: true };
  return {
    ...link,
    label: locale === 'ru' ? `${label}, КС ${dc}` : `DC ${dc} ${label}`,
    // Readers without the creature see the DC of its own statistic as well
    params: known['dc'] || showdc !== 'all' ? known : { ...known, shown: String(dc) },
  };
}

const AREA_LABELS: Readonly<Record<string, readonly [ru: string, en: string, icon: string]>> = {
  burst: ['взрыв', 'burst', 'circle'],
  cone: ['конус', 'cone', 'triangle'],
  cube: ['куб', 'cube', 'square'],
  cylinder: ['цилиндр', 'cylinder', 'circle'],
  emanation: ['эманация', 'emanation', 'circle-dot'],
  line: ['линия', 'line', 'minus'],
  ring: ['кольцо', 'ring', 'circle'],
  square: ['квадрат', 'square', 'square'],
};

export function pf2eAreaLink(
  params: Params,
  locale: HudLocale,
  viewer: TextLinkViewer,
): TextAreaLink | null {
  const area = AREA_LABELS[linkSlug(params)];
  const text = params['distance'] ?? '';
  const distance = whole(text) ?? resolved(text, viewer.source);
  if (!area || !distance) return null;
  return {
    label: locale === 'ru' ? `${area[0]} ${distance} фт` : `${distance}-foot ${area[1]}`,
    icon: area[2],
    distance,
  };
}

// --- The roll -------------------------------------------------------------------------------------------

/** The DC of a link; the creature of its text is the other side, or nobody is. */
export function dcOfLink(
  { params, actor, item, rank }: TextLink,
  roller: ActorDocument,
  opposer: ActorDocument | null,
  locale: HudLocale,
): number | null {
  const fixed = whole(params['dc']);
  if (fixed !== null) return fixed;
  const by = whole(params['adjustment']) ?? 0;
  if (params['dc'] === '@self.level') {
    const { proficiencyWithoutLevel } = livePreparation();
    return calculateLevelBasedDC(levelOf(roller), { proficiencyWithoutLevel }) + by;
  }
  const dcText = params['dc'] ?? '';
  if (dcText.startsWith('resolve(')) {
    const value = resolved(dcText, { actor, item, ...(rank !== undefined ? { rank } : {}) });
    return value === null ? null : value + by;
  }
  const against = againstOf(params);
  const creature = opposer ?? actor;
  const stat = against && creature ? getStatistic(creature, against, locale, item) : null;
  return stat ? dcOfStatistic(stat) + by : null;
}

/** An action of the creature that rolls: its name is on the card, and rules know about it. */
export function optionsOfLink({ params, item }: TextLink, traits: readonly string[]): string[] {
  if (!item) return [];
  const isAction = item.type === 'action' || item.type === 'feat';
  const byTarget = isRolledByTarget(params);
  const about = isAction || (byTarget && item.type !== 'weapon') ? itemOptions(item) : [];
  if (!isAction) return about;
  const slug = slugOfItem(item);
  const { actionType, actions } = item.system as { actionType?: unknown; actions?: unknown };
  const cost = actionType === 'action' ? actions : actionType === 'passive' ? null : actionType;
  return [
    ...about,
    `${byTarget ? 'origin' : 'target'}:action:slug:${slug}`,
    ...(cost && !byTarget && !params['overridetraits']
      ? [
          `action:${slug}`,
          `action:cost:${String(cost)}`,
          `self:action:slug:${slug}`,
          `self:action:cost:${String(cost)}`,
          ...traits.map((trait) => `self:action:trait:${trait}`),
        ]
      : []),
  ];
}

const LINK_PREFIX = 'check-link:';

/** `check-link:<parameters of the link>`. Returns `undefined` for the actions of other modules. */
export function handleCheckLink(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  if (!actionId.startsWith(LINK_PREFIX)) return undefined;
  const params = Object.fromEntries(new URLSearchParams(actionId.slice(LINK_PREFIX.length)));
  const slug = linkSlug(params);
  const { t, locale, prepared } = ctx;
  const flat = slug === 'flat';
  const stat = flat ? null : getStatistic(prepared, slug, locale);
  if (!flat && !stat) {
    return {
      refused: true,
      message: t(
        `У существа нет показателя «${statisticName(slug, locale)}»`,
        `The creature has no ${statisticName(slug, locale)}`,
      ),
    };
  }
  const modifiers = stat ? statisticModifiers(stat, locale) : [];
  const against = againstOf(params);
  const dc = whole(params['dc']);
  const byTarget = isRolledByTarget(params);
  const versusText = byTarget || params['targetowner'] === 'true';
  const traits = wordsOf(params['traits']);
  const options = unique([
    ...wordsOf(params['options']),
    ...traits.flatMap((trait) => [trait, `item:trait:${trait}`]),
  ]);
  const rollRequest: SheetRollRequest = {
    label: params['name']
      ? `${params['name']} (${statisticName(slug, locale)})`
      : labelOf(params, locale),
    formula: formatCheckFormula(totalOf(modifiers)),
    kind: isSave(slug) ? 'save' : flat || slug === 'perception' ? 'check' : 'skill',
    modifiers,
    // Of a save they say what caused it, not what it is
    ...(isSave(slug) || flat ? {} : { traits }),
    rollMode: options.includes('secret') ? secretRollMode(ctx.viewer) : undefined,
    ...(dc !== null
      ? { dc: dc + (whole(params['adjustment']) ?? 0), dcHidden: params['showdc'] !== 'all' }
      : {}),
    check: {
      ...(flat
        ? { action: 'flat-check' }
        : !params['dc'] && against && !versusText
          ? { action: 'against-defense', variant: against, statistic: slug }
          : statisticCheck(slug)),
      ...(options.length > 0 ? { options } : {}),
      ...(versusText && !flat ? { versus: 'text' } : {}),
    },
  };
  return { rollRequest };
}
