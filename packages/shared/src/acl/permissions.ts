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

/**
 * What players may do in a world besides owning documents (phase 20). The GM edits the matrix in
 * Settings -> Permissions; it travels as the world setting `core.permissions` and the host checks it on
 * every command. Assistants and the GM are game masters: what players may be given, they always have.
 */
export const WORLD_PERMISSION_KEYS = [
  'actorCreate',
  'itemCreate',
  'journalCreate',
  'macroCreate',
  'drawingCreate',
  'regionCreate',
  'regionScript',
  'noteCreate',
  'tokenCreate',
  'tokenConfigure',
  'tokenDelete',
  'doorToggle',
  'targetSet',
  'pingMap',
  'showCursor',
  'showRuler',
] as const;
export type WorldPermissionKey = (typeof WORLD_PERMISSION_KEYS)[number];

/** Roles whose permissions the GM sets; the GM always has all of them. */
export const CONFIGURABLE_ROLES = [
  USER_ROLES.PLAYER,
  USER_ROLES.TRUSTED,
  USER_ROLES.ASSISTANT,
] as const;
export type ConfigurableRole = (typeof CONFIGURABLE_ROLES)[number];

/**
 * Whether the GM may give or take this permission. Assistants may do everything but run code on the GM's
 * machine (scripts of regions), which is no business of players at all.
 */
export const isGrantable = (key: WorldPermissionKey, role: ConfigurableRole): boolean =>
  (role === USER_ROLES.ASSISTANT) === (key === 'regionScript');

/** Permission -> roles that have it. */
export type WorldPermissionMatrix = Record<WorldPermissionKey, ConfigurableRole[]>;

export const DEFAULT_WORLD_PERMISSIONS: Readonly<WorldPermissionMatrix> = Object.freeze({
  actorCreate: [USER_ROLES.TRUSTED],
  itemCreate: [],
  journalCreate: [USER_ROLES.TRUSTED],
  macroCreate: [USER_ROLES.TRUSTED],
  drawingCreate: [USER_ROLES.PLAYER, USER_ROLES.TRUSTED],
  regionCreate: [USER_ROLES.PLAYER, USER_ROLES.TRUSTED],
  regionScript: [],
  noteCreate: [USER_ROLES.TRUSTED],
  tokenCreate: [],
  tokenConfigure: [USER_ROLES.TRUSTED],
  tokenDelete: [],
  doorToggle: [USER_ROLES.PLAYER, USER_ROLES.TRUSTED],
  targetSet: [USER_ROLES.PLAYER, USER_ROLES.TRUSTED],
  pingMap: [USER_ROLES.PLAYER, USER_ROLES.TRUSTED],
  showCursor: [USER_ROLES.PLAYER, USER_ROLES.TRUSTED],
  showRuler: [USER_ROLES.PLAYER, USER_ROLES.TRUSTED],
}) as Readonly<WorldPermissionMatrix>;

/** Namespace and key of the world setting that holds the matrix. */
export const CORE_PERMISSIONS_SETTING = { namespace: 'core', key: 'permissions' } as const;

/**
 * Reads a matrix from untrusted data (a stored setting or a peer): unknown keys and roles are dropped,
 * missing permissions take their defaults.
 */
export function normalizeWorldPermissions(raw: unknown): WorldPermissionMatrix {
  const out = {} as WorldPermissionMatrix;
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  for (const key of WORLD_PERMISSION_KEYS) {
    const value = data[key];
    if (Array.isArray(value)) {
      const roles = CONFIGURABLE_ROLES.filter(
        (role) => value.includes(role) && isGrantable(key, role),
      );
      out[key] = [...roles];
    } else {
      out[key] = [...DEFAULT_WORLD_PERMISSIONS[key]];
    }
  }
  return out;
}

/** Whether a user may do `key` under `matrix`. The GM always may; users without a role never. */
export function hasWorldPermission(
  user: AclUser,
  key: WorldPermissionKey,
  matrix: Readonly<WorldPermissionMatrix> = DEFAULT_WORLD_PERMISSIONS,
): boolean {
  if (isPrimaryGamemaster(user)) return true;
  if (isGamemaster(user) && !isGrantable(key, USER_ROLES.ASSISTANT)) return true;
  if (user.role === USER_ROLES.NONE) return false;
  return (matrix[key] as readonly number[]).includes(user.role);
}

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
  type: CoreDocumentType | 'Drawing' | 'Note' | 'Region' | 'Token',
  user: AclUser,
  permissions: Readonly<WorldPermissionMatrix> = DEFAULT_WORLD_PERMISSIONS,
): boolean {
  if (isGamemaster(user)) return true;
  if (user.role === USER_ROLES.NONE) return false;

  switch (type) {
    case 'ChatMessage':
      return true;
    case 'Drawing':
      return hasWorldPermission(user, 'drawingCreate', permissions);
    case 'Region':
      return hasWorldPermission(user, 'regionCreate', permissions);
    case 'Note':
      return hasWorldPermission(user, 'noteCreate', permissions);
    case 'Token':
      return hasWorldPermission(user, 'tokenCreate', permissions);
    case 'Actor':
      return hasWorldPermission(user, 'actorCreate', permissions);
    case 'Item':
      return hasWorldPermission(user, 'itemCreate', permissions);
    case 'JournalEntry':
      return hasWorldPermission(user, 'journalCreate', permissions);
    case 'Macro':
      return hasWorldPermission(user, 'macroCreate', permissions);
    default:
      return false;
  }
}
