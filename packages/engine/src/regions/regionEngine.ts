import {
  EventBus,
  type RegionBehaviorDocument,
  type RegionDocument,
  type RegionEvent,
  type RegionShape,
  type TokenDocument,
  type Unsubscribe,
} from '@delve/shared';
import type { Point } from '../math/index.js';

export interface RegionActionResult {
  regionId: string;
  behaviorId: string;
  behaviorType: RegionBehaviorDocument['type'];
  event: RegionEvent;
  tokenId?: string;
  newElevation?: number;
  teleportTarget?: {
    sceneId: string | null;
    regionUuid: string | null;
    x: number | null;
    y: number | null;
    elevation: number | null;
    confirm: boolean;
  };
  pauseRequested?: boolean;
  notification?: {
    message: string;
    journalEntryId: string | null;
    journalPageId: string | null;
    gmOnly: boolean;
  };
  appliedEffectUuid?: string;
  removedEffectUuid?: string;
  macroRequest?: { macroId: string | null; script: string };
  customRequest?: { handlerId: string; config: Record<string, unknown> };
}

export interface RegionEventMap {
  'region:action': RegionActionResult;
  'region:pauseGame': { regionId: string; behaviorId: string; tokenId?: string };
  'region:notify': NonNullable<RegionActionResult['notification']> & {
    regionId: string;
    tokenId?: string;
  };
  'region:teleport': NonNullable<RegionActionResult['teleportTarget']> & {
    regionId: string;
    tokenId: string;
  };
  'region:elevationChanged': {
    regionId: string;
    tokenId: string;
    previousElevation: number;
    nextElevation: number;
  };
  'region:effectApplied': { regionId: string; tokenId: string; effectUuid: string };
  'region:effectRemoved': { regionId: string; tokenId: string; effectUuid: string };
  'region:macro': { regionId: string; tokenId?: string; macroId: string | null; script: string };
  'region:custom': {
    regionId: string;
    tokenId?: string;
    handlerId: string;
    config: Record<string, unknown>;
  };
  [key: string]: unknown;
}

function pointInPolygonFlat(point: Point, pts: readonly number[]): boolean {
  const n = pts.length >>> 1;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2]!;
    const yi = pts[i * 2 + 1]!;
    const xj = pts[j * 2]!;
    const yj = pts[j * 2 + 1]!;
    const crosses =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-12) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function rotatePointAround(point: Point, cx: number, cy: number, angleDeg: number): Point {
  if (!angleDeg) return point;
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - cx;
  const dy = point.y - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

/**
 * Tests whether a 2D world point lies inside a single RegionShape (rectangle, ellipse, or polygon).
 */
export function pointInRegionShape(point: Point, shape: RegionShape): boolean {
  switch (shape.type) {
    case 'rectangle': {
      const cx = shape.x + shape.width * 0.5;
      const cy = shape.y + shape.height * 0.5;
      const local = rotatePointAround(point, cx, cy, shape.rotation);
      return (
        local.x >= shape.x &&
        local.x <= shape.x + shape.width &&
        local.y >= shape.y &&
        local.y <= shape.y + shape.height
      );
    }
    case 'ellipse': {
      const local = rotatePointAround(point, shape.x, shape.y, shape.rotation);
      const nx = (local.x - shape.x) / Math.max(1e-6, shape.radiusX);
      const ny = (local.y - shape.y) / Math.max(1e-6, shape.radiusY);
      return nx * nx + ny * ny <= 1;
    }
    case 'polygon': {
      return pointInPolygonFlat(point, shape.points);
    }
  }
}

/**
 * Exact composite Region hit test:
 * 1. Elevation must lie within `[region.elevation.bottom, region.elevation.top)` (null = unbounded).
 * 2. Point must lie inside at least one solid (`hole: false`) shape.
 * 3. Point must NOT lie inside any hole (`hole: true`) shape (boolean subtraction!).
 */
export function pointInRegion(point: Point, elevation: number, region: RegionDocument): boolean {
  const { bottom, top } = region.elevation;
  if (bottom !== null && elevation < bottom) return false;
  if (top !== null && elevation >= top) return false;

  let insideSolid = false;
  for (const shape of region.shapes) {
    if (!shape.hole && pointInRegionShape(point, shape)) {
      insideSolid = true;
      break;
    }
  }
  if (!insideSolid) return false;

  for (const shape of region.shapes) {
    if (shape.hole && pointInRegionShape(point, shape)) {
      return false;
    }
  }
  return true;
}

/**
 * Full Foundry V12/V13 Scene Regions execution engine with all 10 built-in behaviors,
 * composite shapes with hole subtraction, elevation bounds, and lifecycle triggers.
 */
export class RegionEngine {
  private regions: RegionDocument[] = [];
  private readonly tokenMembership = new Map<string, Set<string>>();
  private readonly appliedEffectsByToken = new Map<string, Map<string, string>>(); // tokenId -> (behaviorId -> effectUuid)
  private readonly firedOnceBehaviors = new Set<string>();
  private readonly bus = new EventBus<RegionEventMap>();

  constructor(regions: readonly RegionDocument[] = []) {
    this.setRegions(regions);
  }

  on<K extends keyof RegionEventMap & string>(
    event: K,
    handler: (payload: RegionEventMap[K]) => void,
  ): Unsubscribe {
    return this.bus.on(event, handler);
  }

  setRegions(regions: readonly RegionDocument[]): void {
    this.regions = regions.map((r) => structuredClone(r));
    this.tokenMembership.clear();
    this.appliedEffectsByToken.clear();
    this.firedOnceBehaviors.clear();
  }

  getRegions(): RegionDocument[] {
    return this.regions.map((r) => structuredClone(r));
  }

  getRegionsAt(point: Point, elevation: number): RegionDocument[] {
    return this.regions.filter((r) => pointInRegion(point, elevation, r));
  }

  /**
   * Returns the highest active movement cost multiplier at `(point, elevation)` (default 1.0).
   * Used directly by the PF2e Smart Drag Ruler and A* Pathfinder for difficult terrain (x2 / x3)!
   */
  getMovementCostMultiplierAt(point: Point, elevation = 0): number {
    let multiplier = 1;
    for (const region of this.regions) {
      if (!pointInRegion(point, elevation, region)) continue;
      for (const b of region.behaviors) {
        if (!b.disabled && b.type === 'movementCost' && b.multiplier > multiplier) {
          multiplier = b.multiplier;
        }
      }
    }
    return multiplier;
  }

  /**
   * Checks whether any active region suppresses weather at `(point, elevation)` (e.g., indoors/under roof).
   */
  isWeatherSuppressedAt(point: Point, elevation = 0): boolean {
    for (const region of this.regions) {
      if (!pointInRegion(point, elevation, region)) continue;
      if (region.behaviors.some((b) => !b.disabled && b.type === 'suppressWeather')) {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns local darkness override if `(point, elevation)` lies inside an active darkness region.
   */
  getLocalDarknessAt(point: Point, elevation = 0): { level: number; rank: number } | null {
    let best: { level: number; rank: number } | null = null;
    for (const region of this.regions) {
      if (!pointInRegion(point, elevation, region)) continue;
      for (const b of region.behaviors) {
        if (b.disabled || b.type !== 'darkness') continue;
        if (!best || b.darknessRank > best.rank || b.darknessLevel > best.level) {
          best = { level: b.darknessLevel, rank: b.darknessRank };
        }
      }
    }
    return best;
  }

  /**
   * Seeds initial token membership without firing enter triggers (used on scene load).
   */
  seedTokens(tokens: readonly TokenDocument[], gridSize: number): void {
    this.tokenMembership.clear();
    for (const tok of tokens) {
      const center = {
        x: tok.x + tok.width * gridSize * 0.5,
        y: tok.y + tok.height * gridSize * 0.5,
      };
      const inside = new Set(this.getRegionsAt(center, tok.elevation).map((r) => r.id));
      this.tokenMembership.set(tok.id, inside);
    }
  }

  /**
   * Updates a token's region membership after movement, firing `tokenEnter`/`tokenMoveIn`
   * and `tokenExit`/`tokenMoveOut` behaviors (including stairs elevation, teleport, effects, pause, notify).
   */
  evaluateTokenMovement(token: TokenDocument, center: Point): RegionActionResult[] {
    const prevSet = this.tokenMembership.get(token.id) ?? new Set<string>();
    const nextRegions = this.getRegionsAt(center, token.elevation);
    const nextSet = new Set(nextRegions.map((r) => r.id));
    this.tokenMembership.set(token.id, nextSet);

    const actions: RegionActionResult[] = [];

    // 1. Exited regions
    for (const prevRegionId of prevSet) {
      if (nextSet.has(prevRegionId)) continue;
      const region = this.regions.find((r) => r.id === prevRegionId);
      if (!region) continue;
      actions.push(...this.executeBehaviorsForEvent(region, 'tokenExit', token));
      actions.push(...this.executeBehaviorsForEvent(region, 'tokenMoveOut', token));
      actions.push(...this.removeOnExitEffects(region, token));
    }

    // 2. Entered regions
    for (const region of nextRegions) {
      if (prevSet.has(region.id)) continue;
      actions.push(...this.executeBehaviorsForEvent(region, 'tokenEnter', token));
      actions.push(...this.executeBehaviorsForEvent(region, 'tokenMoveIn', token));
    }

    return actions;
  }

  /**
   * Fires turn/round combat triggers (`tokenTurnStart`, `tokenTurnEnd`, `tokenRoundStart`, `tokenRoundEnd`)
   * for all regions currently containing `token`.
   */
  triggerTokenCombatEvent(
    event: 'tokenTurnStart' | 'tokenTurnEnd' | 'tokenRoundStart' | 'tokenRoundEnd',
    token: TokenDocument,
    center: Point,
  ): RegionActionResult[] {
    const inside = this.getRegionsAt(center, token.elevation);
    const actions: RegionActionResult[] = [];
    for (const region of inside) {
      actions.push(...this.executeBehaviorsForEvent(region, event, token));
    }
    return actions;
  }

  /**
   * Fires `sceneActivate` triggers across all enabled scene regions.
   */
  triggerSceneActivate(): RegionActionResult[] {
    const actions: RegionActionResult[] = [];
    for (const region of this.regions) {
      actions.push(...this.executeBehaviorsForEvent(region, 'sceneActivate'));
    }
    return actions;
  }

  getActiveEffectsForToken(tokenId: string): string[] {
    return Array.from(this.appliedEffectsByToken.get(tokenId)?.values() ?? []);
  }

  private removeOnExitEffects(region: RegionDocument, token: TokenDocument): RegionActionResult[] {
    const tokenEffects = this.appliedEffectsByToken.get(token.id);
    if (!tokenEffects) return [];
    const results: RegionActionResult[] = [];

    for (const b of region.behaviors) {
      if (b.disabled || b.type !== 'applyEffect' || !b.removeOnExit) continue;
      const existingUuid = tokenEffects.get(b.id);
      if (!existingUuid) continue;
      tokenEffects.delete(b.id);
      const res: RegionActionResult = {
        regionId: region.id,
        behaviorId: b.id,
        behaviorType: 'applyEffect',
        event: 'tokenExit',
        tokenId: token.id,
        removedEffectUuid: existingUuid,
      };
      results.push(res);
      this.bus.emit('region:effectRemoved', {
        regionId: region.id,
        tokenId: token.id,
        effectUuid: existingUuid,
      });
      this.bus.emit('region:action', res);
    }

    return results;
  }

  private executeBehaviorsForEvent(
    region: RegionDocument,
    event: RegionEvent,
    token?: TokenDocument,
  ): RegionActionResult[] {
    const results: RegionActionResult[] = [];

    for (const b of region.behaviors) {
      if (b.disabled || !b.events.includes(event)) continue;

      switch (b.type) {
        case 'elevation': {
          if (!token) break;
          const nextElevation =
            b.mode === 'add' ? token.elevation + b.targetElevation : b.targetElevation;
          const res: RegionActionResult = {
            regionId: region.id,
            behaviorId: b.id,
            behaviorType: 'elevation',
            event,
            tokenId: token.id,
            newElevation: nextElevation,
          };
          results.push(res);
          this.bus.emit('region:elevationChanged', {
            regionId: region.id,
            tokenId: token.id,
            previousElevation: token.elevation,
            nextElevation,
          });
          this.bus.emit('region:action', res);
          break;
        }

        case 'teleport': {
          if (!token) break;
          const teleportTarget = {
            sceneId: b.destinationSceneId,
            regionUuid: b.destinationRegionUuid,
            x: b.destinationX,
            y: b.destinationY,
            elevation: b.destinationElevation,
            confirm: b.confirm,
          };
          const res: RegionActionResult = {
            regionId: region.id,
            behaviorId: b.id,
            behaviorType: 'teleport',
            event,
            tokenId: token.id,
            teleportTarget,
          };
          results.push(res);
          this.bus.emit('region:teleport', {
            regionId: region.id,
            tokenId: token.id,
            ...teleportTarget,
          });
          this.bus.emit('region:action', res);
          break;
        }

        case 'pauseGame': {
          if (b.once && this.firedOnceBehaviors.has(b.id)) break;
          if (b.once) this.firedOnceBehaviors.add(b.id);
          const res: RegionActionResult = {
            regionId: region.id,
            behaviorId: b.id,
            behaviorType: 'pauseGame',
            event,
            tokenId: token?.id,
            pauseRequested: true,
          };
          results.push(res);
          this.bus.emit('region:pauseGame', {
            regionId: region.id,
            behaviorId: b.id,
            tokenId: token?.id,
          });
          this.bus.emit('region:action', res);
          break;
        }

        case 'notify': {
          const notification = {
            message: b.message,
            journalEntryId: b.journalEntryId,
            journalPageId: b.journalPageId,
            gmOnly: b.gmOnly,
          };
          const res: RegionActionResult = {
            regionId: region.id,
            behaviorId: b.id,
            behaviorType: 'notify',
            event,
            tokenId: token?.id,
            notification,
          };
          results.push(res);
          this.bus.emit('region:notify', {
            regionId: region.id,
            tokenId: token?.id,
            ...notification,
          });
          this.bus.emit('region:action', res);
          break;
        }

        case 'applyEffect': {
          if (!token || !b.effectUuid) break;
          let map = this.appliedEffectsByToken.get(token.id);
          if (!map) {
            map = new Map();
            this.appliedEffectsByToken.set(token.id, map);
          }
          map.set(b.id, b.effectUuid);
          const res: RegionActionResult = {
            regionId: region.id,
            behaviorId: b.id,
            behaviorType: 'applyEffect',
            event,
            tokenId: token.id,
            appliedEffectUuid: b.effectUuid,
          };
          results.push(res);
          this.bus.emit('region:effectApplied', {
            regionId: region.id,
            tokenId: token.id,
            effectUuid: b.effectUuid,
          });
          this.bus.emit('region:action', res);
          break;
        }

        case 'executeMacro': {
          const macroRequest = { macroId: b.macroId, script: b.script };
          const res: RegionActionResult = {
            regionId: region.id,
            behaviorId: b.id,
            behaviorType: 'executeMacro',
            event,
            tokenId: token?.id,
            macroRequest,
          };
          results.push(res);
          this.bus.emit('region:macro', {
            regionId: region.id,
            tokenId: token?.id,
            ...macroRequest,
          });
          this.bus.emit('region:action', res);
          break;
        }

        case 'custom': {
          const customRequest = { handlerId: b.handlerId, config: structuredClone(b.config) };
          const res: RegionActionResult = {
            regionId: region.id,
            behaviorId: b.id,
            behaviorType: 'custom',
            event,
            tokenId: token?.id,
            customRequest,
          };
          results.push(res);
          this.bus.emit('region:custom', {
            regionId: region.id,
            tokenId: token?.id,
            ...customRequest,
          });
          this.bus.emit('region:action', res);
          break;
        }

        case 'movementCost':
        case 'darkness':
        case 'suppressWeather':
          // Passive spatial behaviors queried continuously by Ruler, Pathfinder, Lighting, Weather
          break;
      }
    }

    return results;
  }
}
