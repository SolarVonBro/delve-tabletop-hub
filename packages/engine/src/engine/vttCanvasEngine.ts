import { Application, Graphics, type Texture } from 'pixi.js';
import type {
  AmbientLightDocument,
  GridType,
  PerformanceProfile,
  SceneDocument,
  StorageAdapter,
  WallDocument,
} from '@delve/shared';
import { CameraController } from '../camera/index.js';
import { FogLayerRenderer, FogOfWarManager } from '../fog/index.js';
import {
  calibrateGridFromTwoPoints,
  GridRenderer,
  type CalibrationResult,
  type GridConfig,
} from '../grid/index.js';
import { LayerStack } from '../layers/index.js';
import {
  collectActiveLightSources,
  computeDayNightState,
  hasAnyAnimatedLight,
  LightingLayerRenderer,
  TOKEN_LIGHT_PRESETS,
  type DayNightState,
  type ResolvedLightSource,
} from '../lighting/index.js';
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
import {
  VisibilityWorkerClient,
  type ComputedLightPolygon,
  type VisibilityPolygonRequest,
} from '../vision/index.js';
import {
  createWallChain,
  DoorController,
  dragSharedVertex,
  snapWallPoint,
  WallLayerRenderer,
  type WallPresetType,
} from '../walls/index.js';

export type CanvasToolMode = 'select' | 'walls' | 'calibrate' | 'fogReveal' | 'fogHide';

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
 * - Off-main-thread Web Worker BVH + Sweep-Line Visibility Polygons + static light cache.
 * - Strict 15-layer RenderGroup z-order & full PerformanceProfile enforcement ('ultra' | 'balanced' | 'eco').
 */
export class VttCanvasEngine {
  public readonly preferences: PreferenceManager;
  public readonly camera: CameraController;
  public readonly layers: LayerStack;
  public readonly tokens: TokenManager;
  public readonly doors: DoorController;
  public readonly visibility: VisibilityWorkerClient;
  public readonly scheduler: OnDemandRenderScheduler;

  private readonly container: HTMLElement;
  private readonly storage?: StorageAdapter;
  private readonly gridRenderer: GridRenderer;
  private readonly tileRenderer: TilePyramidRenderer;
  private readonly tokenRenderer: TokenLayerRenderer;
  private readonly wallRenderer: WallLayerRenderer;
  private readonly lightingRenderer: LightingLayerRenderer;
  private readonly fogRenderer: FogLayerRenderer;
  private readonly calibrationOverlay: Graphics;
  private readonly onGridCalibrated?: (result: CalibrationResult) => void;

  private app: Application | null = null;
  private rendererType: 'webgpu' | 'webgl' | 'headless' = 'headless';
  private tileStreamer: TileStreamer<Texture> | null = null;
  private fogManager: FogOfWarManager | null = null;
  private currentScene: SceneDocument | null = null;
  private currentGrid: GridConfig;
  private walls: WallDocument[] = [];
  private ambientLights: AmbientLightDocument[] = [];
  private activeLightSources: ResolvedLightSource[] = [];
  private lightPolygonsById = new Map<string, ComputedLightPolygon>();
  private liveVisionPolygons: Float32Array[] = [];
  private activeDarknessPolygons: Float32Array[] = [];
  private globalDarkness = 0;
  private globalLightEnabled = false;
  private dayNightState: DayNightState | undefined;
  private fogEnabled = true;
  private visibilityDirty = false;
  private visibilityPending = false;
  private elapsedAnimTimeMs = 0;

  private viewerId: string;
  private viewerColor: string;
  private isGm: boolean;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;

  // Interactive tool & input state
  private toolMode: CanvasToolMode = 'select';
  private wallPreset: WallPresetType = 'normal';
  private wallDraftPoints: Point[] = [];
  private wallDraftCursor: Point | null = null;
  private wallDraftWelded = false;
  private draggingWallVertex: Point | null = null;
  private fogBrushRadiusPx = 180;
  private fogBrushCursor: Point | null = null;
  private isPaintingFog = false;

  private spacePressed = false;
  private isPanning = false;
  private lastPanScreen: Point = { x: 0, y: 0 };
  private isMarqueeSelecting = false;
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
    this.wallRenderer = new WallLayerRenderer();
    this.lightingRenderer = new LightingLayerRenderer();
    this.fogRenderer = new FogLayerRenderer();
    this.calibrationOverlay = new Graphics();
    this.calibrationOverlay.label = 'delve-grid-calibrator';

    this.layers.getLayer('background').addChild(this.tileRenderer.view);
    this.layers.getLayer('grid').addChild(this.gridRenderer.view);
    this.layers.getLayer('tokens').addChild(this.tokenRenderer.tokensLayer);
    this.layers.getLayer('walls').addChild(this.wallRenderer.wallsView);
    this.layers.getLayer('lighting').addChild(this.lightingRenderer.view);
    this.layers.getLayer('fog').addChild(this.fogRenderer.view);
    this.layers
      .getLayer('interface')
      .addChild(
        this.wallRenderer.doorControlsView,
        this.tokenRenderer.interfaceOverlay,
        this.fogRenderer.brushOverlay,
        this.calibrationOverlay,
      );
    this.layers.applyViewerRole(this.isGm);

    this.doors = new DoorController();
    this.visibility = new VisibilityWorkerClient();

    this.tokens = new TokenManager({
      grid: this.currentGrid,
      profile: this.preferences.getProfile(),
      isGm: this.isGm,
    });
    this.tokens.on('tokens:changed', ({ reason }) => {
      if (
        reason === 'dragMove' ||
        reason === 'dragCommit' ||
        reason === 'moveToken' ||
        reason === 'cancelMovement' ||
        reason === 'setTokens' ||
        reason === 'upsert' ||
        reason === 'remove' ||
        reason === 'hidden' ||
        reason === 'rotate'
      ) {
        this.scheduleVisibilityRecompute();
      }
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
      await app.init({ ...initOpts, preference: 'webgl' });
    }

    app.ticker.autoStart = false;
    app.ticker.stop();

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
   * syncs walls into the BVH Web Worker, sets up lighting & Fog of War, and renders on demand.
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
    this.walls = structuredClone(scene.walls);
    this.ambientLights = structuredClone(scene.lights);
    this.globalDarkness = scene.darkness;
    this.globalLightEnabled = scene.globalLight.enabled;
    this.fogEnabled = scene.fogExploration;

    if (this.app) {
      this.app.renderer.background.color = parseHexColor(scene.background.color, 0x1c1c1e);
    }

    this.camera.setSceneDimensions(scene.width, scene.height, scene.padding);
    this.doors.syncWalls(this.walls);
    this.fogManager = new FogOfWarManager({
      sceneId: scene.id,
      sceneWidth: scene.width,
      sceneHeight: scene.height,
      cellSize: 32,
      sharedFog: scene.sharedFog,
    });
    this.fogRenderer.invalidate();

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

    void this.visibility.syncWalls(this.walls).then(() => {
      if (!this.destroyed) {
        this.scheduleVisibilityRecompute();
      }
    });

    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  // -------------------------------------------------------------------------
  // Public Engine Controls (Phase 2 + Phase 3)
  // -------------------------------------------------------------------------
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
    this.scheduleVisibilityRecompute();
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
    this.fogRenderer.invalidate();
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  setStatusIconLayout(layout: StatusIconLayout): void {
    this.tokens.setStatusIconLayout(layout);
    this.scheduler.markDirty();
  }

  setToolMode(mode: CanvasToolMode): void {
    this.toolMode = mode;
    this.wallDraftPoints = [];
    this.wallDraftCursor = null;
    this.calibrationStart = null;
    this.calibrationEnd = null;
    this.calibrationOverlay.clear();
    if (mode !== 'fogReveal' && mode !== 'fogHide') {
      this.fogBrushCursor = null;
    }
    this.scheduler.markDirty();
  }

  setCalibrationMode(enabled: boolean): void {
    this.setToolMode(enabled ? 'calibrate' : 'select');
  }

  setWallPreset(preset: WallPresetType): void {
    this.wallPreset = preset;
  }

  getWalls(): WallDocument[] {
    return structuredClone(this.walls);
  }

  getLights(): AmbientLightDocument[] {
    return structuredClone(this.ambientLights);
  }

  async addWalls(newWalls: readonly WallDocument[]): Promise<void> {
    if (newWalls.length === 0) return;
    const cloned = newWalls.map((w) => structuredClone(w));
    this.walls.push(...cloned);
    this.doors.syncWalls(this.walls);
    await this.visibility.patchWalls(cloned, []);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  async toggleDoor(wallId: string, toggleLock = false): Promise<boolean> {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1) return false;
    const res = this.doors.interactWithDoor(this.walls[idx]!, {
      isGm: this.isGm,
      toggleLock,
    });
    if (!res.changed || !res.wall) return false;

    this.walls[idx] = res.wall;
    await this.visibility.patchWalls([res.wall], []);
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return true;
  }

  setGlobalDarkness(level: number): void {
    this.globalDarkness = clamp(level, 0, 1);
    this.dayNightState = undefined;
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  setWorldTime(worldTimeSeconds: number): DayNightState {
    const state = computeDayNightState(worldTimeSeconds);
    this.dayNightState = state;
    this.globalDarkness = state.darknessLevel;
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
    return state;
  }

  setGlobalLightEnabled(enabled: boolean): void {
    this.globalLightEnabled = enabled;
    this.scheduler.markDirty();
  }

  setFogEnabled(enabled: boolean): void {
    this.fogEnabled = enabled;
    this.fogRenderer.invalidate();
    this.scheduler.markDirty();
  }

  setSharedFog(shared: boolean): void {
    this.fogManager?.setSharedFog(shared);
    this.fogRenderer.invalidate();
    this.scheduler.markDirty();
  }

  setFogBrushRadius(radiusPx: number): void {
    this.fogBrushRadiusPx = clamp(radiusPx, 32, 600);
    this.scheduler.markDirty();
  }

  resetFog(): void {
    this.fogManager?.resetFog();
    this.fogRenderer.invalidate();
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  attachTokenLightPreset(tokenId: string, presetId: keyof typeof TOKEN_LIGHT_PRESETS): boolean {
    const preset = TOKEN_LIGHT_PRESETS[presetId];
    const doc = this.tokens.getToken(tokenId);
    if (!preset || !doc) return false;
    doc.light = {
      ...doc.light,
      ...preset.config,
      animation: preset.config.animation ?? doc.light.animation,
    };
    this.tokens.upsertToken(doc);
    this.scheduleVisibilityRecompute();
    return true;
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
    this.visibility.destroy();
    this.tileStreamer?.destroy();
    this.tileRenderer.destroy();
    this.gridRenderer.destroy();
    this.tokenRenderer.destroy();
    this.wallRenderer.destroy();
    this.lightingRenderer.destroy();
    this.fogRenderer.destroy();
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
  // Off-Main-Thread Visibility, Lighting & Fog Pipeline
  // -------------------------------------------------------------------------
  private scheduleVisibilityRecompute(): void {
    this.visibilityDirty = true;
    if (this.visibilityPending || this.destroyed) return;
    void this.runVisibilityPipeline();
  }

  private async runVisibilityPipeline(): Promise<void> {
    this.visibilityPending = true;
    try {
      while (this.visibilityDirty && !this.destroyed) {
        this.visibilityDirty = false;
        const visibleTokens = this.tokens.getVisibleTokensSorted().map((t) => ({
          ...t.document,
          x: t.renderX,
          y: t.renderY,
          rotation: t.renderRotation,
        }));

        const activeSources = collectActiveLightSources(
          this.ambientLights,
          visibleTokens,
          this.currentGrid,
          this.globalDarkness,
          this.isGm,
        );
        this.activeLightSources = activeSources;

        const lightResult = await this.visibility.computeLights(activeSources);
        if (this.destroyed) return;

        const nextPolys = new Map<string, ComputedLightPolygon>();
        const nextDarknessPolys: Float32Array[] = [];
        for (const p of lightResult.polygons) {
          nextPolys.set(p.id, p);
        }
        for (const src of activeSources) {
          if (src.negative) {
            const p = nextPolys.get(src.id);
            if (p) nextDarknessPolys.push(p.polygon);
          }
        }
        this.lightPolygonsById = nextPolys;
        this.activeDarknessPolygons = nextDarknessPolys;

        // Compute live vision polygons for sight-enabled tokens
        const visionRequests: Array<{ tokenId: string; request: VisibilityPolygonRequest }> = [];
        const fallbackVisionRadius = Math.max(
          this.currentGrid.size * 12,
          Math.min(this.currentScene?.width ?? 4000, 2400),
        );

        for (const tok of visibleTokens) {
          if (!tok.sight.enabled) continue;
          const radiusPx =
            tok.sight.range > 0
              ? (tok.sight.range / Math.max(0.1, this.currentGrid.distance)) * this.currentGrid.size
              : fallbackVisionRadius;
          visionRequests.push({
            tokenId: tok.id,
            request: {
              origin: {
                x: tok.x + tok.width * this.currentGrid.size * 0.5,
                y: tok.y + tok.height * this.currentGrid.size * 0.5,
              },
              radius: radiusPx,
              channel: 'sight',
              angle: tok.sight.angle,
              rotation: tok.rotation,
              elevation: tok.elevation,
            },
          });
        }

        const visionBatch = await this.visibility.computeVisionBatch(visionRequests);
        if (this.destroyed) return;

        this.liveVisionPolygons = visionBatch.results.map((r) => r.result.points);

        // Reveal persistent Fog of War from live vision polygons
        if (this.fogManager && this.fogEnabled) {
          for (const poly of this.liveVisionPolygons) {
            this.fogManager.revealPolygon(this.viewerId, poly);
          }
          this.fogRenderer.invalidate();
        }

        this.syncAnimationLeases();
        this.scheduler.markDirty();
      }
    } finally {
      this.visibilityPending = false;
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

    if (this.doors.hasActiveAnimations) {
      this.scheduler.acquireLease('door-animations');
    } else {
      this.scheduler.releaseLease('door-animations');
    }

    if (this.tokens.hasPlayingVideoTokens()) {
      this.scheduler.acquireLease('video-tokens');
    } else {
      this.scheduler.releaseLease('video-tokens');
    }

    // Eco profile guarantees ZERO animated light render loop!
    if (hasAnyAnimatedLight(this.activeLightSources, this.preferences.getProfile())) {
      this.scheduler.acquireLease('animated-lights');
    } else {
      this.scheduler.releaseLease('animated-lights');
    }
  }

  private stepAnimations(deltaMs: number): boolean {
    this.elapsedAnimTimeMs += deltaMs;

    const camMoving = this.camera.update(deltaMs);
    if (!camMoving) {
      this.scheduler.releaseLease('camera-fly');
    }

    const tokensMoving = this.tokens.updateTweens(deltaMs);
    if (tokensMoving) {
      this.scheduleVisibilityRecompute();
    } else {
      this.scheduler.releaseLease('token-tweens');
    }

    const doorsMoving = this.doors.update(deltaMs);
    if (!doorsMoving) {
      this.scheduler.releaseLease('door-animations');
    }

    return camMoving || tokensMoving || doorsMoving;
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
    const zoomUiScale = this.camera.getZoomIndependentScale();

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
      zoomIndependentScale: zoomUiScale,
      isGm: this.isGm,
      statusLayout: this.tokens.iconLayout,
      marqueeRect: this.tokens.currentMarquee,
    });

    this.wallRenderer.render(this.walls, this.doors, {
      isGm: this.isGm,
      showWallEditor: this.toolMode === 'walls' || this.isGm,
      zoomIndependentScale: zoomUiScale,
      preview:
        this.toolMode === 'walls' && this.wallDraftPoints.length > 0
          ? {
              points: this.wallDraftPoints,
              cursor: this.wallDraftCursor,
              welded: this.wallDraftWelded,
            }
          : null,
    });

    if (this.currentScene) {
      this.lightingRenderer.render({
        sceneWidth: this.currentScene.width,
        sceneHeight: this.currentScene.height,
        visibleBounds,
        globalDarkness: this.globalDarkness,
        globalLightEnabled: this.globalLightEnabled,
        dayNight: this.dayNightState,
        sources: this.activeLightSources,
        polygonsById: this.lightPolygonsById,
        profile: cfg.profile,
        timeMs: this.elapsedAnimTimeMs,
        isGm: this.isGm,
      });
    }

    if (this.fogManager) {
      this.fogRenderer.render({
        fogManager: this.fogManager,
        userId: this.viewerId,
        isGm: this.isGm,
        fogEnabled: this.fogEnabled,
        liveVisionPolygons: this.liveVisionPolygons,
        activeDarknessPolygons: this.activeDarknessPolygons,
        brushPreview:
          this.fogBrushCursor && (this.toolMode === 'fogReveal' || this.toolMode === 'fogHide')
            ? {
                center: this.fogBrushCursor,
                radiusPx: this.fogBrushRadiusPx,
                mode: this.toolMode === 'fogReveal' ? 'reveal' : 'hide',
              }
            : null,
      });
    }

    this.renderCalibrationOverlay();
    this.app.renderer.render(this.app.stage);
  }

  private renderCalibrationOverlay(): void {
    this.calibrationOverlay.clear();
    if (this.toolMode !== 'calibrate' || !this.calibrationStart || !this.calibrationEnd) return;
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
      drawCalls:
        this.tileRenderer.activeSpriteCount +
        (this.currentGrid.type === 'gridless' ? 0 : 1) +
        this.tokenRenderer.visibleRenderedTokens +
        (this.walls.length > 0 ? 2 : 0) +
        (this.activeLightSources.length > 0 ? 2 : 0) +
        (this.fogEnabled ? 1 : 0),
      tokenCount: this.tokens.tokenCount,
      selectedTokenCount: this.tokens.getSelectedIds().length,
      targetedTokenCount: this.tokens.getTotalTargetedCount(),
      wallCount: this.walls.length,
      lightCount: this.activeLightSources.length,
      visibilityComputeMs: this.visibility.lastComputeTimeMs,
      fogExploredPct: Math.round((this.fogManager?.getExploredRatio(this.viewerId) ?? 0) * 100),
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
      const zoomUiScale = this.camera.getZoomIndependentScale();
      canvas.setPointerCapture?.(ev.pointerId);

      // Right-click on door by GM toggles lock; otherwise right-click pans
      if (ev.button === 2) {
        const hitDoor = this.wallRenderer.hitTestDoor(this.walls, world, this.isGm, zoomUiScale);
        if (hitDoor && this.isGm) {
          void this.toggleDoor(hitDoor.id, true);
          return;
        }
        // Right-click finishes an active wall chain cleanly
        if (this.toolMode === 'walls' && this.wallDraftPoints.length > 0) {
          this.wallDraftPoints = [];
          this.wallDraftCursor = null;
          this.scheduler.markDirty();
          return;
        }
        this.isPanning = true;
        this.lastPanScreen = screen;
        return;
      }

      if (ev.button === 1 || (ev.button === 0 && this.spacePressed)) {
        this.isPanning = true;
        this.lastPanScreen = screen;
        return;
      }

      if (ev.button !== 0) return;

      // Door click works in select mode for both GM and players!
      if (this.toolMode === 'select') {
        const hitDoor = this.wallRenderer.hitTestDoor(this.walls, world, this.isGm, zoomUiScale);
        if (hitDoor) {
          void this.toggleDoor(hitDoor.id, false);
          return;
        }
      }

      // GM Fog manual brush
      if (this.toolMode === 'fogReveal' || this.toolMode === 'fogHide') {
        this.isPaintingFog = true;
        this.fogBrushCursor = world;
        this.fogManager?.paintBrush(
          this.viewerId,
          world,
          this.fogBrushRadiusPx,
          this.toolMode === 'fogReveal' ? 'reveal' : 'hide',
        );
        this.fogRenderer.invalidate();
        this.scheduler.markDirty();
        return;
      }

      // Smart Wall Chain Drawing + Shared-Vertex Dragging
      if (this.toolMode === 'walls') {
        if (ev.altKey) {
          const hitVertex = this.wallRenderer.hitTestVertex(this.walls, world, zoomUiScale);
          if (hitVertex) {
            this.draggingWallVertex = hitVertex;
            return;
          }
        }
        const snapped = snapWallPoint(world, this.walls, {
          vertexSnapRadiusPx: 16 * zoomUiScale,
          snapToGrid: !ev.shiftKey,
          grid: this.currentGrid,
        });
        this.wallDraftPoints.push(snapped.point);
        if (this.wallDraftPoints.length >= 2) {
          const prev = this.wallDraftPoints[this.wallDraftPoints.length - 2]!;
          const curr = this.wallDraftPoints[this.wallDraftPoints.length - 1]!;
          const segs = createWallChain([prev, curr], this.wallPreset);
          void this.addWalls(segs);
        }
        this.wallDraftCursor = snapped.point;
        this.wallDraftWelded = snapped.weldedToExisting;
        this.scheduler.markDirty();
        return;
      }

      // 2-point Grid Calibration drag
      if (this.toolMode === 'calibrate') {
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
      const zoomUiScale = this.camera.getZoomIndependentScale();

      if (this.isPanning) {
        this.camera.panByScreenDelta(
          screen.x - this.lastPanScreen.x,
          screen.y - this.lastPanScreen.y,
        );
        this.lastPanScreen = screen;
        return;
      }

      if (this.toolMode === 'fogReveal' || this.toolMode === 'fogHide') {
        this.fogBrushCursor = world;
        if (this.isPaintingFog) {
          this.fogManager?.paintBrush(
            this.viewerId,
            world,
            this.fogBrushRadiusPx,
            this.toolMode === 'fogReveal' ? 'reveal' : 'hide',
          );
          this.fogRenderer.invalidate();
        }
        this.scheduler.markDirty();
        return;
      }

      if (this.draggingWallVertex) {
        const snapped = snapWallPoint(world, [], {
          snapToGrid: !ev.shiftKey,
          grid: this.currentGrid,
        });
        const moved = dragSharedVertex(this.walls, this.draggingWallVertex, snapped.point, 3);
        if (moved.movedCount > 0) {
          this.walls = moved.walls;
          this.draggingWallVertex = snapped.point;
          void this.visibility.syncWalls(this.walls).then(() => {
            this.scheduleVisibilityRecompute();
          });
          this.scheduler.markDirty();
        }
        return;
      }

      if (this.toolMode === 'walls' && this.wallDraftPoints.length > 0) {
        const snapped = snapWallPoint(world, this.walls, {
          vertexSnapRadiusPx: 16 * zoomUiScale,
          snapToGrid: !ev.shiftKey,
          grid: this.currentGrid,
        });
        this.wallDraftCursor = snapped.point;
        this.wallDraftWelded = snapped.weldedToExisting;
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'calibrate' && this.calibrationStart) {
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

      if (this.isPaintingFog) {
        this.isPaintingFog = false;
        return;
      }

      if (this.draggingWallVertex) {
        this.draggingWallVertex = null;
        return;
      }

      if (this.toolMode === 'calibrate' && this.calibrationStart && this.calibrationEnd) {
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
        this.setToolMode('select');
        return;
      }

      if (this.tokens.isDragging) {
        const bypassWalls = this.isGm && ev.shiftKey;
        const moves = this.tokens.commitDrag(false);
        if (!bypassWalls && moves.length > 0) {
          void this.enforceWallCollisions(moves);
        }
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
        if (this.wallDraftPoints.length > 0) {
          this.wallDraftPoints = [];
          this.wallDraftCursor = null;
          this.scheduler.markDirty();
          return;
        }
        if (this.toolMode !== 'select') {
          this.setToolMode('select');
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
          const bypassWalls = this.isGm && ev.shiftKey;
          for (const id of selected) {
            const doc = this.tokens.getToken(id);
            if (!doc) continue;
            const halfW = doc.width * this.currentGrid.size * 0.5;
            const halfH = doc.height * this.currentGrid.size * 0.5;
            const fromCenter = { x: doc.x + halfW, y: doc.y + halfH };
            const toCenter = { x: doc.x + dx + halfW, y: doc.y + dy + halfH };

            if (bypassWalls) {
              this.tokens.moveToken(id, doc.x + dx, doc.y + dy, {
                animate: true,
                durationMs: 200,
                freeMove: true,
              });
            } else {
              void this.visibility
                .checkMovement(fromCenter, toCenter, doc.elevation)
                .then((res) => {
                  if (this.destroyed) return;
                  if (res.blocked) return;
                  this.tokens.moveToken(id, doc.x + dx, doc.y + dy, {
                    animate: true,
                    durationMs: 200,
                    freeMove: false,
                  });
                  this.syncAnimationLeases();
                  this.scheduler.markDirty();
                });
            }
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

  private async enforceWallCollisions(
    moves: ReadonlyArray<{ id: string; fromX: number; fromY: number; toX: number; toY: number }>,
  ): Promise<void> {
    for (const m of moves) {
      const doc = this.tokens.getToken(m.id);
      if (!doc) continue;
      const halfW = doc.width * this.currentGrid.size * 0.5;
      const halfH = doc.height * this.currentGrid.size * 0.5;
      const check = await this.visibility.checkMovement(
        { x: m.fromX + halfW, y: m.fromY + halfH },
        { x: m.toX + halfW, y: m.toY + halfH },
        doc.elevation,
      );
      if (this.destroyed) return;
      if (check.blocked) {
        // Snap smoothly back to collision slide point (or origin)
        this.tokens.moveToken(m.id, check.resolvedPoint.x - halfW, check.resolvedPoint.y - halfH, {
          animate: false,
          snap: false,
        });
      }
    }
  }
}
