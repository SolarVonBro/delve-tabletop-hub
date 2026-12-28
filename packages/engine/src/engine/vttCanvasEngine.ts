import { Application, Graphics, Ticker, type Texture } from 'pixi.js';
import {
  createDocument,
  isTokenPlayerOwned,
  type AmbientLightDocument,
  type AmbientSoundDocument,
  type DrawingDocument,
  type GridType,
  type JournalEntryDocument,
  type MeasuredTemplateDocument,
  type NoteDocument,
  type PerformanceProfile,
  type RegionDocument,
  type RegionShape,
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
  SoundLayerRenderer,
  type ActivePing,
  type NoteHoverPreview,
  type PingStyle,
} from '../annotations/index.js';
import {
  AuraLayerRenderer,
  AuraManager,
  isTokenInsideAura,
  type EvaluatedAura,
} from '../auras/index.js';
import { CameraController } from '../camera/index.js';
import { FogLayerRenderer, FogOfWarManager } from '../fog/index.js';
import {
  isPointUnderWeatherCover,
  WeatherLayerRenderer,
  type WeatherPreset,
} from '../weather/index.js';
import {
  calibrateGridFromTwoPoints,
  GridRenderer,
  type CalibrationResult,
  type GridConfig,
} from '../grid/index.js';
import { LayerStack, type CanvasLayerName } from '../layers/index.js';
import { LevelManager, TileOverlayRenderer } from '../levels/index.js';
import {
  collectActiveLightSources,
  computeDayNightState,
  evaluatePointIllumination,
  hasAnyAnimatedLight,
  LightingLayerRenderer,
  TOKEN_LIGHT_PRESETS,
  type DarkvisionAppearance,
  type DayNightState,
  type LightHandleKind,
  type ResolvedLightSource,
} from '../lighting/index.js';
import {
  boundsIntersectsRect,
  clamp,
  normalizeRect,
  parseHexColor,
  type Bounds,
  type Point,
} from '../math/index.js';
import { PreferenceManager } from '../preferences/index.js';
import { RegionEngine, RegionLayerRenderer, type RegionActionResult } from '../regions/index.js';
import {
  DynamicRingController,
  RING_STYLE_PRESETS,
  type RingFlashType,
  type RingStylePreset,
} from '../rings/index.js';
import {
  measurePath,
  RulerLayerRenderer,
  SmartRuler,
  type MeasuredRulerPath,
  type PassedWaypoint,
} from '../ruler/index.js';
import { OnDemandRenderScheduler, type RenderDiagnostics } from '../scheduler/index.js';
import {
  getTokensAffectedByTemplate,
  snapTemplatePlacement,
  TemplateLayerRenderer,
} from '../templates/index.js';
import {
  buildTilePyramidSpec,
  createProceduralBattlemapTileLoader,
  createSolidColorTileLoader,
  createStorageTileLoader,
  TilePyramidRenderer,
  TileStreamer,
  type TileLoader,
  type TilePyramidManifest,
} from '../tiles/index.js';
import {
  FlankingAndDistanceRenderer,
  FloatyTextLayer,
  TokenLayerRenderer,
  TokenManager,
  computeTokenDistanceUnits,
  findFlankingPairs,
  shownTokenEffects,
  stopAtWall,
  type DragStop,
  DEFAULT_TURN_MARKER,
  isVideoTokenSource,
  resolveTurnMarker,
  type TurnMarkerSettings,
  type FlankingLineSegment,
  type FloatyTextOptions,
  type ShownTokenEffect,
  type StatusIconLayout,
  type TokenDisplayPolicy,
  type TokenExtraEffectIcon,
  type TokenResourceValue,
  type HoverDistanceRenderInput,
  type TokenVisualState,
} from '../tokens/index.js';
import {
  EffectSequencer,
  VfxLayerRenderer,
  type EffectTrajectoryMode,
  type ProceduralEffectType,
} from '../vfx/index.js';
import {
  evaluateTokenDetection,
  hasTokenStatus,
  isTokenBlinded,
  pointInVisibilityPolygon,
  VisibilityWorkerClient,
  type ComputedLightPolygon,
  type DarknessZoneInput,
  type TokenDetectionResult,
  type VisibilityPolygonRequest,
} from '../vision/index.js';
import {
  createWallChain,
  DoorController,
  dragSharedVertex,
  snapWallPoint,
  splitWallSegment,
  WallBvh,
  WallLayerRenderer,
  weldWallVertices,
  type WallPresetType,
} from '../walls/index.js';
import { DEFAULT_CANVAS_LABELS, type CanvasLabels } from './canvasLabels.js';

/** What the light falls on (Foundry's primary canvas group): coloration techniques react to it. */
const LIT_LAYERS = [
  'background',
  'tilesUnderfoot',
  'drawingsUnder',
  'tokens',
  'tilesOverhead',
  'drawingsOver',
] as const satisfies readonly CanvasLayerName[];
/** Leases of animations that change those layers without marking the canvas dirty. */
const LIT_LAYER_LEASES = ['video-tokens', 'turn-marker', 'sense-pulse', 'token-tweens'] as const;

/** Which tokens the viewer sees through, besides the owned ones (`setOwnerTokenIds`). */
export interface TokenVisionAccess {
  /** Tokens of actors the viewer has OBSERVER or higher permission for. */
  observerTokenIds?: Iterable<string>;
  /** Tokens of actors owned by any player: vision sources while Party Vision is on. */
  playerOwnedTokenIds?: Iterable<string>;
  /** Tokens of the character assigned to the viewer (flanking highlight without a selection). */
  characterTokenIds?: Iterable<string>;
}

export type SceneLayerId =
  | 'tokens'
  | 'measure'
  | 'tiles'
  | 'drawings'
  | 'walls'
  | 'lighting'
  | 'sounds'
  | 'regions'
  | 'notes';

export type SceneObjectKind =
  'token' | 'wall' | 'light' | 'sound' | 'region' | 'tile' | 'note' | 'drawing';

export interface SceneObjectRef {
  kind: SceneObjectKind;
  id: string;
}

export interface CanvasContextMenuEvent {
  ref: SceneObjectRef | null;
  worldPoint: Point;
  clientX: number;
  clientY: number;
  shiftKey?: boolean;
}

export interface CanvasToolParams {
  snapToGrid: boolean;
  wallPreset: WallPresetType;
  wallDir: WallDocument['dir'];
  templateType: MeasuredTemplateDocument['t'];
  fogBrushRadiusPx: number;
  drawStrokeColor: string;
  drawFillColor: string;
  drawFillAlpha: number;
  drawStrokeWidth: number;
  drawOverhead: boolean;
  drawText: string;
  lightBright: number;
  lightDim: number;
  lightColor: string;
  lightDarknessRank: number;
  soundRadius: number;
  soundVolume: number;
  tileOverhead: boolean;
  tileOcclusionMode: TileDocument['occlusion']['mode'];
  tileSrc: string;
  regionHole: boolean;
  regionColor: string;
}

export type CanvasToolMode =
  | 'select'
  | 'target'
  | 'tokenPlace'
  | 'ruler'
  | 'template'
  | 'draw'
  | 'drawSelect'
  | 'drawRect'
  | 'drawEllipse'
  | 'drawPolygon'
  | 'drawText'
  | 'ping'
  | 'walls'
  | 'wallSelect'
  | 'wallSplit'
  | 'lightSelect'
  | 'lightPlace'
  | 'darknessPlace'
  | 'soundSelect'
  | 'soundPlace'
  | 'tileSelect'
  | 'tilePlace'
  | 'regionSelect'
  | 'regionRect'
  | 'regionEllipse'
  | 'regionPolygon'
  | 'noteSelect'
  | 'notePlace'
  | 'calibrate'
  | 'fogReveal'
  | 'fogHide';

/** Screen distance that turns a press on empty canvas into a selection marquee. */
const MARQUEE_DRAG_PX = 5;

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
  onTokenHover?: (tokenId: string | null) => void;
  /** Left button pressed on the canvas (before selection or dragging); `null` = not on a controllable token. */
  onCanvasPress?: (tokenId: string | null) => void;
  /** Plain left click (no modifiers, no drag) on a controllable token with the Select tool. */
  onTokenClick?: (tokenId: string) => void;
  onRegionNotification?: (message: string, gmOnly: boolean) => void;
  onSelectionChange?: (selectedTokenIds: string[]) => void;
  onActiveObjectSelect?: (ref: SceneObjectRef | null) => void;
  onObjectDoubleClick?: (ref: SceneObjectRef) => void;
  onObjectDoubleRightClick?: (ref: SceneObjectRef) => void;
  onObjectContextMenu?: (ev: CanvasContextMenuEvent) => void;
  onSceneMutated?: (reason: string) => void;
  onCameraChange?: () => void;
  onTogglePause?: () => void;
  onOpenControlledSheet?: (tokenId: string) => void;
  getTokenSpeed?: (tokenId: string, action: TokenDocument['movementAction']) => number;
  /**
   * The app routes the rebindable keys (target, delete) through its own hotkey map and calls
   * `toggleTargetSelected()` / `deleteSelectedObject()`; the engine keeps only tool keys
   * (Space, Enter, Escape, arrows).
   */
  appHotkeys?: boolean;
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
  private readonly soundRenderer: SoundLayerRenderer;
  private readonly pingRenderer: PingLayerRenderer;
  private readonly lightingRenderer: LightingLayerRenderer;
  private readonly fogRenderer: FogLayerRenderer;
  private readonly weatherRenderer: WeatherLayerRenderer;
  private readonly vfxRenderer: VfxLayerRenderer;
  private readonly floatyTextLayer: FloatyTextLayer;
  private readonly flankingDistanceRenderer: FlankingAndDistanceRenderer;
  private readonly calibrationOverlay: Graphics;
  private readonly onGridCalibrated?: (result: CalibrationResult) => void;
  private readonly onNoteHover?: (preview: NoteHoverPreview | null) => void;
  private readonly onTokenHover?: (tokenId: string | null) => void;
  private readonly onCanvasPress?: (tokenId: string | null) => void;
  private readonly onTokenClick?: (tokenId: string) => void;
  private pressedTokenId: string | null = null;
  private distanceShowLabel = true;
  private distanceOrigin: ((hoveredTokenId: string) => string | null) | null = null;
  private readonly onRegionNotification?: (message: string, gmOnly: boolean) => void;
  private readonly onSelectionChange?: (selectedTokenIds: string[]) => void;
  private readonly onActiveObjectSelect?: (ref: SceneObjectRef | null) => void;
  private readonly onObjectDoubleClick?: (ref: SceneObjectRef) => void;
  private onObjectDoubleRightClick?: (ref: SceneObjectRef) => void;
  private readonly onObjectContextMenu?: (ev: CanvasContextMenuEvent) => void;
  private readonly onSceneMutated?: (reason: string) => void;
  private readonly onCameraChange?: () => void;
  private onTogglePause?: () => void;
  private onOpenControlledSheet?: (tokenId: string) => void;
  private getTokenSpeed?: (tokenId: string, action: TokenDocument['movementAction']) => number;
  private statusIconResolver: ((slug: string) => string | null) | null = null;
  private tokenDisplayPolicy: TokenDisplayPolicy | null = null;
  private turnMarker: TurnMarkerSettings = DEFAULT_TURN_MARKER;
  private dropTargetTokenId: string | null = null;
  private lastHoveredTokenId: string | null = null;
  private lastSelectedSignature = '';
  private lastEvaluatedAuras: EvaluatedAura[] = [];
  private ownerTokenIds = new Set<string>();
  private ownershipEnforced = false;
  private partyVisionEnabled = false;
  private observerTokenIds: ReadonlySet<string> = new Set();
  private playerOwnedTokenIds: ReadonlySet<string> | null = null;
  private characterTokenIds: ReadonlySet<string> | null = null;
  private tokenReachResolver: ((tokenId: string) => number | null) | null = null;
  private canvasLabels: Partial<CanvasLabels> | null = null;
  private canDeleteTokens = false;
  private gamePaused = false;
  private unconstrainedMovement = false;
  private distanceDisplayMode: 'always' | 'encounters' | 'never' = 'always';
  private distanceLineWidth = 2;
  private inCombat = false;
  private combatantTokenIds: ReadonlySet<string> = new Set();
  private altPressed = false;
  private dragRulerHidden = false;
  private dragMovementAction: TokenDocument['movementAction'] = 'walk';
  /** Since the last frame an animation changed the layers the lights fall on. */
  private litLayersMoved = false;
  private dragElevation = 0;
  private dragElevationStart = 0;
  private copiedTokens: TokenDocument[] = [];
  private lastPointerWorld: Point = { x: 0, y: 0 };
  private lastRightClickAt = 0;
  private lastRightClickRefKey = '';
  private longPressPingTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressStartScreen: Point | null = null;
  private longPressWorld: Point | null = null;
  private longPressModifiers = { altKey: false, shiftKey: false };
  private heldMoveCodes = new Set<string>();
  private detectedTokens = new Map<string, TokenDetectionResult>();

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
  private sounds: AmbientSoundDocument[] = [];
  private journalsById = new Map<string, JournalEntryDocument>();
  private ambientLights: AmbientLightDocument[] = [];
  private activeLightSources: ResolvedLightSource[] = [];
  private lightPolygonsById = new Map<string, ComputedLightPolygon>();
  private liveVisionPolygons: Float32Array[] = [];
  private liveDarkvisionPolygons: Array<{
    origin: Point;
    radiusPx: number;
    polygon: Float32Array;
    appearance?: DarkvisionAppearance;
  }> = [];
  private viewerHasLowLight = false;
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
  private readonly appHotkeys: boolean;
  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;

  // Interactive layer, tool & selection state (Phase 17 / Phase 23 strict layer visibility)
  private activeLayer: SceneLayerId = 'tokens';
  private toolMode: CanvasToolMode = 'select';
  private showMapNotes = false;
  private gmVisionPreviewActive = false;
  private selectedObject: SceneObjectRef | null = null;
  private toolParams: CanvasToolParams = {
    snapToGrid: true,
    wallPreset: 'normal',
    wallDir: 'both',
    templateType: 'cone',
    fogBrushRadiusPx: 180,
    drawStrokeColor: '#e6e4e0',
    drawFillColor: '#c9b07a',
    drawFillAlpha: 0.2,
    drawStrokeWidth: 4,
    drawOverhead: true,
    drawText: '',
    lightBright: 20,
    lightDim: 40,
    lightColor: '#f5b864',
    lightDarknessRank: 2,
    soundRadius: 25,
    soundVolume: 0.6,
    tileOverhead: false,
    tileOcclusionMode: 'fade',
    tileSrc: '',
    regionHole: false,
    regionColor: '#c9b07a',
  };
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
  private templatePreviewId: string | null = null;
  private drawDraftPoints: Point[] = [];
  private drawShapeStart: Point | null = null;
  private drawShapeCurrent: Point | null = null;
  private regionDraftPoints: Point[] = [];
  private regionShapeStart: Point | null = null;
  private regionShapeCurrent: Point | null = null;
  private tileDraftStart: Point | null = null;
  private tileDraftCurrent: Point | null = null;
  private draggingObject: {
    ref: SceneObjectRef;
    startWorld: Point;
    origX: number;
    origY: number;
    moved: boolean;
  } | null = null;
  private draggingLightHandle: {
    lightId: string;
    handle: LightHandleKind;
    moved: boolean;
  } | null = null;
  private draggingSoundRadius: {
    soundId: string;
    moved: boolean;
  } | null = null;
  private placingLightId: string | null = null;
  private placingSoundId: string | null = null;
  private isDrawingFreehand = false;
  private hoveredNoteId: string | null = null;
  private usePathfinding = false;
  private tokenSpeed = 25;

  private isTargetMarqueeSelecting = false;
  private isPanning = false;
  private rightButtonPanning = false;
  private rightDownScreen: Point = { x: 0, y: 0 };
  private rightDownWorld: Point = { x: 0, y: 0 };
  private rightMoved = false;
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
    this.appHotkeys = options.appHotkeys ?? false;
    this.onGridCalibrated = options.onGridCalibrated;
    this.onNoteHover = options.onNoteHover;
    this.onTokenHover = options.onTokenHover;
    this.onCanvasPress = options.onCanvasPress;
    this.onTokenClick = options.onTokenClick;
    this.onRegionNotification = options.onRegionNotification;
    this.onSelectionChange = options.onSelectionChange;
    this.onActiveObjectSelect = options.onActiveObjectSelect;
    this.onObjectDoubleClick = options.onObjectDoubleClick;
    this.onObjectDoubleRightClick = options.onObjectDoubleRightClick;
    this.onObjectContextMenu = options.onObjectContextMenu;
    this.onSceneMutated = options.onSceneMutated;
    this.onCameraChange = options.onCameraChange;
    this.onTogglePause = options.onTogglePause;
    this.onOpenControlledSheet = options.onOpenControlledSheet;
    this.getTokenSpeed = options.getTokenSpeed;

    this.preferences = new PreferenceManager(options.initialProfile ?? 'balanced');
    this.currentGrid = {
      type: 'square',
      size: 100,
      distance: 5,
      // No scene yet: `CanvasLabels.distanceUnit` stands in until one names its unit
      units: '',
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
        if (this.scheduler) {
          this.syncAnimationLeases();
          this.scheduler.markDirty();
        }
        this.onCameraChange?.();
      },
    });

    this.layers = new LayerStack();
    this.gridRenderer = new GridRenderer();
    this.tileRenderer = new TilePyramidRenderer();
    this.tileOverlayRenderer = new TileOverlayRenderer(() => this.scheduler.markDirty());
    this.auraRenderer = new AuraLayerRenderer(() => this.scheduler.markDirty());
    this.tokenRenderer = new TokenLayerRenderer(() => this.scheduler.markDirty());
    this.wallRenderer = new WallLayerRenderer();
    this.regionRenderer = new RegionLayerRenderer();
    this.templateRenderer = new TemplateLayerRenderer();
    this.rulerRenderer = new RulerLayerRenderer();
    this.drawingRenderer = new DrawingLayerRenderer();
    this.noteRenderer = new NoteLayerRenderer();
    this.soundRenderer = new SoundLayerRenderer();
    this.pingRenderer = new PingLayerRenderer();
    this.lightingRenderer = new LightingLayerRenderer();
    this.fogRenderer = new FogLayerRenderer();
    this.weatherRenderer = new WeatherLayerRenderer();
    this.vfxRenderer = new VfxLayerRenderer();
    this.floatyTextLayer = new FloatyTextLayer();
    this.flankingDistanceRenderer = new FlankingAndDistanceRenderer();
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
    this.layers.getLayer('weather').addChild(this.weatherRenderer.view);
    this.layers.getLayer('vfx').addChild(this.vfxRenderer.graphics);
    this.layers
      .getLayer('interface')
      .addChild(
        this.tokenRenderer.tokensInterface,
        this.wallRenderer.doorControlsView,
        this.lightingRenderer.controlsView,
        this.soundRenderer.view,
        this.noteRenderer.view,
        this.rulerRenderer.view,
        this.flankingDistanceRenderer.view,
        this.floatyTextLayer.view,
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
    this.tokens.setShownFilter((state) => this.isTokenShown(state));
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
   * Swaps the background of the current scene (an image pyramid that finished slicing, or the
   * plain colour) without reloading tokens, walls, fog or the camera.
   */
  setSceneBackground(
    options: {
      tileLoader?: TileLoader<Texture>;
      tileManifest?: TilePyramidManifest;
      plainBackground?: boolean;
    } = {},
  ): void {
    if (!this.currentScene) return;
    this.rebuildBackground(this.currentScene, options);
    this.scheduler.markDirty();
  }

  private rebuildBackground(
    scene: SceneDocument,
    options: {
      tileLoader?: TileLoader<Texture>;
      tileManifest?: TilePyramidManifest;
      plainBackground?: boolean;
    },
  ): void {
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
        : options.plainBackground
          ? createSolidColorTileLoader(scene.background.color)
          : createProceduralBattlemapTileLoader(scene.width, scene.height));

    this.tileStreamer = new TileStreamer<Texture>({
      spec,
      loader,
      vramBudgetBytes: this.preferences.getConfig().tileVramBudgetBytes,
      onTileReady: () => {
        this.scheduler.markDirty();
      },
    });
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
      /** The background image is still loading: draw the plain scene colour meanwhile. */
      plainBackground?: boolean;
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
    this.sounds = structuredClone(scene.sounds);
    this.journalsById = new Map(options.journalsById ?? []);
    this.ambientLights = structuredClone(scene.lights);
    this.globalDarkness = scene.darkness;
    this.globalLightEnabled = scene.globalLight.enabled;
    this.fogEnabled = scene.fogExploration;
    this.weatherRenderer.setConfig(scene.weather ?? 'none', scene.weatherIntensity ?? 0.6);
    this.selectedObject = null;
    this.drawDraftPoints = [];
    this.drawShapeStart = null;
    this.drawShapeCurrent = null;
    this.regionDraftPoints = [];
    this.regionShapeStart = null;
    this.regionShapeCurrent = null;
    this.tileDraftStart = null;
    this.tileDraftCurrent = null;
    this.draggingObject = null;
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

    this.rebuildBackground(scene, options);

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

  private isOwnTarget(state: TokenVisualState): boolean {
    return state.targets.some((target) => target.userId === this.viewerId);
  }

  /** Who looks at the canvas: targets, pings, rulers, drawings and explored fog belong to this user. */
  setViewer(viewer: { id: string; color?: string }): void {
    const color = viewer.color ?? this.viewerColor;
    if (viewer.id === this.viewerId && color === this.viewerColor) return;
    this.tokens.renameTargetUser(this.viewerId, viewer.id, color);
    this.viewerId = viewer.id;
    this.viewerColor = color;
    this.ruler.setUser(viewer.id, color);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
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
    this.drawShapeStart = null;
    this.drawShapeCurrent = null;
    this.regionDraftPoints = [];
    this.regionShapeStart = null;
    this.regionShapeCurrent = null;
    this.tileDraftStart = null;
    this.tileDraftCurrent = null;
    this.draggingObject = null;
    this.draggingLightHandle = null;
    this.draggingSoundRadius = null;
    this.placingLightId = null;
    this.placingSoundId = null;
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

  getToolMode(): CanvasToolMode {
    return this.toolMode;
  }

  setActiveLayer(layer: SceneLayerId): void {
    if (this.activeLayer === layer) return;
    this.activeLayer = layer;
    this.wallDraftPoints = [];
    this.wallDraftCursor = null;
    this.drawDraftPoints = [];
    this.drawShapeStart = null;
    this.drawShapeCurrent = null;
    this.regionDraftPoints = [];
    this.regionShapeStart = null;
    this.regionShapeCurrent = null;
    this.tileDraftStart = null;
    this.tileDraftCurrent = null;
    this.draggingObject = null;
    this.draggingLightHandle = null;
    this.draggingSoundRadius = null;
    this.placingLightId = null;
    this.placingSoundId = null;
    if (layer !== 'notes' && !this.showMapNotes && this.hoveredNoteId) {
      this.hoveredNoteId = null;
      this.onNoteHover?.(null);
    }
    if (this.isGm) {
      this.fogRenderer.invalidate();
      this.scheduleVisibilityRecompute();
    }
    this.scheduler.markDirty();
  }

  getActiveLayer(): SceneLayerId {
    return this.activeLayer;
  }

  setShowMapNotes(visible: boolean): void {
    if (this.showMapNotes === visible) return;
    this.showMapNotes = visible;
    if (!visible && this.activeLayer !== 'notes' && this.hoveredNoteId) {
      this.hoveredNoteId = null;
      this.onNoteHover?.(null);
    }
    this.scheduler.markDirty();
  }

  getShowMapNotes(): boolean {
    return this.showMapNotes;
  }

  isGmVisionPreviewActive(): boolean {
    return this.gmVisionPreviewActive;
  }

  setToolParams(patch: Partial<CanvasToolParams>): CanvasToolParams {
    this.toolParams = { ...this.toolParams, ...patch };
    if (patch.wallPreset) this.wallPreset = patch.wallPreset;
    if (patch.templateType) this.templateType = patch.templateType;
    if (patch.fogBrushRadiusPx !== undefined) {
      this.fogBrushRadiusPx = clamp(patch.fogBrushRadiusPx, 32, 600);
      this.toolParams.fogBrushRadiusPx = this.fogBrushRadiusPx;
    }
    this.scheduler.markDirty();
    return { ...this.toolParams };
  }

  getToolParams(): CanvasToolParams {
    return { ...this.toolParams };
  }

  setJournals(journals: ReadonlyMap<string, JournalEntryDocument>): void {
    this.journalsById = new Map(journals);
    this.scheduler.markDirty();
  }

  /**
   * Serializes the live canvas scene state into a full `SceneDocument` snapshot
   * suitable for persistence, Undo/Redo, and delta synchronization.
   */
  exportSceneDocument(): SceneDocument | null {
    if (!this.currentScene) return null;
    return {
      ...structuredClone(this.currentScene),
      grid: { ...this.currentGrid },
      darkness: this.globalDarkness,
      globalLight: {
        ...this.currentScene.globalLight,
        enabled: this.globalLightEnabled,
      },
      fogExploration: this.fogEnabled,
      levels: this.levels.getLevels(),
      tokens: this.tokens.getAllTokens(),
      walls: structuredClone(this.walls),
      lights: structuredClone(this.ambientLights),
      sounds: structuredClone(this.sounds),
      tiles: structuredClone(this.tiles),
      templates: structuredClone([...this.getTemplates()]),
      drawings: structuredClone(this.drawings),
      notes: structuredClone(this.notes),
      regions: this.regions.getRegions(),
    };
  }

  /**
   * Restores a full scene snapshot (used by Undo/Redo & live config rollback)
   * while preserving the user's current camera position and zoom level.
   */
  applySceneSnapshot(scene: SceneDocument): void {
    const prevDimensions = this.currentScene
      ? `${this.currentScene.width}x${this.currentScene.height}x${this.currentScene.padding}`
      : '';
    this.currentScene = structuredClone(scene);
    this.currentGrid = { ...scene.grid };
    this.walls = structuredClone(scene.walls);
    this.localWallBvh.rebuild(this.walls);
    this.tiles = structuredClone(scene.tiles);
    this.templates = structuredClone(scene.templates);
    this.drawings = structuredClone(scene.drawings);
    this.notes = structuredClone(scene.notes);
    this.sounds = structuredClone(scene.sounds);
    this.ambientLights = structuredClone(scene.lights);
    this.globalDarkness = scene.darkness;
    this.globalLightEnabled = scene.globalLight.enabled;
    this.fogEnabled = scene.fogExploration;
    this.weatherRenderer.setConfig(scene.weather ?? 'none', scene.weatherIntensity ?? 0.6);

    if (this.app) {
      this.app.renderer.background.color = parseHexColor(scene.background.color, 0x1c1c1e);
    }

    const nextDimensions = `${scene.width}x${scene.height}x${scene.padding}`;
    if (nextDimensions !== prevDimensions) {
      this.camera.setSceneDimensions(scene.width, scene.height, scene.padding);
    }

    this.doors.syncWalls(this.walls);
    this.levels.setLevels(scene.levels);
    this.regions.setRegions(scene.regions);
    this.regions.seedTokens(scene.tokens, scene.grid.size);
    this.fogManager?.setSharedFog(scene.sharedFog);
    this.fogRenderer.invalidate();
    this.tokens.setGrid(this.currentGrid);
    this.tokens.setTokens(scene.tokens);
    this.gridRenderer.invalidate();

    void this.visibility.syncWalls(this.walls).then(() => {
      if (!this.destroyed) {
        this.scheduleVisibilityRecompute();
      }
    });

    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  /**
   * Live-updates Scene metadata, background, dimensions, grid, lighting, fog, playlist, or levels.
   */
  updateSceneConfig(
    patch: Partial<
      Pick<
        SceneDocument,
        | 'name'
        | 'navigation'
        | 'navName'
        | 'background'
        | 'foreground'
        | 'width'
        | 'height'
        | 'padding'
        | 'grid'
        | 'darkness'
        | 'globalLight'
        | 'fogExploration'
        | 'sharedFog'
        | 'weather'
        | 'weatherIntensity'
        | 'playlistId'
        | 'levels'
      >
    >,
  ): SceneDocument | null {
    if (!this.currentScene) return null;
    if (patch.name !== undefined) this.currentScene.name = patch.name;
    if (patch.navigation !== undefined) this.currentScene.navigation = patch.navigation;
    if (patch.navName !== undefined) this.currentScene.navName = patch.navName;
    if (patch.background !== undefined) {
      this.currentScene.background = { ...this.currentScene.background, ...patch.background };
      if (this.app) {
        this.app.renderer.background.color = parseHexColor(
          this.currentScene.background.color,
          0x1c1c1e,
        );
      }
    }
    if (patch.foreground !== undefined) {
      this.currentScene.foreground = patch.foreground;
    }
    let dimsChanged = false;
    if (patch.width !== undefined && patch.width !== this.currentScene.width) {
      this.currentScene.width = Math.max(400, Math.round(patch.width));
      dimsChanged = true;
    }
    if (patch.height !== undefined && patch.height !== this.currentScene.height) {
      this.currentScene.height = Math.max(400, Math.round(patch.height));
      dimsChanged = true;
    }
    if (patch.padding !== undefined && patch.padding !== this.currentScene.padding) {
      this.currentScene.padding = clamp(patch.padding, 0, 0.5);
      dimsChanged = true;
    }
    if (dimsChanged) {
      this.camera.setSceneDimensions(
        this.currentScene.width,
        this.currentScene.height,
        this.currentScene.padding,
      );
      this.gridRenderer.invalidate();
    }
    if (patch.grid !== undefined) {
      this.setGrid(patch.grid);
    }
    if (patch.darkness !== undefined) {
      this.globalDarkness = clamp(patch.darkness, 0, 1);
      this.currentScene.darkness = this.globalDarkness;
      this.dayNightState = undefined;
    }
    if (patch.globalLight !== undefined) {
      this.currentScene.globalLight = { ...this.currentScene.globalLight, ...patch.globalLight };
      this.globalLightEnabled = this.currentScene.globalLight.enabled;
    }
    if (patch.fogExploration !== undefined) {
      this.fogEnabled = patch.fogExploration;
      this.currentScene.fogExploration = patch.fogExploration;
      this.fogRenderer.invalidate();
    }
    if (patch.sharedFog !== undefined) {
      this.currentScene.sharedFog = patch.sharedFog;
      this.fogManager?.setSharedFog(patch.sharedFog);
      this.fogRenderer.invalidate();
    }
    if (patch.weather !== undefined || patch.weatherIntensity !== undefined) {
      if (patch.weather !== undefined) {
        this.currentScene.weather = patch.weather;
      }
      if (patch.weatherIntensity !== undefined) {
        this.currentScene.weatherIntensity = clamp(patch.weatherIntensity, 0.1, 1);
      }
      this.weatherRenderer.setConfig(
        this.currentScene.weather,
        this.currentScene.weatherIntensity ?? 0.6,
      );
      this.syncAnimationLeases();
    }
    if (patch.playlistId !== undefined) {
      this.currentScene.playlistId = patch.playlistId;
    }
    if (patch.levels !== undefined) {
      this.currentScene.levels = structuredClone(patch.levels);
      this.levels.setLevels(patch.levels);
    }
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
    return this.exportSceneDocument();
  }

  // -------------------------------------------------------------------------
  // Phase 17 — Full Object Selection & CRUD for all 8 Scene Object Kinds
  // -------------------------------------------------------------------------
  selectObject(ref: SceneObjectRef | null): void {
    const prevKey = this.selectedObject
      ? `${this.selectedObject.kind}:${this.selectedObject.id}`
      : '';
    const nextKey = ref ? `${ref.kind}:${ref.id}` : '';
    this.selectedObject = ref ? { ...ref } : null;
    if (ref?.kind === 'token') {
      this.tokens.selectToken(ref.id, false);
    } else if (ref !== null) {
      this.tokens.clearSelection();
    }
    if (prevKey !== nextKey) {
      this.onActiveObjectSelect?.(this.selectedObject ? { ...this.selectedObject } : null);
      this.fogRenderer.invalidate();
      this.scheduleVisibilityRecompute();
    }
    this.scheduler.markDirty();
  }

  getSelectedObject(): SceneObjectRef | null {
    return this.selectedObject ? { ...this.selectedObject } : null;
  }

  hitTestSceneObject(worldPoint: Point): SceneObjectRef | null {
    const zoomUiScale = this.camera.getZoomIndependentScale();
    const activeElevation = this.levels.getActiveLevel()?.bottom ?? null;

    const testByLayer = (layer: SceneLayerId): SceneObjectRef | null => {
      switch (layer) {
        case 'tokens': {
          const hit = this.tokens.hitTestToken(worldPoint);
          return hit ? { kind: 'token', id: hit.id } : null;
        }
        case 'walls': {
          if (!this.isGm) return null;
          const wall = this.wallRenderer.hitTestWall(this.walls, worldPoint, zoomUiScale);
          return wall ? { kind: 'wall', id: wall.id } : null;
        }
        case 'lighting': {
          if (!this.isGm) return null;
          const light = this.lightingRenderer.hitTestLight(this.ambientLights, worldPoint, {
            isGm: this.isGm,
            zoomIndependentScale: zoomUiScale,
          });
          return light ? { kind: 'light', id: light.id } : null;
        }
        case 'sounds': {
          if (!this.isGm) return null;
          const sound = this.soundRenderer.hitTestSound(this.sounds, worldPoint, {
            isGm: this.isGm,
            zoomIndependentScale: zoomUiScale,
          });
          return sound ? { kind: 'sound', id: sound.id } : null;
        }
        case 'regions': {
          const region = this.regionRenderer.hitTestRegion(this.regions.getRegions(), worldPoint, {
            isGm: this.isGm,
            activeElevation,
          });
          return region ? { kind: 'region', id: region.id } : null;
        }
        case 'tiles': {
          if (!this.isGm) return null;
          const wantOverhead = this.toolParams.tileOverhead;
          let fallback: TileDocument | null = null;
          for (let i = this.tiles.length - 1; i >= 0; i--) {
            const tile = this.tiles[i]!;
            if (
              worldPoint.x >= tile.x &&
              worldPoint.x <= tile.x + tile.width &&
              worldPoint.y >= tile.y &&
              worldPoint.y <= tile.y + tile.height
            ) {
              if (Boolean(tile.overhead) === wantOverhead) {
                return { kind: 'tile', id: tile.id };
              }
              if (!fallback) fallback = tile;
            }
          }
          return fallback ? { kind: 'tile', id: fallback.id } : null;
        }
        case 'notes': {
          if (this.activeLayer !== 'notes' && !this.showMapNotes) return null;
          const note = this.noteRenderer.hitTestNote(this.notes, worldPoint, {
            isGm: this.isGm,
            zoomIndependentScale: zoomUiScale,
          });
          return note ? { kind: 'note', id: note.id } : null;
        }
        case 'drawings': {
          const drawing = this.drawingRenderer.hitTestDrawing(this.drawings, worldPoint, {
            isGm: this.isGm,
          });
          return drawing ? { kind: 'drawing', id: drawing.id } : null;
        }
        case 'measure':
          return null;
      }
    };

    // Prioritize the currently active layer, then fall back to visible interactive pins/tokens
    const primary = testByLayer(this.activeLayer);
    if (primary) return primary;

    if (this.activeLayer !== 'notes' && this.showMapNotes) {
      const noteHit = testByLayer('notes');
      if (noteHit) return noteHit;
    }
    if (this.activeLayer !== 'tokens') {
      const tokHit = testByLayer('tokens');
      if (tokHit) return tokHit;
    }
    return null;
  }

  deleteSelectedObject(): boolean {
    // Multi-select token deletion takes precedence on the Tokens layer and enforces GM / TOKEN_DELETE permissions
    if (this.activeLayer === 'tokens') {
      const selectedTokens = this.tokens.getSelectedIds();
      if (selectedTokens.length > 0) {
        if (!this.isGm && !this.canDeleteTokens) return false;
        let removedAny = false;
        for (const id of selectedTokens) {
          if (!this.isGm && !this.tokens.canControlToken(id)) continue;
          if (this.tokens.removeToken(id)) removedAny = true;
        }
        if (removedAny) {
          if (this.selectedObject?.kind === 'token') this.selectObject(null);
          this.scheduleVisibilityRecompute();
          this.scheduler.markDirty();
          this.onSceneMutated?.('delete:token');
        }
        return removedAny;
      }
    }

    if (this.selectedObject) {
      const { kind, id } = this.selectedObject;
      let removed = false;
      switch (kind) {
        case 'token':
          if (!this.isGm && (!this.canDeleteTokens || !this.tokens.canControlToken(id))) {
            return false;
          }
          removed = this.deleteToken(id);
          break;
        case 'wall':
          if (!this.isGm) return false;
          removed = this.deleteWall(id);
          break;
        case 'light':
          if (!this.isGm) return false;
          removed = this.deleteLight(id);
          break;
        case 'sound':
          if (!this.isGm) return false;
          removed = this.deleteSound(id);
          break;
        case 'region':
          if (!this.isGm) return false;
          removed = this.deleteRegion(id);
          break;
        case 'tile':
          if (!this.isGm) return false;
          removed = this.deleteTile(id);
          break;
        case 'note':
          if (!this.isGm) return false;
          removed = this.deleteNote(id);
          break;
        case 'drawing':
          removed = this.deleteDrawing(id);
          break;
      }
      if (removed) {
        this.selectObject(null);
        this.onSceneMutated?.(`delete:${kind}`);
      }
      return removed;
    }

    const tokenIds = this.tokens.getSelectedIds();
    if (tokenIds.length > 0 && (this.isGm || this.canDeleteTokens)) {
      let removedAny = false;
      for (const id of tokenIds) {
        if (!this.isGm && !this.tokens.canControlToken(id)) continue;
        if (this.tokens.removeToken(id)) removedAny = true;
      }
      if (removedAny) {
        this.scheduleVisibilityRecompute();
        this.scheduler.markDirty();
        this.onSceneMutated?.('delete:token');
      }
      return removedAny;
    }
    return false;
  }

  // Tokens CRUD
  addToken(partial: Partial<TokenDocument> & { x: number; y: number }): TokenDocument {
    const doc = createDocument('Token', {
      name: partial.name ?? 'Token',
      ...partial,
    });
    this.tokens.upsertToken(doc);
    this.refreshActiveLightSourcesSync();
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return structuredClone(doc);
  }

  updateToken(tokenId: string, patch: Partial<TokenDocument>): TokenDocument | null {
    const existing = this.tokens.getToken(tokenId);
    if (!existing) return null;
    const updated: TokenDocument = {
      ...existing,
      ...structuredClone(patch),
      id: existing.id,
      texture: patch.texture ? { ...existing.texture, ...patch.texture } : existing.texture,
      sight: patch.sight ? { ...existing.sight, ...patch.sight } : existing.sight,
      light: patch.light
        ? {
            ...existing.light,
            ...patch.light,
            animation: patch.light.animation
              ? { ...existing.light.animation, ...patch.light.animation }
              : existing.light.animation,
          }
        : existing.light,
      ring: patch.ring ? { ...existing.ring, ...patch.ring } : existing.ring,
    };
    this.tokens.upsertToken(updated);
    this.refreshActiveLightSourcesSync();
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteToken(tokenId: string): boolean {
    const ok = this.tokens.removeToken(tokenId);
    if (ok) {
      this.refreshActiveLightSourcesSync();
      this.scheduleVisibilityRecompute();
      this.syncAnimationLeases();
      this.scheduler.markDirty();
    }
    return ok;
  }

  // Walls CRUD
  updateWall(wallId: string, patch: Partial<WallDocument>): WallDocument | null {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1) return null;
    const prev = this.walls[idx]!;
    const updated: WallDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
      elevation: patch.elevation ? { ...prev.elevation, ...patch.elevation } : prev.elevation,
    };
    this.walls[idx] = updated;
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    void this.visibility.patchWalls([updated], []).then(() => {
      if (!this.destroyed) this.scheduleVisibilityRecompute();
    });
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteWall(wallId: string): boolean {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1) return false;
    this.walls.splice(idx, 1);
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    void this.visibility.patchWalls([], [wallId]).then(() => {
      if (!this.destroyed) this.scheduleVisibilityRecompute();
    });
    this.scheduler.markDirty();
    return true;
  }

  clearWalls(): void {
    this.walls = [];
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    void this.visibility.syncWalls(this.walls).then(() => {
      if (!this.destroyed) this.scheduleVisibilityRecompute();
    });
    this.scheduler.markDirty();
  }

  splitWallAt(wallId: string, splitPoint: Point): WallDocument[] | null {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1) return null;
    const split = splitWallSegment(this.walls[idx]!, splitPoint);
    if (!split) return null;
    this.walls.splice(idx, 1, split[0], split[1]);
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    void this.visibility.syncWalls(this.walls).then(() => {
      if (!this.destroyed) this.scheduleVisibilityRecompute();
    });
    this.scheduler.markDirty();
    return split.map((w) => structuredClone(w));
  }

  weldAllWalls(tolerance = 6): number {
    const before = this.walls.length;
    this.walls = weldWallVertices(this.walls, tolerance);
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    void this.visibility.syncWalls(this.walls).then(() => {
      if (!this.destroyed) this.scheduleVisibilityRecompute();
    });
    this.scheduler.markDirty();
    return before;
  }

  // Lights CRUD
  addLight(
    partial: Omit<Partial<AmbientLightDocument>, 'config'> & {
      x: number;
      y: number;
      config?: Partial<AmbientLightDocument['config']>;
    },
  ): AmbientLightDocument {
    const doc = createDocument('AmbientLight', {
      ...partial,
      config: {
        bright: this.toolParams.lightBright,
        dim: this.toolParams.lightDim,
        color: this.toolParams.lightColor,
        alpha: 0.45,
        angle: 360,
        attenuation: 0.5,
        luminosity: 0.5,
        saturation: 0,
        contrast: 0,
        shadows: 0,
        priority: 0,
        negative: false,
        darknessRank: this.toolParams.lightDarknessRank,
        darkness: { min: 0, max: 1 },
        animation: { type: 'none', speed: 5, intensity: 5, reverse: false },
        ...(partial.config ?? {}),
      },
    });
    this.ambientLights.push(doc);
    this.refreshActiveLightSourcesSync();
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return structuredClone(doc);
  }

  updateLight(
    lightId: string,
    patch: Omit<Partial<AmbientLightDocument>, 'config'> & {
      config?: Partial<AmbientLightDocument['config']>;
    },
  ): AmbientLightDocument | null {
    const idx = this.ambientLights.findIndex((l) => l.id === lightId);
    if (idx === -1) return null;
    const prev = this.ambientLights[idx]!;
    const updated: AmbientLightDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
      config: patch.config
        ? {
            ...prev.config,
            ...structuredClone(patch.config),
            darkness: patch.config.darkness
              ? { ...prev.config.darkness, ...patch.config.darkness }
              : prev.config.darkness,
            animation: patch.config.animation
              ? { ...prev.config.animation, ...patch.config.animation }
              : prev.config.animation,
          }
        : prev.config,
    };
    this.ambientLights[idx] = updated;
    this.refreshActiveLightSourcesSync();
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteLight(lightId: string): boolean {
    const idx = this.ambientLights.findIndex((l) => l.id === lightId);
    if (idx === -1) return false;
    this.ambientLights.splice(idx, 1);
    this.refreshActiveLightSourcesSync();
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return true;
  }

  clearLights(): void {
    this.ambientLights = [];
    this.refreshActiveLightSourcesSync();
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  /**
   * Synchronously refreshes `activeLightSources` so color, alpha, attenuation, luminosity,
   * saturation, contrast, shadows, and animation changes apply on the very next GPU frame
   * without waiting for the asynchronous Web Worker visibility roundtrip.
   */
  private refreshActiveLightSourcesSync(): void {
    const activeLevel = this.levels.getActiveLevel();
    const visibleTokens = this.tokens.getVisibleTokensSorted().map((t) => t.document);
    const lightsForFloor = activeLevel
      ? this.levels.filterLightsForElevation(this.ambientLights, activeLevel.bottom)
      : this.ambientLights;
    this.activeLightSources = collectActiveLightSources(
      lightsForFloor,
      visibleTokens,
      this.currentGrid,
      this.globalDarkness,
      this.isGm,
    );
  }

  // AmbientSounds CRUD
  getSounds(): AmbientSoundDocument[] {
    return structuredClone(this.sounds);
  }

  addSound(
    partial: Partial<AmbientSoundDocument> & { x: number; y: number },
  ): AmbientSoundDocument {
    const doc = createDocument('AmbientSound', {
      radius: this.toolParams.soundRadius,
      volume: this.toolParams.soundVolume,
      ...partial,
    });
    this.sounds.push(doc);
    this.scheduler.markDirty();
    return structuredClone(doc);
  }

  updateSound(soundId: string, patch: Partial<AmbientSoundDocument>): AmbientSoundDocument | null {
    const idx = this.sounds.findIndex((s) => s.id === soundId);
    if (idx === -1) return null;
    const prev = this.sounds[idx]!;
    const updated: AmbientSoundDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
      darkness: patch.darkness ? { ...prev.darkness, ...patch.darkness } : prev.darkness,
    };
    this.sounds[idx] = updated;
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteSound(soundId: string): boolean {
    const idx = this.sounds.findIndex((s) => s.id === soundId);
    if (idx === -1) return false;
    this.sounds.splice(idx, 1);
    this.scheduler.markDirty();
    return true;
  }

  clearSounds(): void {
    this.sounds = [];
    this.scheduler.markDirty();
  }

  // Regions CRUD
  addRegion(partial: Partial<RegionDocument>): RegionDocument {
    const doc = createDocument('Region', {
      name: partial.name ?? 'Region',
      color: partial.color ?? this.toolParams.regionColor,
      ...partial,
    });
    const list = this.regions.getRegions();
    list.push(doc);
    this.regions.setRegions(list);
    this.scheduler.markDirty();
    return structuredClone(doc);
  }

  updateRegion(regionId: string, patch: Partial<RegionDocument>): RegionDocument | null {
    const list = this.regions.getRegions();
    const idx = list.findIndex((r) => r.id === regionId);
    if (idx === -1) return null;
    const prev = list[idx]!;
    const updated: RegionDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
      elevation: patch.elevation ? { ...prev.elevation, ...patch.elevation } : prev.elevation,
    };
    list[idx] = updated;
    this.regions.setRegions(list);
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteRegion(regionId: string): boolean {
    const list = this.regions.getRegions();
    const next = list.filter((r) => r.id !== regionId);
    if (next.length === list.length) return false;
    this.regions.setRegions(next);
    this.scheduler.markDirty();
    return true;
  }

  clearRegions(): void {
    this.regions.setRegions([]);
    this.scheduler.markDirty();
  }

  // Tiles CRUD
  getTiles(): TileDocument[] {
    return structuredClone(this.tiles);
  }

  addTile(partial: Partial<TileDocument> & { x: number; y: number }): TileDocument {
    const doc = createDocument('Tile', {
      width: this.currentGrid.size * 2,
      height: this.currentGrid.size * 2,
      overhead: this.toolParams.tileOverhead,
      occlusion: {
        mode: this.toolParams.tileOcclusionMode,
        alpha: 0.25,
      },
      texture: {
        src: this.toolParams.tileSrc,
        scaleX: 1,
        scaleY: 1,
        tint: '#ffffff',
      },
      ...partial,
    });
    this.tiles.push(doc);
    this.scheduler.markDirty();
    return structuredClone(doc);
  }

  updateTile(tileId: string, patch: Partial<TileDocument>): TileDocument | null {
    const idx = this.tiles.findIndex((t) => t.id === tileId);
    if (idx === -1) return null;
    const prev = this.tiles[idx]!;
    const updated: TileDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
      texture: patch.texture ? { ...prev.texture, ...patch.texture } : prev.texture,
      occlusion: patch.occlusion ? { ...prev.occlusion, ...patch.occlusion } : prev.occlusion,
    };
    this.tiles[idx] = updated;
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteTile(tileId: string): boolean {
    const idx = this.tiles.findIndex((t) => t.id === tileId);
    if (idx === -1) return false;
    this.tiles.splice(idx, 1);
    this.scheduler.markDirty();
    return true;
  }

  clearTiles(): void {
    this.tiles = [];
    this.scheduler.markDirty();
  }

  // Notes CRUD
  getNotes(): NoteDocument[] {
    return structuredClone(this.notes);
  }

  addNote(partial: Partial<NoteDocument> & { x: number; y: number }): NoteDocument {
    const doc = createDocument('Note', {
      ...partial,
    });
    this.notes.push(doc);
    this.scheduler.markDirty();
    return structuredClone(doc);
  }

  updateNote(noteId: string, patch: Partial<NoteDocument>): NoteDocument | null {
    const idx = this.notes.findIndex((n) => n.id === noteId);
    if (idx === -1) return null;
    const prev = this.notes[idx]!;
    const updated: NoteDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
    };
    this.notes[idx] = updated;
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteNote(noteId: string): boolean {
    const idx = this.notes.findIndex((n) => n.id === noteId);
    if (idx === -1) return false;
    this.notes.splice(idx, 1);
    this.scheduler.markDirty();
    return true;
  }

  clearNotes(): void {
    this.notes = [];
    this.scheduler.markDirty();
  }

  // Drawings CRUD
  getDrawings(): DrawingDocument[] {
    return structuredClone(this.drawings);
  }

  addDrawing(partial: Partial<DrawingDocument> & { x: number; y: number }): DrawingDocument {
    const doc = createDocument('Drawing', {
      author: this.viewerId,
      strokeColor: this.toolParams.drawStrokeColor,
      strokeWidth: this.toolParams.drawStrokeWidth,
      fillColor: this.toolParams.drawFillColor,
      fillAlpha: this.toolParams.drawFillAlpha,
      overhead: this.toolParams.drawOverhead,
      ...partial,
    });
    this.drawings.push(doc);
    this.scheduler.markDirty();
    return structuredClone(doc);
  }

  updateDrawing(drawingId: string, patch: Partial<DrawingDocument>): DrawingDocument | null {
    const idx = this.drawings.findIndex((d) => d.id === drawingId);
    if (idx === -1) return null;
    const prev = this.drawings[idx]!;
    const updated: DrawingDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
      shape: patch.shape ? { ...prev.shape, ...structuredClone(patch.shape) } : prev.shape,
    };
    this.drawings[idx] = updated;
    this.scheduler.markDirty();
    return structuredClone(updated);
  }

  deleteDrawing(drawingId: string): boolean {
    const idx = this.drawings.findIndex((d) => d.id === drawingId);
    if (idx === -1) return false;
    this.drawings.splice(idx, 1);
    this.scheduler.markDirty();
    return true;
  }

  clearDrawings(): void {
    this.drawings = [];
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

  /**
   * Starts interactive 1-click `@Template` placement from a spell/item sheet or chat card:
   * template follows the cursor with PF2e grid snapping, mouse wheel rotates, LMB places, RMB/Esc cancels.
   */
  beginTemplatePreview(spec: {
    t: MeasuredTemplateDocument['t'];
    distance: number;
    angle?: number;
    width?: number;
    color?: string;
    flags?: MeasuredTemplateDocument['flags'];
  }): MeasuredTemplateDocument {
    this.cancelTemplatePreview();
    const cam = this.camera.getState();
    const center = this.camera.screenToWorld(
      (this.container.clientWidth || 1280) * 0.5,
      (this.container.clientHeight || 720) * 0.5,
    );
    const snapped = snapTemplatePlacement(center, spec.t, 0, this.currentGrid, true);
    const tpl = createDocument('MeasuredTemplate', {
      author: this.viewerId,
      t: spec.t,
      x: Number.isFinite(snapped.x) ? snapped.x : cam.x,
      y: Number.isFinite(snapped.y) ? snapped.y : cam.y,
      elevation: this.levels.getActiveLevel()?.bottom ?? 0,
      distance: Math.max(5, spec.distance),
      direction: snapped.direction,
      angle: spec.angle ?? 90,
      width: spec.width ?? this.currentGrid.distance,
      borderColor: spec.color ?? '#e89149',
      fillColor: spec.color ?? '#ff8a3d',
      flags: spec.flags ?? {},
    });
    this.templates.push(tpl);
    this.templatePreviewId = tpl.id;
    this.scheduler.markDirty();
    return structuredClone(tpl);
  }

  cancelTemplatePreview(): boolean {
    if (!this.templatePreviewId) return false;
    const id = this.templatePreviewId;
    this.templatePreviewId = null;
    this.templates = this.templates.filter((t) => t.id !== id);
    this.scheduler.markDirty();
    return true;
  }

  get isTemplatePreviewActive(): boolean {
    return this.templatePreviewId !== null;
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

  /** Areas that stand on the scene: not the one still following the cursor or being drawn. */
  getTemplates(): readonly MeasuredTemplateDocument[] {
    return this.templates.filter((tpl) => !this.isUnfinishedTemplate(tpl));
  }

  /** Takes over the areas of the scene; the one this person is placing right now stays. */
  setTemplates(templates: readonly MeasuredTemplateDocument[]): void {
    this.templates = [
      ...structuredClone([...templates]),
      ...this.templates.filter((tpl) => this.isUnfinishedTemplate(tpl)),
    ];
    this.scheduler.markDirty();
  }

  private isUnfinishedTemplate(tpl: MeasuredTemplateDocument): boolean {
    return tpl.id === this.templatePreviewId || tpl.id === this.templateDraftId;
  }

  /** Removes the areas the person may remove: the GM any, a player their own. */
  removeTemplates(matches: (tpl: MeasuredTemplateDocument) => boolean = () => true): number {
    const kept = this.templates.filter(
      (tpl) =>
        this.isUnfinishedTemplate(tpl) ||
        !(this.isGm || tpl.author === this.viewerId) ||
        !matches(tpl),
    );
    const removed = this.templates.length - kept.length;
    if (removed === 0) return 0;
    this.templates = kept;
    this.scheduler.markDirty();
    this.onSceneMutated?.('delete:template');
    return removed;
  }

  /** Conditions and effects of a token, as the viewer sees them on the canvas. */
  getShownEffects(tokenId: string): ShownTokenEffect[] {
    const state = this.tokens.getVisualState(tokenId);
    if (!state) return [];
    return shownTokenEffects(state, {
      isGm: this.isGm,
      ownerTokenIds: this.ownerTokenIds,
      displayPolicy: this.tokenDisplayPolicy,
      resolveStatusIcon: this.statusIconResolver ?? undefined,
    });
  }

  /** The ping of somebody else at the table; the host has checked who may pull the camera. */
  showPing(ping: Pick<ActivePing, 'x' | 'y' | 'style' | 'userId' | 'color'>): void {
    this.pings.triggerPing({ ...ping, isGm: true });
    this.syncAnimationLeases();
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

  /**
   * Closes every open door on the scene (Foundry Walls layer control).
   * Returns the number of doors closed.
   */
  async closeAllDoors(): Promise<number> {
    const changed: WallDocument[] = [];
    for (let i = 0; i < this.walls.length; i++) {
      const w = this.walls[i]!;
      if (w.door !== 'none' && w.ds === 'open') {
        const updated: WallDocument = { ...w, ds: 'closed' };
        this.walls[i] = updated;
        changed.push(updated);
      }
    }
    if (changed.length === 0) return 0;
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    await this.visibility.patchWalls(changed, []);
    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return changed.length;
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
    this.setActiveTurnTokens(tokenId ? [tokenId] : []);
  }

  setActiveTurnTokens(tokenIds: readonly string[]): void {
    this.rings.setActiveTurnTokens(tokenIds);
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

  setStatusIconResolver(resolver: ((slug: string) => string | null) | null): void {
    this.statusIconResolver = resolver;
    this.scheduler.markDirty();
  }

  /** The marker of the turn for tokens without their own. */
  setTurnMarker(settings: TurnMarkerSettings): void {
    this.turnMarker = settings;
    this.scheduler.markDirty();
  }

  setTokenDisplayPolicy(policy: TokenDisplayPolicy | null): void {
    this.tokenDisplayPolicy = policy;
    this.scheduler.markDirty();
  }

  /**
   * Synchronizes the set of tokens owned/controllable by the current user.
   * Enforces Foundry-accurate player vision isolation, token selection/drag ACL,
   * owner aura visibility, and `owner`/`ownerHover` display modes on canvas.
   */
  setOwnerTokenIds(ids: Iterable<string>): void {
    this.ownerTokenIds = new Set(ids);
    this.ownershipEnforced = true;
    this.tokens.setOwnerTokenIds(this.ownerTokenIds);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  /** Tokens the viewer sees through without owning them; omitted lists fall back to what the engine knows. */
  setVisionAccess(access: TokenVisionAccess): void {
    this.observerTokenIds = new Set(access.observerTokenIds ?? []);
    this.playerOwnedTokenIds = access.playerOwnedTokenIds
      ? new Set(access.playerOwnedTokenIds)
      : null;
    this.characterTokenIds = access.characterTokenIds ? new Set(access.characterTokenIds) : null;
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  /** Attack reach (scene units) for the flanking highlight; `null` = the token cannot flank. */
  setTokenReachResolver(resolver: ((tokenId: string) => number | null) | null): void {
    this.tokenReachResolver = resolver;
    this.scheduler.markDirty();
  }

  /** Replaces the texts drawn on the canvas; omitted ones keep the built-in RU/EN wording. */
  setCanvasLabels(labels: Partial<CanvasLabels> | null): void {
    this.canvasLabels = labels;
    this.scheduler.markDirty();
  }

  getCanvasLabels(): CanvasLabels {
    const locale = this.tokenDisplayPolicy?.locale === 'en' ? 'en' : 'ru';
    return { ...DEFAULT_CANVAS_LABELS[locale], ...this.canvasLabels };
  }

  /** Whether a token stands in another token's aura (same distance and wall rules as the drawn area). */
  isTokenInAura(
    sourceTokenId: string,
    targetTokenId: string,
    aura: { radius: number; wallsBlock: boolean; traits?: readonly string[] },
  ): boolean {
    const source = this.tokens.getToken(sourceTokenId);
    const target = this.tokens.getToken(targetTokenId);
    if (!source || !target) return false;
    return isTokenInsideAura(
      source,
      target,
      { radius: aura.radius, wallsBlock: aura.wallsBlock, traits: [...(aura.traits ?? [])] },
      this.currentGrid,
      this.localWallBvh,
    );
  }

  setPartyVisionEnabled(enabled: boolean): void {
    if (this.partyVisionEnabled === enabled) return;
    this.partyVisionEnabled = enabled;
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  setCanDeleteTokens(allowed: boolean): void {
    this.canDeleteTokens = allowed;
  }

  setGamePaused(paused: boolean): void {
    if (this.gamePaused === paused) return;
    this.gamePaused = paused;
    if (paused && !this.isGm && this.tokens.isDragging) {
      this.tokens.cancelMovement();
      this.ruler.clear();
    }
    this.scheduler.markDirty();
  }

  getGamePaused(): boolean {
    return this.gamePaused;
  }

  setUnconstrainedMovement(enabled: boolean): void {
    const next = this.isGm ? Boolean(enabled) : false;
    if (this.unconstrainedMovement === next) return;
    this.unconstrainedMovement = next;
    this.scheduler.markDirty();
  }

  getUnconstrainedMovement(): boolean {
    return this.unconstrainedMovement;
  }

  /** Tokens that take part in the active encounter, with their companions: their auras are shown. */
  setCombatantTokens(tokenIds: Iterable<string>): void {
    this.combatantTokenIds = new Set(tokenIds);
    this.scheduler.markDirty();
  }

  setDistanceDisplayOptions(opts: {
    mode?: 'always' | 'encounters' | 'never';
    lineWidth?: number;
    inCombat?: boolean;
    /** False when the app shows the distance in its own tooltip and needs only the line. */
    showLabel?: boolean;
    /** Token the distance is measured from; without a resolver: the single selected or first own token. */
    origin?: ((hoveredTokenId: string) => string | null) | null;
  }): void {
    if (opts.mode !== undefined) this.distanceDisplayMode = opts.mode;
    if (opts.showLabel !== undefined) this.distanceShowLabel = opts.showLabel;
    if (opts.origin !== undefined) this.distanceOrigin = opts.origin;
    if (opts.lineWidth !== undefined) this.distanceLineWidth = clamp(opts.lineWidth, 0, 20);
    if (opts.inCombat !== undefined) this.inCombat = opts.inCombat;
    this.scheduler.markDirty();
  }

  setTokenSpeedResolver(
    resolver: ((tokenId: string, action: TokenDocument['movementAction']) => number) | null,
  ): void {
    this.getTokenSpeed = resolver ?? undefined;
  }

  setCanvasActionCallbacks(callbacks: {
    onTogglePause?: () => void;
    onOpenControlledSheet?: (tokenId: string) => void;
    onObjectDoubleRightClick?: (ref: SceneObjectRef) => void;
  }): void {
    if (callbacks.onTogglePause !== undefined) this.onTogglePause = callbacks.onTogglePause;
    if (callbacks.onOpenControlledSheet !== undefined) {
      this.onOpenControlledSheet = callbacks.onOpenControlledSheet;
    }
    if (callbacks.onObjectDoubleRightClick !== undefined) {
      this.onObjectDoubleRightClick = callbacks.onObjectDoubleRightClick;
    }
  }

  setTokenExtraEffects(tokenId: string, icons: readonly TokenExtraEffectIcon[]): void {
    this.tokens.setTokenExtraEffects(tokenId, icons);
    this.scheduler.markDirty();
  }

  showFloatyText(tokenId: string, text: string, opts?: FloatyTextOptions): boolean {
    const state = this.tokens.getVisualState(tokenId);
    if (!state || !this.isTokenShown(state)) return false;
    const origin = {
      x: state.renderX + state.footprint.widthPx * 0.5,
      y: state.renderY + state.footprint.heightPx * 0.3,
    };
    this.floatyTextLayer.emit(origin, text, opts, this.preferences.getProfile());
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return true;
  }

  rotateSelectedTokens(deltaDeg: number): boolean {
    const selected = this.tokens.getSelectedIds();
    if (selected.length === 0) return false;
    let rotated = false;
    for (const id of selected) {
      if (!this.tokens.canControlToken(id)) continue;
      const doc = this.tokens.getToken(id);
      if (!doc || doc.locked) continue;
      if (this.tokens.rotateToken(id, doc.rotation + deltaDeg, false)) {
        rotated = true;
      }
    }
    if (rotated) {
      this.scheduleVisibilityRecompute();
      this.scheduler.markDirty();
      this.onSceneMutated?.('rotate:token');
    }
    return rotated;
  }

  toggleTargetAtCursor(additive = false): string[] {
    if (this.lastHoveredTokenId && this.tokens.canInteractWithToken(this.lastHoveredTokenId)) {
      const ids = this.tokens.toggleTarget(
        this.lastHoveredTokenId,
        this.viewerId,
        this.viewerColor,
        additive,
      );
      this.rings.triggerFlash(this.lastHoveredTokenId, 'target');
      this.syncAnimationLeases();
      this.scheduler.markDirty();
      return ids;
    }
    const sel = this.tokens.getSelectedIds();
    if (sel.length > 0) {
      let last: string[] = [];
      for (const id of sel) {
        last = this.tokens.toggleTarget(
          id,
          this.viewerId,
          this.viewerColor,
          additive || sel.length > 1,
        );
      }
      this.scheduler.markDirty();
      return last;
    }
    return this.tokens.getTargetsForUser(this.viewerId);
  }

  copySelectedTokens(): number {
    const selected = this.tokens.getSelectedIds();
    const docs: TokenDocument[] = [];
    for (const id of selected) {
      if (!this.tokens.canControlToken(id)) continue;
      const doc = this.tokens.getToken(id);
      if (doc) docs.push(structuredClone(doc));
    }
    if (docs.length > 0) this.copiedTokens = docs;
    return docs.length;
  }

  cutSelectedTokens(): number {
    const count = this.copySelectedTokens();
    if (count > 0 && (this.isGm || this.canDeleteTokens)) {
      this.deleteSelectedObject();
    }
    return count;
  }

  pasteCopiedTokens(targetWorld?: Point): TokenDocument[] {
    if (this.copiedTokens.length === 0 || !this.isGm) return [];
    const anchor = targetWorld ?? this.lastPointerWorld;
    const minX = Math.min(...this.copiedTokens.map((t) => t.x));
    const minY = Math.min(...this.copiedTokens.map((t) => t.y));
    const created: TokenDocument[] = [];
    const gs = Math.max(1, this.currentGrid.size);
    for (const src of this.copiedTokens) {
      const { id: _oldId, ...rest } = structuredClone(src);
      const rawX = anchor.x + (src.x - minX);
      const rawY = anchor.y + (src.y - minY);
      const snappedX =
        this.currentGrid.offsetX + Math.round((rawX - this.currentGrid.offsetX) / gs) * gs;
      const snappedY =
        this.currentGrid.offsetY + Math.round((rawY - this.currentGrid.offsetY) / gs) * gs;
      const doc = this.addToken({
        ...rest,
        x: snappedX,
        y: snappedY,
      });
      created.push(doc);
    }
    if (created.length > 0) {
      this.tokens.clearSelection();
      for (const c of created) this.tokens.selectToken(c.id, true);
      this.selectedObject = { kind: 'token', id: created[0]!.id };
      this.onActiveObjectSelect?.({ kind: 'token', id: created[0]!.id });
      this.onSceneMutated?.('paste:token');
    }
    return created;
  }

  duplicateSelectedTokens(): TokenDocument[] {
    if (!this.isGm) return [];
    const copied = this.copySelectedTokens();
    if (copied === 0) return [];
    const minX = Math.min(...this.copiedTokens.map((t) => t.x));
    const minY = Math.min(...this.copiedTokens.map((t) => t.y));
    return this.pasteCopiedTokens({
      x: minX + this.currentGrid.size,
      y: minY,
    });
  }

  cycleOwnedTokens(reverse = false): TokenDocument | null {
    const controllable = this.tokens
      .getVisibleTokensSorted()
      .filter((t) => this.tokens.canControlToken(t.id));
    if (controllable.length === 0) return null;
    const currentId = this.tokens.getSelectedIds()[0] ?? null;
    const idx = currentId ? controllable.findIndex((t) => t.id === currentId) : -1;
    const nextIdx = reverse
      ? idx <= 0
        ? controllable.length - 1
        : idx - 1
      : (idx + 1) % controllable.length;
    const target = controllable[nextIdx]!;
    this.selectObject({ kind: 'token', id: target.id });
    this.flyToToken(target.id);
    return target.document;
  }

  getTokenDetection(tokenId: string): TokenDetectionResult | null {
    return this.detectedTokens.get(tokenId) ?? null;
  }

  setDropTargetToken(tokenId: string | null): void {
    if (this.dropTargetTokenId === tokenId) return;
    this.dropTargetTokenId = tokenId;
    this.scheduler.markDirty();
  }

  hitTestTokenAtScreen(localX: number, localY: number): TokenDocument | null {
    const world = this.camera.screenToWorld(localX, localY);
    return this.tokens.hitTestToken(world);
  }

  /** The viewer sees the token: it is on the shown level and passes the vision test. */
  isTokenInView(tokenId: string): boolean {
    const state = this.tokens.getVisualState(tokenId);
    return state !== undefined && state !== null && this.isTokenShown(state);
  }

  /**
   * Returns a token's bounding box in container-local CSS pixels (used to anchor Foundry Token HUD
   * directly around the token on the canvas).
   */
  getTokenScreenBounds(
    tokenId: string,
  ): { x: number; y: number; width: number; height: number } | null {
    const state = this.tokens.getVisualState(tokenId);
    if (!state) return null;
    const tl = this.camera.worldToScreen(state.renderX, state.renderY);
    const br = this.camera.worldToScreen(
      state.renderX + state.footprint.widthPx,
      state.renderY + state.footprint.heightPx,
    );
    return {
      x: tl.x,
      y: tl.y,
      width: Math.max(16, br.x - tl.x),
      height: Math.max(16, br.y - tl.y),
    };
  }

  syncTokenResourceBars(
    tokenId: string,
    bars: TokenResourceValue[],
    flash: RingFlashType | null = null,
  ): boolean {
    if (!this.tokens.getVisualState(tokenId)) return false;
    this.tokens.setTokenResources(tokenId, bars);
    if (flash) this.rings.triggerFlash(tokenId, flash);
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return true;
  }

  setTokenElevation(tokenId: string, elevation: number): number | null {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return null;
    doc.elevation = Math.round(elevation);
    this.tokens.upsertToken(doc);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
    return doc.elevation;
  }

  setTokenStatusValue(tokenId: string, slug: string, value: number | null): string[] | null {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return null;
    const clean = slug.trim().toLowerCase();
    const filtered = doc.statusEffects.filter((s) => s !== clean && !s.startsWith(`${clean}:`));
    if (value !== null && value <= 0) {
      doc.statusEffects = filtered;
    } else {
      const encoded = value !== null ? `${clean}:${Math.round(value)}` : clean;
      doc.statusEffects = [...filtered, encoded];
    }
    this.tokens.upsertToken(doc);
    this.rings.triggerFlash(tokenId, 'status');
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return [...doc.statusEffects];
  }

  removeTokenStatus(tokenId: string, slug: string): string[] | null {
    const doc = this.tokens.getToken(tokenId);
    if (!doc) return null;
    const clean = slug.trim().toLowerCase();
    doc.statusEffects = doc.statusEffects.filter((s) => s !== clean && !s.startsWith(`${clean}:`));
    this.tokens.upsertToken(doc);
    this.rings.triggerFlash(tokenId, 'status');
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return [...doc.statusEffects];
  }

  clearTokenStatuses(tokenId: string): boolean {
    const doc = this.tokens.getToken(tokenId);
    if (!doc || doc.statusEffects.length === 0) return false;
    doc.statusEffects = [];
    this.tokens.upsertToken(doc);
    this.rings.triggerFlash(tokenId, 'status');
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    return true;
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
      : (all.find((t) => this.isOwnTarget(t) && t.id !== fromState?.id) ??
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
      targeted: this.isOwnTarget(state),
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
    this.soundRenderer.destroy();
    this.pingRenderer.destroy();
    this.lightingRenderer.destroy();
    this.fogRenderer.destroy();
    this.weatherRenderer.destroy();
    this.floatyTextLayer.destroy();
    this.flankingDistanceRenderer.destroy();
    this.calibrationOverlay.destroy();
    this.layers.destroy();

    if (this.app) {
      const canvas = this.app.canvas;
      this.app.destroy(true, { children: true, texture: false });
      canvas.remove();
      this.app = null;
    }
  }

  /** Tokens of other floors are not drawn while a level is active. */
  private isTokenOnVisibleLevel(state: TokenVisualState): boolean {
    const level = this.levels.getActiveLevel();
    if (!level) return true;
    return this.levels.isElevationVisible(state.document.elevation, level.bottom, {
      targetPoint: {
        x: state.renderX + state.footprint.widthPx * 0.5,
        y: state.renderY + state.footprint.heightPx * 0.5,
      },
      overheadTiles: this.tiles,
    });
  }

  /** Token visibility depends on vision: always for players, for the GM only while previewing a token. */
  private get detectionActive(): boolean {
    if (this.currentScene?.tokenVision === false) return false;
    // The preview ends with the selection, not when the next visibility result arrives: until then clicks
    // on tokens outside the old preview would be lost
    if (this.isGm) return this.gmVisionPreviewActive && this.tokens.getSelectedIds().length > 0;
    return this.ownershipEnforced || this.detectedTokens.size > 0;
  }

  /**
   * Foundry `Token#isVisible`: controlled tokens skip the vision test. The GM owns every token, so for the GM
   * only the selection counts; players always see their own tokens.
   */
  private skipsVisionTest(tokenId: string): boolean {
    return (!this.isGm && this.ownerTokenIds.has(tokenId)) || this.tokens.isSelected(tokenId);
  }

  private isTokenDetected(tokenId: string): boolean {
    if (!this.detectionActive || this.skipsVisionTest(tokenId)) return true;
    return this.detectedTokens.get(tokenId)?.visible ?? false;
  }

  private isTokenShown(state: TokenVisualState): boolean {
    return this.isTokenOnVisibleLevel(state) && this.isTokenDetected(state.id);
  }

  /**
   * Players' vision sources (Foundry and PF2e `Token#_isVisionSource`): the controlled tokens with sight, or,
   * with none controlled, every token the player may observe. Party Vision adds the tokens of all
   * player-owned actors in both cases.
   */
  private resolvePlayerSightTokens(
    tokens: readonly TokenDocument[],
    selected: ReadonlySet<string>,
  ): TokenDocument[] {
    const withSight = tokens.filter((t) => t.sight.enabled);
    if (!this.ownershipEnforced) return withSight;
    const observed = withSight.filter(
      (t) => this.ownerTokenIds.has(t.id) || this.observerTokenIds.has(t.id),
    );
    const controlled = observed.filter((t) => selected.has(t.id));
    const sources = new Set(controlled.length > 0 ? controlled : observed);
    if (this.partyVisionEnabled) {
      for (const t of withSight) {
        const inParty = this.playerOwnedTokenIds
          ? // On a player's side the host marks tokens of actors the player never receives
            this.playerOwnedTokenIds.has(t.id) || isTokenPlayerOwned(t)
          : t.disposition === 'friendly';
        if (inParty) sources.add(t);
      }
    }
    return [...sources];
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
        const visibleTokens = this.tokens.getVisibleTokensSorted().map((t) => {
          // Held behind a wall, it sees and shines from where the wall would stop it
          const { x, y } = this.wallStopOfDragged(t.document) ?? { x: t.renderX, y: t.renderY };
          return { ...t.document, x, y, rotation: t.renderRotation };
        });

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

        // GM: only the selected tokens (vision preview on the Tokens layer), else the whole scene.
        const selectedSet = new Set(this.tokens.getSelectedIds());
        const tokenVision = this.currentScene?.tokenVision !== false;
        const gmPreviewTokens =
          this.isGm && tokenVision && this.activeLayer === 'tokens'
            ? visibleTokens.filter((t) => selectedSet.has(t.id) && t.sight.enabled)
            : [];
        const gmPreview = gmPreviewTokens.length > 0;
        const sightTokens = this.isGm
          ? gmPreview
            ? gmPreviewTokens
            : visibleTokens
          : this.resolvePlayerSightTokens(visibleTokens, selectedSet);
        const blindedIds = new Set(sightTokens.filter(isTokenBlinded).map((t) => t.id));

        for (const tok of sightTokens) {
          if (!tok.sight.enabled) continue;
          // A blinded token sees no further than its own space
          const radiusPx = blindedIds.has(tok.id)
            ? Math.max(tok.width, tok.height) * this.currentGrid.size * 0.5
            : tok.sight.range > 0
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

        this.gmVisionPreviewActive = gmPreview;
        const useObserverVision = tokenVision && (!this.isGm || gmPreview);
        // Lights that provide vision show their area to everybody
        const visionLightPolygons = useObserverVision
          ? activeSources
              .filter((src) => src.vision && !src.negative)
              .flatMap((src) => nextPolys.get(src.id) ?? [])
          : [];
        this.liveVisionPolygons = [
          ...visionBatch.results.map((r) => r.result.points),
          ...visionLightPolygons.map((p) => p.polygon),
        ];

        // Compute observer vision modes (Low-Light Vision & Darkvision) for lighting composition
        let hasLowLight = false;
        const darkvisionPolys: typeof this.liveDarkvisionPolygons = [];
        if (useObserverVision) {
          const sightById = new Map(sightTokens.map((tk) => [tk.id, tk]));
          for (const vr of visionBatch.results) {
            const tok = sightById.get(vr.tokenId);
            if (!tok || blindedIds.has(tok.id)) continue;
            const mode = tok.sight.visionMode;
            const det = tok.detectionModes ?? [];
            if (
              mode === 'lightAmplification' ||
              det.some((d) => d.enabled && d.id === 'lowLightVision')
            ) {
              hasLowLight = true;
            }
            const dvMode = det.find(
              (d) => d.enabled && (d.id === 'darkvision' || d.id === 'greaterDarkvision'),
            );
            const hasDv = mode === 'darkvision' || mode === 'monochromatic' || Boolean(dvMode);
            if (hasDv && vr.result.points.length >= 6) {
              const rangeUnits = dvMode?.range ?? tok.sight.range;
              const dvRadiusPx =
                rangeUnits > 0
                  ? (rangeUnits / Math.max(0.1, this.currentGrid.distance)) * this.currentGrid.size
                  : vr.result.radius;
              darkvisionPolys.push({
                origin: vr.result.origin,
                radiusPx: Math.max(1, dvRadiusPx),
                polygon: vr.result.points,
                appearance: {
                  color: tok.sight.color,
                  attenuation: tok.sight.attenuation,
                  brightness: tok.sight.brightness,
                  // 0 is the untouched schema default: darkvision is monochrome unless a colour is chosen
                  saturation:
                    tok.sight.saturation === 0 && !tok.sight.color ? -1 : tok.sight.saturation,
                  contrast: tok.sight.contrast,
                },
              });
            }
          }
        }
        this.viewerHasLowLight = hasLowLight;
        this.liveDarkvisionPolygons = darkvisionPolys;

        // Wire evaluateTokenDetection for non-GM players & GM Token Vision Preview (invisible, darkness, tremorsense, hearing)
        const nextDetected = new Map<string, TokenDetectionResult>();
        if (useObserverVision && sightTokens.length > 0) {
          const darknessZones: DarknessZoneInput[] = activeSources
            .filter((src) => src.negative)
            .map((src) => ({
              x: src.x,
              y: src.y,
              radius: Math.max(src.brightPx, src.dimPx),
              elevation: src.elevation,
              darknessRank: src.darknessRank,
            }));
          const detCtx = {
            bvh: this.localWallBvh,
            gridSize: this.currentGrid.size,
            gridDistance: this.currentGrid.distance,
            globalDarkness: this.globalDarkness,
            globalLightEnabled: this.globalLightEnabled,
            darknessZones,
            evaluateIllumination: (pt: Point, elev: number) =>
              evaluatePointIllumination(
                pt,
                elev,
                activeSources,
                nextPolys,
                this.globalDarkness,
                this.globalLightEnabled,
              ),
          };

          for (const token of visibleTokens) {
            // GM-hidden tokens stay visible to the GM and take the usual vision test
            const target = this.isGm && token.hidden ? { ...token, hidden: false } : token;
            const inVisionLight =
              visionLightPolygons.length > 0 &&
              !hasTokenStatus(target, 'invisible') &&
              visionLightPolygons.some((p) =>
                pointInVisibilityPolygon(
                  {
                    x: target.x + target.width * this.currentGrid.size * 0.5,
                    y: target.y + target.height * this.currentGrid.size * 0.5,
                  },
                  p.polygon,
                ),
              );
            if (inVisionLight || this.skipsVisionTest(target.id)) {
              nextDetected.set(target.id, {
                tokenId: target.id,
                visible: true,
                precision: 'precise',
                detectedBy: 'basicSight',
                monochrome: false,
              });
              continue;
            }
            let best: TokenDetectionResult | null = null;
            for (const obs of sightTokens) {
              const res = evaluateTokenDetection(obs, target, detCtx);
              if (!res.visible) continue;
              if (!best || (best.precision === 'imprecise' && res.precision === 'precise')) {
                best = res;
                if (res.precision === 'precise' && !res.monochrome) break;
              }
            }
            nextDetected.set(
              target.id,
              best ?? {
                tokenId: target.id,
                visible: false,
                precision: 'hidden',
                detectedBy: null,
                monochrome: false,
              },
            );
          }
        }
        this.detectedTokens = nextDetected;

        if (this.fogManager && this.fogEnabled && !this.gmVisionPreviewActive) {
          for (const r of visionBatch.results) {
            // A blinded token explores nothing
            if (!blindedIds.has(r.tokenId)) {
              this.fogManager.revealPolygon(this.viewerId, r.result.points);
            }
          }
          for (const light of visionLightPolygons) {
            this.fogManager.revealPolygon(this.viewerId, light.polygon);
          }
          this.fogRenderer.invalidate();
        } else if (this.gmVisionPreviewActive) {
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

    const visibleBounds = this.camera.getVisibleWorldBounds(64);
    if (this.tokens.hasPlayingVideoTokens(visibleBounds) || this.auraRenderer.hasPlayingVideo) {
      this.scheduler.acquireLease('video-tokens');
    } else {
      this.scheduler.releaseLease('video-tokens');
    }

    if (
      this.preferences.getConfig().animatedLightFps > 0 &&
      hasAnyAnimatedLight(this.activeLightSources, this.preferences.getProfile(), visibleBounds)
    ) {
      this.scheduler.acquireLease('animated-lights');
    } else {
      this.scheduler.releaseLease('animated-lights');
    }

    const now = performance.now();
    const profile = this.preferences.getProfile();
    // The marker spins for a whole turn: capped frame rate, on screen only, never in `eco`
    if (profile !== 'eco' && this.isTurnMarkerAnimated(visibleBounds)) {
      this.scheduler.acquireLease('turn-marker');
    } else {
      this.scheduler.releaseLease('turn-marker');
    }
    if (profile === 'ultra' && this.hasPulsingSense(visibleBounds)) {
      this.scheduler.acquireLease('sense-pulse');
    } else {
      this.scheduler.releaseLease('sense-pulse');
    }

    if (this.rings.hasActiveAnimations(now, profile)) {
      this.scheduler.acquireLease('ring-flashes');
    } else {
      this.scheduler.releaseLease('ring-flashes');
    }

    if (this.floatyTextLayer.hasActive) {
      this.scheduler.acquireLease('floaty-text');
    } else {
      this.scheduler.releaseLease('floaty-text');
    }

    if (this.vfx.hasActiveEffects(now)) {
      this.scheduler.acquireLease('vfx');
    } else {
      this.scheduler.releaseLease('vfx');
    }

    if (this.auras.hasPulsingAura(profile, visibleBounds)) {
      this.scheduler.acquireLease('aura-pulse');
    } else {
      this.scheduler.releaseLease('aura-pulse');
    }

    if (this.weatherRenderer.isActive(profile)) {
      this.scheduler.acquireLease('weather');
    } else {
      this.scheduler.releaseLease('weather');
    }
  }

  private isTurnMarkerAnimated(visibleBounds: Bounds): boolean {
    for (const tokenId of this.rings.getActiveTurnTokenIds()) {
      const state = this.tokens.getVisualState(tokenId);
      if (!state) continue;
      const marker = resolveTurnMarker(state.document.turnMarker, this.turnMarker);
      if (
        marker !== null &&
        (marker.animation !== 'none' || (marker.src !== null && isVideoTokenSource(marker.src))) &&
        boundsIntersectsRect(visibleBounds, state.footprint.boundingRect) &&
        this.isTokenShown(state)
      ) {
        return true;
      }
    }
    return false;
  }

  private hasPulsingSense(visibleBounds: Bounds): boolean {
    if (!this.detectionActive) return false;
    for (const [tokenId, det] of this.detectedTokens) {
      if (!det.visible || det.precision !== 'imprecise') continue;
      const state = this.tokens.getVisualState(tokenId);
      if (
        state &&
        boundsIntersectsRect(visibleBounds, state.footprint.boundingRect) &&
        this.isTokenShown(state)
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Convenience setter for active scene weather preset & intensity (auto-disabled in `eco`).
   */
  setWeather(weather: WeatherPreset, intensity?: number): SceneDocument | null {
    return this.updateSceneConfig({
      weather,
      ...(intensity !== undefined ? { weatherIntensity: intensity } : {}),
    });
  }

  getWeatherStats(): {
    preset: WeatherPreset;
    intensity: number;
    active: boolean;
    drawnCount: number;
    suppressedCount: number;
  } {
    const stats = this.weatherRenderer.getLastStats();
    return {
      preset: this.weatherRenderer.getPreset(),
      intensity: this.weatherRenderer.getIntensity(),
      active: this.weatherRenderer.isActive(this.preferences.getProfile()),
      drawnCount: stats.drawnCount,
      suppressedCount: stats.suppressedCount,
    };
  }

  private weatherWaitMs = 0;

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

    // Drawn anew no more often than the profile lets lasting animations run
    this.weatherWaitMs += deltaMs;
    const { animatedLightFps } = this.preferences.getConfig();
    if (animatedLightFps <= 0 || this.weatherWaitMs >= 1000 / animatedLightFps - 0.5) {
      const raining = this.weatherRenderer.step(this.weatherWaitMs, profile);
      this.weatherWaitMs = 0;
      if (!raining) this.scheduler.releaseLease('weather');
    }

    const floatyActive = this.floatyTextLayer.update(
      deltaMs,
      this.camera.getZoomIndependentScale(),
    );
    if (!floatyActive) this.scheduler.releaseLease('floaty-text');

    if (camMoving || tokensMoving || ringsActive) this.litLayersMoved = true;

    // Animated lights and weather are not listed: a `true` here asks for the very next frame, past the
    // profile's `animatedLightFps`. Their lease alone gives them frames at that rate.
    return (
      camMoving ||
      tokensMoving ||
      doorsMoving ||
      pingsActive ||
      ringsActive ||
      vfxActive ||
      floatyActive
    );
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
      ? allVisibleTokens.filter((t) => this.isTokenOnVisibleLevel(t))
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
        occludableRadiusPx:
          (t.document.occludable.radius / Math.max(0.1, this.currentGrid.distance)) *
          this.currentGrid.size,
      }));

    const evaluatedTiles = this.levels.evaluateTiles(this.tiles, {
      observerPoints,
      activeLevel,
      isGm: this.isGm,
    });
    this.tileOverlayRenderer.sync(evaluatedTiles, {
      selectedTileId:
        this.activeLayer === 'tiles' && this.selectedObject?.kind === 'tile'
          ? this.selectedObject.id
          : null,
    });

    this.regionRenderer.render(this.regions.getRegions(), {
      isGm: this.isGm,
      showLayerRegions: this.activeLayer === 'regions',
      selectedRegionId:
        this.activeLayer === 'regions' && this.selectedObject?.kind === 'region'
          ? this.selectedObject.id
          : null,
      activeElevation,
      zoomIndependentScale: zoomUiScale,
    });

    this.templateRenderer.render(this.templates, this.currentGrid, {
      isGm: this.isGm,
      showControls: this.activeLayer === 'measure',
      zoomIndependentScale: zoomUiScale,
      bvh: this.localWallBvh,
    });

    const nowMs = performance.now();
    const profile = this.preferences.getProfile();

    // Notify selection listeners whenever selection changes (and update GM Token Vision Preview)
    const selectedIds = this.tokens.getSelectedIds();
    const selSig = selectedIds.join(',');
    if (selSig !== this.lastSelectedSignature) {
      this.lastSelectedSignature = selSig;
      this.onSelectionChange?.(selectedIds);
      // The GM previews the selected token's vision; a player sees through the selected tokens only
      if (!this.isGm || this.activeLayer === 'tokens') {
        this.fogRenderer.invalidate();
        this.scheduleVisibilityRecompute();
      }
    }

    // Tokens the viewer does not perceive are not drawn, and neither are their auras
    const useDetectionFilter = this.detectionActive;
    const renderTokens = useDetectionFilter
      ? filteredTokens.filter((t) => this.isTokenDetected(t.id))
      : filteredTokens;
    const undetectedTokenIds = new Set(
      renderTokens === filteredTokens
        ? []
        : filteredTokens.filter((t) => !renderTokens.includes(t)).map((t) => t.id),
    );

    // Unified Visual + Mechanical Auras on Layer 5 (`auras`)
    const hoveredToken = filteredTokens.find((t) => t.hovered)?.id ?? null;
    this.lastEvaluatedAuras = this.auras.evaluate({
      tokens: (this.isGm ? filteredTokens : renderTokens).map((t) => ({
        ...t.document,
        x: t.renderX,
        y: t.renderY,
      })),
      grid: this.currentGrid,
      wallBvh: this.localWallBvh,
      viewerIsGm: this.isGm,
      ownerTokenIds: this.ownerTokenIds,
      hoveredTokenId: hoveredToken,
      controlledTokenIds: new Set(this.tokens.getSelectedIds()),
      combatantTokenIds: this.combatantTokenIds,
      highlightObjects: this.altPressed,
      tokenVision: this.currentScene?.tokenVision !== false,
      defaultUnits: this.getCanvasLabels().distanceUnit,
      undetectedTokenIds,
    });
    this.auraRenderer.sync(this.lastEvaluatedAuras, visibleBounds, nowMs, profile, zoomUiScale);

    const impreciseTokenIds = new Set<string>();
    const monochromeTokenIds = new Set<string>();
    if (useDetectionFilter) {
      for (const [tid, det] of this.detectedTokens.entries()) {
        if (det.visible && det.precision === 'imprecise') impreciseTokenIds.add(tid);
        if (det.visible && det.monochrome) monochromeTokenIds.add(tid);
      }
    }

    this.tokenRenderer.sync({
      tokens: renderTokens,
      visibleBounds,
      zoomIndependentScale: zoomUiScale,
      cameraScale: camState.scale,
      rendererResolution: resolution,
      gridSize: this.currentGrid.size,
      gridUnits: this.currentGrid.units,
      viewerId: this.viewerId,
      isGm: this.isGm,
      highlightObjects: this.altPressed,
      ownerTokenIds: this.ownerTokenIds,
      impreciseTokenIds,
      monochromeTokenIds,
      statusLayout: this.tokens.iconLayout,
      resolveStatusIcon: this.statusIconResolver ?? undefined,
      marqueeRect: this.tokens.currentMarquee,
      ringController: this.rings,
      nowMs,
      profile,
      displayPolicy: this.tokenDisplayPolicy,
      turnMarker: this.turnMarker,
      dropTargetTokenId: this.dropTargetTokenId,
    });

    // PF2e Flanking Highlight (Alt held + targeted token) + On-demand Hover Distance Line
    this.renderFlankingAndDistanceOverlay(renderTokens, zoomUiScale);

    // Scene Weather on Layer 12 (`weather`, auto-disabled in `eco`, masked under roofs & suppressWeather regions)
    const weatherElevation = activeElevation ?? 0;
    this.weatherRenderer.render({
      visibleBounds,
      profile,
      isPointSuppressed: (pt) =>
        isPointUnderWeatherCover(pt, weatherElevation, this.tiles, this.regions),
    });

    // Declarative Procedural VFX on Layer 13 (`vfx`)
    const activeVfx = this.vfx.evaluate(nowMs);
    this.vfxRenderer.sync(activeVfx, profile);

    const drawDraftShape =
      this.drawShapeStart &&
      this.drawShapeCurrent &&
      (this.toolMode === 'drawRect' || this.toolMode === 'drawEllipse')
        ? {
            type: this.toolMode === 'drawRect' ? ('rect' as const) : ('ellipse' as const),
            ...normalizeRect(this.drawShapeStart, this.drawShapeCurrent),
          }
        : null;

    this.drawingRenderer.render(this.drawings, {
      isGm: this.isGm,
      activeElevation,
      selectedDrawingId:
        this.activeLayer === 'drawings' && this.selectedObject?.kind === 'drawing'
          ? this.selectedObject.id
          : null,
      draftPoints: this.drawDraftPoints,
      draftShape: drawDraftShape,
      draftColor: this.toolParams.drawStrokeColor || this.viewerColor,
    });

    const visibleWalls = activeLevel
      ? this.levels.filterWallsForElevation(this.walls, activeLevel.bottom)
      : this.walls;

    this.wallRenderer.render(visibleWalls, this.doors, {
      isGm: this.isGm,
      showWallEditor: this.activeLayer === 'walls',
      showDoorControls: this.activeLayer === 'tokens' || this.activeLayer === 'walls',
      selectedWallId:
        this.activeLayer === 'walls' && this.selectedObject?.kind === 'wall'
          ? this.selectedObject.id
          : null,
      zoomIndependentScale: zoomUiScale,
      preview:
        this.activeLayer === 'walls' && this.toolMode === 'walls' && this.wallDraftPoints.length > 0
          ? {
              points: this.wallDraftPoints,
              cursor: this.wallDraftCursor,
              welded: this.wallDraftWelded,
            }
          : null,
    });

    const notesVisible = this.activeLayer === 'notes' || this.showMapNotes;
    this.noteRenderer.render(this.notes, {
      isGm: this.isGm,
      showNotes: notesVisible,
      hoveredNoteId: notesVisible ? this.hoveredNoteId : null,
      selectedNoteId:
        this.activeLayer === 'notes' && this.selectedObject?.kind === 'note'
          ? this.selectedObject.id
          : null,
      zoomIndependentScale: zoomUiScale,
    });

    this.soundRenderer.render(this.sounds, this.currentGrid, {
      isGm: this.isGm,
      showSoundControls: this.activeLayer === 'sounds',
      selectedSoundId: this.selectedObject?.kind === 'sound' ? this.selectedObject.id : null,
      activeElevation,
      zoomIndependentScale: zoomUiScale,
    });

    const measuredRuler = this.ruler.isActive
      ? this.ruler.measure({
          grid: this.currentGrid,
          speed: this.resolveActiveRulerSpeed(),
          bvh: this.localWallBvh,
          usePathfinding: this.usePathfinding,
          getTerrainCostMultiplier: (pt, elev) =>
            this.regions.getMovementCostMultiplierAt(pt, elev),
        })
      : this.measureHoveredMovement();
    const labels = this.getCanvasLabels();
    this.rulerRenderer.render(measuredRuler, this.ruler.getRemoteRulers(), zoomUiScale, {
      movementActionLabel:
        this.tokens.isDragging && this.dragMovementAction !== 'walk'
          ? labels.movementActions[this.dragMovementAction]
          : null,
      hiddenRuler: this.tokens.isDragging && this.dragRulerHidden,
      difficultTerrainLabel: labels.difficultTerrain,
      hiddenLabel: labels.rulerHidden,
    });

    this.pingRenderer.render(this.pings.getActivePings(), zoomUiScale);

    if (this.currentScene) {
      this.lightingRenderer.render({
        renderer: this.app.renderer,
        viewportWidth: this.app.screen.width,
        viewportHeight: this.app.screen.height,
        stageTransform: transform,
        sceneWidth: this.currentScene.width,
        sceneHeight: this.currentScene.height,
        grid: this.currentGrid,
        visibleBounds,
        globalDarkness: this.globalDarkness,
        globalLightEnabled: this.globalLightEnabled,
        dayNight: this.dayNightState,
        sources: this.activeLightSources,
        ambientLights: this.ambientLights,
        selectedLightId:
          this.activeLayer === 'lighting' && this.selectedObject?.kind === 'light'
            ? this.selectedObject.id
            : null,
        showLightControls: this.activeLayer === 'lighting',
        zoomIndependentScale: zoomUiScale,
        polygonsById: this.lightPolygonsById,
        profile: cfg.profile,
        timeMs: this.elapsedAnimTimeMs,
        isGm: this.isGm,
        gmVisionPreview: this.gmVisionPreviewActive,
        viewerVision: {
          hasLowLightVision: this.viewerHasLowLight,
          hasDarkvision: this.liveDarkvisionPolygons.length > 0,
          darkvisionRangePx: this.liveDarkvisionPolygons[0]?.radiusPx ?? 0,
          darkvisionPolygons: this.liveDarkvisionPolygons,
        },
        backdropLayers: LIT_LAYERS.map((name) => this.layers.getLayer(name)),
        backdropChanged:
          this.scheduler.isDirtyFrame ||
          this.litLayersMoved ||
          LIT_LAYER_LEASES.some((lease) => this.scheduler.hasLease(lease)),
      });
      this.litLayersMoved = false;
    }

    if (this.fogManager) {
      this.fogRenderer.render({
        fogManager: this.fogManager,
        userId: this.viewerId,
        isGm: this.isGm,
        fogEnabled:
          this.currentScene?.tokenVision !== false &&
          (this.fogEnabled || this.gmVisionPreviewActive),
        previewTokenVision: this.gmVisionPreviewActive,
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
    const strokeW = clamp(2 * this.camera.getZoomIndependentScale(), 1.5, 5);

    if (this.toolMode === 'calibrate' && this.calibrationStart && this.calibrationEnd) {
      const rect = normalizeRect(this.calibrationStart, this.calibrationEnd);
      this.calibrationOverlay.rect(rect.x, rect.y, rect.width, rect.height);
      this.calibrationOverlay.fill({ color: 0x5fb878, alpha: 0.16 });
      this.calibrationOverlay.stroke({ color: 0x5fb878, width: strokeW, alpha: 0.95 });
    }

    if (this.tileDraftStart && this.tileDraftCurrent && this.toolMode === 'tilePlace') {
      const rect = normalizeRect(this.tileDraftStart, this.tileDraftCurrent);
      this.calibrationOverlay.rect(rect.x, rect.y, rect.width, rect.height);
      this.calibrationOverlay.fill({ color: 0xc9b07a, alpha: 0.16 });
      this.calibrationOverlay.stroke({ color: 0xc9b07a, width: strokeW, alpha: 0.95 });
    }

    if (
      this.regionShapeStart &&
      this.regionShapeCurrent &&
      (this.toolMode === 'regionRect' || this.toolMode === 'regionEllipse')
    ) {
      const rect = normalizeRect(this.regionShapeStart, this.regionShapeCurrent);
      const color = parseHexColor(this.toolParams.regionColor, 0xc9b07a);
      if (this.toolMode === 'regionRect') {
        this.calibrationOverlay.rect(rect.x, rect.y, rect.width, rect.height);
      } else {
        this.calibrationOverlay.ellipse(
          rect.x + rect.width * 0.5,
          rect.y + rect.height * 0.5,
          Math.max(1, rect.width * 0.5),
          Math.max(1, rect.height * 0.5),
        );
      }
      this.calibrationOverlay.fill({ color, alpha: this.toolParams.regionHole ? 0.08 : 0.22 });
      this.calibrationOverlay.stroke({ color, width: strokeW, alpha: 0.95 });
    }

    if (this.regionDraftPoints.length >= 2 && this.toolMode === 'regionPolygon') {
      const color = parseHexColor(this.toolParams.regionColor, 0xc9b07a);
      this.calibrationOverlay.moveTo(this.regionDraftPoints[0]!.x, this.regionDraftPoints[0]!.y);
      for (let i = 1; i < this.regionDraftPoints.length; i++) {
        this.calibrationOverlay.lineTo(this.regionDraftPoints[i]!.x, this.regionDraftPoints[i]!.y);
      }
      this.calibrationOverlay.stroke({ color, width: strokeW, alpha: 0.95 });
    }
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
    const getScreenPoint = (ev: MouseEvent | PointerEvent | WheelEvent): Point => {
      const rect = canvas.getBoundingClientRect();
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    };

    const snapPoint = (pt: Point, shiftKey: boolean): Point => {
      if (!this.toolParams.snapToGrid || shiftKey || this.currentGrid.type === 'gridless') {
        return { ...pt };
      }
      const step = this.currentGrid.size * 0.5;
      return {
        x: this.currentGrid.offsetX + Math.round((pt.x - this.currentGrid.offsetX) / step) * step,
        y: this.currentGrid.offsetY + Math.round((pt.y - this.currentGrid.offsetY) / step) * step,
      };
    };

    const commitDrawingPolygon = () => {
      if (this.drawDraftPoints.length < 3) {
        this.drawDraftPoints = [];
        this.scheduler.markDirty();
        return;
      }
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
      const created = this.addDrawing({
        x: minX,
        y: minY,
        elevation: this.levels.getActiveLevel()?.bottom ?? 0,
        shape: {
          type: 'polygon',
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
          points: flat,
        },
        fillType: this.toolParams.drawFillAlpha > 0 ? 'solid' : 'none',
      });
      this.drawDraftPoints = [];
      this.selectObject({ kind: 'drawing', id: created.id });
      this.onSceneMutated?.('add:drawing');
    };

    const commitRegionShape = (shape: RegionShape) => {
      const activeElevation = this.levels.getActiveLevel()?.bottom ?? null;
      if (this.toolParams.regionHole && this.selectedObject?.kind === 'region') {
        const existing = this.regions.getRegions().find((r) => r.id === this.selectedObject?.id);
        if (existing) {
          this.updateRegion(existing.id, {
            shapes: [...existing.shapes, { ...shape, hole: true }],
          });
          this.onSceneMutated?.('update:region');
          return;
        }
      }
      const created = this.addRegion({
        name: `Region ${this.regions.getRegions().length + 1}`,
        color: this.toolParams.regionColor,
        elevation: { bottom: activeElevation, top: null },
        shapes: [{ ...shape, hole: this.toolParams.regionHole }],
      });
      this.selectObject({ kind: 'region', id: created.id });
      this.onSceneMutated?.('add:region');
    };

    const commitRegionPolygon = () => {
      if (this.regionDraftPoints.length < 3) {
        this.regionDraftPoints = [];
        this.scheduler.markDirty();
        return;
      }
      const flat: number[] = [];
      for (const p of this.regionDraftPoints) {
        flat.push(p.x, p.y);
      }
      this.regionDraftPoints = [];
      commitRegionShape({
        type: 'polygon',
        points: flat,
        hole: this.toolParams.regionHole,
      });
    };

    const onContextMenu = (ev: MouseEvent) => {
      ev.preventDefault();
    };

    const onDblClick = (ev: MouseEvent) => {
      const screen = getScreenPoint(ev);
      const world = this.camera.screenToWorld(screen.x, screen.y);
      if (this.toolMode === 'drawPolygon' && this.drawDraftPoints.length >= 3) {
        commitDrawingPolygon();
        return;
      }
      if (this.toolMode === 'regionPolygon' && this.regionDraftPoints.length >= 3) {
        commitRegionPolygon();
        return;
      }
      const hit = this.hitTestSceneObject(world);
      if (hit) {
        this.selectObject(hit);
        this.onObjectDoubleClick?.(hit);
      }
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      if (this.templatePreviewId) {
        const tpl = this.templates.find((t) => t.id === this.templatePreviewId);
        if (tpl) {
          const step = ev.shiftKey ? 45 : 15;
          const dir = ev.deltaY < 0 ? -step : step;
          tpl.direction = (tpl.direction + dir + 360) % 360;
          this.scheduler.markDirty();
        }
        return;
      }
      // Foundry VTT canonical token rotation: Shift+Wheel = 45° (hex 60°), Ctrl+Wheel = 15° (hex 5°)
      if (
        (ev.shiftKey || ev.ctrlKey) &&
        this.activeLayer === 'tokens' &&
        this.tokens.getSelectedIds().length > 0
      ) {
        const isHex = this.currentGrid.type !== 'square' && this.currentGrid.type !== 'gridless';
        const step = ev.shiftKey ? (isHex ? 60 : 45) : isHex ? 5 : 15;
        const delta = ev.deltaY < 0 ? -step : step;
        this.rotateSelectedTokens(delta);
        return;
      }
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

      // Right-click: ruler waypoint, draft finalize/cancel, door lock, or pan vs context menu
      if (ev.button === 2) {
        if (this.templatePreviewId) {
          this.cancelTemplatePreview();
          return;
        }
        if (this.ruler.isActive) {
          this.ruler.addWaypoint(
            world,
            this.tokens.isDragging ? this.dragElevation : activeElevation,
          );
          this.scheduler.markDirty();
          return;
        }
        if (this.toolMode === 'drawPolygon' && this.drawDraftPoints.length >= 3) {
          commitDrawingPolygon();
          return;
        }
        if (this.toolMode === 'regionPolygon' && this.regionDraftPoints.length >= 3) {
          commitRegionPolygon();
          return;
        }
        if (this.toolMode === 'walls' && this.wallDraftPoints.length > 0) {
          this.wallDraftPoints = [];
          this.wallDraftCursor = null;
          this.scheduler.markDirty();
          return;
        }
        if (this.activeLayer === 'tokens' || this.activeLayer === 'walls') {
          const hitDoor = this.wallRenderer.hitTestDoor(this.walls, world, this.isGm, zoomUiScale);
          if (hitDoor && this.isGm) {
            void this.toggleDoor(hitDoor.id, true).then((changed) => {
              if (changed) this.onSceneMutated?.('door:lock');
            });
            return;
          }
        }
        this.isPanning = true;
        this.rightButtonPanning = true;
        this.rightDownScreen = screen;
        this.rightDownWorld = world;
        this.rightMoved = false;
        this.lastPanScreen = screen;
        return;
      }

      // Q9: Panning via MMB only (Space is strictly Game Pause, NEVER panning!)
      if (ev.button === 1) {
        this.isPanning = true;
        this.rightButtonPanning = false;
        this.lastPanScreen = screen;
        return;
      }

      if (ev.button !== 0) return;

      // Commit interactive @Template preview placement on left-click
      if (this.templatePreviewId) {
        const placed = this.templates.find((t) => t.id === this.templatePreviewId);
        if (placed) {
          const snapped = snapTemplatePlacement(
            world,
            placed.t,
            placed.direction,
            this.currentGrid,
            !ev.shiftKey,
          );
          placed.x = snapped.x;
          placed.y = snapped.y;
        }
        this.templatePreviewId = null;
        this.scheduler.markDirty();
        this.onSceneMutated?.('add:template');
        return;
      }

      // Ping Tool (Shift = GM Camera Pull, Alt = Alert Ping)
      if (this.toolMode === 'ping') {
        const style: PingStyle = ev.shiftKey && this.isGm ? 'pull' : ev.altKey ? 'alert' : 'pulse';
        this.triggerPing(world.x, world.y, style);
        return;
      }

      // Target tool: LMB click replaces target (Shift additive); drag marquee box-targets!
      if (this.toolMode === 'target') {
        const hitTok = this.tokens.hitTestToken(world);
        if (hitTok) {
          this.tokens.toggleTarget(hitTok.id, this.viewerId, this.viewerColor, ev.shiftKey);
          this.rings.triggerFlash(hitTok.id, 'target');
          this.syncAnimationLeases();
          this.scheduler.markDirty();
        } else {
          this.isTargetMarqueeSelecting = true;
          this.tokens.beginMarquee(world);
        }
        return;
      }

      // Place new Token (GM)
      if (this.toolMode === 'tokenPlace' && this.isGm) {
        const pt = snapPoint(world, ev.shiftKey);
        const created = this.addToken({
          name: `Token ${this.tokens.tokenCount + 1}`,
          x: Math.round(pt.x - this.currentGrid.size * 0.5),
          y: Math.round(pt.y - this.currentGrid.size * 0.5),
          elevation: activeElevation,
        });
        this.selectObject({ kind: 'token', id: created.id });
        this.onSceneMutated?.('add:token');
        return;
      }

      // Standalone Smart Ruler tool
      if (this.toolMode === 'ruler') {
        if (!this.ruler.isActive) {
          this.ruler.start(world, activeElevation);
        } else {
          this.ruler.addWaypoint(
            world,
            this.tokens.isDragging ? this.dragElevation : activeElevation,
          );
        }
        this.scheduler.markDirty();
        return;
      }

      // Measured Template click-drag placement with PF2e snapping
      if (this.toolMode === 'template') {
        const snapped = snapTemplatePlacement(
          world,
          this.templateType,
          0,
          this.currentGrid,
          this.toolParams.snapToGrid && !ev.shiftKey,
        );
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

      // Drawings tools
      if (this.toolMode === 'draw') {
        this.isDrawingFreehand = true;
        this.drawDraftPoints = [world];
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'drawRect' || this.toolMode === 'drawEllipse') {
        const pt = snapPoint(world, ev.shiftKey);
        this.drawShapeStart = pt;
        this.drawShapeCurrent = pt;
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'drawPolygon') {
        const pt = snapPoint(world, ev.shiftKey);
        this.drawDraftPoints.push(pt);
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'drawText') {
        const pt = snapPoint(world, ev.shiftKey);
        const created = this.addDrawing({
          x: pt.x - 80,
          y: pt.y - 24,
          elevation: activeElevation,
          shape: { type: 'rect', width: 160, height: 48, points: [] },
          strokeAlpha: 0,
          fillType: 'none',
          text: this.toolParams.drawText || 'Text',
          fontSize: 22,
          textColor: this.toolParams.drawStrokeColor,
        });
        this.selectObject({ kind: 'drawing', id: created.id });
        this.onSceneMutated?.('add:drawing');
        if (!this.toolParams.drawText) {
          this.onObjectDoubleClick?.({ kind: 'drawing', id: created.id });
        }
        return;
      }

      if (this.toolMode === 'drawSelect') {
        const hitDrawing = this.drawingRenderer.hitTestDrawing(this.drawings, world, {
          isGm: this.isGm,
        });
        if (hitDrawing) {
          this.selectObject({ kind: 'drawing', id: hitDrawing.id });
          if (!hitDrawing.locked && (this.isGm || hitDrawing.author === this.viewerId)) {
            this.draggingObject = {
              ref: { kind: 'drawing', id: hitDrawing.id },
              startWorld: world,
              origX: hitDrawing.x,
              origY: hitDrawing.y,
              moved: false,
            };
          }
        } else {
          this.selectObject(null);
        }
        return;
      }

      // Lighting tools (GM)
      if ((this.toolMode === 'lightPlace' || this.toolMode === 'darknessPlace') && this.isGm) {
        const selectedLightId =
          this.selectedObject?.kind === 'light' ? this.selectedObject.id : null;
        const hitHandle = this.lightingRenderer.hitTestLightHandle(
          this.ambientLights,
          selectedLightId,
          world,
          this.currentGrid,
          { isGm: this.isGm, zoomIndependentScale: zoomUiScale },
        );
        if (hitHandle) {
          this.draggingLightHandle = {
            lightId: hitHandle.light.id,
            handle: hitHandle.handle,
            moved: false,
          };
          return;
        }
        const pt = snapPoint(world, ev.shiftKey);
        const isDarkness = this.toolMode === 'darknessPlace';
        const created = this.addLight({
          x: pt.x,
          y: pt.y,
          elevation: activeElevation,
          config: {
            bright: this.toolParams.lightBright,
            dim: this.toolParams.lightDim,
            color: isDarkness ? '#110a24' : this.toolParams.lightColor,
            alpha: isDarkness ? 0.85 : 0.45,
            angle: 360,
            attenuation: 0.5,
            luminosity: 0.5,
            negative: isDarkness,
            darknessRank: this.toolParams.lightDarknessRank,
            darkness: { min: 0, max: 1 },
            animation: {
              type: isDarkness ? 'roiling' : 'torch',
              speed: 4,
              intensity: 4,
              reverse: false,
            },
          },
        });
        this.selectObject({ kind: 'light', id: created.id });
        this.placingLightId = created.id;
        this.onSceneMutated?.(isDarkness ? 'add:darkness' : 'add:light');
        return;
      }

      if (this.toolMode === 'lightSelect' && this.isGm) {
        const selectedLightId =
          this.selectedObject?.kind === 'light' ? this.selectedObject.id : null;
        const hitHandle = this.lightingRenderer.hitTestLightHandle(
          this.ambientLights,
          selectedLightId,
          world,
          this.currentGrid,
          { isGm: this.isGm, zoomIndependentScale: zoomUiScale },
        );
        if (hitHandle) {
          this.draggingLightHandle = {
            lightId: hitHandle.light.id,
            handle: hitHandle.handle,
            moved: false,
          };
          return;
        }
        const hitLight = this.lightingRenderer.hitTestLight(this.ambientLights, world, {
          isGm: this.isGm,
          zoomIndependentScale: zoomUiScale,
        });
        if (hitLight) {
          this.selectObject({ kind: 'light', id: hitLight.id });
          this.draggingObject = {
            ref: { kind: 'light', id: hitLight.id },
            startWorld: world,
            origX: hitLight.x,
            origY: hitLight.y,
            moved: false,
          };
        } else {
          this.selectObject(null);
        }
        return;
      }

      // Sound tools (GM)
      if (this.toolMode === 'soundPlace' && this.isGm) {
        const pt = snapPoint(world, ev.shiftKey);
        const created = this.addSound({
          x: pt.x,
          y: pt.y,
          elevation: activeElevation,
          radius: this.toolParams.soundRadius,
          volume: this.toolParams.soundVolume,
        });
        this.selectObject({ kind: 'sound', id: created.id });
        this.placingSoundId = created.id;
        this.onSceneMutated?.('add:sound');
        return;
      }

      if (this.toolMode === 'soundSelect' && this.isGm) {
        const selectedSoundId =
          this.selectedObject?.kind === 'sound' ? this.selectedObject.id : null;
        const hitSoundHandle = this.soundRenderer.hitTestSoundRadiusHandle(
          this.sounds,
          selectedSoundId,
          world,
          this.currentGrid,
          { isGm: this.isGm, zoomIndependentScale: zoomUiScale },
        );
        if (hitSoundHandle) {
          this.draggingSoundRadius = { soundId: hitSoundHandle.id, moved: false };
          return;
        }
        const hitSound = this.soundRenderer.hitTestSound(this.sounds, world, {
          isGm: this.isGm,
          zoomIndependentScale: zoomUiScale,
        });
        if (hitSound) {
          this.selectObject({ kind: 'sound', id: hitSound.id });
          this.draggingObject = {
            ref: { kind: 'sound', id: hitSound.id },
            startWorld: world,
            origX: hitSound.x,
            origY: hitSound.y,
            moved: false,
          };
        } else {
          this.selectObject(null);
        }
        return;
      }

      // Tile tools (GM)
      if (this.toolMode === 'tilePlace' && this.isGm) {
        const pt = snapPoint(world, ev.shiftKey);
        this.tileDraftStart = pt;
        this.tileDraftCurrent = pt;
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'tileSelect' && this.isGm) {
        let hitTile: TileDocument | null = null;
        let fallbackTile: TileDocument | null = null;
        const wantOverhead = this.toolParams.tileOverhead;
        for (let i = this.tiles.length - 1; i >= 0; i--) {
          const tile = this.tiles[i]!;
          if (
            world.x >= tile.x &&
            world.x <= tile.x + tile.width &&
            world.y >= tile.y &&
            world.y <= tile.y + tile.height
          ) {
            if (Boolean(tile.overhead) === wantOverhead) {
              hitTile = tile;
              break;
            }
            if (!fallbackTile) fallbackTile = tile;
          }
        }
        if (!hitTile) hitTile = fallbackTile;
        if (hitTile) {
          this.selectObject({ kind: 'tile', id: hitTile.id });
          if (!hitTile.locked) {
            this.draggingObject = {
              ref: { kind: 'tile', id: hitTile.id },
              startWorld: world,
              origX: hitTile.x,
              origY: hitTile.y,
              moved: false,
            };
          }
        } else {
          this.selectObject(null);
        }
        return;
      }

      // Region tools (GM)
      if ((this.toolMode === 'regionRect' || this.toolMode === 'regionEllipse') && this.isGm) {
        const pt = snapPoint(world, ev.shiftKey);
        this.regionShapeStart = pt;
        this.regionShapeCurrent = pt;
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'regionPolygon' && this.isGm) {
        const pt = snapPoint(world, ev.shiftKey);
        this.regionDraftPoints.push(pt);
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'regionSelect') {
        const hitRegion = this.regionRenderer.hitTestRegion(this.regions.getRegions(), world, {
          isGm: this.isGm,
          activeElevation: this.levels.getActiveLevel()?.bottom ?? null,
        });
        this.selectObject(hitRegion ? { kind: 'region', id: hitRegion.id } : null);
        return;
      }

      // Note tools
      if (this.toolMode === 'notePlace' && this.isGm) {
        const pt = snapPoint(world, ev.shiftKey);
        const created = this.addNote({
          x: pt.x,
          y: pt.y,
          elevation: activeElevation,
          text: `Note ${this.notes.length + 1}`,
        });
        this.selectObject({ kind: 'note', id: created.id });
        this.onSceneMutated?.('add:note');
        return;
      }

      if (this.toolMode === 'noteSelect') {
        const hitNote = this.noteRenderer.hitTestNote(this.notes, world, {
          isGm: this.isGm,
          zoomIndependentScale: zoomUiScale,
        });
        if (hitNote) {
          this.selectObject({ kind: 'note', id: hitNote.id });
          if (this.isGm) {
            this.draggingObject = {
              ref: { kind: 'note', id: hitNote.id },
              startWorld: world,
              origX: hitNote.x,
              origY: hitNote.y,
              moved: false,
            };
          }
        } else {
          this.selectObject(null);
        }
        return;
      }

      // Wall Select & Split tools (GM)
      if (this.toolMode === 'wallSelect' && this.isGm) {
        const hitVertex = this.wallRenderer.hitTestVertex(this.walls, world, zoomUiScale);
        if (hitVertex) {
          this.draggingWallVertex = hitVertex;
          return;
        }
        const hitWall = this.wallRenderer.hitTestWall(this.walls, world, zoomUiScale);
        this.selectObject(hitWall ? { kind: 'wall', id: hitWall.id } : null);
        return;
      }

      if (this.toolMode === 'wallSplit' && this.isGm) {
        const hitWall = this.wallRenderer.hitTestWall(this.walls, world, zoomUiScale);
        if (hitWall) {
          const split = this.splitWallAt(hitWall.id, world);
          if (split) {
            this.selectObject({ kind: 'wall', id: split[0]!.id });
            this.onSceneMutated?.('split:wall');
          }
        }
        return;
      }

      // Door click in select mode (blocked for non-GM while game is paused)
      if (this.toolMode === 'select') {
        const hitDoor = this.wallRenderer.hitTestDoor(this.walls, world, this.isGm, zoomUiScale);
        if (hitDoor) {
          if (this.gamePaused && !this.isGm) return;
          void this.toggleDoor(hitDoor.id, false).then((changed) => {
            if (changed) this.onSceneMutated?.('door:toggle');
          });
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
      if (this.toolMode === 'walls' && this.isGm) {
        if (ev.altKey) {
          const hitVertex = this.wallRenderer.hitTestVertex(this.walls, world, zoomUiScale);
          if (hitVertex) {
            this.draggingWallVertex = hitVertex;
            return;
          }
        }
        const snapped = snapWallPoint(world, this.walls, {
          vertexSnapRadiusPx: 16 * zoomUiScale,
          snapToGrid: this.toolParams.snapToGrid && !ev.shiftKey,
          grid: this.currentGrid,
        });
        this.wallDraftPoints.push(snapped.point);
        if (this.wallDraftPoints.length >= 2) {
          const prev = this.wallDraftPoints[this.wallDraftPoints.length - 2]!;
          const curr = this.wallDraftPoints[this.wallDraftPoints.length - 1]!;
          const activeLvl = this.levels.getActiveLevel();
          const segs = createWallChain([prev, curr], this.wallPreset, {
            overrides: {
              dir: this.toolParams.wallDir,
              ...(activeLvl ? { elevation: { bottom: activeLvl.bottom, top: activeLvl.top } } : {}),
            },
          });
          void this.addWalls(segs).then(() => {
            if (segs[0]) this.selectObject({ kind: 'wall', id: segs[0].id });
            this.onSceneMutated?.('add:wall');
          });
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
      const controllable = hit && this.tokens.canControlToken(hit.id) ? hit.id : null;
      this.pressedTokenId =
        controllable &&
        this.toolMode === 'select' &&
        !ev.shiftKey &&
        !ev.altKey &&
        !ev.ctrlKey &&
        !ev.metaKey
          ? controllable
          : null;
      this.onCanvasPress?.(controllable);
      if (hit) {
        if (!this.tokens.canControlToken(hit.id)) {
          // Clicking an unowned visible token focuses it for inspection without gaining control
          this.selectedObject = { kind: 'token', id: hit.id };
          this.onActiveObjectSelect?.({ kind: 'token', id: hit.id });
          return;
        }
        this.selectedObject = { kind: 'token', id: hit.id };
        this.onActiveObjectSelect?.({ kind: 'token', id: hit.id });
        if (ev.shiftKey) {
          this.tokens.selectToken(hit.id, true);
        } else if (!this.gamePaused || this.isGm) {
          const started = this.tokens.beginDrag(hit.id, world, false);
          if (started) {
            this.dragMovementAction = hit.movementAction ?? 'walk';
            this.dragElevation = hit.elevation;
            this.dragElevationStart = hit.elevation;
            this.dragRulerHidden = ev.altKey;
            const center = {
              x: hit.x + hit.width * this.currentGrid.size * 0.5,
              y: hit.y + hit.height * this.currentGrid.size * 0.5,
            };
            this.ruler.start(center, hit.elevation, hit.id, this.passedBy(hit));
          }
        } else {
          this.tokens.selectToken(hit.id, false);
        }
      } else {
        if (!ev.shiftKey) {
          this.tokens.clearSelection();
          this.selectObject(null);
        }
        this.isMarqueeSelecting = true;
        this.tokens.beginMarquee(world);
        // Canonical Foundry LMB long-press (~700ms) on canvas fires a Ping!
        this.clearLongPressPing();
        this.longPressStartScreen = screen;
        this.longPressWorld = world;
        this.longPressModifiers = { altKey: ev.altKey, shiftKey: ev.shiftKey };
        this.longPressPingTimer = setTimeout(() => {
          if (!this.longPressWorld || this.destroyed) return;
          this.isMarqueeSelecting = false;
          this.tokens.cancelMarquee();
          const style: PingStyle =
            this.longPressModifiers.shiftKey && this.isGm
              ? 'pull'
              : this.longPressModifiers.altKey
                ? 'alert'
                : 'pulse';
          this.triggerPing(this.longPressWorld.x, this.longPressWorld.y, style);
          this.clearLongPressPing();
        }, 700);
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const screen = getScreenPoint(ev);
      const world = this.camera.screenToWorld(screen.x, screen.y);
      this.lastPointerWorld = world;
      const zoomUiScale = this.camera.getZoomIndependentScale();

      if (this.longPressStartScreen) {
        if (
          Math.hypot(
            screen.x - this.longPressStartScreen.x,
            screen.y - this.longPressStartScreen.y,
          ) > 5
        ) {
          this.clearLongPressPing();
        }
      }

      if (this.isPanning) {
        if (this.rightButtonPanning && !this.rightMoved) {
          const dist = Math.hypot(
            screen.x - this.rightDownScreen.x,
            screen.y - this.rightDownScreen.y,
          );
          if (dist > 5) {
            this.rightMoved = true;
          } else {
            return;
          }
        }
        this.camera.panByScreenDelta(
          screen.x - this.lastPanScreen.x,
          screen.y - this.lastPanScreen.y,
        );
        this.lastPanScreen = screen;
        return;
      }

      if (this.draggingLightHandle) {
        const light = this.ambientLights.find((l) => l.id === this.draggingLightHandle!.lightId);
        if (light) {
          const dx = world.x - light.x;
          const dy = world.y - light.y;
          const unitsPerPx = this.currentGrid.distance / Math.max(1, this.currentGrid.size);
          const rawUnits = Math.hypot(dx, dy) * unitsPerPx;
          const snappedUnits = ev.shiftKey
            ? Math.max(0, Math.round(rawUnits))
            : Math.max(
                0,
                Math.round(rawUnits / this.currentGrid.distance) * this.currentGrid.distance,
              );
          this.draggingLightHandle.moved = true;
          if (this.draggingLightHandle.handle === 'dim') {
            this.updateLight(light.id, {
              config: {
                dim: snappedUnits,
                bright: Math.min(light.config.bright, snappedUnits),
              },
            });
          } else if (this.draggingLightHandle.handle === 'bright') {
            this.updateLight(light.id, {
              config: {
                bright: snappedUnits,
                dim: Math.max(light.config.dim, snappedUnits),
              },
            });
          } else if (this.draggingLightHandle.handle === 'rotation') {
            // Canonical Foundry rotation: 0° = South (+Y), clockwise
            const rawDeg = ((Math.atan2(dy, dx) * 180) / Math.PI - 90 + 360) % 360;
            const deg = ev.shiftKey ? Math.round(rawDeg) : (Math.round(rawDeg / 5) * 5) % 360;
            this.updateLight(light.id, { rotation: deg });
          }
        }
        return;
      }

      if (this.placingLightId) {
        const light = this.ambientLights.find((l) => l.id === this.placingLightId);
        if (light) {
          const distPx = Math.hypot(world.x - light.x, world.y - light.y);
          if (distPx > 14) {
            const unitsPerPx = this.currentGrid.distance / Math.max(1, this.currentGrid.size);
            const rawUnits = distPx * unitsPerPx;
            const dimUnits = Math.max(
              this.currentGrid.distance,
              Math.round(rawUnits / this.currentGrid.distance) * this.currentGrid.distance,
            );
            const brightUnits = Math.round(dimUnits * 0.5);
            this.updateLight(light.id, { config: { bright: brightUnits, dim: dimUnits } });
          }
        }
        return;
      }

      if (this.draggingSoundRadius || this.placingSoundId) {
        const soundId = this.draggingSoundRadius?.soundId ?? this.placingSoundId!;
        const snd = this.sounds.find((s) => s.id === soundId);
        if (snd) {
          const distPx = Math.hypot(world.x - snd.x, world.y - snd.y);
          if (this.draggingSoundRadius || distPx > 14) {
            const unitsPerPx = this.currentGrid.distance / Math.max(1, this.currentGrid.size);
            const rawUnits = distPx * unitsPerPx;
            const nextRadius = ev.shiftKey
              ? Math.max(5, Math.round(rawUnits))
              : Math.max(
                  this.currentGrid.distance,
                  Math.round(rawUnits / this.currentGrid.distance) * this.currentGrid.distance,
                );
            if (this.draggingSoundRadius) this.draggingSoundRadius.moved = true;
            this.updateSound(snd.id, { radius: nextRadius });
          }
        }
        return;
      }

      if (this.draggingObject) {
        const dx = world.x - this.draggingObject.startWorld.x;
        const dy = world.y - this.draggingObject.startWorld.y;
        if (!this.draggingObject.moved && Math.hypot(dx, dy) > 3) {
          this.draggingObject.moved = true;
        }
        if (this.draggingObject.moved) {
          const rawNext = {
            x: this.draggingObject.origX + dx,
            y: this.draggingObject.origY + dy,
          };
          const pt = snapPoint(rawNext, ev.shiftKey);
          const { kind, id } = this.draggingObject.ref;
          if (kind === 'light') this.updateLight(id, { x: pt.x, y: pt.y });
          else if (kind === 'sound') this.updateSound(id, { x: pt.x, y: pt.y });
          else if (kind === 'tile') this.updateTile(id, { x: pt.x, y: pt.y });
          else if (kind === 'note') this.updateNote(id, { x: pt.x, y: pt.y });
          else if (kind === 'drawing') this.updateDrawing(id, { x: pt.x, y: pt.y });
        }
        return;
      }

      if (
        this.drawShapeStart &&
        (this.toolMode === 'drawRect' || this.toolMode === 'drawEllipse')
      ) {
        this.drawShapeCurrent = snapPoint(world, ev.shiftKey);
        this.scheduler.markDirty();
        return;
      }

      if (this.tileDraftStart && this.toolMode === 'tilePlace') {
        this.tileDraftCurrent = snapPoint(world, ev.shiftKey);
        this.scheduler.markDirty();
        return;
      }

      if (
        this.regionShapeStart &&
        (this.toolMode === 'regionRect' || this.toolMode === 'regionEllipse')
      ) {
        this.regionShapeCurrent = snapPoint(world, ev.shiftKey);
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'ruler' && this.ruler.isActive) {
        this.ruler.updateDestination(world);
        this.scheduler.markDirty();
        return;
      }

      if (this.templatePreviewId) {
        const tpl = this.templates.find((t) => t.id === this.templatePreviewId);
        if (tpl) {
          const snapped = snapTemplatePlacement(
            world,
            tpl.t,
            tpl.direction,
            this.currentGrid,
            !ev.shiftKey,
          );
          tpl.x = snapped.x;
          tpl.y = snapped.y;
          this.scheduler.markDirty();
        }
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
          snapToGrid: this.toolParams.snapToGrid && !ev.shiftKey,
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
          snapToGrid: this.toolParams.snapToGrid && !ev.shiftKey,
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
        this.dragRulerHidden = ev.altKey;
        this.tokens.updateDrag(world, ev.shiftKey || !this.toolParams.snapToGrid);
        if (this.ruler.isActive) {
          this.ruler.updateDestination(world, this.dragElevation);
        }
        return;
      }

      if (this.isMarqueeSelecting || this.isTargetMarqueeSelecting) {
        this.tokens.updateMarquee(world);
        return;
      }

      // Map Pin hover preview (only when notes are visible on screen)
      const hoveredNote =
        this.activeLayer === 'notes' || this.showMapNotes
          ? this.noteRenderer.hitTestNote(this.notes, world, {
              isGm: this.isGm,
              zoomIndependentScale: zoomUiScale,
            })
          : null;
      if ((hoveredNote?.id ?? null) !== this.hoveredNoteId) {
        this.hoveredNoteId = hoveredNote?.id ?? null;
        this.onNoteHover?.(
          hoveredNote
            ? buildNotePreview(hoveredNote, this.journalsById, this.getCanvasLabels().untitledNote)
            : null,
        );
        this.scheduler.markDirty();
      }

      const hovered = this.tokens.hitTestToken(world);
      const hoveredId = hovered?.id ?? null;
      this.tokens.setHoveredToken(hoveredId);
      if (hoveredId !== this.lastHoveredTokenId) {
        this.lastHoveredTokenId = hoveredId;
        this.onTokenHover?.(hoveredId);
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      this.clearLongPressPing();

      if (this.isPanning) {
        const wasRightClick = this.rightButtonPanning && !this.rightMoved && ev.button === 2;
        this.isPanning = false;
        this.rightButtonPanning = false;
        this.rightMoved = false;
        if (wasRightClick) {
          const hit = this.hitTestSceneObject(this.rightDownWorld);
          const now = performance.now();
          const hitKey = hit ? `${hit.kind}:${hit.id}` : '';
          const isDoubleRmb = Boolean(
            hit && hitKey === this.lastRightClickRefKey && now - this.lastRightClickAt < 340,
          );
          this.lastRightClickAt = now;
          this.lastRightClickRefKey = hitKey;

          // Double-RMB on a token: open Token Config (GM/owner) or toggle Target (non-owned)
          if (isDoubleRmb && hit?.kind === 'token') {
            this.lastRightClickAt = 0;
            if (this.tokens.canControlToken(hit.id)) {
              this.onObjectDoubleRightClick?.(hit);
            } else {
              this.tokens.toggleTarget(hit.id, this.viewerId, this.viewerColor, ev.shiftKey);
              this.rings.triggerFlash(hit.id, 'target');
              this.syncAnimationLeases();
              this.scheduler.markDirty();
            }
            return;
          }

          // Single RMB on an already-selected token MUST NOT wipe multi-selection!
          if (hit) {
            const keepMulti =
              hit.kind === 'token' &&
              this.tokens.getSelectedIds().length > 1 &&
              this.tokens.getSelectedIds().includes(hit.id);
            if (!keepMulti && (hit.kind !== 'token' || this.tokens.canControlToken(hit.id))) {
              this.selectObject(hit);
            }
          }
          this.onObjectContextMenu?.({
            ref: hit,
            worldPoint: this.rightDownWorld,
            clientX: ev.clientX,
            clientY: ev.clientY,
            shiftKey: ev.shiftKey,
          });
        }
        return;
      }

      if (this.draggingLightHandle) {
        const drag = this.draggingLightHandle;
        this.draggingLightHandle = null;
        if (drag.moved) {
          this.onSceneMutated?.(`resize:light:${drag.handle}`);
        }
        return;
      }

      if (this.placingLightId) {
        this.placingLightId = null;
        return;
      }

      if (this.draggingSoundRadius) {
        const drag = this.draggingSoundRadius;
        this.draggingSoundRadius = null;
        if (drag.moved) {
          this.onSceneMutated?.('resize:sound');
        }
        return;
      }

      if (this.placingSoundId) {
        this.placingSoundId = null;
        return;
      }

      if (this.draggingObject) {
        const dragged = this.draggingObject;
        this.draggingObject = null;
        if (dragged.moved) {
          this.onSceneMutated?.(`move:${dragged.ref.kind}`);
        }
        return;
      }

      if (this.drawShapeStart && this.drawShapeCurrent) {
        const rect = normalizeRect(this.drawShapeStart, this.drawShapeCurrent);
        const mode = this.toolMode;
        this.drawShapeStart = null;
        this.drawShapeCurrent = null;
        const w = rect.width < 12 ? this.currentGrid.size : rect.width;
        const h = rect.height < 12 ? this.currentGrid.size : rect.height;
        const created = this.addDrawing({
          x: rect.x,
          y: rect.y,
          elevation: this.levels.getActiveLevel()?.bottom ?? 0,
          shape: {
            type: mode === 'drawEllipse' ? 'ellipse' : 'rect',
            width: w,
            height: h,
            points: [],
          },
          fillType: this.toolParams.drawFillAlpha > 0 ? 'solid' : 'none',
        });
        this.selectObject({ kind: 'drawing', id: created.id });
        this.onSceneMutated?.('add:drawing');
        return;
      }

      if (this.tileDraftStart && this.tileDraftCurrent) {
        const rect = normalizeRect(this.tileDraftStart, this.tileDraftCurrent);
        this.tileDraftStart = null;
        this.tileDraftCurrent = null;
        const w = rect.width < 16 ? this.currentGrid.size * 2 : rect.width;
        const h = rect.height < 16 ? this.currentGrid.size * 2 : rect.height;
        const created = this.addTile({
          x: rect.x,
          y: rect.y,
          width: Math.round(w),
          height: Math.round(h),
          elevation: this.levels.getActiveLevel()?.bottom ?? 0,
          overhead: this.toolParams.tileOverhead,
          occlusion: {
            mode: this.toolParams.tileOcclusionMode,
            alpha: 0.25,
          },
        });
        this.selectObject({ kind: 'tile', id: created.id });
        this.onSceneMutated?.('add:tile');
        return;
      }

      if (this.regionShapeStart && this.regionShapeCurrent) {
        const rect = normalizeRect(this.regionShapeStart, this.regionShapeCurrent);
        const mode = this.toolMode;
        this.regionShapeStart = null;
        this.regionShapeCurrent = null;
        const w = rect.width < 16 ? this.currentGrid.size * 2 : rect.width;
        const h = rect.height < 16 ? this.currentGrid.size * 2 : rect.height;
        if (mode === 'regionEllipse') {
          commitRegionShape({
            type: 'ellipse',
            x: rect.x + w * 0.5,
            y: rect.y + h * 0.5,
            radiusX: w * 0.5,
            radiusY: h * 0.5,
            rotation: 0,
            hole: this.toolParams.regionHole,
          });
        } else {
          commitRegionShape({
            type: 'rectangle',
            x: rect.x,
            y: rect.y,
            width: w,
            height: h,
            rotation: 0,
            hole: this.toolParams.regionHole,
          });
        }
        return;
      }

      if (this.templateDraftId) {
        this.templateDraftId = null;
        this.scheduler.markDirty();
        this.onSceneMutated?.('add:template');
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
          const created = this.addDrawing({
            x: minX,
            y: minY,
            elevation: this.levels.getActiveLevel()?.bottom ?? 0,
            shape: {
              type: 'freehand',
              width: Math.max(1, maxX - minX),
              height: Math.max(1, maxY - minY),
              points: flat,
            },
            fillType: 'none',
          });
          this.selectObject({ kind: 'drawing', id: created.id });
          this.onSceneMutated?.('add:drawing');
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
        this.onSceneMutated?.('move:wall');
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
          this.onSceneMutated?.('grid:calibrate');
        } catch {
          // Ignore tiny accidental clicks
        }
        this.setToolMode('select');
        return;
      }

      const pressedTokenId = this.pressedTokenId;
      this.pressedTokenId = null;
      if (this.tokens.isDragging) {
        // GM wall bypass via `U` (Unconstrained Movement) or GM+Alt+Shift; `Shift` alone is unsnapped snap-bypass!
        const bypassWalls = this.isGm && (this.unconstrainedMovement || (ev.shiftKey && ev.altKey));
        const waypoints = this.ruler.isActive ? this.ruler.getWaypoints() : [];
        const elevationDelta = this.dragElevation - this.dragElevationStart;
        const action = this.dragMovementAction;
        // Blinking past walls is the GM's privilege; for players walls block it like any move
        const ignoresWalls = bypassWalls || (this.isGm && action === 'blink');
        const moves = this.tokens.commitDrag(false, {
          elevationDelta,
          movementAction: action,
          path: waypoints,
          ...(ignoresWalls ? {} : { stopAt: this.wallStop }),
        });
        this.ruler.clear();
        this.dragRulerHidden = false;
        if (moves.length > 0) {
          for (const { id } of moves) this.applyRegionTriggersForToken(id);
          this.onSceneMutated?.('move:token');
        } else if (pressedTokenId) {
          this.onTokenClick?.(pressedTokenId);
        }
        this.scheduler.markDirty();
        return;
      }
      // Locked tokens and paused players select without starting a drag; it is still a click.
      if (pressedTokenId) this.onTokenClick?.(pressedTokenId);

      if (this.isTargetMarqueeSelecting) {
        this.isTargetMarqueeSelecting = false;
        this.tokens.commitTargetMarquee(this.viewerId, this.viewerColor, ev.shiftKey);
        this.scheduler.markDirty();
        return;
      }

      if (this.isMarqueeSelecting) {
        this.isMarqueeSelecting = false;
        // Foundry: a click is not a drag. A press without movement only releases the selection; otherwise it
        // would pick a token that was hidden from the viewer when the button went down
        const rect = this.tokens.currentMarquee;
        const { scale } = this.camera.getState();
        const dragged =
          rect !== null && Math.hypot(rect.width, rect.height) * scale >= MARQUEE_DRAG_PX;
        if (dragged) this.tokens.commitMarquee(ev.shiftKey);
        else this.tokens.cancelMarquee();
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((ev.target as HTMLElement | null)?.isContentEditable) return;

      // Track Alt (Highlight Objects + Flanking Highlight + Hidden Drag Ruler)
      if (ev.key === 'Alt' && !this.altPressed) {
        this.altPressed = true;
        if (this.tokens.isDragging) this.dragRulerHidden = true;
        this.scheduler.markDirty();
      }

      // Q9: Space = Waypoint during Ruler/Drag, otherwise strictly Game Pause (NEVER panning!)
      if (ev.code === 'Space') {
        if (this.ruler.isActive) {
          ev.preventDefault();
          this.ruler.addWaypoint(undefined, this.dragElevation);
          this.scheduler.markDirty();
          return;
        }
        // With app-level hotkeys the pause key is configurable and belongs to the app
        if (!this.appHotkeys && this.onTogglePause && !ev.repeat) {
          ev.preventDefault();
          this.onTogglePause();
        }
        return;
      }

      // During Token Drag: E/Q adjust waypoint elevation, Tab cycles movementAction!
      if (this.tokens.isDragging) {
        if (ev.code === 'KeyE' || ev.code === 'KeyQ') {
          ev.preventDefault();
          const step = this.currentGrid.distance || 5;
          this.dragElevation += ev.code === 'KeyE' ? step : -step;
          if (this.ruler.isActive) {
            const wps = this.ruler.getWaypoints();
            const last = wps[wps.length - 1];
            if (last) this.ruler.updateDestination({ x: last.x, y: last.y }, this.dragElevation);
          }
          this.scheduler.markDirty();
          return;
        }
        if (ev.code === 'Tab') {
          ev.preventDefault();
          const order: TokenDocument['movementAction'][] = [
            'walk',
            'crawl',
            'climb',
            'swim',
            'fly',
            'burrow',
            'blink',
          ];
          const curIdx = order.indexOf(this.dragMovementAction);
          this.dragMovementAction = order[(curIdx + 1) % order.length]!;
          this.scheduler.markDirty();
          return;
        }
      }

      if (ev.key === 'Enter') {
        if (this.toolMode === 'drawPolygon' && this.drawDraftPoints.length >= 3) {
          ev.preventDefault();
          commitDrawingPolygon();
          return;
        }
        if (this.toolMode === 'regionPolygon' && this.regionDraftPoints.length >= 3) {
          ev.preventDefault();
          commitRegionPolygon();
          return;
        }
      }

      if (!this.appHotkeys && (ev.key === 'Delete' || ev.key === 'Backspace')) {
        if (this.deleteSelectedObject()) {
          ev.preventDefault();
          return;
        }
      }

      if (ev.key === 'Escape') {
        if (this.templatePreviewId) {
          this.cancelTemplatePreview();
          return;
        }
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
        if (this.drawDraftPoints.length > 0 || this.regionDraftPoints.length > 0) {
          this.drawDraftPoints = [];
          this.regionDraftPoints = [];
          this.scheduler.markDirty();
          return;
        }
        if (this.toolMode !== 'select') {
          this.setToolMode('select');
          return;
        }
        if (this.isMarqueeSelecting || this.isTargetMarqueeSelecting) {
          this.isMarqueeSelecting = false;
          this.isTargetMarqueeSelecting = false;
          this.tokens.cancelMarquee();
          return;
        }
        this.tokens.cancelMovement();
        return;
      }

      // Foundry Core Token Layer hotkeys (Ctrl+C/X/V/D/A, Tab, C, U, R, Backquote)
      if (this.activeLayer === 'tokens') {
        if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
          if (ev.code === 'KeyC') {
            if (this.copySelectedTokens() > 0) ev.preventDefault();
            return;
          }
          if (ev.code === 'KeyX') {
            if (this.cutSelectedTokens() > 0) ev.preventDefault();
            return;
          }
          if (ev.code === 'KeyV') {
            if (this.pasteCopiedTokens().length > 0) ev.preventDefault();
            return;
          }
          if (ev.code === 'KeyD') {
            if (this.duplicateSelectedTokens().length > 0) ev.preventDefault();
            return;
          }
          if (ev.code === 'KeyA') {
            ev.preventDefault();
            this.tokens.selectAllControllable();
            this.scheduler.markDirty();
            return;
          }
        }

        if (!ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          if (ev.code === 'Tab') {
            ev.preventDefault();
            this.cycleOwnedTokens(ev.shiftKey);
            return;
          }
          if (ev.code === 'KeyC' && !ev.shiftKey) {
            const selId = this.tokens.getSelectedIds()[0];
            if (selId && this.onOpenControlledSheet) {
              ev.preventDefault();
              this.onOpenControlledSheet(selId);
              return;
            }
          }
          if (ev.code === 'KeyU' && this.isGm && !ev.shiftKey) {
            ev.preventDefault();
            this.setUnconstrainedMovement(!this.unconstrainedMovement);
            return;
          }
          if (ev.code === 'KeyR' && !ev.shiftKey) {
            ev.preventDefault();
            this.setToolMode(this.toolMode === 'ruler' ? 'select' : 'ruler');
            return;
          }
          if (ev.code === 'Backquote') {
            const cycled = this.tokens.cycleStackAt(this.lastPointerWorld);
            if (cycled) {
              ev.preventDefault();
              if (cycled.shared) this.onSceneMutated?.('sort:token');
              this.selectObject({ kind: 'token', id: cycled.top.id });
              return;
            }
          }
        }
      }

      if (!this.appHotkeys && ev.code === 'KeyT' && !ev.ctrlKey && !ev.metaKey) {
        this.toggleTargetAtCursor(ev.shiftKey);
        return;
      }

      // WASD / Arrow movement & Shift+Arrows rotation (by ev.code -> works in RU & EN layouts + 8-dir diagonals!)
      const isMoveCode =
        ev.code === 'ArrowLeft' ||
        ev.code === 'ArrowRight' ||
        ev.code === 'ArrowUp' ||
        ev.code === 'ArrowDown' ||
        ev.code === 'KeyA' ||
        ev.code === 'KeyD' ||
        ev.code === 'KeyW' ||
        ev.code === 'KeyS';

      if (isMoveCode && this.activeLayer === 'tokens' && !ev.ctrlKey && !ev.metaKey) {
        const selected = this.tokens
          .getSelectedIds()
          .filter((id) => this.tokens.canControlToken(id));
        if (selected.length === 0) return;

        // Shift+Arrows / Shift+WASD rotates selected tokens to face that direction (1-to-1 Foundry!)
        if (ev.shiftKey) {
          ev.preventDefault();
          this.heldMoveCodes.add(ev.code);
          const dirX =
            (this.heldMoveCodes.has('ArrowRight') || this.heldMoveCodes.has('KeyD') ? 1 : 0) -
            (this.heldMoveCodes.has('ArrowLeft') || this.heldMoveCodes.has('KeyA') ? 1 : 0);
          const dirY =
            (this.heldMoveCodes.has('ArrowDown') || this.heldMoveCodes.has('KeyS') ? 1 : 0) -
            (this.heldMoveCodes.has('ArrowUp') || this.heldMoveCodes.has('KeyW') ? 1 : 0);
          if (dirX !== 0 || dirY !== 0) {
            // Canonical Foundry heading: 0° = South (+Y), 90° = West (-X), 180° = North (-Y), 270° = East (+X)
            const targetDeg = ((Math.atan2(dirY, dirX) * 180) / Math.PI - 90 + 360) % 360;
            let rotated = false;
            for (const id of selected) {
              const doc = this.tokens.getToken(id);
              if (!doc || doc.locked) continue;
              if (this.tokens.rotateToken(id, targetDeg, false)) rotated = true;
            }
            if (rotated) {
              this.scheduleVisibilityRecompute();
              this.scheduler.markDirty();
              this.onSceneMutated?.('rotate:token');
            }
          }
          return;
        }

        if (this.gamePaused && !this.isGm) return;
        ev.preventDefault();
        this.heldMoveCodes.add(ev.code);

        const step = this.currentGrid.size;
        const dirX =
          (this.heldMoveCodes.has('ArrowRight') || this.heldMoveCodes.has('KeyD') ? 1 : 0) -
          (this.heldMoveCodes.has('ArrowLeft') || this.heldMoveCodes.has('KeyA') ? 1 : 0);
        const dirY =
          (this.heldMoveCodes.has('ArrowDown') || this.heldMoveCodes.has('KeyS') ? 1 : 0) -
          (this.heldMoveCodes.has('ArrowUp') || this.heldMoveCodes.has('KeyW') ? 1 : 0);
        const dx = dirX * step;
        const dy = dirY * step;

        if (dx !== 0 || dy !== 0) {
          void this.stepTokens(selected, dx, dy);
          this.syncAnimationLeases();
          this.scheduler.markDirty();
        }
      }
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.key === 'Alt' && this.altPressed) {
        this.altPressed = false;
        if (this.tokens.isDragging) this.dragRulerHidden = false;
        this.scheduler.markDirty();
      }
      this.heldMoveCodes.delete(ev.code);
    };

    const onWindowBlur = () => {
      this.heldMoveCodes.clear();
      this.clearLongPressPing();
      if (this.altPressed) {
        this.altPressed = false;
        this.scheduler.markDirty();
      }
    };

    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('dblclick', onDblClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    this.detachListeners = [
      () => canvas.removeEventListener('contextmenu', onContextMenu),
      () => canvas.removeEventListener('dblclick', onDblClick),
      () => canvas.removeEventListener('wheel', onWheel),
      () => canvas.removeEventListener('pointerdown', onPointerDown),
      () => canvas.removeEventListener('pointermove', onPointerMove),
      () => canvas.removeEventListener('pointerup', onPointerUp),
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', onWindowBlur),
    ];
  }

  private clearLongPressPing(): void {
    if (this.longPressPingTimer) {
      clearTimeout(this.longPressPingTimer);
      this.longPressPingTimer = null;
    }
    this.longPressStartScreen = null;
    this.longPressWorld = null;
  }

  /** Where the token has been since its turn began: the centres of its places. */
  private passedBy({ width, height, movementHistory }: TokenDocument): PassedWaypoint[] {
    const { size } = this.currentGrid;
    return movementHistory.map(({ x, y, elevation, free }) => ({
      x: x + width * size * 0.5,
      y: y + height * size * 0.5,
      elevation,
      free,
    }));
  }

  /** The way of the token under the pointer, for those who are told it. */
  private measureHoveredMovement(): MeasuredRulerPath | null {
    const token = this.tokens.getHovered();
    if (!token || token.movementHistory.length < 2 || this.tokens.isDragging) return null;
    const speed = this.getTokenSpeed?.(token.id, token.movementAction) || this.tokenSpeed;
    return measurePath(
      [],
      {
        grid: this.currentGrid,
        speed,
        getTerrainCostMultiplier: (pt, elev) => this.regions.getMovementCostMultiplierAt(pt, elev),
      },
      this.passedBy(token),
    );
  }

  private resolveActiveRulerSpeed(): number {
    if (this.tokens.isDragging && this.getTokenSpeed) {
      const selId = this.tokens.getSelectedIds()[0];
      if (selId) {
        const sp = this.getTokenSpeed(selId, this.dragMovementAction);
        if (Number.isFinite(sp) && sp > 0) return sp;
      }
    }
    return this.tokenSpeed;
  }

  /** PF2e edge-to-edge distance between two tokens, in scene units. */
  measureTokenDistance(fromTokenId: string, toTokenId: string): number | null {
    const from = this.tokens.getVisualState(fromTokenId);
    const to = this.tokens.getVisualState(toTokenId);
    return from && to ? computeTokenDistanceUnits(from, to, this.currentGrid) : null;
  }

  private renderFlankingAndDistanceOverlay(
    visibleTokens: readonly TokenVisualState[],
    zoomUiScale: number,
  ): void {
    const flankingLines: FlankingLineSegment[] = [];

    // 1. PF2e Flanking Highlight (Alt held + viewer has targets): from the controlled tokens and the viewer's
    //    own character. The GM owns everything, so only the selection counts there.
    if (this.altPressed) {
      const ownIds = this.characterTokenIds ?? (this.isGm ? null : this.ownerTokenIds);
      const centerOf = (t: TokenVisualState): Point => ({
        x: t.renderX + t.footprint.widthPx * 0.5,
        y: t.renderY + t.footprint.heightPx * 0.5,
      });
      const pairs = findFlankingPairs({
        tokens: visibleTokens,
        grid: this.currentGrid,
        targetIds: this.tokens.getTargetsForUser(this.viewerId),
        isActor: (t) => t.selected || (ownIds?.has(t.id) ?? false),
        reachOf: (t) =>
          this.tokenReachResolver
            ? this.tokenReachResolver(t.id)
            : this.currentGrid.distance * Math.max(1, Math.round(t.document.width)),
      });
      const label = this.getCanvasLabels().flanking;
      for (const pair of pairs) {
        flankingLines.push({ from: centerOf(pair.from), to: centerOf(pair.to), label });
      }
    }

    // 2. PF2e Hover Distance Line (on-demand when hovering another non-secret token)
    let hoverDistance: HoverDistanceRenderInput | null = null;
    const allowDist =
      this.distanceDisplayMode === 'always' ||
      (this.distanceDisplayMode === 'encounters' && this.inCombat);
    if (allowDist && !this.tokens.isDragging && this.lastHoveredTokenId) {
      const hovered = visibleTokens.find((t) => t.id === this.lastHoveredTokenId);
      if (
        hovered &&
        !hovered.selected &&
        (this.isGm ||
          hovered.document.disposition !== 'secret' ||
          this.ownerTokenIds.has(hovered.id))
      ) {
        const selectedIds = this.tokens.getSelectedIds();
        const originId = this.distanceOrigin?.(hovered.id) ?? null;
        const origin = this.distanceOrigin
          ? visibleTokens.find((t) => t.id === originId)
          : ((selectedIds.length === 1
              ? visibleTokens.find((t) => t.id === selectedIds[0])
              : null) ??
            (this.isGm ? undefined : visibleTokens.find((t) => this.ownerTokenIds.has(t.id))));
        if (origin && origin.id !== hovered.id) {
          const distUnits = computeTokenDistanceUnits(origin, hovered, this.currentGrid);
          if (distUnits >= this.currentGrid.distance) {
            hoverDistance = {
              fromToken: origin,
              toToken: hovered,
              grid: this.currentGrid,
              distanceUnits: distUnits,
              lineWidth: this.distanceLineWidth,
              showLine: this.distanceLineWidth > 0,
              showLabel: this.distanceShowLabel,
            };
          }
        }
      }
    }

    this.flankingDistanceRenderer.render({
      flankingLines,
      hoverDistance,
      defaultUnits: this.getCanvasLabels().distanceUnit,
      zoomIndependentScale: zoomUiScale,
    });
  }

  /** Moves tokens with the keyboard: those that no wall stops, all at once, so that it is one step. */
  private async stepTokens(ids: readonly string[], dx: number, dy: number): Promise<void> {
    const ignoresWalls = this.isGm && this.unconstrainedMovement;
    const half = this.currentGrid.size * 0.5;
    const steps = await Promise.all(
      ids.map(async (id) => {
        const doc = this.tokens.getToken(id);
        if (!doc || doc.locked) return null;
        const step = { id, x: doc.x + dx, y: doc.y + dy };
        if (ignoresWalls) return step;
        const from = { x: doc.x + doc.width * half, y: doc.y + doc.height * half };
        const to = { x: from.x + dx, y: from.y + dy };
        const { blocked } = await this.visibility.checkMovement(from, to, doc.elevation);
        return blocked ? null : step;
      }),
    );
    if (this.destroyed) return;
    let moved = false;
    for (const step of steps) {
      if (!step) continue;
      this.tokens.moveToken(step.id, step.x, step.y, {
        animate: true,
        durationMs: 180,
        freeMove: ignoresWalls,
      });
      this.applyRegionTriggersForToken(step.id);
      moved = true;
    }
    if (moved) this.onSceneMutated?.('move:token');
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  /** Where a wall ends the way of a token along the drag ruler, if one does. */
  private readonly wallStop = (
    token: Readonly<TokenDocument>,
    to: Point,
    freeMove: boolean,
  ): DragStop | null =>
    stopAtWall(token, to, {
      bvh: this.localWallBvh,
      grid: this.currentGrid,
      path: this.ruler.isActive ? this.ruler.getWaypoints() : [],
      freeMove,
    });

  /** The same for a token that is still held over the scene; `null` for all others. */
  private wallStopOfDragged(token: Readonly<TokenDocument>): DragStop | null {
    const to = this.tokens.getDragPreview(token.id);
    if (!to || (this.isGm && this.unconstrainedMovement)) return null;
    return this.wallStop(token, to, true);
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
          displaced: true,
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
