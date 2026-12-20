import { inject, reactive, watch, type App, type InjectionKey } from 'vue';
import type { DelveI18n } from '../i18n/i18n';

export type ThemePreference = 'dark' | 'light' | 'system';
export type MotionPreference = 'system' | 'on' | 'off';

/** Settings of this computer only (client scope): they never travel to other players. */
export interface UiPreferences {
  theme: ThemePreference;
  /** Interface scale, 0.8-1.5: the root font size is 16 px x scale. */
  scale: number;
  locale: string;
  /** "on" forces reduced motion, "off" ignores the OS setting. */
  reduceMotion: MotionPreference;
}

export const UI_SCALE_MIN = 0.8;
export const UI_SCALE_MAX = 1.5;
export const UI_SCALE_STEP = 0.05;
export const STORAGE_KEY = 'delve.ui.preferences';

export const DEFAULT_PREFERENCES: Readonly<UiPreferences> = {
  theme: 'dark',
  scale: 1,
  locale: 'ru',
  reduceMotion: 'system',
};

export function clampScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const stepped = Math.round(value / UI_SCALE_STEP) * UI_SCALE_STEP;
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Number(stepped.toFixed(2))));
}

/** Reads stored preferences, dropping anything malformed. */
export function parsePreferences(raw: string | null): UiPreferences {
  const out: UiPreferences = { ...DEFAULT_PREFERENCES };
  if (!raw) return out;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (data.theme === 'dark' || data.theme === 'light' || data.theme === 'system') {
      out.theme = data.theme;
    }
    if (typeof data.scale === 'number') out.scale = clampScale(data.scale);
    if (data.locale === 'ru' || data.locale === 'en') out.locale = data.locale;
    if (
      data.reduceMotion === 'system' ||
      data.reduceMotion === 'on' ||
      data.reduceMotion === 'off'
    ) {
      out.reduceMotion = data.reduceMotion;
    }
  } catch {
    // corrupted storage: fall back to defaults
  }
  return out;
}

export function resolveTheme(pref: ThemePreference, systemPrefersLight: boolean): 'dark' | 'light' {
  if (pref === 'system') return systemPrefersLight ? 'light' : 'dark';
  return pref;
}

export interface PreferencesController {
  readonly state: UiPreferences;
  /** Theme actually shown (system preference resolved). */
  resolvedTheme(): 'dark' | 'light';
  dispose(): void;
}

export const PREFERENCES_KEY: InjectionKey<PreferencesController> = Symbol('delve-ui-preferences');

/**
 * Keeps preferences in localStorage and applies them to <html>: data-theme, lang, root font size,
 * data-reduce-motion. The locale is pushed into i18n.
 */
export function createPreferences(
  options: {
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
    root?: HTMLElement | null;
    i18n?: DelveI18n;
    initial?: Partial<UiPreferences>;
  } = {},
): PreferencesController {
  const storage = options.storage === undefined ? safeLocalStorage() : options.storage;
  const root =
    options.root === undefined
      ? typeof document !== 'undefined'
        ? document.documentElement
        : null
      : options.root;
  const state = reactive<UiPreferences>({
    ...parsePreferences(storage?.getItem(STORAGE_KEY) ?? null),
    ...options.initial,
  });

  const media =
    typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
  let systemLight = media?.matches ?? false;

  const apply = (): void => {
    state.scale = clampScale(state.scale);
    if (root) {
      root.setAttribute('data-theme', resolveTheme(state.theme, systemLight));
      root.style.fontSize = state.scale === 1 ? '' : `${16 * state.scale}px`;
      if (state.reduceMotion === 'system') root.removeAttribute('data-reduce-motion');
      else root.setAttribute('data-reduce-motion', state.reduceMotion);
    }
    if (options.i18n && options.i18n.locale.value !== state.locale) {
      options.i18n.setLocale(state.locale);
    }
  };

  const onSystemChange = (ev: MediaQueryListEvent): void => {
    systemLight = ev.matches;
    apply();
  };
  media?.addEventListener?.('change', onSystemChange);

  const stop = watch(
    () => ({ ...state }),
    (next) => {
      apply();
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // storage full or blocked: preferences still apply for this session
      }
    },
    { deep: true },
  );
  apply();

  return {
    state,
    resolvedTheme: () => resolveTheme(state.theme, systemLight),
    dispose() {
      stop();
      media?.removeEventListener?.('change', onSystemChange);
    },
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function usePreferences(): PreferencesController {
  const prefs = inject(PREFERENCES_KEY, null);
  if (!prefs) throw new Error('Delve UI preferences are not installed (app.use(createDelveUi()))');
  return prefs;
}

export function installPreferences(app: App, prefs: PreferencesController): void {
  app.provide(PREFERENCES_KEY, prefs);
}
