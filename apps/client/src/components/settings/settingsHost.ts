import type { RenderDiagnostics } from '@delve/engine';
import type { ExtensionRegistry, PluginErrorRecord } from '@delve/sdk';
import type { HotkeyManager, UserDocument, WorldDocument } from '@delve/shared';
import type { WorldSettingsService } from '../../state/worldSettings';

export interface SettingsModuleEntry {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export interface SettingsActorOption {
  id: string;
  name: string;
}

/**
 * What the Settings window needs from the running game (GameWorkspace exposes it). Getters read the
 * workspace's reactive state, so templates that read them re-render on change.
 */
export interface GameSettingsHost {
  readonly registry: ExtensionRegistry;
  readonly worldSettings: WorldSettingsService;
  readonly hotkeys: HotkeyManager;
  readonly worldId: string;
  /** Id of the world's game system plugin (its settings fill the System tab). */
  readonly systemId: string;
  /** The game master of this table (host or trial); players get a reduced window. */
  readonly isGm: boolean;
  readonly paused: boolean;
  setPaused(paused: boolean): void;
  readonly modules: readonly SettingsModuleEntry[];
  setModuleEnabled(id: string, enabled: boolean): Promise<void>;
  openModuleManager(): void;
  /** Health Status labels editor (GM). */
  openHealthStatus(): void;
  /** World overrides of prototype tokens (GM). */
  openPrototypeOverrides(): void;
  readonly diagnostics: RenderDiagnostics | null;
  readonly pluginErrors: readonly PluginErrorRecord[];
  readonly actors: readonly SettingsActorOption[];
  /** i18n keys of the scene layers in `Alt+1..9` order for this user (names the layer hotkeys). */
  readonly layerLabelKeys: readonly string[];
  /** Ids of users connected to the running session. */
  readonly onlineUserIds: ReadonlySet<string>;
  setMasterVolume(volume: number): void;
  /** Sends the edited roster to the running session (no-op without one). */
  publishUsers(users: readonly UserDocument[], removedIds: readonly string[]): void;
  /** Sends world fields (guest access) to the running session. */
  publishWorld(patch: Partial<Pick<WorldDocument, 'allowGuests'>>): void;
}
