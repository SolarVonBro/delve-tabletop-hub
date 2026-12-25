import { describe, expect, it } from 'vitest';
import { condenseSenses, languageLabel, languageSlug, senseLabel } from './index.js';

describe('Names of languages and senses', () => {
  it('knows a language by its slug and by its name in either tongue', () => {
    expect(languageSlug('Common')).toBe('common');
    expect(languageSlug(languageLabel('elven', 'ru'))).toBe('elven');
    expect(languageLabel('elven', 'en')).toBe('Elven');
    // What the player made up stays as it was written
    expect(languageSlug(' River cant ')).toBe('River cant');
    expect(languageLabel('River cant', 'ru')).toBe('River cant');
  });

  it('names senses and leaves out the weaker of two alike', () => {
    expect(senseLabel({ type: 'scent', acuity: 'imprecise', range: 30 }, 'en')).toContain('30');
    expect(senseLabel({ type: 'darkvision' }, 'ru')).toMatch(/[а-я]/i);
    const seen = condenseSenses([{ type: 'low-light-vision' }, { type: 'darkvision' }]);
    expect(seen.map((sense) => sense.type)).toEqual(['darkvision']);
  });
});
