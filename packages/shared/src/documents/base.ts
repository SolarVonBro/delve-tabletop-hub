import { s, type Infer } from '../schema/index.js';

export const CURRENT_SCHEMA_VERSION = 1;

export const PERFORMANCE_PROFILES = ['ultra', 'balanced', 'eco'] as const;
export type PerformanceProfile = (typeof PERFORMANCE_PROFILES)[number];

export const USER_ROLES = {
  NONE: 0,
  PLAYER: 1,
  TRUSTED: 2,
  ASSISTANT: 3,
  GM: 4,
} as const;
export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const USER_ROLE_VALUES = [0, 1, 2, 3, 4] as const;

export const OWNERSHIP_LEVELS = {
  INHERIT: -1,
  NONE: 0,
  LIMITED: 1,
  OBSERVER: 2,
  OWNER: 3,
} as const;
export type OwnershipLevel = (typeof OWNERSHIP_LEVELS)[keyof typeof OWNERSHIP_LEVELS];

export const OWNERSHIP_LEVEL_VALUES = [-1, 0, 1, 2, 3] as const;
export const DOCUMENT_OWNERSHIP_VALUES = [0, 1, 2, 3] as const;

export const ROLL_MODES = ['public', 'gmroll', 'blindroll', 'selfroll'] as const;
export type RollMode = (typeof ROLL_MODES)[number];

export const GRID_TYPES = [
  'gridless',
  'square',
  'hex-odd-r',
  'hex-even-r',
  'hex-odd-q',
  'hex-even-q',
] as const;
export type GridType = (typeof GRID_TYPES)[number];

export const CORE_DOCUMENT_TYPES = [
  'World',
  'User',
  'Scene',
  'Actor',
  'Item',
  'JournalEntry',
  'RollTable',
  'Cards',
  'Macro',
  'Playlist',
  'Combat',
  'ChatMessage',
  'Folder',
  'CompendiumPack',
  'FogExploration',
  'Setting',
] as const;
export type CoreDocumentType = (typeof CORE_DOCUMENT_TYPES)[number];

export const EMBEDDED_DOCUMENT_TYPES = [
  'JournalPage',
  'TableResult',
  'Card',
  'PlaylistSound',
  'Combatant',
  'AmbientLight',
  'AmbientSound',
  'Wall',
  'Tile',
  'Token',
  'Drawing',
  'MeasuredTemplate',
  'Note',
  'Region',
  'RegionBehavior',
] as const;
export type EmbeddedDocumentType = (typeof EMBEDDED_DOCUMENT_TYPES)[number];

export type AnyDocumentType = CoreDocumentType | EmbeddedDocumentType;

export const IdSchema = s.string({ nonEmpty: true, maxLength: 128 });
export const ColorHexSchema = s
  .string({ pattern: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/ })
  .default('#c9b07a');

export const FlagsSchema = s.record(s.record(s.unknown())).default(() => ({}));
export type DocumentFlags = Infer<typeof FlagsSchema>;

export const OwnershipSchema = s
  .object({
    default: s.enum(DOCUMENT_OWNERSHIP_VALUES).default(OWNERSHIP_LEVELS.NONE),
    users: s.record(s.enum(DOCUMENT_OWNERSHIP_VALUES)).default(() => ({})),
  })
  .default(() => ({ default: OWNERSHIP_LEVELS.NONE, users: {} }));
export type OwnershipConfig = Infer<typeof OwnershipSchema>;

export const InheritableOwnershipSchema = s
  .object({
    default: s.enum(OWNERSHIP_LEVEL_VALUES).default(OWNERSHIP_LEVELS.INHERIT),
    users: s.record(s.enum(OWNERSHIP_LEVEL_VALUES)).default(() => ({})),
  })
  .default(() => ({ default: OWNERSHIP_LEVELS.INHERIT, users: {} }));
export type InheritableOwnershipConfig = Infer<typeof InheritableOwnershipSchema>;

export const DelveSyncMetadataSchema = s.object({
  delveId: s.string({ nonEmpty: true }),
  delveWorldId: s.string().nullable().default(null),
  delveCollection: s.string({ nonEmpty: true }),
  lastSyncedRev: s.string().nullable().default(null),
  localHash: s.string().nullable().default(null),
  remoteUpdatedAt: s.number({ int: true, min: 0 }).nullable().default(null),
  syncDirection: s
    .enum(['bidirectional', 'pull', 'push', 'none'] as const)
    .default('bidirectional'),
});
export type DelveSyncMetadata = Infer<typeof DelveSyncMetadataSchema>;

export const ElevationRangeSchema = s
  .object({
    bottom: s.number().nullable().default(null),
    top: s.number().nullable().default(null),
  })
  .refine(
    (range) => range.bottom === null || range.top === null || range.bottom <= range.top,
    'Elevation bottom must be <= top',
  )
  .default(() => ({ bottom: null, top: null }));
export type ElevationRange = Infer<typeof ElevationRangeSchema>;

export const BaseDocumentShape = {
  id: IdSchema,
  schemaVersion: s.number({ int: true, min: 1 }).default(CURRENT_SCHEMA_VERSION),
  createdAt: s.number({ int: true, min: 0 }).default(() => Date.now()),
  updatedAt: s.number({ int: true, min: 0 }).default(() => Date.now()),
  flags: FlagsSchema,
  delveSync: DelveSyncMetadataSchema.nullable().default(null),
};

export const EmbeddedBaseShape = {
  id: IdSchema,
  schemaVersion: s.number({ int: true, min: 1 }).default(CURRENT_SCHEMA_VERSION),
  flags: FlagsSchema,
};

export const OwnedDocumentShape = {
  ...BaseDocumentShape,
  ownership: OwnershipSchema,
  folder: IdSchema.nullable().default(null),
  sort: s.number({ int: true }).default(0),
};
