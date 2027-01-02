import { Container, Graphics, GraphicsContext, GraphicsPath } from 'pixi.js';
import type { WallDocument } from '@delve/shared';
import { clamp, type Point } from '../math/index.js';
import { getWallMidpoint } from './presets.js';

type DoorLook = 'closed' | 'open' | 'locked' | 'secret';

const DOOR_COLORS: Readonly<Record<'door' | 'secret', Record<WallDocument['ds'], number>>> = {
  door: { closed: 0x6666ee, open: 0x66cc66, locked: 0xee4444 },
  secret: { closed: 0xa612d4, open: 0x7c1a9b, locked: 0xee4444 },
};

/** Colours of the walls on their layer, as in Foundry. */
export function getWallColor(wall: WallDocument): number {
  if (wall.door !== 'none') return DOOR_COLORS[wall.door][wall.ds];
  if (wall.sight === 'none') return 0x77e7e8; // Invisible
  if (wall.sight === 'limited') return 0x81b90c; // Terrain
  if (wall.sight === 'proximity' || wall.sight === 'distance') return 0xc7d8ff; // Window
  if (wall.move === 'none') return 0xca81ff; // Ethereal
  return 0xffffbb;
}

/** Icons of Lucide (24 × 24) on a dark plate, one for each state of a door. */
const DOOR_ICONS: Readonly<Record<DoorLook, { color: number; path: string }>> = {
  closed: {
    color: 0xc9b07a,
    path: 'M2 20H22 M6 20V6A2 2 0 0 1 8 4H16A2 2 0 0 1 18 6V20 M13.6 12H14.4',
  },
  open: {
    color: 0x79b882,
    path: 'M2 20H11 M19 20H22 M11 4H8A2 2 0 0 0 6 6V20 M11 4.6V20.7L19 19.5V5.6L13 2.8L11 4.6Z M14 12H14.8',
  },
  locked: {
    color: 0xd96b6b,
    path: 'M5 11H19A2 2 0 0 1 21 13V20A2 2 0 0 1 19 22H5A2 2 0 0 1 3 20V13A2 2 0 0 1 5 11Z M7 11V7A5 5 0 0 1 17 7V11',
  },
  secret: {
    color: 0xd96b9e,
    path: 'M2 20H22 M6 20V6A2 2 0 0 1 8 4H16A2 2 0 0 1 18 6V20 M10 9.5A2 2 0 1 1 12 11.7V13 M11.7 16H12.3',
  },
};
const DOOR_ICON_HALF = 16;

const doorLook = ({ door, ds }: WallDocument): DoorLook =>
  ds === 'closed' && door === 'secret' ? 'secret' : ds;

/** Same documents in the same order (wall documents are replaced, never edited, when they change). */
export function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export interface WallPreviewState {
  from: Point;
  to: Point;
  /** The end lies on the corner of another wall. */
  welded: boolean;
}

/**
 * PixiJS v8 Wall & Door Renderer:
 * - GM wall segments, one-way arrows, vertex nodes, drawing preview -> `walls` layer
 * - Icons of the doors -> `doorControlsView`; the engine says which doors the viewer knows of
 */
export class WallLayerRenderer {
  public readonly wallsView: Container;
  public readonly doorControlsView: Container;

  private readonly wallGraphics: Graphics;
  private readonly previewGraphics: Graphics;
  private readonly doorIcons = new Map<DoorLook, GraphicsContext>();
  private readonly doorFrame = new Graphics();
  private readonly doorPool: Graphics[] = [];
  /** Inputs of the last redraw: the geometry is rebuilt only when one of them changes. */
  private lastWalls: readonly WallDocument[] = [];
  private lastKey = '';
  private lastHadPreview = false;
  private lastDoors: readonly WallDocument[] = [];
  private lastDoorKey = '';

  constructor() {
    this.wallsView = new Container();
    this.wallsView.label = 'delve-walls-gm';
    this.wallGraphics = new Graphics();
    this.previewGraphics = new Graphics();
    this.wallsView.addChild(this.wallGraphics, this.previewGraphics);

    this.doorControlsView = new Container();
    this.doorControlsView.label = 'delve-door-controls';
    this.doorControlsView.addChild(this.doorFrame);
  }

  render(
    walls: readonly WallDocument[],
    options: {
      showWallEditor: boolean;
      /** Doors whose icons the viewer sees. */
      doors: readonly WallDocument[];
      hoveredDoorId?: string | null;
      selectedIds?: ReadonlySet<string>;
      hoveredId?: string | null;
      /** Alt: all walls stand out. */
      highlightObjects?: boolean;
      zoomIndependentScale: number;
      preview?: WallPreviewState | null;
    },
  ): void {
    // Line widths follow the zoom in quarter-octave steps (±9%, invisible): panning and nearly all zoom
    // frames reuse the built geometry. Re-tessellating 500 walls every frame cost ~10 ms of main thread
    // per frame on a weak laptop (Phase 14 load test).
    const scale = 2 ** (Math.round(Math.log2(clamp(options.zoomIndependentScale, 0.5, 3)) * 4) / 4);
    this.renderDoorIcons(options.doors, options.hoveredDoorId ?? null, scale);

    const { hoveredId = null, highlightObjects = false, preview = null } = options;
    const key = [
      options.showWallEditor,
      scale,
      hoveredId,
      highlightObjects,
      ...(options.selectedIds ?? []),
    ].join();
    const hasPreview = preview !== null;
    if (
      !hasPreview &&
      !this.lastHadPreview &&
      key === this.lastKey &&
      sameItems(walls, this.lastWalls)
    ) {
      return;
    }
    this.lastHadPreview = hasPreview;
    this.lastKey = key;
    this.lastWalls = walls.slice();
    const lineW = 3 * scale;

    this.wallGraphics.clear();
    this.previewGraphics.clear();

    // 1. Wall lines, one-way arrows and vertex nodes
    if (options.showWallEditor) {
      for (const wall of walls) {
        const selected = options.selectedIds?.has(wall.id) ?? false;
        const standsOut = selected || highlightObjects || wall.id === hoveredId;
        const color = getWallColor(wall);
        const [x1, y1, x2, y2] = wall.c;
        const nodeR = (standsOut ? 6.5 : 4.5) * scale;

        this.wallGraphics.moveTo(x1, y1).lineTo(x2, y2);
        this.wallGraphics.stroke({
          color: selected ? 0xffffff : 0x000000,
          width: lineW * (standsOut ? 2.6 : 1.7),
          alpha: selected ? 0.95 : 0.55,
        });
        this.wallGraphics.moveTo(x1, y1).lineTo(x2, y2);
        this.wallGraphics.stroke({ color, width: lineW * (standsOut ? 1.3 : 1), alpha: 1 });

        // One-way direction indicator arrow perpendicular to wall midpoint
        if (wall.dir !== 'both') {
          const mid = getWallMidpoint(wall);
          const dx = wall.c[2] - wall.c[0];
          const dy = wall.c[3] - wall.c[1];
          const len = Math.hypot(dx, dy);
          if (len > 4) {
            // Which way nothing gets through: a wall that blocks on the left stops what comes from there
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

    // 2. The wall that is being drawn, with a ring where it meets another one
    if (preview) {
      const { from, to, welded } = preview;
      this.previewGraphics.moveTo(from.x, from.y).lineTo(to.x, to.y);
      this.previewGraphics.stroke({ color: 0x79b882, width: lineW, alpha: 0.9 });
      this.previewGraphics.circle(to.x, to.y, (welded ? 9 : 5) * scale);
      this.previewGraphics.stroke({
        color: welded ? 0x5cc8ff : 0x79b882,
        width: 2 * scale,
        alpha: 0.95,
      });
    }
  }

  private renderDoorIcons(
    doors: readonly WallDocument[],
    hoveredId: string | null,
    scale: number,
  ): void {
    const key = `${scale}|${hoveredId}`;
    if (key === this.lastDoorKey && sameItems(doors, this.lastDoors)) return;
    this.lastDoorKey = key;
    this.lastDoors = doors.slice();

    this.doorFrame.clear();
    doors.forEach((door, i) => {
      let icon = this.doorPool[i];
      if (!icon) {
        icon = new Graphics();
        this.doorPool.push(icon);
        this.doorControlsView.addChildAt(icon, 0);
      }
      const { x, y } = getWallMidpoint(door);
      icon.context = this.doorIcon(doorLook(door));
      icon.position.set(x, y);
      icon.scale.set(scale);
      icon.visible = true;
      if (door.id !== hoveredId) return;
      const half = (DOOR_ICON_HALF + 1) * scale;
      this.doorFrame.roundRect(x - half, y - half, half * 2, half * 2, 6 * scale);
      this.doorFrame.stroke({ color: 0xffffff, width: 2 * scale });
    });
    for (const icon of this.doorPool.slice(doors.length)) icon.visible = false;
  }

  private doorIcon(look: DoorLook): GraphicsContext {
    let context = this.doorIcons.get(look);
    if (!context) {
      const { color, path } = DOOR_ICONS[look];
      const half = DOOR_ICON_HALF;
      context = new GraphicsContext()
        .roundRect(-half, -half, half * 2, half * 2, 5)
        .fill({ color: 0x1c1c1e, alpha: 0.92 })
        .stroke({ color, width: 1.5, alpha: 0.95 })
        .translate(-12, -12)
        .path(new GraphicsPath(path))
        .stroke({ color, width: 2, cap: 'round', join: 'round' });
      this.doorIcons.set(look, context);
    }
    return context;
  }

  /** The door whose icon is at this point. */
  hitTestDoor(
    doors: readonly WallDocument[],
    worldPoint: Point,
    zoomIndependentScale: number,
  ): WallDocument | null {
    const half = DOOR_ICON_HALF * clamp(zoomIndependentScale, 0.5, 3);
    return (
      doors.find((door) => {
        const { x, y } = getWallMidpoint(door);
        return Math.abs(worldPoint.x - x) <= half && Math.abs(worldPoint.y - y) <= half;
      }) ?? null
    );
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
    for (const context of this.doorIcons.values()) context.destroy();
  }
}
