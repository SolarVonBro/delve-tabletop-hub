// @vitest-environment happy-dom
import { I18nManager, type MessageDictionary } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { effect } from 'vue';
import { createDelveI18n } from './i18n';
import { uiMessagesEn, uiMessagesRu } from './messages';

function keys(dict: MessageDictionary, prefix = ''): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(dict)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string' || (typeof v === 'object' && 'other' in v)) out.push(path);
    else out.push(...keys(v as MessageDictionary, path));
  }
  return out.sort();
}

describe('ui i18n', () => {
  it('has the same keys in Russian and English', () => {
    expect(keys(uiMessagesRu)).toEqual(keys(uiMessagesEn));
  });

  it('formats Russian plurals and numbers', () => {
    const i18n = createDelveI18n({ manager: new I18nManager('ru', 'en') });
    expect(i18n.tp('ui.list.more', 21)).toContain('21');
    expect(i18n.n(1234.5)).toBe('1\u00a0234,5');
    i18n.setLocale('en');
    expect(i18n.n(1234.5)).toBe('1,234.5');
    expect(document.documentElement.lang).toBe('en');
  });

  it('is reactive to locale switches and late dictionaries', () => {
    const i18n = createDelveI18n({ manager: new I18nManager('ru', 'en') });
    const seen: string[] = [];
    effect(() => {
      seen.push(i18n.t('demo.hello'));
    });
    i18n.registerMessages('ru', { demo: { hello: 'Привет' } });
    i18n.registerMessages('en', { demo: { hello: 'Hello' } });
    i18n.setLocale('en');
    expect(seen).toEqual(['demo.hello', 'Привет', 'Привет', 'Hello']);
  });
});
