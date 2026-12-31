import { Container, Graphics } from 'pixi.js';
import type { WallDocument } from '@delve/shared';
import { clamp, type Point } from '../math/index.js';
import type { DoorController } from './doorController.js';
import { getWallMidpoint } from './presets.js';

function getWallColor(wall: WallDocument): number {
  if (wall.door === 'secret') return 0xd96b9e;
  if (wall.door === 'door') return wall.ds === 'locked' ? 0xd96b6b : 0xe09b52;
  if (wall.sight === 'proximity' || wall.light === 'proximity') return 0xf0b860;
  if (wall.sight === 'limited' || wall.light === 'limited') return 0x79b882;
  if (wall.sight === 'none' && wall.move !== 'none') return 0x5cc8ff; // invisible wall
  if (wall.move === 'none' && wall.sight !== 'none') return 0xb18aff; // ethereal wall
  return 0xc9b07a; // normal wall
}

/** Same documents in the same order (wall documents are replaced, never edited, when they change). */
function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export interface WallPreviewState {
  points: Point[];
  cursor: Point | null;
  welded: boolean;
}

/**
 * PixiJS v8 Wall & Door Renderer:
 * - GM wall segments, elevation indicators, one-way arrows, vertex nodes, drawing preview -> `walls` layer
 * - Interactive door controls -> `doorControlsView` (visible to players for non-secret doors!)
 */
export class WallLayerRenderer {
  public readonly wallsView: Container;
  public readonly doorControlsView: Container;

  private readonly wallGraphics: Graphics;
  private readonly previewGraphics: Graphics;
  private readonly doorGraphics: Graphics;
  /** Inputs of the last redraw: the geometry is rebuilt only when one of them changes. */
  private lastWalls: readonly WallDocument[] = [];
  private lastKey = '';
  private lastAnimating = false;
  private lastHadPreview = false;

  constructor() {
    this.wallsView = new Container();
    this.wallsView.label = 'delve-walls-gm';
    this.wallGraphics = new Graphics();
    this.previewGraphics = new Graphics();
    this.wallsView.addChild(this.wallGraphics, this.previewGraphics);

    this.doorControlsView = new Container();
    this.doorControlsView.label = 'delve-door-controls';
    this.doorGraphics = new Graphics();
    this.doorControlsView.addChild(this.doorGraphics);
  }

  render(
    walls: readonly WallDocument[],
    doorController: DoorController,
    options: {
      isGm: boolean;
      showWallEditor: boolean;
      showDoorControls?: boolean;
      selectedIds?: ReadonlySet<string>;
      zoomIndependentScale: number;
      preview?: WallPreviewState | null;
    },
  ): void {
    // Line widths follow the zoom in quarter-octave steps (±9%, invisible): panning and nearly all zoom
    // frames reuse the built geometry. Re-tessellating 500 walls every frame cost ~10 ms of main thread
    // per frame on a weak laptop (Phase 14 load test).
    const scale = 2 ** (Math.round(Math.log2(clamp(options.zoomIndependentScale, 0.5, 3)) * 4) / 4);
    const animating = doorController.hasActiveAnimations;
    const showDoors = options.showDoorControls !== false;
    const key = `${options.isGm ? 1 : 0}${options.showWallEditor ? 1 : 0}${showDoors ? 1 : 0}${[...(options.selectedIds ?? [])].join()}|${scale}`;
    const hasPreview = Boolean(options.preview && options.preview.points.length > 0);
    if (
      !animating &&
      !this.lastAnimating &&
      !hasPreview &&
      !this.lastHadPreview &&
      key === this.lastKey &&
      sameItems(walls, this.lastWalls)
    ) {
      return;
    }
    this.lastAnimating = animating;
    this.lastHadPreview = hasPreview;
    this.lastKey = key;
    this.lastWalls = walls.slice();
    const lineW = 3 * scale;
    const nodeR = 4.5 * scale;

    this.wallGraphics.clear();
    this.doorGraphics.clear();
    this.previewGraphics.clear();

    // 1. GM wall lines, one-way arrows, animated door leaves, and vertex nodes
    if (options.isGm && options.showWallEditor) {
      for (const wall of walls) {
        const selected = options.selectedIds?.has(wall.id) ?? false;
        const color = selected ? 0xffffff : getWallColor(wall);
        const [x1, y1, x2, y2] =
          wall.door !== 'none' ? doorController.getAnimatedDoorSegment(wall) : wall.c;

        this.wallGraphics.moveTo(x1, y1).lineTo(x2, y2);
        this.wallGraphics.stroke({
          color,
          width: (wall.door !== 'none' ? lineW * 1.25 : lineW) * (selected ? 1.55 : 1),
          alpha: wall.door !== 'none' && wall.ds === 'open' ? 0.55 : 0.96,
        });

        // One-way direction indicator arrow perpendicular to wall midpoint
        if (wall.dir !== 'both') {
          const mid = getWallMidpoint(wall);
          const dx = wall.c[2] - wall.c[0];
          const dy = wall.c[3] - wall.c[1];
          const len = Math.hypot(dx, dy);
          if (len > 4) {
            // Normal pointing toward the blocking side
            const sign = wall.dir === 'left' ? 1 : -1;
            const nx = (-dy / len) * sign;
            const ny = (dx / len) * sign;
            const tipX = mid.x + nx * 14 * scale;
            const tipY = mid.y + ny * 14 * scale;
            this.wallGraphics.moveTo(mid.x, mid.y).lineTo(tipX, tipY);
            this.wallGraphics.stroke({ color, width: 2 * scale, alpha: 0.9 });
          }
        }

        // Endpoint handles
        this.wallGraphics.circle(wall.c[0], wall.c[1], nodeR);
        this.wallGraphics.circle(wall.c[2], wall.c[3], nodeR);
        this.wallGraphics.fill({ color: 0x1c1c1e, alpha: 0.9 });
        this.wallGraphics.stroke({ color, width: 1.5 * scale, alpha: 0.95 });
      }
    }

    // 2. Clickable door control icons (visible on tokens & walls layers; secret doors only for GM or once open)
    if (showDoors) {
      const doorBtnR = 13 * scale;
      for (const wall of walls) {
        if (wall.door === 'none') continue;
        if (wall.door === 'secret' && wall.ds !== 'open' && !options.isGm) continue;

        const mid = getWallMidpoint(wall);
        const isOpen = wall.ds === 'open';
        const isLocked = wall.ds === 'locked';
        const badgeColor =
          wall.door === 'secret' ? 0xd96b9e : isLocked ? 0xd96b6b : isOpen ? 0x79b882 : 0xc9b07a;

        this.doorGraphics.roundRect(
          mid.x - doorBtnR,
          mid.y - doorBtnR,
          doorBtnR * 2,
          doorBtnR * 2,
          5 * scale,
        );
        this.doorGraphics.fill({ color: 0x1c1c1e, alpha: 0.92 });
        this.doorGraphics.stroke({ color: badgeColor, width: 2 * scale, alpha: 0.95 });

        // Inner glyph: open gap vs closed bar vs lock dot
        if (isOpen) {
          this.doorGraphics
            .moveTo(mid.x - doorBtnR * 0.45, mid.y - doorBtnR * 0.45)
            .lineTo(mid.x + doorBtnR * 0.45, mid.y + doorBtnR * 0.45);
          this.doorGraphics.stroke({ color: badgeColor, width: 2 * scale, alpha: 0.95 });
        } else if (isLocked) {
          this.doorGraphics.circle(mid.x, mid.y, doorBtnR * 0.35);
          this.doorGraphics.fill({ color: badgeColor, alpha: 0.95 });
        } else {
          this.doorGraphics
            .moveTo(mid.x - doorBtnR * 0.45, mid.y)
            .lineTo(mid.x + doorBtnR * 0.45, mid.y);
          this.doorGraphics.stroke({ color: badgeColor, width: 2.2 * scale, alpha: 0.95 });
        }
      }
    }

    // 3. Live wall-drawing preview with magnetic weld ring
    if (options.preview && options.preview.points.length > 0) {
      const pts = options.preview.points;
      this.previewGraphics.moveTo(pts[0]!.x, pts[0]!.y);
      for (let i = 1; i < pts.length; i++) {
        this.previewGraphics.lineTo(pts[i]!.x, pts[i]!.y);
      }
      if (options.preview.cursor) {
        this.previewGraphics.lineTo(options.preview.cursor.x, options.preview.cursor.y);
      }
      this.previewGraphics.stroke({ color: 0x79b882, width: lineW, alpha: 0.9 });

      if (options.preview.cursor) {
        this.previewGraphics.circle(
          options.preview.cursor.x,
          options.preview.cursor.y,
          options.preview.welded ? 9 * scale : 5 * scale,
        );
        this.previewGraphics.stroke({
          color: options.preview.welded ? 0x5cc8ff : 0x79b882,
          width: 2 * scale,
          alpha: 0.95,
        });
      }
    }
  }

  /**
   * Returns the door WallDocument whose interactive control icon contains `worldPoint`.
   */
  hitTestDoor(
    walls: readonly WallDocument[],
    worldPoint: Point,
    isGm: boolean,
    zoomIndependentScale: number,
  ): WallDocument | null {
    const hitRadius = 16 * clamp(zoomIndependentScale, 0.5, 3);
    for (const wall of walls) {
      if (wall.door === 'none') continue;
      if (wall.door === 'secret' && wall.ds !== 'open' && !isGm) continue;
      const mid = getWallMidpoint(wall);
      if (Math.hypot(worldPoint.x - mid.x, worldPoint.y - mid.y) <= hitRadius) {
        return wall;
      }
    }
    return null;
  }

  /**
   * Finds an existing wall vertex near `worldPoint` for shared-vertex dragging.
   */
  hitTestVertex(
    walls: readonly WallDocument[],
    worldPoint: Point,
    zoomIndependentScale: number,
  ): Point | null {
    const hitRadius = 12 * clamp(zoomIndependentScale, 0.5, 3);
    for (const wall of walls) {
      if (Math.hypot(worldPoint.x - wall.c[0], worldPoint.y - wall.c[1]) <= hitRadius) {
        return { x: wall.c[0], y: wall.c[1] };
      }
      if (Math.hypot(worldPoint.x - wall.c[2], worldPoint.y - wall.c[3]) <= hitRadius) {
        return { x: wall.c[2], y: wall.c[3] };
      }
    }
    return null;
  }

  /**
   * Returns the closest wall segment within click tolerance of `worldPoint`.
   */
  hitTestWall(
    walls: readonly WallDocument[],
    worldPoint: Point,
    zoomIndependentScale: number,
  ): WallDocument | null {
    const threshold = 10 * clamp(zoomIndependentScale, 0.5, 3);
    let best: WallDocument | null = null;
    let bestDist = threshold;
    for (const wall of walls) {
      const [x1, y1, x2, y2] = wall.c;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      const t =
        lenSq < 1e-6
          ? 0
          : clamp(((worldPoint.x - x1) * dx + (worldPoint.y - y1) * dy) / lenSq, 0, 1);
      const d = Math.hypot(worldPoint.x - (x1 + dx * t), worldPoint.y - (y1 + dy * t));
      if (d <= bestDist) {
        bestDist = d;
        best = wall;
      }
    }
    return best;
  }

  destroy(): void {
    this.wallsView.destroy({ children: true });
    this.doorControlsView.destroy({ children: true });
  }
}
