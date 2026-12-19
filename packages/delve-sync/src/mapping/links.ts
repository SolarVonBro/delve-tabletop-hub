/** Collections of the VTT that hold Delve-linked documents. */
export type LinkedCollection = 'JournalEntry' | 'Actor' | 'Scene' | 'World' | 'User';

export interface LocalRef {
  readonly collection: LinkedCollection;
  readonly id: string;
}

/**
 * Lookups between Delve ids and VTT documents, used to turn Delve `@mentions` into VTT `@UUID` links and
 * back, and to point map pins at the journals of the articles they reference.
 */
export interface LinkResolver {
  /** VTT document mirroring a Delve article / character / map (`null` = not synced). */
  localRefForDelve(entityId: string): LocalRef | null;
  /** Delve article id behind a VTT document (`null` = local-only document). */
  delveIdForLocal(collection: string, localId: string): string | null;
}

export const EMPTY_RESOLVER: LinkResolver = {
  localRefForDelve: () => null,
  delveIdForLocal: () => null,
};
