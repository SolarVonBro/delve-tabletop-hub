import type { ShallowRef } from 'vue';
import type { VttCanvasEngine } from '@delve/engine';
import type { TokenSyncProvider } from '@delve/sdk';
import type {
  ActorDocument,
  JournalEntryDocument,
  PlaylistDocument,
  SceneDocument,
} from '@delve/shared';

export interface SceneEditorContext {
  engine: VttCanvasEngine;
  isGm: () => boolean;
  /** Bumped on every mutation or undo/redo so open config windows stay live-synced. */
  revision: Readonly<ShallowRef<number>>;
  /** Live actors for TokenConfigWindow actor linking. */
  getActors: () => readonly ActorDocument[];
  /** Live journals for NoteConfigWindow linking. */
  getJournals: () => readonly JournalEntryDocument[];
  /** Live playlists for SceneConfigWindow audio selector. */
  getPlaylists: () => readonly PlaylistDocument[];
  /** Records the current engine scene state into SceneHistoryManager & persists scene changes. */
  commitSceneChange: (label: string, coalesceKey?: string) => void;
  /** Forgets what everybody has explored of the scene, after a confirmation. */
  resetFog: () => Promise<void>;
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
  /** Returns current live scene document from the engine. */
  getCurrentScene: () => SceneDocument | null;
  /** Opens the file library as a picker; `onPick` receives an `asset:<hash>` reference. */
  pickAsset?: (accept: 'image' | 'audio' | 'video', onPick: (ref: string) => void) => void;
  /** Reloads the background image of the current scene after its source changed. */
  refreshSceneBackground?: () => void;
  /** Active system's TokenSyncProvider (if any) for tracked bar attributes, secret disposition, etc. */
  getTokenSyncProvider?: () => TokenSyncProvider | null;
  /** True when the active game system manages vision automatically via Rules-Based Vision (RBV). */
  isRulesBasedVisionEnabled?: () => boolean;
  /** Opens System Settings dialog (e.g. from RBV lock button in TokenConfig). */
  openSystemSettings?: () => void;
  /** Sets a token's current hit points through the same path as the Token HUD. */
  setTokenHp?: (tokenId: string, value: number) => void;
  /** Hit points of a token (its actor's, or its own when unlinked). */
  getTokenHp?: (tokenId: string) => { value: number; max: number } | null;
  /** Active UI locale. */
  getLocale?: () => 'ru' | 'en';
}
