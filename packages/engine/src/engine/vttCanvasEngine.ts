import { Application, Graphics, Ticker, type Texture } from 'pixi.js';
import {
  createDocument,
  type AmbientLightDocument,
  type DrawingDocument,
  type GridType,
  type JournalEntryDocument,
  type MeasuredTemplateDocument,
  type NoteDocument,
  type PerformanceProfile,
  type RegionDocument,
  type SceneDocument,
  type SceneLevel,
  type StorageAdapter,
  type TileDocument,
  type TokenAura,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';
import {
  buildNotePreview,
  DrawingLayerRenderer,
  NoteLayerRenderer,
  PingLayerRenderer,
  PingSystem,
  type NoteHoverPreview,
  type PingStyle,
} from '../annotations/index.js';
import { AuraLayerRenderer, AuraManager, type EvaluatedAura } from '../auras/index.js';
import { CameraController } from '../camera/index.js';
import { FogLayerRenderer, FogOfWarManager } from '../fog/index.js';
import {
  calibrateGridFromTwoPoints,
  GridRenderer,
  type CalibrationResult,
  type GridConfig,
} from '../grid/index.js';
import { LayerStack } from '../layers/index.js';
import { LevelManager, TileOverlayRenderer } from '../levels/index.js';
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
import { RegionEngine, RegionLayerRenderer, type RegionActionResult } from '../regions/index.js';
import {
  DynamicRingController,
  RING_STYLE_PRESETS,
  type RingFlashType,
  type RingStylePreset,
} from '../rings/index.js';
import { RulerLayerRenderer, SmartRuler } from '../ruler/index.js';
import { OnDemandRenderScheduler, type RenderDiagnostics } from '../scheduler/index.js';
import {
  getTokensAffectedByTemplate,
  snapTemplatePlacement,
  TemplateLayerRenderer,
} from '../templates/index.js';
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
  EffectSequencer,
  VfxLayerRenderer,
  type EffectTrajectoryMode,
  type ProceduralEffectType,
} from '../vfx/index.js';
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
  WallBvh,
  WallLayerRenderer,
  type WallPresetType,
} from '../walls/index.js';

export type CanvasToolMode =
  | 'select'
  | 'ruler'
  | 'template'
  | 'draw'
  | 'ping'
  | 'walls'
  | 'calibrate'
  | 'fogReveal'
  | 'fogHide';

export interface VttCanvasEngineOptions {
  container: HTMLElement;
  initialProfile?: PerformanceProfile;
  viewerId?: string;
  viewerColor?: string;
  isGm?: boolean;
  storage?: StorageAdapter;
  onDiagnostics?: (stats: RenderDiagnostics) => void;
  onGridCalibrated?: (result: CalibrationResult) => void;
  onNoteHover?: (preview: NoteHoverPreview | null) => void;
  onRegionNotification?: (message: string, gmOnly: boolean) => void;
  onSelectionChange?: (selectedTokenIds: string[]) => void;
}

/**
 * Top-level 2D VTT Canvas Engine powered by PixiJS v8 (WebGPU with WebGL2 auto-fallback).
 *
 * Strictly upholds Delve's low-spec PC invariants:
 * - Zero idle GPU/CPU render loop (Pixi ticker disabled; all rendering via OnDemandRenderScheduler).
 * - Automatic 512x512 LOD tile pyramid streaming + LRU VRAM eviction for maps > 2048px.
 * - Off-main-thread Web Worker BVH + Sweep-Line Visibility Polygons + static light cache.
 * - Built-in Multi-Level Maps (Levels + Roof Occlusion), Scene Regions, PF2e Templates & Drag Ruler + A*,
 *   Drawings, Journal Map Pins, and Pings / GM Camera Pull.
 */
export class VttCanvasEngine {
  public readonly preferences: PreferenceManager;
  public readonly camera: CameraController;
  public readonly layers: LayerStack;
  public readonly tokens: TokenManager;
  public readonly doors: DoorController;
  public readonly levels: LevelManager;
  public readonly regions: RegionEngine;
  public readonly ruler: SmartRuler;
  public readonly pings: PingSystem;
  public readonly rings: DynamicRingController;
  public readonly auras: AuraManager;
  public readonly vfx: EffectSequencer;
  public readonly visibility: VisibilityWorkerClient;
  public readonly scheduler: OnDemandRenderScheduler;

  private readonly container: HTMLElement;
  private readonly storage?: StorageAdapter;
  private readonly gridRenderer: GridRenderer;
  private readonly tileRenderer: TilePyramidRenderer;
  private readonly tileOverlayRenderer: TileOverlayRenderer;
  private readonly auraRenderer: AuraLayerRenderer;
  private readonly tokenRenderer: TokenLayerRenderer;
  private readonly wallRenderer: WallLayerRenderer;
  private readonly regionRenderer: RegionLayerRenderer;
  private readonly templateRenderer: TemplateLayerRenderer;
  private readonly rulerRenderer: RulerLayerRenderer;
  private readonly drawingRenderer: DrawingLayerRenderer;
  private readonly noteRenderer: NoteLayerRenderer;
  private readonly pingRenderer: PingLayerRenderer;
  private readonly lightingRenderer: LightingLayerRenderer;
  private readonly fogRenderer: FogLayerRenderer;
  private readonly vfxRenderer: VfxLayerRenderer;
  private readonly calibrationOverlay: Graphics;
  private readonly onGridCalibrated?: (result: CalibrationResult) => void;
  private readonly onNoteHover?: (preview: NoteHoverPreview | null) => void;
  private readonly onRegionNotification?: (message: string, gmOnly: boolean) => void;
  private readonly onSelectionChange?: (selectedTokenIds: string[]) => void;
  private lastSelectedSignature = '';
  private lastEvaluatedAuras: EvaluatedAura[] = [];

  private app: Application | null = null;
  private rendererType: 'webgpu' | 'webgl' | 'headless' = 'headless';
  private tileStreamer: TileStreamer<Texture> | null = null;
  private fogManager: FogOfWarManager | null = null;
  private currentScene: SceneDocument | null = null;
  private currentGrid: GridConfig;
  private walls: WallDocument[] = [];
  private localWallBvh = new WallBvh();
  private tiles: TileDocument[] = [];
  private templates: MeasuredTemplateDocument[] = [];
  private drawings: DrawingDocument[] = [];
  private notes: NoteDocument[] = [];
  private journalsById = new Map<string, JournalEntryDocument>();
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

  private templateType: MeasuredTemplateDocument['t'] = 'cone';
  private templateDraftId: string | null = null;
  private drawDraftPoints: Point[] = [];
  private isDrawingFreehand = false;
  private hoveredNoteId: string | null = null;
  private usePathfinding = false;
  private tokenSpeed = 25;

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
    this.onNoteHover = options.onNoteHover;
    this.onRegionNotification = options.onRegionNotification;
    this.onSelectionChange = options.onSelectionChange;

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
    this.tileOverlayRenderer = new TileOverlayRenderer();
    this.auraRenderer = new AuraLayerRenderer();
    this.tokenRenderer = new TokenLayerRenderer();
    this.wallRenderer = new WallLayerRenderer();
    this.regionRenderer = new RegionLayerRenderer();
    this.templateRenderer = new TemplateLayerRenderer();
    this.rulerRenderer = new RulerLayerRenderer();
    this.drawingRenderer = new DrawingLayerRenderer();
    this.noteRenderer = new NoteLayerRenderer();
    this.pingRenderer = new PingLayerRenderer();
    this.lightingRenderer = new LightingLayerRenderer();
    this.fogRenderer = new FogLayerRenderer();
    this.vfxRenderer = new VfxLayerRenderer();
    this.calibrationOverlay = new Graphics();
    this.calibrationOverlay.label = 'delve-grid-calibrator';

    // Strict canonical 15-layer z-order placement
    this.layers.getLayer('background').addChild(this.tileRenderer.view);
    this.layers.getLayer('tilesUnderfoot').addChild(this.tileOverlayRenderer.underfootView);
    this.layers
      .getLayer('drawingsUnder')
      .addChild(this.drawingRenderer.underView, this.regionRenderer.view);
    this.layers.getLayer('grid').addChild(this.gridRenderer.view);
    this.layers.getLayer('templates').addChild(this.templateRenderer.view);
    this.layers.getLayer('auras').addChild(this.auraRenderer.graphics);
    this.layers.getLayer('tokens').addChild(this.tokenRenderer.tokensLayer);
    this.layers.getLayer('tilesOverhead').addChild(this.tileOverlayRenderer.overheadView);
    this.layers.getLayer('drawingsOver').addChild(this.drawingRenderer.overView);
    this.layers.getLayer('walls').addChild(this.wallRenderer.wallsView);
    this.layers.getLayer('lighting').addChild(this.lightingRenderer.view);
    this.layers.getLayer('fog').addChild(this.fogRenderer.view);
    this.layers.getLayer('vfx').addChild(this.vfxRenderer.graphics);
    this.layers
      .getLayer('interface')
      .addChild(
        this.wallRenderer.doorControlsView,
        this.noteRenderer.view,
        this.rulerRenderer.view,
        this.pingRenderer.view,
        this.drawingRenderer.draftOverlay,
        this.tokenRenderer.interfaceOverlay,
        this.fogRenderer.brushOverlay,
        this.calibrationOverlay,
      );
    this.layers.applyViewerRole(this.isGm);

    this.doors = new DoorController();
    this.levels = new LevelManager();
    this.regions = new RegionEngine();
    this.ruler = new SmartRuler(this.viewerId, this.viewerColor);
    this.pings = new PingSystem();
    this.rings = new DynamicRingController();
    this.auras = new AuraManager();
    this.vfx = new EffectSequencer({
      profile: options.initialProfile ?? 'balanced',
      onWake: () => {
        this.syncAnimationLeases();
        this.scheduler.markDirty();
      },
    });
    this.visibility = new VisibilityWorkerClient();

    this.pings.on('ping:cameraPull', ({ x, y, scale }) => {
      this.camera.flyTo({
        x,
        y,
        scale: scale ?? Math.max(0.85, this.camera.getState().scale),
        durationMs: 420,
      });
      this.syncAnimationLeases();
      this.scheduler.markDirty();
    });

    this.regions.on('region:notify', (ev) => {
      this.onRegionNotification?.(ev.message, ev.gmOnly);
    });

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
        reason === 'rotate' ||
        reason === 'elevation'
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
    // Pixi's global system ticker (its texture-GC scheduler and the events "hover" poll) would keep a
    // requestAnimationFrame loop running forever, even with nothing on screen changing. Stop it and
    // advance it from our own on-demand frames (renderFrame) instead.
    Ticker.system.autoStart = false;
    Ticker.system.stop();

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
   * Loads a VTT Scene document with tile pyramids, levels, regions, walls, lights,
   * templates, drawings, map notes, tokens, and Fog of War.
   */
  loadScene(
    scene: SceneDocument,
    options: {
      tileLoader?: TileLoader<Texture>;
      tileManifest?: TilePyramidManifest;
      resourcesByTokenId?: ReadonlyMap<string, TokenResourceValue[]>;
      journalsById?: ReadonlyMap<string, JournalEntryDocument>;
    } = {},
  ): void {
    this.currentScene = structuredClone(scene);
    this.currentGrid = { ...scene.grid };
    this.walls = structuredClone(scene.walls);
    this.localWallBvh.rebuild(this.walls);
    this.tiles = structuredClone(scene.tiles);
    this.templates = structuredClone(scene.templates);
    this.drawings = structuredClone(scene.drawings);
    this.notes = structuredClone(scene.notes);
    this.journalsById = new Map(options.journalsById ?? []);
    this.ambientLights = structuredClone(scene.lights);
    this.globalDarkness = scene.darkness;
    this.globalLightEnabled = scene.globalLight.enabled;
    this.fogEnabled = scene.fogExploration;
    this.ruler.clear();
    this.pings.clear();

    if (this.app) {
      this.app.renderer.background.color = parseHexColor(scene.background.color, 0x1c1c1e);
    }

    this.camera.setSceneDimensions(scene.width, scene.height, scene.padding);
    this.doors.syncWalls(this.walls);
    this.levels.setLevels(scene.levels);
    if (scene.levels.length > 0) {
      const groundLevel = scene.levels.find((l) => l.bottom === 0) ?? scene.levels[0]!;
      this.levels.setActiveLevel(groundLevel.id);
    } else {
      this.levels.setActiveLevel(null);
    }

    this.regions.setRegions(scene.regions);
    this.regions.seedTokens(scene.tokens, scene.grid.size);
    this.regions.triggerSceneActivate();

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
  // Public Engine Controls (Phases 2–4)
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
    this.drawDraftPoints = [];
    this.isDrawingFreehand = false;
    this.templateDraftId = null;
    this.calibrationStart = null;
    this.calibrationEnd = null;
    this.calibrationOverlay.clear();
    if (mode !== 'ruler') {
      this.ruler.clear();
    }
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

  setActiveLevel(levelId: string | null): SceneLevel | null {
    const lvl = this.levels.setActiveLevel(levelId);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
    return lvl;
  }

  setTemplateType(type: MeasuredTemplateDocument['t']): void {
    this.templateType = type;
  }

  setUsePathfinding(enabled: boolean): void {
    this.usePathfinding = enabled;
    this.scheduler.markDirty();
  }

  setTokenSpeed(speed: number): void {
    this.tokenSpeed = Math.max(5, speed);
    this.scheduler.markDirty();
  }

  /**
   * 1-click Auto-Targeting for all active MeasuredTemplates on the scene!
   */
  autoTargetActiveTemplates(): string[] {
    const hitIds = new Set<string>();
    const allTokens = this.tokens.getVisibleTokensSorted().map((t) => t.document);
    for (const tpl of this.templates) {
      const affected = getTokensAffectedByTemplate(tpl, allTokens, this.currentGrid, {
        bvh: this.localWallBvh,
        isGm: this.isGm,
      });
      for (const tok of affected) {
        hitIds.add(tok.id);
      }
    }
    this.tokens.clearTargets(this.viewerId);
    for (const id of hitIds) {
      this.tokens.toggleTarget(id, this.viewerId, this.viewerColor, true);
    }
    this.scheduler.markDirty();
    return Array.from(hitIds);
  }

  clearTemplates(): void {
    this.templates = [];
    this.scheduler.markDirty();
  }

  triggerPing(x: number, y: number, style: PingStyle = 'pulse'): void {
    this.pings.triggerPing({
      x,
      y,
      style,
      userId: this.viewerId,
      color: style === 'alert' ? '#d96b6b' : this.viewerColor,
      isGm: this.isGm,
    });
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  getWalls(): WallDocument[] {
    return structuredClone(this.walls);
  }

  getLights(): AmbientLightDocument[] {
    return structuredClone(this.ambientLights);
  }

  getRegions(): RegionDocument[] {
    return this.regions.getRegions();
  }

  async addWalls(newWalls: readonly WallDocument[]): Promise<void> {
    if (newWalls.length === 0) return;
    const cloned = newWalls.map((w) => structuredClone(w));
    this.walls.push(...cloned);
    this.localWallBvh.rebuild(this.walls);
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
    this.localWallBvh.rebuild(this.walls);
    await this.visibility.patchWalls([res.wall], []);
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return true;
  }

  /**
   * Applies a door state decided elsewhere (the host, another player) with the usual animation. No
   * permission check and no sound: the session already validated it, and the person who used the door
   * heard it on their own machine.
   */
  async setDoorState(wallId: string, ds: WallDocument['ds']): Promise<boolean> {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1 || this.walls[idx]!.ds === ds) return false;
    const updated: WallDocument = { ...this.walls[idx]!, ds };
    this.walls[idx] = updated;
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    await this.visibility.patchWalls([updated], []);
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
      this.rings.triggerFlash(id, 'target');
    }
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  // -------------------------------------------------------------------------
  // Phase 7 — Dynamic Rings, Auras, Procedural VFX, and Smart Token HUD API
  // -------------------------------------------------------------------------
  triggerTokenRingFlash(tokenId: string, type: RingFlashType): void {
    this.rings.triggerFlash(tokenId, type);
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  setActiveTurnToken(tokenId: string | null): void {
    this.rings.setActiveTurnToken(tokenId);
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  updateTokenRing(
    tokenId: string,
    patch: {
      enabled?: boolean;
      style?: RingStylePreset;
      ringColor?: string;
      backgroundColor?: string;
      subjectScale?: number;
      effects?: number;
    },
  ): TokenDocument | null {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return null;
    const preset = patch.style ? RING_STYLE_PRESETS[patch.style] : null;
    doc.ring = {
      ...doc.ring,
      enabled: patch.enabled ?? doc.ring.enabled,
      ringColor: patch.ringColor ?? preset?.ringColor ?? doc.ring.ringColor,
      backgroundColor: patch.backgroundColor ?? preset?.backgroundColor ?? doc.ring.backgroundColor,
      subjectScale: patch.subjectScale ?? preset?.subjectScale ?? doc.ring.subjectScale,
      effects: patch.effects ?? preset?.effects ?? doc.ring.effects,
    };
    if (patch.style) {
      doc.flags = {
        ...doc.flags,
        delve: { ...(doc.flags['delve'] ?? {}), ringStyle: patch.style },
      };
    }
    this.tokens.upsertToken(doc);
    this.scheduler.markDirty();
    return doc;
  }

  toggleTokenAura(tokenId: string, aura: TokenAura): TokenDocument | null {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return null;
    const exists = doc.auras.some((a) => a.id === aura.id);
    doc.auras = exists ? doc.auras.filter((a) => a.id !== aura.id) : [...doc.auras, aura];
    this.tokens.upsertToken(doc);
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return doc;
  }

  getEvaluatedAuras(): readonly EvaluatedAura[] {
    return this.lastEvaluatedAuras;
  }

  adjustTokenHp(tokenId: string, delta: number): TokenResourceValue | null {
    const state = this.tokens.getVisualState(tokenId);
    if (!state) return null;
    const list = state.resources.map((r) => ({ ...r }));
    let hp = list[0];
    if (!hp) {
      hp = {
        attribute: 'hp',
        value: 40,
        max: 40,
        color: '#5fb878',
        visibility: 'always',
        showValues: 'all',
      };
      list.push(hp);
    }
    hp.value = clamp(hp.value + delta, 0, hp.max);
    this.tokens.setTokenResources(tokenId, list);
    if (delta < 0) this.rings.triggerFlash(tokenId, 'damage');
    else if (delta > 0) this.rings.triggerFlash(tokenId, 'heal');
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return hp;
  }

  adjustTokenElevation(tokenId: string, delta: number): number | null {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return null;
    doc.elevation += delta;
    this.tokens.upsertToken(doc);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
    return doc.elevation;
  }

  toggleTokenHidden(tokenId: string): boolean | null {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return null;
    doc.hidden = !doc.hidden;
    this.tokens.upsertToken(doc);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
    return doc.hidden;
  }

  toggleTokenStatus(
    tokenId: string,
    status: { id: string; label: string; color: string; value?: number | null },
  ): void {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return;
    const encoded = status.value != null ? `${status.id}:${status.value}` : status.id;
    const existingIdx = doc.statusEffects.findIndex(
      (s) => s === status.id || s.startsWith(`${status.id}:`),
    );
    if (existingIdx >= 0) {
      doc.statusEffects = doc.statusEffects.filter((_, i) => i !== existingIdx);
    } else {
      doc.statusEffects = [...doc.statusEffects, encoded];
    }
    this.tokens.upsertToken(doc);
    this.rings.triggerFlash(tokenId, 'status');
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  playEffectBetweenTokens(params: {
    fromTokenId?: string | null;
    toTokenId?: string | null;
    effect: ProceduralEffectType;
    mode?: EffectTrajectoryMode;
    radiusPx?: number;
    impactFlash?: RingFlashType;
    onImpact?: () => void;
  }): boolean {
    const all = this.tokens.getVisibleTokensSorted();
    const fromState = params.fromTokenId
      ? this.tokens.getVisualState(params.fromTokenId)
      : (all.find((t) => t.selected) ?? all[0] ?? null);
    const toState = params.toTokenId
      ? this.tokens.getVisualState(params.toTokenId)
      : (all.find((t) => t.targets.length > 0 && t.id !== fromState?.id) ??
        all.find((t) => t.id !== fromState?.id) ??
        fromState);

    if (!fromState || !toState) return false;

    const fromPt = {
      x: fromState.renderX + fromState.footprint.widthPx * 0.5,
      y: fromState.renderY + fromState.footprint.heightPx * 0.5,
    };
    const toPt = {
      x: toState.renderX + toState.footprint.widthPx * 0.5,
      y: toState.renderY + toState.footprint.heightPx * 0.5,
    };

    const mode = params.mode;
    const isSelfEffect = params.effect === 'heal' || params.effect === 'shield';
    const seq = this.vfx.sequence();

    if (isSelfEffect && (!params.toTokenId || params.toTokenId === fromState.id)) {
      seq
        .effect(params.effect, { mode: mode ?? 'impact', radiusPx: params.radiusPx })
        .atLocation(toPt)
        .onComplete(() => {
          if (params.impactFlash) this.rings.triggerFlash(toState.id, params.impactFlash);
          params.onImpact?.();
          this.syncAnimationLeases();
          this.scheduler.markDirty();
        });
    } else if (params.effect === 'fire' && (!mode || mode === 'projectile')) {
      // Classic fireball projectile -> fiery burst on target -> damage flash!
      seq
        .effect('fire', { mode: 'projectile' })
        .atLocation(fromPt)
        .stretchTo(toPt)
        .thenEffect('fire', { mode: 'burst', radiusPx: params.radiusPx ?? 145 })
        .atLocation(toPt)
        .onComplete(() => {
          if (params.impactFlash) this.rings.triggerFlash(toState.id, params.impactFlash);
          params.onImpact?.();
          this.syncAnimationLeases();
          this.scheduler.markDirty();
        });
    } else {
      seq
        .effect(params.effect, { mode, radiusPx: params.radiusPx })
        .atLocation(fromPt)
        .stretchTo(toPt)
        .onComplete(() => {
          if (params.impactFlash) this.rings.triggerFlash(toState.id, params.impactFlash);
          params.onImpact?.();
          this.syncAnimationLeases();
          this.scheduler.markDirty();
        });
    }

    seq.play();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return true;
  }

  getSelectedTokenDetail(): {
    document: TokenDocument;
    hp: TokenResourceValue | null;
    statuses: Array<{ id: string; label: string; color: string; value?: number | null }>;
    targeted: boolean;
  } | null {
    const firstId = this.tokens.getSelectedIds()[0];
    if (!firstId) return null;
    const state = this.tokens.getVisualState(firstId);
    if (!state) return null;
    return {
      document: structuredClone(state.document),
      hp: state.resources[0] ? { ...state.resources[0] } : null,
      statuses: state.document.statusEffects.map((raw) => {
        const [id, rawVal] = raw.split(':');
        const parsed = rawVal !== undefined ? Number.parseInt(rawVal, 10) : Number.NaN;
        return {
          id: id ?? raw,
          label: raw,
          color: '#c9b07a',
          value: Number.isFinite(parsed) ? parsed : null,
        };
      }),
      targeted: state.targets.length > 0,
    };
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
    this.auraRenderer.destroy();
    this.vfxRenderer.destroy();
    this.rings.clear();
    this.auras.clear();
    this.vfx.clear();
    this.tileOverlayRenderer.destroy();
    this.gridRenderer.destroy();
    this.tokenRenderer.destroy();
    this.wallRenderer.destroy();
    this.regionRenderer.destroy();
    this.templateRenderer.destroy();
    this.rulerRenderer.destroy();
    this.drawingRenderer.destroy();
    this.noteRenderer.destroy();
    this.pingRenderer.destroy();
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
        const activeLevel = this.levels.getActiveLevel();
        const visibleTokens = this.tokens.getVisibleTokensSorted().map((t) => ({
          ...t.document,
          x: t.renderX,
          y: t.renderY,
          rotation: t.renderRotation,
        }));

        const lightsForFloor = activeLevel
          ? this.levels.filterLightsForElevation(this.ambientLights, activeLevel.bottom)
          : this.ambientLights;

        const activeSources = collectActiveLightSources(
          lightsForFloor,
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
    this.vfx.setProfile(profile);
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

    if (this.pings.hasActivePings) {
      this.scheduler.acquireLease('pings');
    } else {
      this.scheduler.releaseLease('pings');
    }

    if (this.tokens.hasPlayingVideoTokens()) {
      this.scheduler.acquireLease('video-tokens');
    } else {
      this.scheduler.releaseLease('video-tokens');
    }

    if (hasAnyAnimatedLight(this.activeLightSources, this.preferences.getProfile())) {
      this.scheduler.acquireLease('animated-lights');
    } else {
      this.scheduler.releaseLease('animated-lights');
    }

    const now = performance.now();
    const profile = this.preferences.getProfile();
    if (this.rings.hasActiveAnimations(now, profile)) {
      this.scheduler.acquireLease('ring-flashes');
    } else {
      this.scheduler.releaseLease('ring-flashes');
    }

    if (this.vfx.hasActiveEffects(now)) {
      this.scheduler.acquireLease('vfx');
    } else {
      this.scheduler.releaseLease('vfx');
    }

    if (this.auras.hasPulsingAura(profile)) {
      this.scheduler.acquireLease('aura-pulse');
    } else {
      this.scheduler.releaseLease('aura-pulse');
    }
  }

  private stepAnimations(deltaMs: number): boolean {
    this.elapsedAnimTimeMs += deltaMs;

    const camMoving = this.camera.update(deltaMs);
    if (!camMoving) this.scheduler.releaseLease('camera-fly');

    const tokensMoving = this.tokens.updateTweens(deltaMs);
    if (tokensMoving) {
      this.scheduleVisibilityRecompute();
    } else {
      this.scheduler.releaseLease('token-tweens');
    }

    const doorsMoving = this.doors.update(deltaMs);
    if (!doorsMoving) this.scheduler.releaseLease('door-animations');

    const pingsActive = this.pings.update(deltaMs);
    if (!pingsActive) this.scheduler.releaseLease('pings');

    const now = performance.now();
    const profile = this.preferences.getProfile();
    const ringsActive = this.rings.hasActiveAnimations(now, profile);
    if (!ringsActive) this.scheduler.releaseLease('ring-flashes');

    const vfxActive = this.vfx.hasActiveEffects(now);
    if (!vfxActive) this.scheduler.releaseLease('vfx');

    return camMoving || tokensMoving || doorsMoving || pingsActive || ringsActive || vfxActive;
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
    const activeLevel = this.levels.getActiveLevel();
    const activeElevation = activeLevel ? activeLevel.bottom : null;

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

    const allVisibleTokens = this.tokens.getVisibleTokensSorted();
    // Multi-level visibility filtering when a floor band is active
    const filteredTokens = activeLevel
      ? allVisibleTokens.filter((t) =>
          this.levels.isElevationVisible(t.document.elevation, activeLevel.bottom, {
            targetPoint: {
              x: t.renderX + t.footprint.widthPx * 0.5,
              y: t.renderY + t.footprint.heightPx * 0.5,
            },
            overheadTiles: this.tiles,
          }),
        )
      : allVisibleTokens;

    // Evaluate underfoot & overhead roof tile occlusion using controlled/visible observer tokens
    const observerPoints = allVisibleTokens
      .filter((t) => t.document.sight.enabled || t.selected)
      .map((t) => ({
        point: {
          x: t.renderX + t.footprint.widthPx * 0.5,
          y: t.renderY + t.footprint.heightPx * 0.5,
        },
        elevation: t.document.elevation,
        visionRadiusPx:
          (t.document.sight.range / Math.max(0.1, this.currentGrid.distance)) *
          this.currentGrid.size,
      }));

    const evaluatedTiles = this.levels.evaluateTiles(this.tiles, {
      observerPoints,
      activeLevel,
      isGm: this.isGm,
    });
    this.tileOverlayRenderer.sync(evaluatedTiles);

    this.regionRenderer.render(this.regions.getRegions(), {
      isGm: this.isGm,
      showLayerRegions: this.toolMode === 'walls' || this.toolMode === 'ruler',
      activeElevation,
      zoomIndependentScale: zoomUiScale,
    });

    this.templateRenderer.render(this.templates, this.currentGrid, {
      isGm: this.isGm,
      zoomIndependentScale: zoomUiScale,
      bvh: this.localWallBvh,
    });

    const nowMs = performance.now();
    const profile = this.preferences.getProfile();

    // Notify selection listeners whenever selection changes
    const selectedIds = this.tokens.getSelectedIds();
    const selSig = selectedIds.join(',');
    if (selSig !== this.lastSelectedSignature) {
      this.lastSelectedSignature = selSig;
      this.onSelectionChange?.(selectedIds);
    }

    // Unified Visual + Mechanical Auras on Layer 5 (`auras`)
    const hoveredToken = filteredTokens.find((t) => t.hovered)?.id ?? null;
    this.lastEvaluatedAuras = this.auras.evaluate({
      tokens: filteredTokens.map((t) => ({
        ...t.document,
        x: t.renderX,
        y: t.renderY,
      })),
      grid: this.currentGrid,
      wallBvh: this.localWallBvh,
      viewerIsGm: this.isGm,
      hoveredTokenId: hoveredToken,
    });
    this.auraRenderer.sync(this.lastEvaluatedAuras, visibleBounds, nowMs, profile);

    this.tokenRenderer.sync({
      tokens: filteredTokens,
      visibleBounds,
      zoomIndependentScale: zoomUiScale,
      isGm: this.isGm,
      statusLayout: this.tokens.iconLayout,
      marqueeRect: this.tokens.currentMarquee,
      ringController: this.rings,
      nowMs,
      profile,
    });

    // Declarative Procedural VFX on Layer 13 (`vfx`)
    const activeVfx = this.vfx.evaluate(nowMs);
    this.vfxRenderer.sync(activeVfx, profile);

    this.drawingRenderer.render(this.drawings, {
      isGm: this.isGm,
      activeElevation,
      draftPoints: this.drawDraftPoints,
      draftColor: this.viewerColor,
    });

    const visibleWalls = activeLevel
      ? this.levels.filterWallsForElevation(this.walls, activeLevel.bottom)
      : this.walls;

    this.wallRenderer.render(visibleWalls, this.doors, {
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

    this.noteRenderer.render(this.notes, {
      isGm: this.isGm,
      hoveredNoteId: this.hoveredNoteId,
      zoomIndependentScale: zoomUiScale,
    });

    const measuredRuler = this.ruler.isActive
      ? this.ruler.measure({
          grid: this.currentGrid,
          speed: this.tokenSpeed,
          bvh: this.localWallBvh,
          usePathfinding: this.usePathfinding,
          getTerrainCostMultiplier: (pt, elev) =>
            this.regions.getMovementCostMultiplierAt(pt, elev),
        })
      : null;
    this.rulerRenderer.render(measuredRuler, this.ruler.getRemoteRulers(), zoomUiScale);

    this.pingRenderer.render(this.pings.getActivePings(), zoomUiScale);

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
    Ticker.system.update(performance.now());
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
      const activeElevation = this.levels.getActiveLevel()?.bottom ?? 0;
      canvas.setPointerCapture?.(ev.pointerId);

      // Right-click during active ruler or token drag drops a waypoint!
      if (ev.button === 2) {
        if (this.ruler.isActive) {
          this.ruler.addWaypoint(world, activeElevation);
          this.scheduler.markDirty();
          return;
        }
        const hitDoor = this.wallRenderer.hitTestDoor(this.walls, world, this.isGm, zoomUiScale);
        if (hitDoor && this.isGm) {
          void this.toggleDoor(hitDoor.id, true);
          return;
        }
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

      // Ping Tool (Shift = GM Camera Pull, Alt = Alert Ping)
      if (this.toolMode === 'ping') {
        const style: PingStyle = ev.shiftKey && this.isGm ? 'pull' : ev.altKey ? 'alert' : 'pulse';
        this.triggerPing(world.x, world.y, style);
        return;
      }

      // Standalone Smart Ruler tool
      if (this.toolMode === 'ruler') {
        if (!this.ruler.isActive) {
          this.ruler.start(world, activeElevation);
        } else {
          this.ruler.addWaypoint(world, activeElevation);
        }
        this.scheduler.markDirty();
        return;
      }

      // Measured Template click-drag placement with PF2e snapping
      if (this.toolMode === 'template') {
        const snapped = snapTemplatePlacement(world, this.templateType, 0, this.currentGrid, true);
        const tpl = createDocument('MeasuredTemplate', {
          author: this.viewerId,
          t: this.templateType,
          x: snapped.x,
          y: snapped.y,
          elevation: activeElevation,
          distance: 15,
          direction: snapped.direction,
          angle: 90,
          width: this.currentGrid.distance,
          borderColor: '#e89149',
          fillColor: '#ff8a3d',
        });
        this.templates.push(tpl);
        this.templateDraftId = tpl.id;
        this.scheduler.markDirty();
        return;
      }

      // Freehand Drawing tool
      if (this.toolMode === 'draw') {
        this.isDrawingFreehand = true;
        this.drawDraftPoints = [world];
        this.scheduler.markDirty();
        return;
      }

      // Door click in select mode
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

      // Smart Wall Chain Drawing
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
          const activeLvl = this.levels.getActiveLevel();
          const segs = createWallChain([prev, curr], this.wallPreset, {
            overrides: activeLvl
              ? { elevation: { bottom: activeLvl.bottom, top: activeLvl.top } }
              : undefined,
          });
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
          const started = this.tokens.beginDrag(hit.id, world, false);
          if (started) {
            const center = {
              x: hit.x + hit.width * this.currentGrid.size * 0.5,
              y: hit.y + hit.height * this.currentGrid.size * 0.5,
            };
            this.ruler.start(center, hit.elevation, hit.id);
          }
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

      if (this.toolMode === 'ruler' && this.ruler.isActive) {
        this.ruler.updateDestination(world);
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'template' && this.templateDraftId) {
        const tpl = this.templates.find((t) => t.id === this.templateDraftId);
        if (tpl) {
          const dx = world.x - tpl.x;
          const dy = world.y - tpl.y;
          const distPx = Math.hypot(dx, dy);
          const rawUnits = Math.max(
            this.currentGrid.distance,
            Math.round(((distPx / this.currentGrid.size) * this.currentGrid.distance) / 5) * 5,
          );
          const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
          tpl.distance = rawUnits;
          tpl.direction = tpl.t === 'cone' ? (Math.round(deg / 45) * 45) % 360 : Math.round(deg);
          this.scheduler.markDirty();
        }
        return;
      }

      if (this.isDrawingFreehand) {
        const last = this.drawDraftPoints[this.drawDraftPoints.length - 1];
        if (!last || Math.hypot(world.x - last.x, world.y - last.y) >= 4) {
          this.drawDraftPoints.push(world);
          this.scheduler.markDirty();
        }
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
          this.localWallBvh.rebuild(this.walls);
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
        if (this.ruler.isActive) {
          this.ruler.updateDestination(world);
        }
        return;
      }

      if (this.isMarqueeSelecting) {
        this.tokens.updateMarquee(world);
        return;
      }

      // Map Pin hover preview
      const hoveredNote = this.noteRenderer.hitTestNote(this.notes, world, {
        isGm: this.isGm,
        zoomIndependentScale: zoomUiScale,
      });
      if ((hoveredNote?.id ?? null) !== this.hoveredNoteId) {
        this.hoveredNoteId = hoveredNote?.id ?? null;
        this.onNoteHover?.(hoveredNote ? buildNotePreview(hoveredNote, this.journalsById) : null);
        this.scheduler.markDirty();
      }

      const hovered = this.tokens.hitTestToken(world);
      this.tokens.setHoveredToken(hovered?.id ?? null);
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (this.isPanning) {
        this.isPanning = false;
        return;
      }

      if (this.templateDraftId) {
        this.templateDraftId = null;
        this.scheduler.markDirty();
        return;
      }

      if (this.isDrawingFreehand) {
        this.isDrawingFreehand = false;
        if (this.drawDraftPoints.length >= 2) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const p of this.drawDraftPoints) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
          }
          const flat: number[] = [];
          for (const p of this.drawDraftPoints) {
            flat.push(p.x - minX, p.y - minY);
          }
          this.drawings.push(
            createDocument('Drawing', {
              author: this.viewerId,
              x: minX,
              y: minY,
              elevation: this.levels.getActiveLevel()?.bottom ?? 0,
              shape: {
                type: 'freehand',
                width: Math.max(1, maxX - minX),
                height: Math.max(1, maxY - minY),
                points: flat,
              },
              strokeColor: this.viewerColor,
              strokeWidth: 4,
              overhead: true,
            }),
          );
        }
        this.drawDraftPoints = [];
        this.scheduler.markDirty();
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
        this.ruler.clear();
        if (moves.length > 0) {
          void this.handleCommittedTokenMoves(moves, bypassWalls);
        }
        this.scheduler.markDirty();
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
        if (this.ruler.isActive) {
          ev.preventDefault();
          this.ruler.addWaypoint();
          this.scheduler.markDirty();
          return;
        }
        this.spacePressed = true;
        return;
      }

      if (ev.key === 'Escape') {
        if (this.ruler.isActive) {
          this.ruler.clear();
          this.scheduler.markDirty();
        }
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
              this.applyRegionTriggersForToken(id);
            } else {
              void this.visibility
                .checkMovement(fromCenter, toCenter, doc.elevation)
                .then((res) => {
                  if (this.destroyed || res.blocked) return;
                  this.tokens.moveToken(id, doc.x + dx, doc.y + dy, {
                    animate: true,
                    durationMs: 200,
                    freeMove: false,
                  });
                  this.applyRegionTriggersForToken(id);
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

  private async handleCommittedTokenMoves(
    moves: ReadonlyArray<{ id: string; fromX: number; fromY: number; toX: number; toY: number }>,
    bypassWalls: boolean,
  ): Promise<void> {
    for (const m of moves) {
      const doc = this.tokens.getToken(m.id);
      if (!doc) continue;
      if (!bypassWalls) {
        const halfW = doc.width * this.currentGrid.size * 0.5;
        const halfH = doc.height * this.currentGrid.size * 0.5;
        const check = await this.visibility.checkMovement(
          { x: m.fromX + halfW, y: m.fromY + halfH },
          { x: m.toX + halfW, y: m.toY + halfH },
          doc.elevation,
        );
        if (this.destroyed) return;
        if (check.blocked) {
          this.tokens.moveToken(
            m.id,
            check.resolvedPoint.x - halfW,
            check.resolvedPoint.y - halfH,
            { animate: false, snap: false },
          );
        }
      }
      this.applyRegionTriggersForToken(m.id);
    }
  }

  private applyRegionTriggersForToken(tokenId: string): RegionActionResult[] {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return [];
    const center = {
      x: doc.x + doc.width * this.currentGrid.size * 0.5,
      y: doc.y + doc.height * this.currentGrid.size * 0.5,
    };
    const actions = this.regions.evaluateTokenMovement(doc, center);
    for (const act of actions) {
      if (act.behaviorType === 'elevation' && act.newElevation !== undefined) {
        this.tokens.setTokenElevation(tokenId, act.newElevation);
        this.levels.syncActiveLevelToElevation(act.newElevation);
      } else if (
        act.behaviorType === 'teleport' &&
        act.teleportTarget &&
        !act.teleportTarget.sceneId &&
        act.teleportTarget.x !== null &&
        act.teleportTarget.y !== null
      ) {
        this.tokens.moveToken(tokenId, act.teleportTarget.x, act.teleportTarget.y, {
          animate: false,
          snap: false,
        });
        if (act.teleportTarget.elevation !== null) {
          this.tokens.setTokenElevation(tokenId, act.teleportTarget.elevation);
          this.levels.syncActiveLevelToElevation(act.teleportTarget.elevation);
        }
      }
    }
    return actions;
  }
}
