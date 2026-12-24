import type { TextActionLink, TokenHudInteractionResult } from '@delve/sdk';
import { actionTraitsOf } from '../actions/index.js';
import { formatTraitLabel } from '../compendium/traitLabels.js';
import { SKILL_DEFINITIONS, SKILL_SLUGS } from '../constants/index.js';
import { handleAlternates } from './alternates.js';
import { handleDescribe } from './describe.js';
import type { HudActionContext, HudLocale } from './shared.js';
import { PF2E_EXTRA_ACTIONS, PF2E_SKILL_ACTION_GROUPS } from './skillActionsCatalog.js';

/**
 * `[[/act grapple dc=20 statistic=athletics variant=…]]` in rules texts, as `TextEditorPF2e.#createAction`
 * of the system shows it and `inline-roll-links.ts` runs it.
 */

/** Actions with a link in the texts but without a check in the sidebars. */
const OTHER_ACTIONS: Readonly<Record<string, readonly [ru: string, en: string]>> = {
  'avert-gaze': ['Отвести взгляд', 'Avert Gaze'],
  leap: ['Прыжок', 'Leap'],
  'take-cover': ['Укрыться', 'Take Cover'],
};

const DEFENSES: Readonly<Record<string, readonly [ru: string, en: string]>> = {
  ac: ['КБ', 'AC'],
  armor: ['КБ', 'AC'],
  fortitude: ['Стойкости', 'Fortitude DC'],
  perception: ['Внимания', 'Perception DC'],
  reflex: ['Рефлексов', 'Reflex DC'],
  will: ['Воли', 'Will DC'],
};

const statisticOf = (params: Readonly<Record<string, string>>): string | undefined =>
  params['statistic'] ?? params['stat'] ?? params['skill'];
const dcOf = (params: Readonly<Record<string, string>>): string | undefined =>
  params['difficulty-class'] ?? params['dc'];

function statisticLabel(slug: string, locale: HudLocale): string {
  if (slug === 'perception') return locale === 'ru' ? 'Внимание' : 'Perception';
  const known = (SKILL_SLUGS as readonly string[]).includes(slug);
  if (known) return SKILL_DEFINITIONS[slug as (typeof SKILL_SLUGS)[number]][locale];
  return slug.replace(/-/g, ' ');
}

/** Sidebar group that rolls the action: the asked statistic when the action has it there. */
function groupOf(slug: string, statistic: string | undefined): string | null {
  const groups = PF2E_SKILL_ACTION_GROUPS.filter((g) => g.actions.some((a) => a.key === slug));
  const group = groups.find((g) => g.statistic === statistic) ?? groups[0];
  if (group) return group.statistic;
  return PF2E_EXTRA_ACTIONS.some((a) => a.key === slug) ? 'extra' : null;
}

export function pf2eActionLink(
  slug: string,
  params: Readonly<Record<string, string>>,
  locale: HudLocale,
  isGm: boolean,
): TextActionLink | null {
  const ru = locale === 'ru';
  const def =
    PF2E_SKILL_ACTION_GROUPS.flatMap((g) => g.actions).find((a) => a.key === slug) ??
    PF2E_EXTRA_ACTIONS.find((a) => a.key === slug);
  const other = OTHER_ACTIONS[slug];
  if (!def && !other) return null;
  const sub =
    def && 'subVariants' in def
      ? def.subVariants?.find((v) => v.slug === params['variant'])
      : undefined;
  const name = def ? (ru ? def.labelRu : def.labelEn) : other![ru ? 0 : 1];
  const label = sub ? `${name} - ${ru ? sub.labelRu : sub.labelEn}` : name;

  const statistic = statisticOf(params);
  const details = statistic ? [statisticLabel(statistic, locale)] : [];
  const dc = dcOf(params);
  // The metagame setting that opens every DC to the players is off
  if (dc && isGm && ['all', 'gm'].includes(params['show-dc'] ?? 'gm')) {
    const defense = DEFENSES[dc]?.[ru ? 0 : 1] ?? statisticLabel(dc, locale);
    if (/^\d+$/.test(dc)) details.unshift(`${ru ? 'КС' : 'DC'} ${dc}`);
    else details.push(ru ? `против: ${defense}` : `vs ${defense}`);
  }
  const traits = [
    ...new Set([
      ...actionTraitsOf(slug, sub?.slug),
      ...(params['traits'] ?? '').split(',').filter(Boolean),
    ]),
  ];
  return {
    label,
    details: details.join(', ') || undefined,
    glyph: def && def.actionGlyph !== 'P' ? def.actionGlyph : undefined,
    traits: traits.map((trait) => formatTraitLabel(trait, locale)),
  };
}

const LINK_PREFIX = 'act-link:';

/** `act-link:<slug>[?<parameters of the link>]`. Returns `undefined` for the actions of other modules. */
export function handleActionLink(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  if (!actionId.startsWith(LINK_PREFIX)) return undefined;
  const [slug = '', query = ''] = actionId.slice(LINK_PREFIX.length).split('?', 2);
  const params = Object.fromEntries(new URLSearchParams(query));
  const statistic = statisticOf(params);
  const group = groupOf(slug, statistic);
  const values = new URLSearchParams();
  if (statistic && statistic !== group) values.set('statistic', statistic);
  const dc = dcOf(params);
  if (dc && /^\d+$/.test(dc)) values.set('dc', dc);
  const id = [group, slug, params['variant']?.replace(/[^a-z0-9-]/g, '')].filter(Boolean).join(':');
  const rolled = group && handleAlternates(ctx, `use-alternate:${id}?${values.toString()}`);
  // Leap, Take Cover, Point Out: nothing to roll, the text of the action goes to the chat
  return rolled || handleDescribe(ctx, `action-to-chat:${slug}`) || null;
}
