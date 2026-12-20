export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'start' | 'center' | 'end';
export type Placement = Side | `${Side}-${Exclude<Align, 'center'>}`;

export interface PositionResult {
  x: number;
  y: number;
  side: Side;
}

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

export function parsePlacement(p: Placement): { side: Side; align: Align } {
  const [side, align] = p.split('-') as [Side, Align | undefined];
  return { side, align: align ?? 'center' };
}

function place(
  anchor: Rect,
  size: { width: number; height: number },
  side: Side,
  align: Align,
  gap: number,
) {
  let x: number;
  let y: number;
  if (side === 'top' || side === 'bottom') {
    y = side === 'top' ? anchor.y - size.height - gap : anchor.y + anchor.height + gap;
    x =
      align === 'start'
        ? anchor.x
        : align === 'end'
          ? anchor.x + anchor.width - size.width
          : anchor.x + (anchor.width - size.width) / 2;
  } else {
    x = side === 'left' ? anchor.x - size.width - gap : anchor.x + anchor.width + gap;
    y =
      align === 'start'
        ? anchor.y
        : align === 'end'
          ? anchor.y + anchor.height - size.height
          : anchor.y + (anchor.height - size.height) / 2;
  }
  return { x, y };
}

function room(anchor: Rect, viewport: Rect, side: Side): number {
  switch (side) {
    case 'top':
      return anchor.y - viewport.y;
    case 'bottom':
      return viewport.y + viewport.height - (anchor.y + anchor.height);
    case 'left':
      return anchor.x - viewport.x;
    case 'right':
      return viewport.x + viewport.width - (anchor.x + anchor.width);
  }
}

/**
 * Places a floating element (tooltip, menu, popover) next to an anchor: flips to the opposite side when
 * the preferred one has no room and the other has more, then shifts along the edge to stay inside the
 * viewport with `padding` px of air.
 */
export function computePosition(
  anchor: Rect,
  size: { width: number; height: number },
  placement: Placement,
  viewport: Rect,
  gap = 6,
  padding = 8,
): PositionResult {
  const { side: preferred, align } = parsePlacement(placement);
  const needed =
    (preferred === 'top' || preferred === 'bottom' ? size.height : size.width) + gap + padding;
  let side = preferred;
  if (room(anchor, viewport, preferred) < needed) {
    const opposite = OPPOSITE[preferred];
    if (room(anchor, viewport, opposite) > room(anchor, viewport, preferred)) side = opposite;
  }
  let { x, y } = place(anchor, size, side, align, gap);
  const minX = viewport.x + padding;
  const maxX = viewport.x + viewport.width - padding - size.width;
  const minY = viewport.y + padding;
  const maxY = viewport.y + viewport.height - padding - size.height;
  x = Math.round(Math.max(minX, Math.min(x, Math.max(minX, maxX))));
  y = Math.round(Math.max(minY, Math.min(y, Math.max(minY, maxY))));
  return { x, y, side };
}

export function viewportRect(): Rect {
  if (typeof window === 'undefined') return { x: 0, y: 0, width: 1280, height: 720 };
  return { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
}

export function toRect(
  r: DOMRect | { left: number; top: number; width: number; height: number },
): Rect {
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}
