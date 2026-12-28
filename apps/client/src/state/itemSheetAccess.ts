import { OWNERSHIP_LEVELS } from '@delve/shared';

/** Why an item sheet may be opened for the current viewer. */
export interface ItemSheetAccessInput {
  readonly isGm: boolean;
  readonly permission: number;
  /** The holder is a body or chest the host already opened for looting. */
  readonly lootableSheet: boolean;
}

/**
 * A lootable body/chest lets the player inspect an available item without Actor OWNER or any
 * ordinary permission on the NPC actor. It never grants edit rights: the item sheet context still
 * derives `editable` from the Actor ownership. A plain zero-HP NPC has `lootableSheet = false`.
 */
export function mayOpenItemSheet({
  isGm,
  permission,
  lootableSheet,
}: ItemSheetAccessInput): boolean {
  return isGm || permission > OWNERSHIP_LEVELS.NONE || lootableSheet;
}
