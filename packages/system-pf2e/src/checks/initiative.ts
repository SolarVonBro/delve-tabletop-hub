import type { ActorDocument } from '@delve/shared';
import type { InitiativeStatistics, SheetRollRequest } from '@delve/sdk';
import type { CharacterDerivedData, HazardDerivedData, NpcDerivedData } from '../actors/index.js';
import { SKILL_SLUGS } from '../constants/index.js';
import { formatTraitLabel } from '../compendium/traitLabels.js';
import { statisticModifiers } from '../hud/actionRolls.js';
import { getStatistic, statisticCheck } from '../hud/stats.js';
import { formatCheckFormula, type Pf2eModifierInput } from '../rules/modifiers/index.js';
import { ACTOR_LABELS } from '../schemas/actors.js';
import { derivedOf } from './context.js';
import { readyActor } from './strikes.js';

/** The statistic a creature rolls initiative with (`ActorInitiative`); a simple hazard never rolls it. */
export function initiativeStatistic(actor: ActorDocument): string | null {
  if (actor.type === 'character') {
    return (actor.system.derived as CharacterDerivedData).initiativeStatistic;
  }
  if (actor.type === 'npc') {
    return (
      (actor.system.attributes as { initiativeStatistic?: string }).initiativeStatistic ||
      'perception'
    );
  }
  return actor.type === 'hazard' && (actor.system.derived as HazardDerivedData).isComplex
    ? 'stealth'
    : null;
}

/** Loot, minions and eidolons act with somebody else or not at all: they never enter an encounter. */
export function excludedFromInitiative(actor: ActorDocument, locale: 'ru' | 'en'): string | null {
  const traits = (actor.system.traits as { value?: readonly string[] } | undefined)?.value ?? [];
  const trait = ['minion', 'eidolon'].find((slug) => traits.includes(slug));
  if (trait) return formatTraitLabel(trait, locale);
  return actor.type === 'loot' ? ACTOR_LABELS.loot[locale] : null;
}

/** What helps or hinders initiative and nothing else. */
export const initiativeBonuses = (actor: ActorDocument): readonly Pf2eModifierInput[] =>
  (actor.system.derived as Partial<CharacterDerivedData>).initiativeBonuses ??
  derivedOf(actor).synthetics?.modifiers.get('initiative') ??
  [];

/** Perception and every skill the creature has. */
export function initiativeStatistics(
  actor: ActorDocument,
  locale: 'ru' | 'en',
): InitiativeStatistics | null {
  const prepared = readyActor(actor);
  const selected = initiativeStatistic(prepared);
  if (!selected) return null;
  const derived = prepared.system.derived as Partial<CharacterDerivedData & NpcDerivedData>;
  const lores = [
    ...(derived.loreSkills ?? []).map((lore) => lore.slug),
    ...Object.entries(derived.skillInfo ?? {}).flatMap(([slug, { itemId }]) =>
      itemId ? [slug] : [],
    ),
  ];
  const options = ['perception', ...SKILL_SLUGS, ...lores].flatMap((value) => {
    const stat = getStatistic(prepared, value, locale);
    return stat ? [{ value, label: stat.label }] : [];
  });
  return { selected, options };
}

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
