import type { TokenHudDialogField, TokenHudInteractionResult } from '@delve/sdk';
import { treatWoundsVariant } from '../actions/checkOutcome.js';
import { calculateSimpleDC } from '../actors/dcMath.js';
import { PROFICIENCY_RANK_LABELS } from '../constants/index.js';
import { actionRollRequest } from './actionRolls.js';
import { foundryActionIcon, hasFeat, num, rec, refuse, type HudActionContext } from './shared.js';
import { getStatistic, type HudStatistic } from './stats.js';

/** Treat Wounds of `foundryvtt/pf2e` (`action-macros/medicine/treat-wounds.ts`): skill, DC, feats. */

const BONUS_HEALING = [0, 0, 10, 30, 50] as const;

function skillsOf(ctx: HudActionContext): HudStatistic[] {
  const { actor, prepared, locale } = ctx;
  return [
    ...(hasFeat(actor, ['chirurgeon']) ? ['crafting'] : []),
    ...(hasFeat(actor, ['natural-medicine']) ? ['nature'] : []),
    'medicine',
    // Last, so that Medicine stays the default: it only applies while Refocusing
    ...(hasFeat(actor, ['three-pecks-of-dew']) ? ['occultism'] : []),
  ].flatMap((slug) => getStatistic(prepared, slug, locale) ?? []);
}

export function openTreatWounds(
  ctx: HudActionContext,
  preferred?: string,
): TokenHudInteractionResult | null {
  const { actor, t, locale } = ctx;
  const skills = skillsOf(ctx);
  if (skills.length === 0) return null;
  const skill = skills.find((s) => s.slug === preferred) ?? skills[0]!;
  const checkbox = (id: string, label: string, value: boolean): TokenHudDialogField => ({
    id,
    label,
    type: 'checkbox',
    value,
  });
  return {
    dialog: {
      title: t('Лечить раны', 'Treat Wounds'),
      hint: t(
        'Выберите навык и мастерство, на которое рассчитана КС. Цель получает невосприимчивость на 1 час.',
        'Choose the skill and the proficiency that sets the DC. The target becomes immune for 1 hour.',
      ),
      form: {
        fields: [
          {
            id: 'skill',
            label: t('Навык', 'Skill'),
            type: 'select',
            value: skill.slug,
            options: skills.map((s) => ({ value: s.slug, label: s.label })),
          },
          {
            id: 'rank',
            label: t('КС Медицины', 'Medicine DC'),
            type: 'select',
            value: '1',
            options: ([1, 2, 3, 4] as const).map((rank) => ({
              value: String(rank),
              label: `${PROFICIENCY_RANK_LABELS[rank][locale]}: ${t('КС', 'DC')} ${calculateSimpleDC(rank)}${
                BONUS_HEALING[rank] ? `, +${BONUS_HEALING[rank]} ${t('ОЗ', 'HP')}` : ''
              }`,
            })),
          },
          {
            id: 'modifier',
            label: t('Поправка к КС', 'DC modifier'),
            type: 'number',
            value: 0,
            min: -20,
            max: 20,
          },
          ...(hasFeat(actor, ['risky-surgery'])
            ? [checkbox('risky', t('Рискованная операция', 'Risky Surgery'), false)]
            : []),
          ...(hasFeat(actor, ['mortal-healing'])
            ? [checkbox('mortal', t('Смертное исцеление', 'Mortal Healing'), true)]
            : []),
        ],
        actionPrefix: 'roll-treat-wounds?',
        confirmLabel: t('Бросить', 'Roll'),
      },
    },
  };
}

function rollTreatWounds(
  ctx: HudActionContext,
  values: URLSearchParams,
): TokenHudInteractionResult | null {
  const { actor, prepared, t } = ctx;
  const skill = skillsOf(ctx).find((s) => s.slug === values.get('skill'));
  if (!skill) return null;
  if (skill.rank === 0) {
    return refuse(t(`Навык не изучен: ${skill.label}`, `Untrained in ${skill.label}`));
  }
  const asked = Math.max(1, Math.min(4, Math.trunc(num(values.get('rank'), 1))));
  // The proficiency cannot be better than the healer has; an NPC has no ranks
  const rank = Math.min(asked, skill.rank ?? 1) as 1 | 2 | 3 | 4;
  const magicHands = hasFeat(actor, ['magic-hands']);
  const bonus =
    BONUS_HEALING[rank] +
    (hasFeat(actor, ['medic-dedication']) ? (rank - 1) * 5 : 0) +
    (magicHands ? num(rec(prepared.system.derived).level) : 0);
  const risky = hasFeat(actor, ['risky-surgery']) && values.get('risky') === 'true';
  const mortal = hasFeat(actor, ['mortal-healing']) && values.get('mortal') === 'true';
  const modifier = Math.max(-20, Math.min(20, Math.trunc(num(values.get('modifier')))));
  return {
    rollRequest: actionRollRequest(ctx, {
      action: 'treat-wounds',
      variant: treatWoundsVariant({ bonus, magicHands, risky, mortal }),
      label: t('Лечить раны', 'Treat Wounds'),
      img: foundryActionIcon('P'),
      statistic: skill,
      dc: calculateSimpleDC(rank) + modifier,
    }),
  };
}

export function handleTreatWounds(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  if (actionId.startsWith('roll-treat-wounds?')) {
    return rollTreatWounds(ctx, new URLSearchParams(actionId.slice('roll-treat-wounds?'.length)));
  }
  return undefined;
}
