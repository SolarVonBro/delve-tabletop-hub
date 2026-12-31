import { Graphics } from 'pixi.js';
import { clamp, type Point, type Rect } from '../math/index.js';
import { boxCorners, type PlacedBox } from './objectGeometry.js';

export interface SelectionFrame {
  box: PlacedBox;
  selected: boolean;
  /** With the handle that changes the size of the object. */
  resizable: boolean;
}

const HANDLE_RADIUS = 7;
const HANDLE_REACH = 13;

const handleScale = (zoomIndependentScale: number): number => clamp(zoomIndependentScale, 0.5, 3);

/** Whether the pointer is on the handle at the bottom right corner of the box. */
export function onResizeHandle(
  box: PlacedBox,
  point: Point,
  zoomIndependentScale: number,
): boolean {
  const corner = boxCorners(box)[2];
  return (
    Math.hypot(point.x - corner.x, point.y - corner.y) <=
    HANDLE_REACH * handleScale(zoomIndependentScale)
  );
}

/** Frames of the tiles and drawings the person works with, and the frame they select with. */
export class SelectionOverlayRenderer {
  public readonly view = new Graphics();

  constructor() {
    this.view.label = 'delve-object-selection';
  }

  render(
    frames: readonly SelectionFrame[],
    marquee: Rect | null,
    zoomIndependentScale: number,
  ): void {
    const g = this.view;
    const scale = handleScale(zoomIndependentScale);
    g.clear();
    for (const { box, selected, resizable } of frames) {
      const corners = boxCorners(box);
      const outline = corners.flatMap(({ x, y }) => [x, y]);
      g.poly(outline, true).stroke({ color: 0x141416, width: 4 * scale, alpha: 0.7 });
      g.poly(outline, true).stroke({
        color: selected ? 0xc9b07a : 0xe6e4e0,
        width: 2 * scale,
        alpha: selected ? 1 : 0.7,
      });
      if (!resizable) continue;
      const corner = corners[2];
      g.circle(corner.x, corner.y, HANDLE_RADIUS * scale)
        .fill({ color: 0x1c1c1e, alpha: 0.95 })
        .stroke({ color: 0xc9b07a, width: 2 * scale });
    }
    if (marquee && marquee.width + marquee.height > 0) {
      g.rect(marquee.x, marquee.y, marquee.width, marquee.height)
        .fill({ color: 0xc9b07a, alpha: 0.12 })
        .stroke({ color: 0xc9b07a, width: 1.5 * scale, alpha: 0.95 });
    }
  }

  destroy(): void {
    this.view.destroy();
  }
}
