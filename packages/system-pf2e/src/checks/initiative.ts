import type { ActorDocument } from '@delve/shared';
import type { SheetRollRequest } from '@delve/sdk';
import type { CharacterDerivedData, HazardDerivedData } from '../actors/index.js';
import { statisticModifiers } from '../hud/actionRolls.js';
import { getStatistic, statisticCheck } from '../hud/stats.js';
import { formatCheckFormula, type Pf2eModifierInput } from '../rules/modifiers/index.js';
import { derivedOf } from './context.js';
import { readyActor } from './strikes.js';

/** The statistic a creature rolls initiative with (`ActorInitiative`); a simple hazard never rolls it. */
export function initiativeStatistic(actor: ActorDocument): string | null {
  if (actor.type === 'character') {
    return (actor.system.derived as CharacterDerivedData).initiativeStatistic;
  }
  if (actor.type === 'npc') {
    return (actor.system.attributes as { initiativeStatistic?: string }).initiativeStatistic || 'perception';
  }
  return actor.type === 'hazard' && (actor.system.derived as HazardDerivedData).isComplex ? 'stealth' : null;
}

/** What helps or hinders initiative and nothing else. */
export const initiativeBonuses = (actor: ActorDocument): readonly Pf2eModifierInput[] =>
  (actor.system.derived as Partial<CharacterDerivedData>).initiativeBonuses ??
  derivedOf(actor).synthetics?.modifiers.get('initiative') ??
  [];

/** Initiative with the chosen or the given statistic; its total goes to the encounter. */
export function initiativeRoll(
  actor: ActorDocument,
  locale: 'ru' | 'en',
  chosen?: string,
): SheetRollRequest | null {
  const prepared = readyActor(actor);
  const statistic = chosen ?? initiativeStatistic(prepared);
  const stat = statistic ? getStatistic(prepared, statistic, locale) : null;
  if (!statistic || !stat) return null;
  return {
    label: `${locale === 'ru' ? 'Инициатива' : 'Initiative'}: ${stat.label}`,
    formula: formatCheckFormula(stat.mod),
    kind: 'check',
    modifiers: statisticModifiers(stat, locale),
    check: { ...statisticCheck(statistic), initiative: true },
  };
}
