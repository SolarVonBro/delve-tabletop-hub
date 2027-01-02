import type { ShallowRef } from 'vue';
import type { DoorSoundKind, VttCanvasEngine } from '@delve/engine';
import type { SceneFeatureField, TokenSyncProvider } from '@delve/sdk';
import type {
  ActorDocument,
  JournalEntryDocument,
  PlaylistDocument,
  SceneDocument,
} from '@delve/shared';
import type { AcceptedMedia } from '../../state/assetLibrary';
import type { RegionTools } from '../../state/regionBehaviors';
import type { WorldClockSettings } from '../../state/worldClock';

export type ScenePatch = Parameters<VttCanvasEngine['updateSceneConfig']>[0];

export interface SceneEditorContext {
  engine: VttCanvasEngine;
  isGm: () => boolean;
  /** Bumped on every mutation or undo/redo so open config windows stay live-synced. */
  revision: Readonly<ShallowRef<number>>;
  /** Live actors for TokenConfigWindow actor linking. */
  getActors: () => readonly ActorDocument[];
  /** A new sound or tile that got no file goes as if it had never been there. */
  discardNew: (kind: 'sound' | 'tile', id: string) => void;
  /** Journal entries the person owns: only these may be put on the map. */
  getOwnJournals: () => readonly JournalEntryDocument[];
  /** Live playlists for SceneConfigWindow audio selector. */
  getPlaylists: () => readonly PlaylistDocument[];
  /** Records the current engine scene state into SceneHistoryManager & persists scene changes. */
  commitSceneChange: (label: string, coalesceKey?: string) => void;
  /** Forgets what everybody has explored of the scene, after a confirmation. */
  resetFog: () => Promise<void>;
  /** Something outside of the documents has changed: the selection on the canvas. */
  touch?: () => void;
  /** Starts 2-point grid calibration tool on the canvas. */
  startGridCalibration: () => void;
  /** Deletes an object and closes its floating window. */
  deleteAndClose: (
    kind: 'token' | 'wall' | 'light' | 'sound' | 'region' | 'tile' | 'note' | 'drawing',
    id: string,
    windowId: string,
  ) => void;
  /** Opens the permissions of a region (GM). */
  configureOwnership?: (regionId: string) => void;
  /** What regions can do and refer to (GM). */
  regions?: RegionTools;
  /** Returns current live scene document from the engine. */
  getCurrentScene: () => SceneDocument | null;
  /** Opens the file library as a picker; `onPick` receives an `asset:<hash>` reference. */
  pickAsset?: (accept: AcceptedMedia, onPick: (ref: string) => void) => void;
  /** Lets the GM hear how a door will sound. */
  playDoorSound?: (sound: string | null, kind: DoorSoundKind) => void;
  /** How large a picture of the library is, in its own pixels. */
  measurePicture?: (ref: string) => Promise<{ width: number; height: number } | null>;
  /** What the game system keeps about a scene. */
  getSceneFields?: () => { scope: string; fields: readonly SceneFeatureField[] } | null;
  /** Opens the permissions of the scene (GM). */
  configureSceneOwnership?: () => void;
  openWorldClockSettings?: () => void;
  /** Active system's TokenSyncProvider (if any) for tracked bar attributes, secret disposition, etc. */
  getTokenSyncProvider?: () => TokenSyncProvider | null;
  /** True when the active game system manages vision automatically via Rules-Based Vision (RBV). */
  isRulesBasedVisionEnabled?: () => boolean;
  /** The clock of the world: the darkness of a scene may go with it. */
  getWorldClock?: () => WorldClockSettings;
  /** Opens System Settings dialog (e.g. from RBV lock button in TokenConfig). */
  openSystemSettings?: () => void;
  /** Sets a token's current hit points through the same path as the Token HUD. */
  setTokenHp?: (tokenId: string, value: number) => void;
  /** Hit points of a token (its actor's, or its own when unlinked). */
  getTokenHp?: (tokenId: string) => { value: number; max: number } | null;
  /** Active UI locale. */
  getLocale?: () => 'ru' | 'en';
}
