import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[m[1]!] = m[2]!.trim();
  return vars;
}

function luminance(hex: string): number {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const THEMES = {
  dark: block("[data-theme='dark']"),
  light: block("[data-theme='light']"),
};
const TEXT = [
  'dui-text',
  'dui-text-secondary',
  'dui-text-muted',
  'dui-accent',
  'dui-success',
  'dui-warning',
  'dui-danger',
  'dui-info',
];
const SURFACES = ['dui-bg', 'dui-panel', 'dui-raised', 'dui-overlay', 'dui-sunken'];

describe('design tokens', () => {
  it('uses the Delve palette in the dark theme', () => {
    expect(THEMES.dark['dui-bg']).toBe('#1c1c1e');
    expect(THEMES.dark['dui-panel']).toBe('#242427');
    expect(THEMES.dark['dui-accent']).toBe('#c9b07a');
    expect(THEMES.dark['dui-text']).toBe('#e6e4e0');
  });

  for (const [name, vars] of Object.entries(THEMES)) {
    it(`${name}: every text colour reaches WCAG AA (4.5:1) on every surface`, () => {
      const failures: string[] = [];
      for (const text of TEXT) {
        for (const surface of SURFACES) {
          const ratio = contrast(vars[text]!, vars[surface]!);
          if (ratio < 4.5) failures.push(`${text} on ${surface}: ${ratio.toFixed(2)}`);
        }
      }
      expect(failures).toEqual([]);
    });

    it(`${name}: text on brass and on danger buttons is readable`, () => {
      expect(contrast(vars['dui-on-accent']!, vars['dui-accent']!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(vars['dui-on-danger']!, vars['dui-danger']!)).toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}: defines the same set of colour tokens as the other theme`, () => {
      expect(Object.keys(vars).sort()).toEqual(Object.keys(THEMES.dark).sort());
    });
  }
});
