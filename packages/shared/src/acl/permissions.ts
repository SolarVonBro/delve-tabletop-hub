import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  type CoreDocumentType,
  type InheritableOwnershipConfig,
  type OwnershipConfig,
  type OwnershipLevel,
  type TokenDocument,
  type UserRole,
  type ActorDocument,
} from '../documents/index.js';

export interface AclUser {
  id: string;
  role: UserRole;
}

export interface OwnedLike {
  ownership?: OwnershipConfig | InheritableOwnershipConfig;
}

export interface WorldAclPolicy {
  playerCreateDrawing: boolean;
  playerCreateTemplate: boolean;
  playerCreateToken: boolean;
  trustedCreateActor: boolean;
  trustedCreateJournal: boolean;
  trustedCreateMacro: boolean;
  trustedCreateDrawing: boolean;
  trustedCreateTemplate: boolean;
}

export const DEFAULT_WORLD_ACL_POLICY: WorldAclPolicy = {
  playerCreateDrawing: true,
  playerCreateTemplate: true,
  playerCreateToken: false,
  trustedCreateActor: true,
  trustedCreateJournal: true,
  trustedCreateMacro: true,
  trustedCreateDrawing: true,
  trustedCreateTemplate: true,
};

export function isGamemaster(user: AclUser): boolean {
  return user.role >= USER_ROLES.ASSISTANT;
}

export function isPrimaryGamemaster(user: AclUser): boolean {
  return user.role === USER_ROLES.GM;
}

export function isTrustedOrHigher(user: AclUser): boolean {
  return user.role >= USER_ROLES.TRUSTED;
}

/**
 * Resolves effective document ownership level for a user.
 * Supports hierarchical inheritance (e.g., JournalPage inheriting from JournalEntry).
 */
export function resolveOwnership(
  ownership: OwnershipConfig | InheritableOwnershipConfig | undefined,
  user: AclUser,
  parentOwnership?: OwnershipConfig,
): OwnershipLevel {
  if (isGamemaster(user)) {
    return OWNERSHIP_LEVELS.OWNER;
  }
  if (user.role === USER_ROLES.NONE) {
    return OWNERSHIP_LEVELS.NONE;
  }

  if (ownership) {
    const explicit = ownership.users[user.id];
    if (explicit !== undefined && explicit !== OWNERSHIP_LEVELS.INHERIT) {
      return explicit;
    }
    if (ownership.default !== OWNERSHIP_LEVELS.INHERIT) {
      return ownership.default;
    }
  }

  if (parentOwnership) {
    return resolveOwnership(parentOwnership, user);
  }

  return OWNERSHIP_LEVELS.NONE;
}

export function hasOwnership(
  doc: OwnedLike,
  user: AclUser,
  required: OwnershipLevel,
  parentOwnership?: OwnershipConfig,
): boolean {
  return resolveOwnership(doc.ownership, user, parentOwnership) >= required;
}

export function canView(doc: OwnedLike, user: AclUser, parentOwnership?: OwnershipConfig): boolean {
  return hasOwnership(doc, user, OWNERSHIP_LEVELS.LIMITED, parentOwnership);
}

export function canObserve(
  doc: OwnedLike,
  user: AclUser,
  parentOwnership?: OwnershipConfig,
): boolean {
  return hasOwnership(doc, user, OWNERSHIP_LEVELS.OBSERVER, parentOwnership);
}

export function canEdit(doc: OwnedLike, user: AclUser, parentOwnership?: OwnershipConfig): boolean {
  return hasOwnership(doc, user, OWNERSHIP_LEVELS.OWNER, parentOwnership);
}

export function canDelete(
  doc: OwnedLike,
  user: AclUser,
  parentOwnership?: OwnershipConfig,
): boolean {
  return isGamemaster(user) || hasOwnership(doc, user, OWNERSHIP_LEVELS.OWNER, parentOwnership);
}

export function canControlToken(
  token: TokenDocument,
  actor: ActorDocument | null | undefined,
  user: AclUser,
): boolean {
  if (isGamemaster(user)) return true;
  if (token.hidden) return false;
  if (!actor) return false;
  return canEdit(actor, user);
}

export function canCreateDocument(
  type: CoreDocumentType | 'Drawing' | 'MeasuredTemplate' | 'Token',
  user: AclUser,
  policy: WorldAclPolicy = DEFAULT_WORLD_ACL_POLICY,
): boolean {
  if (isGamemaster(user)) return true;
  if (user.role === USER_ROLES.NONE) return false;

  switch (type) {
    case 'ChatMessage':
      return true;
    case 'Drawing':
      return user.role >= USER_ROLES.TRUSTED
        ? policy.trustedCreateDrawing
        : policy.playerCreateDrawing;
    case 'MeasuredTemplate':
      return user.role >= USER_ROLES.TRUSTED
        ? policy.trustedCreateTemplate
        : policy.playerCreateTemplate;
    case 'Token':
      return policy.playerCreateToken;
    case 'Actor':
      return user.role >= USER_ROLES.TRUSTED && policy.trustedCreateActor;
    case 'JournalEntry':
      return user.role >= USER_ROLES.TRUSTED && policy.trustedCreateJournal;
    case 'Macro':
      return user.role >= USER_ROLES.TRUSTED && policy.trustedCreateMacro;
    default:
      return false;
  }
}
