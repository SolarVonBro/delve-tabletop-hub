import {
  ColorMatrixFilter,
  Container,
  Graphics,
  GraphicsContext,
  Matrix,
  Mesh,
  MeshGeometry,
  RenderTexture,
  Sprite,
  State,
  type ColorMatrix,
  type Renderer,
  type Shader,
} from 'pixi.js';
import type {
  AmbientLightDocument,
  PerformanceProfile,
  SceneAmbience,
  SceneDocument,
} from '@delve/shared';
import { releaseTexture } from '../assets/releaseTexture.js';
import type { SeenAreas } from '../fog/index.js';
import type { GridConfig } from '../grid/index.js';
import { clamp, parseHexColor, type Bounds, type Point } from '../math/index.js';
import { headingDegToMathRad, type ComputedLightPolygon } from '../vision/index.js';
import {
  LIGHT_ANIMATION_IDS,
  colorationBlendMode,
  colorationUsesBackdrop,
  createBackdropLightShaderInstance,
  createLightShaderInstance,
  profileToShaderQuality,
  resolveColorationTechnique,
  triangulateVisibilityFan,
  type LightShaderInstance,
} from './lightShaders.js';
import {
  ambienceAt,
  ambientColor,
  sceneColorMatrix,
  type GlobalLight,
  type Rgb,
} from './ambience.js';
import { stepSoundPulse, type ResolvedLightSource, type SoundLevels } from './lightingSystem.js';

export type LightHandleKind = 'dim' | 'bright' | 'rotation';

export interface LightHandleHit {
  light: AmbientLightDocument;
  handle: LightHandleKind;
}

export interface LightHandlePositions {
  dim: Point;
  bright: Point;
  rotation: Point | null;
  dimPx: number;
  brightPx: number;
}

/** Look of what a token sees without light (Token Config, Vision tab). */
export interface DarkvisionAppearance {
  color: string | null;
  attenuation: number;
  brightness: number;
  saturation: number;
  contrast: number;
}

export interface ViewerVisionLightingState {
  hasLowLightVision: boolean;
  hasDarkvision: boolean;
  darkvisionRangePx: number;
  /** Live vision polygons of darkvision-capable observer token(s). */
  darkvisionPolygons: ReadonlyArray<{
    origin: Point;
    elevation: number;
    radiusPx: number;
    polygon: Float32Array;
    appearance?: DarkvisionAppearance;
  }>;
}

export interface LightingRenderInput {
  renderer: Renderer | null;
  viewportWidth: number;
  viewportHeight: number;
  stageTransform: { x: number; y: number; scale: number };
  sceneWidth: number;
  sceneHeight: number;
  grid: GridConfig;
  visibleBounds: Bounds;
  globalDarkness: number;
  /** The light over the whole scene; `null` while it does not shine. */
  globalLight: GlobalLight | null;
  environment: SceneDocument['environment'];
  /** Regions that are lighter or darker than the scene; the later one covers the earlier. */
  darkAreas?: readonly DarkArea[];
  sources: readonly ResolvedLightSource[];
  ambientLights?: readonly AmbientLightDocument[];
  selectedIds?: ReadonlySet<string>;
  showLightControls?: boolean;
  zoomIndependentScale?: number;
  polygonsById: ReadonlyMap<string, ComputedLightPolygon>;
  profile: PerformanceProfile;
  timeMs: number;
  /** What the lights that beat with the sound hear; `null` in silence. */
  soundLevels?: SoundLevels | null;
  isGm: boolean;
  gmVisionPreview?: boolean;
  /** The GM asked for a lit scene (PF2e "GM Vision"). */
  gmVision?: boolean;
  /** What the viewer sees now: no light shows outside of it. `null` when the whole scene is seen. */
  seen?: SeenAreas | null;
  viewerVision?: ViewerVisionLightingState;
  /** Layers under the light in drawing order (map, tiles, tokens): coloration techniques react to them. */
  backdropLayers?: readonly Container[];
  /** False when nothing on those layers changed since the last frame (only light animations advance). */
  backdropChanged?: boolean;
  /** Roofs that light from below does not reach. */
  roofs?: LightCover | null;
}

export interface DarkArea {
  /** Another object whenever the region or the walls around it change. */
  key: object;
  darkness: number;
  /** The light over the whole scene, if it shines at this darkness. */
  globalLight: GlobalLight | null;
  /** The area in plain white. */
  paint: () => Container;
}

/** Closed roofs in the view, the lowest first: each is drawn in the red of its number, from 1 on. */
export interface LightCover {
  stage: Container;
  elevations: readonly number[];
}

interface LightMeshEntry {
  geometry: MeshGeometry;
  polygonRef: Float32Array | null;
  lastRadius: number;
  lastOriginX: number;
  lastOriginY: number;
  illumShader: LightShaderInstance;
  colorShader: LightShaderInstance;
  /** Coloration shader with the backdrop texture; made for the first light that needs it. */
  backdropShader: LightShaderInstance | null;
  illumMesh: Mesh<MeshGeometry, Shader>;
  colorMesh: Mesh<MeshGeometry, Shader>;
  seed: number;
  /** Where a light that beats with the sound is now (0..1), and since when. */
  pulse: number;
  pulseAt: number;
}

interface DarkvisionMeshEntry {
  geometry: MeshGeometry;
  polygonRef: Float32Array | null;
  shader: LightShaderInstance;
  mesh: Mesh<MeshGeometry, Shader>;
}

const SILENCE: SoundLevels = { low: 0, mid: 0, high: 0 };

function hexToRgb01(hex: string, fallback = 0xffcf86): [number, number, number] {
  const n = parseHexColor(hex, fallback);
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
}

/**
 * Token sight settings as shader values. The schema defaults (attenuation 0.1, brightness 0) give the
 * standard moonlight look.
 */
export function resolveDarkvisionUniforms(appearance?: DarkvisionAppearance): {
  rgb: [number, number, number];
  attenuation: number;
  luminosity: number;
  saturation: number;
  contrast: number;
} {
  const a = appearance ?? {
    color: null,
    attenuation: 0.1,
    brightness: 0,
    saturation: -1,
    contrast: 0,
  };
  return {
    rgb: a.color ? hexToRgb01(a.color) : [0.56, 0.62, 0.72],
    attenuation: clamp(0.5 + (a.attenuation - 0.1) * 0.55, 0, 1),
    luminosity: clamp(0.35 + a.brightness * 0.65, -1, 1),
    // A chosen vision colour would be lost in the default monochrome
    saturation: a.color ? Math.max(0, a.saturation) : a.saturation,
    contrast: a.contrast,
  };
}

function unitsToPx(units: number, grid: GridConfig): number {
  if (units <= 0) return 0;
  return (units / Math.max(0.1, grid.distance)) * grid.size;
}

/** Resolution of the lightmap and the backdrop copy relative to the viewport. */
function lightmapScale(profile: PerformanceProfile): number {
  return profile === 'ultra' ? 1.0 : profile === 'balanced' ? 0.65 : 0.5;
}

const GLOBAL_LIGHT_ID = 'global-light';

/** Full darkness as a player sees it, as the GM does, and with "GM Vision" (PF2e: `#d1ccff`). */
const NIGHT: Record<'player' | 'gm' | 'gmVision', Rgb> = {
  player: [0.093, 0.107, 0.187],
  gm: [0.45, 0.48, 0.587],
  gmVision: [1, 1, 1],
};

function hashIdSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000;
}

/**
 * Computes world coordinates for interactive light resize/rotation handles on the Lighting layer.
 * Dim handle sits on the East rim, Bright on the South rim (so they never collide even when bright === dim),
 * and Rotation sits along the cone direction when `angle < 360`.
 */
export function computeLightHandlePositions(
  light: AmbientLightDocument,
  grid: GridConfig,
): LightHandlePositions {
  const dimPx = unitsToPx(light.config.dim, grid);
  const brightPx = unitsToPx(light.config.bright, grid);
  const dimHandleDist = Math.max(28, dimPx);
  const brightHandleDist = Math.max(24, brightPx);

  let rotation: Point | null = null;
  if (light.config.angle > 0 && light.config.angle < 359.5) {
    const rad = headingDegToMathRad(light.rotation);
    const rotDist = Math.max(38, Math.max(dimPx, brightPx) * 0.72);
    rotation = {
      x: light.x + Math.cos(rad) * rotDist,
      y: light.y + Math.sin(rad) * rotDist,
    };
  }

  return {
    dim: { x: light.x + dimHandleDist, y: light.y },
    bright: { x: light.x, y: light.y + brightHandleDist },
    rotation,
    dimPx,
    brightPx,
  };
}

/**
 * PixiJS v8 Dual-Channel Foundry VTT Lighting Engine (`Illumination` + `Coloration` + `Darkness`).
 *
 * - Each light renders a star-shaped triangle fan clipped strictly by its wall visibility polygon,
 *   using exact Euclidean polar UVs for silky radial `bright -> dim` falloff, cone feathering, and
 *   all 23 Foundry VTT procedural GPU animations (both WebGL2 GLSL and WebGPU WGSL!).
 * - Pass 1 (`Illumination`): renders ambient darkness + light illumination + true darkness into a
 *   viewport-sized `RenderTexture` and multiplies it onto the battlemap (`blendMode: 'multiply'`).
 * - Pass 2 (`Coloration`): renders animated color patterns / glows directly over illuminated areas
 *   with the light's Foundry coloration technique, and ominous void shaders for negative darkness
 *   sources. Techniques that react to the scene sample a copy of the layers below the light; the copy is
 *   drawn only while such a light is in view, and again only when those layers or the camera changed.
 * - Strictly honors `PerformanceProfile`:
 *   - `ultra`: 1.0x lightmap RT, full multi-octave shaders, up to 60 FPS only while animated light is in view.
 *   - `balanced`: 0.65x lightmap RT, simplified 1-octave shaders, capped 30 FPS while animated light is in view.
 *   - `eco`: no backdrop copy (the blend unit weighs the colour by the scene), 0.5x lightmap RT, smooth static radial gradient with ZERO animation loop (0% idle GPU/CPU!).
 */
export class LightingLayerRenderer {
  public readonly view: Container;
  /** Control pins & resize/rotation handles — mounted on `interface` layer so GM sees them above fog/darkness. */
  public readonly controlsView: Container;

  private readonly illuminationStage: Container;
  private readonly illuminationSprite: Sprite;
  private readonly colorationView: Container;
  private readonly controlsGraphics: Graphics;

  private illuminationRT: RenderTexture | null = null;
  private rtWidth = 0;
  private rtHeight = 0;
  private readonly rtMatrix = new Matrix();

  private backdropRT: RenderTexture | null = null;
  private backdropStale = true;
  private readonly backdropMatrix = new Matrix();

  /** The roofs in the view. It keeps its source, so the shaders stay bound to it. */
  private readonly coverRT = RenderTexture.create({
    width: 2,
    height: 2,
    resolution: 1,
    dynamic: true,
  });
  private readonly coverMatrix = new Matrix();

  /** The lights in the lightmap and their colours; the darkness lies beside them, as it is always shown. */
  private readonly lights = new Container({
    label: 'delve-illumination-lights',
    sortableChildren: true,
    zIndex: -1,
  });
  private readonly lightColors = new Container({
    label: 'delve-coloration-lights',
    sortableChildren: true,
    zIndex: -1,
  });
  private readonly darkAreas = new Container({ label: 'delve-dark-areas', zIndex: -2 });
  private darkAreaNodes = new Map<object, Container>();
  private readonly seenContext = new GraphicsContext();
  private readonly seenMasks = new Map([
    [this.lights, new Graphics(this.seenContext)],
    [this.lightColors, new Graphics(this.seenContext)],
  ]);
  private lastSeen: SeenAreas | null = null;

  private readonly entries = new Map<string, LightMeshEntry>();
  private readonly darkvisionEntries: DarkvisionMeshEntry[] = [];
  /** The scene as the area of the global light. */
  private wholeScene: ComputedLightPolygon | null = null;
  private sceneFilter: ColorMatrixFilter | null = null;
  private sceneFilterKey = '';

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-lighting-layer';

    this.illuminationStage = new Container();
    this.illuminationStage.label = 'delve-illumination-stage';
    this.illuminationStage.sortableChildren = true;

    this.illuminationSprite = new Sprite();
    this.illuminationSprite.label = 'delve-illumination-multiply';
    this.illuminationSprite.blendMode = 'multiply';
    this.illuminationSprite.visible = false;

    this.colorationView = new Container();
    this.colorationView.label = 'delve-coloration-layer';
    this.colorationView.sortableChildren = true;

    this.illuminationStage.addChild(this.darkAreas, this.lights, this.seenMasks.get(this.lights)!);
    this.colorationView.addChild(this.lightColors, this.seenMasks.get(this.lightColors)!);
    this.view.addChild(this.illuminationSprite, this.colorationView);

    this.controlsView = new Container();
    this.controlsView.label = 'delve-lighting-controls';
    this.controlsGraphics = new Graphics();
    this.controlsView.addChild(this.controlsGraphics);
  }

  hitTestLight(
    lights: readonly AmbientLightDocument[],
    worldPoint: Point,
    options: { isGm: boolean; zoomIndependentScale: number },
  ): AmbientLightDocument | null {
    if (!options.isGm) return null;
    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    const radius = 16 * scale;
    for (let i = lights.length - 1; i >= 0; i--) {
      const light = lights[i]!;
      if (Math.hypot(worldPoint.x - light.x, worldPoint.y - light.y) <= radius) {
        return light;
      }
    }
    return null;
  }

  /**
   * Hit-tests draggable dim/bright/rotation handles for the currently selected light on the Lighting layer.
   */
  hitTestLightHandle(
    lights: readonly AmbientLightDocument[],
    selectedLightId: string | null,
    worldPoint: Point,
    grid: GridConfig,
    options: { isGm: boolean; zoomIndependentScale: number },
  ): LightHandleHit | null {
    if (!options.isGm || !selectedLightId) return null;
    const light = lights.find((l) => l.id === selectedLightId);
    if (!light) return null;
    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    const hitR = 13 * scale;
    const pos = computeLightHandlePositions(light, grid);

    if (
      pos.rotation &&
      Math.hypot(worldPoint.x - pos.rotation.x, worldPoint.y - pos.rotation.y) <= hitR
    ) {
      return { light, handle: 'rotation' };
    }
    if (Math.hypot(worldPoint.x - pos.dim.x, worldPoint.y - pos.dim.y) <= hitR) {
      return { light, handle: 'dim' };
    }
    if (Math.hypot(worldPoint.x - pos.bright.x, worldPoint.y - pos.bright.y) <= hitR) {
      return { light, handle: 'bright' };
    }
    return null;
  }

  /** Painted once for each version of a region; its colour follows the darkness of the scene. */
  private paintDarkAreas(
    areas: readonly DarkArea[],
    colorAt: (darkness: number, globalLight: GlobalLight | null) => Rgb,
  ): void {
    const known = this.darkAreaNodes;
    this.darkAreaNodes = new Map();
    this.darkAreas.removeChildren();
    for (const { key, darkness, globalLight, paint } of areas) {
      const node = known.get(key) ?? paint();
      known.delete(key);
      const [r, g, b] = colorAt(clamp(darkness, 0, 1), globalLight);
      const channel = (value: number): number => Math.round(value * 255);
      node.tint = (channel(r) << 16) | (channel(g) << 8) | channel(b);
      this.darkAreaNodes.set(key, node);
      this.darkAreas.addChild(node);
    }
    for (const gone of known.values()) gone.destroy({ children: true });
  }

  /** Somebody with a torch behind a wall must not give themselves away in the explored part of the map. */
  private keepLightsWithin(seen: SeenAreas | null): void {
    if (seen === this.lastSeen) return;
    this.lastSeen = seen;
    const outlines = seen ? [...seen.open, ...seen.lit.flatMap(({ sight }) => sight)] : [];
    this.seenContext.clear();
    for (const outline of outlines) {
      if (outline.length >= 6) this.seenContext.poly(Array.from(outline)).fill(0xffffff);
    }
    for (const [container, mask] of this.seenMasks) {
      container.visible = !seen || outlines.length > 0;
      container.mask = outlines.length > 0 ? mask : null;
    }
  }

  render(input: LightingRenderInput): void {
    this.controlsGraphics.clear();

    const quality = profileToShaderQuality(input.profile);
    const timeSec = input.timeMs / 1000;
    const lowLight = Boolean(input.viewerVision?.hasLowLightVision);
    const activeIds = new Set<string>();
    let hasNegativeVisible = false;
    const darknessLevel = clamp(input.globalDarkness, 0, 1);
    const canSampleBackdrop =
      quality > 0 &&
      input.renderer !== null &&
      input.viewportWidth > 0 &&
      input.viewportHeight > 0 &&
      Boolean(input.backdropLayers?.some((layer) => layer.visible));
    if (!canSampleBackdrop) this.releaseBackdrop();
    if (input.backdropChanged !== false) this.backdropStale = true;
    let backdropNeeded = false;
    let order = 0;
    const ambience = ambienceAt(input.environment, darknessLevel);
    this.colorScene(input, ambience);
    this.keepLightsWithin(input.seen ?? null);
    const globalLight = this.globalLightSource(input);
    const sources = globalLight ? [globalLight, ...input.sources] : input.sources;
    const roofs = this.renderCover(input);
    const { x: viewX, y: viewY, scale: viewScale } = input.stageTransform;
    const view = [
      Math.max(0.01, viewScale) / input.viewportWidth,
      Math.max(0.01, viewScale) / input.viewportHeight,
      viewX / input.viewportWidth,
      viewY / input.viewportHeight,
    ];
    /** How many roofs the light of this elevation reaches, and whether there are any. */
    const coverOf = (elevation: number): [number, number] => [
      roofs.filter((roof) => roof <= elevation).length,
      roofs.length > 0 ? 1 : 0,
    ];

    // 1. Update Darkvision moonlight meshes (drawn onto Illumination RT before regular lights)
    const dvList = input.viewerVision?.hasDarkvision ? input.viewerVision.darkvisionPolygons : [];
    for (let i = 0; i < dvList.length; i++) {
      const dv = dvList[i]!;
      if (dv.polygon.length < 6 || dv.radiusPx <= 0) continue;
      const entry = this.getOrCreateDarkvisionEntry(i);
      this.syncMeshGeometry(
        entry.geometry,
        entry.polygonRef,
        dv.polygon,
        dv.origin.x,
        dv.origin.y,
        dv.radiusPx,
      );
      entry.polygonRef = dv.polygon;
      const look = resolveDarkvisionUniforms(dv.appearance);
      entry.shader.uLightColor.set([...look.rgb, 0.85]);
      entry.shader.uLightRadii.set([0.75, look.attenuation, look.luminosity, 0]);
      entry.shader.uLightColorMod.set([look.saturation, look.contrast, 0, 0]);
      entry.shader.uLightAnim.set([0, 0, 0, 0]);
      entry.shader.uLightAnimExtra.set([1, 0, 0, 1]);
      entry.shader.uLightCone.set([-1, 0, -1, 0]);
      entry.shader.uLightTechnique.set([0, 0, ...coverOf(dv.elevation)]);
      entry.shader.uLightView.set(view);
      entry.shader.uniforms.update();
      entry.mesh.visible = true;
      entry.mesh.zIndex = i;
      if (entry.mesh.parent !== this.lights) this.lights.addChild(entry.mesh);
    }
    for (let i = dvList.length; i < this.darkvisionEntries.length; i++) {
      this.darkvisionEntries[i]!.mesh.visible = false;
    }

    // 2. Sync per-light GPU Meshes & Uniforms (only visible sources inside camera viewport)
    for (const src of sources) {
      const computed = src === globalLight ? this.wholeScene : input.polygonsById.get(src.id);
      if (!computed || computed.polygon.length < 6) continue;

      if (
        computed.bounds.maxX < input.visibleBounds.minX ||
        computed.bounds.minX > input.visibleBounds.maxX ||
        computed.bounds.maxY < input.visibleBounds.minY ||
        computed.bounds.minY > input.visibleBounds.maxY
      ) {
        continue;
      }

      activeIds.add(src.id);
      if (src.negative) hasNegativeVisible = true;

      const entry = this.getOrCreateLightEntry(src.id);
      const geomChanged =
        entry.polygonRef !== computed.polygon ||
        Math.abs(entry.lastRadius - src.radius) > 0.25 ||
        Math.abs(entry.lastOriginX - src.x) > 0.25 ||
        Math.abs(entry.lastOriginY - src.y) > 0.25;

      if (geomChanged) {
        this.syncMeshGeometry(
          entry.geometry,
          entry.polygonRef,
          computed.polygon,
          src.x,
          src.y,
          src.radius,
        );
        entry.polygonRef = computed.polygon;
        entry.lastRadius = src.radius;
        entry.lastOriginX = src.x;
        entry.lastOriginY = src.y;
      }

      const [r, g, b] = hexToRgb01(src.color, src.negative ? 0x090616 : 0xffcf86);
      const rawBrightRatio = src.radius > 0 ? clamp(src.brightPx / src.radius, 0, 1) : 0;
      const effectiveBrightRatio =
        !src.negative && lowLight ? clamp(Math.max(rawBrightRatio, 0.92), 0, 1) : rawBrightRatio;

      const isCone = src.angle > 0 && src.angle < 359.5;
      const halfConeRad = isCone ? (src.angle * 0.5 * Math.PI) / 180 : Math.PI;
      const coneRad = headingDegToMathRad(src.rotation);
      const coneCos = isCone ? Math.cos(halfConeRad) : -1;
      const dirX = Math.cos(coneRad);
      const dirY = Math.sin(coneRad);

      const animId = LIGHT_ANIMATION_IDS[src.animation.type] ?? 0;
      const dirSign = src.animation.reverse ? -1 : 1;
      let anim: [number, number, number, number] = [
        timeSec,
        animId,
        src.animation.speed,
        src.animation.intensity,
      ];
      if (src.animation.type === 'reactivepulse') {
        const step = Math.min(0.25, timeSec - entry.pulseAt);
        entry.pulse = stepSoundPulse(
          entry.pulse,
          input.soundLevels ?? SILENCE,
          src.animation,
          // In silence no more frames come, so it goes to rest at once
          input.soundLevels ? step : Infinity,
        );
        entry.pulseAt = timeSec;
        anim = [entry.pulse, animId, 1, 1];
      }

      const cover = coverOf(src === globalLight ? Infinity : src.elevation);

      // The sources come sorted, the strongest last
      const sortKey = dvList.length + order;

      // Update Illumination / Darkness pass mesh
      const illumPassMode = src.negative ? 2 : 0;
      entry.illumMesh.blendMode = src.negative ? 'normal' : 'screen';
      entry.illumMesh.zIndex = sortKey;
      // What the global light gives is in the colour the lightmap is cleared with
      entry.illumMesh.visible = src !== globalLight;
      const illumParent = src.negative ? this.illuminationStage : this.lights;
      if (entry.illumMesh.parent !== illumParent) illumParent.addChild(entry.illumMesh);

      entry.illumShader.uLightColor.set([
        r,
        g,
        b,
        src.negative
          ? clamp(src.alpha * (input.isGm && !input.gmVisionPreview ? 0.82 : 0.98), 0.35, 0.98)
          : src.alpha,
      ]);
      entry.illumShader.uLightRadii.set([
        effectiveBrightRatio,
        src.attenuation,
        src.luminosity,
        src.shadows,
      ]);
      entry.illumShader.uLightColorMod.set([src.saturation, src.contrast, illumPassMode, quality]);
      entry.illumShader.uLightAnim.set(anim);
      entry.illumShader.uLightAnimExtra.set([dirSign, src.negative ? 1 : 0, entry.seed, 0]);
      entry.illumShader.uLightCone.set([coneCos, dirX, dirY, isCone ? 1 : 0]);
      entry.illumShader.uLightTechnique.set([0, 0, ...cover]);
      entry.illumShader.uLightView.set(view);
      entry.illumShader.uniforms.update();

      // Update Coloration pass mesh (animated color patterns & glowing aura on scene)
      const colorPassMode = src.negative ? 2 : 1;
      const technique = resolveColorationTechnique(src.coloration);
      const useBackdrop = canSampleBackdrop && !src.negative && colorationUsesBackdrop(technique);
      entry.colorMesh.blendMode = src.negative
        ? 'normal'
        : colorationBlendMode(technique, useBackdrop);
      entry.colorMesh.zIndex = sortKey;
      // Natural Light has no effect in daylight
      entry.colorMesh.visible =
        src.alpha > 0.01 && (src.negative || technique !== 10 || darknessLevel > 0.005);
      if (useBackdrop && entry.colorMesh.visible) backdropNeeded = true;
      const colorShader = useBackdrop ? this.getBackdropShader(entry, input) : entry.colorShader;
      if (entry.colorMesh.shader !== colorShader.shader) {
        entry.colorMesh.shader = colorShader.shader;
      }
      const colorParent = src.negative ? this.colorationView : this.lightColors;
      if (entry.colorMesh.parent !== colorParent) colorParent.addChild(entry.colorMesh);

      colorShader.uLightColor.set([
        r,
        g,
        b,
        src.negative
          ? clamp(src.alpha * (input.isGm && !input.gmVisionPreview ? 0.55 : 0.88), 0.2, 0.92)
          : src.alpha,
      ]);
      colorShader.uLightRadii.set([
        effectiveBrightRatio,
        src.attenuation,
        src.luminosity,
        src.shadows,
      ]);
      colorShader.uLightColorMod.set([src.saturation, src.contrast, colorPassMode, quality]);
      colorShader.uLightAnim.set(anim);
      colorShader.uLightAnimExtra.set([dirSign, src.negative ? 1 : 0, entry.seed, 0]);
      colorShader.uLightCone.set([coneCos, dirX, dirY, isCone ? 1 : 0]);
      colorShader.uLightTechnique.set([technique, darknessLevel, ...cover]);
      colorShader.uLightView.set(view);
      colorShader.uniforms.update();

      order += 1;
    }

    if (backdropNeeded) this.renderBackdrop(input);

    // Hide off-screen cached lights and prune deleted ones
    const knownSourceIds = new Set(sources.map((s) => s.id));
    for (const [id, entry] of this.entries.entries()) {
      if (!knownSourceIds.has(id)) {
        entry.illumMesh.parent?.removeChild(entry.illumMesh);
        entry.colorMesh.parent?.removeChild(entry.colorMesh);
        entry.illumMesh.destroy({ children: false });
        entry.colorMesh.destroy({ children: false });
        entry.backdropShader?.shader.destroy();
        entry.geometry.destroy(true);
        this.entries.delete(id);
      } else if (!activeIds.has(id)) {
        entry.illumMesh.visible = false;
        entry.colorMesh.visible = false;
      }
    }

    // 3. Render Illumination Lightmap RenderTexture & position multiply sprite over camera viewport
    const gmOverview = input.isGm && !input.gmVisionPreview;
    const night = input.gmVision ? 'gmVision' : gmOverview ? 'gm' : 'player';
    const ambientAt = (darkness: number, globalLight: GlobalLight | null): Rgb => {
      const look = ambienceAt(input.environment, darkness);
      return ambientColor({
        darkness,
        globalLight,
        ambience:
          night === 'gmVision' ? { ...look, luminosity: Math.max(0, look.luminosity) } : look,
        night: NIGHT[night],
      });
    };
    const ambient = ambientAt(darknessLevel, input.globalLight);
    const darkAreas = input.darkAreas ?? [];
    this.paintDarkAreas(darkAreas, ambientAt);

    const needsIlluminationPass =
      Boolean(input.renderer) &&
      input.viewportWidth > 0 &&
      input.viewportHeight > 0 &&
      (ambient.some((channel) => channel < 0.995) ||
        hasNegativeVisible ||
        dvList.length > 0 ||
        darkAreas.length > 0);

    if (needsIlluminationPass && input.renderer) {
      const rtScale = lightmapScale(input.profile);
      const targetW = Math.max(2, Math.round(input.viewportWidth * rtScale));
      const targetH = Math.max(2, Math.round(input.viewportHeight * rtScale));

      if (!this.illuminationRT || this.rtWidth !== targetW || this.rtHeight !== targetH) {
        // Resized, not replaced: Pixi's batches still hold the texture of the last frame
        if (this.illuminationRT) {
          this.illuminationRT.resize(targetW, targetH);
        } else {
          this.illuminationRT = RenderTexture.create({
            width: targetW,
            height: targetH,
            resolution: 1,
            // Without it the texture keeps the frame of its first size
            dynamic: true,
          });
          this.illuminationSprite.texture = this.illuminationRT;
        }
        this.rtWidth = targetW;
        this.rtHeight = targetH;
      }

      const { x: tx, y: ty, scale: s } = input.stageTransform;
      const safeScale = Math.max(0.01, s);
      this.rtMatrix.set(safeScale * rtScale, 0, 0, safeScale * rtScale, tx * rtScale, ty * rtScale);

      input.renderer.render({
        container: this.illuminationStage,
        target: this.illuminationRT,
        clear: true,
        clearColor: [...ambient, 1],
        transform: this.rtMatrix,
      });

      this.illuminationSprite.x = -tx / safeScale;
      this.illuminationSprite.y = -ty / safeScale;
      this.illuminationSprite.width = input.viewportWidth / safeScale;
      this.illuminationSprite.height = input.viewportHeight / safeScale;
      this.illuminationSprite.visible = true;
    } else {
      this.illuminationSprite.visible = false;
    }

    // 4. Interactive GM light & darkness control pins + draggable dim/bright/rotation handles
    // Rendered STRICTLY on the Lighting layer!
    if (
      input.isGm &&
      input.showLightControls &&
      input.ambientLights &&
      input.ambientLights.length > 0
    ) {
      this.renderLightControls(
        input.ambientLights,
        input.selectedIds ?? new Set(),
        input.grid,
        clamp(input.zoomIndependentScale ?? 1, 0.5, 2.5),
      );
    }
  }

  private renderLightControls(
    lights: readonly AmbientLightDocument[],
    selectedIds: ReadonlySet<string>,
    grid: GridConfig,
    scale: number,
  ): void {
    const g = this.controlsGraphics;

    for (const light of lights) {
      const selected = selectedIds.has(light.id);
      const color = light.config.negative ? 0x8d6bf2 : parseHexColor(light.config.color, 0xc9b07a);
      const pos = computeLightHandlePositions(light, grid);

      // Subtle dim outline for all lights on lighting layer; full interactive rings + handles for selected light
      if (pos.dimPx > 0) {
        g.circle(light.x, light.y, pos.dimPx);
        g.stroke({
          color,
          width: (selected ? 2 : 1) * scale,
          alpha: selected ? 0.72 : 0.25,
        });
      }

      if (selected) {
        if (pos.brightPx > 0) {
          g.circle(light.x, light.y, pos.brightPx);
          g.stroke({ color: 0xffe4a0, width: 1.5 * scale, alpha: 0.75 });
        }

        // Draw cone boundary guidelines if directional light
        if (light.config.angle > 0 && light.config.angle < 359.5) {
          const maxR = Math.max(40, pos.dimPx, pos.brightPx);
          const centerRad = headingDegToMathRad(light.rotation);
          const halfRad = (light.config.angle * 0.5 * Math.PI) / 180;
          g.moveTo(light.x, light.y).lineTo(
            light.x + Math.cos(centerRad - halfRad) * maxR,
            light.y + Math.sin(centerRad - halfRad) * maxR,
          );
          g.moveTo(light.x, light.y).lineTo(
            light.x + Math.cos(centerRad + halfRad) * maxR,
            light.y + Math.sin(centerRad + halfRad) * maxR,
          );
          g.stroke({ color, width: 1.5 * scale, alpha: 0.65 });
        }

        // Draggable Dim handle (East rim)
        const hr = 6.5 * scale;
        g.circle(pos.dim.x, pos.dim.y, hr);
        g.fill({ color: 0x1c1c1e, alpha: 0.95 });
        g.stroke({ color, width: 2 * scale, alpha: 0.98 });

        // Draggable Bright handle (South rim)
        g.circle(pos.bright.x, pos.bright.y, hr);
        g.fill({ color: 0xffe4a0, alpha: 0.95 });
        g.stroke({ color: 0x1c1c1e, width: 2 * scale, alpha: 0.98 });

        // Draggable Cone Rotation handle
        if (pos.rotation) {
          g.moveTo(light.x, light.y).lineTo(pos.rotation.x, pos.rotation.y);
          g.stroke({ color: 0xffffff, width: 1.5 * scale, alpha: 0.55 });
          g.circle(pos.rotation.x, pos.rotation.y, hr * 1.1);
          g.fill({ color: 0xc9b07a, alpha: 0.96 });
          g.stroke({ color: 0xffffff, width: 2 * scale, alpha: 0.98 });
        }
      }

      // Center bulb / darkness control pin
      const r = (selected ? 12 : 10) * scale;
      g.circle(light.x, light.y, r);
      g.fill({ color: 0x1c1c1e, alpha: light.hidden ? 0.45 : 0.94 });
      g.stroke({
        color: selected ? 0xffffff : color,
        width: (selected ? 3 : 2) * scale,
        alpha: light.hidden ? 0.55 : 0.96,
      });
      g.circle(light.x, light.y, r * 0.46);
      g.fill({ color, alpha: light.hidden ? 0.5 : 0.96 });
    }
  }

  /** Saturation, contrast and shadows of the map; without any the filter costs nothing. */
  private colorScene(input: LightingRenderInput, ambience: SceneAmbience): void {
    const { globalLight, backdropLayers = [] } = input;
    const look = {
      saturation: ambience.saturation + (globalLight?.saturation ?? 0),
      contrast: globalLight?.contrast ?? 0,
      shadows: ambience.shadows + (globalLight?.shadows ?? 0),
    };
    const matrix = sceneColorMatrix(look);
    const key = matrix?.map((value) => value.toFixed(3)).join() ?? '';
    if (key === this.sceneFilterKey) return;
    this.sceneFilterKey = key;
    this.backdropStale = true;
    if (matrix) {
      this.sceneFilter ??= new ColorMatrixFilter();
      this.sceneFilter.matrix = matrix as unknown as ColorMatrix;
    }
    for (const layer of backdropLayers) {
      layer.filters = matrix && this.sceneFilter ? [this.sceneFilter] : [];
    }
  }

  /** The global light as a lamp so far-reaching that the scene is all in its middle: only its colour counts. */
  private globalLightSource(input: LightingRenderInput): ResolvedLightSource | null {
    const { globalLight: light, sceneWidth, sceneHeight } = input;
    if (!light?.color || light.alpha <= 0) return null;
    const origin = { x: sceneWidth / 2, y: sceneHeight / 2 };
    const radius = Math.hypot(sceneWidth, sceneHeight) * 16;
    if (
      this.wholeScene?.bounds.maxX !== sceneWidth ||
      this.wholeScene.bounds.maxY !== sceneHeight
    ) {
      this.wholeScene = {
        id: GLOBAL_LIGHT_ID,
        polygon: new Float32Array([0, 0, sceneWidth, 0, sceneWidth, sceneHeight, 0, sceneHeight]),
        bounds: { minX: 0, minY: 0, maxX: sceneWidth, maxY: sceneHeight },
        origin,
        radius,
        fromCache: true,
      };
    }
    return {
      ...origin,
      id: GLOBAL_LIGHT_ID,
      sourceKind: 'ambient',
      elevation: 0,
      radius,
      brightRadius: radius,
      dimPx: radius,
      brightPx: radius,
      angle: 360,
      rotation: 0,
      walls: false,
      negative: false,
      priority: 0,
      darknessRank: 0,
      hidden: false,
      isStatic: true,
      color: light.color,
      alpha: light.alpha,
      attenuation: 0,
      luminosity: light.luminosity,
      saturation: light.saturation,
      contrast: light.contrast,
      shadows: 0,
      coloration: light.coloration,
      vision: false,
      animation: { type: 'none', speed: 0, intensity: 0, reverse: false },
    };
  }

  private getOrCreateLightEntry(id: string): LightMeshEntry {
    const existing = this.entries.get(id);
    if (existing) return existing;

    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, 1, 0, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
    });
    const illumShader = createLightShaderInstance(this.coverRT.source);
    const colorShader = createLightShaderInstance(this.coverRT.source);

    const illumState = State.for2d();
    illumState.blendMode = 'screen';
    const colorState = State.for2d();
    colorState.blendMode = 'screen';

    const illumMesh = new Mesh({ geometry, shader: illumShader.shader, state: illumState });
    const colorMesh = new Mesh({ geometry, shader: colorShader.shader, state: colorState });
    illumMesh.blendMode = 'screen';
    colorMesh.blendMode = 'screen';
    illumMesh.label = `light-illum-${id}`;
    colorMesh.label = `light-color-${id}`;

    const entry: LightMeshEntry = {
      geometry,
      polygonRef: null,
      lastRadius: -1,
      lastOriginX: NaN,
      lastOriginY: NaN,
      illumShader,
      colorShader,
      backdropShader: null,
      illumMesh,
      colorMesh,
      seed: hashIdSeed(id),
      pulse: 0,
      pulseAt: 0,
    };
    this.entries.set(id, entry);
    return entry;
  }

  private getBackdropShader(
    entry: LightMeshEntry,
    input: LightingRenderInput,
  ): LightShaderInstance {
    entry.backdropShader ??= createBackdropLightShaderInstance(
      this.ensureBackdropRT(input).source,
      this.coverRT.source,
    );
    return entry.backdropShader;
  }

  /** Draws the roofs that keep light out. Returns their elevations: none, and the shaders do not look. */
  private renderCover(input: LightingRenderInput): readonly number[] {
    const { renderer, roofs, viewportWidth, viewportHeight } = input;
    if (!renderer || !roofs || viewportWidth <= 0 || viewportHeight <= 0) return [];
    const scale = lightmapScale(input.profile);
    const width = Math.max(2, Math.round(viewportWidth * scale));
    const height = Math.max(2, Math.round(viewportHeight * scale));
    const m = this.coverMatrix;
    const s = Math.max(0.01, input.stageTransform.scale) * scale;
    const [x, y] = [input.stageTransform.x * scale, input.stageTransform.y * scale];
    const isResized = this.coverRT.source.width !== width || this.coverRT.source.height !== height;
    if (isResized) this.coverRT.resize(width, height, 1);
    else if (input.backdropChanged === false && m.a === s && m.tx === x && m.ty === y) {
      return roofs.elevations;
    }
    m.set(s, 0, 0, s, x, y);
    renderer.render({
      container: roofs.stage,
      target: this.coverRT,
      clear: true,
      clearColor: [0, 0, 0, 1],
      transform: m,
    });
    return roofs.elevations;
  }

  /** The texture keeps its source when the viewport changes, so shaders stay bound to it. */
  private ensureBackdropRT(input: LightingRenderInput): RenderTexture {
    const scale = lightmapScale(input.profile);
    const width = Math.max(2, Math.round(input.viewportWidth * scale));
    const height = Math.max(2, Math.round(input.viewportHeight * scale));
    if (!this.backdropRT) {
      this.backdropRT = RenderTexture.create({ width, height, resolution: 1, dynamic: true });
      this.backdropStale = true;
    } else if (this.backdropRT.source.width !== width || this.backdropRT.source.height !== height) {
      this.backdropRT.resize(width, height, 1);
      this.backdropStale = true;
    }
    return this.backdropRT;
  }

  /** Draws the layers under the light into the backdrop texture, if they or the camera changed. */
  private renderBackdrop(input: LightingRenderInput): void {
    const target = this.ensureBackdropRT(input);
    const { x, y, scale } = input.stageTransform;
    const rtScale = lightmapScale(input.profile);
    const s = Math.max(0.01, scale) * rtScale;
    const m = this.backdropMatrix;
    const cameraMoved = m.a !== s || m.tx !== x * rtScale || m.ty !== y * rtScale;
    if (!this.backdropStale && !cameraMoved) return;
    m.set(s, 0, 0, s, x * rtScale, y * rtScale);
    let clear = true;
    for (const layer of input.backdropLayers ?? []) {
      if (!layer.visible) continue;
      input.renderer!.render({
        container: layer,
        target,
        clear,
        clearColor: [0, 0, 0, 1],
        transform: m,
      });
      clear = false;
    }
    this.backdropStale = false;
  }

  private releaseBackdrop(): void {
    if (!this.backdropRT) return;
    for (const entry of this.entries.values()) {
      if (!entry.backdropShader) continue;
      entry.colorMesh.shader = entry.colorShader.shader;
      entry.backdropShader.shader.destroy();
      entry.backdropShader = null;
    }
    releaseTexture(this.backdropRT);
    this.backdropRT = null;
    this.backdropStale = true;
  }

  private getOrCreateDarkvisionEntry(index: number): DarkvisionMeshEntry {
    const existing = this.darkvisionEntries[index];
    if (existing) return existing;

    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, 1, 0, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
    });
    const shader = createLightShaderInstance(this.coverRT.source);
    const state = State.for2d();
    state.blendMode = 'screen';
    const mesh = new Mesh({ geometry, shader: shader.shader, state });
    mesh.blendMode = 'screen';
    mesh.label = `darkvision-mesh-${index}`;

    const entry: DarkvisionMeshEntry = { geometry, polygonRef: null, shader, mesh };
    this.darkvisionEntries.push(entry);
    return entry;
  }

  private syncMeshGeometry(
    geometry: MeshGeometry,
    _prevRef: Float32Array | null,
    polygon: Float32Array,
    ox: number,
    oy: number,
    radiusPx: number,
  ): void {
    const fan = triangulateVisibilityFan(polygon, ox, oy, radiusPx);
    if (fan.indices.length === 0) return;
    geometry.positions = fan.positions;
    geometry.uvs = fan.uvs;
    geometry.indices = fan.indices;
  }

  destroy(): void {
    this.releaseBackdrop();
    for (const entry of this.entries.values()) {
      entry.illumMesh.destroy({ children: false });
      entry.colorMesh.destroy({ children: false });
      entry.geometry.destroy(true);
    }
    this.entries.clear();
    for (const dv of this.darkvisionEntries) {
      dv.mesh.destroy({ children: false });
      dv.geometry.destroy(true);
    }
    this.darkvisionEntries.length = 0;
    if (this.illuminationRT) releaseTexture(this.illuminationRT);
    this.illuminationRT = null;
    releaseTexture(this.coverRT);
    this.sceneFilter?.destroy();
    this.illuminationStage.destroy({ children: true });
    this.view.destroy({ children: true });
    this.controlsView.destroy({ children: true });
    this.seenContext.destroy();
  }
}
