import type { CombatantDocument } from '../../documents/index.js';

export type InitiativeTieBreaker = 'npc-first' | 'pc-first' | 'alphabetical';

type Ordered = Pick<CombatantDocument, 'id' | 'name' | 'initiative' | 'isNpc' | 'tiePriority'>;

/** Among equal initiatives the lower number goes first; a place given by hand counts before the rule. */
function priorityOf(combatant: Ordered, rule: InitiativeTieBreaker): number {
  const own = combatant.tiePriority[String(combatant.initiative)];
  if (own !== undefined) return own;
  if (rule === 'alphabetical') return 0;
  return combatant.isNpc === (rule === 'npc-first') ? 1 : 2;
}

/** Highest initiative first, those who have not rolled at the bottom. */
export function compareCombatants(a: Ordered, b: Ordered, rule: InitiativeTieBreaker): number {
  if (a.initiative !== b.initiative) {
    return (b.initiative ?? Number.NEGATIVE_INFINITY) - (a.initiative ?? Number.NEGATIVE_INFINITY);
  }
  return (
    (a.initiative === null ? 0 : priorityOf(a, rule) - priorityOf(b, rule)) ||
    a.name.localeCompare(b.name, 'ru', { numeric: true }) ||
    a.id.localeCompare(b.id)
  );
}

export function sortCombatants(combatants: Ordered[], rule: InitiativeTieBreaker): void {
  combatants.sort((a, b) => compareCombatants(a, b, rule));
}

export interface PlaceInOrder {
  readonly id: string;
  readonly initiative: number;
  /** Place among those with the same initiative; `null` = nobody else has it. */
  readonly priority: number | null;
}

/**
 * Initiatives after a combatant was dragged to another place (`EncounterTracker#setInitiativeFromDrop` of
 * PF2e): one above the first, one below the last, one more or less than the neighbour it was dragged past.
 * `null` = it stays where it was, or has not rolled yet.
 */
export function orderAfterDrop(
  combatants: readonly Ordered[],
  droppedId: string,
  toIndex: number,
): PlaceInOrder[] | null {
  const rolled = combatants.flatMap(({ id, initiative }) =>
    initiative === null ? [] : [{ id, initiative }],
  );
  const from = rolled.findIndex((c) => c.id === droppedId);
  const dropped = rolled[from];
  if (!dropped) return null;
  const order = rolled.filter((c) => c !== dropped);
  // Nobody who has rolled goes below those who have not
  const to = Math.max(0, Math.min(order.length, toIndex));
  if (to === from) return null;
  order.splice(to, 0, dropped);

  const above = order[to - 1];
  const below = order[to + 1];
  const draggedUp = to < from;
  if (below && (!above || (above.initiative > below.initiative && draggedUp))) {
    dropped.initiative = below.initiative + 1;
  } else if (above && (!below || above.initiative > below.initiative)) {
    dropped.initiative = above.initiative - 1;
  } else if (below) {
    dropped.initiative = below.initiative;
  }

  const same = order.filter((c) => c.initiative === dropped.initiative);
  return order.map(({ id, initiative }) => ({
    id,
    initiative,
    priority:
      same.length > 1 && initiative === dropped.initiative
        ? same.findIndex((c) => c.id === id)
        : null,
  }));
}
