import { DataModel, type DeepPartial, type MigrationStep } from '../schema/index.js';
import {
  CURRENT_SCHEMA_VERSION,
  type CoreDocumentType,
  type EmbeddedDocumentType,
} from './base.js';
import {
  FACING_SCHEMA_VERSION,
  migrateActorFacing,
  migrateSceneFacing,
} from './facingMigration.js';
import {
  ActorSchema,
  CardSchema,
  CardsSchema,
  ChatMessageSchema,
  CombatSchema,
  CombatantSchema,
  CompendiumPackSchema,
  FogExplorationSchema,
  FolderSchema,
  ItemSchema,
  JournalEntrySchema,
  JournalPageSchema,
  MacroSchema,
  PlaylistSchema,
  PlaylistSoundSchema,
  RollTableSchema,
  SceneSchema,
  SettingSchema,
  TableResultSchema,
  UserSchema,
  WorldSchema,
  type ActorDocument,
  type CardDocument,
  type CardsDocument,
  type ChatMessageDocument,
  type CombatDocument,
  type CombatantDocument,
  type CompendiumPackDocument,
  type FogExplorationDocument,
  type FolderDocument,
  type ItemDocument,
  type JournalEntryDocument,
  type JournalPageDocument,
  type MacroDocument,
  type PlaylistDocument,
  type PlaylistSoundDocument,
  type RollTableDocument,
  type SceneDocument,
  type SettingDocument,
  type TableResultDocument,
  type UserDocument,
  type WorldDocument,
} from './core.js';
import {
  AmbientLightSchema,
  AmbientSoundSchema,
  DrawingSchema,
  MeasuredTemplateSchema,
  NoteSchema,
  RegionBehaviorSchema,
  RegionSchema,
  TileSchema,
  TokenSchema,
  WallSchema,
  type AmbientLightDocument,
  type AmbientSoundDocument,
  type DrawingDocument,
  type MeasuredTemplateDocument,
  type NoteDocument,
  type RegionBehaviorDocument,
  type RegionDocument,
  type TileDocument,
  type TokenDocument,
  type WallDocument,
} from './embedded.js';

export interface CoreDocumentTypeMap {
  World: WorldDocument;
  User: UserDocument;
  Scene: SceneDocument;
  Actor: ActorDocument;
  Item: ItemDocument;
  JournalEntry: JournalEntryDocument;
  RollTable: RollTableDocument;
  Cards: CardsDocument;
  Macro: MacroDocument;
  Playlist: PlaylistDocument;
  Combat: CombatDocument;
  ChatMessage: ChatMessageDocument;
  Folder: FolderDocument;
  CompendiumPack: CompendiumPackDocument;
  FogExploration: FogExplorationDocument;
  Setting: SettingDocument;
}

export interface EmbeddedDocumentTypeMap {
  JournalPage: JournalPageDocument;
  TableResult: TableResultDocument;
  Card: CardDocument;
  PlaylistSound: PlaylistSoundDocument;
  Combatant: CombatantDocument;
  AmbientLight: AmbientLightDocument;
  AmbientSound: AmbientSoundDocument;
  Wall: WallDocument;
  Tile: TileDocument;
  Token: TokenDocument;
  Drawing: DrawingDocument;
  MeasuredTemplate: MeasuredTemplateDocument;
  Note: NoteDocument;
  Region: RegionDocument;
  RegionBehavior: RegionBehaviorDocument;
}

export type DocumentTypeMap = CoreDocumentTypeMap & EmbeddedDocumentTypeMap;
export type DocumentModelRegistry = {
  [K in keyof DocumentTypeMap]: DataModel<DocumentTypeMap[K]>;
};

function makeModel<T extends Record<string, unknown>>(
  name: string,
  schema: DataModel<T>['schema'],
  migrations: readonly MigrationStep[] = [],
): DataModel<T> {
  return new DataModel<T>({
    name,
    currentVersion: migrations.at(-1)?.toVersion ?? CURRENT_SCHEMA_VERSION,
    schema,
    migrations: [...migrations],
  });
}

export const DOCUMENT_MODELS: DocumentModelRegistry = {
  // Core Documents
  World: makeModel('World', WorldSchema),
  User: makeModel('User', UserSchema),
  Scene: makeModel('Scene', SceneSchema, [
    { fromVersion: 1, toVersion: FACING_SCHEMA_VERSION, migrate: migrateSceneFacing },
  ]),
  Actor: makeModel('Actor', ActorSchema, [
    { fromVersion: 1, toVersion: FACING_SCHEMA_VERSION, migrate: migrateActorFacing },
  ]),
  Item: makeModel('Item', ItemSchema),
  JournalEntry: makeModel('JournalEntry', JournalEntrySchema),
  RollTable: makeModel('RollTable', RollTableSchema),
  Cards: makeModel('Cards', CardsSchema),
  Macro: makeModel('Macro', MacroSchema),
  Playlist: makeModel('Playlist', PlaylistSchema),
  Combat: makeModel('Combat', CombatSchema),
  ChatMessage: makeModel('ChatMessage', ChatMessageSchema),
  Folder: makeModel('Folder', FolderSchema),
  CompendiumPack: makeModel('CompendiumPack', CompendiumPackSchema),
  FogExploration: makeModel('FogExploration', FogExplorationSchema),
  Setting: makeModel('Setting', SettingSchema),
  // Embedded Documents
  JournalPage: makeModel('JournalPage', JournalPageSchema),
  TableResult: makeModel('TableResult', TableResultSchema),
  Card: makeModel('Card', CardSchema),
  PlaylistSound: makeModel('PlaylistSound', PlaylistSoundSchema),
  Combatant: makeModel('Combatant', CombatantSchema),
  AmbientLight: makeModel('AmbientLight', AmbientLightSchema),
  AmbientSound: makeModel('AmbientSound', AmbientSoundSchema),
  Wall: makeModel('Wall', WallSchema),
  Tile: makeModel('Tile', TileSchema),
  Token: makeModel('Token', TokenSchema),
  Drawing: makeModel('Drawing', DrawingSchema),
  MeasuredTemplate: makeModel('MeasuredTemplate', MeasuredTemplateSchema),
  Note: makeModel('Note', NoteSchema),
  Region: makeModel('Region', RegionSchema),
  RegionBehavior: makeModel('RegionBehavior', RegionBehaviorSchema),
};

export function createDocument<K extends keyof DocumentTypeMap>(
  type: K,
  input?: DeepPartial<DocumentTypeMap[K]>,
  options?: { id?: string; now?: number },
): DocumentTypeMap[K] {
  return DOCUMENT_MODELS[type].create(input, options);
}

export function validateDocument<K extends keyof DocumentTypeMap>(type: K, raw: unknown) {
  return DOCUMENT_MODELS[type].validate(raw);
}

export function isCoreDocumentType(type: string): type is CoreDocumentType {
  return (
    type === 'World' ||
    type === 'User' ||
    type === 'Scene' ||
    type === 'Actor' ||
    type === 'Item' ||
    type === 'JournalEntry' ||
    type === 'RollTable' ||
    type === 'Cards' ||
    type === 'Macro' ||
    type === 'Playlist' ||
    type === 'Combat' ||
    type === 'ChatMessage' ||
    type === 'Folder' ||
    type === 'CompendiumPack' ||
    type === 'FogExploration' ||
    type === 'Setting'
  );
}

export function isEmbeddedDocumentType(type: string): type is EmbeddedDocumentType {
  return !isCoreDocumentType(type) && type in DOCUMENT_MODELS;
}
