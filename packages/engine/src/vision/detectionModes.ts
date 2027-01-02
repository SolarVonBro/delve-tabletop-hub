import type { TokenDocument } from '@delve/shared';
import type { Point } from '../math/index.js';
import { segmentIntersectSegment, type WallBvh } from '../walls/bvh.js';
import { getEffectiveWallRestriction, thresholdReach } from '../walls/presets.js';
import { headingDegToMathRad, pointInVisibilityPolygon } from './visibilityPolygon.js';

export type DetectionModeId = TokenDocument['detectionModes'][number]['id'];

export interface DarknessZoneInput {
  x: number;
  y: number;
  radius: number;
  elevation: number;
  /** PF2e-compatible magical darkness rank (0 = non-magical darkness, 1..10 = magical darkness). */
  darknessRank: number;
  /** Its edge: nobody sees past it who does not see in the darkness itself. */
  outline?: Float32Array;
}

export interface IlluminatedPointState {
  /** 0 = pitch black, 0.5 = dim light, 1 = bright light. */
  lightLevel: number;
  /** Highest True Darkness rank covering the point (0 if none). */
  darknessRank: number;
  /** True if point is inside an active True Darkness source. */
  inDarknessSource: boolean;
}

export interface TokenDetectionResult {
  tokenId: string;
  visible: boolean;
  /** 'precise' = clearly seen; 'imprecise' = sensed (tremorsense/scent pulse); 'hidden' = unseen. */
  precision: 'precise' | 'imprecise' | 'hidden';
  /** Which sense detected the target. */
  detectedBy: DetectionModeId | null;
  /** True when target is perceived via monochrome darkvision (renders B&W shader/tint). */
  monochrome: boolean;
}

export interface DetectionEvaluationContext {
  bvh: WallBvh;
  gridSize: number;
  gridDistance: number;
  /** Light everywhere in the scene (`ambientLightLevel`). */
  ambientLevel: number;
  darknessZones: readonly DarknessZoneInput[];
  /** Optional light level evaluator at any world point. */
  evaluateIllumination?: (point: Point, elevation: number) => IlluminatedPointState;
}

function unitsToPixels(units: number | null, gridSize: number, gridDistance: number): number {
  if (units === null) return Infinity;
  if (units <= 0) return 0;
  return (units / Math.max(0.1, gridDistance)) * gridSize;
}

export function hasTokenStatus(token: TokenDocument, statusName: string): boolean {
  const lower = statusName.toLowerCase();
  return token.statusEffects.some((s) => s.toLowerCase().split(':')[0] === lower);
}

/** Half of the longer side of a token, in pixels. */
export function tokenRadius(
  token: Pick<TokenDocument, 'width' | 'height'>,
  gridSize: number,
): number {
  return Math.max(token.width, token.height) * gridSize * 0.5;
}

/** Blinded condition or the `blindness` vision mode: no sight beyond the token's own space. */
export function isTokenBlinded(token: TokenDocument): boolean {
  return token.sight.visionMode === 'blindness' || hasTokenStatus(token, 'blinded');
}

/** Whether the token sees in and through a darkness of this rank. */
export function piercesDarkness(token: TokenDocument, rank: number): boolean {
  if (!token.sight.enabled || isTokenBlinded(token)) return false;
  const has = (id: DetectionModeId): boolean =>
    token.detectionModes.some((mode) => mode.enabled && mode.id === id);
  if (has('greaterDarkvision')) return true;
  const { visionMode } = token.sight;
  return (
    rank < 1 && (visionMode === 'darkvision' || visionMode === 'monochromatic' || has('darkvision'))
  );
}

/** How far (units of the scene) the token sees where there is no light. */
export function sightRangeOf(token: TokenDocument): number {
  const ranges = token.detectionModes
    .filter(({ id, enabled }) => enabled && (id === 'darkvision' || id === 'greaterDarkvision'))
    .map(({ range }) => range ?? Infinity);
  return Math.max(token.sight.range ?? Infinity, ...ranges);
}

/** Whether the darkness lies between the two points, neither counting as inside at `to`. */
function crossesOutline(outline: Float32Array, from: Point, to: Point): boolean {
  if (pointInVisibilityPolygon(to, outline)) return false;
  for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
    if (
      segmentIntersectSegment(from, to, outline[j]!, outline[j + 1]!, outline[i]!, outline[i + 1]!)
    ) {
      return true;
    }
  }
  return false;
}

function isWithinCone(
  origin: Point,
  target: Point,
  rotationDeg: number,
  angleDeg: number,
): boolean {
  if (angleDeg >= 359.9) return true;
  const targetAngle = Math.atan2(target.y - origin.y, target.x - origin.x);
  const centerAngle = headingDegToMathRad(rotationDeg);
  let diff = targetAngle - centerAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= (angleDeg * 0.5 * Math.PI) / 180 + 1e-5;
}

/**
 * Tests direct line-of-sight / line-of-effect between two points through the Wall BVH,
 * honoring normal, one-way, terrain (pass 1st, block 2nd) and threshold walls (windows), and elevation.
 */
export function hasLineOfSense(
  bvh: WallBvh,
  from: Point,
  to: Point,
  channel: 'move' | 'sight' | 'light' | 'sound',
  elevation = 0,
  /** Radius of the token at `from`: thresholds of walls count from its edge. */
  externalRadius = 0,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return true;

  const hits = bvh.raycastAll(
    from,
    { x: dx / dist, y: dy / dist },
    dist - 0.5,
    (entry) => getEffectiveWallRestriction(entry.wall, channel, from, elevation) !== 'none',
  );

  let limitedCount = 0;
  for (const hit of hits) {
    const restriction = getEffectiveWallRestriction(hit.entry.wall, channel, from, elevation);
    if (restriction === 'normal') return false;
    if (restriction === 'proximity' || restriction === 'distance') {
      const reach = thresholdReach(hit.entry.wall, channel, from, bvh.unitPx, externalRadius);
      if (reach < dist) return false;
      continue;
    }
    if (restriction === 'limited') {
      limitedCount += 1;
      if (limitedCount >= 2) return false;
    }
  }
  return true;
}

/**
 * Evaluates whether `observer` can detect `target` across all enabled Detection Modes:
 * basicSight, lowLightVision, darkvision (monochrome), greaterDarkvision (pierces magical darkness!),
 * tremorsense (through walls on shared elevation), scent, truesight, seeInvisibility, blindsight.
 */
export function evaluateTokenDetection(
  observer: TokenDocument,
  target: TokenDocument,
  ctx: DetectionEvaluationContext,
): TokenDetectionResult {
  if (observer.id === target.id) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'precise',
      detectedBy: 'basicSight',
      monochrome: false,
    };
  }

  // GM-hidden tokens are never detected by players' token senses
  if (target.hidden) {
    return {
      tokenId: target.id,
      visible: false,
      precision: 'hidden',
      detectedBy: null,
      monochrome: false,
    };
  }

  const obsCenter: Point = {
    x: observer.x + observer.width * ctx.gridSize * 0.5,
    y: observer.y + observer.height * ctx.gridSize * 0.5,
  };
  const tgtCenter: Point = {
    x: target.x + target.width * ctx.gridSize * 0.5,
    y: target.y + target.height * ctx.gridSize * 0.5,
  };
  const distPx = Math.hypot(tgtCenter.x - obsCenter.x, tgtCenter.y - obsCenter.y);

  const isObserverBlinded = isTokenBlinded(observer);
  const isObserverDeafened = hasTokenStatus(observer, 'deafened');
  const isTargetInvisible = hasTokenStatus(target, 'invisible');
  const isTargetHidden = hasTokenStatus(target, 'hidden');
  const isTargetUndetected =
    hasTokenStatus(target, 'undetected') || hasTokenStatus(target, 'unnoticed');
  const isTargetFlying =
    hasTokenStatus(target, 'flying') || target.elevation !== observer.elevation;

  // Illumination & darkness state at target
  const illum: IlluminatedPointState = ctx.evaluateIllumination
    ? ctx.evaluateIllumination(tgtCenter, target.elevation)
    : computeDefaultPointIllumination(tgtCenter, target.elevation, ctx);

  // Build effective detection modes list (always include basicSight/lightPerception if sight.enabled & not blinded)
  const modes = new Map<DetectionModeId, number>();
  if (observer.sight.enabled && !isObserverBlinded) {
    const basicRangePx = unitsToPixels(observer.sight.range, ctx.gridSize, ctx.gridDistance);
    modes.set('basicSight', basicRangePx);
    modes.set('lightPerception', Infinity);
    if (
      observer.sight.visionMode === 'darkvision' ||
      observer.sight.visionMode === 'monochromatic'
    ) {
      modes.set('darkvision', basicRangePx);
    }
    if (observer.sight.visionMode === 'lightAmplification') {
      modes.set('lowLightVision', Infinity);
    }
  }
  for (const mode of observer.detectionModes) {
    if (!mode.enabled) continue;
    if (
      isObserverBlinded &&
      (mode.id === 'basicSight' ||
        mode.id === 'lightPerception' ||
        mode.id === 'lowLightVision' ||
        mode.id === 'darkvision' ||
        mode.id === 'greaterDarkvision' ||
        mode.id === 'seeInvisibility' ||
        mode.id === 'truesight' ||
        mode.id === 'seeAll')
    ) {
      continue;
    }
    if (isObserverDeafened && mode.id === 'hearing') continue;
    modes.set(mode.id, unitsToPixels(mode.range, ctx.gridSize, ctx.gridDistance));
  }

  const inCone = isWithinCone(obsCenter, tgtCenter, observer.rotation, observer.sight.angle);
  let cachedSightLos: boolean | null = null;
  const checkSightLos = (): boolean => {
    if (cachedSightLos === null) {
      cachedSightLos = hasLineOfSense(
        ctx.bvh,
        obsCenter,
        tgtCenter,
        'sight',
        observer.elevation,
        tokenRadius(observer, ctx.gridSize),
      );
    }
    return cachedSightLos;
  };

  const isBehindDarkness = (): boolean =>
    ctx.darknessZones.some(
      ({ outline, darknessRank }) =>
        outline !== undefined &&
        !piercesDarkness(observer, darknessRank) &&
        crossesOutline(outline, obsCenter, tgtCenter),
    );

  // 0. Foundry Core seeAll / senseAll
  const seeAllRange = modes.get('seeAll');
  if (seeAllRange !== undefined && distPx <= seeAllRange && inCone && checkSightLos()) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'precise',
      detectedBy: 'seeAll',
      monochrome: false,
    };
  }
  const senseAllRange = modes.get('senseAll');
  if (senseAllRange !== undefined && distPx <= senseAllRange) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'imprecise',
      detectedBy: 'senseAll',
      monochrome: true,
    };
  }

  // 1. Truesight: pierces invisibility & darkness within range with LOS
  const truesightRange = modes.get('truesight');
  if (truesightRange !== undefined && distPx <= truesightRange && inCone && checkSightLos()) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'precise',
      detectedBy: 'truesight',
      monochrome: false,
    };
  }

  // 2. Blindsight: precise non-visual sense within range (ignores darkness & invisibility, blocked by solid walls)
  const blindsightRange = modes.get('blindsight');
  if (blindsightRange !== undefined && distPx <= blindsightRange && checkSightLos()) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'precise',
      detectedBy: 'blindsight',
      monochrome: true,
    };
  }

  // 3. Visual senses (blocked if target is undetected/unnoticed, hidden, or invisible without seeInvisibility)
  const canSeeInvisible =
    !isTargetInvisible ||
    (modes.get('seeInvisibility') !== undefined && distPx <= modes.get('seeInvisibility')!);

  if (
    !isTargetUndetected &&
    !isTargetHidden &&
    canSeeInvisible &&
    inCone &&
    checkSightLos() &&
    !isBehindDarkness()
  ) {
    // 3a. Greater Darkvision: sees through magical True Darkness AND ambient darkness!
    const greaterDvRange = modes.get('greaterDarkvision');
    if (greaterDvRange !== undefined && distPx <= greaterDvRange) {
      const monochrome = illum.inDarknessSource || illum.lightLevel < 0.5;
      return {
        tokenId: target.id,
        visible: true,
        precision: 'precise',
        detectedBy: isTargetInvisible ? 'seeInvisibility' : 'greaterDarkvision',
        monochrome,
      };
    }

    // Magical True Darkness (rank >= 1) blocks regular darkvision, low-light, and basic sight!
    const blockedByMagicalDarkness = illum.inDarknessSource && illum.darknessRank >= 1;

    if (!blockedByMagicalDarkness) {
      // 3b. Regular Darkvision: sees in ambient darkness & rank-0 darkness (monochrome when dark)
      const dvRange = modes.get('darkvision');
      if (dvRange !== undefined && distPx <= dvRange) {
        const monochrome = illum.inDarknessSource || illum.lightLevel < 0.5;
        return {
          tokenId: target.id,
          visible: true,
          precision: 'precise',
          detectedBy: isTargetInvisible ? 'seeInvisibility' : 'darkvision',
          monochrome,
        };
      }

      // 3c. Low-Light Vision: sees clearly in dim or bright light (not pitch dark)
      const llvRange = modes.get('lowLightVision');
      if (
        llvRange !== undefined &&
        distPx <= llvRange &&
        !illum.inDarknessSource &&
        illum.lightLevel >= 0.25
      ) {
        return {
          tokenId: target.id,
          visible: true,
          precision: 'precise',
          detectedBy: isTargetInvisible ? 'seeInvisibility' : 'lowLightVision',
          monochrome: false,
        };
      }

      // 3d. Light Perception needs light on the target, Basic Sight only that it is near enough
      const isLit = illum.lightLevel >= 0.25 && distPx <= (modes.get('lightPerception') ?? -1);
      if (!illum.inDarknessSource && (isLit || distPx <= (modes.get('basicSight') ?? -1))) {
        return {
          tokenId: target.id,
          visible: true,
          precision: 'precise',
          detectedBy: isTargetInvisible
            ? 'seeInvisibility'
            : isLit
              ? 'lightPerception'
              : 'basicSight',
          monochrome: false,
        };
      }
    }
  }

  // 4. Sense Invisibility (imprecise)
  const senseInvRange = modes.get('senseInvisibility');
  if (
    isTargetInvisible &&
    senseInvRange !== undefined &&
    distPx <= senseInvRange &&
    checkSightLos()
  ) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'imprecise',
      detectedBy: 'senseInvisibility',
      monochrome: true,
    };
  }

  // 5. Tremorsense / feelTremor (imprecise): detects non-flying targets on same surface EVEN THROUGH WALLS (blocked if undetected/unnoticed)
  const tremorRange = modes.get('feelTremor') ?? modes.get('tremorsense');
  if (
    !isTargetUndetected &&
    tremorRange !== undefined &&
    distPx <= tremorRange &&
    !isTargetFlying
  ) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'imprecise',
      detectedBy: modes.has('feelTremor') ? 'feelTremor' : 'tremorsense',
      monochrome: true,
    };
  }

  // 6. Hearing (imprecise): detects non-undetected/non-unnoticed creatures via sound LOS (PF2e perception/modes.ts)
  const hearingRange = modes.get('hearing');
  if (
    !isTargetUndetected &&
    !isObserverDeafened &&
    hearingRange !== undefined &&
    distPx <= hearingRange &&
    hasLineOfSense(ctx.bvh, obsCenter, tgtCenter, 'sound', observer.elevation)
  ) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'imprecise',
      detectedBy: 'hearing',
      monochrome: true,
    };
  }

  // 7. Scent (imprecise): detects creatures within range unless blocked by airtight sound walls
  const scentRange = modes.get('scent');
  if (
    !isTargetUndetected &&
    scentRange !== undefined &&
    distPx <= scentRange &&
    hasLineOfSense(ctx.bvh, obsCenter, tgtCenter, 'sound', observer.elevation)
  ) {
    return {
      tokenId: target.id,
      visible: true,
      precision: 'imprecise',
      detectedBy: 'scent',
      monochrome: true,
    };
  }

  return {
    tokenId: target.id,
    visible: false,
    precision: 'hidden',
    detectedBy: null,
    monochrome: false,
  };
}

function computeDefaultPointIllumination(
  point: Point,
  elevation: number,
  ctx: DetectionEvaluationContext,
): IlluminatedPointState {
  let highestDarknessRank = 0;
  let inDarknessSource = false;

  for (const dz of ctx.darknessZones) {
    if (Math.abs(dz.elevation - elevation) > 15) continue;
    if (Math.hypot(point.x - dz.x, point.y - dz.y) <= dz.radius) {
      inDarknessSource = true;
      if (dz.darknessRank > highestDarknessRank) {
        highestDarknessRank = dz.darknessRank;
      }
    }
  }

  return {
    lightLevel: inDarknessSource ? 0 : ctx.ambientLevel,
    darknessRank: highestDarknessRank,
    inDarknessSource,
  };
}

/** Senses that show the place itself, not only the creature in it. */
const SIGHT_MODES: ReadonlySet<DetectionModeId> = new Set([
  'basicSight',
  'lightPerception',
  'lowLightVision',
  'darkvision',
  'greaterDarkvision',
  'truesight',
  'seeAll',
]);

/** Whether a token sees a point of the scene (a door, a pin) at its own height. */
export function seesPoint(
  observer: TokenDocument,
  point: Point,
  ctx: DetectionEvaluationContext,
): boolean {
  const eyes = {
    ...observer,
    detectionModes: observer.detectionModes.filter(({ id }) => SIGHT_MODES.has(id)),
  };
  const target = { ...observer, id: '', ...point, width: 0, height: 0, hidden: false };
  return evaluateTokenDetection(eyes, { ...target, statusEffects: [] }, ctx).visible;
}
