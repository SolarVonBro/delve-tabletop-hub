import type { ActorDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudDrawerVariantChip,
  TokenHudInteractionResult,
  TokenHudViewerContext,
} from '@delve/sdk';
import { PROFICIENCY_RANK_LABELS, SKILL_SLUGS } from '../constants/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import {
  buildFollowTheExpert,
  followChoicesOf,
  followEffectsOf,
  FOLLOW_RANK_FLAG,
} from '../effects/index.js';
import { actionModifiers, totalOf } from './actionRolls.js';
import { infoOf } from './describe.js';
import { askChoice, splitAnswers } from './effectChoices.js';
import { foundryActionIcon, hasFeat, type HudActionContext, type HudLocale } from './shared.js';
import { PF2E_SKILL_ACTION_GROUPS, type Pf2eSkillActionDef } from './skillActionsCatalog.js';
import { getStatistic, secretRollMode, statisticCheck, type HudStatistic } from './stats.js';

/** Skills sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/skills/**`. */

const RANK_LABELS = {
  ru: ['Н', 'Т', 'Э', 'М', 'Л'],
  en: ['U', 'T', 'E', 'M', 'L'],
} as const;
const RANK_CODES = ['U', 'T', 'E', 'M', 'L'] as const;

/** Feats that let the character attempt trained actions of every skill (`UNTRAINED_IMPROVISATION`). */
const IMPROVISATION_FEATS = [
  'clever-improviser',
  'ceremony-of-knowledge',
  'halfling-ingenuity',
  'eclectic-skill',
] as const;
const FOLLOW_ACTION = 'toggle-follow-expert';
const FOLLOW_RANK_ACTION = 'follow-expert-rank:';

const rankIndex = (rank: number | null): 0 | 1 | 2 | 3 | 4 | null =>
  rank === null ? null : (Math.max(0, Math.min(4, Math.trunc(rank))) as 0 | 1 | 2 | 3 | 4);

/** Chirurgeons attempt Medicine checks with Crafting when it is better. */
export function skillStatistic(
  actor: ActorDocument,
  slug: string,
  locale: HudLocale,
): HudStatistic | null {
  const stat = getStatistic(actor, slug, locale);
  if (slug !== 'medicine' || !stat || !hasFeat(actor, ['chirurgeon'])) return stat;
  const crafting = getStatistic(actor, 'crafting', locale);
  return crafting && crafting.mod > stat.mod
    ? { ...stat, mod: crafting.mod, report: crafting.report }
    : stat;
}

export function loresOf(actor: ActorDocument, locale: HudLocale): HudStatistic[] {
  if (actor.type === 'character') {
    return (actor.system.derived as CharacterDerivedData).loreSkills.flatMap(
      (l) => getStatistic(actor, l.slug, locale) ?? [],
    );
  }
  if (actor.type !== 'npc') return [];
  return Object.keys((actor.system.derived as NpcDerivedData).skills)
    .filter((slug) => !(SKILL_SLUGS as readonly string[]).includes(slug))
    .flatMap((slug) => getStatistic(actor, slug, locale) ?? []);
}

/** Every chip and card rolls through the same id, so a shortcut and a click always do the same. */
function variantsOf(
  ctx: HudActionContext,
  act: Pf2eSkillActionDef,
  stat: HudStatistic,
): TokenHudDrawerVariantChip[] | undefined {
  const { locale } = ctx;
  if (act.mapAgile !== undefined && act.mapAgile !== null) {
    const step = act.mapAgile ? 4 : 5;
    return [0, 1, 2].map((i) => ({
      id: `${act.key}-m${i}`,
      label: formatSignedModifier(
        totalOf(actionModifiers(ctx, { action: act.key, statistic: stat, map: -step * i })),
      ),
      tone: 'attack',
      actionId: `use-alternate:${stat.slug}:${act.key}:${i}`,
      alternateActionId: `alternates:${stat.slug}:${act.key}:${i}`,
    }));
  }
  if (!act.subVariants?.length) return undefined;
  return act.subVariants.map((sv) => ({
    id: `${act.key}-${sv.slug}`,
    label: locale === 'ru' ? sv.labelRu : sv.labelEn,
    tone: 'default',
    actionId: `use-alternate:${stat.slug}:${act.key}:${sv.slug}`,
    alternateActionId: `alternates:${stat.slug}:${act.key}:${sv.slug}`,
  }));
}

/** Follow the Expert; while it is active the card shows and changes the proficiency of the expert. */
function followTheExpertCard(actor: ActorDocument, locale: HudLocale): TokenHudDrawerItem {
  const ru = locale === 'ru';
  const [effect] = followEffectsOf(actor);
  const selected = effect ? followChoicesOf(effect)[FOLLOW_RANK_FLAG] : undefined;
  return {
    id: 'follow-the-expert',
    label: ru ? 'Следовать за экспертом' : 'Follow the Expert',
    subtitle: effect?.name.match(/\((.+)\)$/)?.[1],
    img: foundryActionIcon('P'),
    actionGlyph: 'P',
    kind: 'toggle',
    actionId: FOLLOW_ACTION,
    toggleActive: effect !== undefined,
    proficient: true,
    chipRows: effect
      ? [
          {
            id: 'expert-rank',
            label: ru ? 'Мастерство союзника' : 'Proficiency of the ally',
            chips: ([2, 3, 4] as const).map((rank) => ({
              id: `expert-rank-${rank}`,
              label: `${PROFICIENCY_RANK_LABELS[rank][locale]} +${rank}`,
              actionId: `${FOLLOW_RANK_ACTION}${rank}`,
              active: selected === rank,
            })),
          },
        ]
      : undefined,
  };
}

export function buildSkillsDrawer(
  actor: ActorDocument,
  locale: HudLocale,
  viewer: TokenHudViewerContext,
): TokenHudDrawerGroup {
  const ru = locale === 'ru';
  const ctx: HudActionContext = {
    actor,
    prepared: actor,
    locale,
    viewer,
    t: (r, e) => (ru ? r : e),
  };
  const isCharacter = actor.type === 'character';
  const improvises = hasFeat(actor, IMPROVISATION_FEATS);

  const sections: TokenHudDrawerSection[] = [
    {
      title: ru ? 'Исследование' : 'Exploration',
      items: [followTheExpertCard(actor, locale)],
    },
  ];

  for (const group of PF2E_SKILL_ACTION_GROUPS) {
    const stat = skillStatistic(actor, group.statistic, locale);
    if (!stat) continue;
    const rank = rankIndex(stat.rank);
    const proficient =
      rank === null ||
      rank > 0 ||
      improvises ||
      (group.statistic === 'medicine' && hasFeat(actor, ['chirurgeon']));
    const items = group.actions
      .filter((act) => !act.requireFeat || (isCharacter && hasFeat(actor, [act.requireFeat])))
      .map((act): TokenHudDrawerItem => {
        return {
          id: `skact-${group.statistic}-${act.key}`,
          label: ru ? act.labelRu : act.labelEn,
          img: act.img,
          actionGlyph: act.actionGlyph,
          kind: 'skill',
          actorId: actor.id,
          rollMode: act.secret ? secretRollMode(viewer) : undefined,
          alternateActionId: `alternates:${group.statistic}:${act.key}`,
          ...infoOf(act.key),
          // An action with several ways to do it asks which one (`chooseVariant`)
          actionId: `use-alternate:${group.statistic}:${act.key}`,
          chooseVariant: Boolean(act.subVariants?.length) || undefined,
          variantChips: variantsOf(ctx, act, stat),
          proficient: !act.requireTrained || proficient,
          requireTrained: Boolean(act.requireTrained),
        };
      });
    sections.push({
      title: stat.label,
      headerMod: formatSignedModifier(stat.mod),
      headerFormula: formatCheckFormula(stat.mod),
      headerCheck: statisticCheck(stat.slug),
      headerRankCode: rank !== null ? RANK_CODES[rank] : undefined,
      headerRankLabel: rank !== null ? RANK_LABELS[locale][rank] : undefined,
      items,
    });
  }

  const lores = loresOf(actor, locale);
  if (lores.length > 0) {
    sections.push({
      title: ru ? 'Знания (Lore)' : 'Lore Skills',
      items: lores.map((lore) => {
        const rank = rankIndex(lore.rank);
        return {
          id: `lore-${lore.slug}`,
          label: lore.label,
          subtitle: formatSignedModifier(lore.mod),
          img: './systems/pf2e/icons/default-icons/lore.svg',
          rankCode: rank !== null ? RANK_CODES[rank] : undefined,
          badges: rank !== null ? [RANK_LABELS[locale][rank]] : undefined,
          kind: 'skill',
          actorId: actor.id,
          formula: formatCheckFormula(lore.mod),
          check: statisticCheck(lore.slug),
          proficient: true,
        };
      }),
    });
  }

  return {
    id: 'skills',
    label: ru ? 'Навыки' : 'Skills',
    icon: 'hand',
    columns: 3,
    supportsHideUntrained: isCharacter,
    sections,
  };
}

/** Handles the Skills sidebar. Returns `undefined` when `actionId` belongs to another module. */
export function handleSkillAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const { actor, prepared, locale, t } = ctx;
  const { id: verb, answers } = splitAnswers(actionId);
  const effects = followEffectsOf(actor);
  const active = new Set(effects.map((it) => it.id));
  const others = actor.items.filter((it) => !active.has(it.id));

  if (verb.startsWith(FOLLOW_RANK_ACTION)) {
    const [effect] = effects;
    if (!effect) return null;
    const rank = Number(verb.slice(FOLLOW_RANK_ACTION.length));
    const built = buildFollowTheExpert(prepared, locale, {
      ...followChoicesOf(effect),
      [FOLLOW_RANK_FLAG]: rank,
    });
    return built.items ? { actorItemsPatch: [...others, ...built.items] } : null;
  }

  // The second id is the one stored in shortcuts before the card became a toggle
  if (verb !== FOLLOW_ACTION && verb !== 'post-follow-expert') return undefined;
  if (active.size > 0) return { actorItemsPatch: others };
  const built = buildFollowTheExpert(prepared, locale, answers);
  if (built.items) return { actorItemsPatch: [...others, ...built.items] };
  return askChoice(
    built.choice,
    FOLLOW_ACTION,
    answers,
    built.choice.flag === FOLLOW_RANK_FLAG
      ? t('Мастерство союзника в этом навыке', 'Your ally’s proficiency in the skill')
      : t('Навык, в котором помогает союзник', 'The skill your ally helps you with'),
  );
}
