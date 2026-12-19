export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function clamp(value: number, min: number, max: number): number {
  if (min > max) return (min + max) * 0.5;
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function normalizeRect(a: Point, b: Point): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

export function rectIntersects(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  );
}

export function pointInRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

export function boundsIntersectsRect(bounds: Bounds, rect: Rect): boolean {
  return (
    rect.x <= bounds.maxX &&
    rect.x + rect.width >= bounds.minX &&
    rect.y <= bounds.maxY &&
    rect.y + rect.height >= bounds.minY
  );
}

export function parseHexColor(hex: string | null | undefined, fallback = 0xc9b07a): number {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    const r = cleaned[0]! + cleaned[0]!;
    const g = cleaned[1]! + cleaned[1]!;
    const b = cleaned[2]! + cleaned[2]!;
    const parsed = Number.parseInt(r + g + b, 16);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  if (cleaned.length === 6 || cleaned.length === 8) {
    const parsed = Number.parseInt(cleaned.slice(0, 6), 16);
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}
