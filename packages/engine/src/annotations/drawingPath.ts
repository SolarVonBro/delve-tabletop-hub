import type { DrawingDocument } from '@delve/shared';
import type { Point } from '../math/index.js';

/** A piece of a line that ends at `to`: straight, or bent towards one or two control points. */
export interface PathPiece {
  to: Point;
  via: readonly Point[];
}

/** An area has a fill, or its line ends where it began. */
export function isClosedLine({ shape, fillType }: DrawingDocument): boolean {
  const { points } = shape;
  return fillType !== 'none' || (points[0] === points.at(-2) && points[1] === points.at(-1));
}

/**
 * The line through the points, its corners rounded by `smoothing` from 0 (straight) to 1. The control points
 * of a corner lie along the line between its neighbours, each as far as the way to that neighbour is long
 * (R. Spencer's splines, as in Foundry).
 */
export function smoothLine(
  flat: readonly number[],
  smoothing: number,
  closed: boolean,
): { start: Point; pieces: PathPiece[] } | null {
  const points: Point[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const at = { x: flat[i]!, y: flat[i + 1]! };
    const last = points.at(-1);
    if (!last || last.x !== at.x || last.y !== at.y) points.push(at);
  }
  const [start, end] = [points[0], points.at(-1)];
  if (!start || points.length < 2) return null;
  if (closed && points.length > 2 && start.x === end!.x && start.y === end!.y) points.pop();

  const count = points.length;
  const isRound = smoothing > 0 && count > 2;
  /** The control points before and after each corner. */
  const bends = points.map((at, i): { before: Point; after: Point } | null => {
    if (!isRound || (!closed && (i === 0 || i === count - 1))) return null;
    const previous = points[(i - 1 + count) % count]!;
    const next = points[(i + 1) % count]!;
    const back = Math.hypot(at.x - previous.x, at.y - previous.y);
    const ahead = Math.hypot(next.x - at.x, next.y - at.y);
    const share = (smoothing * 0.5) / (back + ahead);
    const along = { x: next.x - previous.x, y: next.y - previous.y };
    return {
      before: { x: at.x - along.x * share * back, y: at.y - along.y * share * back },
      after: { x: at.x + along.x * share * ahead, y: at.y + along.y * share * ahead },
    };
  });

  const pieces: PathPiece[] = [];
  for (let i = 1; i < count + (closed ? 1 : 0); i++) {
    const via = [bends[i - 1]?.after, bends[i % count]?.before].filter((at) => at !== undefined);
    pieces.push({ to: points[i % count]!, via });
  }
  return { start, pieces };
}
