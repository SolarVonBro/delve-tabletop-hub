// @vitest-environment happy-dom
import { I18nManager } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { createDelveI18n } from '../i18n/i18n';
import {
  STORAGE_KEY,
  clampScale,
  createPreferences,
  parsePreferences,
  resolveTheme,
} from './preferences';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('preferences', () => {
  it('parses stored values defensively', () => {
    expect(parsePreferences('{"theme":"light","scale":9,"locale":"de"}')).toMatchObject({
      theme: 'light',
      scale: 1.5,
      locale: 'ru',
    });
    expect(parsePreferences('not json').theme).toBe('dark');
    expect(clampScale(1.13)).toBe(1.15);
    expect(clampScale(Number.NaN)).toBe(1);
    expect(resolveTheme('system', true)).toBe('light');
  });

  it('applies theme, scale, motion and language to the document and saves them', async () => {
    const root = document.createElement('div');
    const storage = memoryStorage({ [STORAGE_KEY]: '{"theme":"light"}' });
    const i18n = createDelveI18n({ manager: new I18nManager('ru', 'en') });
    const prefs = createPreferences({ storage, root, i18n });
    expect(root.getAttribute('data-theme')).toBe('light');
    prefs.state.scale = 1.25;
    prefs.state.theme = 'dark';
    prefs.state.locale = 'en';
    prefs.state.reduceMotion = 'on';
    await nextTick();
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.style.fontSize).toBe('20px');
    expect(root.getAttribute('data-reduce-motion')).toBe('on');
    expect(i18n.locale.value).toBe('en');
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!)).toMatchObject({ scale: 1.25, locale: 'en' });
    prefs.dispose();
  });
});
