/** Something that stands in one stack with the tokens, as in the primary canvas group of Foundry. */
export interface Stacked {
  id: string;
  kind: 'tile' | 'drawing';
  elevation: number;
  sort: number;
}

export interface StackPlace {
  /** Among the tokens; otherwise on the ground, under the grid. */
  raised: boolean;
  zIndex: number;
}

/** At one elevation the tiles lie lowest, then come the drawings, then the tokens (`SORT_LAYERS`). */
const KIND_ORDER = { tile: 0, drawing: 1 };

export function byStackOrder(a: Stacked, b: Stacked): number {
  return a.elevation - b.elevation || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.sort - b.sort;
}

/**
 * Puts tiles and drawings between the tokens by elevation. The tokens have the numbers of their order, from
 * zero on; a thing gets a place between two of them. What covers nobody stays on the ground.
 */
export function stackAmongTokens(
  things: readonly Stacked[],
  tokenElevations: readonly number[],
): { places: Map<string, StackPlace>; lowestRaised: number | null } {
  const ground = Math.min(0, ...tokenElevations);
  const places = new Map<string, StackPlace>();
  let lowestRaised: number | null = null;
  let below = 0;
  [...things].sort(byStackOrder).forEach((thing, order) => {
    while (below < tokenElevations.length && tokenElevations[below]! < thing.elevation) below += 1;
    const zIndex = below - 1 + (order + 1) / (things.length + 1);
    const raised = thing.elevation > ground;
    if (raised) lowestRaised ??= zIndex;
    places.set(`${thing.kind}:${thing.id}`, { raised, zIndex: raised ? zIndex : order });
  });
  return { places, lowestRaised };
}
