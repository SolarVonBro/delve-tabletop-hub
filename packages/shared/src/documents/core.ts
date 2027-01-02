import { s, type Infer } from '../schema/index.js';
import {
  BaseDocumentShape,
  ColorHexSchema,
  EmbeddedBaseShape,
  GRID_TYPES,
  IdSchema,
  InheritableOwnershipSchema,
  OWNERSHIP_LEVELS,
  OwnedDocumentShape,
  OwnershipSchema,
  PERFORMANCE_PROFILES,
  ROLL_MODES,
  USER_ROLES,
  USER_ROLE_VALUES,
} from './base.js';
import { FACING_SCHEMA_VERSION } from './facingMigration.js';
import {
  AmbientLightSchema,
  AmbientSoundSchema,
  DrawingSchema,
  NoteSchema,
  RegionSchema,
  TOKEN_DISPLAY_MODES,
  TOKEN_DISPOSITIONS,
  TileSchema,
  TokenSchema,
  TokenSightSchema,
  WallSchema,
} from './embedded.js';

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
export const WorldSchema = s.object({
  ...BaseDocumentShape,
  title: s.string({ nonEmpty: true, maxLength: 160 }).default('Новый мир'),
  slug: s.string({ nonEmpty: true, maxLength: 80 }).default('new-world'),
  description: s.string().default(''),
  cover: s.string().nullable().default(null),
  coverAssetHash: s.string().nullable().default(null),
  system: s.string({ nonEmpty: true }).default('generic'),
  systemVersion: s.string().default('0.1.0'),
  coreVersion: s.string().default('1.16.0'),
  activeSceneId: IdSchema.nullable().default(null),
  paused: s.boolean().default(false),
  worldTime: s.number({ int: true }).default(0),
  lastPlayedAt: s.number({ int: true }).nullable().default(null),
  allowGuests: s.boolean().default(true),
  defaultLocale: s.enum(['ru', 'en'] as const).default('ru'),
  theme: s.enum(['dark', 'light', 'system'] as const).default('dark'),
  performanceDefault: s.enum(PERFORMANCE_PROFILES).default('balanced'),
  activeModules: s.array(s.string({ nonEmpty: true })).default(() => []),
  delveWorldId: s.string().nullable().default(null),
  delveWorldName: s.string().nullable().default(null),
  delveCampaignId: s.string().nullable().default(null),
  delveRoomId: s.string().nullable().default(null),
});
export type WorldDocument = Infer<typeof WorldSchema>;

// ---------------------------------------------------------------------------
// User
// ---------------------------------------------------------------------------
export const UserSchema = s.object({
  ...BaseDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 80 }).default('Игрок'),
  role: s.enum(USER_ROLE_VALUES).default(USER_ROLES.PLAYER),
  color: ColorHexSchema.default('#c9b07a'),
  avatar: s.string().nullable().default(null),
  characterId: IdSchema.nullable().default(null),
  active: s.boolean().default(false),
  delveUid: s.string().nullable().default(null),
  // Private fields — stripped by host ACL filter before broadcast to other clients
  email: s.string().nullable().default(null),
  passwordHash: s.string().nullable().default(null),
  sessionToken: s.string().nullable().default(null),
  hotbar: s.record(IdSchema.nullable()).default(() => ({})),
  preferences: s
    .object({
      locale: s.enum(['ru', 'en'] as const).default('ru'),
      theme: s.enum(['dark', 'light'] as const).default('dark'),
      performanceProfile: s.enum(PERFORMANCE_PROFILES).default('balanced'),
      diceTheme: s.string().default('delve-brass'),
    })
    .default(() => ({
      locale: 'ru' as const,
      theme: 'dark' as const,
      performanceProfile: 'balanced' as const,
      diceTheme: 'delve-brass',
    })),
});
export type UserDocument = Infer<typeof UserSchema>;

// ---------------------------------------------------------------------------
// ActiveEffect (lightweight core effect container embedded on Actor / Item)
// ---------------------------------------------------------------------------
export const CoreEffectSchema = s.object({
  ...EmbeddedBaseShape,
  name: s.string({ nonEmpty: true }).default('Эффект'),
  img: s.string().default(''),
  disabled: s.boolean().default(false),
  transfer: s.boolean().default(true),
  origin: s.string().nullable().default(null),
  statuses: s.array(s.string()).default(() => []),
  duration: s
    .object({
      rounds: s.number({ int: true, min: 0 }).nullable().default(null),
      turns: s.number({ int: true, min: 0 }).nullable().default(null),
      seconds: s.number({ int: true, min: 0 }).nullable().default(null),
      startTime: s.number({ int: true }).nullable().default(null),
      startRound: s.number({ int: true }).nullable().default(null),
      startTurn: s.number({ int: true }).nullable().default(null),
    })
    .default(() => ({
      rounds: null,
      turns: null,
      seconds: null,
      startTime: null,
      startRound: null,
      startTurn: null,
    })),
  changes: s
    .array(
      s.object({
        key: s.string({ nonEmpty: true }),
        mode: s.enum(['custom', 'multiply', 'add', 'downgrade', 'upgrade', 'override'] as const),
        value: s.unknown(),
        priority: s.number({ int: true }).default(20),
      }),
    )
    .default(() => []),
  system: s.record(s.unknown()).default(() => ({})),
});
export type CoreEffectDocument = Infer<typeof CoreEffectSchema>;

// ---------------------------------------------------------------------------
// Item (system-agnostic)
// ---------------------------------------------------------------------------
export const ItemSchema = s.object({
  ...OwnedDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Предмет'),
  type: s.string({ nonEmpty: true }).default('base'),
  img: s.string().default(''),
  system: s.record(s.unknown()).default(() => ({})),
  effects: s.array(CoreEffectSchema).default(() => []),
  gmNotes: s.string().default(''),
});
export type ItemDocument = Infer<typeof ItemSchema>;

// ---------------------------------------------------------------------------
// Actor (system-agnostic — PF2e & other systems plug in via `type` + `system`)
// ---------------------------------------------------------------------------
const PROTOTYPE_SIGHT = {
  enabled: false,
  range: 0,
  angle: 360,
  visionMode: 'basic' as const,
  color: null,
  attenuation: 0.1,
  brightness: 0,
  saturation: 0,
  contrast: 0,
};

/** Initial values are those of Foundry v13: names and bars hidden, hostile, no ring. */
export const PrototypeTokenSchema = s
  .object({
    /** Empty: tokens take the name of the actor (`prototypeTokenName`). */
    name: s.string().default(''),
    displayName: s.enum(TOKEN_DISPLAY_MODES).default('none'),
    actorLink: s.boolean().default(false),
    appendNumber: s.boolean().default(false),
    prependAdjective: s.boolean().default(false),
    randomImg: s.boolean().default(false),
    width: TokenSchema.shape.width,
    height: TokenSchema.shape.height,
    depth: TokenSchema.shape.depth,
    shape: TokenSchema.shape.shape,
    sort: TokenSchema.shape.sort,
    rotation: TokenSchema.shape.rotation,
    lockRotation: TokenSchema.shape.lockRotation,
    alpha: TokenSchema.shape.alpha,
    locked: TokenSchema.shape.locked,
    disposition: s.enum(TOKEN_DISPOSITIONS).default('hostile'),
    occludable: TokenSchema.shape.occludable,
    texture: TokenSchema.shape.texture,
    variants: TokenSchema.shape.variants,
    activeVariantId: TokenSchema.shape.activeVariantId,
    circularMask: TokenSchema.shape.circularMask,
    selectionShape: TokenSchema.shape.selectionShape,
    ring: TokenSchema.shape.ring,
    displayBars: s.enum(TOKEN_DISPLAY_MODES).default('none'),
    bar1: TokenSchema.shape.bar1,
    bar2: TokenSchema.shape.bar2,
    bars: TokenSchema.shape.bars,
    movementAction: TokenSchema.shape.movementAction,
    turnMarker: TokenSchema.shape.turnMarker,
    sight: TokenSightSchema.default(() => ({ ...PROTOTYPE_SIGHT })),
    detectionModes: TokenSchema.shape.detectionModes,
    light: TokenSchema.shape.light,
    auras: TokenSchema.shape.auras,
    flags: s.record(s.record(s.unknown())).default(() => ({})),
  })
  .default(() => ({
    name: '',
    displayName: 'none' as const,
    actorLink: false,
    appendNumber: false,
    prependAdjective: false,
    randomImg: false,
    width: 1,
    height: 1,
    depth: 1,
    shape: 'ellipse1' as const,
    sort: 0,
    rotation: 0,
    lockRotation: false,
    alpha: 1,
    locked: false,
    disposition: 'hostile' as const,
    occludable: { radius: 0 },
    texture: {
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
    },
    variants: [],
    activeVariantId: null,
    circularMask: false,
    selectionShape: 'circle' as const,
    ring: {
      enabled: false,
      subjectSrc: null,
      subjectScale: 1,
      ringColor: '#c9b07a',
      backgroundColor: '#1c1c1e',
      effects: 1,
    },
    displayBars: 'none' as const,
    bar1: { attribute: 'attributes.hp' },
    bar2: { attribute: null },
    bars: [],
    movementAction: 'walk' as const,
    turnMarker: {
      mode: 'default' as const,
      animation: 'spin' as const,
      src: null,
      disposition: false,
    },
    sight: { ...PROTOTYPE_SIGHT },
    detectionModes: [],
    light: {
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
    },
    auras: [],
    flags: {},
  }));
export type PrototypeToken = Infer<typeof PrototypeTokenSchema>;

export const ActorSchema = s.object({
  ...OwnedDocumentShape,
  schemaVersion: s.number({ int: true, min: 1 }).default(FACING_SCHEMA_VERSION),
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Актор'),
  type: s.string({ nonEmpty: true }).default('base'),
  img: s.string().default(''),
  prototypeToken: PrototypeTokenSchema,
  system: s.record(s.unknown()).default(() => ({})),
  items: s.array(ItemSchema).default(() => []),
  effects: s.array(CoreEffectSchema).default(() => []),
  gmNotes: s.string().default(''),
});
export type ActorDocument = Infer<typeof ActorSchema>;

// ---------------------------------------------------------------------------
// Scene (with Tile Pyramid LOD, All 6 Grids, Built-in Levels, All Embedded Docs)
// ---------------------------------------------------------------------------
export const SceneLevelSchema = s.object({
  id: IdSchema,
  name: s.string({ nonEmpty: true }),
  bottom: s.number(),
  top: s.number(),
  visibleByDefault: s.boolean().default(true),
});
export type SceneLevel = Infer<typeof SceneLevelSchema>;

export const TilePyramidSchema = s.object({
  tileSize: s.number({ int: true, min: 128, max: 2048 }).default(512),
  maxLod: s.number({ int: true, min: 0, max: 8 }).default(0),
  width: s.number({ int: true, min: 1 }),
  height: s.number({ int: true, min: 1 }),
  format: s.enum(['webp', 'png', 'avif'] as const).default('webp'),
  baseHash: s.string({ nonEmpty: true }),
});
export type TilePyramidMetadata = Infer<typeof TilePyramidSchema>;

/** How the lines of the grid are drawn (`CONFIG.Canvas.gridStyles`). */
export const GRID_STYLES = [
  'solidLines',
  'dashedLines',
  'dottedLines',
  'squarePoints',
  'diamondPoints',
  'roundPoints',
] as const;
export type GridStyle = (typeof GRID_STYLES)[number];

/** `embers` is our own, the others are those of Foundry. */
export const SCENE_WEATHER = [
  'none',
  'rain',
  'rainStorm',
  'snow',
  'blizzard',
  'leaves',
  'fog',
  'embers',
] as const;

export const SceneGridSchema = s
  .object({
    type: s.enum(GRID_TYPES).default('square'),
    size: s.number({ min: 16, max: 1024 }).default(100),
    distance: s.number({ min: 0.1 }).default(5),
    units: s.string().default('фт'),
    color: ColorHexSchema.default('#c9b07a'),
    alpha: s.number({ min: 0, max: 1 }).default(0.2),
    offsetX: s.number().default(0),
    offsetY: s.number().default(0),
    thickness: s.number({ min: 0.5, max: 10 }).default(1),
    style: s.enum(GRID_STYLES).default('solidLines'),
    diagonals: s.enum(['5-10-5', '5-5-5', 'euclidean', 'manhattan'] as const).default('5-10-5'),
  })
  .default(() => ({
    type: 'square' as const,
    size: 100,
    distance: 5,
    units: 'фт',
    color: '#c9b07a',
    alpha: 0.2,
    offsetX: 0,
    offsetY: 0,
    thickness: 1,
    style: 'solidLines' as const,
    diagonals: '5-10-5' as const,
  }));

/** Colours of the scene at some hour (Foundry `environment.base` and `environment.dark`). */
const ambienceSchema = (defaults: { hue: number; luminosity: number }) => {
  const initial = { ...defaults, intensity: 0, saturation: 0, shadows: 0 };
  return s
    .object({
      /** Degrees of the colour circle. */
      hue: s.number({ min: 0, max: 360 }).default(initial.hue),
      /** How strongly the hue colours the scene. */
      intensity: s.number({ min: 0, max: 1 }).default(initial.intensity),
      luminosity: s.number({ min: -1, max: 1 }).default(initial.luminosity),
      saturation: s.number({ min: -1, max: 1 }).default(initial.saturation),
      shadows: s.number({ min: 0, max: 1 }).default(initial.shadows),
    })
    .default(() => ({ ...initial }));
};
const DAY_AMBIENCE = { hue: 0, luminosity: 0 };
const NIGHT_AMBIENCE = { hue: 257, luminosity: -0.25 };

export const SceneSchema = s.object({
  ...OwnedDocumentShape,
  schemaVersion: s.number({ int: true, min: 1 }).default(FACING_SCHEMA_VERSION),
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Новая сцена'),
  active: s.boolean().default(false),
  navigation: s.boolean().default(true),
  navOrder: s.number({ int: true }).default(0),
  navName: s.string().default(''),
  background: s
    .object({
      src: s.string().default(''),
      assetHash: s.string().nullable().default(null),
      color: ColorHexSchema.default('#1c1c1e'),
      offsetX: s.number().default(0),
      offsetY: s.number().default(0),
      scaleX: s.number().default(1),
      scaleY: s.number().default(1),
      rotation: s.number().default(0),
    })
    .default(() => ({
      src: '',
      assetHash: null,
      color: '#1c1c1e',
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    })),
  foreground: s.string().nullable().default(null),
  foregroundElevation: s.number().default(20),
  tilePyramid: TilePyramidSchema.nullable().default(null),
  width: s.number({ int: true, min: 100 }).default(4000),
  height: s.number({ int: true, min: 100 }).default(3000),
  padding: s.number({ min: 0, max: 1 }).default(0.25),
  grid: SceneGridSchema,
  levels: s.array(SceneLevelSchema).default(() => []),
  tokenVision: s.boolean().default(true),
  fogExploration: s.boolean().default(true),
  sharedFog: s.boolean().default(false),
  /** Picture in place of what is not explored yet. */
  fogOverlay: s.string().nullable().default(null),
  fogColors: s
    .object({
      unexplored: ColorHexSchema.nullable().default(null),
      explored: ColorHexSchema.nullable().default(null),
    })
    .default(() => ({ unexplored: null, explored: null })),
  /** Light that falls on the whole scene while its darkness is within the range. */
  globalLight: s
    .object({
      enabled: s.boolean().default(false),
      darknessMin: s.number({ min: 0, max: 1 }).default(0),
      darknessMax: s.number({ min: 0, max: 1 }).default(1),
      /** Bright light; else dim. */
      bright: s.boolean().default(false),
      color: ColorHexSchema.nullable().default(null),
      alpha: s.number({ min: 0, max: 1 }).default(0.5),
      coloration: s.number({ int: true, min: 0, max: 10 }).default(1),
      luminosity: s.number({ min: 0, max: 1 }).default(0),
      saturation: s.number({ min: -1, max: 1 }).default(0),
      contrast: s.number({ min: -1, max: 1 }).default(0),
      shadows: s.number({ min: 0, max: 1 }).default(0),
    })
    .default(() => ({
      enabled: false,
      darknessMin: 0,
      darknessMax: 1,
      bright: false,
      color: null,
      alpha: 0.5,
      coloration: 1,
      luminosity: 0,
      saturation: 0,
      contrast: 0,
      shadows: 0,
    })),
  darkness: s.number({ min: 0, max: 1 }).default(0),
  /** In how many milliseconds everybody sees the last change of the darkness. */
  darknessFadeMs: s.number({ int: true, min: 0, max: 60_000 }).default(0),
  /** The darkness stays as it is, whatever asks to change it. */
  darknessLock: s.boolean().default(false),
  /** Whether the darkness goes with the time of day; `default`: as the clock of the world is set. */
  syncDarkness: s.enum(['default', 'enabled', 'disabled'] as const).default('default'),
  environment: s
    .object({
      /** Go from `base` to `dark` as the scene gets darker; else always `base`. */
      cycle: s.boolean().default(true),
      base: ambienceSchema(DAY_AMBIENCE),
      dark: ambienceSchema(NIGHT_AMBIENCE),
    })
    .default(() => ({
      cycle: true,
      base: { ...DAY_AMBIENCE, intensity: 0, saturation: 0, shadows: 0 },
      dark: { ...NIGHT_AMBIENCE, intensity: 0, saturation: 0, shadows: 0 },
    })),
  weather: s.enum(SCENE_WEATHER).default('none'),
  weatherIntensity: s.number({ min: 0.1, max: 1 }).default(0.6),
  playlistId: IdSchema.nullable().default(null),
  playlistSoundId: IdSchema.nullable().default(null),
  journalId: IdSchema.nullable().default(null),
  journalPageId: IdSchema.nullable().default(null),
  /** Where everybody begins who has no token here; without a place the whole scene is shown. */
  initialView: s
    .object({
      x: s.number().nullable().default(null),
      y: s.number().nullable().default(null),
      scale: s.number({ min: 0.05, max: 10 }).default(1),
    })
    .default(() => ({ x: null, y: null, scale: 1 })),
  tokens: s.array(TokenSchema).default(() => []),
  walls: s.array(WallSchema).default(() => []),
  lights: s.array(AmbientLightSchema).default(() => []),
  sounds: s.array(AmbientSoundSchema).default(() => []),
  tiles: s.array(TileSchema).default(() => []),
  drawings: s.array(DrawingSchema).default(() => []),
  notes: s.array(NoteSchema).default(() => []),
  regions: s.array(RegionSchema).default(() => []),
  gmNotes: s.string().default(''),
});
export type SceneDocument = Infer<typeof SceneSchema>;
export type SceneAmbience = SceneDocument['environment']['base'];

// ---------------------------------------------------------------------------
// JournalEntry & JournalPage (Multi-Page Journals + TipTap HTML + Secret Isolation)
// ---------------------------------------------------------------------------
const JournalPageBase = {
  ...EmbeddedBaseShape,
  name: s.string({ nonEmpty: true }).default('Страница'),
  sort: s.number({ int: true }).default(0),
  ownership: InheritableOwnershipSchema,
  title: s
    .object({
      show: s.boolean().default(true),
      level: s.number({ int: true, min: 1, max: 4 }).default(1),
    })
    .default(() => ({ show: true, level: 1 })),
  gmNotes: s.string().default(''),
};

export const JournalPageSchema = s.discriminatedUnion('type', {
  text: s.object({
    ...JournalPageBase,
    type: s.literal('text'),
    content: s.string().default(''),
    secretHtml: s.string().default(''),
    format: s.enum(['html', 'markdown'] as const).default('html'),
  }),
  image: s.object({
    ...JournalPageBase,
    type: s.literal('image'),
    src: s.string().default(''),
    assetHash: s.string().nullable().default(null),
    caption: s.string().default(''),
  }),
  pdf: s.object({
    ...JournalPageBase,
    type: s.literal('pdf'),
    src: s.string().default(''),
    assetHash: s.string().nullable().default(null),
    pageNumber: s.number({ int: true, min: 1 }).default(1),
  }),
  video: s.object({
    ...JournalPageBase,
    type: s.literal('video'),
    src: s.string().default(''),
    controls: s.boolean().default(true),
    loop: s.boolean().default(false),
    autoplay: s.boolean().default(false),
    volume: s.number({ min: 0, max: 1 }).default(0.5),
  }),
});
export type JournalPageDocument = Infer<typeof JournalPageSchema>;

export const JournalEntrySchema = s.object({
  ...OwnedDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Новый журнал'),
  img: s.string().nullable().default(null),
  pages: s.array(JournalPageSchema).default(() => []),
  gmNotes: s.string().default(''),
});
export type JournalEntryDocument = Infer<typeof JournalEntrySchema>;

// ---------------------------------------------------------------------------
// RollTable & TableResult
// ---------------------------------------------------------------------------
export const TableResultSchema = s.object({
  ...EmbeddedBaseShape,
  type: s.enum(['text', 'document', 'compendium'] as const).default('text'),
  text: s.string().default(''),
  img: s.string().default(''),
  documentCollection: s.string().nullable().default(null),
  documentId: IdSchema.nullable().default(null),
  weight: s.number({ int: true, min: 1 }).default(1),
  range: s
    .tuple([s.number({ int: true }), s.number({ int: true })])
    .refine(([min, max]) => min <= max, 'Table result range min must be <= max')
    .default([1, 1]),
  drawn: s.boolean().default(false),
});
export type TableResultDocument = Infer<typeof TableResultSchema>;

export const RollTableSchema = s.object({
  ...OwnedDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Таблица бросков'),
  img: s.string().default(''),
  description: s.string().default(''),
  formula: s.string({ nonEmpty: true }).default('1d20'),
  replacement: s.boolean().default(true),
  displayRoll: s.boolean().default(true),
  results: s.array(TableResultSchema).default(() => []),
});
export type RollTableDocument = Infer<typeof RollTableSchema>;

// ---------------------------------------------------------------------------
// Cards (Deck / Hand / Pile) & Card
// ---------------------------------------------------------------------------
export const CardFaceSchema = s.object({
  name: s.string().default(''),
  text: s.string().default(''),
  img: s.string().default(''),
});

export const CardSchema = s.object({
  ...EmbeddedBaseShape,
  name: s.string({ nonEmpty: true }).default('Карта'),
  description: s.string().default(''),
  type: s.string().default('base'),
  suit: s.string().default(''),
  value: s.number().nullable().default(null),
  faces: s.array(CardFaceSchema).default(() => []),
  face: s.number({ int: true, min: 0 }).nullable().default(0),
  back: CardFaceSchema.default(() => ({ name: '', text: '', img: '' })),
  origin: IdSchema.nullable().default(null),
  drawn: s.boolean().default(false),
  sort: s.number({ int: true }).default(0),
});
export type CardDocument = Infer<typeof CardSchema>;

export const CardsSchema = s.object({
  ...OwnedDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Колода'),
  type: s.enum(['deck', 'hand', 'pile'] as const).default('deck'),
  description: s.string().default(''),
  img: s.string().default(''),
  width: s.number({ min: 1 }).nullable().default(null),
  height: s.number({ min: 1 }).nullable().default(null),
  rotation: s.number().default(0),
  displayCount: s.boolean().default(true),
  cards: s.array(CardSchema).default(() => []),
});
export type CardsDocument = Infer<typeof CardsSchema>;

// ---------------------------------------------------------------------------
// Macro
// ---------------------------------------------------------------------------
export const MacroSchema = s.object({
  ...OwnedDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Макрос'),
  type: s.enum(['chat', 'script', 'visual'] as const).default('chat'),
  author: IdSchema.nullable().default(null),
  img: s.string().default(''),
  scope: s.enum(['global', 'actors'] as const).default('global'),
  command: s.string().default(''),
});
export type MacroDocument = Infer<typeof MacroSchema>;

// ---------------------------------------------------------------------------
// Playlist & PlaylistSound (+ Native Delve Music Room link)
// ---------------------------------------------------------------------------
export const PlaylistSoundSchema = s.object({
  ...EmbeddedBaseShape,
  name: s.string({ nonEmpty: true }).default('Трек'),
  description: s.string().default(''),
  path: s.string().default(''),
  assetHash: s.string().nullable().default(null),
  playing: s.boolean().default(false),
  /** When it has begun (Unix time in ms): whoever comes later hears the same place of it. */
  startedAt: s.number({ min: 0 }).nullable().default(null),
  pausedTime: s.number({ min: 0 }).nullable().default(null),
  repeat: s.boolean().default(false),
  volume: s.number({ min: 0, max: 1 }).default(0.5),
  fade: s.number({ int: true, min: 0 }).nullable().default(null),
  sort: s.number({ int: true }).default(0),
});
export type PlaylistSoundDocument = Infer<typeof PlaylistSoundSchema>;

export const PlaylistSchema = s.object({
  ...OwnedDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Плейлист'),
  description: s.string().default(''),
  channel: s.enum(['music', 'environment', 'interface'] as const).default('music'),
  mode: s
    .enum(['sequential', 'shuffle', 'simultaneous', 'disabled'] as const)
    .default('sequential'),
  playing: s.boolean().default(false),
  fade: s.number({ int: true, min: 0 }).default(500),
  sorting: s.enum(['a', 'm'] as const).default('a'),
  sounds: s.array(PlaylistSoundSchema).default(() => []),
  delveMusicRoomId: s.string().nullable().default(null),
});
export type PlaylistDocument = Infer<typeof PlaylistSchema>;

// ---------------------------------------------------------------------------
// Combat & Combatant
// ---------------------------------------------------------------------------
export const CombatantSchema = s.object({
  ...EmbeddedBaseShape,
  actorId: IdSchema.nullable().default(null),
  tokenId: IdSchema.nullable().default(null),
  sceneId: IdSchema.nullable().default(null),
  /** Shared id of a multi-token group (e.g. a PF2e troop) represented by this single combatant. */
  tokenGroupId: IdSchema.nullable().default(null),
  tokenGroupLinked: s.boolean().default(false),
  name: s.string().default('Участник'),
  img: s.string().default(''),
  initiative: s.number().nullable().default(null),
  hidden: s.boolean().default(false),
  defeated: s.boolean().default(false),
  delayed: s.boolean().default(false),
  /** Name or picture given in the window of the combatant; otherwise they follow the token. */
  ownName: s.boolean().default(false),
  ownImg: s.boolean().default(false),
  /** No player runs it: "Roll NPCs" rolls for it, and it wins ties. */
  isNpc: s.boolean().default(true),
  /** Slug of the statistic the initiative was rolled with. */
  initiativeStatistic: s.string().nullable().default(null),
  /** Place among equal initiatives, by initiative: dragged there by the GM. The lower number goes first. */
  tiePriority: s.record(s.number({ int: true })).default(() => ({})),
  /** Rounds in which the events of its turn have already run. */
  roundOfLastTurn: s.number({ int: true }).nullable().default(null),
  roundOfLastTurnEnd: s.number({ int: true }).nullable().default(null),
  gmNotes: s.string().default(''),
});
export type CombatantDocument = Infer<typeof CombatantSchema>;

export const CombatSchema = s.object({
  ...BaseDocumentShape,
  /** The only scene it is seen on; `null` = everywhere. */
  sceneId: IdSchema.nullable().default(null),
  active: s.boolean().default(false),
  started: s.boolean().default(false),
  round: s.number({ int: true, min: 0 }).default(0),
  turn: s.number({ int: true, min: 0 }).nullable().default(null),
  sort: s.number({ int: true }).default(0),
  combatants: s.array(CombatantSchema).default(() => []),
});
export type CombatDocument = Infer<typeof CombatSchema>;

// ---------------------------------------------------------------------------
// ChatMessage
// ---------------------------------------------------------------------------
export const ChatSpeakerSchema = s
  .object({
    scene: IdSchema.nullable().default(null),
    actor: IdSchema.nullable().default(null),
    token: IdSchema.nullable().default(null),
    alias: s.string().nullable().default(null),
  })
  .default(() => ({ scene: null, actor: null, token: null, alias: null }));

export const ChatMessageSchema = s.object({
  ...BaseDocumentShape,
  author: IdSchema,
  timestamp: s.number({ int: true, min: 0 }).default(() => Date.now()),
  style: s.enum(['ic', 'ooc', 'emote', 'roll', 'system'] as const).default('ooc'),
  rollMode: s.enum(ROLL_MODES).default('public'),
  whisper: s.array(IdSchema).default(() => []),
  blind: s.boolean().default(false),
  blindRedacted: s.boolean().default(false),
  speaker: ChatSpeakerSchema,
  flavor: s.string().default(''),
  content: s.string().default(''),
  rolls: s.array(s.record(s.unknown())).default(() => []),
  sound: s.string().nullable().default(null),
  gmNotes: s.string().default(''),
});
export type ChatMessageDocument = Infer<typeof ChatMessageSchema>;

// ---------------------------------------------------------------------------
// Folder
// ---------------------------------------------------------------------------
export const FolderSchema = s.object({
  ...BaseDocumentShape,
  name: s.string({ nonEmpty: true, maxLength: 160 }).default('Новая папка'),
  type: s.enum([
    'Scene',
    'Actor',
    'Item',
    'JournalEntry',
    'RollTable',
    'Cards',
    'Macro',
    'Playlist',
    'CompendiumPack',
  ] as const),
  parentId: IdSchema.nullable().default(null),
  color: ColorHexSchema.nullable().default(null),
  sorting: s.enum(['a', 'm'] as const).default('a'),
  sort: s.number({ int: true }).default(0),
  description: s.string().default(''),
});
export type FolderDocument = Infer<typeof FolderSchema>;

// ---------------------------------------------------------------------------
// CompendiumPack
// ---------------------------------------------------------------------------
export const CompendiumPackSchema = s.object({
  ...BaseDocumentShape,
  label: s.string({ nonEmpty: true, maxLength: 160 }),
  documentType: s.enum([
    'Actor',
    'Item',
    'JournalEntry',
    'Macro',
    'Playlist',
    'RollTable',
    'Scene',
    'Cards',
  ] as const),
  system: s.string().nullable().default(null),
  packageId: s.string({ nonEmpty: true }).default('world'),
  locked: s.boolean().default(true),
  private: s.boolean().default(false),
  ownership: OwnershipSchema.default(() => ({ default: OWNERSHIP_LEVELS.OBSERVER, users: {} })),
  folder: IdSchema.nullable().default(null),
  sort: s.number({ int: true }).default(0),
  entryCount: s.number({ int: true, min: 0 }).default(0),
});
export type CompendiumPackDocument = Infer<typeof CompendiumPackSchema>;

// ---------------------------------------------------------------------------
// FogExploration
// ---------------------------------------------------------------------------
export const FogExplorationSchema = s.object({
  ...BaseDocumentShape,
  sceneId: IdSchema,
  userId: IdSchema.nullable().default(null),
  shared: s.boolean().default(false),
  encoding: s.enum(['rle-base64', 'png-base64', 'asset-hash'] as const).default('rle-base64'),
  explored: s.string().default(''),
  /** Size of the grid of cells `explored` was written for; the scene may have got another one since. */
  cols: s.number({ int: true, min: 0 }).default(0),
  rows: s.number({ int: true, min: 0 }).default(0),
  positions: s.record(s.tuple([s.number(), s.number()])).default(() => ({})),
  timestamp: s.number({ int: true, min: 0 }).default(() => Date.now()),
});
export type FogExplorationDocument = Infer<typeof FogExplorationSchema>;

// ---------------------------------------------------------------------------
// Setting
// ---------------------------------------------------------------------------
export const SettingSchema = s.object({
  ...BaseDocumentShape,
  namespace: s.string({ nonEmpty: true, maxLength: 80 }),
  key: s.string({ nonEmpty: true, maxLength: 120 }),
  scope: s.enum(['world', 'client', 'user'] as const).default('world'),
  userId: IdSchema.nullable().default(null),
  value: s.unknown(),
});
export type SettingDocument = Infer<typeof SettingSchema>;

/** Stable id of the `Setting` document holding `namespace.key` (one per world for world settings). */
export function settingDocumentId(namespace: string, key: string, userId?: string | null): string {
  return userId ? `setting.${namespace}.${key}.${userId}` : `setting.${namespace}.${key}`;
}
