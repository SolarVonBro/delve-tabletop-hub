import { defaultI18n, type I18nManager, type MessageDictionary } from '@delve/shared';
import { inject, ref, type App, type InjectionKey, type Ref } from 'vue';
import { uiMessagesEn, uiMessagesRu } from './messages';

export type Params = Record<string, string | number | boolean>;

/**
 * Reactive face of the shared I18nManager for Vue: every `t()` call in a template reads `locale` and
 * `revision`, so switching the language or registering a plugin dictionary re-renders the text.
 */
export interface DelveI18n {
  readonly manager: I18nManager;
  readonly locale: Readonly<Ref<string>>;
  readonly revision: Readonly<Ref<number>>;
  t(key: string, params?: Params): string;
  /** Plural form chosen by `count` (Russian one/few/many, English one/other). */
  tp(key: string, count: number, params?: Params): string;
  /** Number in the current locale (`1 234,5` in Russian). */
  n(value: number, options?: Intl.NumberFormatOptions): string;
  /** Date and time in the current locale. */
  d(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  /** "5 minutes ago" style relative time. */
  rt(value: number, unit: Intl.RelativeTimeFormatUnit): string;
  setLocale(locale: string): void;
  registerMessages(locale: string, messages: MessageDictionary): void;
  has(key: string): boolean;
}

export const I18N_KEY: InjectionKey<DelveI18n> = Symbol('delve-i18n');

export const SUPPORTED_LOCALES = ['ru', 'en'] as const;
export type UiLocale = (typeof SUPPORTED_LOCALES)[number];

export function createDelveI18n(
  options: { manager?: I18nManager; locale?: string } = {},
): DelveI18n {
  const manager = options.manager ?? defaultI18n;
  manager.registerMessages('ru', uiMessagesRu);
  manager.registerMessages('en', uiMessagesEn);
  if (options.locale) manager.setLocale(options.locale);

  const locale = ref<string>(manager.locale);
  const revision = ref(0);
  const numberFormats = new Map<string, Intl.NumberFormat>();
  const dateFormats = new Map<string, Intl.DateTimeFormat>();
  const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

  const cached = <T>(cache: Map<string, T>, key: string, make: () => T): T => {
    let fmt = cache.get(key);
    if (!fmt) {
      fmt = make();
      cache.set(key, fmt);
    }
    return fmt;
  };

  const track = (): string => {
    void revision.value;
    return locale.value;
  };

  return {
    manager,
    locale,
    revision,
    t(key, params) {
      track();
      return manager.t(key, params);
    },
    tp(key, count, params) {
      track();
      return manager.tp(key, count, params);
    },
    n(value, opts) {
      const loc = track();
      const key = `${loc}|${JSON.stringify(opts ?? {})}`;
      return cached(numberFormats, key, () => new Intl.NumberFormat(loc, opts)).format(value);
    },
    d(value, opts) {
      const loc = track();
      const key = `${loc}|${JSON.stringify(opts ?? {})}`;
      return cached(dateFormats, key, () => new Intl.DateTimeFormat(loc, opts)).format(value);
    },
    rt(value, unit) {
      const loc = track();
      return cached(
        relativeFormats,
        loc,
        () => new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }),
      ).format(value, unit);
    },
    setLocale(next) {
      manager.setLocale(next);
      locale.value = next;
      if (typeof document !== 'undefined') document.documentElement.lang = next;
    },
    registerMessages(loc, messages) {
      manager.registerMessages(loc, messages);
      revision.value++;
    },
    has(key) {
      track();
      return manager.has(key);
    },
  };
}

let fallback: DelveI18n | null = null;

/** The app's i18n; components rendered outside an app with the plugin (tests) get a shared default. */
export function useI18n(): DelveI18n {
  const injected = inject(I18N_KEY, null);
  if (injected) return injected;
  fallback ??= createDelveI18n();
  return fallback;
}

export function installI18n(app: App, i18n: DelveI18n): void {
  app.provide(I18N_KEY, i18n);
  app.config.globalProperties.$t = i18n.t;
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $t: DelveI18n['t'];
  }
}
