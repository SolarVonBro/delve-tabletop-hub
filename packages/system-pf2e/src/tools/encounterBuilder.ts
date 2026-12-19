import { cloneDefault, createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import {
  calculateNpcAdjustmentDeltas,
  preparePf2eActor,
  type NpcAdjustment,
} from '../actors/index.js';

/**
 * PF2e Remaster GM Core Encounter Builder:
 * - Exact XP Budgets for any party size (1..10) across Trivial / Low / Moderate / Severe / Extreme!
 * - Exact Creature XP & Simple/Complex Hazard XP tables by relative level (`-4..+4`).
 * - 1-click Weak (−1) / Normal / Elite (+1) template toggles recalculating XP & derived NPC statblocks.
 * - 1-click Scene Spawn generating positioned hostile `TokenDocument`s ready for canvas placement!
 */

export type EncounterThreatSeverity = 'trivial' | 'low' | 'moderate' | 'severe' | 'extreme';

export interface EncounterBudgetTable {
  readonly partyLevel: number;
  readonly partySize: number;
  readonly trivial: number;
  readonly low: number;
  readonly moderate: number;
  readonly severe: number;
  readonly extreme: number;
}

export interface EncounterParticipantInput {
  readonly id: string;
  readonly name: string;
  readonly kind: 'creature' | 'simple-hazard' | 'complex-hazard';
  readonly baseLevel: number;
  readonly adjustment?: NpcAdjustment;
  readonly count: number;
  readonly actorTemplate?: ActorDocument;
}

export interface EncounterParticipantSummary extends EncounterParticipantInput {
  readonly effectiveLevel: number;
  readonly xpEach: number;
  readonly xpTotal: number;
}

export interface EncounterEvaluationResult {
  readonly budget: EncounterBudgetTable;
  readonly totalXp: number;
  readonly severity: EncounterThreatSeverity;
  readonly severityLabelRu: string;
  readonly severityLabelEn: string;
  readonly participants: readonly EncounterParticipantSummary[];
}

const CREATURE_XP_BY_DELTA: Readonly<Record<number, number>> = {
  [-4]: 10,
  [-3]: 15,
  [-2]: 20,
  [-1]: 30,
  0: 40,
  1: 60,
  2: 80,
  3: 120,
  4: 160,
};

const SIMPLE_HAZARD_XP_BY_DELTA: Readonly<Record<number, number>> = {
  [-4]: 2,
  [-3]: 3,
  [-2]: 4,
  [-1]: 6,
  0: 8,
  1: 12,
  2: 16,
  3: 24,
  4: 32,
};

/** Exact PF2e Remaster GM Core Encounter XP Budget Table scaled for any party size. */
export function calculateEncounterBudget(
  partyLevel: number,
  partySize = 4,
): EncounterBudgetTable {
  const size = Math.max(1, Math.trunc(partySize));
  const delta = size - 4;
  return {
    partyLevel: Math.trunc(partyLevel),
    partySize: size,
    trivial: Math.max(10, 40 + delta * 10),
    low: Math.max(15, 60 + delta * 15),
    moderate: Math.max(20, 80 + delta * 20),
    severe: Math.max(30, 120 + delta * 30),
    extreme: Math.max(40, 160 + delta * 40),
  };
}

export function calculateParticipantXp(
  effectiveLevel: number,
  partyLevel: number,
  kind: EncounterParticipantInput['kind'] = 'creature',
): number {
  const delta = Math.trunc(effectiveLevel) - Math.trunc(partyLevel);
  if (delta < -4) return 0;
  const clamped = Math.min(4, delta);
  if (kind === 'simple-hazard') {
    return SIMPLE_HAZARD_XP_BY_DELTA[clamped] ?? 0;
  }
  return CREATURE_XP_BY_DELTA[clamped] ?? 160;
}

const SEVERITY_LABELS: Record<EncounterThreatSeverity, { ru: string; en: string }> = {
  trivial: { ru: 'Тривиальное', en: 'Trivial' },
  low: { ru: 'Лёгкое', en: 'Low' },
  moderate: { ru: 'Умеренное', en: 'Moderate' },
  severe: { ru: 'Серьёзное', en: 'Severe' },
  extreme: { ru: 'Экстремальное', en: 'Extreme' },
};

/** Evaluates an encounter's XP total, Weak/Elite effective levels, and GM Core threat severity. */
export function evaluateEncounter(
  partyLevel: number,
  partySize: number,
  participants: readonly EncounterParticipantInput[],
): EncounterEvaluationResult {
  const budget = calculateEncounterBudget(partyLevel, partySize);
  let totalXp = 0;

  const summaries: EncounterParticipantSummary[] = participants.map((p) => {
    const adj: NpcAdjustment = p.kind === 'creature' ? (p.adjustment ?? 'normal') : 'normal';
    const levelDelta =
      p.kind === 'creature' ? calculateNpcAdjustmentDeltas(p.baseLevel, adj).levelDelta : 0;
    const effectiveLevel = p.baseLevel + levelDelta;
    const xpEach = calculateParticipantXp(effectiveLevel, partyLevel, p.kind);
    const count = Math.max(1, Math.trunc(p.count));
    const xpTotal = xpEach * count;
    totalXp += xpTotal;

    return {
      ...p,
      adjustment: adj,
      count,
      effectiveLevel,
      xpEach,
      xpTotal,
    };
  });

  // Classify threat severity by nearest GM Core threshold
  let severity: EncounterThreatSeverity;
  if (totalXp <= budget.trivial) severity = 'trivial';
  else if (totalXp <= budget.low) severity = 'low';
  else if (totalXp <= budget.moderate) severity = 'moderate';
  else if (totalXp <= budget.severe) severity = 'severe';
  else severity = 'extreme';

  return {
    budget,
    totalXp,
    severity,
    severityLabelRu: SEVERITY_LABELS[severity].ru,
    severityLabelEn: SEVERITY_LABELS[severity].en,
    participants: summaries,
  };
}

export interface SpawnedEncounterPack {
  readonly actors: readonly ActorDocument[];
  readonly tokens: readonly TokenDocument[];
}

/**
 * Generates prepared Weak/Elite NPC ActorDocuments + grid-aligned TokenDocuments
 * ready to drag-and-drop an entire encounter group onto a scene!
 */
export function spawnEncounterGroup(
  participants: readonly EncounterParticipantInput[],
  options: { originX?: number; originY?: number; gridSize?: number } = {},
): SpawnedEncounterPack {
  const originX = options.originX ?? 300;
  const originY = options.originY ?? 300;
  const gridSize = options.gridSize ?? 100;

  const actors: ActorDocument[] = [];
  const tokens: TokenDocument[] = [];
  let slot = 0;

  for (const p of participants) {
    if (!p.actorTemplate) continue;
    const adj: NpcAdjustment = p.adjustment ?? 'normal';
    const baseClone = cloneDefault(p.actorTemplate);
    if (baseClone.type === 'npc') {
      const details = (baseClone.system.details ?? {}) as Record<string, unknown>;
      details.adjustment = adj;
      baseClone.system.details = details;
    }
    const preparedActor = preparePf2eActor(baseClone);
    actors.push(preparedActor);

    const suffix = adj === 'elite' ? ' (Элитный)' : adj === 'weak' ? ' (Слабый)' : '';
    for (let i = 0; i < Math.max(1, Math.trunc(p.count)); i++) {
      const col = slot % 4;
      const row = Math.floor(slot / 4);
      const tokenName =
        p.count > 1 ? `${p.name}${suffix} #${i + 1}` : `${p.name}${suffix}`;
      tokens.push(
        createDocument('Token', {
          name: tokenName,
          actorId: preparedActor.id,
          actorLink: false,
          x: originX + col * gridSize,
          y: originY + row * gridSize,
          disposition: 'hostile',
        }),
      );
      slot++;
    }
  }

  return { actors, tokens };
}
