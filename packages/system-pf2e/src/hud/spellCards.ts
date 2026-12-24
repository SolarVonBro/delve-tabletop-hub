import type { ItemDocument } from '@delve/shared';
import type { ChatCardFollowUpAction, TokenHudInteractionResult } from '@delve/sdk';
import { SAVE_LABELS, type SaveType } from '../constants/index.js';
import { formatCheckFormula, type RollInspectionReport } from '../rules/modifiers/index.js';
import { mapModifier, statisticModifiers, totalOf } from './actionRolls.js';
import { refuse, sysOf, text, traitsOf, type HudActionContext, type HudLocale } from './shared.js';
import { getStatistic } from './stats.js';

/** Buttons of a spell card and what they roll (`templates/chat/spell-card.hbs`, `listeners/cards.ts`). */

/** Id for the spells of a creature without a spellcasting entry. */
export const NO_ENTRY = 'none';

export interface CastStatistic {
  /** Spellcasting entry the spell is cast with. */
  readonly entryId: string;
  readonly dc: number | null;
  readonly attack: number | null;
  readonly attackReport?: RollInspectionReport;
}

const isSaveType = (value: unknown): value is SaveType =>
  typeof value === 'string' && value in SAVE_LABELS;

/** Multiple attack penalty of the second and the third attack of a turn. */
const penalties = (traits: readonly string[]): readonly [0, number, number] =>
  traits.includes('agile') ? [0, -4, -8] : [0, -5, -10];

export function spellCardActions(
  spell: ItemDocument,
  stat: CastStatistic,
  locale: HudLocale,
): ChatCardFollowUpAction[] {
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  const sys = sysOf(spell);
  const actions: ChatCardFollowUpAction[] = [];
  const save = sys.defenseSave;
  if (isSaveType(save) && stat.dc !== null) {
    const name = SAVE_LABELS[save][locale];
    actions.push({
      label:
        sys.basicSave === true
          ? t(`${name}: базовый спасбросок`, `Basic ${name} save`)
          : t(`${name}: спасбросок`, `${name} save`),
      actionId: `card:save:${save}`,
      bySelected: true,
      dc: stat.dc,
    });
  }
  const traits = traitsOf(spell);
  if (traits.includes('attack') && stat.attack !== null) {
    penalties(traits).forEach((penalty, step) =>
      actions.push({
        label: penalty === 0 ? t('Атака', 'Attack') : t(`ШМА ${penalty}`, `MAP ${penalty}`),
        actionId: `card:spell-attack:${step}:${stat.entryId}`,
      }),
    );
  }
  return actions;
}

export function rollSpellAttack(
  ctx: HudActionContext,
  stat: CastStatistic,
  step: number,
): TokenHudInteractionResult | null {
  const { t, locale } = ctx;
  const card = ctx.viewer.card;
  if (!card || stat.attack === null) return null;
  const label = t('Атака заклинанием', 'Spell Attack');
  const penalty = penalties(card.traits)[step] ?? 0;
  const modifiers = [
    ...statisticModifiers(
      { slug: 'spell-attack', mod: stat.attack, rank: null, label, report: stat.attackReport },
      locale,
    ),
    ...(penalty < 0 ? [mapModifier(ctx, penalty)] : []),
  ];
  return {
    rollRequest: {
      label: `${label}: ${card.title}`,
      title: card.title,
      formula: formatCheckFormula(totalOf(modifiers)),
      kind: 'spell',
      modifiers,
      traits: card.traits,
      img: card.img,
      damageFormula: card.damageFormula,
      damageType: card.damageType,
    },
  };
}

/** Saving throw of a selected creature; the client takes the DC from the card. */
export function rollCardSave(ctx: HudActionContext, save: string): TokenHudInteractionResult {
  const { t, locale, prepared } = ctx;
  const card = ctx.viewer.card;
  const stat = isSaveType(save) ? getStatistic(prepared, save, locale) : null;
  if (!stat) {
    return refuse(t(`${prepared.name}: нет такого спасброска`, `${prepared.name} has no such save`));
  }
  const modifiers = statisticModifiers(stat, locale);
  const label = `${t('Спасбросок', 'Saving Throw')}: ${stat.label}`;
  return {
    rollRequest: {
      label: card?.title ? `${label} (${text(card.title)})` : label,
      formula: formatCheckFormula(stat.mod),
      kind: 'save',
      modifiers,
      traits: card?.traits,
    },
  };
}
