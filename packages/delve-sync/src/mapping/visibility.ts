import { OWNERSHIP_LEVELS, type OwnershipConfig } from '@delve/shared';
import type { DelveVisibility } from '../delve/types.js';

/**
 * Delve `visibility` / `allowedUids` ↔ VTT ownership. VTT users are matched to Delve accounts through
 * `UserDocument.delveUid`; the host filters everything a player may not see before it leaves the host.
 */
export interface UserDirectory {
  /** VTT user id of a Delve account (or `null` when that player has not joined the VTT world). */
  userIdForDelveUid(delveUid: string): string | null;
  /** Delve account of a VTT user. */
  delveUidForUserId(userId: string): string | null;
}

export const EMPTY_USER_DIRECTORY: UserDirectory = {
  userIdForDelveUid: () => null,
  delveUidForUserId: () => null,
};

export function createUserDirectory(
  users: ReadonlyArray<{ id: string; delveUid: string | null }>,
): UserDirectory {
  const byDelve = new Map<string, string>();
  const byUser = new Map<string, string>();
  for (const u of users) {
    if (!u.delveUid) continue;
    byDelve.set(u.delveUid, u.id);
    byUser.set(u.id, u.delveUid);
  }
  return {
    userIdForDelveUid: (uid) => byDelve.get(uid) ?? null,
    delveUidForUserId: (id) => byUser.get(id) ?? null,
  };
}

export function delveVisibilityToOwnership(
  visibility: DelveVisibility,
  allowedUids: readonly string[],
  createdBy: string,
  users: UserDirectory,
): OwnershipConfig {
  const result: OwnershipConfig = {
    default:
      visibility === 'public' || visibility === 'members'
        ? OWNERSHIP_LEVELS.OBSERVER
        : OWNERSHIP_LEVELS.NONE,
    users: {},
  };
  if (visibility === 'custom') {
    for (const uid of allowedUids) {
      const userId = users.userIdForDelveUid(uid);
      if (userId) result.users[userId] = OWNERSHIP_LEVELS.OBSERVER;
    }
  }
  // The author of a Delve article may edit it on the site, so the matching VTT player owns the copy.
  // Master-only records stay master-only even for their author.
  if (visibility !== 'master') {
    const author = createdBy ? users.userIdForDelveUid(createdBy) : null;
    if (author) result.users[author] = OWNERSHIP_LEVELS.OWNER;
  }
  return result;
}

/** Initial Delve visibility of a VTT document published to Delve. */
export function ownershipToDelveVisibility(
  ownership: OwnershipConfig,
  users: UserDirectory,
): { visibility: DelveVisibility; allowedUids: string[] } {
  if (ownership.default >= OWNERSHIP_LEVELS.LIMITED)
    return { visibility: 'members', allowedUids: [] };
  const allowed: string[] = [];
  for (const [userId, level] of Object.entries(ownership.users)) {
    if (level < OWNERSHIP_LEVELS.LIMITED) continue;
    const uid = users.delveUidForUserId(userId);
    if (uid) allowed.push(uid);
  }
  return allowed.length
    ? { visibility: 'custom', allowedUids: allowed }
    : { visibility: 'master', allowedUids: [] };
}
