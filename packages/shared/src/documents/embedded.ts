import { s, type Infer } from '../schema/index.js';
import {
  ColorHexSchema,
  ElevationRangeSchema,
  EmbeddedBaseShape,
  IdSchema,
  OwnershipSchema,
} from './base.js';

// ---------------------------------------------------------------------------
// Light Config (shared between AmbientLight and Token)
// ---------------------------------------------------------------------------
export const LIGHT_ANIMATION_TYPES = [
  'none',
  'torch',
  'pulse',
  'chroma',
  'wave',
  'fog',
  'sunburst',
  'dome',
  'emanation',
  'hexa',
  'ghost',
  'energy',
  'roiling',
  'hole',
  'vortex',
  'witchwave',
  'rainbowswirl',
  'radialrainbow',
  'fairy',
  'grid',
  'starlight',
  'revolving',
  'siren',
  'smokepatch',
] as const;

export const LightConfigSchema = s
  .object({
    negative: s.boolean().default(false),
    darknessRank: s.number({ int: true, min: 0, max: 10 }).default(0),
    priority: s.number({ int: true }).default(0),
    alpha: s.number({ min: 0, max: 1 }).default(0.5),
    angle: s.number({ min: 0, max: 360 }).default(360),
    bright: s.number({ min: 0 }).default(0),
    dim: s.number({ min: 0 }).default(0),
    color: ColorHexSchema.nullable().default(null),
    walls: s.boolean().default(true),
    vision: s.boolean().default(false),
    coloration: s.number({ int: true, min: 0, max: 10 }).default(1),
    attenuation: s.number({ min: 0, max: 1 }).default(0.5),
    luminosity: s.number({ min: -1, max: 1 }).default(0.5),
    saturation: s.number({ min: -1, max: 1 }).default(0),
    contrast: s.number({ min: -1, max: 1 }).default(0),
    shadows: s.number({ min: 0, max: 1 }).default(0),
    animation: s
      .object({
        type: s.enum(LIGHT_ANIMATION_TYPES).default('none'),
        speed: s.number({ min: 0, max: 10 }).default(5),
        intensity: s.number({ min: 0, max: 10 }).default(5),
        reverse: s.boolean().default(false),
      })
      .default(() => ({ type: 'none' as const, speed: 5, intensity: 5, reverse: false })),
    darkness: s
      .object({
        min: s.number({ min: 0, max: 1 }).default(0),
        max: s.number({ min: 0, max: 1 }).default(1),
      })
      .default(() => ({ min: 0, max: 1 })),
  })
  .default(() => ({
    negative: false,
    darknessRank: 0,
    priority: 0,
    alpha: 0.5,
    angle: 360,
    bright: 0,
    dim: 0,
    color: null,
    walls: true,
    vision: false,
    coloration: 1,
    attenuation: 0.5,
    luminosity: 0.5,
    saturation: 0,
    contrast: 0,
    shadows: 0,
    animation: { type: 'none' as const, speed: 5, intensity: 5, reverse: false },
    darkness: { min: 0, max: 1 },
  }));
export type LightConfig = Infer<typeof LightConfigSchema>;

// ---------------------------------------------------------------------------
// AmbientLight
// ---------------------------------------------------------------------------
export const AmbientLightSchema = s.object({
  ...EmbeddedBaseShape,
  x: s.number().default(0),
  y: s.number().default(0),
  elevation: s.number().default(0),
  rotation: s.number().default(0),
  walls: s.boolean().default(true),
  vision: s.boolean().default(false),
  hidden: s.boolean().default(false),
  config: LightConfigSchema,
});
export type AmbientLightDocument = Infer<typeof AmbientLightSchema>;

// ---------------------------------------------------------------------------
// AmbientSound
// ---------------------------------------------------------------------------
export const AmbientSoundSchema = s.object({
  ...EmbeddedBaseShape,
  x: s.number().default(0),
  y: s.number().default(0),
  elevation: s.number().default(0),
  radius: s.number({ min: 0 }).default(20),
  path: s.string().default(''),
  repeat: s.boolean().default(true),
  volume: s.number({ min: 0, max: 1 }).default(0.5),
  walls: s.boolean().default(true),
  easing: s.boolean().default(true),
  hidden: s.boolean().default(false),
  darkness: s
    .object({
      min: s.number({ min: 0, max: 1 }).default(0),
      max: s.number({ min: 0, max: 1 }).default(1),
    })
    .default(() => ({ min: 0, max: 1 })),
});
export type AmbientSoundDocument = Infer<typeof AmbientSoundSchema>;

// ---------------------------------------------------------------------------
// Wall (all Foundry wall types + doors + multi-level wall height)
// ---------------------------------------------------------------------------
export const WALL_RESTRICTIONS = ['none', 'normal', 'limited', 'proximity'] as const;
export const WALL_DIRECTIONS = ['both', 'left', 'right'] as const;
export const DOOR_TYPES = ['none', 'door', 'secret'] as const;
export const DOOR_STATES = ['closed', 'open', 'locked'] as const;

export const WallSchema = s.object({
  ...EmbeddedBaseShape,
  c: s.tuple([s.number(), s.number(), s.number(), s.number()]).default([0, 0, 100, 0]),
  move: s.enum(WALL_RESTRICTIONS).default('normal'),
  sight: s.enum(WALL_RESTRICTIONS).default('normal'),
  light: s.enum(WALL_RESTRICTIONS).default('normal'),
  sound: s.enum(WALL_RESTRICTIONS).default('normal'),
  dir: s.enum(WALL_DIRECTIONS).default('both'),
  door: s.enum(DOOR_TYPES).default('none'),
  ds: s.enum(DOOR_STATES).default('closed'),
  doorSound: s.string().nullable().default(null),
  animation: s
    .object({
      type: s.enum(['none', 'swing', 'slide', 'ascend', 'descend'] as const).default('swing'),
      durationMs: s.number({ int: true, min: 0, max: 5000 }).default(450),
      flip: s.boolean().default(false),
    })
    .default(() => ({ type: 'swing' as const, durationMs: 450, flip: false })),
  threshold: s
    .object({
      light: s.number({ min: 0 }).nullable().default(null),
      sight: s.number({ min: 0 }).nullable().default(null),
      sound: s.number({ min: 0 }).nullable().default(null),
      attenuation: s.boolean().default(false),
    })
    .default(() => ({ light: null, sight: null, sound: null, attenuation: false })),
  elevation: ElevationRangeSchema,
});
export type WallDocument = Infer<typeof WallSchema>;

// ---------------------------------------------------------------------------
// Tile (Background + Overhead Roof Tiles with Occlusion)
// ---------------------------------------------------------------------------
export const ROOF_OCCLUSION_MODES = ['none', 'fade', 'roof', 'radial', 'vision'] as const;

export const TileSchema = s.object({
  ...EmbeddedBaseShape,
  texture: s
    .object({
      src: s.string().default(''),
      assetHash: s.string().nullable().default(null),
      scaleX: s.number().default(1),
      scaleY: s.number().default(1),
      tint: ColorHexSchema.nullable().default(null),
    })
    .default(() => ({ src: '', assetHash: null, scaleX: 1, scaleY: 1, tint: null })),
  x: s.number().default(0),
  y: s.number().default(0),
  width: s.number({ min: 1 }).default(100),
  height: s.number({ min: 1 }).default(100),
  elevation: s.number().default(0),
  sort: s.number({ int: true }).default(0),
  rotation: s.number().default(0),
  alpha: s.number({ min: 0, max: 1 }).default(1),
  hidden: s.boolean().default(false),
  locked: s.boolean().default(false),
  overhead: s.boolean().default(false),
  restrictions: s
    .object({
      light: s.boolean().default(false),
      weather: s.boolean().default(false),
    })
    .default(() => ({ light: false, weather: false })),
  occlusion: s
    .object({
      mode: s.enum(ROOF_OCCLUSION_MODES).default('fade'),
      alpha: s.number({ min: 0, max: 1 }).default(0),
    })
    .default(() => ({ mode: 'fade' as const, alpha: 0 })),
  video: s
    .object({
      loop: s.boolean().default(true),
      autoplay: s.boolean().default(true),
      volume: s.number({ min: 0, max: 1 }).default(0),
    })
    .default(() => ({ loop: true, autoplay: true, volume: 0 })),
});
export type TileDocument = Infer<typeof TileSchema>;

// ---------------------------------------------------------------------------
// Token (with Dynamic Token Rings, Bars, Detection Modes, Auras)
// ---------------------------------------------------------------------------
export const TOKEN_DISPOSITIONS = ['secret', 'hostile', 'neutral', 'friendly'] as const;
export const TOKEN_DISPLAY_MODES = [
  'none',
  'control',
  'ownerHover',
  'hover',
  'owner',
  'always',
] as const;

export const DETECTION_MODE_IDS = [
  'lightPerception',
  'basicSight',
  'lowLightVision',
  'darkvision',
  'greaterDarkvision',
  'hearing',
  'feelTremor',
  'tremorsense',
  'scent',
  'truesight',
  'seeInvisibility',
  'senseInvisibility',
  'blindsight',
  'seeAll',
  'senseAll',
] as const;

export const TOKEN_SHAPES = [
  'ellipse1',
  'ellipse2',
  'trapezoid1',
  'trapezoid2',
  'rectangle1',
  'rectangle2',
] as const;
export type TokenShape = (typeof TOKEN_SHAPES)[number];

export const TOKEN_TEXTURE_FIT_MODES = ['contain', 'cover', 'fill', 'width', 'height'] as const;
export type TokenTextureFitMode = (typeof TOKEN_TEXTURE_FIT_MODES)[number];

export const TOKEN_MOVEMENT_ACTIONS = [
  'walk',
  'crawl',
  'climb',
  'swim',
  'fly',
  'burrow',
  'blink',
  'displace',
  'jump',
  'travel',
  'deploy',
  'drive',
] as const;
export type TokenMovementAction = (typeof TOKEN_MOVEMENT_ACTIONS)[number];

export const TOKEN_TURN_MARKER_MODES = ['default', 'disabled', 'custom'] as const;
export type TokenTurnMarkerMode = (typeof TOKEN_TURN_MARKER_MODES)[number];

export const TokenBarRefSchema = s
  .object({
    attribute: s.string().nullable().default(null),
  })
  .default(() => ({ attribute: null }));

export const TokenTurnMarkerSchema = s
  .object({
    mode: s.enum(TOKEN_TURN_MARKER_MODES).default('default'),
    animation: s.enum(['spin', 'pulse', 'spinPulse', 'none'] as const).default('spin'),
    src: s.string().nullable().default(null),
    disposition: s.boolean().default(false),
  })
  .default(() => ({
    mode: 'default' as const,
    animation: 'spin' as const,
    src: null,
    disposition: false,
  }));

export const TokenBarSchema = s.object({
  attribute: s.string().nullable().default(null),
  color: ColorHexSchema.nullable().default(null),
  visibility: s.enum(TOKEN_DISPLAY_MODES).default('owner'),
  showValues: s.enum(['none', 'owner', 'all'] as const).default('owner'),
});

export const TokenAuraSchema = s.object({
  id: IdSchema,
  name: s.string().default(''),
  radius: s.number({ min: 0 }).default(10),
  color: ColorHexSchema.default('#c9b07a'),
  opacity: s.number({ min: 0, max: 1 }).default(0.25),
  borderStyle: s.enum(['solid', 'dashed', 'runes', 'pulse'] as const).default('solid'),
  visibility: s.enum(['all', 'gm', 'owner', 'hover'] as const).default('all'),
  wallsBlock: s.boolean().default(true),
  traits: s.array(s.string()).optional(),
  systemSlug: s.string().nullable().default(null),
  /**
   * Look of an aura that comes from the rules of the system. Its border shows while its token is looked at
   * or fights, its squares only while the token is looked at in a fight; the picture is always there.
   */
  look: s
    .object({
      border: s
        .object({ color: ColorHexSchema, alpha: s.number({ min: 0, max: 1 }).default(0.75) })
        .nullable()
        .default(null),
      texture: s
        .object({
          src: s.string(),
          alpha: s.number({ min: 0, max: 1 }).default(1),
          scale: s.number({ min: 0 }).default(1),
          x: s.number().default(0),
          y: s.number().default(0),
          loop: s.boolean().default(true),
          playbackRate: s.number({ min: 0, max: 4 }).default(1),
        })
        .nullable()
        .default(null),
    })
    .optional(),
});
export type TokenAura = Infer<typeof TokenAuraSchema>;

export const TokenDynamicRingSchema = s
  .object({
    enabled: s.boolean().default(false),
    subjectSrc: s.string().nullable().default(null),
    subjectScale: s.number({ min: 0.2, max: 3 }).default(1),
    ringColor: ColorHexSchema.default('#c9b07a'),
    backgroundColor: ColorHexSchema.default('#1c1c1e'),
    effects: s.number({ int: true, min: 0 }).default(1),
  })
  .default(() => ({
    enabled: false,
    subjectSrc: null,
    subjectScale: 1,
    ringColor: '#c9b07a',
    backgroundColor: '#1c1c1e',
    effects: 1,
  }));

export const TokenSightSchema = s
  .object({
    enabled: s.boolean().default(true),
    range: s.number({ min: 0 }).default(0),
    angle: s.number({ min: 0, max: 360 }).default(360),
    visionMode: s
      .enum([
        'basic',
        'darkvision',
        'monochromatic',
        'tremorsense',
        'lightAmplification',
        'blindness',
      ] as const)
      .default('basic'),
    color: ColorHexSchema.nullable().default(null),
    attenuation: s.number({ min: 0, max: 1 }).default(0.1),
    brightness: s.number({ min: -1, max: 1 }).default(0),
    saturation: s.number({ min: -1, max: 1 }).default(0),
    contrast: s.number({ min: -1, max: 1 }).default(0),
  })
  .default(() => ({
    enabled: true,
    range: 0,
    angle: 360,
    visionMode: 'basic' as const,
    color: null,
    attenuation: 0.1,
    brightness: 0,
    saturation: 0,
    contrast: 0,
  }));

export const TokenDetectionModeSchema = s.object({
  id: s.enum(DETECTION_MODE_IDS),
  enabled: s.boolean().default(true),
  range: s.number({ min: 0 }).nullable().default(null),
});

export const TokenVariantSchema = s.object({
  id: IdSchema,
  name: s.string().default(''),
  src: s.string().default(''),
  assetHash: s.string().nullable().default(null),
  scaleX: s.number().default(1),
  scaleY: s.number().default(1),
  width: s.number({ min: 0.25, max: 32 }).nullable().default(null),
  height: s.number({ min: 0.25, max: 32 }).nullable().default(null),
  subjectSrc: s.string().nullable().default(null),
  ringColor: ColorHexSchema.nullable().default(null),
});
export type TokenVariant = Infer<typeof TokenVariantSchema>;

export const TOKEN_SELECTION_SHAPES = ['circle', 'square'] as const;
export type TokenSelectionShape = (typeof TOKEN_SELECTION_SHAPES)[number];

export const TokenTextureSchema = s
  .object({
    src: s.string().default(''),
    assetHash: s.string().nullable().default(null),
    scaleX: s.number().default(1),
    scaleY: s.number().default(1),
    anchorX: s.number({ min: 0, max: 1 }).default(0.5),
    anchorY: s.number({ min: 0, max: 1 }).default(0.5),
    offsetX: s.number().default(0),
    offsetY: s.number().default(0),
    rotation: s.number().default(0),
    fit: s.enum(TOKEN_TEXTURE_FIT_MODES).default('contain'),
    tint: ColorHexSchema.nullable().default(null),
  })
  .default(() => ({
    src: '',
    assetHash: null,
    scaleX: 1,
    scaleY: 1,
    anchorX: 0.5,
    anchorY: 0.5,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    fit: 'contain' as const,
    tint: null,
  }));

export const TokenSchema = s.object({
  ...EmbeddedBaseShape,
  name: s.string().default('Токен'),
  displayName: s.enum(TOKEN_DISPLAY_MODES).default('hover'),
  actorId: IdSchema.nullable().default(null),
  actorLink: s.boolean().default(false),
  x: s.number().default(0),
  y: s.number().default(0),
  elevation: s.number().default(0),
  sort: s.number({ int: true }).default(0),
  width: s.number({ min: 0.25, max: 32 }).default(1),
  height: s.number({ min: 0.25, max: 32 }).default(1),
  depth: s.number({ min: 0.25, max: 32 }).default(1),
  shape: s.enum(TOKEN_SHAPES).default('ellipse1'),
  rotation: s.number().default(0),
  lockRotation: s.boolean().default(false),
  alpha: s.number({ min: 0, max: 1 }).default(1),
  hidden: s.boolean().default(false),
  locked: s.boolean().default(false),
  disposition: s.enum(TOKEN_DISPOSITIONS).default('neutral'),
  occludable: s
    .object({
      radius: s.number({ min: 0 }).default(0),
    })
    .default(() => ({ radius: 0 })),
  texture: TokenTextureSchema,
  variants: s.array(TokenVariantSchema).default(() => []),
  activeVariantId: IdSchema.nullable().default(null),
  circularMask: s.boolean().default(false),
  selectionShape: s.enum(TOKEN_SELECTION_SHAPES).default('circle'),
  ring: TokenDynamicRingSchema,
  displayBars: s.enum(TOKEN_DISPLAY_MODES).default('owner'),
  bar1: s
    .object({ attribute: s.string().nullable().default('attributes.hp') })
    .default(() => ({ attribute: 'attributes.hp' })),
  bar2: TokenBarRefSchema,
  bars: s.array(TokenBarSchema, { maxLength: 3 }).default(() => []),
  overlayEffect: s.string().nullable().default(null),
  movementAction: s.enum(TOKEN_MOVEMENT_ACTIONS).default('walk'),
  /** Where it has been since its turn in the encounter began; `free` = it cost no movement to get there. */
  movementHistory: s
    .array(
      s.object({
        x: s.number(),
        y: s.number(),
        elevation: s.number().default(0),
        action: s.enum(TOKEN_MOVEMENT_ACTIONS).default('walk'),
        free: s.boolean().default(false),
      }),
    )
    .default(() => []),
  turnMarker: TokenTurnMarkerSchema,
  sight: TokenSightSchema,
  detectionModes: s.array(TokenDetectionModeSchema).default(() => []),
  light: LightConfigSchema,
  statusEffects: s.array(s.string()).default(() => []),
  auras: s.array(TokenAuraSchema).default(() => []),
  delta: s.record(s.unknown()).default(() => ({})),
  gmNotes: s.string().default(''),
});
export type TokenDocument = Infer<typeof TokenSchema>;

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
export const DrawingShapeSchema = s.object({
  type: s.enum(['rect', 'ellipse', 'polygon', 'freehand'] as const).default('rect'),
  width: s.number({ min: 0 }).default(100),
  height: s.number({ min: 0 }).default(100),
  points: s.array(s.number()).default(() => []),
});

export const DrawingSchema = s.object({
  ...EmbeddedBaseShape,
  author: IdSchema.nullable().default(null),
  x: s.number().default(0),
  y: s.number().default(0),
  elevation: s.number().default(0),
  sort: s.number({ int: true }).default(0),
  rotation: s.number().default(0),
  bezierFactor: s.number({ min: 0, max: 1 }).default(0),
  shape: DrawingShapeSchema.default(() => ({
    type: 'rect' as const,
    width: 100,
    height: 100,
    points: [],
  })),
  fillType: s.enum(['none', 'solid', 'pattern'] as const).default('none'),
  fillColor: ColorHexSchema.default('#c9b07a'),
  fillAlpha: s.number({ min: 0, max: 1 }).default(0.3),
  strokeWidth: s.number({ min: 0 }).default(4),
  strokeColor: ColorHexSchema.default('#e6e4e0'),
  strokeAlpha: s.number({ min: 0, max: 1 }).default(1),
  texture: s.string().nullable().default(null),
  text: s.string().default(''),
  fontFamily: s.string().default('Inter'),
  fontSize: s.number({ min: 6, max: 256 }).default(24),
  textColor: ColorHexSchema.default('#e6e4e0'),
  textAlpha: s.number({ min: 0, max: 1 }).default(1),
  hidden: s.boolean().default(false),
  locked: s.boolean().default(false),
  overhead: s.boolean().default(true),
  /** An "information drawing": drawn above the light and the fog. */
  interface: s.boolean().default(false),
});
export type DrawingDocument = Infer<typeof DrawingSchema>;

// ---------------------------------------------------------------------------
// Note (Map Pin)
// ---------------------------------------------------------------------------
export const NoteSchema = s.object({
  ...EmbeddedBaseShape,
  entryId: IdSchema.nullable().default(null),
  pageId: IdSchema.nullable().default(null),
  x: s.number().default(0),
  y: s.number().default(0),
  elevation: s.number().default(0),
  icon: s.string().default('book'),
  iconSize: s.number({ min: 12, max: 128 }).default(36),
  iconTint: ColorHexSchema.nullable().default(null),
  text: s.string().default(''),
  fontSize: s.number({ min: 8, max: 96 }).default(18),
  textColor: ColorHexSchema.default('#e6e4e0'),
  global: s.boolean().default(false),
  hidden: s.boolean().default(false),
  delveMarkerId: s.string().nullable().default(null),
});
export type NoteDocument = Infer<typeof NoteSchema>;

// ---------------------------------------------------------------------------
// Region & RegionBehavior (Foundry V12/V13 parity + built-in Levels/Movement)
// ---------------------------------------------------------------------------
export const REGION_EVENTS = [
  'tokenEnter',
  'tokenExit',
  'tokenMoveIn',
  'tokenMoveOut',
  'tokenTurnStart',
  'tokenTurnEnd',
  'tokenRoundStart',
  'tokenRoundEnd',
  'sceneActivate',
] as const;
export type RegionEvent = (typeof REGION_EVENTS)[number];

export const RegionShapeSchema = s.discriminatedUnion('type', {
  rectangle: s.object({
    type: s.literal('rectangle'),
    x: s.number(),
    y: s.number(),
    width: s.number({ min: 1 }),
    height: s.number({ min: 1 }),
    rotation: s.number().default(0),
    hole: s.boolean().default(false),
  }),
  ellipse: s.object({
    type: s.literal('ellipse'),
    x: s.number(),
    y: s.number(),
    radiusX: s.number({ min: 1 }),
    radiusY: s.number({ min: 1 }),
    rotation: s.number().default(0),
    hole: s.boolean().default(false),
  }),
  polygon: s.object({
    type: s.literal('polygon'),
    points: s.array(s.number(), { minLength: 6 }),
    hole: s.boolean().default(false),
  }),
  circle: s.object({
    type: s.literal('circle'),
    x: s.number(),
    y: s.number(),
    radius: s.number({ min: 1 }),
    hole: s.boolean().default(false),
  }),
  /** `rotation`: degrees clockwise from the right, as for a line. */
  cone: s.object({
    type: s.literal('cone'),
    x: s.number(),
    y: s.number(),
    radius: s.number({ min: 1 }),
    angle: s.number({ min: 1, max: 360 }).default(90),
    rotation: s.number().default(0),
    hole: s.boolean().default(false),
  }),
  line: s.object({
    type: s.literal('line'),
    x: s.number(),
    y: s.number(),
    length: s.number({ min: 1 }),
    width: s.number({ min: 1 }),
    rotation: s.number().default(0),
    hole: s.boolean().default(false),
  }),
  ring: s.object({
    type: s.literal('ring'),
    x: s.number(),
    y: s.number(),
    radius: s.number({ min: 1 }),
    innerWidth: s.number({ min: 0 }).default(0),
    outerWidth: s.number({ min: 0 }).default(0),
    hole: s.boolean().default(false),
  }),
  /** Everything within `radius` of a token; `base` is what the token takes up, in pixels. */
  emanation: s.object({
    type: s.literal('emanation'),
    base: s.object({
      x: s.number(),
      y: s.number(),
      width: s.number({ min: 1 }),
      height: s.number({ min: 1 }),
    }),
    radius: s.number({ min: 1 }),
    hole: s.boolean().default(false),
  }),
});
export type RegionShape = Infer<typeof RegionShapeSchema>;

const RegionBehaviorBase = {
  ...EmbeddedBaseShape,
  name: s.string().default('Поведение региона'),
  disabled: s.boolean().default(false),
  events: s.array(s.enum(REGION_EVENTS)).default(() => ['tokenEnter']),
};

export const RegionBehaviorSchema = s.discriminatedUnion('type', {
  teleport: s.object({
    ...RegionBehaviorBase,
    type: s.literal('teleport'),
    destinationRegionUuid: s.string().nullable().default(null),
    destinationSceneId: IdSchema.nullable().default(null),
    destinationX: s.number().nullable().default(null),
    destinationY: s.number().nullable().default(null),
    destinationElevation: s.number().nullable().default(null),
    confirm: s.boolean().default(false),
  }),
  elevation: s.object({
    ...RegionBehaviorBase,
    type: s.literal('elevation'),
    targetElevation: s.number().default(0),
    mode: s.enum(['set', 'add'] as const).default('set'),
  }),
  movementCost: s.object({
    ...RegionBehaviorBase,
    type: s.literal('movementCost'),
    multiplier: s.number({ min: 0.25, max: 10 }).default(2),
    terrainTag: s.string().default('difficult'),
  }),
  darkness: s.object({
    ...RegionBehaviorBase,
    type: s.literal('darkness'),
    darknessLevel: s.number({ min: 0, max: 1 }).default(1),
    darknessRank: s.number({ int: true, min: 0, max: 10 }).default(2),
  }),
  suppressWeather: s.object({
    ...RegionBehaviorBase,
    type: s.literal('suppressWeather'),
  }),
  pauseGame: s.object({
    ...RegionBehaviorBase,
    type: s.literal('pauseGame'),
    once: s.boolean().default(true),
  }),
  notify: s.object({
    ...RegionBehaviorBase,
    type: s.literal('notify'),
    message: s.string().default(''),
    journalEntryId: IdSchema.nullable().default(null),
    journalPageId: IdSchema.nullable().default(null),
    gmOnly: s.boolean().default(false),
  }),
  applyEffect: s.object({
    ...RegionBehaviorBase,
    type: s.literal('applyEffect'),
    effectUuid: s.string().default(''),
    removeOnExit: s.boolean().default(true),
  }),
  executeMacro: s.object({
    ...RegionBehaviorBase,
    type: s.literal('executeMacro'),
    macroId: IdSchema.nullable().default(null),
    script: s.string().default(''),
  }),
  custom: s.object({
    ...RegionBehaviorBase,
    type: s.literal('custom'),
    handlerId: s.string({ nonEmpty: true }),
    config: s.record(s.unknown()).default(() => ({})),
  }),
});
export type RegionBehaviorDocument = Infer<typeof RegionBehaviorSchema>;

/**
 * Who sees a region and when. `layer*` and `observer` need the OBSERVER permission for the region;
 * `layerUnlocked` also hides a locked region while nobody works with it.
 */
export const REGION_VISIBILITIES = ['layerUnlocked', 'layer', 'gm', 'observer', 'always'] as const;
export const REGION_HIGHLIGHT_MODES = ['shapes', 'coverage'] as const;
export const REGION_RESTRICTION_TYPES = ['move', 'sight', 'light', 'sound'] as const;

export const RegionSchema = s.object({
  ...EmbeddedBaseShape,
  name: s.string().default('Регион'),
  color: ColorHexSchema.default('#c9b07a'),
  shapes: s.array(RegionShapeSchema).default(() => []),
  elevation: ElevationRangeSchema,
  visibility: s.enum(REGION_VISIBILITIES).default('layerUnlocked'),
  /** The shape itself, or the squares it covers. */
  highlightMode: s.enum(REGION_HIGHLIGHT_MODES).default('shapes'),
  displayMeasurements: s.boolean().default(false),
  /** Walls of this kind cut off what lies behind them. */
  restriction: s
    .object({
      enabled: s.boolean().default(false),
      type: s.enum(REGION_RESTRICTION_TYPES).default('move'),
      priority: s.number({ int: true, min: 0 }).default(0),
    })
    .default(() => ({ enabled: false, type: 'move' as const, priority: 0 })),
  /** The region goes and turns with this token. */
  attachment: s
    .object({ token: IdSchema.nullable().default(null) })
    .default(() => ({ token: null })),
  ownership: OwnershipSchema,
  locked: s.boolean().default(false),
  behaviors: s.array(RegionBehaviorSchema).default(() => []),
});
export type RegionDocument = Infer<typeof RegionSchema>;
