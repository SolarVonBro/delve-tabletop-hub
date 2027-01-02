import type {
  AmbientLightDocument,
  AmbientSoundDocument,
  SceneLevel,
  TileDocument,
  TokenDocument,
  WallDocument,
} from '@delve/shared';
import { pointInRect, type Point, type Rect } from '../math/index.js';
import { pointInBox } from '../objects/objectGeometry.js';
import { wallAppliesAtElevation } from '../walls/presets.js';

/** Where a tile opens: the surroundings of the tokens below it, or what they see. */
export interface TileHoles {
  circles: ReadonlyArray<Point & { radius: number }>;
  outlines: readonly Float32Array[];
}

export interface EvaluatedTileVisual {
  tile: TileDocument;
  visible: boolean;
  /** Of the tile as a whole. */
  effectiveAlpha: number;
  /** The whole tile has faded: somebody is under it. */
  occluded: boolean;
  /** The parts that have faded to `occlusion.alpha`; the rest of the tile is as it was. */
  holes: TileHoles | null;
}

/** A token that opens the tiles above it. */
export interface OccludingToken {
  /** The square it takes up. */
  rect: Rect;
  elevation: number;
  /** How far a `radial` tile opens around its middle. */
  radiusPx: number;
  /** The outline of what it sees, for the tiles with `vision`. */
  sight?: Float32Array | null;
}

export interface RoofOcclusionContext {
  tokens: readonly OccludingToken[];
  /** Active camera/viewer elevation band (null = show all floors, e.g. overview). */
  activeLevel: SceneLevel | null;
  isGm: boolean;
}

/** Whether a tile is solid at a point of the map; a picture may be clear in places. */
export type TileCoverTest = (point: Point, tile: TileDocument) => boolean;

/** A tile that restricts both the light and the weather is what Foundry once called a roof. */
const isRoof = ({ restrictions }: TileDocument): boolean =>
  restrictions.light && restrictions.weather;

/** The middle of a token, its corners and the middles of its sides. */
function tokenPoints({ x, y, width, height }: Rect): Point[] {
  const pad = 2;
  const across = [pad, width / 2, width - pad];
  const down = [pad, height / 2, height - pad];
  return across.flatMap((dx) => down.map((dy) => ({ x: x + dx, y: y + dy })));
}

const middleOf = ({ x, y, width, height }: Rect): Point => ({
  x: x + width / 2,
  y: y + height / 2,
});

/**
 * Built-in multi-level elevation manager (native Levels + Better Roofs parity).
 * Handles scene floor bands, automatic elevation filtering of walls/lights/sounds/tokens,
 * look-down/look-up through holes/balconies, and the occlusion of tiles above tokens.
 */
export class LevelManager {
  private levels: SceneLevel[] = [];
  private activeLevelId: string | null = null;

  constructor(
    levels: readonly SceneLevel[] = [],
    private readonly covers: TileCoverTest = (point, tile) => pointInBox(point, tile),
  ) {
    this.setLevels(levels);
  }

  setLevels(levels: readonly SceneLevel[]): void {
    this.levels = levels.map((l) => ({ ...l })).sort((a, b) => a.bottom - b.bottom);
    if (this.activeLevelId && !this.levels.some((l) => l.id === this.activeLevelId)) {
      this.activeLevelId = this.levels[0]?.id ?? null;
    }
  }

  getLevels(): SceneLevel[] {
    return this.levels.map((l) => ({ ...l }));
  }

  getActiveLevel(): SceneLevel | null {
    if (!this.activeLevelId) return null;
    return this.levels.find((l) => l.id === this.activeLevelId) ?? null;
  }

  setActiveLevel(levelId: string | null): SceneLevel | null {
    if (levelId === null) {
      this.activeLevelId = null;
      return null;
    }
    const found = this.levels.find((l) => l.id === levelId) ?? null;
    this.activeLevelId = found?.id ?? null;
    return found;
  }

  /**
   * Resolves which scene floor band contains a given world `elevation` (e.g. 0 -> Floor 1 [0..10]).
   */
  getLevelForElevation(elevation: number): SceneLevel | null {
    for (const lvl of this.levels) {
      if (elevation >= lvl.bottom && elevation < lvl.top) {
        return lvl;
      }
    }
    // Check inclusive upper bound on top-most floor
    const top = this.levels[this.levels.length - 1];
    if (top && elevation === top.top) {
      return top;
    }
    return null;
  }

  /**
   * Automatically switches the active floor band to follow a selected/controlled token's elevation.
   */
  syncActiveLevelToElevation(elevation: number): SceneLevel | null {
    const match = this.getLevelForElevation(elevation);
    if (match) {
      this.activeLevelId = match.id;
    }
    return match;
  }

  /**
   * Checks whether an entity at `targetElevation` is visible to an observer at `viewerElevation`,
   * supporting looking down/up through open balconies/holes or unoccluded floor gaps!
   */
  isElevationVisible(
    targetElevation: number,
    viewerElevation: number,
    options: {
      targetPoint?: Point;
      overheadTiles?: readonly TileDocument[];
      lookThroughHoles?: readonly Rect[];
    } = {},
  ): boolean {
    const viewerLevel = this.getLevelForElevation(viewerElevation);
    const targetLevel = this.getLevelForElevation(targetElevation);

    // No levels configured on scene -> everything visible
    if (!viewerLevel && !targetLevel) return true;
    // Same floor band -> always visible
    if (viewerLevel && targetLevel && viewerLevel.id === targetLevel.id) return true;

    // Looking UP: target is on a higher floor -> visible only if no solid overhead ceiling/floor blocks between them
    if (targetElevation > viewerElevation) {
      const targetPt = options.targetPoint;
      if (targetPt && options.lookThroughHoles?.some((h) => pointInRect(targetPt, h))) {
        return true;
      }
      if (targetPt && options.overheadTiles) {
        const blockedByCeiling = options.overheadTiles.some(
          (tile) =>
            !tile.hidden &&
            tile.elevation > viewerElevation &&
            tile.elevation <= targetElevation &&
            this.covers(targetPt, tile),
        );
        return !blockedByCeiling;
      }
      return false;
    }

    // Looking DOWN (e.g., standing on 2nd floor balcony looking down to 1st floor):
    // Visible if target is inside a look-through hole OR not covered by a solid intervening floor tile!
    const targetPt = options.targetPoint;
    if (targetPt && options.lookThroughHoles?.some((h) => pointInRect(targetPt, h))) {
      return true;
    }
    if (targetPt && options.overheadTiles) {
      const coveredByFloor = options.overheadTiles.some(
        (tile) =>
          !tile.hidden &&
          tile.elevation > targetElevation &&
          tile.elevation <= viewerElevation &&
          this.covers(targetPt, tile),
      );
      return !coveredByFloor;
    }
    return true;
  }

  filterWallsForElevation(walls: readonly WallDocument[], elevation: number): WallDocument[] {
    return walls.filter((w) => wallAppliesAtElevation(w, elevation));
  }

  filterLightsForElevation(
    lights: readonly AmbientLightDocument[],
    elevation: number,
  ): AmbientLightDocument[] {
    const level = this.getLevelForElevation(elevation);
    if (!level) return [...lights];
    return lights.filter((l) => l.elevation >= level.bottom && l.elevation < level.top);
  }

  filterSoundsForElevation(
    sounds: readonly AmbientSoundDocument[],
    elevation: number,
  ): AmbientSoundDocument[] {
    const level = this.getLevelForElevation(elevation);
    if (!level) return [...sounds];
    return sounds.filter((s) => s.elevation >= level.bottom && s.elevation < level.top);
  }

  filterTokensForViewer(
    tokens: readonly TokenDocument[],
    viewerElevation: number,
    gridSize: number,
    options: {
      isGm: boolean;
      overheadTiles?: readonly TileDocument[];
      lookThroughHoles?: readonly Rect[];
    },
  ): TokenDocument[] {
    return tokens.filter((tok) => {
      if (!options.isGm && tok.hidden) return false;
      const center = {
        x: tok.x + tok.width * gridSize * 0.5,
        y: tok.y + tok.height * gridSize * 0.5,
      };
      return this.isElevationVisible(tok.elevation, viewerElevation, {
        targetPoint: center,
        overheadTiles: options.overheadTiles,
        lookThroughHoles: options.lookThroughHoles,
      });
    });
  }

  /**
   * Which tiles are drawn and how far they open over the tokens below them:
   * - `none`: never;
   * - `fade`: the whole tile fades to `occlusion.alpha` once a token is under it; a roof does so already when
   *   a corner of the token is, any other tile when its middle is;
   * - `radial`: a circle around each token opens;
   * - `vision`: what the tokens see opens, wherever they stand.
   */
  evaluateTiles(tiles: readonly TileDocument[], ctx: RoofOcclusionContext): EvaluatedTileVisual[] {
    return tiles
      .map((tile) => this.evaluateTile(tile, ctx))
      .sort((a, b) => a.tile.elevation - b.tile.elevation || a.tile.sort - b.tile.sort);
  }

  private evaluateTile(tile: TileDocument, ctx: RoofOcclusionContext): EvaluatedTileVisual {
    const closed = {
      tile,
      visible: true,
      effectiveAlpha: tile.hidden ? tile.alpha * 0.45 : tile.alpha,
      occluded: false,
      holes: null,
    };
    if ((tile.hidden && !ctx.isGm) || this.isOfHigherFloor(tile, ctx.activeLevel)) {
      return { ...closed, visible: false };
    }
    const { mode, alpha } = tile.occlusion;
    const below = ctx.tokens.filter((token) => token.elevation < tile.elevation);
    if (mode === 'none' || below.length === 0) return closed;
    if (mode === 'fade') {
      const occluded = below.some(({ rect }) =>
        (isRoof(tile) ? tokenPoints(rect) : [middleOf(rect)]).some((at) => this.covers(at, tile)),
      );
      return occluded
        ? { ...closed, occluded, effectiveAlpha: alpha, visible: alpha > 0.01 }
        : closed;
    }
    return {
      ...closed,
      holes: {
        circles: below
          // A token that sees nothing opens its surroundings, as with `radial`
          .filter(({ sight }) => mode === 'radial' || !sight)
          .map(({ rect, radiusPx }) => ({ ...middleOf(rect), radius: radiusPx })),
        outlines: mode === 'vision' ? below.flatMap(({ sight }) => (sight ? [sight] : [])) : [],
      },
    };
  }

  /**
   * With a floor chosen, what stands on the floors above is not drawn: its own ceiling is, if it opens over
   * the tokens, and so are the roofs.
   */
  private isOfHigherFloor(tile: TileDocument, level: SceneLevel | null): boolean {
    if (!level || tile.elevation < level.top) return false;
    const { light, weather } = tile.restrictions;
    if (light || weather) return false;
    return tile.elevation > level.top || tile.occlusion.mode === 'none';
  }
}
