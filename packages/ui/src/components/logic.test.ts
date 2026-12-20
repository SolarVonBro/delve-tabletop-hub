import { describe, expect, it } from 'vitest';
import { computePosition } from '../overlay/position';
import { toggleOpen } from './accordion';
import { normalizeHex } from './color';
import { clampNumber, parseNumberInput, stepNumber } from './numberField';
import { filterOptions, moveActive, typeahead, type SelectOption } from './options';

describe('number field', () => {
  it('parses Russian and typographic input', () => {
    expect(parseNumberInput('1,5')).toBe(1.5);
    expect(parseNumberInput(' 1 000 ')).toBe(1000);
    expect(parseNumberInput('\u22123')).toBe(-3);
    expect(parseNumberInput('.5')).toBe(0.5);
    expect(parseNumberInput('')).toBeNull();
    expect(parseNumberInput('-')).toBeNull();
    expect(parseNumberInput('12abc')).toBeNull();
    expect(parseNumberInput('1e5')).toBeNull();
  });

  it('clamps and removes float noise', () => {
    expect(clampNumber(0.1 + 0.2, { step: 0.1 })).toBe(0.3);
    expect(clampNumber(50, { min: 0, max: 20 })).toBe(20);
    expect(clampNumber(-5, { min: 0 })).toBe(0);
  });

  it('steps with Shift multiplier and starts empty fields sensibly', () => {
    expect(stepNumber(5, 1, { step: 5 })).toBe(10);
    expect(stepNumber(5, -1, { step: 5 }, 10)).toBe(-45);
    expect(stepNumber(null, 1, {})).toBe(1);
    expect(stepNumber(null, 1, { min: 3 })).toBe(3);
    expect(stepNumber(19, 1, { max: 20 }, 10)).toBe(20);
  });
});

describe('colour', () => {
  it('normalizes hex colours', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
    expect(normalizeHex('c9b07a')).toBe('#c9b07a');
    expect(normalizeHex('red')).toBeNull();
    expect(normalizeHex('#12345')).toBeNull();
  });
});

const OPTS: SelectOption[] = [
  { value: 'fire', label: 'Огненный шар' },
  { value: 'heal', label: 'Исцеление', disabled: true },
  { value: 'shield', label: 'Щит' },
  { value: 'sfire', label: 'Стена огня' },
  { value: 'yolka', label: 'Ёлка' },
];

describe('options', () => {
  it('filters by all words, prefix matches first, ё-insensitive', () => {
    expect(filterOptions(OPTS, 'ог').map((o) => o.value)).toEqual(['fire', 'sfire']);
    expect(filterOptions(OPTS, 'стена ог').map((o) => o.value)).toEqual(['sfire']);
    expect(filterOptions(OPTS, 'елка').map((o) => o.value)).toEqual(['yolka']);
    expect(filterOptions(OPTS, '')).toHaveLength(5);
  });

  it('moves the active option past disabled ones with wrap-around', () => {
    expect(moveActive(OPTS, 0, 1)).toBe(2);
    expect(moveActive(OPTS, 0, -1)).toBe(4);
    expect(moveActive([{ value: 'x', label: 'x', disabled: true }], -1, 1)).toBe(-1);
  });

  it('typeahead finds the next match by prefix', () => {
    expect(typeahead(OPTS, 'щ', -1)).toBe(2);
    expect(typeahead(OPTS, 'и', -1)).toBe(-1);
  });
});

describe('accordion', () => {
  it('toggles items, exclusive keeps one open', () => {
    expect(toggleOpen(['a'], 'b', false)).toEqual(['a', 'b']);
    expect(toggleOpen(['a'], 'b', true)).toEqual(['b']);
    expect(toggleOpen(['a', 'b'], 'a', false)).toEqual(['b']);
  });
});

describe('computePosition', () => {
  const vp = { x: 0, y: 0, width: 1000, height: 800 };
  it('places on the preferred side and aligns', () => {
    expect(
      computePosition(
        { x: 100, y: 400, width: 80, height: 30 },
        { width: 200, height: 100 },
        'bottom-start',
        vp,
        6,
      ),
    ).toEqual({
      x: 100,
      y: 436,
      side: 'bottom',
    });
  });

  it('flips when there is no room and shifts inside the viewport', () => {
    const p = computePosition(
      { x: 950, y: 760, width: 40, height: 30 },
      { width: 200, height: 100 },
      'bottom-start',
      vp,
      6,
      8,
    );
    expect(p.side).toBe('top');
    expect(p.y).toBe(760 - 100 - 6);
    expect(p.x).toBe(1000 - 8 - 200);
  });
});
