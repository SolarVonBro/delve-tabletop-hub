import type { App } from 'vue';
import { createDelveI18n, installI18n, type DelveI18n } from './i18n/i18n';
import { vTooltip } from './overlay/tooltip';
import {
  createPreferences,
  installPreferences,
  type PreferencesController,
  type UiPreferences,
} from './theme/preferences';
import { createWindowManager, WINDOWS_KEY, type WindowManager } from './windows/windows';

export interface DelveUi {
  i18n: DelveI18n;
  preferences: PreferencesController;
  windows: WindowManager;
  install(app: App): void;
}

/**
 * Everything a screen of the app (or a system/module page) needs from the design system:
 * reactive i18n, client preferences (theme, scale, language), floating windows and `v-tooltip`.
 */
export function createDelveUi(
  options: {
    i18n?: DelveI18n;
    preferences?: Partial<UiPreferences>;
    heavyWindowLimit?: number;
  } = {},
): DelveUi {
  const i18n = options.i18n ?? createDelveI18n();
  const preferences = createPreferences({ i18n, initial: options.preferences });
  const windows = createWindowManager({ heavyLimit: options.heavyWindowLimit });
  return {
    i18n,
    preferences,
    windows,
    install(app) {
      installI18n(app, i18n);
      installPreferences(app, preferences);
      app.provide(WINDOWS_KEY, windows);
      app.directive('tooltip', vTooltip);
    },
  };
}
