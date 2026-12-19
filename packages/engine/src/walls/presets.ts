import { createDocument, type WallDocument } from '@delve/shared';
import type { Point } from '../math/index.js';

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
      // Allows movement, blocks sight/light/sound
      Object.assign(base, {
        move: 'none',
        sight: 'normal',
        light: 'normal',
        sound: 'normal',
        door: 'none',
      });
      break;
    case 'terrain':
      // Allows seeing past 1st terrain wall, blocks 2nd terrain wall
      Object.assign(base, {
        move: 'none',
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
        threshold: { light: 150, sight: 150, sound: null, attenuation: true },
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
 * Returns > 0 for left side (in screen-down Y coordinates: cross product), < 0 for right side, 0 on line.
 */
export function wallPointSide(wall: WallDocument, point: Point): number {
  const [x1, y1, x2, y2] = wall.c;
  return (x2 - x1) * (point.y - y1) - (y2 - y1) * (point.x - x1);
}

/**
 * Checks whether a one-way wall blocks rays originating from `origin`.
 * - `dir === 'both'`: always blocks from either side.
 * - `dir === 'left'`: blocks ONLY when observer is on the left side (`side > 0`).
 * - `dir === 'right'`: blocks ONLY when observer is on the right side (`side < 0`).
 */
export function wallBlocksFromSide(wall: WallDocument, origin: Point): boolean {
  if (wall.dir === 'both') return true;
  const side = wallPointSide(wall, origin);
  if (Math.abs(side) < 1e-6) return false;
  return wall.dir === 'left' ? side > 0 : side < 0;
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
): 'none' | 'normal' | 'limited' | 'proximity' {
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
 * Evaluates whether a proximity/window wall blocks a channel at a given distance from origin to hit point.
 * In Foundry V12/V13: proximity walls block when observer is FARTHER than threshold (or closer if negative).
 */
export function proximityWallBlocksAtDistance(
  wall: WallDocument,
  channel: SenseChannel,
  hitDistancePx: number,
): boolean {
  if (channel === 'move') return true;
  const threshold = wall.threshold[channel];
  if (threshold === null || threshold <= 0) {
    return true;
  }
  return hitDistancePx > threshold;
}

export function getWallMidpoint(wall: WallDocument): Point {
  const [x1, y1, x2, y2] = wall.c;
  return { x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5 };
}

export function getWallLength(wall: WallDocument): number {
  const [x1, y1, x2, y2] = wall.c;
  return Math.hypot(x2 - x1, y2 - y1);
}
