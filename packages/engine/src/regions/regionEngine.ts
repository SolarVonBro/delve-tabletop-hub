import {
  adjustDarkness,
  pointInShape,
  pointInShapes,
  shapeOrigin,
  type RegionBehaviorDocument,
  type RegionDocument,
  type TokenMovementAction,
} from '@delve/shared';
import type { Point } from '../math/index.js';
import { isAtHeight, type WallTest } from './regionCoverage.js';

/**
 * Exact composite Region hit test:
 * 1. Elevation must lie within `[region.elevation.bottom, region.elevation.top)` (null = unbounded).
 * 2. Point must lie inside at least one solid (`hole: false`) shape.
 * 3. Point must NOT lie inside any hole (`hole: true`) shape (boolean subtraction!).
 * 4. No wall cuts it off, if the region is limited by walls and `isBlocked` knows them.
 */
export function pointInRegion(
  point: Point,
  elevation: number,
  region: RegionDocument,
  isBlocked?: WallTest,
): boolean {
  if (!isAtHeight(region, elevation) || !pointInShapes(point, region.shapes)) return false;
  const { enabled, type } = region.restriction;
  if (!enabled || !isBlocked) return true;
  return region.shapes.some(
    (shape) =>
      !shape.hole && pointInShape(point, shape) && !isBlocked(shapeOrigin(shape), point, type),
  );
}

type BehaviorType = RegionBehaviorDocument['type'];
type Active<T extends BehaviorType> = Extract<RegionBehaviorDocument, { type: T }>;

/**
 * The regions of the scene on the canvas and what they make of a place: cost of movement, darkness, weather.
 * What happens to a token that comes in is up to the GM's side (`regionEvents.ts`): a player does not even
 * know those regions.
 */
export class RegionEngine {
  private regions: RegionDocument[] = [];

  constructor(
    regions: readonly RegionDocument[] = [],
    private readonly isBlocked?: WallTest,
  ) {
    this.setRegions(regions);
  }

  setRegions(regions: readonly RegionDocument[]): void {
    this.regions = regions.map((r) => structuredClone(r));
  }

  getRegions(): RegionDocument[] {
    return this.regions.map((r) => structuredClone(r));
  }

  /** The stored regions, not copies: a changed region is another object, an unchanged one the same. */
  list(): readonly RegionDocument[] {
    return this.regions;
  }

  /** Changes, adds (no such id yet) or removes one region. */
  replaceRegion(id: string, next: RegionDocument | null): void {
    const at = this.regions.findIndex((region) => region.id === id);
    const rest = [...this.regions];
    if (at < 0) {
      if (next) rest.push(next);
    } else rest.splice(at, 1, ...(next ? [next] : []));
    this.regions = rest;
  }

  getRegionsAt(point: Point, elevation: number): RegionDocument[] {
    return this.regions.filter((r) => pointInRegion(point, elevation, r, this.isBlocked));
  }

  /** Enabled behaviors of this type at a place, in the order of the regions. */
  private activeAt<T extends BehaviorType>(type: T, point: Point, elevation: number): Active<T>[] {
    return this.regions.flatMap((region) => {
      const found = region.behaviors.filter((b): b is Active<T> => b.type === type && !b.disabled);
      return found.length > 0 && pointInRegion(point, elevation, region, this.isBlocked)
        ? found
        : [];
    });
  }

  /**
   * How much harder it is to move this way at `(point, elevation)`: 1 = as usual, the worst region counts,
   * `Infinity` = nobody passes.
   */
  getMovementDifficultyAt(
    point: Point,
    elevation = 0,
    action: TokenMovementAction = 'walk',
  ): number {
    return this.activeAt('movementCost', point, elevation).reduce((worst, { difficulties }) => {
      const here = difficulties[action];
      return Math.max(worst, here === null ? Infinity : (here ?? 1));
    }, 1);
  }

  /** Whether any active region suppresses weather there (e.g., indoors/under roof). */
  isWeatherSuppressedAt(point: Point, elevation = 0): boolean {
    return this.activeAt('suppressWeather', point, elevation).length > 0;
  }

  /** The darkness of the scene at a place; of several regions the last one of the list counts. */
  getDarknessAt(point: Point, elevation: number, darkness: number): number {
    const last = this.activeAt('darkness', point, elevation).at(-1);
    return last ? adjustDarkness(darkness, last) : darkness;
  }

  /** Regions that make a place lighter or darker than the scene, with what the darkness is there. */
  getDarknessAreas(darkness: number): { region: RegionDocument; darkness: number }[] {
    return this.regions.flatMap((region) => {
      const last = region.behaviors
        .filter((b): b is Active<'darkness'> => b.type === 'darkness' && !b.disabled)
        .at(-1);
      return last ? [{ region, darkness: adjustDarkness(darkness, last) }] : [];
    });
  }
}
