import {
  answersTo,
  holdsToken,
  isClosed,
  pointInShapes,
  type RegionBehaviorDocument,
  type RegionDocument,
  type RegionEvent,
  type SceneDocument,
  type TokenDocument,
  type TokenMovementAction,
} from '@delve/shared';
import { getTokenFootprint, snapTokenPosition, type GridConfig } from '../grid/index.js';
import type { Point } from '../math/index.js';
import type { DragStop } from '../tokens/dragPath.js';
import { WallBvh } from '../walls/index.js';
import { cellKey, coverRegion, isAtHeight, wallTest, type WallTest } from './regionCoverage.js';

/** A place of a token on its way: the corner of it, as `x` and `y` of the token itself. */
export interface PathPoint extends Point {
  elevation: number;
}

/** How a token moved; without it a token that stands elsewhere was put there (`forced`). */
export interface TokenPath {
  /** Corners of the path between the start and the end. */
  waypoints?: readonly PathPoint[];
  /** Put there by a region, an undo or the sheet of the token: nobody walked. */
  forced?: boolean;
}

/** The part of a scene that regions need; the canvas keeps its own. */
export type RegionGround = Pick<SceneDocument, 'grid' | 'walls'>;

type Body = Pick<TokenDocument, 'x' | 'y' | 'width' | 'height' | 'elevation'>;

/** One answer of a behavior to an event. */
export interface RegionOccurrence {
  event: RegionEvent;
  region: RegionDocument;
  behavior: RegionBehaviorDocument;
  /** `null` for events of the region and the behavior themselves. */
  token: TokenDocument | null;
  /** The token was put there: nothing that moves it or stops the game answers. */
  forced: boolean;
  /** How much of the way is behind when it happens, 0 to 1. */
  progress: number;
}

/** How often to look, in grid spaces. Three times a space: an even number would hit the corners between them. */
const STEP = 1 / 3;

/** Where a token stands on its way, space by space. */
function* walk(
  token: Body,
  path: readonly PathPoint[],
  grid: GridConfig,
): Generator<PathPoint & { leg: number; progress: number }> {
  const length = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
  const total = path.slice(1).reduce((sum, point, i) => sum + length(path[i]!, point), 0) || 1;
  let passed = 0;
  let last = '';
  for (let leg = 1; leg < path.length; leg++) {
    const [from, to] = [path[leg - 1]!, path[leg]!];
    const far = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    const steps = Math.max(1, Math.ceil(far / (grid.size * STEP) - 1e-6));
    for (let i = 1; i <= steps; i++) {
      const at = {
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
      };
      const end = i === steps;
      const { x, y } =
        end || grid.type === 'gridless'
          ? at
          : snapTokenPosition(at.x, at.y, token.width, token.height, grid, false);
      const elevation = end ? to.elevation : from.elevation;
      const key = `${Math.round(x)},${Math.round(y)},${elevation}`;
      if (key === last) continue;
      last = key;
      yield { x, y, elevation, leg, progress: (passed + length(from, at)) / total };
    }
    passed += length(from, to);
  }
}

const sameBody = (a: Body, b: Body): boolean =>
  a.x === b.x &&
  a.y === b.y &&
  a.width === b.width &&
  a.height === b.height &&
  a.elevation === b.elevation;

const same = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

const boundaryOf = ({ shapes, elevation, restriction }: RegionDocument): string =>
  JSON.stringify([shapes, elevation, restriction]);

/**
 * Who stands in which region, and what happens when that changes. The squares a region covers are worked out
 * once for each version of the region and of the walls.
 */
export class RegionWatch {
  private readonly scenes = new Map<string, { given: SceneDocument; kept: SceneDocument }>();
  private readonly tests = new WeakMap<SceneDocument['walls'], Map<number, WallTest>>();
  private readonly covers = new WeakMap<
    RegionDocument,
    { walls: SceneDocument['walls']; grid: GridConfig; cells: ReadonlySet<string> }
  >();

  private wallsOf({ walls }: RegionGround, region: RegionDocument): WallTest {
    const floor = region.elevation.bottom ?? 0;
    const floors = this.tests.get(walls) ?? new Map<number, WallTest>();
    this.tests.set(walls, floors);
    const known = floors.get(floor) ?? wallTest(new WallBvh(walls), floor);
    floors.set(floor, known);
    return known;
  }

  private cellsOf(ground: RegionGround, region: RegionDocument): ReadonlySet<string> {
    const { grid, walls } = ground;
    const known = this.covers.get(region);
    if (known?.walls === walls && known.grid === grid) return known.cells;
    const { covered } = coverRegion(region, grid, this.wallsOf(ground, region));
    const cells = new Set(covered.map(cellKey));
    this.covers.set(region, { walls, grid, cells });
    return cells;
  }

  /** `TokenDocument#testInsideRegion`: a square of the token is one of those the region covers. */
  contains(ground: RegionGround, region: RegionDocument, token: Body): boolean {
    if (!isAtHeight(region, token.elevation)) return false;
    const { x, y, width, height } = token;
    const { occupiedCells, boundingRect } = getTokenFootprint(x, y, width, height, ground.grid);
    if (ground.grid.type !== 'gridless') {
      const cells = this.cellsOf(ground, region);
      return occupiedCells.some((cell) => cells.has(cellKey(cell)));
    }
    const center = {
      x: boundingRect.x + boundingRect.width / 2,
      y: boundingRect.y + boundingRect.height / 2,
    };
    return pointInShapes(center, region.shapes);
  }

  regionsOf(ground: RegionGround & Pick<SceneDocument, 'regions'>, token: Body): RegionDocument[] {
    return ground.regions.filter((region) => this.contains(ground, region, token));
  }

  /**
   * Where regions keep a token on its way; `null` when it reaches the end. It stands still on the first space
   * of a region that does something with it, and before one that nobody passes this way.
   */
  stopOnTheWay(
    ground: RegionGround & Pick<SceneDocument, 'regions'>,
    token: Body,
    path: readonly PathPoint[],
    mover: { action: TokenMovementAction; isGm: boolean },
  ): DragStop | null {
    const closed = (behavior: RegionBehaviorDocument): boolean => isClosed(behavior, mover.action);
    const inside = new Map(
      ground.regions
        .filter(({ behaviors }) => behaviors.some((b) => holdsToken(b, mover) || closed(b)))
        .map((region) => [region, this.contains(ground, region, token)]),
    );
    if (inside.size === 0) return null;
    const stopAt = ({ x, y, elevation, leg }: PathPoint & { leg: number }): DragStop => ({
      x,
      y,
      elevation,
      waypoints: path.slice(1, leg).map((p) => ({ ...p })),
    });
    let last = { x: token.x, y: token.y, elevation: token.elevation, leg: 1 };
    for (const at of walk(token, path, ground.grid)) {
      for (const [region, was] of inside) {
        const is = this.contains(ground, region, { ...token, ...at });
        if (is === was) continue;
        inside.set(region, is);
        if (!is) continue;
        if (region.behaviors.some(closed)) return stopAt(last);
        const { elevation } = at;
        const holds = region.behaviors.some((b) => holdsToken(b, { ...mover, elevation }));
        if (holds && at.progress < 1) return stopAt(at);
      }
      last = at;
    }
    return null;
  }

  /** Remembers a scene as it is, without anything happening in it. */
  remember(scene: SceneDocument): void {
    this.scenes.set(scene.id, { given: scene, kept: scene });
  }

  forget(sceneId: string): void {
    this.scenes.delete(sceneId);
  }

  /** A scene as it was looked at last. */
  seen(sceneId: string): SceneDocument | null {
    return this.scenes.get(sceneId)?.kept ?? null;
  }

  sceneOf(tokenId: string): SceneDocument | null {
    for (const { kept } of this.scenes.values()) {
      if (kept.tokens.some(({ id }) => id === tokenId)) return kept;
    }
    return null;
  }

  /**
   * What has happened in a scene since it was looked at last. Saved scenes are copies: what is the same in
   * them stays the same object here, so the squares of a region are not worked out again.
   */
  change(
    scene: SceneDocument,
    paths: ReadonlyMap<string, TokenPath> = new Map(),
  ): RegionOccurrence[] {
    const last = this.scenes.get(scene.id);
    if (!last) {
      this.remember(scene);
      return [];
    }
    const { given, kept } = last;
    if (kept.regions.length === 0 && scene.regions.length === 0) {
      this.remember(scene);
      return [];
    }
    const keep = <K extends 'walls' | 'grid' | 'regions'>(key: K): SceneDocument[K] =>
      scene[key] === given[key] || same(scene[key], kept[key]) ? kept[key] : scene[key];
    const known = new Map(kept.regions.map((region) => [region.id, region]));
    const regions = keep('regions');
    const next: SceneDocument = {
      ...scene,
      walls: keep('walls'),
      grid: keep('grid'),
      regions:
        regions === kept.regions
          ? regions
          : regions.map((region) => {
              const old = known.get(region.id);
              return old && same(old, region) ? old : region;
            }),
    };
    this.scenes.set(scene.id, { given: scene, kept: next });
    return this.compare(kept, next, paths);
  }

  private compare(
    before: SceneDocument,
    after: SceneDocument,
    paths: ReadonlyMap<string, TokenPath>,
  ): RegionOccurrence[] {
    const sameGround = before.walls === after.walls && before.grid === after.grid;
    if (sameGround && before.tokens === after.tokens && before.regions === after.regions) return [];
    const old = new Map(before.regions.map((region) => [region.id, region]));
    const wasHere = new Map(before.tokens.map((token) => [token.id, token]));
    const isHere = new Set(after.tokens.map(({ id }) => id));
    const gone = before.tokens.filter(({ id }) => !isHere.has(id));
    const found: RegionOccurrence[] = [];

    const look = (was: RegionDocument | undefined, is: RegionDocument | undefined): void => {
      const region = (is ?? was)!;
      const moved = was && is && was !== is && boundaryOf(was) !== boundaryOf(is);
      const reachable = !sameGround || !was || !is || moved;
      const say = (
        event: RegionEvent,
        token: TokenDocument | null = null,
        {
          behaviors = region.behaviors.filter((b) => !b.disabled),
          forced = false,
          progress = 1,
        } = {},
      ): void => {
        for (const behavior of behaviors) {
          if (answersTo(behavior, event)) {
            found.push({ event, region, behavior, token, forced, progress });
          }
        }
      };
      const wasOn = new Map(was?.behaviors.map((b) => [b.id, !b.disabled]));
      const isOn = new Map(is?.behaviors.map((b) => [b.id, !b.disabled]));
      const on = is?.behaviors.filter((b) => !b.disabled && !wasOn.get(b.id)) ?? [];
      const off = was?.behaviors.filter((b) => !b.disabled && !isOn.get(b.id)) ?? [];
      /** Were at work before and still are: those that were switched have their own events. */
      const steady = region.behaviors.filter((b) => wasOn.get(b.id) && isOn.get(b.id));

      if (moved) say('regionBoundary');
      say('behaviorDeactivated', null, { behaviors: off });
      say('behaviorActivated', null, { behaviors: on });

      for (const token of after.tokens) {
        const then = wasHere.get(token.id);
        const stays = then && sameBody(then, token);
        if (stays && !reachable && on.length === 0 && off.length === 0) continue;
        const from = Boolean(then && was && this.contains(before, was, then));
        const to = Boolean(is && this.contains(after, is, token));
        if (from) say('tokenExit', then, { behaviors: off });
        if (to) say('tokenEnter', token, { behaviors: on });
        // A region that moves along with its token is not walked through
        if (!then || stays || reachable) {
          if (from !== to) say(to ? 'tokenEnter' : 'tokenExit', token, { behaviors: steady });
          continue;
        }
        const path = paths.get(token.id);
        const forced = path?.forced ?? !path;
        let here = from;
        let within = false;
        const cross = (next: boolean, progress: number): void => {
          const how = { behaviors: steady, forced, progress };
          if (next !== here) {
            say(next ? 'tokenEnter' : 'tokenExit', token, how);
            say(next ? 'tokenMoveIn' : 'tokenMoveOut', token, how);
            say(next ? 'tokenAnimateIn' : 'tokenAnimateOut', token, how);
          } else if (next && !within) {
            within = true;
            say('tokenMoveWithin', token, how);
          }
          here = next;
        };
        let isThere = false;
        if (!forced) {
          const way = [then, ...(path?.waypoints ?? []), token];
          for (const at of walk(token, way, after.grid)) {
            if (at.progress >= 1) break;
            cross(this.contains(after, region, { ...token, ...at }), at.progress);
            isThere = at.x === token.x && at.y === token.y;
          }
        }
        // The last look may have been at the very place where it stands now
        if (!isThere || here !== to) cross(to, 1);
      }
      for (const token of gone) {
        if (was && this.contains(before, was, token)) {
          say('tokenExit', token, { behaviors: [...off, ...steady] });
        }
      }
    };

    for (const region of after.regions) {
      look(old.get(region.id), region);
      old.delete(region.id);
    }
    for (const region of old.values()) look(region, undefined);
    return found.sort((a, b) => a.progress - b.progress);
  }
}
