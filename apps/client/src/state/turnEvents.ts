import type { EncounterEventKind } from '@delve/sdk';
import type { CombatantDocument, CombatDocument, TurnChange } from '@delve/shared';

/** What a move of the turn asks of the host, in this order. */
export type TurnStep =
  /** Time passes, durations run out. */
  | { readonly kind: 'time' }
  /** The turn passes to somebody else: their conditions are named in the chat. */
  | { readonly kind: 'card'; readonly combatant: CombatantDocument }
  | {
      readonly kind: 'start' | 'end';
      readonly combatant: CombatantDocument;
      /** Nobody acts in this turn. */
      readonly passed: boolean;
    }
  | { readonly kind: 'event'; readonly combatant: CombatantDocument; readonly event: EncounterEventKind };

const currentOf = ({ started, turn, combatants }: CombatDocument): CombatantDocument | null =>
  started && turn !== null ? (combatants[turn] ?? null) : null;

/**
 * Order of events when the turn moves (`EncounterPF2e#_onEndTurn`, `#_onUpdate`, `#_onStartTurn`). The turns of
 * those who were passed over begin too, but they do not end.
 */
export function turnSteps(change: TurnChange): TurnStep[] {
  const { ended, started, passed, before, after } = change;
  const current = currentOf(after);
  const begins = [
    ...passed.map(({ combatant }) => ({ combatant, passed: true })),
    ...(started ? [{ combatant: started.combatant, passed: false }] : []),
  ];
  const beginning = new Set(begins.map(({ combatant }) => combatant.id));
  const others = begins.length > 0 ? after.combatants.filter((c) => !beginning.has(c.id)) : [];
  return [
    ...(ended ? [{ kind: 'end', combatant: ended.combatant, passed: false } as const] : []),
    { kind: 'time' },
    ...(current && current.id !== currentOf(before)?.id && current.initiative !== null
      ? [{ kind: 'card', combatant: current } as const]
      : []),
    ...begins.map((begin) => ({ kind: 'start', ...begin }) as const),
    ...others.map((combatant) => ({ kind: 'event', combatant, event: 'other-turn' }) as const),
  ];
}

/** Whose turn it has just become, those passed over among them; nobody when the turn went back. */
export function turnTakers({ before, after, passed }: TurnChange): CombatantDocument[] {
  const place = ({ round, turn }: CombatDocument): number => round * 1000 + (turn ?? -1);
  const current = currentOf(after);
  const isNew = current !== null && (current.id !== currentOf(before)?.id || after.round > before.round);
  return [
    ...passed.map(({ combatant }) => combatant),
    ...(isNew && place(after) >= place(before) ? [current] : []),
  ];
}

/** Remembers the initiative of every combatant and tells who has got a new one. */
export class InitiativeWatch {
  private readonly known = new Map<string, Map<string, number | null>>();

  /** `combat` is `null` for an encounter that is gone. */
  update(combatId: string, combat: CombatDocument | null): CombatantDocument[] {
    const before = this.known.get(combatId);
    if (!combat) {
      this.known.delete(combatId);
      return [];
    }
    this.known.set(combatId, new Map(combat.combatants.map((c) => [c.id, c.initiative])));
    // An encounter seen for the first time has been loaded with its results
    if (!before) return [];
    return combat.combatants.filter(
      (c) => c.initiative !== null && c.initiative !== (before.get(c.id) ?? null),
    );
  }
}
