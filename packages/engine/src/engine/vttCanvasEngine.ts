import { Application, Graphics, Ticker, type Texture } from 'pixi.js';
import {
  areaFlags,
  carryAttachedRegions,
  copyRegions,
  createDocument,
  hearSoundscape,
  isSoundOn,
  volumeAt,
  OWNERSHIP_LEVELS,
  resizeShape,
  resolveOwnership,
  shapeOfArea,
  shapeBounds,
  shapeOrigin,
  shapeOutline,
  shiftShape,
  turnShape,
  USER_ROLES,
  fitFogCells,
  isTokenPlayerOwned,
  type AmbientLightDocument,
  type AmbientSoundDocument,
  type DrawingDocument,
  type EffectArea,
  type HeardSound,
  type GridType,
  type JournalEntryDocument,
  type NoteDocument,
  type PerformanceProfile,
  type RegionDocument,
  type RegionShape,
  type ShapeBase,
  type ShapeHandle,
  type SceneDocument,
  type SceneLevel,
  type SoundListener,
  type StorageAdapter,
  type TileDocument,
  type TokenAura,
  type TokenDocument,
  type TokenMovementAction,
  type WallDocument,
} from '@delve/shared';
import {
  buildNotePreview,
  drawingTextStyle,
  noteTitle,
  DrawingLayerRenderer,
  NoteLayerRenderer,
  PingLayerRenderer,
  PingSystem,
  SoundLayerRenderer,
  type ActivePing,
  type ClearView,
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
import {
  FogLayerRenderer,
  FogOfWarManager,
  PARTY_FOG,
  type FogBrushMode,
  type SeenAreas,
} from '../fog/index.js';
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
import {
  LevelManager,
  stackAmongTokens,
  type Stacked,
  TileOverlayRenderer,
  type OccludingToken,
} from '../levels/index.js';
import {
  ambientLightLevel,
  collectActiveLightSources,
  evaluatePointIllumination,
  hasAnyAnimatedLight,
  isGlobalLightOn,
  LightingLayerRenderer,
  shinesAt,
  type DarkArea,
  TOKEN_LIGHT_PRESETS,
  type DarkvisionAppearance,
  type GlobalLight,
  type LightHandleKind,
  type ResolvedLightSource,
  type SoundLevels,
} from '../lighting/index.js';
import {
  boundsIntersectsRect,
  clamp,
  normalizeRect,
  parseHexColor,
  type Bounds,
  type Point,
  type Rect,
} from '../math/index.js';
import {
  boxBounds,
  boxPatch,
  objectBox,
  objectInRect,
  objectOrigin,
  onResizeHandle,
  pointInBox,
  resizeBox,
  SelectionOverlayRenderer,
  shiftPatch,
  sortBeyond,
  topmost,
  type PlaceableDoc,
  type PlaceableDocs,
  type PlaceableKind,
  type SelectionFrame,
} from '../objects/index.js';
import { PreferenceManager } from '../preferences/index.js';
import {
  aimStep,
  AREA_OF_SHAPE,
  drawnShape,
  isEffectArea,
  RegionEngine,
  RegionWatch,
  paintRegionArea,
  RegionLayerRenderer,
  RegionPlacement,
  snapArea,
  tokensInRegion,
  wallTest,
  type PathPoint,
  type WallTest,
} from '../regions/index.js';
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
  type RemoteRuler,
  type SharedRuler,
} from '../ruler/index.js';
import { OnDemandRenderScheduler, type RenderDiagnostics } from '../scheduler/index.js';
import {
  buildTilePyramidSpec,
  createProceduralBattlemapTileLoader,
  createSolidColorTileLoader,
  createStorageTileLoader,
  ScenePicture,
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
  computeVisibilityPolygon,
  evaluateTokenDetection,
  hasLineOfSense,
  hasTokenStatus,
  isTokenBlinded,
  piercesDarkness,
  pointInVisibilityPolygon,
  seesPoint,
  sightRangeOf,
  tokenRadius,
  VisibilityWorkerClient,
  type ComputedLightPolygon,
  type DarknessZoneInput,
  type TokenDetectionResult,
  type VisibilityPolygonRequest,
} from '../vision/index.js';
import {
  createWallChain,
  DoorController,
  DoorPictureRenderer,
  dragSharedVertex,
  getWallMidpoint,
  linkedWalls,
  snapWallPoint,
  splitWallSegment,
  WallBvh,
  WallLayerRenderer,
  weldWallVertices,
  type WallPresetType,
  type WallPreviewState,
} from '../walls/index.js';
import { DEFAULT_CANVAS_LABELS, type CanvasLabels } from './canvasLabels.js';

/** What the light falls on (Foundry's primary canvas group): coloration techniques react to it. */
const LIT_LAYERS = ['background', 'ground', 'tokens'] as const satisfies readonly CanvasLayerName[];
/** Leases of animations that change those layers without marking the canvas dirty. */
const LIT_LAYER_LEASES = [
  'video-tokens',
  'video-tiles',
  'turn-marker',
  'sense-pulse',
  'token-tweens',
] as const;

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
  'tokens' | 'tiles' | 'drawings' | 'walls' | 'lighting' | 'sounds' | 'regions' | 'notes';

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

export interface DrawingTextPlace {
  doc: DrawingDocument;
  /** In pixels of the container. */
  center: Point;
  scale: number;
  style: ReturnType<typeof drawingTextStyle>;
}

/** How the next drawings of the person look (the "Configure Drawing" tool). */
export type DrawingStyle = Pick<
  DrawingDocument,
  | 'strokeColor'
  | 'strokeWidth'
  | 'strokeAlpha'
  | 'fillType'
  | 'fillColor'
  | 'fillAlpha'
  | 'fontFamily'
  | 'fontSize'
  | 'textColor'
  | 'textAlpha'
  | 'bezierFactor'
  | 'texture'
>;

/** What new regions get instead of the usual look ("Palette" of Foundry). */
export type RegionStyle = Pick<
  RegionDocument,
  'color' | 'visibility' | 'highlightMode' | 'displayMeasurements' | 'elevation' | 'restriction'
>;

export interface CanvasToolParams {
  /** "Force Snap to Grid Vertices": tiles, drawings, walls and regions keep to the corners of squares. */
  snapToVertices: boolean;
  /** `clone`: like the wall that was made or changed last. */
  wallPreset: WallPresetType | 'clone';
  fogBrushRadiusPx: number;
  drawingStyle: DrawingStyle;
  /** New drawings are "information drawings", above the light and the fog. */
  drawInterface: boolean;
  /** Work with the tiles of the foreground instead of those below ("Foreground Layer Toggle"). */
  tileForeground: boolean;
  regionHole: boolean;
  /** "Measured Template mode": new regions are areas of effects that everybody sees. */
  templateMode: boolean;
  /** Set for the next plain regions; what is not here is as usual. */
  regionStyle: Partial<RegionStyle>;
}

export type CanvasToolMode =
  | 'select'
  | 'target'
  | 'tokenPlace'
  | 'ruler'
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
  | 'regionCircle'
  | 'regionCone'
  | 'regionRing'
  | 'regionLine'
  | 'regionEmanation'
  | 'noteSelect'
  | 'notePlace'
  | 'calibrate'
  | 'fogReveal'
  | 'fogHide';

/** Scene fields besides its embedded lists that `followScene` applies through `updateSceneConfig`. */
const FOLLOWED_CONFIG_FIELDS = [
  'background',
  'foreground',
  'width',
  'height',
  'padding',
  'grid',
  'darkness',
  'globalLight',
  'fogExploration',
  'sharedFog',
  'weather',
  'weatherIntensity',
  'playlistId',
  'levels',
  'foregroundElevation',
  'tokenVision',
] as const satisfies readonly (keyof SceneDocument)[];

/** Fields of the scene that the canvas only keeps: what depends on them asks for them. */
const PLAIN_CONFIG_FIELDS = [
  'foregroundElevation',
  'playlistId',
  'playlistSoundId',
  'journalId',
  'journalPageId',
  'initialView',
  'tokenVision',
  'ownership',
  'navOrder',
  'folder',
] as const satisfies readonly (keyof SceneDocument)[];

const NOTHING_SEEN: SeenAreas = { open: [], lit: [] };

/** The global light as a rule of the game system sets it: on, up to this darkness. */
export interface ManagedGlobalLight {
  darknessMax: number;
}

const FOREGROUND_KEY = 'tile:foreground';
/** The picture over the scene lies on everything else of its elevation. */
const foregroundStack = (scene: SceneDocument | null): Stacked => ({
  id: 'foreground',
  kind: 'tile',
  elevation: scene?.foregroundElevation ?? 0,
  sort: Infinity,
});

/** A circle as an outline of points. */
function circleOutline({ x, y }: Point, radius: number): Float32Array {
  const steps = 64;
  const points = new Float32Array(steps * 2);
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    points[i * 2] = x + Math.cos(angle) * radius;
    points[i * 2 + 1] = y + Math.sin(angle) * radius;
  }
  return points;
}

const EMPTY_SCENE_LISTS = {
  tokens: [],
  walls: [],
  lights: [],
  sounds: [],
  tiles: [],
  drawings: [],
  notes: [],
  regions: [],
} satisfies Partial<SceneDocument>;

/** Neighbouring regions are told apart by their colour. */
const randomRegionColor = (): string => {
  const hue = Math.floor(Math.random() * 360);
  const channel = (shift: number): string => {
    const k = (shift + hue / 30) % 12;
    const value = 0.6 - 0.24 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
};

const createFog = (scene: SceneDocument): FogOfWarManager =>
  new FogOfWarManager({
    sceneId: scene.id,
    sceneWidth: scene.width,
    sceneHeight: scene.height,
  });

const stackOf = ({ id, elevation, sort }: TileDocument | DrawingDocument) => ({
  id,
  elevation,
  sort,
});

/** A drawing through these points of the map. */
function lineDrawing(
  line: readonly Point[],
  type: 'polygon' | 'freehand',
): Partial<DrawingDocument> & Point {
  const xs = line.map((at) => at.x);
  const ys = line.map((at) => at.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return {
    x,
    y,
    shape: {
      type,
      width: Math.max(1, Math.max(...xs) - x),
      height: Math.max(1, Math.max(...ys) - y),
      points: line.flatMap((at) => [at.x - x, at.y - y]),
    },
    // The corners of a polygon are put where they are on purpose
    ...(type === 'polygon' ? { bezierFactor: 0 } : {}),
  };
}

/** The place of a new tile or drawing: in front of the others. */
const topSort = (docs: readonly { sort: number }[]): number =>
  docs.reduce((top, { sort }) => Math.max(top, sort + 1), 0);

/** Screen distance that turns a press on empty canvas into a selection marquee. */
const MARQUEE_DRAG_PX = 5;
/** Screen distance that turns a press on an object into moving it. */
const OBJECT_DRAG_PX = 4;

/** The longest pause between the clicks of a double click. */
const DOUBLE_CLICK_MS = 500;
const PAN_TO_NOTE_MS = 250;
/** In what time the sounds of the scene reach a new volume; under the pointer of the GM sooner. */
const SOUND_FADE_MS = 250;
const SOUND_PREVIEW_FADE_MS = 50;
const HEARING_PAUSE_MS = 100;
const SOUND_FIELD_STEPS = 72;

const sameSoundscape = (a: readonly HeardSound[], b: readonly HeardSound[]): boolean =>
  a.length === b.length &&
  a.every((sound, i) => {
    const other = b[i]!;
    return (
      sound.path === other.path &&
      Math.abs(sound.volume - other.volume) < 0.004 &&
      sound.effect.type === other.effect.type &&
      sound.effect.intensity === other.effect.intensity
    );
  });

/** Radii of a light and a sound that were not drawn with the mouse, in units of the scene. */
const DEFAULT_LIGHT = { bright: 20, dim: 40 };
const DEFAULT_SOUND_RADIUS = 25;

/** Shapes the tools of the regions draw with a drag. */
const REGION_TOOL_SHAPES: Partial<Record<CanvasToolMode, RegionShape['type']>> = {
  regionRect: 'rectangle',
  regionEllipse: 'ellipse',
  regionCircle: 'circle',
  regionCone: 'cone',
  regionRing: 'ring',
  regionLine: 'line',
  regionEmanation: 'emanation',
};

/** What the layers other than Tokens hold. */
const LAYER_KINDS: Partial<Record<SceneLayerId, PlaceableKind>> = {
  tiles: 'tile',
  drawings: 'drawing',
  walls: 'wall',
  lighting: 'light',
  sounds: 'sound',
  regions: 'region',
  notes: 'note',
};

/** Layers whose points keep to the corners of squares while "Force Snap" is on. */
const VERTEX_SNAP_LAYERS: ReadonlySet<SceneLayerId> = new Set([
  'tiles',
  'drawings',
  'walls',
  'regions',
]);
/** Layers whose points go to parts of a square: the larger the square, the finer. */
/** Points on both sides of a door, close to its middle: whoever sees one of them sees the door. */
function besideDoor(door: WallDocument): Point[] {
  const { x, y } = getWallMidpoint(door);
  const dx = door.c[3] - door.c[1];
  const dy = door.c[0] - door.c[2];
  const step = 3 / Math.max(1, Math.abs(dx) + Math.abs(dy));
  return [step, -step].map((t) => ({ x: x + dx * t, y: y + dy * t }));
}

/** Ends of walls closer than this meet in one corner. */
const WALL_CORNER_PX = 3;
const FINE_SNAP_LAYERS: ReadonlySet<SceneLayerId> = new Set(['drawings', 'walls', 'regions']);

interface ObjectDrag {
  ref: SceneObjectRef;
  kind: PlaceableKind;
  startWorld: Point;
  startScreen: Point;
  /** The moved objects as they were. */
  before: Map<string, PlaceableDoc>;
  moved: boolean;
  /** What a click without a drag does with the selection. */
  onClick: 'selectOnly' | 'release' | null;
}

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
  /** What the viewer hears of the scene has changed; the new volumes are to be reached in `fadeMs`. */
  onHearing?: (sounds: readonly HeardSound[], fadeMs: number) => void;
  /** A click with the "New Note" tool: the app asks for a name and places the pin itself. */
  onNotePlace?: (at: Point) => void;
  /** Whether the scene has map pins the viewer may see now. */
  onPinsInView?: (any: boolean) => void;
  onTokenHover?: (tokenId: string | null) => void;
  /** Left button pressed on the canvas (before selection or dragging); `null` = not on a controllable token. */
  onCanvasPress?: (tokenId: string | null) => void;
  /** Plain left click (no modifiers, no drag) on a controllable token with the Select tool. */
  onTokenClick?: (tokenId: string) => void;
  onSelectionChange?: (selectedTokenIds: string[]) => void;
  /** The darkness on the canvas is now this; it comes for every step of a slow change. */
  onDarknessShown?: (level: number) => void;
  onActiveObjectSelect?: (ref: SceneObjectRef | null) => void;
  onObjectDoubleClick?: (ref: SceneObjectRef) => void;
  onObjectDoubleRightClick?: (ref: SceneObjectRef) => void;
  /** The text tool has drawn a frame or was used on a drawing: its text is to be written on the map. */
  onWriteDrawing?: (drawingId: string, isNew: boolean) => void;
  /** A picture of a tile has loaded, or its video has started, stopped or ended. */
  onTilePictureChange?: () => void;
  onObjectContextMenu?: (ev: CanvasContextMenuEvent) => void;
  onSceneMutated?: (reason: string) => void;
  /** The viewer has seen these cells of the fog for the first time. */
  onFogExplored?: (cells: Uint8Array) => void;
  /** The GM has gone over these cells of the fog with the brush. */
  onFogPainted?: (mode: FogBrushMode, cells: Uint8Array) => void;
  /** The ruler of the viewer as the others may see it; `null` when it is put away or hidden from them. */
  onRulerChange?: (ruler: SharedRuler | null) => void;
  /** The pointer has moved over the scene. */
  onPointerMoved?: (world: Point) => void;
  /** Asked before a new region is drawn; whoever says no tells the person why. */
  mayDrawRegion?: () => boolean;
  /** Asked before a player uses a door; whoever says no tells the person why. */
  mayUseDoor?: (wall: WallDocument) => boolean;
  onCameraChange?: () => void;
  onTogglePause?: () => void;
  /** A key or the end of the work with a tool has switched the tool or a toggle. */
  onToolStateChange?: () => void;
  /** The keyboard belongs to something else right now (a dialog over the game). */
  areKeysBlocked?: () => boolean;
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
  private readonly background: ScenePicture;
  /** Hangs over the tokens below it, as a roof that never opens. */
  private readonly foreground: ScenePicture;
  private readonly tileOverlayRenderer: TileOverlayRenderer;
  private readonly auraRenderer: AuraLayerRenderer;
  private readonly tokenRenderer: TokenLayerRenderer;
  private readonly wallRenderer: WallLayerRenderer;
  private readonly doorPictures: DoorPictureRenderer;
  private readonly regionRenderer: RegionLayerRenderer;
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
  private readonly selectionOverlay: SelectionOverlayRenderer;
  private readonly onGridCalibrated?: (result: CalibrationResult) => void;
  private readonly onNoteHover?: (preview: NoteHoverPreview | null) => void;
  private readonly onHearing?: VttCanvasEngineOptions['onHearing'];
  private readonly onNotePlace?: VttCanvasEngineOptions['onNotePlace'];
  private readonly onPinsInView?: VttCanvasEngineOptions['onPinsInView'];
  private readonly onTokenHover?: (tokenId: string | null) => void;
  private readonly onCanvasPress?: (tokenId: string | null) => void;
  private readonly onTokenClick?: (tokenId: string) => void;
  private pressedTokenId: string | null = null;
  private distanceShowLabel = true;
  private distanceOrigin: ((hoveredTokenId: string) => string | null) | null = null;
  private readonly onSelectionChange?: (selectedTokenIds: string[]) => void;
  private readonly onDarknessShown?: (level: number) => void;
  private readonly onActiveObjectSelect?: (ref: SceneObjectRef | null) => void;
  private readonly onObjectDoubleClick?: (ref: SceneObjectRef) => void;
  private onObjectDoubleRightClick?: (ref: SceneObjectRef) => void;
  private readonly onObjectContextMenu?: (ev: CanvasContextMenuEvent) => void;
  private readonly onSceneMutated?: (reason: string) => void;
  private readonly onWriteDrawing?: (drawingId: string, isNew: boolean) => void;
  /** The drawing whose text is being written in a field over the map. */
  private writtenDrawingId: string | null = null;
  /** Volume of the surroundings at this screen, from 0 to 1: videos of tiles sound as loud. */
  private tileVolume = 0;
  /** What each token sees now, as an outline. */
  private tokenSights = new Map<string, Float32Array>();
  private readonly onFogExplored?: VttCanvasEngineOptions['onFogExplored'];
  private readonly onFogPainted?: VttCanvasEngineOptions['onFogPainted'];
  private readonly onRulerChange?: VttCanvasEngineOptions['onRulerChange'];
  private readonly onPointerMoved?: VttCanvasEngineOptions['onPointerMoved'];
  private readonly mayDrawRegion?: VttCanvasEngineOptions['mayDrawRegion'];
  private readonly mayUseDoor?: VttCanvasEngineOptions['mayUseDoor'];
  /** The ruler the others were told of last. */
  private sharedRuler = '';
  /** Pixels of the canvas that panels cover on every side. */
  private viewInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  /** Whether a player may change a map pin; the GM may change all of them. */
  private mayEditNote: (note: NoteDocument) => boolean = () => false;
  private readonly onCameraChange?: () => void;
  private readonly onToolStateChange?: () => void;
  private readonly areKeysBlocked: () => boolean;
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
  private fogManager: FogOfWarManager | null = null;
  private currentScene: SceneDocument | null = null;
  private currentGrid: GridConfig;
  private walls: WallDocument[] = [];
  private localWallBvh = new WallBvh();
  private tiles: TileDocument[] = [];
  private drawings: DrawingDocument[] = [];
  private notes: NoteDocument[] = [];
  private sounds: AmbientSoundDocument[] = [];
  private journalsById = new Map<string, JournalEntryDocument>();
  private ambientLights: AmbientLightDocument[] = [];
  private activeLightSources: ResolvedLightSource[] = [];
  private lightPolygonsById = new Map<string, ComputedLightPolygon>();
  private seenAreas: SeenAreas = NOTHING_SEEN;
  private liveDarkvisionPolygons: Array<{
    elevation: number;
    origin: Point;
    radiusPx: number;
    polygon: Float32Array;
    appearance?: DarkvisionAppearance;
  }> = [];
  private viewerHasLowLight = false;
  private activeDarknessPolygons: Float32Array[] = [];
  /** The darkness as it is shown: on its way to that of the scene, or tried out with the slider. */
  private globalDarkness = 0;
  private readonly darkAreaKeys = new WeakMap<RegionDocument, { walls: number }>();
  /** Which lights shone when the regions changed last. */
  private litConditions = '';
  private darknessFade: { from: number; to: number; elapsedMs: number; durationMs: number } | null =
    null;
  /** What the light of the scene last depended on (`lightConditions`). */
  private lightConditionsKey = '';
  /** A rule of the game system that decides about the global light instead of the scene. */
  private managedGlobalLight: ManagedGlobalLight | null = null;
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
  private showMapNotes = true;
  private gmVisionPreviewActive = false;
  /** The GM sees the scene as if it were lit, whatever the tokens see (PF2e "GM Vision"). */
  private gmVision = false;
  /** Selected objects, the one that was clicked last at the end; of tokens only that one is here. */
  private selection: SceneObjectRef[] = [];
  private toolParams: CanvasToolParams = {
    snapToVertices: false,
    wallPreset: 'normal',
    fogBrushRadiusPx: 180,
    drawingStyle: {
      strokeColor: '#e6e4e0',
      strokeWidth: 8,
      strokeAlpha: 1,
      fillType: 'none',
      fillColor: '#c9b07a',
      fillAlpha: 0.5,
      fontFamily: '',
      fontSize: 48,
      textColor: '#ffffff',
      textAlpha: 1,
      bezierFactor: 1,
      texture: null,
    },
    drawInterface: false,
    tileForeground: false,
    regionHole: false,
    templateMode: false,
    regionStyle: {},
  };
  /** The wall that was made or changed last: the "Clone Walls" tool repeats it. */
  private lastWall: WallDocument | null = null;
  /** The wall that is being drawn; with Ctrl the next one goes on from its end. */
  private wallDraft: WallPreviewState | null = null;
  /** Where the last wall ended: a chain goes on from here. */
  private lastWallPoint: Point | null = null;
  /** The corner of walls in the hand: where it was and the walls that met there. */
  private draggingWallVertex: { from: Point; walls: WallDocument[]; moved: boolean } | null = null;
  private hoveredWallId: string | null = null;
  private hoveredDoorId: string | null = null;
  /** Doors the viewer sees with the tokens they look through; `null` = all of them. */
  private seenDoorIds: ReadonlySet<string> | null = null;
  /** Whether those the viewer looks through see a point; `null`: the viewer sees the whole scene. */
  private seesNow: ((point: Point) => boolean) | null = null;
  private seenNoteIds: ReadonlySet<string> | null = null;
  private pinsInView: boolean | null = null;
  /** The pointer of the GM listens to the scene. */
  private soundPreview = false;
  private heard: readonly HeardSound[] = [];
  private hearingTimer: ReturnType<typeof setTimeout> | null = null;
  /** The outlines of the sounds that walls hold back, for the Sounds layer. */
  private soundFields: ReadonlyMap<string, Float32Array> = new Map();
  private soundFieldsAsked = 0;
  private readSoundLevels: (() => SoundLevels) | null = null;
  private fogBrushRadiusPx = 180;
  private fogBrushCursor: Point | null = null;
  private isPaintingFog = false;
  /** Cells the brush has gone over since the button went down. */
  private paintedFog: Uint8Array | null = null;

  private drawDraftPoints: Point[] = [];
  private drawShapeStart: Point | null = null;
  private drawShapeCurrent: Point | null = null;
  private regionDraftPoints: Point[] = [];
  /** The shape that is being drawn, and the region it will make or join. */
  private regionDraft: {
    type: RegionShape['type'];
    from: Point;
    screen: Point;
    base: ShapeBase | null;
    region: RegionDocument | null;
  } | null = null;
  /** A region that follows the pointer until it is put down. */
  private regionPlacement: RegionPlacement | null = null;
  /** When a region was put down: the second of two quick clicks must not open what lies there. */
  private placedAt = -Infinity;
  /** The handle of a shape in the hand. */
  private regionHandle: {
    before: RegionDocument;
    index: number;
    handle: ShapeHandle;
    startWorld: Point;
    moved: boolean;
  } | null = null;
  /** Where the tokens with attached regions stood when these were last carried along. */
  private carriedFrom = new Map<string, TokenDocument>();
  private readonly regionWatch = new RegionWatch();
  private terrainCost:
    ((tokenId: string | null, distance: number, difficulty: number) => number) | null = null;
  private tileDraftStart: Point | null = null;
  private tileDraftCurrent: Point | null = null;
  private objectDrag: ObjectDrag | null = null;
  private objectResize: {
    kind: 'tile' | 'drawing';
    before: TileDocument | DrawingDocument;
    moved: boolean;
  } | null = null;
  /** The frame the objects of the layer are selected with. */
  private objectMarquee: { start: Point; end: Point; additive: boolean } | null = null;
  private objectClipboard: { kind: PlaceableKind; docs: PlaceableDoc[] } | null = null;
  /** Where the button went down to draw a light, a darkness or a sound. */
  private placingFrom: { kind: 'light' | 'darkness' | 'sound'; at: Point; screen: Point } | null =
    null;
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
    this.onHearing = options.onHearing;
    this.onNotePlace = options.onNotePlace;
    this.onPinsInView = options.onPinsInView;
    this.onTokenHover = options.onTokenHover;
    this.onCanvasPress = options.onCanvasPress;
    this.onTokenClick = options.onTokenClick;
    this.onSelectionChange = options.onSelectionChange;
    this.onDarknessShown = options.onDarknessShown;
    this.onActiveObjectSelect = options.onActiveObjectSelect;
    this.onObjectDoubleClick = options.onObjectDoubleClick;
    this.onObjectDoubleRightClick = options.onObjectDoubleRightClick;
    this.onObjectContextMenu = options.onObjectContextMenu;
    this.onSceneMutated = options.onSceneMutated;
    this.onWriteDrawing = options.onWriteDrawing;
    this.onFogExplored = options.onFogExplored;
    this.onFogPainted = options.onFogPainted;
    this.onRulerChange = options.onRulerChange;
    this.onPointerMoved = options.onPointerMoved;
    this.mayDrawRegion = options.mayDrawRegion;
    this.mayUseDoor = options.mayUseDoor;
    this.onCameraChange = options.onCameraChange;
    this.onTogglePause = options.onTogglePause;
    this.onToolStateChange = options.onToolStateChange;
    this.areKeysBlocked = options.areKeysBlocked ?? (() => false);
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
      style: 'solidLines',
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
    const redraw = (): void => this.scheduler.markDirty();
    this.background = new ScenePicture('delve-background', redraw);
    this.foreground = new ScenePicture('delve-foreground', redraw);
    this.auraRenderer = new AuraLayerRenderer(() => this.scheduler.markDirty());
    this.tokenRenderer = new TokenLayerRenderer(() => this.scheduler.markDirty());
    const ground = this.layers.getLayer('ground');
    const { tokensLayer } = this.tokenRenderer;
    this.tileOverlayRenderer = new TileOverlayRenderer(ground, tokensLayer, () => {
      this.syncAnimationLeases();
      this.scheduler.markDirty();
      options.onTilePictureChange?.();
    });
    this.wallRenderer = new WallLayerRenderer();
    this.doorPictures = new DoorPictureRenderer(() => this.scheduler.markDirty());
    this.regionRenderer = new RegionLayerRenderer();
    this.rulerRenderer = new RulerLayerRenderer();
    this.drawingRenderer = new DrawingLayerRenderer(ground, tokensLayer, () =>
      this.scheduler.markDirty(),
    );
    this.noteRenderer = new NoteLayerRenderer(() => this.scheduler.markDirty());
    this.soundRenderer = new SoundLayerRenderer();
    this.pingRenderer = new PingLayerRenderer();
    this.lightingRenderer = new LightingLayerRenderer();
    this.fogRenderer = new FogLayerRenderer(() => this.scheduler.markDirty());
    this.weatherRenderer = new WeatherLayerRenderer();
    this.vfxRenderer = new VfxLayerRenderer();
    this.floatyTextLayer = new FloatyTextLayer();
    this.flankingDistanceRenderer = new FlankingAndDistanceRenderer();
    this.selectionOverlay = new SelectionOverlayRenderer();
    this.calibrationOverlay = new Graphics();
    this.calibrationOverlay.label = 'delve-grid-calibrator';

    // Strict canonical z-order placement
    this.layers.getLayer('background').addChild(this.background.view);
    this.doorPictures.sunkenView.zIndex = Infinity;
    ground.addChild(this.doorPictures.sunkenView);
    this.layers.getLayer('grid').addChild(this.gridRenderer.view);
    this.layers.getLayer('regions').addChild(this.regionRenderer.view);
    this.layers.getLayer('auras').addChild(this.auraRenderer.graphics);
    tokensLayer.addChild(this.doorPictures.view);
    this.layers.getLayer('tokens').addChild(tokensLayer);
    this.layers.getLayer('walls').addChild(this.wallRenderer.wallsView);
    this.layers.getLayer('lighting').addChild(this.lightingRenderer.view);
    this.layers.getLayer('fog').addChild(this.fogRenderer.view, this.tokenRenderer.sensedLayer);
    this.layers.getLayer('weather').addChild(this.weatherRenderer.view);
    this.layers.getLayer('vfx').addChild(this.vfxRenderer.graphics);
    this.layers
      .getLayer('interface')
      .addChild(
        this.drawingRenderer.interfaceView,
        this.tokenRenderer.tokensInterface,
        this.wallRenderer.doorControlsView,
        this.lightingRenderer.controlsView,
        this.soundRenderer.view,
        this.noteRenderer.view,
        this.rulerRenderer.view,
        this.flankingDistanceRenderer.view,
        this.floatyTextLayer.view,
        this.pingRenderer.view,
        this.drawingRenderer.draftView,
        this.regionRenderer.handlesView,
        this.selectionOverlay.view,
        this.tokenRenderer.interfaceOverlay,
        this.fogRenderer.brushOverlay,
        this.calibrationOverlay,
      );
    this.layers.applyViewerRole(this.isGm);

    this.doors = new DoorController();
    this.levels = new LevelManager([], this.tileOverlayRenderer.covers);
    this.regions = new RegionEngine([], this.isWalledOff);
    this.ruler = new SmartRuler();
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
      this.camera.flyTo({ x, y, scale, durationMs: 420 });
      this.syncAnimationLeases();
      this.scheduler.markDirty();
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
      if (reason === 'setTokens') this.rememberCarriers();
      else if (reason !== 'dragMove' && reason !== 'marquee') this.carryRegions();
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

    this.background.show(spec, loader, this.pictureBudget);
  }

  /** The map and what hangs over it share the memory that the profile gives to them. */
  private get pictureBudget(): number {
    const { tileVramBudgetBytes } = this.preferences.getConfig();
    return this.foreground.isShown ? tileVramBudgetBytes / 2 : tileVramBudgetBytes;
  }

  /** Hangs a picture over the scene, at its `foregroundElevation`; `null` takes it away. */
  setSceneForeground(
    options: { tileLoader: TileLoader<Texture>; tileManifest: TilePyramidManifest } | null,
  ): void {
    if (options) {
      this.foreground.show(options.tileManifest.spec, options.tileLoader, this.pictureBudget);
      this.foreground.setVramBudget(this.pictureBudget);
    } else {
      this.foreground.clear();
    }
    this.background.setVramBudget(this.pictureBudget);
    this.scheduler.markDirty();
  }

  /** With a floor chosen, what hangs above it is out of sight. */
  private get isForegroundInView(): boolean {
    const level = this.levels.getActiveLevel();
    const elevation = this.currentScene?.foregroundElevation ?? 0;
    return this.foreground.isShown && (!level || elevation < level.top);
  }

  /**
   * Loads a VTT Scene document with tile pyramids, levels, regions, walls, lights,
   * drawings, map notes, tokens, and Fog of War.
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
      /** Where the camera begins; without it the whole scene is shown. */
      view?: { x: number; y: number; scale: number };
    } = {},
  ): void {
    this.currentScene = structuredClone(scene);
    this.foreground.clear();
    this.currentGrid = { ...scene.grid };
    this.walls = structuredClone(scene.walls);
    this.localWallBvh.rebuild(this.walls, this.unitPx);
    this.tiles = structuredClone(scene.tiles);
    this.drawings = structuredClone(scene.drawings);
    // Until it is worked out who sees what, a player gets no pins
    this.seesNow = this.isGm ? null : () => false;
    this.takeNotes(structuredClone(scene.notes));
    this.takeSounds(structuredClone(scene.sounds));
    this.journalsById = new Map(options.journalsById ?? []);
    this.ambientLights = structuredClone(scene.lights);
    this.showDarkness(scene.darkness);
    this.fogEnabled = scene.fogExploration;
    this.weatherRenderer.setConfig(scene.weather ?? 'none', scene.weatherIntensity ?? 0.6);
    this.selection = [];
    this.dropDrafts();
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
    this.carriedFrom.clear();

    this.fogManager = createFog(scene);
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
    if (options.view) this.camera.setPosition(options.view.x, options.view.y, options.view.scale);

    void this.visibility.syncWalls(this.walls, this.unitPx).then(() => {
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
    // Thresholds of walls are kept in units of the scene
    if (this.localWallBvh.unitPx !== this.unitPx) this.wallsMoved();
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
    this.dropDrafts();
    this.isDrawingFreehand = false;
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

  /** Forgets everything that is being drawn, moved or resized; a light or a sound in the hand is placed. */
  private dropDrafts(): void {
    this.dropWallDraft();
    this.draggingWallVertex = null;
    this.drawDraftPoints = [];
    this.drawShapeStart = null;
    this.drawShapeCurrent = null;
    this.regionDraftPoints = [];
    this.regionDraft = null;
    this.regionPlacement = null;
    this.regionHandle = null;
    this.tileDraftStart = null;
    this.tileDraftCurrent = null;
    this.objectDrag = null;
    this.objectResize = null;
    this.objectMarquee = null;
    this.draggingLightHandle = null;
    this.draggingSoundRadius = null;
    this.placingFrom = null;
    this.finishPlacing();
  }

  /**
   * A light or a sound is placed when the button goes up, with the radius it was dragged to: one step of
   * the history and one change for the players.
   */
  private finishPlacing(): boolean {
    const light = this.ambientLights.find((l) => l.id === this.placingLightId);
    const kind = light?.config.negative ? 'darkness' : light ? 'light' : 'sound';
    if (!this.placingLightId && !this.placingSoundId) return false;
    this.placingLightId = null;
    this.placingSoundId = null;
    this.onSceneMutated?.(`add:${kind}`);
    return true;
  }

  getToolMode(): CanvasToolMode {
    return this.toolMode;
  }

  setActiveLayer(layer: SceneLayerId): void {
    if (this.activeLayer === layer) return;
    this.activeLayer = layer;
    this.dropDrafts();
    if (this.selectedObject && this.selectedObject.kind !== 'token') this.selectObject(null);
    if (layer !== 'notes' && !this.showMapNotes && this.hoveredNoteId) {
      this.hoveredNoteId = null;
      this.onNoteHover?.(null);
    }
    if (this.isGm) {
      this.fogRenderer.invalidate();
      this.scheduleVisibilityRecompute();
      this.refreshSoundFields();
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

  setGmVision(enabled: boolean): void {
    if (this.gmVision === enabled) return;
    this.gmVision = enabled;
    this.fogRenderer.invalidate();
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  setToolParams(patch: Partial<CanvasToolParams>): CanvasToolParams {
    this.toolParams = { ...this.toolParams, ...patch };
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
      fogExploration: this.fogEnabled,
      levels: this.levels.getLevels(),
      tokens: this.tokens.getAllTokens(),
      walls: structuredClone(this.walls),
      lights: structuredClone(this.ambientLights),
      sounds: structuredClone(this.sounds),
      tiles: structuredClone(this.tiles),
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
    this.resizeFog();
    this.currentGrid = { ...scene.grid };
    this.tiles = structuredClone(scene.tiles);
    this.drawings = structuredClone(scene.drawings);
    this.takeNotes(structuredClone(scene.notes));
    this.takeSounds(structuredClone(scene.sounds));
    this.ambientLights = structuredClone(scene.lights);
    this.showDarkness(scene.darkness);
    this.fogEnabled = scene.fogExploration;
    this.weatherRenderer.setConfig(scene.weather ?? 'none', scene.weatherIntensity ?? 0.6);

    if (this.app) {
      this.app.renderer.background.color = parseHexColor(scene.background.color, 0x1c1c1e);
    }

    const nextDimensions = `${scene.width}x${scene.height}x${scene.padding}`;
    if (nextDimensions !== prevDimensions) {
      this.camera.setSceneDimensions(scene.width, scene.height, scene.padding);
    }

    this.levels.setLevels(scene.levels);
    this.regions.setRegions(scene.regions);
    this.carriedFrom.clear();
    this.fogRenderer.invalidate();
    this.tokens.setGrid(this.currentGrid);
    this.tokens.setTokens(scene.tokens);
    this.gridRenderer.invalidate();
    this.setWalls(scene.walls);

    this.syncAnimationLeases();
    this.scheduler.markDirty();
    this.pruneSelection();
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
        | 'foregroundElevation'
        | 'width'
        | 'height'
        | 'padding'
        | 'grid'
        | 'darkness'
        | 'darknessFadeMs'
        | 'darknessLock'
        | 'syncDarkness'
        | 'globalLight'
        | 'environment'
        | 'fogExploration'
        | 'sharedFog'
        | 'fogOverlay'
        | 'fogColors'
        | 'weather'
        | 'weatherIntensity'
        | 'playlistId'
        | 'playlistSoundId'
        | 'journalId'
        | 'journalPageId'
        | 'initialView'
        | 'tokenVision'
        | 'ownership'
        | 'navOrder'
        | 'folder'
        | 'levels'
        | 'flags'
      >
    >,
  ): SceneDocument | null {
    const { darkness, ...others } = patch;
    // A locked darkness changes only together with its lock
    const isLocked = this.currentScene?.darknessLock && patch.darknessLock !== false;
    this.applySceneConfig(isLocked || darkness === undefined ? others : patch);
    return this.exportSceneDocument();
  }

  private applySceneConfig(patch: Parameters<VttCanvasEngine['updateSceneConfig']>[0]): void {
    if (!this.currentScene) return;
    if (patch.name !== undefined) this.currentScene.name = patch.name;
    if (patch.flags !== undefined) this.currentScene.flags = patch.flags;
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
      this.currentScene.width = Math.max(100, Math.round(patch.width));
      dimsChanged = true;
    }
    if (patch.height !== undefined && patch.height !== this.currentScene.height) {
      this.currentScene.height = Math.max(100, Math.round(patch.height));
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
      this.resizeFog();
      this.gridRenderer.invalidate();
    }
    if (patch.grid !== undefined) {
      this.setGrid(patch.grid);
    }
    if (patch.darkness !== undefined && patch.darkness !== this.currentScene.darkness) {
      this.currentScene.darkness = clamp(patch.darkness, 0, 1);
      this.currentScene.darknessFadeMs = patch.darknessFadeMs ?? 0;
      this.showDarkness(this.currentScene.darkness, this.currentScene.darknessFadeMs);
    }
    if (patch.darknessLock !== undefined) this.currentScene.darknessLock = patch.darknessLock;
    if (patch.syncDarkness !== undefined) this.currentScene.syncDarkness = patch.syncDarkness;
    if (patch.globalLight !== undefined) {
      this.currentScene.globalLight = { ...this.currentScene.globalLight, ...patch.globalLight };
    }
    if (patch.environment !== undefined) {
      this.currentScene.environment = structuredClone(patch.environment);
    }
    if (patch.fogOverlay !== undefined) this.currentScene.fogOverlay = patch.fogOverlay;
    if (patch.fogColors !== undefined) this.currentScene.fogColors = { ...patch.fogColors };
    if (patch.fogExploration !== undefined) {
      this.fogEnabled = patch.fogExploration;
      this.currentScene.fogExploration = patch.fogExploration;
      this.fogRenderer.invalidate();
    }
    if (patch.sharedFog !== undefined) {
      this.currentScene.sharedFog = patch.sharedFog;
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
    for (const key of PLAIN_CONFIG_FIELDS) {
      if (patch[key] !== undefined) Object.assign(this.currentScene, { [key]: patch[key] });
    }
    if (patch.tokenVision !== undefined) this.fogRenderer.invalidate();
    if (patch.levels !== undefined) {
      this.currentScene.levels = structuredClone(patch.levels);
      this.levels.setLevels(patch.levels);
    }
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  /**
   * Shows what somebody else has changed in the scene on the canvas. Unlike `loadScene` it leaves alone the
   * camera, the selection, the explored fog and whatever the person at this screen is in the middle of.
   * Tokens, walls, areas, drawings and pins have their own ways; a new background image is loaded by the app.
   */
  followScene(prev: Readonly<SceneDocument>, next: Readonly<SceneDocument>): void {
    if (this.currentScene?.id !== next.id) return;
    const differs = (field: keyof SceneDocument): boolean =>
      prev[field] !== next[field] && JSON.stringify(prev[field]) !== JSON.stringify(next[field]);

    const config: Record<string, unknown> = {};
    for (const field of FOLLOWED_CONFIG_FIELDS) {
      if (differs(field)) config[field] = structuredClone(next[field]);
    }
    if ('darkness' in config) config['darknessFadeMs'] = next.darknessFadeMs;
    if (Object.keys(config).length > 0) this.applySceneConfig(config);
    if (differs('lights')) this.ambientLights = structuredClone(next.lights);
    if (differs('sounds')) this.takeSounds(structuredClone(next.sounds));
    if (differs('tiles')) this.tiles = structuredClone(next.tiles);
    // The lists of the copy are not read: the canvas has its own
    this.currentScene = structuredClone({ ...next, ...EMPTY_SCENE_LISTS });
    this.pruneSelection();

    this.scheduleVisibilityRecompute();
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  /** Takes over the walls of the scene; doors that stand differently now swing there. */
  setWalls(walls: readonly WallDocument[]): void {
    this.walls = structuredClone([...walls]);
    this.wallsMoved();
  }

  /** Pixels in a unit of the scene. */
  private get unitPx(): number {
    return this.currentGrid.size / Math.max(0.1, this.currentGrid.distance);
  }

  /** Walls stand elsewhere now: collisions, doors and vision follow. */
  private wallsMoved(): void {
    this.localWallBvh.rebuild(this.walls, this.unitPx);
    this.doors.syncWalls(this.walls);
    void this.visibility.syncWalls(this.walls, this.unitPx).then(() => {
      if (!this.destroyed) this.scheduleVisibilityRecompute();
    });
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  /** What is explored stays in place when the scene gets another size. */
  private resizeFog(): void {
    const old = this.fogManager;
    if (!old || !this.currentScene) return;
    const next = createFog(this.currentScene);
    if (next.cols === old.cols && next.rows === old.rows) return;
    for (const viewer of [this.viewerId, PARTY_FOG]) {
      next.setGrid(viewer, fitFogCells(old.getGrid(viewer), old, next));
    }
    this.fogManager = next;
    this.fogRenderer.invalidate();
  }

  // -------------------------------------------------------------------------
  // Phase 17 — Full Object Selection & CRUD for all 8 Scene Object Kinds
  // -------------------------------------------------------------------------
  selectObject(ref: SceneObjectRef | null): void {
    this.setSelection(ref ? [ref] : []);
    if (ref?.kind === 'token') this.tokens.selectToken(ref.id, false);
    else if (ref) this.tokens.clearSelection();
    this.scheduler.markDirty();
  }

  /** Selects several objects at once, from a list beside the canvas. */
  selectObjects(refs: readonly SceneObjectRef[]): void {
    if (refs.some(({ kind }) => kind !== 'token')) this.tokens.clearSelection();
    this.setSelection(refs);
  }

  /** The object the person has clicked last. */
  private get selectedObject(): SceneObjectRef | null {
    return this.selection.at(-1) ?? null;
  }

  getSelectedObject(): SceneObjectRef | null {
    return this.selectedObject ? { ...this.selectedObject } : null;
  }

  /** Every selected object, tokens included. */
  getSelectedObjects(): SceneObjectRef[] {
    const tokens = this.tokens.getSelectedIds();
    return tokens.length > 0
      ? tokens.map((id) => ({ kind: 'token', id }))
      : this.selection.map((ref) => ({ ...ref }));
  }

  private setSelection(refs: readonly SceneObjectRef[]): void {
    const before = this.selectedObject;
    this.selection = refs.map((ref) => ({ ...ref }));
    const now = this.selectedObject;
    if (before?.kind !== now?.kind || before?.id !== now?.id) {
      this.onActiveObjectSelect?.(now ? { ...now } : null);
      this.fogRenderer.invalidate();
      this.scheduleVisibilityRecompute();
    }
    this.scheduler.markDirty();
  }

  /** Lets go of selected objects that are no longer on the scene. */
  private pruneSelection(): void {
    const kept = this.selection.filter(
      ({ kind, id }) =>
        kind === 'token' ||
        (this.placeables(kind) as readonly PlaceableDoc[]).some((doc) => doc.id === id),
    );
    if (kept.length < this.selection.length) this.setSelection(kept);
  }

  /** Selects objects of one kind; with `additive` they join those already selected. */
  private selectPlaceables(kind: PlaceableKind, ids: readonly string[], additive = false): void {
    const kept = additive ? this.selection.filter((ref) => ref.kind === kind) : [];
    const added = ids.filter((id) => !kept.some((ref) => ref.id === id));
    this.tokens.clearSelection();
    this.setSelection([...kept, ...added.map((id) => ({ kind, id }))]);
  }

  private isObjectSelected({ kind, id }: SceneObjectRef): boolean {
    return this.selection.some((ref) => ref.kind === kind && ref.id === id);
  }

  /** Ids of the selected objects of this kind, while their layer is the active one. */
  private selectedIdsOf(kind: PlaceableKind): ReadonlySet<string> {
    if (LAYER_KINDS[this.activeLayer] !== kind) return new Set();
    return new Set(this.selection.filter((ref) => ref.kind === kind).map((ref) => ref.id));
  }

  private placeables<K extends PlaceableKind>(kind: K): readonly PlaceableDocs[K][] {
    const lists: { readonly [P in PlaceableKind]: readonly PlaceableDocs[P][] } = {
      wall: this.walls,
      light: this.ambientLights,
      sound: this.sounds,
      region: this.regions.list(),
      tile: this.tiles,
      note: this.notes,
      drawing: this.drawings,
    };
    return lists[kind];
  }

  /** From this elevation on a tile belongs to the foreground; with a floor chosen, from its ceiling on. */
  get foregroundElevation(): number {
    return this.levels.getActiveLevel()?.top ?? this.currentScene?.foregroundElevation ?? 20;
  }

  /** The tile tools work either with the foreground or with what lies below it. */
  private isOnTileLayer(tile: TileDocument): boolean {
    return tile.elevation >= this.foregroundElevation === this.toolParams.tileForeground;
  }

  /** Where new things stand: on the chosen floor, tiles of the foreground at its ceiling. */
  private get floorElevation(): number {
    return this.levels.getActiveLevel()?.bottom ?? 0;
  }

  /** What the person can select on the active layer. */
  private selectablePlaceables(): { kind: PlaceableKind; docs: PlaceableDoc[] } | null {
    const kind = LAYER_KINDS[this.activeLayer];
    if (!kind) return null;
    const docs = (this.placeables(kind) as readonly PlaceableDoc[]).filter(
      (doc) =>
        this.canEditObject({ kind, id: doc.id }) &&
        (kind !== 'region' || this.isRegionShown(doc as RegionDocument)) &&
        (kind !== 'tile' || this.isOnTileLayer(doc as TileDocument)),
    );
    return { kind, docs };
  }

  /**
   * What a key works with: the selected objects or, on the layers of lights, sounds and pins, the one under
   * the pointer when nothing is selected.
   */
  private keyTargets(): { kind: PlaceableKind; docs: PlaceableDoc[] } | null {
    const kind = LAYER_KINDS[this.activeLayer];
    if (!kind) return null;
    const ids = new Set(this.selectedIdsOf(kind));
    if (ids.size === 0 && (kind === 'light' || kind === 'sound' || kind === 'note')) {
      const hovered = this.hitTestLayer(this.lastPointerWorld, this.activeLayer);
      if (hovered) ids.add(hovered.id);
    }
    const docs = (this.placeables(kind) as readonly PlaceableDoc[]).filter(
      (doc) => ids.has(doc.id) && this.canEditObject({ kind, id: doc.id }),
    );
    return docs.length > 0 ? { kind, docs } : null;
  }

  /** The objects a person moves, turns or deletes with the keys and the mouse: the locked ones stay. */
  private movableTargets(): { kind: PlaceableKind; docs: PlaceableDoc[] } | null {
    const targets = this.keyTargets();
    const docs = targets?.docs.filter((doc) => !('locked' in doc && doc.locked)) ?? [];
    return targets && docs.length > 0 ? { kind: targets.kind, docs } : null;
  }

  private updateObject({ kind, id }: SceneObjectRef, patch: object): void {
    if (kind === 'token') this.updateToken(id, patch);
    else if (kind === 'wall') this.updateWall(id, patch);
    else if (kind === 'light') this.updateLight(id, patch);
    else if (kind === 'sound') this.updateSound(id, patch);
    else if (kind === 'region') this.updateRegion(id, patch);
    else if (kind === 'tile') this.updateTile(id, patch);
    else if (kind === 'note') this.updateNote(id, patch);
    else this.updateDrawing(id, patch);
  }

  /** Changes several objects of one kind at once; walls are handed to the vision worker only once. */
  private updatePlaceables(kind: PlaceableKind, patches: ReadonlyMap<string, object>): void {
    if (kind !== 'wall') {
      for (const [id, patch] of patches) this.updateObject({ kind, id }, patch);
      return;
    }
    this.walls = this.walls.map((wall) => ({ ...wall, ...patches.get(wall.id) }));
    this.wallsMoved();
  }

  private removeObject({ kind, id }: SceneObjectRef): boolean {
    if (kind === 'token') return this.deleteToken(id);
    if (kind === 'wall') return this.deleteWall(id);
    if (kind === 'light') return this.deleteLight(id);
    if (kind === 'sound') return this.deleteSound(id);
    if (kind === 'region') return this.deleteRegion(id);
    if (kind === 'tile') return this.deleteTile(id);
    return kind === 'note' ? this.deleteNote(id) : this.deleteDrawing(id);
  }

  private hitTestLayer(worldPoint: Point, layer: SceneLayerId): SceneObjectRef | null {
    const zoomIndependentScale = this.camera.getZoomIndependentScale();
    const gmView = { isGm: this.isGm, zoomIndependentScale };
    const kind = LAYER_KINDS[layer];
    const found = (doc: { id: string } | null | undefined): SceneObjectRef | null =>
      doc ? { kind: kind ?? 'token', id: doc.id } : null;
    switch (layer) {
      case 'tokens':
        return found(this.tokens.hitTestToken(worldPoint));
      case 'walls':
        if (!this.isGm) return null;
        return found(this.wallRenderer.hitTestWall(this.walls, worldPoint, zoomIndependentScale));
      case 'lighting':
        return found(this.lightingRenderer.hitTestLight(this.ambientLights, worldPoint, gmView));
      case 'sounds':
        return found(this.soundRenderer.hitTestSound(this.sounds, worldPoint, gmView));
      case 'regions':
        // An area of somebody else does not stand in the way of one's own
        return found(
          this.regionRenderer.hitTestRegion(
            this.shownRegions().filter(({ id }) => this.canEditObject({ kind: 'region', id })),
            worldPoint,
          ),
        );
      case 'tiles':
        if (!this.isGm) return null;
        return found(
          topmost(
            this.tiles,
            (tile) => this.isOnTileLayer(tile) && pointInBox(worldPoint, objectBox('tile', tile)!),
          ),
        );
      case 'notes':
        if (this.activeLayer !== 'notes' && !this.showMapNotes) return null;
        return found(this.noteRenderer.hitTestNote(this.shownNotes(), worldPoint));
      case 'drawings':
        return found(
          this.drawingRenderer.hitTestDrawing(this.drawings, worldPoint, {
            isGm: this.isGm,
            viewerId: this.viewerId,
          }),
        );
    }
  }

  /** What the mouse works with at this point: things of the active layer, and the map pins while they show. */
  private hitTestInteractive(worldPoint: Point): SceneObjectRef | null {
    return (
      this.hitTestLayer(worldPoint, this.activeLayer) ??
      (this.activeLayer !== 'notes' ? this.hitTestLayer(worldPoint, 'notes') : null)
    );
  }

  /** The same, and a token under the pointer whatever the layer is. */
  hitTestSceneObject(worldPoint: Point): SceneObjectRef | null {
    return this.hitTestInteractive(worldPoint) ?? this.hitTestLayer(worldPoint, 'tokens');
  }

  /** Removes the selected objects the person may remove; the Delete key leaves the locked ones alone. */
  deleteSelectedObject({ includeLocked = false } = {}): boolean {
    const tokenIds = this.tokens.getSelectedIds();
    if (tokenIds.length > 0 && (this.activeLayer === 'tokens' || !this.selectedObject)) {
      return this.deleteTokens(tokenIds);
    }
    if (this.selectedObject?.kind === 'token') return this.deleteTokens([this.selectedObject.id]);

    // Delete over the handle of a shape takes only this shape
    const onHandle = includeLocked ? null : this.regionHandleAt(this.lastPointerWorld);
    if (onHandle && onHandle.region.shapes.length > 1) {
      const { region, index } = onHandle;
      this.updateRegion(region.id, { shapes: region.shapes.filter((_, i) => i !== index) });
      this.onSceneMutated?.('update:region');
      return true;
    }

    const onOtherLayer = this.selection.filter(
      ({ kind }) => LAYER_KINDS[this.activeLayer] !== kind,
    );
    const refs: SceneObjectRef[] =
      onOtherLayer.length > 0
        ? onOtherLayer
        : ((includeLocked ? this.keyTargets() : this.movableTargets())?.docs.map(({ id }) => ({
            kind: LAYER_KINDS[this.activeLayer]!,
            id,
          })) ?? []);
    const removed = refs.filter((ref) => this.canEditObject(ref) && this.removeObject(ref));
    if (removed.length === 0) return false;
    this.setSelection(
      this.selection.filter(({ kind, id }) => !removed.some((r) => r.kind === kind && r.id === id)),
    );
    this.onSceneMutated?.(`delete:${removed[0]!.kind}`);
    return true;
  }

  private deleteTokens(ids: readonly string[]): boolean {
    if (!this.isGm && !this.canDeleteTokens) return false;
    const removed = ids.filter(
      (id) => (this.isGm || this.tokens.canControlToken(id)) && this.deleteToken(id),
    );
    if (removed.length === 0) return false;
    if (this.selectedObject?.kind === 'token') this.selectObject(null);
    this.onSceneMutated?.('delete:token');
    return true;
  }

  // Several objects at once: the mouse, the keys and the HUD of tiles and drawings

  /** The button went down on an object: a click selects it, a drag moves everything selected with it. */
  private pressObject(
    ref: SceneObjectRef & { kind: PlaceableKind },
    at: { world: Point; screen: Point },
    additive: boolean,
  ): void {
    const wasSelected = this.isObjectSelected(ref);
    if (!wasSelected && !this.canEditObject(ref)) {
      this.selectObject(ref);
      return;
    }
    if (!wasSelected) this.selectPlaceables(ref.kind, [ref.id], additive);
    // Several walls are opened with a double click, so its first click keeps them selected
    const onClick = !wasSelected
      ? null
      : additive
        ? 'release'
        : ref.kind === 'wall'
          ? null
          : 'selectOnly';
    const movable = this.movableTargets()?.docs ?? [];
    this.objectDrag = {
      ref,
      kind: ref.kind,
      startWorld: at.world,
      startScreen: at.screen,
      // A locked object does not move, and nothing moves with it
      before: movable.some((doc) => doc.id === ref.id)
        ? new Map(movable.map((doc) => [doc.id, structuredClone(doc)]))
        : new Map<string, PlaceableDoc>(),
      moved: false,
      onClick,
    };
  }

  private dragObjects(world: Point, screen: Point, free: boolean): void {
    const drag = this.objectDrag;
    const grabbed = drag?.before.get(drag.ref.id);
    if (!drag || !grabbed) return;
    if (!drag.moved) {
      const { startScreen } = drag;
      if (Math.hypot(screen.x - startScreen.x, screen.y - startScreen.y) < OBJECT_DRAG_PX) return;
      drag.moved = true;
    }
    // The grabbed object goes to the grid, the rest keep their places around it
    const origin = objectOrigin(drag.kind, grabbed);
    const pointed = {
      x: origin.x + world.x - drag.startWorld.x,
      y: origin.y + world.y - drag.startWorld.y,
    };
    const target =
      drag.kind === 'region'
        ? this.snapRegion(grabbed as RegionDocument, pointed, free)
        : this.snapToLayer(pointed, free);
    const [dx, dy] = [target.x - origin.x, target.y - origin.y];
    this.updatePlaceables(
      drag.kind,
      new Map([...drag.before].map(([id, doc]) => [id, shiftPatch(drag.kind, doc, dx, dy)])),
    );
  }

  private finishObjectDrag(): void {
    const drag = this.objectDrag;
    this.objectDrag = null;
    if (!drag) return;
    if (drag.moved) this.onSceneMutated?.(`move:${drag.kind}`);
    else if (drag.onClick === 'selectOnly') this.selectPlaceables(drag.kind, [drag.ref.id]);
    else if (drag.onClick === 'release') {
      this.setSelection(this.selection.filter((ref) => ref.id !== drag.ref.id));
    }
  }

  /** The resize handle under the pointer, if there is one. */
  private resizeHandleAt(world: Point): VttCanvasEngine['objectResize'] {
    const kind = LAYER_KINDS[this.activeLayer];
    if (kind !== 'tile' && kind !== 'drawing') return null;
    const scale = this.camera.getZoomIndependentScale();
    const doc = (
      this.movableTargets()?.docs as (TileDocument | DrawingDocument)[] | undefined
    )?.find((item) => onResizeHandle(objectBox(kind, item)!, world, scale));
    return doc ? { kind, before: structuredClone(doc), moved: false } : null;
  }

  private resizeObject(world: Point, free: boolean, keepRatio: boolean): void {
    const resize = this.objectResize;
    if (!resize) return;
    const { kind, before } = resize;
    const box = resizeBox(objectBox(kind, before)!, this.snapToLayer(world, free), keepRatio);
    resize.moved = true;
    this.updateObject({ kind, id: before.id }, boxPatch(kind, before, box));
  }

  private finishObjectMarquee(): void {
    const marquee = this.objectMarquee;
    this.objectMarquee = null;
    const rect = marquee && normalizeRect(marquee.start, marquee.end);
    const layer = this.selectablePlaceables();
    this.scheduler.markDirty();
    if (!rect || !layer) return;
    const { scale } = this.camera.getState();
    if (Math.hypot(rect.width, rect.height) * scale < MARQUEE_DRAG_PX) return;
    const hit = layer.docs.filter((doc) => objectInRect(layer.kind, doc, rect));
    this.selectPlaceables(
      layer.kind,
      hit.map((doc) => doc.id),
      marquee.additive,
    );
  }

  selectAllObjects(): number {
    const layer = this.selectablePlaceables();
    if (!layer) return 0;
    this.selectPlaceables(
      layer.kind,
      layer.docs.map((doc) => doc.id),
    );
    return layer.docs.length;
  }

  copyObjects(): number {
    const targets = this.keyTargets();
    if (!targets) return 0;
    this.objectClipboard = { kind: targets.kind, docs: structuredClone(targets.docs) };
    return targets.docs.length;
  }

  cutObjects(): number {
    const targets = this.movableTargets();
    if (!targets) return 0;
    this.objectClipboard = { kind: targets.kind, docs: structuredClone(targets.docs) };
    this.deleteSelectedObject();
    return targets.docs.length;
  }

  /** Puts copies where the pointer is, in the same places around each other. */
  pasteObjects(options: { hidden?: boolean; free?: boolean } = {}): SceneObjectRef[] {
    const clipboard = this.objectClipboard;
    if (!clipboard || LAYER_KINDS[this.activeLayer] !== clipboard.kind) return [];
    const { kind } = clipboard;
    const docs = clipboard.docs.filter(
      (doc) =>
        this.isGm ||
        kind === 'drawing' ||
        kind === 'region' ||
        (kind === 'note' && this.mayEditNote(doc as NoteDocument)),
    );
    if (docs.length === 0) return [];
    const origins = docs.map((doc) => objectOrigin(kind, doc));
    const left = Math.min(...origins.map(({ x }) => x));
    const top = Math.min(...origins.map(({ y }) => y));
    const target = this.snapToLayer(this.lastPointerWorld, options.free);
    const sources = kind === 'region' ? copyRegions(docs as RegionDocument[]) : docs;
    const copies = sources.map((doc) => ({
      ...structuredClone(doc),
      ...shiftPatch(kind, doc, target.x - left, target.y - top),
      id: undefined,
      ...(options.hidden && 'hidden' in doc ? { hidden: true } : {}),
      ...(kind === 'drawing' ? { author: this.viewerId } : {}),
      ...(kind === 'region'
        ? {
            attachment: { token: null },
            ...(this.isGm ? {} : { behaviors: [], ownership: this.ownedByViewer() }),
          }
        : {}),
      // Into the foreground or out of it, as the tools work now
      ...(kind === 'tile' && !this.isOnTileLayer(doc as TileDocument)
        ? {
            elevation: this.toolParams.tileForeground
              ? this.foregroundElevation
              : this.floorElevation,
          }
        : {}),
    }));
    const ids = copies.map((copy) => this.addPlaceable(kind, copy));
    this.selectPlaceables(kind, ids);
    this.onSceneMutated?.(`paste:${kind}`);
    return ids.map((id) => ({ kind, id }));
  }

  private addPlaceable(kind: PlaceableKind, copy: object): string {
    if (kind === 'wall') {
      const wall = createDocument('Wall', copy as Partial<WallDocument>);
      void this.addWalls([wall]);
      return wall.id;
    }
    const at = copy as { x: number; y: number };
    if (kind === 'light') return this.addLight(at).id;
    if (kind === 'sound') return this.addSound(at).id;
    if (kind === 'region') return this.addRegion(copy).id;
    if (kind === 'tile') return this.addTile(at).id;
    return kind === 'note' ? this.addNote(at).id : this.addDrawing(at).id;
  }

  /** Moves the selected objects a square in this direction. */
  private nudgeObjects(dirX: number, dirY: number): boolean {
    const targets = this.selection.length > 0 ? this.movableTargets() : null;
    if (!targets) return false;
    const { size } = this.currentGrid;
    this.updatePlaceables(
      targets.kind,
      new Map(
        targets.docs.map((doc) => [
          doc.id,
          shiftPatch(targets.kind, doc, dirX * size, dirY * size),
        ]),
      ),
    );
    this.onSceneMutated?.(`move:${targets.kind}`);
    return true;
  }

  /** Turns the selected tiles and drawings, or the light with a beam; `false` when there is nothing to turn. */
  private rotateObjects(next: (rotation: number, kind: PlaceableKind) => number): boolean {
    const targets = this.movableTargets();
    if (!targets) return false;
    const { kind } = targets;
    const turned = targets.docs.filter(
      (doc) =>
        kind === 'tile' ||
        kind === 'drawing' ||
        (kind === 'light' && (doc as AmbientLightDocument).config.angle < 360),
    ) as (TileDocument | DrawingDocument | AmbientLightDocument)[];
    if (kind === 'region') return this.rotateRegions(targets.docs as RegionDocument[], next);
    if (turned.length === 0) return false;
    this.updatePlaceables(
      kind,
      new Map(turned.map((doc) => [doc.id, { rotation: (next(doc.rotation, kind) + 360) % 360 }])),
    );
    this.onSceneMutated?.(`rotate:${kind}`);
    return true;
  }

  /** Turns whole regions about the middle of their first shape. */
  private rotateRegions(
    regions: readonly RegionDocument[],
    next: (rotation: number, kind: PlaceableKind) => number,
  ): boolean {
    const turned = regions.filter(({ shapes }) => shapes.length > 0);
    if (turned.length === 0) return false;
    for (const { id, shapes } of turned) {
      const first = shapes.find((shape) => 'rotation' in shape) ?? shapes[0]!;
      const rotation = 'rotation' in first ? first.rotation : 0;
      const by = next(rotation, 'region') - rotation;
      const center = shapeOrigin(first);
      this.updateRegion(id, { shapes: shapes.map((shape) => turnShape(shape, by, center)) });
    }
    this.onSceneMutated?.('rotate:region');
    return true;
  }

  /** The wheel over the selection, as in Foundry: a coarse step with Shift, a fine one with Ctrl. */
  private rotateObjectsByWheel(direction: number, coarse: boolean): boolean {
    const isHex = this.currentGrid.type !== 'square' && this.currentGrid.type !== 'gridless';
    return this.rotateObjects((rotation, kind) => {
      if (kind === 'region') return rotation + direction * (coarse ? 45 : 5);
      const step = kind === 'light' ? (coarse ? 15 : 3) : !coarse ? 15 : isHex ? 60 : 45;
      return Math.round((rotation + direction * step) / step) * step;
    });
  }

  /** What a button of the HUD changes: the object itself and, if it is selected, the others with it. */
  private hudTargets(ref: SceneObjectRef): SceneObjectRef[] {
    const refs = this.isObjectSelected(ref) ? this.selection : [ref];
    return refs.filter((item) => item.kind === ref.kind && this.canEditObject(item));
  }

  /** Hides or shows, locks or unlocks the object and those selected with it. */
  toggleObjects(ref: SceneObjectRef, field: 'hidden' | 'locked'): boolean {
    if (ref.kind === 'token') return false;
    const doc = (this.placeables(ref.kind) as readonly PlaceableDoc[]).find(
      (item) => item.id === ref.id,
    );
    const targets = this.hudTargets(ref);
    if (!doc || !(field in doc) || targets.length === 0) return false;
    const value = !(doc as unknown as Record<string, unknown>)[field];
    for (const target of targets) this.updateObject(target, { [field]: value });
    this.onSceneMutated?.(`${field}:${ref.kind}`);
    return true;
  }

  /** Brings the tile or drawing, and those selected with it, in front of the others or sends them behind. */
  sortObjects(ref: SceneObjectRef, toFront: boolean): boolean {
    if (ref.kind !== 'tile' && ref.kind !== 'drawing') return false;
    const chosen = new Set(this.hudTargets(ref).map(({ id }) => id));
    if (chosen.size === 0) return false;
    const sorts = sortBeyond(this.placeables(ref.kind), chosen, toFront);
    for (const [id, sort] of sorts) this.updateObject({ kind: ref.kind, id }, { sort });
    this.onSceneMutated?.(`sort:${ref.kind}`);
    return true;
  }

  /** A tile or a drawing as the HUD around it needs it, in pixels of the container. */
  getObjectHud(ref: SceneObjectRef): {
    bounds: Rect;
    elevation: number;
    hidden: boolean;
    locked: boolean;
    /** Whether the video of the tile runs; `null` if it has none. */
    playing: boolean | null;
  } | null {
    if (ref.kind !== 'tile' && ref.kind !== 'drawing') return null;
    const doc = this.placeables(ref.kind).find(({ id }) => id === ref.id);
    if (!doc) return null;
    const { x, y, width, height } = boxBounds(objectBox(ref.kind, doc)!);
    const corner = this.camera.worldToScreen(x, y);
    const opposite = this.camera.worldToScreen(x + width, y + height);
    return {
      bounds: {
        x: corner.x,
        y: corner.y,
        width: opposite.x - corner.x,
        height: opposite.y - corner.y,
      },
      elevation: doc.elevation,
      hidden: doc.hidden,
      locked: doc.locked,
      playing: ref.kind === 'tile' ? this.tileOverlayRenderer.isVideoOn(doc as TileDocument) : null,
    };
  }

  /** The nearest point of the grid a layer keeps to; `free` leaves the point where it is. */
  snapToLayer(point: Point, free = false, layer = this.activeLayer): Point {
    const { type, size, offsetX, offsetY } = this.currentGrid;
    if (free || type === 'gridless') return { ...point };
    const step = this.snapStep(size, layer);
    return {
      x: offsetX + Math.round((point.x - offsetX) / step) * step,
      y: offsetY + Math.round((point.y - offsetY) / step) * step,
    };
  }

  private snapStep(size: number, layer = this.activeLayer): number {
    if (this.toolParams.snapToVertices && VERTEX_SNAP_LAYERS.has(layer)) return size;
    if (!FINE_SNAP_LAYERS.has(layer)) return size / 2;
    return size / (size >= 128 ? 16 : size >= 64 ? 8 : 4);
  }

  private getSelectionFrames(): SelectionFrame[] {
    const kind = LAYER_KINDS[this.activeLayer];
    if (kind !== 'tile' && kind !== 'drawing') return [];
    const selected = this.selectedIdsOf(kind);
    // Alt shows every object of the layer ("Highlight Objects")
    const docs = this.altPressed
      ? (this.selectablePlaceables()?.docs ?? [])
      : this.placeables(kind).filter(({ id }) => selected.has(id));
    return (docs as readonly (TileDocument | DrawingDocument)[]).map((doc) => ({
      box: objectBox(kind, doc)!,
      selected: selected.has(doc.id),
      resizable: selected.has(doc.id) && !doc.locked && this.canEditObject({ kind, id: doc.id }),
    }));
  }

  /** Something on the canvas is being drawn, moved or resized right now. */
  isDrafting(): boolean {
    return Boolean(
      this.objectDrag ||
      this.objectResize ||
      this.objectMarquee ||
      this.wallDraft ||
      this.draggingWallVertex ||
      this.drawDraftPoints.length > 0 ||
      this.regionDraftPoints.length > 0 ||
      this.drawShapeStart ||
      this.regionDraft ||
      this.regionHandle ||
      this.tileDraftStart,
    );
  }

  /** Takes back what the person is in the middle of; `false` when there is nothing. */
  cancelWorkflow(): boolean {
    if (this.cancelPlacement()) return true;
    let cancelled = false;
    if (this.ruler.isActive) {
      this.ruler.clear();
      cancelled = true;
    }
    if (this.tokens.cancelMovement().length > 0) cancelled = true;
    if (this.isMarqueeSelecting || this.isTargetMarqueeSelecting) {
      this.isMarqueeSelecting = false;
      this.isTargetMarqueeSelecting = false;
      this.tokens.cancelMarquee();
      cancelled = true;
    }
    const { objectDrag, objectResize, regionHandle } = this;
    if (regionHandle?.moved) {
      this.updateRegion(regionHandle.before.id, { shapes: regionHandle.before.shapes });
    }
    if (objectDrag?.moved) this.updatePlaceables(objectDrag.kind, objectDrag.before);
    if (objectResize?.moved) {
      this.updateObject(
        { kind: objectResize.kind, id: objectResize.before.id },
        objectResize.before,
      );
    }
    if (this.draggingWallVertex?.moved) this.moveWallVertex(this.draggingWallVertex.from);
    if (this.isDrafting()) {
      this.isDrawingFreehand = false;
      this.dropDrafts();
      cancelled = true;
    }
    if (cancelled) this.scheduler.markDirty();
    return cancelled;
  }

  /** Escape with nothing in the works: lets go of the selected objects, or puts the token tool away. */
  releaseObjects(): boolean {
    if (this.selectedObject && this.selectedObject.kind !== 'token') {
      this.selectObject(null);
      return true;
    }
    if (this.activeLayer === 'tokens' && this.toolMode !== 'select') {
      this.setToolMode('select');
      this.onToolStateChange?.();
      return true;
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
    this.lastWall = updated;
    this.doors.soundOf(prev.ds, updated);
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
    this.wallsMoved();
  }

  splitWallAt(wallId: string, splitPoint: Point): WallDocument[] | null {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1) return null;
    const split = splitWallSegment(this.walls[idx]!, splitPoint);
    if (!split) return null;
    this.walls.splice(idx, 1, split[0], split[1]);
    this.wallsMoved();
    return split.map((w) => structuredClone(w));
  }

  weldAllWalls(tolerance = 6): number {
    const before = this.walls.length;
    this.walls = weldWallVertices(this.walls, tolerance);
    this.wallsMoved();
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
        ...DEFAULT_LIGHT,
        color: null,
        alpha: 0.5,
        angle: 360,
        attenuation: 0.5,
        luminosity: 0.5,
        saturation: 0,
        contrast: 0,
        shadows: 0,
        priority: 0,
        negative: false,
        darknessRank: 0,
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
      this.darknessAt,
      this.isGm,
    );
  }

  // AmbientSounds CRUD
  /**
   * Those who hear for the viewer (`SoundsLayer#getListenerPositions` of Foundry): the selected tokens,
   * else all tokens of a player; for the GM nobody but the pointer, while it listens.
   */
  private listeners(): SoundListener[] {
    const selected = new Set(this.tokens.getSelectedIds());
    if (this.isSoundPreviewed()) {
      const elevation = this.levels.getActiveLevel()?.bottom ?? 0;
      return [{ ...this.lastPointerWorld, elevation }];
    }
    const { size } = this.currentGrid;
    return this.tokens
      .getVisibleTokensSorted()
      .filter(({ id }) =>
        selected.size > 0 ? selected.has(id) : !this.isGm && this.ownerTokenIds.has(id),
      )
      .map(({ renderX, renderY, document: { width, height, elevation } }) => ({
        x: renderX + (width * size) / 2,
        y: renderY + (height * size) / 2,
        elevation,
      }));
  }

  private isSoundPreviewed(): boolean {
    const byTokens = this.activeLayer === 'tokens' && this.tokens.getSelectedIds().length > 0;
    return this.soundPreview && this.isGm && !byTokens;
  }

  /** The GM hears the scene where the pointer is. */
  setSoundPreview(on: boolean): void {
    this.soundPreview = on;
    this.hearAgain();
  }

  /** What the viewer hears of the scene now. */
  getSoundscape(): HeardSound[] {
    if (!this.currentScene || this.sounds.length === 0) return [];
    return hearSoundscape(this.sounds, this.listeners(), {
      pixelsPerDistanceUnit: this.unitPx,
      darkness: this.globalDarkness,
      isBlocked: (sound, listener) => this.isSoundBlocked(sound, listener, sound.elevation),
    });
  }

  /** Listens again soon; while things move, no more often than ten times a second. */
  private hearAgain(): void {
    if (!this.onHearing || this.hearingTimer || this.destroyed) return;
    if (this.sounds.length === 0 && this.heard.length === 0) return;
    this.hearingTimer = setTimeout(() => {
      this.hearingTimer = null;
      const next = this.getSoundscape();
      if (sameSoundscape(next, this.heard)) return;
      this.heard = next;
      this.onHearing?.(next, this.isSoundPreviewed() ? SOUND_PREVIEW_FADE_MS : SOUND_FADE_MS);
    }, HEARING_PAUSE_MS);
  }

  /**
   * Lights that beat with the sound read from here how loud it is; `null` while nothing plays, and they
   * rest without drawing new frames.
   */
  setSoundLevels(read: (() => SoundLevels) | null): void {
    this.readSoundLevels = read;
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  private takeSounds(sounds: AmbientSoundDocument[]): void {
    this.sounds = sounds;
    this.refreshSoundFields();
    this.hearAgain();
    this.scheduler.markDirty();
  }

  /** Works out how far the sounds reach between the walls; only the Sounds layer draws it. */
  private refreshSoundFields(): void {
    if (!this.isGm || this.activeLayer !== 'sounds' || this.destroyed) return;
    const asked = ++this.soundFieldsAsked;
    const requests = this.sounds
      .filter(({ walls, radius }) => walls && radius > 0)
      .map(({ id, x, y, elevation, radius }) => ({
        tokenId: id,
        request: {
          origin: { x, y },
          radius: radius * this.unitPx,
          channel: 'sound' as const,
          elevation,
          arcSteps: SOUND_FIELD_STEPS,
        },
      }));
    void this.visibility.computeVisionBatch(requests).then(({ results }) => {
      if (this.destroyed || asked !== this.soundFieldsAsked) return;
      this.soundFields = new Map(results.map(({ tokenId, result }) => [tokenId, result.points]));
      this.scheduler.markDirty();
    });
  }

  /**
   * How loud (0..1) a sound at this point is that walls do not muffle: for the selected tokens, else for
   * all tokens of the player. The GM hears it anywhere.
   */
  loudnessAt(point: Point, radius: number): number {
    if (this.isGm) return 1;
    const selected = new Set(this.tokens.getSelectedIds());
    const own = this.tokens
      .getAllTokens()
      .filter(({ id }) => this.ownerTokenIds.has(id) || this.observerTokenIds.has(id));
    const controlled = own.filter(({ id }) => selected.has(id));
    const { size } = this.currentGrid;
    const ears = (controlled.length > 0 ? controlled : own).map(({ x, y, width, height }) => ({
      x: x + (width * size) / 2,
      y: y + (height * size) / 2,
    }));
    return volumeAt(point, ears, radius, this.unitPx);
  }

  /** Whether a wall stands between a sound and the one who listens. */
  private isSoundBlocked(from: Point, to: Point, elevation: number): boolean {
    return !hasLineOfSense(this.localWallBvh, from, to, 'sound', elevation);
  }

  getSounds(): AmbientSoundDocument[] {
    return structuredClone(this.sounds);
  }

  addSound(
    partial: Partial<AmbientSoundDocument> & { x: number; y: number },
  ): AmbientSoundDocument {
    const doc = createDocument('AmbientSound', {
      radius: DEFAULT_SOUND_RADIUS,
      ...partial,
    });
    this.takeSounds([...this.sounds, doc]);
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
      effects: patch.effects ? { ...prev.effects, ...patch.effects } : prev.effects,
    };
    this.takeSounds(this.sounds.map((sound, i) => (i === idx ? updated : sound)));
    return structuredClone(updated);
  }

  deleteSound(soundId: string): boolean {
    const idx = this.sounds.findIndex((s) => s.id === soundId);
    if (idx === -1) return false;
    this.takeSounds(this.sounds.filter(({ id }) => id !== soundId));
    return true;
  }

  clearSounds(): void {
    this.takeSounds([]);
  }

  // Regions CRUD
  addRegion(partial: Partial<RegionDocument>): RegionDocument {
    const doc = createDocument('Region', {
      name: partial.name ?? 'Region',
      color: partial.color ?? randomRegionColor(),
      ...partial,
    });
    this.storeRegion(doc.id, doc);
    return structuredClone(doc);
  }

  updateRegion(regionId: string, patch: Partial<RegionDocument>): RegionDocument | null {
    const prev = this.regions.list().find((region) => region.id === regionId);
    if (!prev) return null;
    const updated: RegionDocument = {
      ...prev,
      ...structuredClone(patch),
      id: prev.id,
      elevation: patch.elevation ? { ...prev.elevation, ...patch.elevation } : prev.elevation,
    };
    this.storeRegion(regionId, updated);
    return structuredClone(updated);
  }

  deleteRegion(regionId: string): boolean {
    if (!this.regions.list().some((region) => region.id === regionId)) return false;
    this.storeRegion(regionId, null);
    return true;
  }

  /** Removes the regions the person may remove: the GM any, a player their own. */
  removeRegions(matches: (region: RegionDocument) => boolean = () => true): number {
    const removed = this.regions
      .list()
      .filter((region) => this.canEditObject({ kind: 'region', id: region.id }) && matches(region));
    if (removed.length === 0) return 0;
    for (const { id } of removed) this.storeRegion(id, null);
    this.pruneSelection();
    this.onSceneMutated?.('delete:region');
    return removed.length;
  }

  /** What the Clear tool removes: the unlocked regions of the shown floor that are this person's to remove. */
  clearableRegions(): RegionDocument[] {
    return this.regions
      .list()
      .filter(
        (region) =>
          !region.locked &&
          this.isOnFloor(region) &&
          this.canEditObject({ kind: 'region', id: region.id }),
      );
  }

  /** Takes over the regions of the scene; one that is being dragged here stays in the hand. */
  setRegions(regions: readonly RegionDocument[]): void {
    this.regions.setRegions(this.withHeld('region', this.regions.list(), regions));
    this.settleRegions();
    this.pruneSelection();
  }

  private storeRegion(id: string, region: RegionDocument | null): void {
    this.regions.replaceRegion(id, region);
    this.settleRegions();
  }

  /** What is attached is in its place, and the lights know how dark it is around them. */
  private settleRegions(): void {
    this.rememberCarriers();
    const conditions = this.lightConditions();
    if (conditions !== this.litConditions) {
      this.litConditions = conditions;
      this.scheduleVisibilityRecompute();
    }
    this.scheduler.markDirty();
  }

  private rememberCarriers(): void {
    const ids = new Set(this.regions.list().flatMap(({ attachment }) => attachment.token ?? []));
    this.carriedFrom = new Map(
      [...ids].flatMap((id) => {
        const token = this.tokens.getToken(id);
        return token ? [[id, structuredClone(token)] as const] : [];
      }),
    );
  }

  /**
   * Attached regions follow their tokens on the canvas of the GM; to players they come from the host, which
   * does the same.
   */
  private carryRegions(): void {
    if (!this.isGm || this.carriedFrom.size === 0) return;
    const before = this.carriedFrom;
    this.rememberCarriers();
    const list = this.regions.list();
    const carried = carryAttachedRegions(list, before, this.carriedFrom, this.currentGrid.size);
    if (carried === list) return;
    for (const [i, region] of carried.entries()) {
      if (region !== list[i]) this.regions.replaceRegion(region.id, region);
    }
    this.scheduler.markDirty();
  }

  private readonly darknessAt = (point: Point, elevation: number): number =>
    this.regions.getDarknessAt(point, elevation, this.globalDarkness);

  /** Regions of the shown floor that are lighter or darker than the scene. */
  private darkAreas(): DarkArea[] {
    const light = this.getGlobalLight();
    return this.regions
      .getDarknessAreas(this.globalDarkness)
      .filter(({ region }) => this.isOnFloor(region))
      .map(({ region, darkness }) => {
        const walls = region.restriction.enabled ? this.localWallBvh.version : 0;
        const known = this.darkAreaKeys.get(region);
        const key = known?.walls === walls ? known : { walls };
        this.darkAreaKeys.set(region, key);
        return {
          key,
          darkness,
          globalLight: light && isGlobalLightOn(light, darkness) ? light : null,
          paint: () => paintRegionArea(region, this.reachOfRegion),
        };
      });
  }

  private readonly isWalledOff: WallTest = (from, to, kind) =>
    wallTest(this.localWallBvh, this.levels?.getActiveLevel()?.bottom)(from, to, kind);

  private regionRights({ ownership }: RegionDocument): number {
    const role = this.isGm ? USER_ROLES.GM : USER_ROLES.PLAYER;
    return resolveOwnership(ownership, { id: this.viewerId, role });
  }

  private isOnFloor({ elevation: { bottom, top } }: RegionDocument): boolean {
    const floor = this.levels.getActiveLevel()?.bottom;
    return (
      floor === undefined || ((bottom === null || floor >= bottom) && (top === null || floor < top))
    );
  }

  /** `CONST.REGION_VISIBILITY` for this person, on the shown floor. */
  private isRegionShown(region: RegionDocument): boolean {
    if (!this.isOnFloor(region)) return false;
    if (region.visibility === 'always') return true;
    if (region.visibility === 'gm') return this.isGm;
    if (this.regionRights(region) < OWNERSHIP_LEVELS.OBSERVER) return false;
    if (region.visibility === 'observer') return true;
    return this.activeLayer === 'regions' && (region.visibility === 'layer' || !region.locked);
  }

  private shownRegions(): RegionDocument[] {
    return this.regions.list().filter((region) => this.isRegionShown(region));
  }

  /** What walls leave of the shapes of a region, as polygons around their origins. */
  private readonly reachOfRegion = (region: RegionDocument): Float32Array[] =>
    region.shapes
      .filter((shape) => !shape.hole)
      .map((shape) => {
        const origin = shapeOrigin(shape);
        const far = shapeOutline(shape).map(({ x, y }) => Math.hypot(x - origin.x, y - origin.y));
        return computeVisibilityPolygon(this.localWallBvh, {
          origin,
          radius: Math.max(...far) + 2,
          channel: region.restriction.type,
          elevation: this.levels.getActiveLevel()?.bottom ?? 0,
        }).points;
      });

  /** A new region of this shape, as the tools make it: an area of an effect or a plain region of the GM. */
  private regionOf(shape: RegionShape): RegionDocument {
    const labels = this.getCanvasLabels();
    const number = this.regions.list().length + 1;
    const level = this.levels.getActiveLevel();
    if (!this.toolParams.templateMode) {
      return createDocument('Region', {
        name: `${labels.newRegion} ${number}`,
        color: randomRegionColor(),
        elevation: { bottom: level?.bottom ?? null, top: null },
        ...structuredClone(this.toolParams.regionStyle),
        shapes: [shape],
        ownership: this.ownedByViewer(),
      });
    }
    return createDocument('Region', {
      ...this.areaLook(),
      name: `${labels.newArea} ${number}`,
      shapes: [shape],
      restriction: { enabled: true, type: 'move', priority: 0 },
      flags: areaFlags({ shape: AREA_OF_SHAPE[shape.type] }),
    });
  }

  private ownedByViewer(): RegionDocument['ownership'] {
    return {
      default: OWNERSHIP_LEVELS.NONE,
      users: this.isGm ? {} : { [this.viewerId]: OWNERSHIP_LEVELS.OWNER },
    };
  }

  /** Areas have the colour of the one who places them; everybody sees them and the squares they cover. */
  private areaLook(): Partial<RegionDocument> {
    const level = this.levels.getActiveLevel();
    return {
      color: this.viewerColor,
      visibility: 'always',
      highlightMode: 'coverage',
      displayMeasurements: true,
      elevation: { bottom: level?.bottom ?? null, top: level?.top ?? null },
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [this.viewerId]: OWNERSHIP_LEVELS.OWNER },
      },
    };
  }

  /**
   * The person puts the area of an effect on the scene with the mouse (`placeRegionFromItem` of PF2e); an
   * emanation has the size of the token it goes around.
   */
  placeArea(
    area: EffectArea,
    {
      name,
      messageId,
      tokenId,
    }: { name?: string; messageId?: string; tokenId?: string | null } = {},
  ): void {
    this.dropDrafts();
    const token = tokenId ? this.tokens.getToken(tokenId) : null;
    const { size } = this.currentGrid;
    const at = token
      ? { x: token.x + (token.width * size) / 2, y: token.y + (token.height * size) / 2 }
      : this.lastPointerWorld;
    const base = token && {
      x: token.x,
      y: token.y,
      width: token.width * size,
      height: token.height * size,
    };
    this.regionPlacement = new RegionPlacement(
      createDocument('Region', {
        ...this.areaLook(),
        name: name ?? this.getCanvasLabels().newArea,
        shapes: [shapeOfArea(area, this.currentGrid, at, base ?? undefined)],
        flags: areaFlags({ shape: area.shape, messageId }),
      }),
    );
    this.scheduler.markDirty();
  }

  get isPlacingRegion(): boolean {
    return this.regionPlacement !== null;
  }

  private cancelPlacement(): boolean {
    if (!this.regionPlacement) return false;
    this.regionPlacement = null;
    this.scheduler.markDirty();
    return true;
  }

  /** Where a drawn shape starts: measured areas keep to their own points, plain shapes to the layer. */
  private originOf(
    type: RegionShape['type'],
    world: Point,
    base: ShapeBase | null,
    free: boolean,
  ): Point {
    if (base) return { x: base.x + base.width / 2, y: base.y + base.height / 2 };
    const { type: grid, size, offsetX, offsetY } = this.currentGrid;
    if (free || grid === 'gridless') return { ...world };
    if (type === 'emanation') {
      const middle = (value: number, offset: number): number =>
        offset + (Math.floor((value - offset) / size) + 0.5) * size;
      return { x: middle(world.x, offsetX), y: middle(world.y, offsetY) };
    }
    if (!this.toolParams.templateMode) return this.snapToLayer(world);
    const probe = drawnShape(type, world, world, {
      grid: this.currentGrid,
      hole: false,
      base,
      free: true,
      even: false,
      aimed: true,
    });
    return probe ? snapArea(world, probe, this.currentGrid) : world;
  }

  /** The region of the shape that is being drawn, live under the pointer. */
  private drawRegion(world: Point, keys: { free: boolean; even: boolean }): void {
    const draft = this.regionDraft;
    if (!draft) return;
    const { type, from, base } = draft;
    const cornered = type === 'rectangle' || type === 'ellipse';
    const shape = drawnShape(type, from, cornered ? this.snapToLayer(world, keys.free) : world, {
      grid: this.currentGrid,
      hole: this.toolParams.regionHole && !this.toolParams.templateMode,
      base,
      aimed: this.toolParams.templateMode,
      ...keys,
    });
    if (!shape) return;
    draft.region = draft.region ? { ...draft.region, shapes: [shape] } : this.regionOf(shape);
    this.scheduler.markDirty();
  }

  /** A drawn shape joins the region that is selected; an area of an effect is always a region of its own. */
  private keepRegion(region: RegionDocument): void {
    const [selected] = this.selection;
    const joined =
      !this.toolParams.templateMode && this.selection.length === 1 && selected?.kind === 'region'
        ? this.regions.list().find(({ id }) => id === selected.id)
        : undefined;
    if (joined && this.canEditObject({ kind: 'region', id: joined.id })) {
      this.updateRegion(joined.id, { shapes: [...joined.shapes, ...region.shapes] });
      this.onSceneMutated?.('update:region');
      return;
    }
    this.storeRegion(region.id, region);
    if (this.activeLayer === 'regions') this.selectObject({ kind: 'region', id: region.id });
    this.onSceneMutated?.('add:region');
  }

  /** The only selected region, if its shapes may be changed with their handles. */
  private editedRegion(): RegionDocument | null {
    const [ref] = this.selection;
    if (this.activeLayer !== 'regions' || this.toolMode !== 'regionSelect') return null;
    if (this.selection.length !== 1 || ref?.kind !== 'region' || !this.canEditObject(ref))
      return null;
    const region = this.regions.list().find(({ id }) => id === ref.id);
    return region && !region.locked ? region : null;
  }

  private regionHandleAt(
    world: Point,
  ): { region: RegionDocument; index: number; handle: ShapeHandle } | null {
    const region = this.editedRegion();
    const scale = this.camera.getZoomIndependentScale();
    const hit = region && this.regionRenderer.hitTestHandle(region, world, scale);
    return hit ? { region, ...hit } : null;
  }

  private dragRegionHandle(world: Point, free: boolean, freeTurn: boolean): void {
    const held = this.regionHandle;
    const shape = held?.before.shapes[held.index];
    if (!held || !shape) return;
    const { before, index, handle, startWorld } = held;
    held.moved = true;
    const moved = { x: handle.x + world.x - startWorld.x, y: handle.y + world.y - startWorld.y };
    const area = before.highlightMode === 'coverage';
    const { size } = this.currentGrid;
    let next: RegionShape;
    if (handle.kind === 'move') {
      const target = this.snapRegion({ ...before, shapes: [shape] }, moved, free);
      next = shiftShape(shape, target.x - handle.x, target.y - handle.y);
    } else if (handle.kind === 'resize') {
      next = resizeShape(shape, moved, free ? 1 : area ? size : this.snapStep(size));
    } else {
      const origin = shapeOrigin(shape);
      const angle = (Math.atan2(moved.y - origin.y, moved.x - origin.x) * 180) / Math.PI;
      // The handle of a rectangle or an ellipse stands on its top
      const pointed = shape.type === 'cone' || shape.type === 'line' ? angle : angle + 90;
      const step = freeTurn ? 1 : aimStep(shape);
      const rotation = 'rotation' in shape ? shape.rotation : 0;
      next = turnShape(shape, Math.round(pointed / step) * step - rotation);
    }
    this.updateRegion(before.id, {
      shapes: before.shapes.map((item, i) => (i === index ? next : item)),
    });
  }

  /** Areas keep to the points their rules allow, plain regions to the grid of their layer. */
  private snapRegion(region: RegionDocument, point: Point, free: boolean): Point {
    const [shape] = region.shapes;
    if (free) return { ...point };
    return shape && (isEffectArea(region) || region.highlightMode === 'coverage')
      ? snapArea(point, shape, this.currentGrid)
      : this.snapToLayer(point);
  }

  /** What a step in difficult terrain costs a token, by the rules of the game system. */
  setTerrainCostResolver(
    resolve: ((tokenId: string | null, distance: number, difficulty: number) => number) | null,
  ): void {
    this.terrainCost = resolve;
    this.scheduler.markDirty();
  }

  private terrainOptions(tokenId: string | null, action: TokenMovementAction) {
    const { terrainCost } = this;
    return {
      getTerrainCostMultiplier: (point: Point, elevation: number) =>
        this.regions.getMovementDifficultyAt(point, elevation, action),
      ...(terrainCost
        ? {
            terrainCost: (distance: number, difficulty: number) =>
              terrainCost(tokenId, distance, difficulty),
          }
        : {}),
    };
  }

  // Tiles CRUD
  getTiles(): TileDocument[] {
    return structuredClone(this.tiles);
  }

  addTile(partial: Partial<TileDocument> & { x: number; y: number }): TileDocument {
    const { tileForeground } = this.toolParams;
    const doc = createDocument('Tile', {
      width: this.currentGrid.size * 2,
      height: this.currentGrid.size * 2,
      elevation: tileForeground ? this.foregroundElevation : this.floorElevation,
      sort: topSort(this.tiles),
      occlusion: { mode: tileForeground ? 'fade' : 'none', alpha: 0 },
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
      restrictions: { ...prev.restrictions, ...patch.restrictions },
      video: { ...prev.video, ...patch.video },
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

  /** Takes over the pins of the scene; one that is being dragged here stays in the hand. */
  setNotes(notes: readonly NoteDocument[]): void {
    this.takeNotes(this.withHeld('note', this.notes, notes));
  }

  private takeNotes(notes: NoteDocument[]): void {
    this.notes = notes;
    this.lookAtNotes();
    this.scheduler.markDirty();
  }

  /** Which pins are in sight (`Note#isVisible` of Foundry); those open to everybody always are. */
  private lookAtNotes(): void {
    const sees = this.seesNow;
    const inSight = ({ x, y, iconSize, global }: NoteDocument): boolean => {
      const near = [0, -iconSize / 4, iconSize / 4];
      return (
        global || !sees || near.some((dx) => near.some((dy) => sees({ x: x + dx, y: y + dy })))
      );
    };
    this.seenNoteIds = sees && new Set(this.notes.filter(inSight).map(({ id }) => id));
    const any = this.pinsForViewer().length > 0;
    if (any === this.pinsInView) return;
    this.pinsInView = any;
    this.onPinsInView?.(any);
  }

  private pinsForViewer(): NoteDocument[] {
    return this.notes.filter(
      ({ id, hidden }) => (this.isGm || !hidden) && (this.seenNoteIds?.has(id) ?? true),
    );
  }

  /** The pins on the canvas now. */
  private shownNotes(): NoteDocument[] {
    return this.activeLayer === 'notes' || this.showMapNotes ? this.pinsForViewer() : [];
  }

  /**
   * Brings a pin to the middle and points at it (`NotesLayer#panToNote` of Foundry); returns whether it is
   * in sight.
   */
  panToNote(noteId: string): boolean {
    const note = this.notes.find(({ id }) => id === noteId);
    if (!note) return false;
    this.camera.flyTo({ x: note.x, y: note.y, scale: 1.5, durationMs: PAN_TO_NOTE_MS });
    const inSight = this.pinsForViewer().includes(note);
    if (inSight) this.hoveredNoteId = note.id;
    this.scheduler.markDirty();
    return inSight;
  }

  /** Brings a token to the middle and shows its floor: it went on elsewhere. */
  panToToken(tokenId: string): void {
    const token = this.tokens.getToken(tokenId);
    if (!token) return;
    this.showFloorAt(token.elevation);
    const { size } = this.currentGrid;
    this.camera.flyTo({
      x: token.x + (token.width * size) / 2,
      y: token.y + (token.height * size) / 2,
      durationMs: PAN_TO_NOTE_MS,
    });
    this.scheduler.markDirty();
  }

  /** Brings a region to the middle and shows its floor. */
  panToRegion(regionId: string): void {
    const region = this.regions.list().find(({ id }) => id === regionId);
    const boxes = region?.shapes.map((shape) => shapeBounds(shape)) ?? [];
    if (!region || boxes.length === 0) return;
    if (region.elevation.bottom !== null) this.showFloorAt(region.elevation.bottom);
    const left = Math.min(...boxes.map(({ x }) => x));
    const top = Math.min(...boxes.map(({ y }) => y));
    const right = Math.max(...boxes.map(({ x, width }) => x + width));
    const bottom = Math.max(...boxes.map(({ y, height }) => y + height));
    this.camera.flyTo({
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      durationMs: PAN_TO_NOTE_MS,
    });
    this.scheduler.markDirty();
  }

  /** The floor at this height; nothing changes where the scene has none. */
  showFloorAt(elevation: number): void {
    const level = this.levels.getLevelForElevation(elevation);
    if (level && level.id !== this.levels.getActiveLevel()?.id) this.setActiveLevel(level.id);
  }

  /** Regions a token stands in. */
  regionsOfToken(tokenId: string): RegionDocument[] {
    const token = this.tokens.getToken(tokenId);
    const regions = [...this.regions.list()];
    if (!token || regions.length === 0) return [];
    return this.regionWatch.regionsOf(
      { grid: this.currentGrid, walls: this.walls, regions },
      token,
    );
  }

  /** The incoming list with the local version of the object the person is dragging right now. */
  private withHeld<T extends { id: string }>(
    kind: SceneObjectRef['kind'],
    current: readonly T[],
    incoming: readonly T[],
  ): T[] {
    const inHand = (id: string): T | undefined =>
      (this.objectDrag?.kind === kind && this.objectDrag.before.has(id)) ||
      (this.objectResize?.kind === kind && this.objectResize.before.id === id)
        ? current.find((doc) => doc.id === id)
        : undefined;
    const next = structuredClone([...incoming]).map((doc) => inHand(doc.id) ?? doc);
    const isGone = (id: string): boolean => !next.some((doc) => doc.id === id);
    if (this.selection.some((ref) => ref.kind === kind && isGone(ref.id))) {
      if (this.objectDrag && isGone(this.objectDrag.ref.id)) this.objectDrag = null;
      if (this.objectResize && isGone(this.objectResize.before.id)) this.objectResize = null;
      this.setSelection(this.selection.filter((ref) => ref.kind !== kind || !isGone(ref.id)));
    }
    return next;
  }

  setNoteRights(mayEdit: (note: NoteDocument) => boolean): void {
    this.mayEditNote = mayEdit;
  }

  /** Whether the viewer may change or remove this object. */
  canEditObject({ kind, id }: SceneObjectRef): boolean {
    if (kind === 'drawing') return this.canEditDrawing(id);
    if (kind === 'region') {
      const region = this.regions.list().find((item) => item.id === id);
      return region !== undefined && this.regionRights(region) >= OWNERSHIP_LEVELS.OWNER;
    }
    return kind === 'note' ? this.canEditNote(id) : this.isGm;
  }

  private canEditNote(noteId: string): boolean {
    const note = this.notes.find((n) => n.id === noteId);
    return note !== undefined && (this.isGm || this.mayEditNote(note));
  }

  addNote(partial: Partial<NoteDocument> & { x: number; y: number }): NoteDocument {
    const doc = createDocument('Note', {
      ...partial,
    });
    this.takeNotes([...this.notes, doc]);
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
    this.takeNotes(this.notes.map((note, i) => (i === idx ? updated : note)));
    return structuredClone(updated);
  }

  deleteNote(noteId: string): boolean {
    const idx = this.notes.findIndex((n) => n.id === noteId);
    if (idx === -1) return false;
    this.takeNotes(this.notes.filter(({ id }) => id !== noteId));
    return true;
  }

  clearNotes(): void {
    this.takeNotes([]);
  }

  // Drawings CRUD
  getDrawings(): DrawingDocument[] {
    return structuredClone(this.drawings);
  }

  /** Takes over the drawings of the scene; one that is being dragged here stays in the hand. */
  setDrawings(drawings: readonly DrawingDocument[]): void {
    this.drawings = this.withHeld('drawing', this.drawings, drawings);
    this.scheduler.markDirty();
  }

  /** The GM may change any drawing, a player only their own. */
  private canEditDrawing(drawingId: string): boolean {
    if (this.isGm) return true;
    return this.drawings.find((d) => d.id === drawingId)?.author === this.viewerId;
  }

  addDrawing(partial: Partial<DrawingDocument> & { x: number; y: number }): DrawingDocument {
    const doc = createDocument('Drawing', {
      author: this.viewerId,
      ...this.toolParams.drawingStyle,
      elevation: this.floorElevation,
      sort: topSort(this.drawings),
      interface: this.toolParams.drawInterface,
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

  /** Its text is written in a field over the map, so the canvas leaves it out. */
  setWrittenDrawing(drawingId: string | null): void {
    this.writtenDrawingId = drawingId;
    this.scheduler.markDirty();
  }

  /** Where the text of a drawing stands on the screen, and its look. */
  getDrawingText(drawingId: string): DrawingTextPlace | null {
    const doc = this.drawings.find(({ id }) => id === drawingId);
    if (!doc) return null;
    const { width, height } = doc.shape;
    return {
      doc: structuredClone(doc),
      center: this.camera.worldToScreen(doc.x + width / 2, doc.y + height / 2),
      scale: this.camera.getState().scale,
      style: drawingTextStyle(doc),
    };
  }

  setTileVolume(volume: number): void {
    if (volume === this.tileVolume) return;
    this.tileVolume = volume;
    this.scheduler.markDirty();
  }

  clearDrawings(): void {
    this.drawings = [];
    this.scheduler.markDirty();
  }

  setCalibrationMode(enabled: boolean): void {
    this.setToolMode(enabled ? 'calibrate' : 'select');
  }

  setWallPreset(preset: CanvasToolParams['wallPreset']): void {
    this.toolParams.wallPreset = preset;
  }

  /** A wall between two points, of the kind the tool draws. */
  private drawWall(from: Point, to: Point): WallDocument[] {
    const { wallPreset } = this.toolParams;
    const level = this.levels.getActiveLevel();
    const height = level ? { elevation: { bottom: level.bottom, top: level.top } } : {};
    if (wallPreset !== 'clone') {
      const gridDistance = this.currentGrid.distance;
      return createWallChain([from, to], wallPreset, { overrides: height, gridDistance });
    }
    const like: Partial<WallDocument> = this.lastWall ? structuredClone(this.lastWall) : {};
    delete like.id;
    delete like.c;
    return createWallChain([from, to], 'normal', { overrides: { ...like, ...height } });
  }

  /** Where the end of a wall lands: on the corner of another wall close by, else on the grid. */
  private wallPointAt(world: Point, free: boolean): { point: Point; welded: boolean } {
    const { point, weldedToExisting } = snapWallPoint(world, this.walls, {
      vertexSnapRadiusPx: 16 * this.camera.getZoomIndependentScale(),
      snapToGrid: !free,
      grid: this.currentGrid,
      gridStep: this.snapStep(this.currentGrid.size),
    });
    return { point, welded: weldedToExisting };
  }

  private takeWallVertex(from: Point): void {
    const meets = ({ c: [x1, y1, x2, y2] }: WallDocument): boolean =>
      Math.min(Math.hypot(x1 - from.x, y1 - from.y), Math.hypot(x2 - from.x, y2 - from.y)) <=
      WALL_CORNER_PX;
    const walls = structuredClone(this.walls.filter(meets));
    this.draggingWallVertex = { from, walls, moved: false };
  }

  /** The walls that met at the corner follow it; those it passes on its way stay where they are. */
  private moveWallVertex(to: Point): void {
    if (!this.draggingWallVertex) return;
    const { from, walls } = this.draggingWallVertex;
    const ends = new Map(
      dragSharedVertex(walls, from, to, WALL_CORNER_PX).walls.map(({ id, c }) => [id, c]),
    );
    this.walls = this.walls.map((wall) => ({ ...wall, c: ends.get(wall.id) ?? wall.c }));
    this.draggingWallVertex.moved = true;
    this.wallsMoved();
  }

  /** Begins a wall; a chain (Ctrl) goes on from the wall under the pointer or from the last one. */
  private beginWall(world: Point, free: boolean, chain: boolean): void {
    const { point: to, welded } = this.wallPointAt(world, free);
    const scale = this.camera.getZoomIndependentScale();
    const touched = chain ? this.wallRenderer.hitTestWall(this.walls, world, scale) : null;
    const nearest = touched && this.nearestEnd(touched, world);
    const from = nearest ?? (chain ? this.lastWallPoint : null) ?? to;
    this.wallDraft = { from, to, welded };
  }

  private nearestEnd({ c: [x1, y1, x2, y2] }: WallDocument, { x, y }: Point): Point {
    return Math.hypot(x - x1, y - y1) <= Math.hypot(x - x2, y - y2)
      ? { x: x1, y: y1 }
      : { x: x2, y: y2 };
  }

  /** The button is let go: the wall stands. With Ctrl the next one begins at its end. */
  private finishWall(chain: boolean): void {
    if (!this.wallDraft) return;
    const { from, to } = this.wallDraft;
    const drawn = this.drawWall(from, to);
    if (drawn[0]) {
      this.lastWallPoint = to;
      void this.addWalls(drawn).then(() => {
        this.selectObject({ kind: 'wall', id: drawn[0]!.id });
        this.onSceneMutated?.('add:wall');
      });
    }
    this.wallDraft = chain ? { from: to, to, welded: true } : null;
    this.scheduler.markDirty();
  }

  private moveWallEnd(world: Point, free: boolean): void {
    const { point: to, welded } = this.wallPointAt(world, free);
    if (this.wallDraft) this.wallDraft = { ...this.wallDraft, to, welded };
  }

  private dropWallDraft(): void {
    this.wallDraft = null;
    this.lastWallPoint = null;
  }

  setActiveLevel(levelId: string | null): SceneLevel | null {
    const lvl = this.levels.setActiveLevel(levelId);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
    return lvl;
  }

  setUsePathfinding(enabled: boolean): void {
    this.usePathfinding = enabled;
    this.scheduler.markDirty();
  }

  setTokenSpeed(speed: number): void {
    this.tokenSpeed = Math.max(5, speed);
    this.scheduler.markDirty();
  }

  /** Targets every token on the squares of the shown areas. */
  targetTokensInAreas(): string[] {
    const tokens = this.tokens
      .getVisibleTokensSorted()
      .map((state) => state.document)
      .filter((token) => this.isGm || !token.hidden);
    const hit = new Set(
      this.shownRegions()
        .filter((region) => region.highlightMode === 'coverage')
        .flatMap((region) => tokensInRegion(region, tokens, this.currentGrid, this.isWalledOff))
        .map(({ id }) => id),
    );
    this.tokens.clearTargets(this.viewerId);
    for (const id of hit) this.tokens.toggleTarget(id, this.viewerId, this.viewerColor, true);
    this.scheduler.markDirty();
    return [...hit];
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
  showPing(ping: Pick<ActivePing, 'x' | 'y' | 'style' | 'userId' | 'color' | 'zoom'>): void {
    this.pings.triggerPing({ ...ping, isGm: true });
    this.syncAnimationLeases();
    this.scheduler.markDirty();
  }

  /** How much of the canvas panels cover: what points to the edge of the view stays clear of them. */
  setViewInsets(insets: { top: number; right: number; bottom: number; left: number }): void {
    this.viewInsets = { ...insets };
    this.scheduler.markDirty();
  }

  private getClearView(): ClearView {
    const { viewportWidth, viewportHeight } = this.camera.getState();
    const { top, right, bottom, left } = this.viewInsets;
    const min = this.camera.screenToWorld(left, top);
    const max = this.camera.screenToWorld(viewportWidth - right, viewportHeight - bottom);
    return { minX: min.x, minY: min.y, maxX: max.x, maxY: max.y };
  }

  /** The ruler of somebody else at the table; `null` when they have put it away. */
  setRemoteRuler(userId: string, ruler: Omit<RemoteRuler, 'userId'> | null): void {
    if (this.ruler.setRemoteRuler(userId, ruler)) this.scheduler.markDirty();
  }

  /** Tells the others of the viewer's own ruler as soon as it is another one. */
  private shareRuler(measured: MeasuredRulerPath | null): void {
    if (!this.onRulerChange) return;
    const hidden = this.tokens.isDragging && this.dragRulerHidden;
    const shared = measured && this.ruler.isActive && !hidden ? this.ruler.share(measured) : null;
    const signature = shared ? JSON.stringify(shared) : '';
    if (signature === this.sharedRuler) return;
    this.sharedRuler = signature;
    this.onRulerChange(shared);
  }

  triggerPing(x: number, y: number, style: PingStyle = 'pulse'): void {
    this.pings.triggerPing({
      x,
      y,
      style,
      userId: this.viewerId,
      color: style === 'alert' ? '#d96b6b' : this.viewerColor,
      isGm: this.isGm,
      zoom: this.camera.getState().scale,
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
    this.lastWall = cloned.at(-1)!;
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    await this.visibility.patchWalls(cloned, []);
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  /** The doors whose icons the viewer may see and use on this floor. */
  private shownDoors(): WallDocument[] {
    const level = this.levels.getActiveLevel();
    const walls = level
      ? this.levels.filterWallsForElevation(this.walls, level.bottom)
      : this.walls;
    return walls.filter(
      ({ id, door }) =>
        (door === 'door' || (door === 'secret' && this.isGm)) &&
        (this.seenDoorIds?.has(id) ?? true),
    );
  }

  private doorAt(world: Point): WallDocument | null {
    const scale = this.camera.getZoomIndependentScale();
    return this.wallRenderer.hitTestDoor(this.shownDoors(), world, scale);
  }

  /**
   * Opens or closes a door, or locks and unlocks it (`lock`, only the GM). On the canvas of a player
   * the door waits for the host.
   */
  async toggleDoor(
    wallId: string,
    options: { lock?: boolean; silent?: boolean } = {},
  ): Promise<boolean> {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1) return false;
    const res = this.doors.interactWithDoor(this.walls[idx]!, { isGm: this.isGm, ...options });
    if (!res.changed || !res.wall) return false;
    await this.replaceDoor(idx, res.wall);
    return true;
  }

  private async replaceDoor(index: number, wall: WallDocument): Promise<void> {
    this.walls[index] = wall;
    this.localWallBvh.rebuild(this.walls);
    this.doors.syncWalls(this.walls);
    this.syncAnimationLeases();
    this.scheduler.markDirty();
    await this.visibility.patchWalls([wall], []);
    this.scheduleVisibilityRecompute();
  }

  /**
   * Applies a door state decided elsewhere (the host, another player) with the usual animation. No
   * permission check and no sound: the session validates it and tells who hears it.
   */
  async setDoorState(wallId: string, ds: WallDocument['ds']): Promise<boolean> {
    const idx = this.walls.findIndex((w) => w.id === wallId);
    if (idx === -1 || this.walls[idx]!.ds === ds) return false;
    await this.replaceDoor(idx, { ...this.walls[idx]!, ds });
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
        this.doors.soundOf(w.ds, updated);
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

  /**
   * Changes the darkness of the scene; everybody sees it come within `fadeMs`. Returns whether it changed: a
   * locked one does not.
   */
  setGlobalDarkness(level: number, fadeMs = 0): boolean {
    const scene = this.currentScene;
    if (!scene || scene.darknessLock) return false;
    const next = clamp(level, 0, 1);
    const changed = next !== scene.darkness;
    if (changed) {
      scene.darkness = next;
      scene.darknessFadeMs = Math.round(fadeMs);
    }
    this.showDarkness(next, fadeMs);
    return changed;
  }

  /** Shows this darkness without changing the scene; `null` shows that of the scene again. */
  previewDarkness(level: number | null): void {
    this.showDarkness(clamp(level ?? this.currentScene?.darkness ?? 0, 0, 1));
  }

  private showDarkness(level: number, fadeMs = 0): void {
    if (fadeMs > 0 && level !== this.globalDarkness) {
      this.darknessFade = {
        from: this.globalDarkness,
        to: level,
        elapsedMs: 0,
        durationMs: fadeMs,
      };
      this.scheduler.acquireLease('darkness-fade');
    } else {
      this.darknessFade = null;
      this.scheduler.releaseLease('darkness-fade');
      this.passDarkness(level);
    }
    this.scheduler.markDirty();
  }

  private passDarkness(level: number): void {
    this.globalDarkness = level;
    this.onDarknessShown?.(level);
    if (this.lightConditions() !== this.lightConditionsKey) this.scheduleVisibilityRecompute();
  }

  /** Moves the darkness on; returns whether it is still on its way. */
  private stepDarkness(deltaMs: number): boolean {
    const fade = this.darknessFade;
    if (!fade) return false;
    fade.elapsedMs += deltaMs;
    const share = Math.min(1, fade.elapsedMs / fade.durationMs);
    if (share === 1) {
      this.darknessFade = null;
      this.scheduler.releaseLease('darkness-fade');
    }
    this.passDarkness(fade.from + (fade.to - fade.from) * share);
    return share < 1;
  }

  /** What of the light changes with the darkness by leaps; between them nobody sees more or less. */
  private lightConditions(): string {
    const half = this.currentGrid.size * 0.5;
    const lit = ({ darkness }: TokenDocument['light'], at: Point, elevation: number): 0 | 1 =>
      shinesAt(darkness, this.darknessAt(at, elevation)) ? 1 : 0;
    const shining = [
      ...this.ambientLights.map((light) => lit(light.config, light, light.elevation)),
      ...this.tokens.getVisibleTokensSorted().map(({ document: token }) => {
        const center = { x: token.x + token.width * half, y: token.y + token.height * half };
        return lit(token.light, center, token.elevation);
      }),
    ];
    return `${this.getAmbientLevel()}:${shining.join('')}`;
  }

  private getAmbientLevel(): number {
    const light = this.getGlobalLight();
    return light ? ambientLightLevel(light, this.globalDarkness) : 0;
  }

  /** The global light of the scene, or what a rule of the game system makes of it. */
  private getGlobalLight(): GlobalLight | null {
    const light = this.currentScene?.globalLight;
    if (!light) return null;
    const rule = this.managedGlobalLight;
    return rule
      ? { ...light, enabled: true, darknessMin: 0, darknessMax: rule.darknessMax }
      : light;
  }

  /** Lets a rule of the game system decide about the global light; `null`: the scene does. */
  setManagedGlobalLight(rule: ManagedGlobalLight | null): void {
    if (this.managedGlobalLight?.darknessMax === rule?.darknessMax) return;
    this.managedGlobalLight = rule;
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  setGlobalLightEnabled(enabled: boolean): void {
    if (!this.currentScene) return;
    this.currentScene.globalLight = { ...this.currentScene.globalLight, enabled };
    this.scheduleVisibilityRecompute();
    this.scheduler.markDirty();
  }

  setFogEnabled(enabled: boolean): void {
    this.fogEnabled = enabled;
    this.fogRenderer.invalidate();
    this.scheduler.markDirty();
  }

  /** The grid of cells the fog of the scene on the canvas consists of. */
  getFogGrid(): { sceneId: string; cols: number; rows: number } | null {
    if (!this.fogManager) return null;
    const { sceneId, cols, rows } = this.fogManager;
    return { sceneId, cols, rows };
  }

  /** What the viewer has explored so far. When some of it is taken away, what they see now is explored anew. */
  setExploredFog(cells: Uint8Array): void {
    this.showFog(this.viewerId, cells);
  }

  /** What the players have explored: the GM sees it while no token is selected. */
  setPartyFog(cells: Uint8Array): void {
    this.showFog(PARTY_FOG, cells);
  }

  private showFog(viewer: string, cells: Uint8Array): void {
    if (this.fogManager?.setGrid(viewer, cells)) this.scheduleVisibilityRecompute();
    this.fogRenderer.invalidate();
    this.scheduler.markDirty();
  }

  setFogBrushRadius(radiusPx: number): void {
    this.fogBrushRadiusPx = clamp(radiusPx, 32, 600);
    this.scheduler.markDirty();
  }

  private paintFog(world: Point): void {
    if (!this.fogManager) return;
    this.paintedFog ??= new Uint8Array(this.fogManager.cols * this.fogManager.rows);
    const mode = this.toolMode === 'fogReveal' ? 'reveal' : 'hide';
    this.fogManager.paintBrush(PARTY_FOG, world, this.fogBrushRadiusPx, mode, {
      touched: this.paintedFog,
    });
    this.fogRenderer.invalidate();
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
      this.setSelection([{ kind: 'token', id: created[0]!.id }]);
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

    if (this.hearingTimer) clearTimeout(this.hearingTimer);
    this.scheduler.destroy();
    this.visibility.destroy();
    this.background.destroy();
    this.foreground.destroy();
    this.auraRenderer.destroy();
    this.vfxRenderer.destroy();
    this.rings.clear();
    this.auras.clear();
    this.vfx.clear();
    this.tileOverlayRenderer.destroy();
    this.gridRenderer.destroy();
    this.tokenRenderer.destroy();
    this.wallRenderer.destroy();
    this.doorPictures.destroy();
    this.regionRenderer.destroy();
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
    this.selectionOverlay.destroy();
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
        this.lightConditionsKey = this.lightConditions();
        const ambientLevel = this.getAmbientLevel();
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
          this.darknessAt,
          this.isGm,
        );
        this.activeLightSources = activeSources;

        const lightResult = await this.visibility.computeLights(activeSources);
        if (this.destroyed) return;

        const nextPolys = new Map<string, ComputedLightPolygon>();
        for (const p of lightResult.polygons) {
          nextPolys.set(p.id, p);
        }
        const outlinesOf = (sources: readonly ResolvedLightSource[]): Float32Array[] =>
          sources.flatMap((src) => nextPolys.get(src.id)?.polygon ?? []);
        const darknessSources = activeSources.filter((src) => src.negative);
        const litAreas = outlinesOf(activeSources.filter((src) => !src.negative));
        this.lightPolygonsById = nextPolys;
        this.activeDarknessPolygons = outlinesOf(darknessSources);

        const visionRequests: Array<{ tokenId: string; request: VisibilityPolygonRequest }> = [];
        // As far as the scene goes, with its padding
        const { width = 4000, height = 4000, padding = 0 } = this.currentScene ?? {};
        const farthestSight = Math.ceil(Math.hypot(width, height) * (1 + padding * 2));

        // GM: only the selected tokens (vision preview on the Tokens layer), else the whole scene.
        const selectedSet = new Set(this.tokens.getSelectedIds());
        const tokenVision = this.currentScene?.tokenVision !== false;
        const gmPreviewTokens =
          this.isGm && tokenVision && this.activeLayer === 'tokens'
            ? visibleTokens.filter((t) => selectedSet.has(t.id) && t.sight.enabled)
            : [];
        const gmPreview = gmPreviewTokens.length > 0 && !this.gmVision;
        const sightTokens = this.isGm
          ? gmPreview
            ? gmPreviewTokens
            : visibleTokens
          : this.resolvePlayerSightTokens(visibleTokens, selectedSet);
        const unitPx = this.currentGrid.size / Math.max(0.1, this.currentGrid.distance);
        const centerOf = (tok: TokenDocument): Point => ({
          x: tok.x + tok.width * this.currentGrid.size * 0.5,
          y: tok.y + tok.height * this.currentGrid.size * 0.5,
        });
        const blindedIds = new Set<string>();
        const sightRangePx = new Map<string, number>();
        const ownSpaces: Float32Array[] = [];
        /** Those of the blinded, who explore nothing. */
        const blindSpaces: Float32Array[] = [];

        for (const tok of sightTokens) {
          if (!tok.sight.enabled) continue;
          const origin = centerOf(tok);
          // Whatever happens, a token sees its own space
          const ownSpace = circleOutline(origin, tokenRadius(tok, this.currentGrid.size));
          const impenetrable = darknessSources
            .filter((src) => !piercesDarkness(tok, src.darknessRank))
            .flatMap((src) => nextPolys.get(src.id)?.polygon ?? []);
          if (
            isTokenBlinded(tok) ||
            impenetrable.some((outline) => pointInVisibilityPolygon(origin, outline))
          ) {
            blindedIds.add(tok.id);
            blindSpaces.push(ownSpace);
            continue;
          }
          ownSpaces.push(ownSpace);
          const rangePx = sightRangeOf(tok) * unitPx;
          sightRangePx.set(tok.id, rangePx);
          const radius =
            ambientLevel > 0 || litAreas.length > 0
              ? farthestSight
              : Math.min(rangePx, farthestSight);
          if (radius <= 0) continue;
          visionRequests.push({
            tokenId: tok.id,
            request: {
              origin,
              radius: Math.max(radius, Number.isFinite(rangePx) ? rangePx : 0),
              externalRadius: tokenRadius(tok, this.currentGrid.size),
              channel: 'sight',
              angle: tok.sight.angle,
              rotation: tok.rotation,
              elevation: tok.elevation,
              darkness: impenetrable,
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
        this.tokenSights = new Map(
          visionBatch.results.map(({ tokenId, result }) => [tokenId, result.points]),
        );
        // Beyond its own range a token sees what is lit
        const isUnlimited = ({ tokenId }: { tokenId: string }): boolean =>
          ambientLevel > 0 || sightRangePx.get(tokenId) === Infinity;
        const limited = visionBatch.results.filter((r) => !isUnlimited(r));
        const seen: SeenAreas = {
          open: [
            ...ownSpaces,
            ...visionBatch.results.filter(isUnlimited).map((r) => r.result.points),
            ...visionLightPolygons.map((p) => p.polygon),
          ],
          lit: [
            { areas: litAreas, sight: limited.map((r) => r.result.points) },
            ...limited.flatMap(({ tokenId, result }) => {
              const range = sightRangePx.get(tokenId) ?? 0;
              return range > 0
                ? [{ areas: [circleOutline(result.origin, range)], sight: [result.points] }]
                : [];
            }),
          ],
        };
        this.seenAreas = { ...seen, open: [...blindSpaces, ...seen.open] };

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
              const dvRadiusPx = Math.min(
                (dvMode ? (dvMode.range ?? Infinity) : (tok.sight.range ?? Infinity)) * unitPx,
                vr.result.radius,
              );
              darkvisionPolys.push({
                origin: vr.result.origin,
                elevation: tok.elevation,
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
        let seenDoors: Set<string> | null = useObserverVision ? new Set() : null;
        let sees: ((point: Point) => boolean) | null = useObserverVision ? () => false : null;
        if (useObserverVision && sightTokens.length > 0) {
          const darknessZones: DarknessZoneInput[] = darknessSources.map((src) => ({
            x: src.x,
            y: src.y,
            radius: Math.max(src.brightPx, src.dimPx),
            elevation: src.elevation,
            darknessRank: src.darknessRank,
            outline: nextPolys.get(src.id)?.polygon,
          }));
          const detCtx = {
            bvh: this.localWallBvh,
            gridSize: this.currentGrid.size,
            gridDistance: this.currentGrid.distance,
            ambientLevel,
            darknessZones,
            evaluateIllumination: (pt: Point, elev: number) =>
              evaluatePointIllumination(pt, elev, activeSources, nextPolys, ambientLevel),
          };

          const doors = this.walls.filter(({ door }) => door !== 'none');
          const isSeen = (point: Point): boolean =>
            visionLightPolygons.some((p) => pointInVisibilityPolygon(point, p.polygon)) ||
            sightTokens.some((token) => token.sight.enabled && seesPoint(token, point, detCtx));
          sees = isSeen;
          seenDoors = new Set(
            doors.filter((door) => besideDoor(door).some(isSeen)).map(({ id }) => id),
          );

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
        this.seenDoorIds = seenDoors;
        this.seesNow = sees;
        this.lookAtNotes();
        this.refreshSoundFields();
        this.hearAgain();

        // The GM explores with the tokens they have selected, a player with those they see through
        if (this.fogManager && this.fogEnabled && useObserverVision) {
          const found = new Uint8Array(this.fogManager.cols * this.fogManager.rows);
          const explored = this.fogManager.revealSeen(this.viewerId, seen, found);
          if (explored > 0) this.onFogExplored?.(found);
        }
        if (this.fogManager) this.fogRenderer.invalidate();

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
    this.background.setVramBudget(this.pictureBudget);
    this.foreground.setVramBudget(this.pictureBudget);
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

    if (this.tileOverlayRenderer.hasPlayingVideo) this.scheduler.acquireLease('video-tiles');
    else this.scheduler.releaseLease('video-tiles');

    if (
      this.preferences.getConfig().animatedLightFps > 0 &&
      hasAnyAnimatedLight(
        this.activeLightSources,
        this.preferences.getProfile(),
        visibleBounds,
        this.readSoundLevels !== null,
      )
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

    const darknessMoving = this.stepDarkness(deltaMs);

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
      darknessMoving ||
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

    if (this.currentScene) {
      const view = [visibleBounds, camState.scale, resolution, cfg.lodBias] as const;
      this.background.render(this.currentScene, ...view);
      this.foreground.view.visible = this.isForegroundInView;
      if (this.foreground.view.visible) this.foreground.render(this.currentScene, ...view);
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

    const evaluatedTiles = this.levels.evaluateTiles(this.tiles, {
      tokens: this.occludingTokens(filteredTokens),
      activeLevel,
      isGm: this.isGm,
    });

    const placed = this.regionPlacement?.region ?? this.regionDraft?.region;
    this.regionRenderer.render(placed ? [...this.shownRegions(), placed] : this.shownRegions(), {
      grid: this.currentGrid,
      selectedIds: this.selectedIdsOf('region'),
      editedId: this.editedRegion()?.id ?? null,
      zoomIndependentScale: zoomUiScale,
      isBlocked: this.isWalledOff,
      reachOf: this.reachOfRegion,
      wallsVersion: this.localWallBvh.version,
      units: this.currentGrid.units || this.getCanvasLabels().distanceUnit,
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

    const { places, lowestRaised } = stackAmongTokens(
      [
        ...this.tiles.map((tile) => ({ ...stackOf(tile), kind: 'tile' as const })),
        ...this.drawings.map((drawing) => ({ ...stackOf(drawing), kind: 'drawing' as const })),
        ...(this.foreground.view.visible ? [foregroundStack(this.currentScene)] : []),
      ],
      renderTokens.map(({ document }) => document.elevation),
    );
    this.tileOverlayRenderer.sync(evaluatedTiles, {
      places,
      visibleBounds,
      profile,
      volume: this.tileVolume,
    });
    const overhead = places.get(FOREGROUND_KEY);
    if (overhead) {
      const layer = overhead.raised
        ? this.tokenRenderer.tokensLayer
        : this.layers.getLayer('ground');
      if (this.foreground.view.parent !== layer) layer.addChild(this.foreground.view);
      this.foreground.view.zIndex = overhead.zIndex;
    }
    // Doors stand above the tokens, and roofs cover the doors under them
    this.doorPictures.view.zIndex =
      lowestRaised === null ? renderTokens.length : lowestRaised - 1e-6;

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
        isPointUnderWeatherCover(
          pt,
          weatherElevation,
          evaluatedTiles,
          this.regions,
          this.tileOverlayRenderer.covers,
        ),
    });

    // Declarative Procedural VFX on Layer 13 (`vfx`)
    const activeVfx = this.vfx.evaluate(nowMs);
    this.vfxRenderer.sync(activeVfx, profile);

    this.drawingRenderer.render(this.drawings, {
      isGm: this.isGm,
      viewerId: this.viewerId,
      places,
      activeLevel,
      draft: this.drawingDraft(),
      writtenId: this.writtenDrawingId,
    });

    const visibleWalls = activeLevel
      ? this.levels.filterWallsForElevation(this.walls, activeLevel.bottom)
      : this.walls;

    this.wallRenderer.render(visibleWalls, {
      showWallEditor: this.isGm && this.activeLayer === 'walls',
      doors: this.shownDoors(),
      hoveredDoorId: this.hoveredDoorId,
      selectedIds: this.selectedIdsOf('wall'),
      hoveredId: this.hoveredWallId,
      highlightObjects: this.altPressed,
      zoomIndependentScale: zoomUiScale,
      preview: this.wallDraft,
    });
    this.doorPictures.render(visibleWalls, this.doors, this.isGm);

    const untitled = this.getCanvasLabels().untitledNote;
    this.noteRenderer.render(this.shownNotes(), {
      hoveredNoteId: this.hoveredNoteId,
      showLabels: this.altPressed,
      selectedIds: this.selectedIdsOf('note'),
      titleOf: (note) => noteTitle(note, this.journalsById, untitled),
    });

    this.soundRenderer.render(this.sounds, this.currentGrid, {
      isGm: this.isGm,
      showSoundControls: this.activeLayer === 'sounds',
      selectedIds: this.selectedIdsOf('sound'),
      activeElevation,
      fields: this.soundFields,
      isOn: (sound) => isSoundOn(sound, this.globalDarkness),
      zoomIndependentScale: zoomUiScale,
    });
    this.hearAgain();

    const measuredRuler = this.ruler.isActive
      ? this.ruler.measure({
          grid: this.currentGrid,
          speed: this.resolveActiveRulerSpeed(),
          bvh: this.localWallBvh,
          // The Ruler tool measures along straight lines; a way and its cost are asked for a token
          usePathfinding: this.usePathfinding && this.tokens.isDragging,
          ...(this.tokens.isDragging
            ? this.terrainOptions(this.tokens.getSelectedIds()[0] ?? null, this.dragMovementAction)
            : { plainColor: this.viewerColor }),
        })
      : this.measureHoveredMovement();
    const labels = this.getCanvasLabels();
    this.shareRuler(measuredRuler);
    // The way of a token the viewer does not see would give it away
    const remoteRulers = this.ruler
      .getRemoteRulers()
      .filter(({ tokenId }) => tokenId === null || this.isTokenInView(tokenId));
    this.rulerRenderer.render(measuredRuler, remoteRulers, zoomUiScale, {
      movementActionLabel:
        this.tokens.isDragging && this.dragMovementAction !== 'walk'
          ? labels.movementActions[this.dragMovementAction]
          : null,
      hiddenRuler: this.tokens.isDragging && this.dragRulerHidden,
      difficultTerrainLabel: labels.difficultTerrain,
      hiddenLabel: labels.rulerHidden,
    });

    this.pingRenderer.render(this.pings.getActivePings(), zoomUiScale, this.getClearView());

    const isFogShown =
      this.currentScene?.tokenVision !== false && (this.fogEnabled || this.gmVisionPreviewActive);
    if (this.currentScene) {
      const globalLight = this.getGlobalLight();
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
        globalLight:
          globalLight && isGlobalLightOn(globalLight, this.globalDarkness) ? globalLight : null,
        environment: this.currentScene.environment,
        darkAreas: this.darkAreas(),
        sources: this.activeLightSources,
        ambientLights: this.ambientLights,
        selectedIds: this.selectedIdsOf('light'),
        showLightControls: this.activeLayer === 'lighting',
        zoomIndependentScale: zoomUiScale,
        polygonsById: this.lightPolygonsById,
        profile: cfg.profile,
        timeMs: this.elapsedAnimTimeMs,
        soundLevels: this.readSoundLevels?.() ?? null,
        isGm: this.isGm,
        gmVisionPreview: this.gmVisionPreviewActive,
        gmVision: this.gmVision,
        seen: isFogShown && (!this.isGm || this.gmVisionPreviewActive) ? this.seenAreas : null,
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
        roofs: this.tileOverlayRenderer.lightCover,
      });
      this.litLayersMoved = false;
    }

    if (this.fogManager && this.currentScene) {
      const brushing = this.toolMode === 'fogReveal' || this.toolMode === 'fogHide';
      this.fogRenderer.render({
        fogManager: this.fogManager,
        userId: this.isGm && !this.gmVisionPreviewActive ? PARTY_FOG : this.viewerId,
        isGm: this.isGm,
        fogEnabled: isFogShown,
        previewTokenVision: this.gmVisionPreviewActive,
        // With the brush in hand the GM sees the fog itself, not what tokens see through it
        seen: brushing ? NOTHING_SEEN : this.seenAreas,
        colors: this.currentScene.fogColors,
        overlay: this.currentScene.fogOverlay,
        activeDarknessPolygons: this.activeDarknessPolygons,
        brushPreview:
          this.fogBrushCursor && brushing
            ? {
                center: this.fogBrushCursor,
                radiusPx: this.fogBrushRadiusPx,
                mode: this.toolMode === 'fogReveal' ? 'reveal' : 'hide',
              }
            : null,
      });
    }

    const marquee = this.objectMarquee;
    this.selectionOverlay.render(
      this.getSelectionFrames(),
      marquee && normalizeRect(marquee.start, marquee.end),
      zoomUiScale,
    );
    this.renderCalibrationOverlay();
    this.app.renderer.render(this.app.stage);
    Ticker.system.update(performance.now());
  }

  /**
   * The tokens that open the roofs: for the GM those they control, for a player their own, for both the one
   * under the pointer, and with "Highlight Objects" all of them.
   */
  private occludingTokens(tokens: readonly TokenVisualState[]): OccludingToken[] {
    const opens = ({ id, document, selected, hovered }: TokenVisualState): boolean =>
      this.altPressed ||
      hovered ||
      (this.isGm ? selected : this.ownerTokenIds.has(id) && !document.hidden);
    return tokens.filter(opens).map(({ id, document, footprint, renderX, renderY }) => {
      const { widthPx: width, heightPx: height } = footprint;
      return {
        rect: { x: renderX, y: renderY, width, height },
        elevation: document.elevation,
        radiusPx: Math.max(width / 2, height / 2, document.occludable.radius * this.unitPx),
        sight: this.tokenSights.get(id) ?? null,
      };
    });
  }

  /** The drawing in the works as it will look. */
  private drawingDraft(): DrawingDocument | null {
    const corners = this.withCursor(this.drawDraftPoints, 'drawPolygon');
    const partial =
      this.drawShapeStart && this.drawShapeCurrent
        ? this.boxDrawing(normalizeRect(this.drawShapeStart, this.drawShapeCurrent))
        : corners.length >= 2
          ? lineDrawing(corners, this.toolMode === 'drawPolygon' ? 'polygon' : 'freehand')
          : null;
    return partial && createDocument('Drawing', { ...this.toolParams.drawingStyle, ...partial });
  }

  /** A rectangle, an ellipse or a frame for a text, as the tool in hand draws them. */
  private boxDrawing({ x, y, width, height }: Rect): Partial<DrawingDocument> & Point {
    const isText = this.toolMode === 'drawText';
    return {
      x,
      y,
      shape: {
        type: this.toolMode === 'drawEllipse' ? 'ellipse' : 'rect',
        width,
        height,
        points: [],
      },
      ...(isText
        ? {
            strokeColor: '#ffffff',
            fillType: 'solid' as const,
            fillColor: '#ffffff',
            fillAlpha: 0.1,
            text: this.getCanvasLabels().newText,
          }
        : {}),
    };
  }

  /** The corners of the polygon in the works and the pointer, where the next one would be. */
  private withCursor(corners: readonly Point[], tool: CanvasToolMode): readonly Point[] {
    return corners.length > 0 && this.toolMode === tool
      ? [...corners, this.snapToLayer(this.lastPointerWorld)]
      : corners;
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

    const corners = this.withCursor(this.regionDraftPoints, 'regionPolygon');
    if (corners.length >= 2) {
      const color = 0xc9b07a;
      this.calibrationOverlay.moveTo(corners[0]!.x, corners[0]!.y);
      for (const { x, y } of corners.slice(1)) this.calibrationOverlay.lineTo(x, y);
      this.calibrationOverlay.stroke({ color, width: strokeW, alpha: 0.95 });
    }
  }

  private collectExternalStats() {
    const tileStats = this.background.getStats();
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
        this.background.spriteCount +
        this.foreground.spriteCount +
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

    const snapPoint = (pt: Point, free: boolean): Point => this.snapToLayer(pt, free);

    /** A polygon grows by a corner; a click on the first corner closes it. */
    const addCorner = (points: Point[], pt: Point, commit: () => void): void => {
      const near = (corner: Point | undefined): boolean =>
        corner !== undefined &&
        Math.hypot(pt.x - corner.x, pt.y - corner.y) * this.camera.getState().scale < 6;
      if (points.length >= 3 && near(points[0])) commit();
      // The second press of a double click is not a corner of its own
      else if (!near(points.at(-1))) points.push(pt);
      this.scheduler.markDirty();
    };

    const keepDrawing = (partial: Partial<DrawingDocument> & Point) => {
      const { id } = this.addDrawing(partial);
      this.selectObject({ kind: 'drawing', id });
      this.onSceneMutated?.('add:drawing');
      return id;
    };

    /** An area, or a line if it is not closed by a click on its first corner. */
    const commitDrawingPolygon = (closed = false) => {
      const corners = this.drawDraftPoints;
      this.drawDraftPoints = [];
      this.scheduler.markDirty();
      if (corners.length < 2) return;
      keepDrawing(lineDrawing(closed ? [...corners, corners[0]!] : corners, 'polygon'));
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
      this.keepRegion(
        this.regionOf({ type: 'polygon', points: flat, hole: this.toolParams.regionHole }),
      );
    };

    const onContextMenu = (ev: MouseEvent) => {
      ev.preventDefault();
    };

    const onDblClick = (ev: MouseEvent) => {
      if (this.regionPlacement || performance.now() - this.placedAt < DOUBLE_CLICK_MS) return;
      const screen = getScreenPoint(ev);
      const world = this.camera.screenToWorld(screen.x, screen.y);
      if (this.toolMode === 'drawPolygon' && this.drawDraftPoints.length >= 2) {
        commitDrawingPolygon();
        return;
      }
      if (this.toolMode === 'regionPolygon' && this.regionDraftPoints.length >= 3) {
        commitRegionPolygon();
        return;
      }
      const hit = this.hitTestInteractive(world);
      if (!hit) return;
      if (hit.kind === 'token' || !this.isObjectSelected(hit)) this.selectObject(hit);
      this.onObjectDoubleClick?.(hit);
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const turn = Math.sign(ev.deltaY || ev.deltaX);
      if (this.regionPlacement) {
        this.regionPlacement.turn(turn, ev.ctrlKey || ev.metaKey);
        this.scheduler.markDirty();
        return;
      }
      const onHandle = this.regionHandleAt(this.lastPointerWorld);
      const held = onHandle?.region.shapes[onHandle.index];
      if (onHandle && held && 'rotation' in held) {
        const step = aimStep(held);
        const rotation = Math.round((held.rotation + turn * step) / step) * step;
        this.updateRegion(onHandle.region.id, {
          shapes: onHandle.region.shapes.map((shape, i) =>
            i === onHandle.index ? turnShape(held, rotation - held.rotation) : shape,
          ),
        });
        this.onSceneMutated?.('rotate:region');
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
      if (
        (ev.shiftKey || ev.ctrlKey) &&
        this.activeLayer !== 'tokens' &&
        this.rotateObjectsByWheel(turn, ev.shiftKey)
      ) {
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
        if (this.regionPlacement) {
          if (!this.regionPlacement.stepBack()) this.cancelPlacement();
          this.scheduler.markDirty();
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
        if (this.wallDraft) {
          this.dropWallDraft();
          this.scheduler.markDirty();
          return;
        }
        const lockable = this.isGm && !this.isDrafting() ? this.doorAt(world) : null;
        if (lockable) {
          void this.toggleDoor(lockable.id, { lock: true, silent: ev.altKey }).then((changed) => {
            if (changed) this.onSceneMutated?.('door:lock');
          });
          return;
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

      // The first click puts down the origin of a cone or a line, the next one aims it; Shift places at once
      if (this.regionPlacement) {
        this.regionPlacement.move(world, this.currentGrid, {
          free: ev.shiftKey,
          freeTurn: ev.ctrlKey || ev.metaKey,
        });
        if (this.regionPlacement.confirm(ev.shiftKey)) {
          const { region } = this.regionPlacement;
          this.regionPlacement = null;
          this.placedAt = performance.now();
          this.storeRegion(region.id, region);
          this.onSceneMutated?.('add:region');
        }
        this.scheduler.markDirty();
        return;
      }

      // The icon of a door answers on every layer, unless something is being drawn across it
      const door = this.isDrafting() || ev.ctrlKey || ev.metaKey ? null : this.doorAt(world);
      if (door) {
        if (!this.isGm && this.mayUseDoor?.(door) === false) return;
        void this.toggleDoor(door.id, { silent: this.isGm && ev.altKey }).then((changed) => {
          if (changed) this.onSceneMutated?.('door:toggle');
        });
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

      // Drawings tools
      if (this.toolMode === 'draw') {
        this.isDrawingFreehand = true;
        this.drawDraftPoints = [world];
        this.scheduler.markDirty();
        return;
      }

      if (
        this.toolMode === 'drawRect' ||
        this.toolMode === 'drawEllipse' ||
        this.toolMode === 'drawText'
      ) {
        const pt = snapPoint(world, ev.shiftKey);
        this.drawShapeStart = pt;
        this.drawShapeCurrent = pt;
        this.scheduler.markDirty();
        return;
      }

      if (this.toolMode === 'drawPolygon') {
        addCorner(this.drawDraftPoints, snapPoint(world, ev.shiftKey), () =>
          commitDrawingPolygon(true),
        );
        return;
      }

      // Lights and sounds: a press on one takes hold of it, a drag from an empty place draws a new one
      if (
        (this.toolMode === 'lightPlace' ||
          this.toolMode === 'darknessPlace' ||
          this.toolMode === 'soundPlace') &&
        this.isGm
      ) {
        const handles = { isGm: this.isGm, zoomIndependentScale: zoomUiScale };
        const lightHandle = this.lightingRenderer.hitTestLightHandle(
          this.ambientLights,
          this.selectedObject?.kind === 'light' ? this.selectedObject.id : null,
          world,
          this.currentGrid,
          handles,
        );
        if (lightHandle && this.activeLayer === 'lighting') {
          const { light, handle } = lightHandle;
          this.draggingLightHandle = { lightId: light.id, handle, moved: false };
          return;
        }
        const soundHandle = this.soundRenderer.hitTestSoundRadiusHandle(
          this.sounds,
          this.selectedObject?.kind === 'sound' ? this.selectedObject.id : null,
          world,
          this.currentGrid,
          handles,
        );
        if (soundHandle && this.activeLayer === 'sounds') {
          this.draggingSoundRadius = { soundId: soundHandle.id, moved: false };
          return;
        }
        const hit = this.hitTestLayer(world, this.activeLayer);
        if (hit && hit.kind !== 'token') {
          this.pressObject({ kind: hit.kind, id: hit.id }, { world, screen }, ev.shiftKey);
          return;
        }
        if (!ev.shiftKey) this.selectObject(null);
        this.placingFrom = {
          kind:
            this.toolMode === 'soundPlace'
              ? 'sound'
              : this.toolMode === 'darknessPlace'
                ? 'darkness'
                : 'light',
          at: snapPoint(world, ev.shiftKey),
          screen,
        };
        return;
      }

      // Tiles, drawings, walls, regions and pins with the Select tool of their layer
      if (
        this.toolMode === 'tileSelect' ||
        this.toolMode === 'drawSelect' ||
        this.toolMode === 'wallSelect' ||
        this.toolMode === 'regionSelect' ||
        this.toolMode === 'noteSelect'
      ) {
        const regionHandle = this.regionHandleAt(world);
        if (regionHandle) {
          const { region, index, handle } = regionHandle;
          this.regionHandle = { before: region, index, handle, startWorld: world, moved: false };
          return;
        }
        this.objectResize = this.resizeHandleAt(world);
        if (this.objectResize) return;
        if (this.toolMode === 'wallSelect' && this.isGm && !ev.shiftKey && !ev.altKey) {
          const vertex = this.wallRenderer.hitTestVertex(this.walls, world, zoomUiScale);
          if (vertex) {
            this.takeWallVertex(vertex);
            return;
          }
        }
        const hit = this.hitTestLayer(world, this.activeLayer);
        // Alt takes the whole chain the wall belongs to
        if (hit?.kind === 'wall' && ev.altKey) {
          this.selectPlaceables('wall', linkedWalls(this.walls, hit.id), ev.shiftKey);
          this.pressObject({ kind: 'wall', id: hit.id }, { world, screen }, false);
          return;
        }
        if (hit && hit.kind !== 'token') {
          this.pressObject({ kind: hit.kind, id: hit.id }, { world, screen }, ev.shiftKey);
          return;
        }
        if (!ev.shiftKey) this.selectObject(null);
        this.objectMarquee = { start: world, end: world, additive: ev.shiftKey };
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

      // Region tools: the app offers them to those who may create regions
      const drawn = REGION_TOOL_SHAPES[this.toolMode];
      if (drawn) {
        if (this.mayDrawRegion?.() === false) return;
        const token = drawn === 'emanation' ? this.tokens.hitTestToken(world) : null;
        const { size } = this.currentGrid;
        const base = token && {
          x: token.x,
          y: token.y,
          width: token.width * size,
          height: token.height * size,
        };
        this.regionDraft = {
          type: drawn,
          from: this.originOf(drawn, world, base, ev.shiftKey),
          screen,
          base,
          region: null,
        };
        return;
      }

      if (this.toolMode === 'regionPolygon') {
        if (this.regionDraftPoints.length === 0 && this.mayDrawRegion?.() === false) return;
        addCorner(this.regionDraftPoints, snapPoint(world, ev.shiftKey), commitRegionPolygon);
        return;
      }

      // Note tools
      // The app offers this tool to those who may place pins
      if (this.toolMode === 'notePlace') {
        const pt = snapPoint(world, ev.shiftKey);
        if (this.onNotePlace) {
          this.onNotePlace(pt);
          return;
        }
        const created = this.addNote({
          x: pt.x,
          y: pt.y,
          elevation: activeElevation,
        });
        this.selectObject({ kind: 'note', id: created.id });
        this.onSceneMutated?.('add:note');
        return;
      }

      // Wall Split tool (GM)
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

      // GM Fog manual brush
      if ((this.toolMode === 'fogReveal' || this.toolMode === 'fogHide') && this.isGm) {
        this.isPaintingFog = true;
        this.fogBrushCursor = world;
        this.paintFog(world);
        this.scheduler.markDirty();
        return;
      }

      // A wall is drawn by dragging; with Ctrl the walls go on one from another
      if (this.toolMode === 'walls' && this.isGm) {
        const vertex = ev.altKey && this.wallRenderer.hitTestVertex(this.walls, world, zoomUiScale);
        if (vertex) this.takeWallVertex(vertex);
        else if (this.wallDraft) this.moveWallEnd(world, ev.shiftKey);
        else this.beginWall(world, ev.shiftKey, ev.ctrlKey || ev.metaKey);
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
          this.setSelection([{ kind: 'token', id: hit.id }]);
          return;
        }
        this.setSelection([{ kind: 'token', id: hit.id }]);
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
      this.onPointerMoved?.(world);
      if (this.soundPreview) this.hearAgain();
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

      if (this.placingFrom) {
        const { kind, at, screen: from } = this.placingFrom;
        // A sound needs half a square, so that a click does not leave one behind
        const far = kind === 'sound' && Math.hypot(world.x - at.x, world.y - at.y);
        const shortest = this.currentGrid.size / 2;
        if (Math.hypot(screen.x - from.x, screen.y - from.y) < OBJECT_DRAG_PX) return;
        if (far !== false && far < shortest) return;
        this.placingFrom = null;
        const elevation = this.levels.getActiveLevel()?.bottom ?? 0;
        if (kind === 'sound') {
          const created = this.addSound({ ...at, elevation });
          this.placingSoundId = created.id;
          this.selectObject({ kind: 'sound', id: created.id });
        } else {
          const created = this.addLight({
            ...at,
            elevation,
            ...(kind === 'darkness'
              ? {
                  config: {
                    negative: true,
                    color: '#110a24',
                    alpha: 0.85,
                    darknessRank: 2,
                    animation: { type: 'roiling', speed: 4, intensity: 4, reverse: false },
                  },
                }
              : {}),
          });
          this.placingLightId = created.id;
          this.selectObject({ kind: 'light', id: created.id });
        }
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

      if (this.objectDrag) {
        this.dragObjects(world, screen, ev.shiftKey);
        return;
      }

      if (this.objectResize) {
        this.resizeObject(world, ev.shiftKey, ev.altKey);
        return;
      }

      if (this.objectMarquee) {
        this.objectMarquee.end = world;
        this.scheduler.markDirty();
        return;
      }

      if (this.drawDraftPoints.length > 0 && this.toolMode === 'drawPolygon') {
        this.scheduler.markDirty();
      }
      if (this.regionDraftPoints.length > 0) this.scheduler.markDirty();

      if (this.drawShapeStart) {
        this.drawShapeCurrent = snapPoint(world, ev.shiftKey);
        this.scheduler.markDirty();
        return;
      }

      if (this.tileDraftStart && this.toolMode === 'tilePlace') {
        this.tileDraftCurrent = snapPoint(world, ev.shiftKey);
        this.scheduler.markDirty();
        return;
      }

      if (this.regionDraft) {
        const { screen: from, region } = this.regionDraft;
        if (!region && Math.hypot(screen.x - from.x, screen.y - from.y) < OBJECT_DRAG_PX) return;
        this.drawRegion(world, { free: ev.shiftKey, even: ev.altKey });
        return;
      }

      if (this.regionHandle) {
        this.dragRegionHandle(world, ev.shiftKey, ev.ctrlKey || ev.metaKey);
        return;
      }

      if (this.toolMode === 'ruler' && this.ruler.isActive) {
        this.ruler.updateDestination(world);
        this.scheduler.markDirty();
        return;
      }

      if (this.regionPlacement) {
        this.regionPlacement.move(world, this.currentGrid, {
          free: ev.shiftKey,
          freeTurn: ev.ctrlKey || ev.metaKey,
        });
        this.scheduler.markDirty();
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
        if (this.isPaintingFog) this.paintFog(world);
        this.scheduler.markDirty();
        return;
      }

      if (this.draggingWallVertex) {
        const { point } = snapWallPoint(world, [], {
          snapToGrid: !ev.shiftKey,
          grid: this.currentGrid,
          gridStep: this.snapStep(this.currentGrid.size),
        });
        this.moveWallVertex(point);
        return;
      }

      if (this.wallDraft) {
        this.moveWallEnd(world, ev.shiftKey);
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
        this.tokens.updateDrag(world, ev.shiftKey);
        if (this.ruler.isActive) {
          this.ruler.updateDestination(world, this.dragElevation);
        }
        return;
      }

      if (this.isMarqueeSelecting || this.isTargetMarqueeSelecting) {
        this.tokens.updateMarquee(world);
        return;
      }

      const hoveredNote = this.noteRenderer.hitTestNote(this.shownNotes(), world);
      if ((hoveredNote?.id ?? null) !== this.hoveredNoteId) {
        this.hoveredNoteId = hoveredNote?.id ?? null;
        this.onNoteHover?.(
          hoveredNote
            ? buildNotePreview(hoveredNote, this.journalsById, this.getCanvasLabels().untitledNote)
            : null,
        );
        this.scheduler.markDirty();
      }

      const onWalls = this.isGm && this.activeLayer === 'walls';
      const hoveredDoorId = this.doorAt(world)?.id ?? null;
      const hoveredWallId = onWalls
        ? (this.wallRenderer.hitTestWall(this.walls, world, zoomUiScale)?.id ?? null)
        : null;
      if (hoveredDoorId !== this.hoveredDoorId || hoveredWallId !== this.hoveredWallId) {
        this.hoveredDoorId = hoveredDoorId;
        this.hoveredWallId = hoveredWallId;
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
          // The last corner of a polygon is taken back
          const corners =
            this.drawDraftPoints.length > 0 ? this.drawDraftPoints : this.regionDraftPoints;
          if (corners.length > 0) {
            corners.pop();
            this.scheduler.markDirty();
            return;
          }
          const hit = ev.shiftKey
            ? this.hitTestSceneObject(this.rightDownWorld)
            : this.hitTestInteractive(this.rightDownWorld);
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
          if (isDoubleRmb && hit && !ev.shiftKey) {
            this.lastRightClickAt = 0;
            this.onObjectDoubleRightClick?.(hit);
            return;
          }

          // A right click on one of several selected objects works with all of them
          if (hit?.kind === 'token') {
            const several =
              this.tokens.getSelectedIds().length > 1 &&
              this.tokens.getSelectedIds().includes(hit.id);
            if (!several && this.tokens.canControlToken(hit.id)) this.selectObject(hit);
          } else if (hit && !this.isObjectSelected(hit)) {
            // Lights and sounds are only switched on and off by it
            const switches = hit.kind === 'light' || hit.kind === 'sound';
            if (ev.shiftKey || !switches) this.selectObject(hit);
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

      if (this.finishPlacing()) return;

      if (this.draggingSoundRadius) {
        const drag = this.draggingSoundRadius;
        this.draggingSoundRadius = null;
        if (drag.moved) {
          this.onSceneMutated?.('resize:sound');
        }
        return;
      }

      this.placingFrom = null;

      if (this.objectDrag) {
        this.finishObjectDrag();
        return;
      }

      if (this.objectResize) {
        const { kind, moved } = this.objectResize;
        this.objectResize = null;
        if (moved) this.onSceneMutated?.(`resize:${kind}`);
        return;
      }

      if (this.objectMarquee) {
        this.finishObjectMarquee();
        return;
      }

      if (this.drawShapeStart && this.drawShapeCurrent) {
        const rect = normalizeRect(this.drawShapeStart, this.drawShapeCurrent);
        this.drawShapeStart = null;
        this.drawShapeCurrent = null;
        this.scheduler.markDirty();
        const isText = this.toolMode === 'drawText';
        if (Math.hypot(rect.width, rect.height) >= this.currentGrid.size / 8) {
          const id = keepDrawing({ ...this.boxDrawing(rect), ...(isText ? { text: '' } : {}) });
          if (isText) this.onWriteDrawing?.(id, true);
          return;
        }
        // A click with the text tool on a drawing is for its text
        const hit = isText ? this.hitTestLayer(this.lastPointerWorld, 'drawings') : null;
        if (hit && this.canEditObject(hit)) {
          this.selectObject(hit);
          this.onWriteDrawing?.(hit.id, false);
        }
        return;
      }

      if (this.tileDraftStart && this.tileDraftCurrent) {
        const rect = normalizeRect(this.tileDraftStart, this.tileDraftCurrent);
        this.tileDraftStart = null;
        this.tileDraftCurrent = null;
        this.scheduler.markDirty();
        if (Math.hypot(rect.width, rect.height) < this.currentGrid.size / 2) return;
        const created = this.addTile({
          x: rect.x,
          y: rect.y,
          width: Math.max(1, Math.round(rect.width)),
          height: Math.max(1, Math.round(rect.height)),
        });
        this.selectObject({ kind: 'tile', id: created.id });
        this.onSceneMutated?.('add:tile');
        return;
      }

      if (this.regionDraft) {
        const { region } = this.regionDraft;
        this.regionDraft = null;
        this.scheduler.markDirty();
        if (region) this.keepRegion(region);
        return;
      }

      if (this.regionHandle) {
        const { moved, handle } = this.regionHandle;
        this.regionHandle = null;
        if (moved) this.onSceneMutated?.(`${handle.kind}:region`);
        return;
      }

      if (this.isDrawingFreehand) {
        this.isDrawingFreehand = false;
        if (this.drawDraftPoints.length >= 2) {
          keepDrawing(lineDrawing(this.drawDraftPoints, 'freehand'));
        }
        this.drawDraftPoints = [];
        this.scheduler.markDirty();
        return;
      }

      if (this.isPaintingFog) {
        this.isPaintingFog = false;
        const painted = this.paintedFog;
        this.paintedFog = null;
        if (painted) {
          this.onFogPainted?.(this.toolMode === 'fogReveal' ? 'reveal' : 'hide', painted);
        }
        return;
      }

      if (this.draggingWallVertex) {
        const { moved } = this.draggingWallVertex;
        this.draggingWallVertex = null;
        if (moved) this.onSceneMutated?.('move:wall');
        return;
      }

      if (this.wallDraft && ev.button === 0) {
        this.finishWall(ev.ctrlKey || ev.metaKey);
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
        this.onToolStateChange?.();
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
          ...(ignoresWalls
            ? {}
            : {
                stopAt: (token, to, freeMove) =>
                  this.stopOnTheWay(token, to, freeMove, elevationDelta, action),
              }),
        });
        this.ruler.clear();
        this.dragRulerHidden = false;
        if (moves.length > 0) {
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
      if (this.areKeysBlocked()) return;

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
        if (this.toolMode === 'drawPolygon' && this.drawDraftPoints.length >= 2) {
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
        // With app-level hotkeys Escape goes through the windows of the app first
        if (!this.appHotkeys && !this.cancelWorkflow()) this.releaseObjects();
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
            this.onToolStateChange?.();
            return;
          }
          if (ev.code === 'KeyR' && !ev.shiftKey) {
            ev.preventDefault();
            this.setToolMode(this.toolMode === 'ruler' ? 'select' : 'ruler');
            this.onToolStateChange?.();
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

      // The same keys for the objects of the other layers
      if (this.activeLayer !== 'tokens' && (ev.ctrlKey || ev.metaKey)) {
        const { code, altKey: hidden, shiftKey: free } = ev;
        const done =
          code === 'KeyV'
            ? this.pasteObjects({ hidden, free }).length > 0
            : !hidden &&
              ((code === 'KeyA' && this.selectAllObjects() > 0) ||
                (code === 'KeyC' && this.copyObjects() > 0) ||
                (code === 'KeyX' && this.cutObjects() > 0));
        if (done) ev.preventDefault();
        return;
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

      if (isMoveCode && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        this.heldMoveCodes.add(ev.code);
        const held = (...codes: string[]): number =>
          codes.some((code) => this.heldMoveCodes.has(code)) ? 1 : 0;
        const dirX = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA');
        const dirY = held('ArrowDown', 'KeyS') - held('ArrowUp', 'KeyW');
        if (dirX === 0 && dirY === 0) return;
        // Canonical Foundry heading: 0° = South (+Y), 90° = West (-X), 180° = North (-Y), 270° = East (+X)
        const heading = ((Math.atan2(dirY, dirX) * 180) / Math.PI - 90 + 360) % 360;
        const selected = this.tokens
          .getSelectedIds()
          .filter((id) => this.tokens.canControlToken(id));
        const objectsDone =
          this.activeLayer !== 'tokens' &&
          (ev.shiftKey
            ? this.rotateObjects((rotation, kind) =>
                kind === 'light' || kind === 'region' ? rotation : heading,
              )
            : this.nudgeObjects(dirX, dirY));
        if (objectsDone) return;
        if (this.activeLayer !== 'tokens' || selected.length === 0) {
          // Nothing to move: the view goes there
          if (!ev.shiftKey) this.panBySquares(dirX, dirY);
          return;
        }

        // Shift+Arrows / Shift+WASD rotates selected tokens to face that direction (1-to-1 Foundry!)
        if (ev.shiftKey) {
          let rotated = false;
          for (const id of selected) {
            const doc = this.tokens.getToken(id);
            if (!doc || doc.locked) continue;
            if (this.tokens.rotateToken(id, heading, false)) rotated = true;
          }
          if (rotated) {
            this.scheduleVisibilityRecompute();
            this.scheduler.markDirty();
            this.onSceneMutated?.('rotate:token');
          }
          return;
        }

        if (this.gamePaused && !this.isGm) return;
        const step = this.currentGrid.size;
        void this.stepTokens(selected, dirX * step, dirY * step);
        this.syncAnimationLeases();
        this.scheduler.markDirty();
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

  /** The arrows with nothing selected move the view by a square. */
  private panBySquares(dirX: number, dirY: number): void {
    const { size } = this.currentGrid;
    const { x, y } = this.camera.getState();
    this.camera.flyTo({ x: x + dirX * size, y: y + dirY * size, durationMs: 100 });
    this.syncAnimationLeases();
    this.scheduler.markDirty();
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
        ...this.terrainOptions(token.id, token.movementAction),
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
        if (blocked) return null;
        return this.regionStop(doc, [doc, { ...doc, ...step }], doc.movementAction) ? null : step;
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

  /** Where a wall or a region ends the way of a token that is let go. */
  private stopOnTheWay(
    token: Readonly<TokenDocument>,
    to: Point,
    freeMove: boolean,
    elevationDelta: number,
    action: TokenMovementAction,
  ): DragStop | null {
    const wall = this.wallStop(token, to, freeMove);
    const ruler = this.ruler.isActive ? this.ruler.getWaypoints() : [];
    const first = ruler[0];
    const corners =
      wall?.waypoints ??
      (first
        ? ruler.slice(1, -1).map((p) => ({
            x: token.x + p.x - first.x,
            y: token.y + p.y - first.y,
            elevation: token.elevation + p.elevation - first.elevation,
          }))
        : []);
    const end = wall ?? { ...to, elevation: token.elevation + elevationDelta };
    const { x, y, elevation } = token;
    return this.regionStop(token, [{ x, y, elevation }, ...corners, end], action) ?? wall;
  }

  private regionStop(
    token: Readonly<TokenDocument>,
    path: readonly PathPoint[],
    action: TokenMovementAction,
  ): DragStop | null {
    const ground = { grid: this.currentGrid, walls: this.walls, regions: [...this.regions.list()] };
    return this.regionWatch.stopOnTheWay(ground, token, path, { action, isGm: this.isGm });
  }

  /** The same for a token that is still held over the scene; `null` for all others. */
  private wallStopOfDragged(token: Readonly<TokenDocument>): DragStop | null {
    const to = this.tokens.getDragPreview(token.id);
    if (!to || (this.isGm && this.unconstrainedMovement)) return null;
    return this.wallStop(token, to, true);
  }
}
