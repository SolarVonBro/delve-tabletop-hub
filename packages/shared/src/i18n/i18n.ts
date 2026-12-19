import { FORBIDDEN_KEYS, isPlainObject } from '../schema/index.js';
import { enMessages } from './locales/en.js';
import {
  ruMessages,
  type MessageDictionary,
  type MessageValue,
  type PluralMessage,
} from './locales/ru.js';

export type SupportedLocale = 'ru' | 'en' | (string & {});

export type PluralCategory = 'one' | 'few' | 'many' | 'other';

function isPluralMessage(value: MessageValue): value is PluralMessage {
  if (!isPlainObject(value)) return false;
  return (
    typeof (value as Record<string, unknown>).other === 'string' &&
    Object.keys(value).every((k) => k === 'one' || k === 'few' || k === 'many' || k === 'other')
  );
}

export function selectPluralCategory(locale: string, count: number): PluralCategory {
  const base = locale.split('-')[0]!.toLowerCase();
  const abs = Math.abs(count);

  if (base === 'ru' || base === 'uk' || base === 'be') {
    if (!Number.isInteger(abs)) return 'other';
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    if (mod10 === 1 && mod100 !== 11) return 'one';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
    return 'many';
  }

  if (base === 'en') {
    return abs === 1 ? 'one' : 'other';
  }

  if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
    const cat = new Intl.PluralRules(locale).select(count);
    if (cat === 'one' || cat === 'few' || cat === 'many' || cat === 'other') {
      return cat;
    }
  }
  return abs === 1 ? 'one' : 'other';
}

function mergeDictionaries(
  target: MessageDictionary,
  source: MessageDictionary,
): MessageDictionary {
  const result: MessageDictionary = { ...target };
  for (const [key, val] of Object.entries(source)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const existing = result[key];
    if (
      isPlainObject(existing) &&
      !isPluralMessage(existing) &&
      isPlainObject(val) &&
      !isPluralMessage(val)
    ) {
      result[key] = mergeDictionaries(existing as MessageDictionary, val as MessageDictionary);
    } else {
      result[key] = val;
    }
  }
  return result;
}

function lookupPath(dict: MessageDictionary | undefined, key: string): MessageValue | undefined {
  if (!dict) return undefined;
  const parts = key.split('.');
  let current: MessageValue = dict;
  for (const part of parts) {
    if (FORBIDDEN_KEYS.has(part)) return undefined;
    if (!isPlainObject(current) || isPluralMessage(current)) {
      return undefined;
    }
    const next: MessageValue | undefined = (current as MessageDictionary)[part];
    if (next === undefined) return undefined;
    current = next;
  }
  return current;
}

function interpolate(template: string, params?: Record<string, string | number | boolean>): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      return String(params[name]);
    }
    return match;
  });
}

export class I18nManager {
  private currentLocale: SupportedLocale;
  private readonly fallbackLocale: SupportedLocale;
  private readonly bundles = new Map<string, MessageDictionary>();

  constructor(defaultLocale: SupportedLocale = 'ru', fallbackLocale: SupportedLocale = 'en') {
    this.currentLocale = defaultLocale;
    this.fallbackLocale = fallbackLocale;
    this.bundles.set('ru', ruMessages);
    this.bundles.set('en', enMessages);
  }

  get locale(): SupportedLocale {
    return this.currentLocale;
  }

  setLocale(locale: SupportedLocale): void {
    this.currentLocale = locale;
  }

  registerMessages(locale: SupportedLocale, messages: MessageDictionary): void {
    const existing = this.bundles.get(locale) ?? {};
    this.bundles.set(locale, mergeDictionaries(existing, messages));
  }

  has(key: string, locale: SupportedLocale = this.currentLocale): boolean {
    const val = lookupPath(this.bundles.get(locale), key);
    return typeof val === 'string' || (val !== undefined && isPluralMessage(val));
  }

  t(
    key: string,
    params?: Record<string, string | number | boolean>,
    locale: SupportedLocale = this.currentLocale,
  ): string {
    const resolved =
      this.resolveEntry(locale, key) ??
      (locale !== this.fallbackLocale ? this.resolveEntry(this.fallbackLocale, key) : undefined);

    if (!resolved) {
      return key;
    }

    if (typeof resolved.value === 'string') {
      return interpolate(resolved.value, params);
    }

    if (isPluralMessage(resolved.value)) {
      const count = typeof params?.count === 'number' ? params.count : Number(params?.count ?? 0);
      const category = selectPluralCategory(resolved.locale, Number.isFinite(count) ? count : 0);
      const template = resolved.value[category] ?? resolved.value.other;
      return interpolate(template, params);
    }

    return key;
  }

  /**
   * Shorthand for pluralized translation with explicit count.
   */
  tp(
    key: string,
    count: number,
    params: Record<string, string | number | boolean> = {},
    locale: SupportedLocale = this.currentLocale,
  ): string {
    return this.t(key, { ...params, count }, locale);
  }

  private resolveEntry(
    locale: string,
    key: string,
  ): { locale: string; value: string | PluralMessage } | undefined {
    const val = lookupPath(this.bundles.get(locale), key);
    if (typeof val === 'string' || (val !== undefined && isPluralMessage(val))) {
      return { locale, value: val };
    }
    const base = locale.split('-')[0];
    if (base && base !== locale) {
      const baseVal = lookupPath(this.bundles.get(base), key);
      if (typeof baseVal === 'string' || (baseVal !== undefined && isPluralMessage(baseVal))) {
        return { locale: base, value: baseVal };
      }
    }
    return undefined;
  }
}

export const defaultI18n = new I18nManager('ru', 'en');
