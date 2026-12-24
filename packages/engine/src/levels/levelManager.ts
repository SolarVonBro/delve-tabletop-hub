import type {
  AmbientLightDocument,
  AmbientSoundDocument,
  SceneLevel,
  TileDocument,
  TokenDocument,
  WallDocument,
} from '@delve/shared';
import { clamp, pointInRect, type Point, type Rect } from '../math/index.js';
import { wallAppliesAtElevation } from '../walls/presets.js';

export interface EvaluatedTileVisual {
  tile: TileDocument;
  visible: boolean;
  effectiveAlpha: number;
  occluded: boolean;
  layer: 'underfoot' | 'overhead';
}

export interface RoofOcclusionContext {
  /** World-space centers of controlled/observed tokens on the scene. */
  observerPoints: ReadonlyArray<{
    point: Point;
    elevation: number;
    visionRadiusPx?: number;
    /** Token `occludable.radius`: how far a `radial` roof opens around the token (0 = default). */
    occludableRadiusPx?: number;
  }>;
  /** Active camera/viewer elevation band (null = show all floors, e.g. overview). */
  activeLevel: SceneLevel | null;
  isGm: boolean;
  /** Optional transparent floor-opening rects (balconies/atriums/stairwells) allowing sight down. */
  lookThroughHoles?: readonly Rect[];
}

/**
 * Built-in multi-level elevation manager (native Levels + Better Roofs parity).
 * Handles scene floor bands, automatic elevation filtering of walls/lights/sounds/tokens,
 * look-down/look-up through holes/balconies, and all 5 Overhead Roof Occlusion modes.
 */
export class LevelManager {
  private levels: SceneLevel[] = [];
  private activeLevelId: string | null = null;

  constructor(levels: readonly SceneLevel[] = []) {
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
            tile.overhead &&
            tile.elevation > viewerElevation &&
            tile.elevation <= targetElevation &&
            pointInRect(targetPt, {
              x: tile.x,
              y: tile.y,
              width: tile.width,
              height: tile.height,
            }),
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
          tile.overhead &&
          tile.elevation > targetElevation &&
          tile.elevation <= viewerElevation &&
          pointInRect(targetPt, {
            x: tile.x,
            y: tile.y,
            width: tile.width,
            height: tile.height,
          }),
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
   * Evaluates visibility & occlusion alpha for every scene tile (underfoot and overhead roofs).
   * Supports all 5 Foundry/Better Roofs occlusion modes:
   * - `none`: always opaque at `tile.alpha`.
   * - `fade`: fades entire overhead tile to `occlusion.alpha` when any controlled token is beneath it.
   * - `roof`: hides roof completely (`occlusion.alpha`, typically 0) when token enters beneath it;
   *           also blocks outdoor weather underneath!
   * - `radial`: dims overhead tile when a token is within or near its footprint (radial reveal cue).
   * - `vision`: reveals underneath when an observer has line-of-sight/proximity beneath the roof elevation.
   */
  evaluateTiles(tiles: readonly TileDocument[], ctx: RoofOcclusionContext): EvaluatedTileVisual[] {
    const result: EvaluatedTileVisual[] = [];
    const activeLevel = ctx.activeLevel !== undefined ? ctx.activeLevel : this.getActiveLevel();

    for (const tile of tiles) {
      if (tile.hidden && !ctx.isGm) {
        result.push({
          tile,
          visible: false,
          effectiveAlpha: 0,
          occluded: false,
          layer: tile.overhead ? 'overhead' : 'underfoot',
        });
        continue;
      }

      const layer: 'underfoot' | 'overhead' = tile.overhead ? 'overhead' : 'underfoot';
      let visible = true;
      let effectiveAlpha = tile.hidden ? tile.alpha * 0.45 : tile.alpha;
      let occluded = false;

      // Floor-band culling when an explicit level is active:
      // Hide underfoot tiles on higher floors and non-roof overhead decks strictly above the active floor.
      // Roof tiles (`occlusion.mode === 'roof'`) remain visible from lower floors when outside and auto-hide on entry!
      if (activeLevel) {
        if (!tile.overhead && tile.elevation >= activeLevel.top) {
          visible = false;
        } else if (
          tile.overhead &&
          tile.occlusion.mode !== 'roof' &&
          tile.elevation > activeLevel.top
        ) {
          visible = false;
        }
      }

      if (visible && tile.overhead && tile.occlusion.mode !== 'none') {
        const rect: Rect = {
          x: tile.x,
          y: tile.y,
          width: tile.width,
          height: tile.height,
        };

        const observerUnderTile = ctx.observerPoints.some((obs) => {
          if (obs.elevation >= tile.elevation) return false;
          if (pointInRect(obs.point, rect)) return true;
          if (tile.occlusion.mode === 'radial') {
            const margin = obs.occludableRadiusPx || 48;
            return pointInRect(obs.point, {
              x: rect.x - margin,
              y: rect.y - margin,
              width: rect.width + margin * 2,
              height: rect.height + margin * 2,
            });
          }
          if (tile.occlusion.mode === 'vision' && obs.visionRadiusPx) {
            const cx = clamp(obs.point.x, rect.x, rect.x + rect.width);
            const cy = clamp(obs.point.y, rect.y, rect.y + rect.height);
            return Math.hypot(obs.point.x - cx, obs.point.y - cy) <= obs.visionRadiusPx * 0.35;
          }
          return false;
        });

        if (observerUnderTile) {
          occluded = true;
          const targetAlpha =
            tile.occlusion.mode === 'radial'
              ? Math.max(0.2, tile.occlusion.alpha)
              : tile.occlusion.alpha;
          effectiveAlpha = ctx.isGm ? Math.max(0.18, targetAlpha) : targetAlpha;
          if (effectiveAlpha <= 0.01) {
            visible = false;
          }
        }
      }

      result.push({ tile, visible, effectiveAlpha, occluded, layer });
    }

    // Sort by elevation ascending, then sort ascending
    result.sort((a, b) => {
      if (a.tile.elevation !== b.tile.elevation) return a.tile.elevation - b.tile.elevation;
      return a.tile.sort - b.tile.sort;
    });

    return result;
  }
}
