/** Parses what a person types into a number field: "1,5", "1 000", "+2", "−3" (typographic minus). */
export function parseNumberInput(text: string): number | null {
  const cleaned = text
    .trim()
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(/\u2212/g, '-')
    .replace(',', '.')
    .replace(/^\+/, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export interface NumberConstraints {
  min?: number;
  max?: number;
  step?: number;
}

function decimals(n: number): number {
  const s = String(n);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/** Clamps into [min, max] and removes float noise (0.1 + 0.2) at the step's precision. */
export function clampNumber(value: number, c: NumberConstraints = {}): number {
  let v = value;
  if (c.min !== undefined) v = Math.max(c.min, v);
  if (c.max !== undefined) v = Math.min(c.max, v);
  const precision = Math.max(decimals(c.step ?? 1), decimals(c.min ?? 0));
  return Number(v.toFixed(Math.min(precision, 10)));
}

/** One press of +/- (or ArrowUp/Down): `multiplier` 10 with Shift. An empty field starts at min or 0. */
export function stepNumber(
  value: number | null,
  direction: 1 | -1,
  c: NumberConstraints = {},
  multiplier = 1,
): number {
  const step = c.step ?? 1;
  const base = value ?? (c.min !== undefined && c.min > 0 ? c.min - step * direction : 0);
  return clampNumber(base + step * multiplier * direction, c);
}
