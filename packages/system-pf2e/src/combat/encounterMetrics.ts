import type { ActorDocument } from '@delve/shared';
import type { EncounterFighter, EncounterMetrics } from '@delve/sdk';
import type { HazardDerivedData } from '../actors/index.js';
import { levelOf } from '../checks/context.js';
import { calculateEncounterBudget, type EncounterThreatSeverity } from '../tools/encounterBuilder.js';

/** PF2e `scripts/macros/xp`: experience of a creature by its level against the level of the party. */
const CREATURE_XP = [10, 15, 20, 30, 40, 60, 80, 120, 160];
/** The same for the variant "proficiency without level". */
const CREATURE_XP_WITHOUT_LEVEL = [9, 12, 14, 18, 21, 26, 32, 40, 48, 60, 72, 90, 108, 135, 160];
const SIMPLE_HAZARD_XP = [2, 3, 4, 6, 8, 12, 16, 24, 32];

const xpOf = (table: readonly number[], difference: number): number => {
  const range = (table.length - 1) / 2;
  return table[Math.max(-range, Math.min(range, difference)) + range]!;
};

export const THREATS: readonly EncounterThreatSeverity[] = [
  'trivial',
  'low',
  'moderate',
  'severe',
  'extreme',
];

export interface EncounterAnalysis {
  readonly threat: EncounterThreatSeverity;
  readonly budget: { readonly spent: number; readonly max: number; readonly partyLevel: number };
  readonly award: { readonly xp: number; readonly recipients: number };
}

/** `EncounterPF2e#analyze`: threat rating and award; `null` without a party or without opponents. */
export function analyzeEncounter(
  fighters: readonly EncounterFighter[],
  party: readonly ActorDocument[],
  withoutLevel = false,
): EncounterAnalysis | null {
  const members = party.filter((actor) => actor.type === 'character');
  const memberIds = new Set(members.map((actor) => actor.id));
  const present = new Set(fighters.map(({ actor }) => actor.id));
  // While no member has joined, the threat is shown as if all of them had
  const joined = members.filter((actor) => present.has(actor.id));
  const fighting = joined.length > 0 ? joined : members;
  const opponents = fighters.filter(
    ({ actor, disposition }) =>
      !memberIds.has(actor.id) &&
      (actor.type === 'hazard' || (disposition === 'hostile' && ['npc', 'character'].includes(actor.type))),
  );
  if (fighting.length === 0 || opponents.length === 0) return null;

  const size = fighting.length;
  const partyLevel = Math.round(fighting.reduce((sum, actor) => sum + levelOf(actor), 0) / size);
  const creatureTable = withoutLevel ? CREATURE_XP_WITHOUT_LEVEL : CREATURE_XP;
  const spent = opponents.reduce((sum, { actor }) => {
    const simple =
      actor.type === 'hazard' && !(actor.system.derived as HazardDerivedData | undefined)?.isComplex;
    return sum + xpOf(simple ? SIMPLE_HAZARD_XP : creatureTable, levelOf(actor) - partyLevel);
  }, 0);
  const budgets = calculateEncounterBudget(partyLevel, size);
  const threat = THREATS.find((rating) => spent <= budgets[rating]) ?? 'extreme';
  const perPlayer = Math.floor((spent / size) * 4);
  return {
    threat,
    budget: { spent, max: budgets[threat], partyLevel },
    award: { xp: Math.floor(perPlayer * (size / members.length)), recipients: members.length },
  };
}

const TEXTS = {
  ru: {
    threat: 'Сложность',
    threats: {
      trivial: 'Тривиальная',
      low: 'Лёгкая',
      moderate: 'Средняя',
      severe: 'Трудная',
      extreme: 'Экстремальная',
    },
    budget: (spent: number, max: number, level: number) =>
      `Бюджет: ${spent}/${max} ПО (уровень группы ${level})`,
    award: 'Награда',
    xp: 'ПО',
    one: '1 участник группы',
    four: '4 участника группы',
    many: (spent: number, count: number) => `${spent} × 4 / ${count} участников группы`,
  },
  en: {
    threat: 'Threat',
    threats: {
      trivial: 'Trivial',
      low: 'Low',
      moderate: 'Moderate',
      severe: 'Severe',
      extreme: 'Extreme',
    },
    budget: (spent: number, max: number, level: number) =>
      `Budget: ${spent}/${max} XP (Party Level ${level})`,
    award: 'Award',
    xp: 'XP',
    one: '1 Party Member',
    four: '4 Party Members',
    many: (spent: number, count: number) => `${spent} × 4 / ${count} Party Members`,
  },
} as const;

/** Colours of the reference: aqua, lime, yellow, orange, red. */
const THREAT_COLORS: Readonly<Record<EncounterThreatSeverity, string>> = {
  trivial: '#5fd7d7',
  low: '#7ed957',
  moderate: '#f1d836',
  severe: '#ff9829',
  extreme: '#f0524f',
};

/** What the header of the tracker tells the GM about an analysed encounter. */
export function describeEncounter(
  { threat, budget, award }: EncounterAnalysis,
  locale: 'ru' | 'en',
): EncounterMetrics {
  const text = TEXTS[locale];
  const { recipients } = award;
  return {
    threat: {
      slug: threat,
      label: text.threat,
      value: text.threats[threat],
      color: THREAT_COLORS[threat],
      tooltip: text.budget(budget.spent, budget.max, budget.partyLevel),
    },
    award: {
      label: text.award,
      value: `${award.xp} ${text.xp}`,
      tooltip:
        recipients === 1 ? text.one : recipients === 4 ? text.four : text.many(budget.spent, recipients),
    },
  };
}
