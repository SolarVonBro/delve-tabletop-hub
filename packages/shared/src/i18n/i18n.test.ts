import { describe, expect, it } from 'vitest';
import { I18nManager, selectPluralCategory } from './index.js';

describe('I18nManager (RU default, EN fallback, pluralization, interpolation)', () => {
  it('defaults to Russian and switches cleanly to English with fallback', () => {
    const i18n = new I18nManager();
    expect(i18n.locale).toBe('ru');
    expect(i18n.t('roles.gm')).toBe('Мастер');
    expect(i18n.t('performance.eco')).toBe('Слабый ПК (Эко)');

    i18n.setLocale('en');
    expect(i18n.t('roles.gm')).toBe('Game Master');
    expect(i18n.t('performance.eco')).toBe('Low-Spec PC (Eco)');

    // Fallback when key only exists in EN
    i18n.registerMessages('en', { customPlugin: { onlyEn: 'English Only' } });
    i18n.setLocale('ru');
    expect(i18n.t('customPlugin.onlyEn')).toBe('English Only');

    // Missing key returns key itself
    expect(i18n.t('non.existent.key')).toBe('non.existent.key');
  });

  it('handles full Russian and English pluralization rules accurately', () => {
    const i18n = new I18nManager('ru');
    expect(i18n.tp('dice.diceCount', 0)).toBe('0 костей');
    expect(i18n.tp('dice.diceCount', 1)).toBe('1 кость');
    expect(i18n.tp('dice.diceCount', 2)).toBe('2 кости');
    expect(i18n.tp('dice.diceCount', 4)).toBe('4 кости');
    expect(i18n.tp('dice.diceCount', 5)).toBe('5 костей');
    expect(i18n.tp('dice.diceCount', 11)).toBe('11 костей');
    expect(i18n.tp('dice.diceCount', 14)).toBe('14 костей');
    expect(i18n.tp('dice.diceCount', 21)).toBe('21 кость');
    expect(i18n.tp('dice.diceCount', 22)).toBe('22 кости');
    expect(i18n.tp('dice.diceCount', 25)).toBe('25 костей');
    expect(i18n.tp('dice.diceCount', 101)).toBe('101 кость');
    expect(i18n.tp('dice.diceCount', 112)).toBe('112 костей');
    expect(selectPluralCategory('ru', 1.5)).toBe('other');

    expect(i18n.tp('dice.diceCount', 1, {}, 'en')).toBe('1 die');
    expect(i18n.tp('dice.diceCount', 0, {}, 'en')).toBe('0 dice');
    expect(i18n.tp('dice.diceCount', 3, {}, 'en')).toBe('3 dice');
  });

  it('interpolates parameters and merges plugin message bundles without clobbering', () => {
    const i18n = new I18nManager('ru');
    expect(i18n.t('dice.rolledSummary', { author: 'Валерос', formula: '1d20+9', total: 27 })).toBe(
      'Валерос бросает 1d20+9: 27',
    );

    i18n.registerMessages('ru', {
      pf2e: {
        degrees: {
          criticalSuccess: 'Критический успех',
        },
      },
    });
    expect(i18n.has('pf2e.degrees.criticalSuccess')).toBe(true);
    expect(i18n.t('pf2e.degrees.criticalSuccess')).toBe('Критический успех');
    // Core messages remain intact
    expect(i18n.t('roles.player')).toBe('Игрок');
  });
});
