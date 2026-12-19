import { EventBus, type Unsubscribe, type WallDocument } from '@delve/shared';
import { clamp, easeOutCubic, type Point } from '../math/index.js';
import { getWallMidpoint } from './presets.js';

export type DoorSoundEventKind = 'open' | 'close' | 'lock' | 'unlock' | 'locked-knock';

export interface DoorAnimationState {
  wallId: string;
  /** 0 = fully closed, 1 = fully open. */
  progress: number;
  target: number;
  durationMs: number;
  type: WallDocument['animation']['type'];
  flip: boolean;
}

export interface DoorEventMap {
  'door:stateChanged': {
    wallId: string;
    previousState: WallDocument['ds'];
    nextState: WallDocument['ds'];
  };
  'door:sound': {
    wallId: string;
    kind: DoorSoundEventKind;
    soundPath: string | null;
    position: Point;
  };
  [key: string]: unknown;
}

export interface DoorInteractionResult {
  handled: boolean;
  changed: boolean;
  wall: WallDocument | null;
  soundEvent?: DoorSoundEventKind;
}

/**
 * Manages door interactions (open/close/lock/unlock, secret doors, click/double-click),
 * smooth opening/closing animation state (0..1), and door sound notifications.
 */
export class DoorController {
  private readonly animations = new Map<string, DoorAnimationState>();
  private readonly bus = new EventBus<DoorEventMap>();

  on<K extends keyof DoorEventMap & string>(
    event: K,
    handler: (payload: DoorEventMap[K]) => void,
  ): Unsubscribe {
    return this.bus.on(event, handler);
  }

  get hasActiveAnimations(): boolean {
    for (const anim of this.animations.values()) {
      if (Math.abs(anim.progress - anim.target) > 1e-3) return true;
    }
    return false;
  }

  getDoorProgress(wall: WallDocument): number {
    const anim = this.animations.get(wall.id);
    if (anim) return anim.progress;
    return wall.ds === 'open' ? 1 : 0;
  }

  syncWalls(walls: readonly WallDocument[]): void {
    const liveIds = new Set<string>();
    for (const wall of walls) {
      if (wall.door === 'none') continue;
      liveIds.add(wall.id);
      const target = wall.ds === 'open' ? 1 : 0;
      const existing = this.animations.get(wall.id);
      if (!existing) {
        this.animations.set(wall.id, {
          wallId: wall.id,
          progress: target,
          target,
          durationMs: wall.animation.durationMs,
          type: wall.animation.type,
          flip: wall.animation.flip,
        });
      } else if (existing.target !== target) {
        existing.target = target;
        existing.durationMs = wall.animation.durationMs;
        existing.type = wall.animation.type;
        existing.flip = wall.animation.flip;
      }
    }
    for (const id of Array.from(this.animations.keys())) {
      if (!liveIds.has(id)) {
        this.animations.delete(id);
      }
    }
  }

  /**
   * Handles clicking a door icon:
   * - Single click (`toggleLock = false`): opens/closes unlocked doors; plays locked knock sound on locked doors.
   * - Right-click / GM lock toggle (`toggleLock = true`): toggles locked/closed state (GM only).
   * - Secret doors are non-interactive to players while closed/locked.
   */
  interactWithDoor(
    wall: WallDocument,
    options: { isGm: boolean; toggleLock?: boolean; instant?: boolean },
  ): DoorInteractionResult {
    if (wall.door === 'none') {
      return { handled: false, changed: false, wall: null };
    }
    if (wall.door === 'secret' && wall.ds !== 'open' && !options.isGm) {
      return { handled: false, changed: false, wall: null };
    }

    const pos = getWallMidpoint(wall);
    const prev = wall.ds;

    if (options.toggleLock) {
      if (!options.isGm) {
        return { handled: true, changed: false, wall };
      }
      const next: WallDocument['ds'] = prev === 'locked' ? 'closed' : 'locked';
      const updated: WallDocument = { ...structuredClone(wall), ds: next };
      const soundKind: DoorSoundEventKind = next === 'locked' ? 'lock' : 'unlock';
      this.startAnimation(updated, 0, options.instant);
      this.bus.emit('door:stateChanged', { wallId: wall.id, previousState: prev, nextState: next });
      this.bus.emit('door:sound', {
        wallId: wall.id,
        kind: soundKind,
        soundPath: wall.doorSound,
        position: pos,
      });
      return { handled: true, changed: true, wall: updated, soundEvent: soundKind };
    }

    if (prev === 'locked') {
      this.bus.emit('door:sound', {
        wallId: wall.id,
        kind: 'locked-knock',
        soundPath: wall.doorSound,
        position: pos,
      });
      return { handled: true, changed: false, wall, soundEvent: 'locked-knock' };
    }

    const next: WallDocument['ds'] = prev === 'open' ? 'closed' : 'open';
    const updated: WallDocument = { ...structuredClone(wall), ds: next };
    const soundKind: DoorSoundEventKind = next === 'open' ? 'open' : 'close';
    this.startAnimation(updated, next === 'open' ? 1 : 0, options.instant);

    this.bus.emit('door:stateChanged', { wallId: wall.id, previousState: prev, nextState: next });
    this.bus.emit('door:sound', {
      wallId: wall.id,
      kind: soundKind,
      soundPath: wall.doorSound,
      position: pos,
    });
    return { handled: true, changed: true, wall: updated, soundEvent: soundKind };
  }

  /**
   * Advances smooth door opening/closing animations. Returns true while any door is still moving.
   */
  update(deltaMs: number): boolean {
    const dt = Math.max(0, deltaMs);
    let anyActive = false;

    for (const anim of this.animations.values()) {
      if (Math.abs(anim.progress - anim.target) <= 1e-3) {
        anim.progress = anim.target;
        continue;
      }
      if (anim.durationMs <= 0 || anim.type === 'none') {
        anim.progress = anim.target;
        continue;
      }

      const step = dt / anim.durationMs;
      if (anim.progress < anim.target) {
        anim.progress = clamp(anim.progress + step, 0, anim.target);
      } else {
        anim.progress = clamp(anim.progress - step, anim.target, 1);
      }
      if (Math.abs(anim.progress - anim.target) > 1e-3) {
        anyActive = true;
      } else {
        anim.progress = anim.target;
      }
    }

    return anyActive;
  }

  /**
   * Computes eased visual endpoints of a door leaf during swing or slide animation.
   */
  getAnimatedDoorSegment(wall: WallDocument): [number, number, number, number] {
    const [x1, y1, x2, y2] = wall.c;
    const raw = this.getDoorProgress(wall);
    if (raw <= 1e-3 || wall.animation.type === 'none') {
      return [x1, y1, x2, y2];
    }

    const t = easeOutCubic(raw);
    const dx = x2 - x1;
    const dy = y2 - y1;

    if (wall.animation.type === 'slide') {
      const sign = wall.animation.flip ? -1 : 1;
      const shiftX = dx * 0.9 * t * sign;
      const shiftY = dy * 0.9 * t * sign;
      return [x1 + shiftX, y1 + shiftY, x2 + shiftX, y2 + shiftY];
    }

    if (wall.animation.type === 'swing') {
      const angle = (wall.animation.flip ? -1 : 1) * (Math.PI * 0.5) * t;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      return [x1, y1, x1 + dx * cos - dy * sin, y1 + dx * sin + dy * cos];
    }

    // ascend / descend: shrinks leaf thickness visually
    const scale = 1 - 0.85 * t;
    return [x1, y1, x1 + dx * scale, y1 + dy * scale];
  }

  private startAnimation(wall: WallDocument, target: number, instant = false): void {
    const existing = this.animations.get(wall.id);
    const startProgress =
      instant || wall.animation.durationMs <= 0 ? target : (existing?.progress ?? 1 - target);
    this.animations.set(wall.id, {
      wallId: wall.id,
      progress: startProgress,
      target,
      durationMs: wall.animation.durationMs,
      type: wall.animation.type,
      flip: wall.animation.flip,
    });
  }
}
