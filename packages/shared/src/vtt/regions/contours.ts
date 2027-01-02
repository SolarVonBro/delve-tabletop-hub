import type { ShapePoint } from './shapes.js';

type Segment = readonly [x1: number, y1: number, x2: number, y2: number];

const keyOf = ({ x, y }: ShapePoint): string => `${Math.round(x)},${Math.round(y)}`;

/** Where two segments meet, ends included; `null` for parallel ones. */
function crossing(a: Segment, b: Segment): ShapePoint | null {
  const [dx, dy] = [a[2] - a[0], a[3] - a[1]];
  const [ex, ey] = [b[2] - b[0], b[3] - b[1]];
  const cross = dx * ey - dy * ex;
  if (Math.abs(cross) < 1e-9) return null;
  const t = ((b[0] - a[0]) * ey - (b[1] - a[1]) * ex) / cross;
  const u = ((b[0] - a[0]) * dy - (b[1] - a[1]) * dx) / cross;
  const reach = (length: number): number => 0.5 / Math.max(1, length);
  const isOn = (value: number, length: number): boolean =>
    value >= -reach(length) && value <= 1 + reach(length);
  if (!isOn(t, Math.hypot(dx, dy)) || !isOn(u, Math.hypot(ex, ey))) return null;
  return { x: a[0] + t * dx, y: a[1] + t * dy };
}

/**
 * The closed areas that walls surround, as polygons (`x1, y1, x2, y2, ...`): the smallest ones, so two rooms
 * with a common wall are two polygons. Walls that lead nowhere are left out.
 */
export function wallContours(walls: readonly Segment[]): number[][] {
  const places = new Map<string, ShapePoint>();
  const links = new Map<string, Set<string>>();
  const placeOf = (point: ShapePoint): string => {
    const key = keyOf(point);
    if (!places.has(key)) places.set(key, { x: Math.round(point.x), y: Math.round(point.y) });
    return key;
  };
  const link = (a: string, b: string): void => {
    if (a === b) return;
    links.set(a, (links.get(a) ?? new Set()).add(b));
    links.set(b, (links.get(b) ?? new Set()).add(a));
  };

  for (const wall of walls) {
    const start = { x: wall[0], y: wall[1] };
    const on = [start, { x: wall[2], y: wall[3] }];
    for (const other of walls) {
      const point = other === wall ? null : crossing(wall, other);
      if (point) on.push(point);
    }
    const far = ({ x, y }: ShapePoint): number => Math.hypot(x - start.x, y - start.y);
    const stops = on.sort((a, b) => far(a) - far(b)).map(placeOf);
    for (let i = 1; i < stops.length; i++) link(stops[i - 1]!, stops[i]!);
  }

  const ends = [...links].filter(([, next]) => next.size < 2).map(([key]) => key);
  for (let key = ends.pop(); key; key = ends.pop()) {
    for (const next of links.get(key) ?? []) {
      const rest = links.get(next)!;
      rest.delete(key);
      if (rest.size === 1) ends.push(next);
    }
    links.delete(key);
  }

  const angle = (from: string, to: string): number => {
    const [a, b] = [places.get(from)!, places.get(to)!];
    return Math.atan2(b.y - a.y, b.x - a.x);
  };
  /** The next side of the same area: the first one to the right of where we came from. */
  const turn = (from: string, at: string): string => {
    const back = angle(at, from);
    const right = (to: string): number => (angle(at, to) - back + Math.PI * 4) % (Math.PI * 2);
    return [...links.get(at)!].reduce((best, to) =>
      (right(to) || Math.PI * 2) < (right(best) || Math.PI * 2) ? to : best,
    );
  };

  const contours: number[][] = [];
  const walked = new Set<string>();
  for (const [from, next] of links) {
    for (const to of next) {
      if (walked.has(`${from}>${to}`)) continue;
      const contour: ShapePoint[] = [];
      let [a, b] = [from, to];
      while (!walked.has(`${a}>${b}`)) {
        walked.add(`${a}>${b}`);
        contour.push(places.get(a)!);
        [a, b] = [b, turn(a, b)];
      }
      const area = contour.reduce((sum, point, i) => {
        const after = contour[(i + 1) % contour.length]!;
        return sum + point.x * after.y - after.x * point.y;
      }, 0);
      // The other way round go the outlines of what lies outside
      if (area < -1) contours.push(contour.reverse().flatMap(({ x, y }) => [x, y]));
    }
  }
  return contours;
}
