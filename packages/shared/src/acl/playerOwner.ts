import {
  OWNERSHIP_LEVELS,
  type ActorDocument,
  type DocumentFlags,
  type TokenDocument,
} from '../documents/index.js';
import { isGamemaster, resolveOwnership, type AclUser } from './permissions.js';

/**
 * Marks a token of a player-owned actor in the copy a player receives (Foundry: `hasPlayerOwner`).
 * Actors a player has no access to never leave the host, so without the mark the player's side could not
 * tell the party's tokens (Party Vision) from the others. It says only that some player owns the actor,
 * not who. The host computes it for every copy; it is never stored and never accepted from a player.
 */
const NAMESPACE = 'core';
const KEY = 'playerOwned';

/** Foundry `ClientDocument#hasPlayerOwner`: a user who is not a game master owns the document. */
export function hasPlayerOwner(
  actor: Pick<ActorDocument, 'ownership'> | null | undefined,
  users: readonly AclUser[],
): boolean {
  if (!actor) return false;
  return users.some(
    (user) =>
      !isGamemaster(user) && resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OWNER,
  );
}

/** Whether the host marked this copy of a token as belonging to a player's actor. */
export function isTokenPlayerOwned(token: Pick<TokenDocument, 'flags'>): boolean {
  return token.flags[NAMESPACE]?.[KEY] === true;
}

/** Sets or removes the mark; flags without any change are returned as they are. */
export function withPlayerOwnedMark(flags: DocumentFlags, owned: boolean): DocumentFlags {
  const core = flags[NAMESPACE];
  if (owned) return { ...flags, [NAMESPACE]: { ...core, [KEY]: true } };
  if (!core || typeof core !== 'object' || !(KEY in core)) return flags;
  const { [KEY]: _mark, ...rest } = core;
  const { [NAMESPACE]: _core, ...others } = flags;
  return Object.keys(rest).length > 0 ? { ...others, [NAMESPACE]: rest } : others;
}
