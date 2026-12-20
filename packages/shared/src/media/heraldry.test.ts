import { describe, expect, it } from 'vitest';
import {
  HERALDRY_CHARGES,
  heraldicPortraitDataUrl,
  heraldicPortraitSvg,
  heraldryDesign,
  heraldryInitials,
} from './heraldry.js';

describe('heraldic portraits', () => {
  it('takes initials from the first and last words, in any script', () => {
    expect(heraldryInitials('Мира Вечерняя')).toBe('МВ');
    expect(heraldryInitials('Ronan of Greyford')).toBe('RG');
    expect(heraldryInitials('гоблин')).toBe('Г');
    expect(heraldryInitials('«Речной» головорез')).toBe('РГ');
    expect(heraldryInitials('  ')).toBe('?');
  });

  it('is deterministic per seed and varies between seeds', () => {
    const a = heraldryDesign({ seed: 'actor-1', name: 'Ронан' });
    expect(heraldryDesign({ seed: 'actor-1', name: 'Ронан' })).toEqual(a);
    const designs = new Set(
      Array.from({ length: 40 }, (_, i) =>
        JSON.stringify(heraldryDesign({ seed: `a${i}`, name: 'X' })),
      ),
    );
    expect(designs.size).toBeGreaterThan(20);
    expect(HERALDRY_CHARGES).toContain(a.charge);
    expect(a.field).not.toBe(a.division);
  });

  it('uses the tint as the field colour when given', () => {
    expect(heraldryDesign({ seed: 's', name: 'A', tint: '#123456' }).field).toBe('#123456');
    expect(heraldryDesign({ seed: 's', name: 'A', tint: 'red' }).field).not.toBe('red');
  });

  it('produces safe, self-contained SVG markup', () => {
    const svg = heraldicPortraitSvg({ seed: 'x', name: '<script>&"', size: 64 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('width="64"');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    const url = heraldicPortraitDataUrl({ seed: 'x', name: 'Тали' });
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(url.split(',')[1]!)).toContain('>Т<');
  });
});
