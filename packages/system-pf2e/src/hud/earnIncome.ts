import type { ChatCardOutcomeNote } from '@delve/shared';
import type { TokenHudInteractionResult } from '@delve/sdk';
import { calculateLevelBasedDC } from '../actors/dcMath.js';
import { SKILL_SLUGS } from '../constants/index.js';
import { copperToCoins, formatCoins } from '../inventory/index.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { hasFeat, num, refuse, type HudActionContext } from './shared.js';
import { loresOf } from './skills.js';
import { getStatistic, type HudStatistic } from './stats.js';

/** Earn Income of `foundryvtt/pf2e` (`scripts/macros/earn-income.ts`): skill, task level, days. */

/** Income per day in copper: failure, then trained, expert, master, legendary. */
const INCOME: readonly (readonly [number, number, number, number, number])[] = [
  [1, 5, 5, 5, 5],
  [2, 20, 20, 20, 20],
  [4, 30, 30, 30, 30],
  [8, 50, 50, 50, 50],
  [10, 70, 80, 80, 80],
  [20, 90, 100, 100, 100],
  [30, 150, 200, 200, 200],
  [40, 200, 250, 250, 250],
  [50, 250, 300, 300, 300],
  [60, 300, 400, 400, 400],
  [70, 400, 500, 600, 600],
  [80, 500, 600, 800, 800],
  [90, 600, 800, 1000, 1000],
  [100, 700, 1000, 1500, 1500],
  [150, 800, 1500, 2000, 2000],
  [200, 1000, 2000, 2800, 2800],
  [250, 1300, 2500, 3600, 4000],
  [300, 1500, 3000, 4500, 5500],
  [400, 2000, 4500, 7000, 9000],
  [600, 3000, 6000, 10000, 13000],
  [800, 4000, 7500, 15000, 20000],
  // Only a critical success at level 20 pays as level 21
  [0, 5000, 9000, 17500, 30000],
];

/** The last values are offered again, as the system does. */
let last = { skill: '', level: 0, days: 1 };

const proficientSkills = (ctx: HudActionContext): HudStatistic[] =>
  [
    ...SKILL_SLUGS.flatMap((slug) => getStatistic(ctx.prepared, slug, ctx.locale) ?? []),
    ...loresOf(ctx.prepared, ctx.locale),
  ].filter((s) => (s.rank ?? 0) > 0);

function openDialog(ctx: HudActionContext): TokenHudInteractionResult {
  const { t, locale } = ctx;
  const skills = proficientSkills(ctx);
  if (skills.length === 0) {
    return refuse(t('Нет обученных навыков', 'No trained skills'));
  }
  return {
    dialog: {
      title: t('Заработать деньги', 'Earn Income'),
      hint: t(
        'Вы работаете в свободное время: выберите навык, уровень задания и число дней.',
        'You work during downtime: choose a skill, the level of the task and the number of days.',
      ),
      form: {
        fields: [
          {
            id: 'skill',
            label: t('Навык', 'Skill'),
            type: 'select',
            value: skills.some((s) => s.slug === last.skill) ? last.skill : skills[0]!.slug,
            options: skills
              .map((s) => ({ value: s.slug, label: s.label }))
              .sort((a, b) => a.label.localeCompare(b.label, locale)),
          },
          {
            id: 'level',
            label: t('Уровень задания', 'Task level'),
            type: 'number',
            value: last.level,
            min: 0,
            max: 20,
            slider: true,
          },
          {
            id: 'days',
            label: t('Дней', 'Days'),
            type: 'number',
            value: last.days,
            min: 1,
            max: 999,
          },
        ],
        actionPrefix: 'roll-earn-income?',
        confirmLabel: t('Бросить', 'Roll'),
      },
    },
  };
}

function rollIncome(ctx: HudActionContext, values: URLSearchParams): TokenHudInteractionResult | null {
  const { t, locale, actor, viewer } = ctx;
  const skill = proficientSkills(ctx).find((s) => s.slug === values.get('skill'));
  if (!skill) return null;
  const level = Math.max(0, Math.min(20, Math.trunc(num(Number(values.get('level'))))));
  const days = Math.max(1, Math.min(999, Math.trunc(num(Number(values.get('days')), 1))));
  last = { skill: skill.slug, level, days };

  const rank = Math.max(1, Math.min(4, skill.rank ?? 1)) as 1 | 2 | 3 | 4;
  const experienced = hasFeat(actor, ['experienced-professional']);
  const isLore = !(SKILL_SLUGS as readonly string[]).includes(skill.slug);
  const money = (cp: number): string => formatCoins(copperToCoins(cp), locale);
  const income = (perDay: number): string => {
    const total = `${t('Заработано', 'Income earned')}: ${money(perDay * days)}`;
    return days > 1 ? `${total} (${money(perDay)} ${t('в день', 'per day')})` : total;
  };
  const failure = INCOME[level]![0] * (experienced ? 2 : 1);
  const notes: ChatCardOutcomeNote[] = [
    { outcomes: ['criticalSuccess'], text: income(INCOME[level + 1]![rank]) },
    { outcomes: ['success'], text: income(INCOME[level]![rank]) },
    // With Experienced Professional a critical failure at Lore is a failure
    {
      outcomes: experienced && isLore ? ['failure', 'criticalFailure'] : ['failure'],
      text: income(failure),
    },
    ...(experienced && isLore
      ? []
      : [{ outcomes: ['criticalFailure'] as const, text: t('Ничего не заработано', 'Nothing earned') }]),
  ];
  return {
    rollRequest: {
      label: `${t('Заработать деньги', 'Earn Income')} (${skill.label})`,
      formula: formatCheckFormula(skill.mod),
      kind: 'skill',
      check: { action: 'earn-income', statistic: skill.slug },
      dc: calculateLevelBasedDC(level, {
        proficiencyWithoutLevel: viewer.getSetting?.('proficiencyWithoutLevel') === true,
      }),
      traits: ['downtime'],
      img: './systems/pf2e/icons/equipment/treasure/currency/gold-pieces.webp',
      content: `${t('Уровень задания', 'Task level')}: ${level}. ${t('Дней', 'Days')}: ${days}.`,
      notes,
    },
  };
}

/** Handles Earn Income. Returns `undefined` when `actionId` belongs to another module. */
export function handleEarnIncome(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  if (actionId === 'earn-income' || actionId === 'post-earn-income') {
    return ctx.actor.type === 'character' ? openDialog(ctx) : null;
  }
  if (!actionId.startsWith('roll-earn-income')) return undefined;
  const query = actionId.slice('roll-earn-income'.length);
  if (ctx.actor.type !== 'character') return null;
  // Shortcuts made before the window existed name the skill only
  return query.startsWith('?') ? rollIncome(ctx, new URLSearchParams(query)) : openDialog(ctx);
}
