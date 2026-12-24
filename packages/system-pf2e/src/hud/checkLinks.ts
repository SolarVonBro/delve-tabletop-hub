import type { SheetRollRequest, TextCheckLink, TextLinkViewer, TokenHudInteractionResult } from '@delve/sdk';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { statisticModifiers, totalOf } from './actionRolls.js';
import { num, type HudActionContext, type HudLocale } from './shared.js';
import { getStatistic } from './stats.js';
import { SAVE_LABELS, SKILL_DEFINITIONS } from '../constants/index.js';

/**
 * `@Check[athletics|dc:20|traits:…]` in rules texts, as `TextEditorPF2e.#createSingleCheck` of the system
 * shows it and `inline-roll-links.ts` rolls it.
 */

type Params = Readonly<Record<string, string>>;

const slugOf = (params: Params): string =>
  (params['type'] ?? params['value'] ?? '').trim().toLowerCase().replace(/\s+/g, '-');

const againstOf = (params: Params): string | undefined =>
  (params['against'] || params['defense'])?.trim().toLowerCase();

const isSave = (slug: string): slug is keyof typeof SAVE_LABELS => slug in SAVE_LABELS;

function statisticName(slug: string, locale: HudLocale): string {
  const known = isSave(slug)
    ? SAVE_LABELS[slug]
    : slug === 'perception'
      ? { ru: 'Внимание', en: 'Perception' }
      : slug === 'flat'
        ? { ru: 'Чистая проверка', en: 'Flat Check' }
        : (SKILL_DEFINITIONS as Record<string, { ru: string; en: string } | undefined>)[slug];
  if (known) return known[locale];
  return slug.replace(/(^|-)(\p{L})/gu, (_m, dash: string, ch: string) => (dash ? ' ' : '') + ch.toUpperCase());
}

function labelOf(params: Params, locale: HudLocale): string {
  const slug = slugOf(params);
  const name = statisticName(slug, locale);
  if (params['basic'] !== 'true' || !isSave(slug)) return name;
  return locale === 'ru' ? `${name} (базовый спасбросок)` : `Basic ${name}`;
}

/** A number, or `@self.level`: the DC of the level of whoever rolls. Anything else needs the item. */
function fixedDc(params: Params): number | null {
  const raw = params['dc']?.trim();
  return raw && /^\d+$/.test(raw) ? Number(raw) + num(Number(params['adjustment'] ?? 0)) : null;
}

/** Players see the DCs of their own creatures; those of the GM stay hidden (`showDC`, `metagame_showDC`). */
function seesDc(params: Params, viewer: TextLinkViewer): boolean {
  switch (params['showdc']) {
    case 'all':
      return true;
    case 'none':
      return false;
    case 'gm':
      return viewer.isGm;
    case 'owner':
      return viewer.isGm || viewer.knowsDc === true;
    default:
      return viewer.isGm || viewer.knowsDc === true || viewer.getSetting?.('metagameShowDcs') === true;
  }
}

export function pf2eCheckLink(params: Params, locale: HudLocale, viewer: TextLinkViewer): TextCheckLink | null {
  if (!slugOf(params)) return null;
  const label = labelOf(params, locale);
  const dc = fixedDc(params);
  if (dc === null) return { label };
  if (!seesDc(params, viewer)) return { label, dcHidden: true };
  return { label: locale === 'ru' ? `${label}, КС ${dc}` : `DC ${dc} ${label}` };
}

const LINK_PREFIX = 'check-link:';

/** `check-link:<parameters of the link>`. Returns `undefined` for the actions of other modules. */
export function handleCheckLink(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  if (!actionId.startsWith(LINK_PREFIX)) return undefined;
  const params = Object.fromEntries(new URLSearchParams(actionId.slice(LINK_PREFIX.length)));
  const slug = slugOf(params);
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
  const dc = fixedDc(params);
  const rollRequest: SheetRollRequest = {
    label: params['name'] ? `${params['name']} (${labelOf(params, locale)})` : labelOf(params, locale),
    formula: formatCheckFormula(totalOf(modifiers)),
    kind: isSave(slug) ? 'save' : flat || slug === 'perception' ? 'check' : 'skill',
    modifiers,
    traits: (params['traits'] ?? '')
      .split(',')
      .map((trait) => trait.trim())
      .filter(Boolean),
    ...(dc !== null ? { dc, dcHidden: params['dc-hidden'] === 'true' } : {}),
    // A save goes against the creature of the text, any other check against the target
    ...(dc === null && against && !isSave(slug)
      ? { check: { action: 'against-defense', variant: against, statistic: slug } }
      : {}),
  };
  return { rollRequest };
}
