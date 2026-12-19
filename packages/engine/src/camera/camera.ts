import { clamp, easeInOutCubic, lerp, type Bounds, type Point } from '../math/index.js';

export interface CameraState {
  /** World X at the center of the viewport. */
  x: number;
  /** World Y at the center of the viewport. */
  y: number;
  /** Zoom scale (1.0 = 100%). */
  scale: number;
  viewportWidth: number;
  viewportHeight: number;
  sceneWidth: number;
  sceneHeight: number;
  padding: number;
  minScale: number;
  maxScale: number;
}

export interface CameraFlyToOptions {
  x: number;
  y: number;
  scale?: number;
  durationMs?: number;
}

export interface StageTransform {
  x: number;
  y: number;
  scale: number;
}

interface ActiveFlyTween {
  startX: number;
  startY: number;
  startScale: number;
  targetX: number;
  targetY: number;
  targetScale: number;
  elapsedMs: number;
  durationMs: number;
}

export interface CameraControllerOptions {
  viewportWidth?: number;
  viewportHeight?: number;
  sceneWidth?: number;
  sceneHeight?: number;
  padding?: number;
  minScale?: number;
  maxScale?: number;
  onChange?: (state: CameraState) => void;
}

/**
 * High-precision 2D VTT camera controller:
 * - Cursor-anchored smooth zooming
 * - Right-click / Spacebar panning with scene-padding bounds clamping
 * - Smooth cubic flyTo(target) tweening (yields cleanly to idle when finished)
 * - Zoom-independent UI scaling helper
 */
export class CameraController {
  private state: CameraState;
  private flyTween: ActiveFlyTween | null = null;
  private readonly onChange?: (state: CameraState) => void;

  constructor(options: CameraControllerOptions = {}) {
    const sceneWidth = options.sceneWidth ?? 4000;
    const sceneHeight = options.sceneHeight ?? 3000;
    this.state = {
      x: sceneWidth * 0.5,
      y: sceneHeight * 0.5,
      scale: 1,
      viewportWidth: options.viewportWidth ?? 1280,
      viewportHeight: options.viewportHeight ?? 720,
      sceneWidth,
      sceneHeight,
      padding: options.padding ?? 0.25,
      minScale: options.minScale ?? 0.1,
      maxScale: options.maxScale ?? 4.0,
    };
    this.onChange = options.onChange;
  }

  getState(): Readonly<CameraState> {
    return { ...this.state };
  }

  get isAnimating(): boolean {
    return this.flyTween !== null;
  }

  setViewport(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    if (w === this.state.viewportWidth && h === this.state.viewportHeight) return;
    this.state.viewportWidth = w;
    this.state.viewportHeight = h;
    this.clampPosition();
    this.notify();
  }

  setSceneDimensions(width: number, height: number, padding = this.state.padding): void {
    this.state.sceneWidth = Math.max(100, width);
    this.state.sceneHeight = Math.max(100, height);
    this.state.padding = clamp(padding, 0, 2);
    this.clampPosition();
    this.notify();
  }

  setPosition(x: number, y: number, scale?: number): void {
    this.cancelFly();
    this.state.x = x;
    this.state.y = y;
    if (scale !== undefined) {
      this.state.scale = clamp(scale, this.state.minScale, this.state.maxScale);
    }
    this.clampPosition();
    this.notify();
  }

  /**
   * Fits the entire scene comfortably into the current viewport.
   */
  fitToScene(marginPx = 48): void {
    this.cancelFly();
    const availW = Math.max(1, this.state.viewportWidth - marginPx * 2);
    const availH = Math.max(1, this.state.viewportHeight - marginPx * 2);
    const scale = Math.min(availW / this.state.sceneWidth, availH / this.state.sceneHeight);
    this.state.scale = clamp(scale, this.state.minScale, this.state.maxScale);
    this.state.x = this.state.sceneWidth * 0.5;
    this.state.y = this.state.sceneHeight * 0.5;
    this.clampPosition();
    this.notify();
  }

  /**
   * Translates screen-space drag delta (pixels) into world-space camera panning.
   */
  panByScreenDelta(deltaScreenX: number, deltaScreenY: number): void {
    if (deltaScreenX === 0 && deltaScreenY === 0) return;
    this.cancelFly();
    this.state.x -= deltaScreenX / this.state.scale;
    this.state.y -= deltaScreenY / this.state.scale;
    this.clampPosition();
    this.notify();
  }

  /**
   * Zooms smoothly toward a specific screen-space point (e.g., mouse cursor)
   * so the world coordinate beneath the cursor stays visually locked in place.
   */
  zoomAtScreenPoint(zoomMultiplier: number, screenX: number, screenY: number): void {
    if (!Number.isFinite(zoomMultiplier) || zoomMultiplier <= 0) return;
    this.cancelFly();

    const before = this.screenToWorld(screenX, screenY);
    const nextScale = clamp(
      this.state.scale * zoomMultiplier,
      this.state.minScale,
      this.state.maxScale,
    );
    if (nextScale === this.state.scale) return;

    this.state.scale = nextScale;
    const after = this.screenToWorld(screenX, screenY);
    this.state.x += before.x - after.x;
    this.state.y += before.y - after.y;
    this.clampPosition();
    this.notify();
  }

  /**
   * Smoothly animates camera center and optional zoom scale to a target world point (token/ping).
   */
  flyTo(options: CameraFlyToOptions): void {
    const targetScale =
      options.scale !== undefined
        ? clamp(options.scale, this.state.minScale, this.state.maxScale)
        : this.state.scale;
    const durationMs = options.durationMs ?? 380;

    const clampedTarget = this.clampPoint(options.x, options.y);
    if (durationMs <= 0) {
      this.cancelFly();
      this.state.x = clampedTarget.x;
      this.state.y = clampedTarget.y;
      this.state.scale = targetScale;
      this.notify();
      return;
    }

    this.flyTween = {
      startX: this.state.x,
      startY: this.state.y,
      startScale: this.state.scale,
      targetX: clampedTarget.x,
      targetY: clampedTarget.y,
      targetScale,
      elapsedMs: 0,
      durationMs,
    };
  }

  cancelFly(): void {
    this.flyTween = null;
  }

  /**
   * Advances any active flyTo tween. Returns true if camera moved and animation is still active.
   */
  update(deltaMs: number): boolean {
    if (!this.flyTween) return false;
    this.flyTween.elapsedMs += Math.max(0, deltaMs);
    const progress = clamp(this.flyTween.elapsedMs / this.flyTween.durationMs, 0, 1);
    const eased = easeInOutCubic(progress);

    this.state.x = lerp(this.flyTween.startX, this.flyTween.targetX, eased);
    this.state.y = lerp(this.flyTween.startY, this.flyTween.targetY, eased);
    this.state.scale = lerp(this.flyTween.startScale, this.flyTween.targetScale, eased);
    this.clampPosition();
    this.notify();

    if (progress >= 1) {
      this.flyTween = null;
      return false;
    }
    return true;
  }

  screenToWorld(screenX: number, screenY: number): Point {
    return {
      x: (screenX - this.state.viewportWidth * 0.5) / this.state.scale + this.state.x,
      y: (screenY - this.state.viewportHeight * 0.5) / this.state.scale + this.state.y,
    };
  }

  worldToScreen(worldX: number, worldY: number): Point {
    return {
      x: (worldX - this.state.x) * this.state.scale + this.state.viewportWidth * 0.5,
      y: (worldY - this.state.y) * this.state.scale + this.state.viewportHeight * 0.5,
    };
  }

  /**
   * Returns PixiJS container transform placing the world stage under the current camera.
   */
  getStageTransform(): StageTransform {
    return {
      x: this.state.viewportWidth * 0.5 - this.state.x * this.state.scale,
      y: this.state.viewportHeight * 0.5 - this.state.y * this.state.scale,
      scale: this.state.scale,
    };
  }

  /**
   * Returns world-space bounds currently visible inside the viewport (for strict culling).
   */
  getVisibleWorldBounds(marginWorld = 0): Bounds {
    const halfW = (this.state.viewportWidth * 0.5) / this.state.scale;
    const halfH = (this.state.viewportHeight * 0.5) / this.state.scale;
    return {
      minX: this.state.x - halfW - marginWorld,
      minY: this.state.y - halfH - marginWorld,
      maxX: this.state.x + halfW + marginWorld,
      maxY: this.state.y + halfH + marginWorld,
    };
  }

  /**
   * Computes a world-space scale multiplier that keeps UI elements (nameplates, pings, reticles)
   * constant in screen pixels regardless of camera zoom.
   */
  getZoomIndependentScale(minWorldScale = 0.25, maxWorldScale = 4): number {
    return clamp(1 / this.state.scale, minWorldScale, maxWorldScale);
  }

  private clampPoint(x: number, y: number): Point {
    const padX = this.state.sceneWidth * this.state.padding;
    const padY = this.state.sceneHeight * this.state.padding;
    return {
      x: clamp(x, -padX, this.state.sceneWidth + padX),
      y: clamp(y, -padY, this.state.sceneHeight + padY),
    };
  }

  private clampPosition(): void {
    const clamped = this.clampPoint(this.state.x, this.state.y);
    this.state.x = clamped.x;
    this.state.y = clamped.y;
  }

  private notify(): void {
    this.onChange?.(this.getState());
  }
}
