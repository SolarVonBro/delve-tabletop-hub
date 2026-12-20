import type { ShallowRef } from 'vue';
import type { VttCanvasEngine } from '@delve/engine';
import type {
  ActorDocument,
  JournalEntryDocument,
  PlaylistDocument,
  SceneDocument,
} from '@delve/shared';

export interface SceneEditorContext {
  engine: VttCanvasEngine;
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
  /** Starts 2-point grid calibration tool on the canvas. */
  startGridCalibration: () => void;
  /** Deletes an object and closes its floating window. */
  deleteAndClose: (
    kind: 'token' | 'wall' | 'light' | 'sound' | 'region' | 'tile' | 'note' | 'drawing',
    id: string,
    windowId: string,
  ) => void;
  /** Returns current live scene document from the engine. */
  getCurrentScene: () => SceneDocument | null;
  /** Opens the file library as a picker; `onPick` receives an `asset:<hash>` reference. */
  pickAsset?: (accept: 'image' | 'audio' | 'video', onPick: (ref: string) => void) => void;
  /** Reloads the background image of the current scene after its source changed. */
  refreshSceneBackground?: () => void;
}
