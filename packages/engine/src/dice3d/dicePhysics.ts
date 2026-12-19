import type { PerformanceProfile } from '@delve/shared';
import {
  DICE_THEME_PRESETS,
  getPolyhedronMesh,
  quatFromUnitVectors,
  quatMultiply,
  quatNormalize,
  quatRotateVec3,
  quatSlerp,
  vec3Dot,
  type Dice3dTheme,
  type Dice3dThemeId,
  type Dice3dType,
  type Quat,
  type Vec3,
} from './polyhedra.js';

export interface DiceRollSpec {
  type: Dice3dType;
  /** Cryptographic result computed by host `DiceEngine` — 3D physics converges strictly to this face! */
  targetValue: number;
  theme?: Dice3dThemeId;
  customColors?: Partial<Pick<Dice3dTheme, 'bodyColor' | 'edgeColor' | 'labelColor'>>;
}

export interface SimulatedDieBody {
  id: string;
  type: Dice3dType;
  targetValue: number;
  targetLabel: string;
  theme: Dice3dTheme;
  x: number;
  y: number;
  z: number; // height above tray floor
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  quat: Quat;
  targetQuat: Quat;
  wx: number;
  wy: number;
  wz: number;
  elapsedSec: number;
  settleDurationSec: number;
  settled: boolean;
}

export interface Dice3dTrayOptions {
  width?: number;
  height?: number;
  profile?: PerformanceProfile;
  defaultTheme?: Dice3dThemeId;
  /** How long settled dice stay visible before sleeping back to 0% GPU (default 1400 ms). */
  holdAfterSettleMs?: number;
  onBounce?: (dieId: string, impactSpeed: number) => void;
  onSettle?: (results: Array<{ type: Dice3dType; value: number }>) => void;
  onSleepChange?: (sleeping: boolean) => void;
}

const GRAVITY = -2400; // px/s^2
const UP_VECTOR: Vec3 = [0, 0, 1];

function resolveFaceForTarget(
  type: Dice3dType,
  targetValue: number,
): { normal: Vec3; label: string } {
  const mesh = getPolyhedronMesh(type);
  let match = mesh.faces.find((f) => f.value === targetValue);
  if (!match && type === 'd100') {
    const tens = targetValue === 100 ? 0 : Math.floor(targetValue / 10) * 10;
    match = mesh.faces.find((f) => f.value === tens);
  }
  const chosen = match ?? mesh.faces[0]!;
  return { normal: chosen.normal, label: chosen.label };
}

/**
 * Sleepable 3D Dice Physics Tray Controller:
 * - Lazy lifecycle: sleeps at 0% GPU/CPU when idle, wakes ONLY during a roll, sleeps after settling.
 * - Deterministic host-result convergence: rigid-body bounces smoothly SLERP-align so the EXACT
 *   face matching the host's cryptographic `targetValue` lands face-up!
 * - Automatic 2D fast-mode in `eco` PerformanceProfile (60 FPS on weak integrated GPUs).
 */
export class Dice3dTrayController {
  private width: number;
  private height: number;
  private profile: PerformanceProfile;
  private defaultTheme: Dice3dThemeId;
  private holdAfterSettleMs: number;

  private readonly onBounce?: (dieId: string, impactSpeed: number) => void;
  private readonly onSettle?: (results: Array<{ type: Dice3dType; value: number }>) => void;
  private readonly onSleepChange?: (sleeping: boolean) => void;

  private dice: SimulatedDieBody[] = [];
  private sleeping = true;
  private settledAtMs: number | null = null;
  private settleNotified = false;
  private nextId = 1;

  constructor(options: Dice3dTrayOptions = {}) {
    this.width = options.width ?? 960;
    this.height = options.height ?? 540;
    this.profile = options.profile ?? 'balanced';
    this.defaultTheme = options.defaultTheme ?? 'delve-brass';
    this.holdAfterSettleMs = options.holdAfterSettleMs ?? 1400;
    this.onBounce = options.onBounce;
    this.onSettle = options.onSettle;
    this.onSleepChange = options.onSleepChange;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(240, width);
    this.height = Math.max(180, height);
  }

  setProfile(profile: PerformanceProfile): void {
    this.profile = profile;
  }

  setDefaultTheme(theme: Dice3dThemeId): void {
    this.defaultTheme = theme;
  }

  getRenderMode(): '3d' | '2d' {
    return this.profile === 'eco' ? '2d' : '3d';
  }

  isSleeping(): boolean {
    return this.sleeping;
  }

  getDice(): readonly SimulatedDieBody[] {
    return this.dice;
  }

  /**
   * Wakes the tray and launches 3D (or 2D eco) dice targeting exact host roll values.
   */
  roll(specs: readonly DiceRollSpec[], seed = Date.now()): SimulatedDieBody[] {
    if (specs.length === 0) return [];

    const spawned: SimulatedDieBody[] = [];
    const baseRadius = Math.max(22, Math.min(34, Math.min(this.width, this.height) * 0.055));
    let rng = seed >>> 0 || 1;
    const rand = (): number => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 0xffffffff;
    };

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!;
      const preset = DICE_THEME_PRESETS[spec.theme ?? this.defaultTheme];
      const theme: Dice3dTheme = spec.customColors ? { ...preset, ...spec.customColors } : preset;
      const { normal, label } = resolveFaceForTarget(spec.type, spec.targetValue);
      const targetQuat = quatFromUnitVectors(normal, UP_VECTOR);

      // Spawn from left/bottom tray edge heading toward center with spread
      const spreadX = (i - (specs.length - 1) * 0.5) * (baseRadius * 2.4);
      const startX = Math.max(
        baseRadius + 16,
        Math.min(this.width - baseRadius - 16, this.width * 0.25 + spreadX),
      );
      const startY = Math.max(
        baseRadius + 16,
        Math.min(this.height - baseRadius - 16, this.height * 0.55 + (rand() - 0.5) * 140),
      );

      const settleDurationSec = this.profile === 'eco' ? 0.35 : 0.95 + rand() * 0.35;

      const die: SimulatedDieBody = {
        id: `die_${this.nextId++}`,
        type: spec.type,
        targetValue: spec.targetValue,
        targetLabel: label,
        theme,
        x: startX,
        y: startY,
        z: this.profile === 'eco' ? 20 : 140 + rand() * 80,
        vx: (this.width * 0.36 + (rand() - 0.3) * 260) * (this.profile === 'eco' ? 0.45 : 1),
        vy: (rand() - 0.5) * 320,
        vz: this.profile === 'eco' ? 0 : 120 + rand() * 140,
        radius: baseRadius,
        quat: quatNormalize([rand() - 0.5, rand() - 0.5, rand() - 0.5, rand() - 0.5]),
        targetQuat,
        wx: (rand() - 0.5) * 18,
        wy: (rand() - 0.5) * 18,
        wz: (rand() - 0.5) * 12,
        elapsedSec: 0,
        settleDurationSec,
        settled: false,
      };
      spawned.push(die);
    }

    this.dice = spawned;
    this.settledAtMs = null;
    this.settleNotified = false;
    if (this.sleeping) {
      this.sleeping = false;
      this.onSleepChange?.(false);
    }
    return spawned;
  }

  /**
   * Advances physics by `dtSec` (clamped to <= 0.05s for stability).
   * Returns `true` while awake/animating, `false` once the tray returns to 0% GPU sleep.
   */
  step(dtSec: number, nowMs = performance.now()): boolean {
    if (this.sleeping) return false;
    const dt = Math.max(0.001, Math.min(0.05, dtSec));

    let allSettled = true;
    const pad = 20;

    for (const d of this.dice) {
      d.elapsedSec += dt;
      if (d.settled) continue;

      // 1. Horizontal motion + damping + wall bounces
      d.x += d.vx * dt;
      d.y += d.vy * dt;

      if (d.x - d.radius < pad) {
        d.x = pad + d.radius;
        d.vx = Math.abs(d.vx) * 0.65;
        this.onBounce?.(d.id, Math.abs(d.vx));
      } else if (d.x + d.radius > this.width - pad) {
        d.x = this.width - pad - d.radius;
        d.vx = -Math.abs(d.vx) * 0.65;
        this.onBounce?.(d.id, Math.abs(d.vx));
      }

      if (d.y - d.radius < pad) {
        d.y = pad + d.radius;
        d.vy = Math.abs(d.vy) * 0.65;
        this.onBounce?.(d.id, Math.abs(d.vy));
      } else if (d.y + d.radius > this.height - pad) {
        d.y = this.height - pad - d.radius;
        d.vy = -Math.abs(d.vy) * 0.65;
        this.onBounce?.(d.id, Math.abs(d.vy));
      }

      // 2. Vertical gravity + floor bounce
      d.vz += GRAVITY * dt;
      d.z += d.vz * dt;
      if (d.z <= 0) {
        const impact = Math.abs(d.vz);
        d.z = 0;
        if (impact > 90) {
          d.vz = impact * 0.46;
          this.onBounce?.(d.id, impact);
        } else {
          d.vz = 0;
        }
        // Floor friction
        const damp = Math.exp(-4.2 * dt);
        d.vx *= damp;
        d.vy *= damp;
        d.wx *= damp;
        d.wy *= damp;
        d.wz *= damp;
      }

      // 3. Quaternion spin + deterministic convergence to host's `targetQuat` in final 45%
      const progress = Math.min(1, d.elapsedSec / d.settleDurationSec);
      if (progress < 0.55) {
        const dq: Quat = quatNormalize([d.wx * dt * 0.5, d.wy * dt * 0.5, d.wz * dt * 0.5, 1]);
        d.quat = quatNormalize(quatMultiply(dq, d.quat));
      } else {
        const alignT = Math.min(1, (progress - 0.55) / 0.45);
        const smooth = alignT * alignT * (3 - 2 * alignT);
        d.quat = quatSlerp(d.quat, d.targetQuat, Math.max(0.18, smooth));
      }

      if (progress >= 1) {
        d.z = 0;
        d.vx = 0;
        d.vy = 0;
        d.vz = 0;
        d.quat = [...d.targetQuat];
        d.settled = true;
      } else {
        allSettled = false;
      }
    }

    // Simple die-to-die elastic separation so dice never overlap on landing
    for (let i = 0; i < this.dice.length; i++) {
      for (let j = i + 1; j < this.dice.length; j++) {
        const a = this.dice[i]!;
        const b = this.dice[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const minDist = a.radius + b.radius + 6;
        if (dist < minDist) {
          const push = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const ny = dy / dist;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }

    if (allSettled) {
      if (!this.settleNotified) {
        this.settleNotified = true;
        this.settledAtMs = nowMs;
        this.onSettle?.(this.dice.map((d) => ({ type: d.type, value: d.targetValue })));
      }
      if (this.settledAtMs !== null && nowMs - this.settledAtMs >= this.holdAfterSettleMs) {
        this.sleep();
        return false;
      }
    }

    return true;
  }

  /**
   * Computes which polyhedron face is currently facing upward (`+Z`) for verification.
   */
  getTopFaceValue(die: SimulatedDieBody): number {
    const mesh = getPolyhedronMesh(die.type);
    let bestDot = -2;
    let bestVal = die.targetValue;
    for (const f of mesh.faces) {
      const worldNormal = quatRotateVec3(die.quat, f.normal);
      const dot = vec3Dot(worldNormal, UP_VECTOR);
      if (dot > bestDot) {
        bestDot = dot;
        bestVal = f.value;
      }
    }
    return bestVal;
  }

  sleep(): void {
    this.dice = [];
    this.settledAtMs = null;
    if (!this.sleeping) {
      this.sleeping = true;
      this.onSleepChange?.(true);
    }
  }
}
