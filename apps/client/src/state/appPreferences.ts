import { reactive, watch } from 'vue';
import { PERFORMANCE_PROFILES, type PerformanceProfile } from '@delve/shared';
import { DEFAULT_CATALOG_URL } from '@delve/sdk';

export interface AppPreferences {
  performanceProfile: PerformanceProfile;
  lanPort: number;
  /** Empty string means bind all interfaces (`0.0.0.0`). */
  lanAdapter: string;
  developerMode: boolean;
  catalogUrl: string;
  /** Own signaling server for internet games; '' = the one the build ships with. */
  signalingServer: string;
  tourSeenMenu: boolean;
  tourSeenGame: boolean;
  /** Rebound keys that differ from the defaults (`actionId` -> combo, `''` = unbound). */
  hotkeyOverrides: Record<string, string>;
  /** Master volume of scene music and sounds, 0..1. */
  masterVolume: number;
  /** How many heavy windows (sheets, journals) stay rendered at once; the rest show a light preview. */
  heavyWindowLimit: number;
  /** Shows the optional real-actor Token Action HUD bar above the bottom hotbar. */
  showActionHud: boolean;
  /** A click on a check opens its dialog and Shift+click rolls at once; off: the other way round. */
  showCheckDialogs: boolean;
  showDamageDialogs: boolean;
  /** Dice to click on above the chat box. */
  showDicePanel: boolean;
  /** Cards with what a canvas tool does, shown beside it. */
  showToolClips: boolean;
}

const STORAGE_KEY = 'delve.app.preferences.v1';

export const DEFAULT_APP_PREFERENCES: Readonly<AppPreferences> = {
  performanceProfile: 'balanced',
  lanPort: 30120,
  lanAdapter: '',
  developerMode: false,
  catalogUrl: DEFAULT_CATALOG_URL,
  signalingServer: '',
  tourSeenMenu: false,
  tourSeenGame: false,
  hotkeyOverrides: {},
  masterVolume: 0.85,
  heavyWindowLimit: 4,
  showActionHud: true,
  showCheckDialogs: true,
  showDamageDialogs: true,
  showDicePanel: true,
  showToolClips: true,
};

export const HEAVY_WINDOW_LIMIT_RANGE = { min: 1, max: 8 } as const;

export function clampLanPort(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_APP_PREFERENCES.lanPort;
  return Math.min(65535, Math.max(1024, Math.round(value)));
}

export function parseAppPreferences(raw: string | null): AppPreferences {
  const out: AppPreferences = { ...DEFAULT_APP_PREFERENCES, hotkeyOverrides: {} };
  if (!raw) return out;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof data.performanceProfile === 'string' &&
      (PERFORMANCE_PROFILES as readonly string[]).includes(data.performanceProfile)
    ) {
      out.performanceProfile = data.performanceProfile as PerformanceProfile;
    }
    if (typeof data.lanPort === 'number') out.lanPort = clampLanPort(data.lanPort);
    if (typeof data.lanAdapter === 'string') out.lanAdapter = data.lanAdapter.trim();
    if (typeof data.developerMode === 'boolean') out.developerMode = data.developerMode;
    if (typeof data.catalogUrl === 'string' && data.catalogUrl.trim()) {
      out.catalogUrl = data.catalogUrl.trim();
    }
    if (typeof data.signalingServer === 'string') {
      out.signalingServer = data.signalingServer.trim().slice(0, 300);
    }
    if (typeof data.tourSeenMenu === 'boolean') out.tourSeenMenu = data.tourSeenMenu;
    if (typeof data.tourSeenGame === 'boolean') out.tourSeenGame = data.tourSeenGame;
    if (data.hotkeyOverrides && typeof data.hotkeyOverrides === 'object') {
      for (const [id, combo] of Object.entries(data.hotkeyOverrides as Record<string, unknown>)) {
        if (typeof combo === 'string' && id.length <= 64) out.hotkeyOverrides[id] = combo;
      }
    }
    if (typeof data.masterVolume === 'number' && Number.isFinite(data.masterVolume)) {
      out.masterVolume = Math.min(1, Math.max(0, data.masterVolume));
    }
    if (typeof data.heavyWindowLimit === 'number' && Number.isFinite(data.heavyWindowLimit)) {
      out.heavyWindowLimit = Math.min(
        HEAVY_WINDOW_LIMIT_RANGE.max,
        Math.max(HEAVY_WINDOW_LIMIT_RANGE.min, Math.round(data.heavyWindowLimit)),
      );
    }
    if (typeof data.showActionHud === 'boolean') out.showActionHud = data.showActionHud;
    if (typeof data.showCheckDialogs === 'boolean') out.showCheckDialogs = data.showCheckDialogs;
    if (typeof data.showDamageDialogs === 'boolean') out.showDamageDialogs = data.showDamageDialogs;
    if (typeof data.showDicePanel === 'boolean') out.showDicePanel = data.showDicePanel;
    if (typeof data.showToolClips === 'boolean') out.showToolClips = data.showToolClips;
  } catch {
    // Corrupted localStorage: fall back cleanly to defaults
  }
  return out;
}

export interface AppPreferencesController {
  readonly state: AppPreferences;
  patch(partial: Partial<AppPreferences>): void;
  dispose(): void;
}

export function createAppPreferences(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeLocalStorage(),
): AppPreferencesController {
  const state = reactive<AppPreferences>(
    parseAppPreferences(storage?.getItem(STORAGE_KEY) ?? null),
  );
  const stop = watch(
    () => ({ ...state }),
    (next) => {
      next.lanPort = clampLanPort(next.lanPort);
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Quota or private mode
      }
    },
    { deep: true },
  );
  return {
    state,
    patch(partial) {
      Object.assign(state, partial);
    },
    dispose: () => stop(),
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
