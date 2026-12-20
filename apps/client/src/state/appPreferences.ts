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
  tourSeenMenu: boolean;
  tourSeenGame: boolean;
}

const STORAGE_KEY = 'delve.app.preferences.v1';

export const DEFAULT_APP_PREFERENCES: Readonly<AppPreferences> = {
  performanceProfile: 'balanced',
  lanPort: 30120,
  lanAdapter: '',
  developerMode: false,
  catalogUrl: DEFAULT_CATALOG_URL,
  tourSeenMenu: false,
  tourSeenGame: false,
};

export function clampLanPort(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_APP_PREFERENCES.lanPort;
  return Math.min(65535, Math.max(1024, Math.round(value)));
}

export function parseAppPreferences(raw: string | null): AppPreferences {
  const out: AppPreferences = { ...DEFAULT_APP_PREFERENCES };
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
    if (typeof data.tourSeenMenu === 'boolean') out.tourSeenMenu = data.tourSeenMenu;
    if (typeof data.tourSeenGame === 'boolean') out.tourSeenGame = data.tourSeenGame;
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
