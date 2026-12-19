import { Application, Graphics, type Texture } from 'pixi.js';
import type { GridType, PerformanceProfile, SceneDocument, StorageAdapter } from '@delve/shared';
import { CameraController } from '../camera/index.js';
import {
  calibrateGridFromTwoPoints,
  GridRenderer,
  type CalibrationResult,
  type GridConfig,
} from '../grid/index.js';
import { LayerStack } from '../layers/index.js';
import { clamp, normalizeRect, parseHexColor, type Point } from '../math/index.js';
import { PreferenceManager } from '../preferences/index.js';
import { OnDemandRenderScheduler, type RenderDiagnostics } from '../scheduler/index.js';
import {
  buildTilePyramidSpec,
  createProceduralBattlemapTileLoader,
  createStorageTileLoader,
  TilePyramidRenderer,
  TileStreamer,
  type TileLoader,
  type TilePyramidManifest,
} from '../tiles/index.js';
import {
  TokenLayerRenderer,
  TokenManager,
  type StatusIconLayout,
  type TokenResourceValue,
} from '../tokens/index.js';

export interface VttCanvasEngineOptions {
  container: HTMLElement;
  initialProfile?: PerformanceProfile;
  viewerId?: string;
  viewerColor?: string;
  isGm?: boolean;
  storage?: StorageAdapter;
  onDiagnostics?: (stats: RenderDiagnostics) => void;
  onGridCalibrated?: (result: CalibrationResult) => void;
}

/**
 * Top-level 2D VTT Canvas Engine powered by PixiJS v8 (WebGPU with WebGL2 auto-fallback).
 *
 * Strictly upholds Delve's low-spec PC invariants:
 * - Zero idle GPU/CPU render loop (Pixi ticker disabled; all rendering via OnDemandRenderScheduler).
 * - Automatic 512x512 LOD tile pyramid streaming + LRU VRAM eviction for maps > 2048px.
 * - Strict 15-layer RenderGroup z-order.
 * - Full PerformanceProfile enforcement ('ultra' | 'balanced' | 'eco').
 */
export class VttCanvasEngine {
  public readonly preferences: PreferenceManager;
  public readonly camera: CameraController;
  public readonly layers: LayerStack;
  public readonly tokens: TokenManager;
  public readonly scheduler: OnDemandRenderScheduler;

  private readonly container: HTMLElement;
  private readonly storage?: StorageAdapter;
  private readonly gridRenderer: GridRenderer;
  private readonly tileRenderer: TilePyramidRenderer;
  private readonly tokenRenderer: TokenLayerRenderer;
  private readonly calibrationOverlay: Graphics;
  private readonly onGridCalibrated?: (result: CalibrationResult) => void;

  private app: Application | null = null;
  private rendererType: 'webgpu' | 'webgl' | 'headless' = 'headless';
  private tileStreamer: TileStreamer<Texture> | null = null;
  private currentScene: SceneDocument | null = null;
  private currentGrid: GridConfig;
  private viewerId: string;
  private viewerColor: string;
  private isGm: boolean;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;

  // Input state
  private spacePressed = false;
  private isPanning = false;
  private lastPanScreen: Point = { x: 0, y: 0 };
  private isMarqueeSelecting = false;
  private calibrationMode = false;
  private calibrationStart: Point | null = null;
  private calibrationEnd: Point | null = null;
  private detachListeners: Array<() => void> = [];

  constructor(options: VttCanvasEngineOptions) {
    this.container = options.container;
    this.storage = options.storage;
    this.viewerId = options.viewerId ?? 'local-gm';
    this.viewerColor = options.viewerColor ?? '#c9b07a';
    this.isGm = options.isGm ?? true;
    this.onGridCalibrated = options.onGridCalibrated;

    this.preferences = new PreferenceManager(options.initialProfile ?? 'balanced');
    this.currentGrid = {
      type: 'square',
      size: 100,
      distance: 5,
      units: 'фт',
      color: '#c9b07a',
      alpha: 0.22,
      offsetX: 0,
      offsetY: 0,
      thickness: 1,
      diagonals: '5-10-5',
    };

    const rect = this.container.getBoundingClientRect();
    this.camera = new CameraController({
      viewportWidth: Math.max(1, rect.width || 1280),
      viewportHeight: Math.max(1, rect.height || 720),
      onChange: () => {
        this.scheduler.markDirty();
      },
    });

    this.layers = new LayerStack();
    this.gridRenderer = new GridRenderer();
    this.tileRenderer = new TilePyramidRenderer();
    this.tokenRenderer = new TokenLayerRenderer();
    this.calibrationOverlay = new Graphics();
    this.calibrationOverlay.label = 'delve-grid-calibrator';

    this.layers.getLayer('background').addChild(this.tileRenderer.view);
    this.layers.getLayer('grid').addChild(this.gridRenderer.view);
    this.layers.getLayer('tokens').addChild(this.tokenRenderer.tokensLayer);
    this.layers
      .getLayer('interface')
      .addChild(this.tokenRenderer.interfaceOverlay, this.calibrationOverlay);
    this.layers.applyViewerRole(this.isGm);

    this.tokens = new TokenManager({
      grid: this.currentGrid,
      profile: this.preferences.getProfile(),
      isGm: this.isGm,
    });
    this.tokens.on('tokens:changed', () => {
      this.syncAnimationLeases();
      this.scheduler.markDirty();
    });

    this.scheduler = new OnDemandRenderScheduler({
      onUpdate: (deltaMs) => this.stepAnimations(deltaMs),
      onRender: () => this.renderFrame(),
      maxContinuousFps: this.preferences.getConfig().animatedLightFps,
      getExternalStats: () => this.collectExternalStats(),
      onDiagnostics: options.onDiagnostics,
    });

    this.preferences.onChange(({ current }) => {
      this.applyPreferences(current.profile);
    });
  }

  /**
   * Initializes PixiJS v8 (WebGPU with automatic WebGL2 fallback) with ticker permanently stopped.
   */
  async init(): Promise<'webgpu' | 'webgl'> {
    if (this.destroyed) throw new Error('Engine already destroyed');
    if (this.app) return this.rendererType === 'webgpu' ? 'webgpu' : 'webgl';

    const cfg = this.preferences.getConfig();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
    const resolution = this.preferences.resolveResolution(dpr);
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || 1280));
    const height = Math.max(1, Math.floor(rect.height || 720));

    const app = new Application();
    const initOpts = {
      width,
      height,
      resolution,
      autoDensity: true,
      antialias: cfg.antialias,
      backgroundColor: 0x1c1c1e,
      autoStart: false,
      sharedTicker: false,
      powerPreference:
        cfg.profile === 'eco' ? ('low-power' as const) : ('high-performance' as const),
    };

    try {
      await app.init({ ...initOpts, preference: cfg.preferredRenderer });
    } catch {
      // Automatic fallback from WebGPU to WebGL2 on older GPUs / drivers
      await app.init({ ...initOpts, preference: 'webgl' });
    }

    // Enforce zero idle GPU loop invariant!
    app.ticker.autoStart = false;
    app.ticker.stop();

    // PixiJS v8 renderer.type: 1 = WEBGL, 2 = WEBGPU
    this.rendererType = app.renderer.type === 2 ? 'webgpu' : 'webgl';
    this.app = app;

    app.canvas.style.display = 'block';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    app.canvas.style.touchAction = 'none';
    this.container.appendChild(app.canvas);

    app.stage.addChild(this.layers.worldRoot);
    this.camera.setViewport(width, height);
    this.bindInputListeners(app.canvas);
    this.bindResizeObserver();

    this.scheduler.markDirty();
    return this.rendererType;
  }

  /**
   * Loads a VTT Scene document, initializes its 512x512 LOD tile pyramid streamer,
   * populates tokens, fits the camera, and renders on demand.
   */
  loadScene(
    scene: SceneDocument,
    options: {
      tileLoader?: TileLoader<Texture>;
      tileManifest?: TilePyramidManifest;
      resourcesByTokenId?: ReadonlyMap<string, TokenResourceValue[]>;
    } = {},
  ): void {
    this.currentScene = structuredClone(scene);
    this.currentGrid = { ...scene.grid };

    if (this.app) {
      this.app.renderer.background.color = parseHexColor(scene.background.color, 0x1c1c1e);
    }

    this.camera.setSceneDimensions(scene.width, scene.height, scene.padding);
    this.tokens.setGrid(this.currentGrid);
    this.tokens.setTokens(scene.tokens);
    if (options.resourcesByTokenId) {
      for (const [tokenId, res] of options.resourcesByTokenId.entries()) {
        this.tokens.setTokenResources(tokenId, res);
      }
    }

    this.tileStreamer?.destroy();
    this.tileRenderer.clear();

    const tileSize = scene.tilePyramid?.tileSize ?? 512;
    const spec =
      options.tileManifest?.spec ??
      buildTilePyramidSpec(
        scene.width,
        scene.height,
        tileSize,
        scene.tilePyramid?.format ?? 'webp',
      );

    const loader: TileLoader<Texture> =
      options.tileLoader ??
      (options.tileManifest && this.storage
        ? createStorageTileLoader(this.storage, options.tileManifest)
        : createProceduralBattlemapTileLoader(scene.width, scene.height));

    this.tileStreamer = new TileStreamer<Texture>({
      spec,
      loader,
      vramBudgetBytes: this.preferences.getConfig().tileVramBudgetBytes,
      onTileReady: () => {
        this.scheduler.markDirty();
      },
    });

    this.gridRenderer.invalidate();
    this.camera.fitToScene();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  setProfile(profile: PerformanceProfile): void {
    this.preferences.setProfile(profile);
  }

  setGrid(patch: Partial<GridConfig>): GridConfig {
    this.currentGrid = { ...this.currentGrid, ...patch };
    if (this.currentScene) {
      this.currentScene.grid = { ...this.currentGrid };
    }
    this.tokens.setGrid(this.currentGrid);
    this.gridRenderer.invalidate();
    this.scheduler.markDirty();
    return { ...this.currentGrid };
  }

  setGridType(type: GridType): void {
    this.setGrid({ type });
  }

  setViewerIsGm(isGm: boolean): void {
    this.isGm = isGm;
    this.layers.applyViewerRole(isGm);
    this.tokens.setViewerIsGm(isGm);
    this.scheduler.markDirty();
  }

  setStatusIconLayout(layout: StatusIconLayout): void {
    this.tokens.setStatusIconLayout(layout);
    this.scheduler.markDirty();
  }

  setCalibrationMode(enabled: boolean): void {
    this.calibrationMode = enabled;
    this.calibrationStart = null;
    this.calibrationEnd = null;
    this.calibrationOverlay.clear();
    this.scheduler.markDirty();
  }

  fitToScene(): void {
    this.camera.fitToScene();
    this.scheduler.markDirty();
  }

  flyToToken(tokenId: string, targetScale?: number): boolean {
    const token = this.tokens.getToken(tokenId);
    if (!token) return false;
    const w = token.width * this.currentGrid.size;
    const h = token.height * this.currentGrid.size;
    this.camera.flyTo({
      x: token.x + w * 0.5,
      y: token.y + h * 0.5,
      scale: targetScale ?? Math.max(0.85, this.camera.getState().scale),
      durationMs: 380,
    });
    this.scheduler.acquireLease('camera-fly');
    this.scheduler.markDirty();
    return true;
  }

  toggleTargetSelected(): void {
    for (const id of this.tokens.getSelectedIds()) {
      this.tokens.toggleTarget(id, this.viewerId, this.viewerColor, true);
    }
  }

  getDiagnostics(): RenderDiagnostics {
    return this.scheduler.getDiagnostics();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    for (const detach of this.detachListeners) {
      detach();
    }
    this.detachListeners = [];
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.scheduler.destroy();
    this.tileStreamer?.destroy();
    this.tileRenderer.destroy();
    this.gridRenderer.destroy();
    this.tokenRenderer.destroy();
    this.calibrationOverlay.destroy();
    this.layers.destroy();

    if (this.app) {
      const canvas = this.app.canvas;
      this.app.destroy(true, { children: true, texture: false });
      canvas.remove();
      this.app = null;
    }
  }

  // -------------------------------------------------------------------------
  // Internal Render & Lifecycle
  // -------------------------------------------------------------------------
  private applyPreferences(profile: PerformanceProfile): void {
    const cfg = this.preferences.getConfig();
    this.tokens.setProfile(profile);
    this.tileStreamer?.setVramBudget(cfg.tileVramBudgetBytes);
    this.scheduler.setMaxContinuousFps(cfg.animatedLightFps);

    if (this.app) {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
      const nextRes = this.preferences.resolveResolution(dpr);
      const rect = this.container.getBoundingClientRect();
      this.app.renderer.resize(
        Math.max(1, Math.floor(rect.width || 1280)),
        Math.max(1, Math.floor(rect.height || 720)),
        nextRes,
      );
    }

    this.syncAnimationLeases();
    this.gridRenderer.invalidate();
    this.scheduler.markDirty();
  }

  private syncAnimationLeases(): void {
    if (this.tokens.hasActiveTweens) {
      this.scheduler.acquireLease('token-tweens');
    } else {
      this.scheduler.releaseLease('token-tweens');
    }

    if (this.camera.isAnimating) {
      this.scheduler.acquireLease('camera-fly');
    } else {
      this.scheduler.releaseLease('camera-fly');
    }

    if (this.tokens.hasPlayingVideoTokens()) {
      this.scheduler.acquireLease('video-tokens');
    } else {
      this.scheduler.releaseLease('video-tokens');
    }
  }

  private stepAnimations(deltaMs: number): boolean {
    const camMoving = this.camera.update(deltaMs);
    if (!camMoving) {
      this.scheduler.releaseLease('camera-fly');
    }

    const tokensMoving = this.tokens.updateTweens(deltaMs);
    if (!tokensMoving) {
      this.scheduler.releaseLease('token-tweens');
    }

    return camMoving || tokensMoving;
  }

  private renderFrame(): void {
    if (!this.app || this.destroyed) return;

    const camState = this.camera.getState();
    const transform = this.camera.getStageTransform();
    this.layers.worldRoot.x = transform.x;
    this.layers.worldRoot.y = transform.y;
    this.layers.worldRoot.scale.set(transform.scale);

    const visibleBounds = this.camera.getVisibleWorldBounds(64);
    const cfg = this.preferences.getConfig();
    const resolution = this.app.renderer.resolution;

    if (this.tileStreamer) {
      const renderableTiles = this.tileStreamer.updateViewport(
        visibleBounds,
        camState.scale,
        resolution,
        cfg.lodBias,
      );
      this.tileRenderer.sync(renderableTiles);
    }

    if (this.currentScene) {
      this.gridRenderer.render(
        this.currentGrid,
        this.currentScene.width,
        this.currentScene.height,
        visibleBounds,
        camState.scale,
      );
    }

    this.tokenRenderer.sync({
      tokens: this.tokens.getVisibleTokensSorted(),
      visibleBounds,
      zoomIndependentScale: this.camera.getZoomIndependentScale(),
      isGm: this.isGm,
      statusLayout: this.tokens.iconLayout,
      marqueeRect: this.tokens.currentMarquee,
    });

    this.renderCalibrationOverlay();
    this.app.renderer.render(this.app.stage);
  }

  private renderCalibrationOverlay(): void {
    this.calibrationOverlay.clear();
    if (!this.calibrationMode || !this.calibrationStart || !this.calibrationEnd) return;
    const rect = normalizeRect(this.calibrationStart, this.calibrationEnd);
    const strokeW = clamp(2 * this.camera.getZoomIndependentScale(), 1.5, 5);
    this.calibrationOverlay.rect(rect.x, rect.y, rect.width, rect.height);
    this.calibrationOverlay.fill({ color: 0x5fb878, alpha: 0.16 });
    this.calibrationOverlay.stroke({ color: 0x5fb878, width: strokeW, alpha: 0.95 });
  }

  private collectExternalStats() {
    const tileStats = this.tileStreamer?.getStats();
    const cfg = this.preferences.getConfig();
    return {
      rendererType: this.rendererType,
      profile: cfg.profile,
      resolution: this.app?.renderer.resolution ?? 1,
      vramBytes: tileStats?.vramBytes ?? 0,
      vramBudgetBytes: tileStats?.vramBudgetBytes ?? cfg.tileVramBudgetBytes,
      visibleTiles: tileStats?.visibleTiles ?? 0,
      cachedTiles: tileStats?.cachedTiles ?? 0,
      // Estimated GPU draw calls: active tile sprites + 1 grid batch + visible token groups
      drawCalls:
        this.tileRenderer.activeSpriteCount +
        (this.currentGrid.type === 'gridless' ? 0 : 1) +
        this.tokenRenderer.visibleRenderedTokens,
      tokenCount: this.tokens.tokenCount,
      selectedTokenCount: this.tokens.getSelectedIds().length,
      targetedTokenCount: this.tokens.getTotalTargetedCount(),
    };
  }

  // -------------------------------------------------------------------------
  // Pointer, Wheel & Keyboard Controls
  // -------------------------------------------------------------------------
  private bindResizeObserver(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !this.app) return;
      const width = Math.max(1, Math.floor(entry.contentRect.width));
      const height = Math.max(1, Math.floor(entry.contentRect.height));
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
      const resolution = this.preferences.resolveResolution(dpr);
      this.app.renderer.resize(width, height, resolution);
      this.camera.setViewport(width, height);
      this.gridRenderer.invalidate();
      this.scheduler.markDirty();
    });
    this.resizeObserver.observe(this.container);
  }

  private bindInputListeners(canvas: HTMLCanvasElement): void {
    const getScreenPoint = (ev: PointerEvent | WheelEvent): Point => {
      const rect = canvas.getBoundingClientRect();
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    };

    const onContextMenu = (ev: MouseEvent) => {
      ev.preventDefault();
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const pt = getScreenPoint(ev);
      const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
      this.camera.zoomAtScreenPoint(factor, pt.x, pt.y);
    };

    const onPointerDown = (ev: PointerEvent) => {
      const screen = getScreenPoint(ev);
      const world = this.camera.screenToWorld(screen.x, screen.y);
      canvas.setPointerCapture?.(ev.pointerId);

      // Right-click, Middle-click, or Space + Left-click pans camera
      if (ev.button === 2 || ev.button === 1 || (ev.button === 0 && this.spacePressed)) {
        this.isPanning = true;
        this.lastPanScreen = screen;
        return;
      }

      if (ev.button !== 0) return;

      // 2-point Grid Calibration drag
      if (this.calibrationMode) {
        this.calibrationStart = world;
        this.calibrationEnd = world;
        this.scheduler.markDirty();
        return;
      }

      const hit = this.tokens.hitTestToken(world);
      if (hit) {
        if (ev.shiftKey) {
          this.tokens.selectToken(hit.id, true);
        } else {
          this.tokens.beginDrag(hit.id, world, false);
        }
      } else {
        if (!ev.shiftKey) {
          this.tokens.clearSelection();
        }
        this.isMarqueeSelecting = true;
        this.tokens.beginMarquee(world);
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const screen = getScreenPoint(ev);
      const world = this.camera.screenToWorld(screen.x, screen.y);

      if (this.isPanning) {
        this.camera.panByScreenDelta(
          screen.x - this.lastPanScreen.x,
          screen.y - this.lastPanScreen.y,
        );
        this.lastPanScreen = screen;
        return;
      }

      if (this.calibrationMode && this.calibrationStart) {
        this.calibrationEnd = world;
        this.scheduler.markDirty();
        return;
      }

      if (this.tokens.isDragging) {
        this.tokens.updateDrag(world, ev.shiftKey);
        return;
      }

      if (this.isMarqueeSelecting) {
        this.tokens.updateMarquee(world);
        return;
      }

      const hovered = this.tokens.hitTestToken(world);
      this.tokens.setHoveredToken(hovered?.id ?? null);
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (this.isPanning) {
        this.isPanning = false;
        return;
      }

      if (this.calibrationMode && this.calibrationStart && this.calibrationEnd) {
        try {
          const result = calibrateGridFromTwoPoints(
            this.calibrationStart,
            this.calibrationEnd,
            this.currentGrid.type,
          );
          this.setGrid(result);
          this.onGridCalibrated?.(result);
        } catch {
          // Ignore tiny accidental clicks
        }
        this.setCalibrationMode(false);
        return;
      }

      if (this.tokens.isDragging) {
        this.tokens.commitDrag(false);
        return;
      }

      if (this.isMarqueeSelecting) {
        this.isMarqueeSelecting = false;
        this.tokens.commitMarquee(ev.shiftKey);
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (ev.code === 'Space') {
        this.spacePressed = true;
        return;
      }

      if (ev.key === 'Escape') {
        if (this.calibrationMode) {
          this.setCalibrationMode(false);
          return;
        }
        if (this.isMarqueeSelecting) {
          this.isMarqueeSelecting = false;
          this.tokens.cancelMarquee();
          return;
        }
        this.tokens.cancelMovement();
        return;
      }

      if (ev.key === 't' || ev.key === 'T' || ev.key === 'е' || ev.key === 'Е') {
        this.toggleTargetSelected();
        return;
      }

      // Keyboard movement for selected tokens (smooth tweened!)
      const selected = this.tokens.getSelectedIds();
      if (selected.length > 0) {
        const step = this.currentGrid.size;
        let dx = 0;
        let dy = 0;
        if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') dx = -step;
        else if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') dx = step;
        else if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') dy = -step;
        else if (ev.key === 'ArrowDown' || ev.key === 's' || ev.key === 'S') dy = step;

        if (dx !== 0 || dy !== 0) {
          ev.preventDefault();
          for (const id of selected) {
            const doc = this.tokens.getToken(id);
            if (!doc) continue;
            this.tokens.moveToken(id, doc.x + dx, doc.y + dy, {
              animate: true,
              durationMs: 200,
              freeMove: ev.shiftKey,
            });
          }
          this.syncAnimationLeases();
          this.scheduler.markDirty();
        }
      }
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.code === 'Space') {
        this.spacePressed = false;
      }
    };

    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    this.detachListeners = [
      () => canvas.removeEventListener('contextmenu', onContextMenu),
      () => canvas.removeEventListener('wheel', onWheel),
      () => canvas.removeEventListener('pointerdown', onPointerDown),
      () => canvas.removeEventListener('pointermove', onPointerMove),
      () => canvas.removeEventListener('pointerup', onPointerUp),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
    ];
  }
}
