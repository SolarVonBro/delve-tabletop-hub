export interface VirtualRange {
  /** First rendered index. */
  start: number;
  /** One past the last rendered index. */
  end: number;
  /** Offset of the first rendered row from the top, px. */
  offset: number;
  /** Height of the whole list, px. */
  total: number;
}

/** Rows to render for fixed-height virtualization: the visible ones plus `overscan` on each side. */
export function virtualRange(
  scrollTop: number,
  viewportHeight: number,
  itemHeight: number,
  count: number,
  overscan = 6,
): VirtualRange {
  const h = Math.max(1, itemHeight);
  const total = count * h;
  if (count === 0) return { start: 0, end: 0, offset: 0, total: 0 };
  const top = Math.min(Math.max(0, scrollTop), Math.max(0, total - viewportHeight));
  const first = Math.floor(top / h);
  const last = Math.ceil((top + Math.max(0, viewportHeight)) / h);
  const start = Math.max(0, first - overscan);
  const end = Math.min(count, last + overscan);
  return { start, end, offset: start * h, total };
}

/** scrollTop that brings row `index` into view, or null when it is already visible. */
export function scrollIntoViewTop(
  index: number,
  scrollTop: number,
  viewportHeight: number,
  itemHeight: number,
): number | null {
  const top = index * itemHeight;
  const bottom = top + itemHeight;
  if (top < scrollTop) return top;
  if (bottom > scrollTop + viewportHeight) return bottom - viewportHeight;
  return null;
}
