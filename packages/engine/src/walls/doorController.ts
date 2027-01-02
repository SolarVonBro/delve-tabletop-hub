import { EventBus, type Unsubscribe, type WallDocument } from '@delve/shared';
import { clamp, type Point } from '../math/index.js';
import { hasDoorPicture } from './doorPose.js';
import { getWallMidpoint } from './presets.js';

type DoorState = WallDocument['ds'];

/** What happens to a door; `test` = somebody tries a locked one. */
export type DoorSoundKind = 'open' | 'close' | 'lock' | 'unlock' | 'test';

export interface DoorSound {
  wallId: string;
  kind: DoorSoundKind;
  /** Set of sounds of the door. */
  sound: string | null;
  position: Point;
}

export interface DoorEventMap {
  /** The GM has opened, closed or locked a door on this canvas. */
  'door:stateChanged': { wallId: string; previousState: DoorState; nextState: DoorState };
  /** A player wants to open or close a door: the host decides. */
  'door:requested': { wallId: string; state: 'open' | 'closed' };
  'door:sound': DoorSound;
  [key: string]: unknown;
}

export interface DoorInteractionResult {
  handled: boolean;
  changed: boolean;
  wall: WallDocument | null;
}

interface DoorMotion {
  /** 0 = closed, 1 = open. */
  progress: number;
  target: number;
  durationMs: number;
}

/** A door that has nothing to show opens at once. */
const durationOf = (wall: WallDocument): number =>
  hasDoorPicture(wall) ? wall.animation.durationMs : 0;

const openness = (wall: WallDocument): number => (wall.ds === 'open' ? 1 : 0);

function soundOfChange(from: DoorState, to: DoorState): DoorSoundKind {
  if (to === 'locked') return 'lock';
  if (to === 'open') return 'open';
  return from === 'open' ? 'close' : 'unlock';
}

/** Opens, closes and locks doors, moves them smoothly and tells what is heard. */
export class DoorController {
  private readonly motions = new Map<string, DoorMotion>();
  private readonly bus = new EventBus<DoorEventMap>();

  on<K extends keyof DoorEventMap & string>(
    event: K,
    handler: (payload: DoorEventMap[K]) => void,
  ): Unsubscribe {
    return this.bus.on(event, handler);
  }

  get hasActiveAnimations(): boolean {
    for (const { progress, target } of this.motions.values()) if (progress !== target) return true;
    return false;
  }

  /** How far the door is open right now, eased for the eye. */
  getDoorProgress(wall: WallDocument): number {
    const progress = this.motions.get(wall.id)?.progress ?? openness(wall);
    return (1 - Math.cos(Math.PI * progress)) / 2;
  }

  /** Doors that stand differently from now on move there. */
  syncWalls(walls: readonly WallDocument[]): void {
    const alive = new Set<string>();
    for (const wall of walls) {
      // A secret door reaches the players as a wall that has only the picture of a door
      if (wall.door === 'none' && !hasDoorPicture(wall)) continue;
      alive.add(wall.id);
      const target = openness(wall);
      const durationMs = durationOf(wall);
      const motion = this.motions.get(wall.id);
      const progress = motion && durationMs > 0 ? motion.progress : target;
      this.motions.set(wall.id, { progress, target, durationMs });
    }
    for (const id of [...this.motions.keys()]) if (!alive.has(id)) this.motions.delete(id);
  }

  /**
   * A click on the icon of a door: the left button opens and closes, the right one (`lock`, only the
   * GM) locks and unlocks a closed door. A player cannot use a secret door and only asks for the rest.
   */
  interactWithDoor(
    wall: WallDocument,
    options: { isGm: boolean; lock?: boolean; silent?: boolean },
  ): DoorInteractionResult {
    const { isGm, lock = false, silent = false } = options;
    if (wall.door === 'none' || (!isGm && (lock || wall.door === 'secret'))) {
      return { handled: false, changed: false, wall: null };
    }
    const same: DoorInteractionResult = { handled: true, changed: false, wall };
    if (!isGm) {
      const state = wall.ds === 'open' ? 'closed' : 'open';
      this.bus.emit('door:requested', { wallId: wall.id, state });
      return same;
    }
    if (lock && wall.ds === 'open') return same;
    if (!lock && wall.ds === 'locked') {
      if (!silent) this.sound(wall, 'test');
      return same;
    }
    const changed: WallDocument = {
      ...structuredClone(wall),
      ds: lock
        ? wall.ds === 'locked'
          ? 'closed'
          : 'locked'
        : wall.ds === 'open'
          ? 'closed'
          : 'open',
    };
    this.bus.emit('door:stateChanged', {
      wallId: wall.id,
      previousState: wall.ds,
      nextState: changed.ds,
    });
    if (!silent) this.soundOf(wall.ds, changed);
    return { handled: true, changed: true, wall: changed };
  }

  /** The sound of a door that stood otherwise before. */
  soundOf(before: DoorState, wall: WallDocument): void {
    if (wall.door !== 'none' && wall.ds !== before)
      this.sound(wall, soundOfChange(before, wall.ds));
  }

  sound(wall: WallDocument, kind: DoorSoundKind): void {
    const position = getWallMidpoint(wall);
    this.bus.emit('door:sound', { wallId: wall.id, kind, sound: wall.doorSound, position });
  }

  /** Moves the doors on; `true` while one of them is still on its way. */
  update(deltaMs: number): boolean {
    for (const motion of this.motions.values()) {
      const { progress, target, durationMs } = motion;
      if (progress === target) continue;
      const step = durationMs > 0 ? Math.max(0, deltaMs) / durationMs : 1;
      motion.progress =
        target > progress ? clamp(progress + step, 0, 1) : clamp(progress - step, 0, 1);
    }
    return this.hasActiveAnimations;
  }
}
