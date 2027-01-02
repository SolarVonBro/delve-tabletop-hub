import { createDocument, type WallDocument } from '@delve/shared';
import { clamp, type Point } from '../math/index.js';

export type WallPresetType =
  'normal' | 'invisible' | 'ethereal' | 'terrain' | 'window' | 'door' | 'secretDoor' | 'lockedDoor';

export type SenseChannel = 'move' | 'sight' | 'light' | 'sound';

export interface WallElevationFilter {
  elevation?: number;
}

/**
 * Creates a canonical WallDocument configured with Foundry V12/V13 parity presets
 * plus optional elevation range (wall height for multi-level maps).
 */
export function createWallFromPreset(
  preset: WallPresetType,
  coords: [number, number, number, number],
  overrides: Partial<WallDocument> = {},
  /** Units of the scene in a square: a window is seen through from two squares. */
  gridDistance = 5,
): WallDocument {
  const base: Partial<WallDocument> = { c: coords };

  switch (preset) {
    case 'normal':
      Object.assign(base, {
        move: 'normal',
        sight: 'normal',
        light: 'normal',
        sound: 'normal',
        door: 'none',
        ds: 'closed',
      });
      break;
    case 'invisible':
      // Blocks movement, allows sight/light/sound
      Object.assign(base, {
        move: 'normal',
        sight: 'none',
        light: 'none',
        sound: 'none',
        door: 'none',
      });
      break;
    case 'ethereal':
      // Allows movement and sound, blocks sight and light
      Object.assign(base, {
        move: 'none',
        sight: 'normal',
        light: 'normal',
        sound: 'none',
        door: 'none',
      });
      break;
    case 'terrain':
      // Allows seeing past 1st terrain wall, blocks 2nd terrain wall and movement
      Object.assign(base, {
        move: 'normal',
        sight: 'limited',
        light: 'limited',
        sound: 'limited',
        door: 'none',
      });
      break;
    case 'window':
      // Proximity wall: blocks sight/light beyond threshold distance, transparent when close
      Object.assign(base, {
        move: 'normal',
        sight: 'proximity',
        light: 'proximity',
        sound: 'normal',
        door: 'none',
        threshold: {
          light: gridDistance * 2,
          sight: gridDistance * 2,
          sound: null,
          attenuation: true,
        },
      });
      break;
    case 'door':
      Object.assign(base, {
        move: 'normal',
        sight: 'normal',
        light: 'normal',
        sound: 'normal',
        door: 'door',
        ds: 'closed',
      });
      break;
    case 'secretDoor':
      Object.assign(base, {
        move: 'normal',
        sight: 'normal',
        light: 'normal',
        sound: 'normal',
        door: 'secret',
        ds: 'closed',
      });
      break;
    case 'lockedDoor':
      Object.assign(base, {
        move: 'normal',
        sight: 'normal',
        light: 'normal',
        sound: 'normal',
        door: 'door',
        ds: 'locked',
      });
      break;
  }

  return createDocument('Wall', { ...base, ...overrides });
}

/**
 * Checks whether a wall segment occupies a given world elevation (for multi-level maps).
 * Null bounds mean infinite extent downwards or upwards.
 */
export function wallAppliesAtElevation(wall: WallDocument, elevation: number): boolean {
  const { bottom, top } = wall.elevation;
  if (bottom !== null && elevation < bottom) return false;
  if (top !== null && elevation >= top) return false;
  return true;
}

/**
 * Evaluates which side of a directed wall segment (x1,y1 -> x2,y2) an observer point lies on.
 * On the screen, for one who looks from the start of the wall to its end: < 0 to the left, > 0 to the
 * right, 0 on the line.
 */
export function wallPointSide(wall: WallDocument, point: Point): number {
  const [x1, y1, x2, y2] = wall.c;
  return (x2 - x1) * (point.y - y1) - (y2 - y1) * (point.x - x1);
}

/**
 * Checks whether a one-way wall blocks rays originating from `origin`.
 * - `dir === 'both'`: always blocks from either side.
 * - `dir === 'left'`: blocks ONLY rays that strike its left side.
 * - `dir === 'right'`: blocks ONLY rays that strike its right side.
 */
export function wallBlocksFromSide(wall: WallDocument, origin: Point): boolean {
  if (wall.dir === 'both') return true;
  const side = wallPointSide(wall, origin);
  if (Math.abs(side) < 1e-6) return false;
  return wall.dir === 'left' ? side < 0 : side > 0;
}

/**
 * Returns the effective blocking behavior of a wall for a given sense channel, origin, and elevation.
 * Open doors never block any channel.
 */
export function getEffectiveWallRestriction(
  wall: WallDocument,
  channel: SenseChannel,
  origin: Point,
  elevation = 0,
): WallDocument['sight'] {
  if (wall.door !== 'none' && wall.ds === 'open') {
    return 'none';
  }
  const restriction = wall[channel];
  if (restriction === 'none') return 'none';
  if (!wallAppliesAtElevation(wall, elevation)) return 'none';
  if (!wallBlocksFromSide(wall, origin)) return 'none';
  return restriction;
}

/**
 * How far from its origin a look, a light or a sound gets when its way crosses this wall with a
 * threshold: 0 = the wall stops it, `Infinity` = the wall does not hinder it.
 *
 * With "Threshold Attenuation" the wall lets through the more, the better the source stands: close to
 * a `proximity` wall, far from a `distance` one.
 */
export function thresholdReach(
  wall: WallDocument,
  channel: SenseChannel,
  origin: Point,
  /** Pixels in a unit of the scene. */
  unitPx: number,
  /** Radius of the token that looks or shines: distances count from its edge. */
  externalRadius = 0,
): number {
  if (channel === 'move') return 0;
  const threshold = (wall.threshold[channel] ?? 0) * unitPx;
  if (threshold <= 0) return 0;
  const near = wall[channel] === 'proximity';
  const inside = distanceToWall(wall, origin);
  const away = near ? Math.max(inside - externalRadius, 0) : inside + externalRadius;
  const share = away / threshold;
  if (!wall.threshold.attenuation) return (near ? share < 1 : share > 1) ? Infinity : 0;
  const open = near ? 1 - share : share;
  if (open <= 0) return 0;
  return open >= 1 ? Infinity : inside + (open / (2 * (1 - open))) * threshold;
}

/** From a point to the nearest point of the wall, in pixels. */
export function distanceToWall(wall: WallDocument, point: Point): number {
  const [x1, y1, x2, y2] = wall.c;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const t = length > 0 ? clamp(((point.x - x1) * dx + (point.y - y1) * dy) / length, 0, 1) : 0;
  return Math.hypot(point.x - x1 - dx * t, point.y - y1 - dy * t);
}

export function getWallMidpoint(wall: WallDocument): Point {
  const [x1, y1, x2, y2] = wall.c;
  return { x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5 };
}

export function getWallLength(wall: WallDocument): number {
  const [x1, y1, x2, y2] = wall.c;
  return Math.hypot(x2 - x1, y2 - y1);
}
