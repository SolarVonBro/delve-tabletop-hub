import {
  DARKNESS_MODES,
  DETECTION_MODE_IDS,
  DOOR_ANIMATIONS,
  GRID_STYLES,
  LIGHT_ANIMATION_TYPES,
  NOTE_ICONS,
  OWNERSHIP_LEVELS,
  REGION_EVENTS,
  REGION_TEXT_AUDIENCES,
  SCENE_WEATHER,
  TELEPORT_PLACEMENTS,
  TOKEN_MOVEMENT_ACTIONS,
  TOKEN_SHAPES,
  TOKEN_TEXTURE_FIT_MODES,
  createDocument,
  shiftShape,
  type ActorDocument,
  type AmbientLightDocument,
  type AmbientSoundDocument,
  type CompendiumPackDocument,
  type CoreEffectDocument,
  type DrawingDocument,
  type GridType,
  type ItemDocument,
  type JournalEntryDocument,
  type JournalPageDocument,
  type NoteDocument,
  type PlaylistDocument,
  type PlaylistSoundDocument,
  type RegionBehaviorDocument,
  type RegionDocument,
  type RegionEvent,
  type RegionShape,
  type RollTableDocument,
  type SceneDocument,
  type SearchableEntry,
  type SoundEffect,
  type TableResultDocument,
  type TileDocument,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** `CONST.TEXT_ANCHOR_POINTS` of Foundry by their numbers. */
const FOUNDRY_TEXT_ANCHORS: readonly NoteDocument['textAnchor'][] = [
  'center',
  'bottom',
  'top',
  'left',
  'right',
];

/** A pin picture that comes with Foundry (`icons/svg/castle.svg`) becomes ours of the same name. */
function notePictureOf(src: string): string {
  const name = /^icons\/svg\/([a-z-]+)\.svg$/.exec(src)?.[1];
  const own = NOTE_ICONS.find((icon) => icon === name);
  return own ?? (src && !name ? src : 'book');
}

function soundEffect(value: unknown): SoundEffect {
  const { type, intensity } = asRecord(value);
  const known = { lowpass: 'lowpass', highpass: 'highpass', reverb: 'reverb' } as const;
  return {
    type: known[asString(type) as keyof typeof known] ?? 'none',
    intensity: Math.max(1, Math.min(10, Math.round(asNumber(intensity, 5)))),
  };
}

function normalizeHex(value: unknown, fallback: string): string;
function normalizeHex(value: unknown, fallback: null): string | null;
function normalizeHex(value: unknown, fallback: string | null): string | null {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toLowerCase()}`;
  }
  return fallback;
}

function preserveFoundryId(raw: JsonRecord): { id?: string } {
  const rawId = asString(raw._id || raw.id).trim();
  return rawId && rawId.length <= 128 ? { id: rawId } : {};
}

// ---------------------------------------------------------------------------
// Foundry Content Link & Secret Section Conversion
// ---------------------------------------------------------------------------

/**
 * Converts legacy Foundry entity references (`@Compendium[...]`, `@Actor[...]`, `@Item[...]`,
 * `@JournalEntry[...]`, `@Scene[...]`, `@RollTable[...]`, `@Macro[...]`, `@Cards[...]`)
 * into standard Delve `@UUID[...]` links while preserving labels and inline rolls.
 */
export function convertFoundryLinks(html: string): string {
  if (!html) return '';
  return html
    .replace(
      /@Compendium\[([^\]]+)\](\{[^}]*\})?/g,
      (_m, target: string, label?: string) => `@UUID[Compendium.${target}]${label ?? ''}`,
    )
    .replace(
      /@(Actor|Item|JournalEntry|Scene|RollTable|Macro|Cards)\[([^\]]+)\](\{[^}]*\})?/g,
      (_m, docType: string, target: string, label?: string) =>
        `@UUID[${docType}.${target}]${label ?? ''}`,
    );
}

/**
 * Separates Foundry `<section class="secret">...</section>` blocks from public HTML
 * so GM-only content is stored in `JournalPage.secretHtml` and isolated at host level.
 */
export function extractFoundrySecrets(html: string): { publicHtml: string; secretHtml: string } {
  if (!html) return { publicHtml: '', secretHtml: '' };
  const secrets: string[] = [];
  const publicHtml = html
    .replace(
      /<section\b[^>]*class=["'][^"']*\bsecret\b[^"']*["'][^>]*>([\s\S]*?)<\/section>/gi,
      (_m, inner: string) => {
        const trimmed = inner.trim();
        if (trimmed) secrets.push(trimmed);
        return '';
      },
    )
    .trim();
  return {
    publicHtml: convertFoundryLinks(publicHtml),
    secretHtml: convertFoundryLinks(secrets.join('\n')),
  };
}

// ---------------------------------------------------------------------------
// Mapping Helpers
// ---------------------------------------------------------------------------

function mapFoundryGridType(code: unknown): GridType {
  switch (asNumber(code, 1)) {
    case 0:
      return 'gridless';
    case 1:
      return 'square';
    case 2:
      return 'hex-odd-r';
    case 3:
      return 'hex-even-r';
    case 4:
      return 'hex-odd-q';
    case 5:
      return 'hex-even-q';
    default:
      return 'square';
  }
}

function mapFoundryWallRestriction(code: unknown): WallDocument['sight'] {
  const n = asNumber(code, 20);
  if (n <= 0) return 'none';
  if (n === 10) return 'limited';
  if (n === 30) return 'proximity';
  if (n >= 40) return 'distance';
  return 'normal';
}

function mapFoundryDoorAnimation(raw: unknown): WallDocument['animation'] {
  const anim = asRecord(raw);
  const base = createDocument('Wall').animation;
  const type = DOOR_ANIMATIONS.find((name) => name === anim.type) ?? 'none';
  return {
    type,
    texture: asString(anim.texture, '') || null,
    flip: asBoolean(anim.flip, false),
    double: asBoolean(anim.double, false),
    direction: asNumber(anim.direction, 1) < 0 ? -1 : 1,
    durationMs: Math.max(0, Math.min(60_000, Math.round(asNumber(anim.duration, base.durationMs)))),
    strength: Math.max(0, Math.min(2, asNumber(anim.strength, 1))),
  };
}

function mapFoundryWallDirection(code: unknown): WallDocument['dir'] {
  const n = asNumber(code, 0);
  if (n === 1) return 'left';
  if (n === 2) return 'right';
  return 'both';
}

function mapFoundryDoorType(code: unknown): WallDocument['door'] {
  const n = asNumber(code, 0);
  if (n === 1) return 'door';
  if (n === 2) return 'secret';
  return 'none';
}

function mapFoundryDoorState(code: unknown): WallDocument['ds'] {
  const n = asNumber(code, 0);
  if (n === 1) return 'open';
  if (n === 2) return 'locked';
  return 'closed';
}

/** Foundry v10-13: 1 fade, 2 roof, 3 radial, 4 vision; v14 keeps the modes as bits: 4 radial, 8 vision. */
function mapFoundryOcclusionMode(code: unknown, core: number): TileDocument['occlusion']['mode'] {
  switch (asNumber(code, 1)) {
    case 0:
      return 'none';
    case 3:
      return 'radial';
    case 4:
      return core >= 14 ? 'radial' : 'vision';
    case 8:
      return 'vision';
    default:
      return 'fade';
  }
}

/** Generation of the core a document was last saved with; the newest if it does not say. */
function foundryGeneration(raw: JsonRecord): number {
  return Number.parseInt(asString(asRecord(raw._stats).coreVersion), 10) || 13;
}

function mapFoundryDisposition(code: unknown): TokenDocument['disposition'] {
  const n = asNumber(code, 0);
  if (n <= -2) return 'secret';
  if (n === -1) return 'hostile';
  if (n >= 1) return 'friendly';
  return 'neutral';
}

function mapFoundryEffectMode(code: unknown): CoreEffectDocument['changes'][number]['mode'] {
  switch (asNumber(code, 2)) {
    case 0:
      return 'custom';
    case 1:
      return 'multiply';
    case 2:
      return 'add';
    case 3:
      return 'downgrade';
    case 4:
      return 'upgrade';
    case 5:
      return 'override';
    default:
      return 'add';
  }
}

function importFoundryEffect(raw: unknown): CoreEffectDocument {
  const e = asRecord(raw);
  const duration = asRecord(e.duration);
  const changes = asArray(e.changes)
    .map((c) => {
      const rec = asRecord(c);
      const key = asString(rec.key).trim();
      if (!key) return null;
      return {
        key,
        mode: mapFoundryEffectMode(rec.mode),
        value: rec.value,
        priority: Math.round(asNumber(rec.priority, 20)),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    id: asString(e._id || e.id) || createDocument('Wall').id,
    schemaVersion: 1,
    flags: asRecord(e.flags) as Record<string, Record<string, unknown>>,
    name: asString(e.name || e.label, 'Эффект') || 'Эффект',
    img: asString(e.img || e.icon),
    disabled: asBoolean(e.disabled, false),
    transfer: asBoolean(e.transfer, true),
    origin: asString(e.origin) || null,
    statuses: asArray(e.statuses).filter((s): s is string => typeof s === 'string'),
    duration: {
      rounds: asNullableNumber(duration.rounds),
      turns: asNullableNumber(duration.turns),
      seconds: asNullableNumber(duration.seconds),
      startTime: asNullableNumber(duration.startTime),
      startRound: asNullableNumber(duration.startRound),
      startTurn: asNullableNumber(duration.startTurn),
    },
    changes,
    system: asRecord(e.system),
  };
}

/** Foundry `CONST.TOKEN_DISPLAY_MODES`. */
function mapFoundryDisplayMode(
  code: unknown,
  fallback: TokenDocument['displayName'],
): TokenDocument['displayName'] {
  switch (asNullableNumber(code)) {
    case 0:
      return 'none';
    case 10:
      return 'control';
    case 20:
      return 'ownerHover';
    case 30:
      return 'hover';
    case 40:
      return 'owner';
    case 50:
      return 'always';
    default:
      return fallback;
  }
}

function pickEnum<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find((v) => v === value) ?? fallback;
}

const clampNumber = (value: unknown, fallback: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, asNumber(value, fallback)));

/** v13 stores an array, v14 an object keyed by mode id. Modes Delve does not know are left out. */
function importFoundryDetectionModes(raw: unknown): TokenDocument['detectionModes'] {
  const entries = Array.isArray(raw)
    ? raw.map(asRecord)
    : Object.entries(asRecord(raw)).map(([id, mode]) => ({ id, ...asRecord(mode) }));
  return entries.flatMap((mode: JsonRecord) => {
    const id = DETECTION_MODE_IDS.find((known) => known === mode.id);
    if (!id) return [];
    const range = asNullableNumber(mode.range);
    return [
      {
        id,
        enabled: asBoolean(mode.enabled, true),
        range: range === null ? null : Math.max(0, range),
      },
    ];
  });
}

/** Changes of an unlinked token against its actor: system data, items (whole documents) and removed items. */
function importFoundryTokenDelta(raw: JsonRecord): Record<string, unknown> {
  const system = asRecord(raw.system ?? raw.data);
  const items = asArray(raw.items).map(asRecord);
  const deletedItemIds = items
    .filter((item) => item._tombstone === true)
    .map((item) => asString(item._id))
    .filter(Boolean);
  const changedItems = items.filter((item) => item._tombstone !== true).map(importFoundryItem);
  return {
    ...(asString(raw.name) ? { name: asString(raw.name) } : {}),
    ...(asString(raw.img) ? { img: asString(raw.img) } : {}),
    ...(Object.keys(system).length > 0 ? { system } : {}),
    ...(changedItems.length > 0 ? { items: changedItems } : {}),
    ...(deletedItemIds.length > 0 ? { deletedItemIds } : {}),
  };
}

/** Fields shared by a placed token and an actor's prototype token. */
function importFoundryTokenBase(tk: JsonRecord, fallbackImg: string) {
  const tex = asRecord(tk.texture);
  const sight = asRecord(tk.sight);
  const ring = asRecord(tk.ring);
  const ringSubject = asRecord(ring.subject);
  const ringColors = asRecord(ring.colors);
  const marker = asRecord(tk.turnMarker);
  const width = clampNumber(tk.width, 1, 0.25, 32);
  const height = clampNumber(tk.height, 1, 0.25, 32);
  const barAttribute = (bar: unknown): string | null => {
    const attribute = asString(asRecord(bar).attribute) || null;
    return attribute === 'attributes.shield' ? 'attributes.shield.hp' : attribute;
  };
  const pf2e = asRecord(asRecord(tk.flags).pf2e);
  const pf2eFlags = {
    ...(typeof pf2e.linkToActorSize === 'boolean' ? { linkToActorSize: pf2e.linkToActorSize } : {}),
    ...(typeof pf2e.autoscale === 'boolean' ? { autoscale: pf2e.autoscale } : {}),
  };

  return {
    displayName: mapFoundryDisplayMode(tk.displayName, 'hover'),
    displayBars: mapFoundryDisplayMode(tk.displayBars, 'owner'),
    bar1: { attribute: tk.bar1 === undefined ? 'attributes.hp' : barAttribute(tk.bar1) },
    bar2: { attribute: barAttribute(tk.bar2) },
    width,
    height,
    depth: clampNumber(tk.depth, Math.max(width, height), 0.25, 32),
    shape: TOKEN_SHAPES[asNumber(tk.shape, 0)] ?? 'ellipse1',
    sort: Math.round(asNumber(tk.sort, 0)),
    rotation: asNumber(tk.rotation, 0),
    lockRotation: asBoolean(tk.lockRotation, false),
    alpha: clampNumber(tk.alpha, 1, 0, 1),
    disposition: mapFoundryDisposition(tk.disposition),
    occludable: { radius: Math.max(0, asNumber(asRecord(tk.occludable).radius, 0)) },
    movementAction: pickEnum(TOKEN_MOVEMENT_ACTIONS, tk.movementAction, 'walk'),
    texture: {
      src: asString(tex.src || tk.img || fallbackImg),
      assetHash: null,
      scaleX: asNumber(tex.scaleX, 1),
      scaleY: asNumber(tex.scaleY, 1),
      anchorX: clampNumber(tex.anchorX, 0.5, 0, 1),
      anchorY: clampNumber(tex.anchorY, 0.5, 0, 1),
      offsetX: asNumber(tex.offsetX, 0),
      offsetY: asNumber(tex.offsetY, 0),
      rotation: asNumber(tex.rotation, 0),
      fit: pickEnum(TOKEN_TEXTURE_FIT_MODES, tex.fit, 'contain'),
      tint: normalizeHex(tex.tint, null),
    },
    ring: {
      enabled: asBoolean(ring.enabled, false),
      subjectSrc: asString(ringSubject.texture) || null,
      subjectScale: clampNumber(ringSubject.scale, 1, 0.2, 3),
      ringColor: normalizeHex(ringColors.ring, '#c9b07a'),
      backgroundColor: normalizeHex(ringColors.background, '#1c1c1e'),
      effects: Math.max(0, Math.round(asNumber(ring.effects, 1))),
    },
    turnMarker: {
      // `CONST.TOKEN_TURN_MARKER_MODES`: 0 disabled, 1 default, 2 custom
      mode:
        marker.mode === 0
          ? ('disabled' as const)
          : marker.mode === 2
            ? ('custom' as const)
            : ('default' as const),
      animation: pickEnum(
        ['spin', 'pulse', 'spinPulse', 'none'] as const,
        marker.animation,
        'spin',
      ),
      src: asString(marker.src) || null,
      disposition: asBoolean(marker.disposition, false),
    },
    sight: {
      enabled: asBoolean(sight.enabled, true),
      range: sight.range === null ? null : Math.max(0, asNumber(sight.range, 0)),
      angle: clampNumber(sight.angle, 360, 0, 360),
      visionMode: pickEnum(
        [
          'basic',
          'darkvision',
          'monochromatic',
          'tremorsense',
          'lightAmplification',
          'blindness',
        ] as const,
        sight.visionMode,
        'basic',
      ),
      color: normalizeHex(sight.color, null),
      attenuation: clampNumber(sight.attenuation, 0.1, 0, 1),
      brightness: clampNumber(sight.brightness, 0, -1, 1),
      saturation: clampNumber(sight.saturation, 0, -1, 1),
      contrast: clampNumber(sight.contrast, 0, -1, 1),
    },
    detectionModes: importFoundryDetectionModes(tk.detectionModes),
    light: importFoundryLightConfig(asRecord(tk.light)),
    ...(Object.keys(pf2eFlags).length > 0 ? { flags: { pf2e: pf2eFlags } } : {}),
  };
}

function importFoundryLightConfig(rawConfig: JsonRecord): AmbientLightDocument['config'] {
  const anim = asRecord(rawConfig.animation);
  const darkness = asRecord(rawConfig.darkness);
  const negative = asBoolean(rawConfig.negative, false);
  return {
    negative,
    // Foundry has no rank of the magic; what darkness it covers its priority says
    darknessRank: negative ? clampNumber(Math.round(asNumber(rawConfig.priority, 0)), 0, 0, 10) : 0,
    priority: Math.round(asNumber(rawConfig.priority, 0)),
    alpha: Math.max(0, Math.min(1, asNumber(rawConfig.alpha, 0.5))),
    angle: Math.max(0, Math.min(360, asNumber(rawConfig.angle, 360))),
    bright: Math.max(0, asNumber(rawConfig.bright, 0)),
    dim: Math.max(0, asNumber(rawConfig.dim, 0)),
    color: normalizeHex(rawConfig.color, null),
    walls: asBoolean(rawConfig.walls, true),
    vision: asBoolean(rawConfig.vision, false),
    coloration: Math.max(0, Math.min(10, Math.round(asNumber(rawConfig.coloration, 1)))),
    attenuation: Math.max(0, Math.min(1, asNumber(rawConfig.attenuation, 0.5))),
    luminosity: Math.max(-1, Math.min(1, asNumber(rawConfig.luminosity, 0.5))),
    saturation: Math.max(-1, Math.min(1, asNumber(rawConfig.saturation, 0))),
    contrast: Math.max(-1, Math.min(1, asNumber(rawConfig.contrast, 0))),
    shadows: Math.max(0, Math.min(1, asNumber(rawConfig.shadows, 0))),
    animation: {
      type: pickEnum(LIGHT_ANIMATION_TYPES, anim.type, 'none'),
      speed: Math.max(0, Math.min(10, asNumber(anim.speed, 5))),
      intensity: Math.max(0, Math.min(10, asNumber(anim.intensity, 5))),
      reverse: asBoolean(anim.reverse, false),
    },
    darkness: {
      min: Math.max(0, Math.min(1, asNumber(darkness.min, 0))),
      max: Math.max(0, Math.min(1, asNumber(darkness.max, 1))),
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Foundry Scene Importer (v10–v13, including wall-height, Levels & Regions)
// ---------------------------------------------------------------------------

export interface FoundrySceneImportResult {
  scene: SceneDocument;
  warnings: string[];
}

/** Shapes that came with Foundry v14, where regions took the place of measured templates. */
function importTemplateShape(
  kind: string,
  sh: Record<string, unknown>,
  gridSize: number,
): RegionShape | null {
  const at = { x: asNumber(sh.x, 0), y: asNumber(sh.y, 0) };
  const size = (key: string, fallback = gridSize): number =>
    Math.max(1, asNumber(sh[key], fallback));
  const rotation = asNumber(sh.rotation, 0);
  const hole = asBoolean(sh.hole, false);
  if (kind === 'circle') return { type: 'circle', ...at, radius: size('radius'), hole };
  if (kind === 'cone') {
    const angle = Math.min(360, size('angle', 90));
    return { type: 'cone', ...at, radius: size('radius'), angle, rotation, hole };
  }
  if (kind === 'line') {
    return { type: 'line', ...at, length: size('length'), width: size('width'), rotation, hole };
  }
  if (kind === 'ring') {
    const innerWidth = Math.max(0, asNumber(sh.innerWidth, 0));
    const outerWidth = Math.max(0, asNumber(sh.outerWidth, 0));
    return { type: 'ring', ...at, radius: size('radius'), innerWidth, outerWidth, hole };
  }
  if (kind !== 'emanation') return null;
  const base = asRecord(sh.base);
  // A token counts its size in squares, the other bases in pixels
  const unit = base.type === 'token' ? gridSize : 1;
  return {
    type: 'emanation',
    base: {
      x: asNumber(base.x, 0),
      y: asNumber(base.y, 0),
      width: Math.max(1, asNumber(base.width, gridSize / unit) * unit),
      height: Math.max(1, asNumber(base.height, gridSize / unit) * unit),
    },
    radius: size('radius'),
    hole,
  };
}

/** Light, darkness and fog of a scene: v12+ keeps them in `environment` and `fog`, v11 in the scene itself. */
function importFoundryAtmosphere(raw: JsonRecord) {
  const env = asRecord(raw.environment);
  const light = asRecord(env.globalLight);
  const range = asRecord(light.darkness);
  const fog = asRecord(raw.fog);
  const colors = asRecord(fog.colors);
  const share = (value: unknown, fallback: number): number => clampNumber(value, fallback, 0, 1);
  const shift = (value: unknown, fallback = 0): number => clampNumber(value, fallback, -1, 1);
  const ambience = (value: unknown, hue: number, luminosity: number) => {
    const look = asRecord(value);
    return {
      hue: share(look.hue, hue / 360) * 360,
      intensity: share(look.intensity, 0),
      luminosity: shift(look.luminosity, luminosity),
      saturation: shift(look.saturation),
      shadows: share(look.shadows, 0),
    };
  };
  return {
    fogExploration: asBoolean(fog.exploration ?? raw.fogExploration, true),
    fogOverlay: asString(fog.overlay || raw.fogOverlay) || null,
    fogColors: {
      unexplored: normalizeHex(colors.unexplored ?? raw.fogUnexploredColor, null),
      explored: normalizeHex(colors.explored ?? raw.fogExploredColor, null),
    },
    globalLight: {
      enabled: asBoolean(light.enabled ?? raw.globalLight, false),
      darknessMin: share(range.min, 0),
      darknessMax: share(range.max ?? raw.globalLightThreshold, 1),
      bright: asBoolean(light.bright, false),
      color: normalizeHex(light.color, null),
      alpha: share(light.alpha, 0.5),
      coloration: Math.round(clampNumber(light.coloration, 1, 0, 10)),
      luminosity: share(light.luminosity, 0),
      saturation: shift(light.saturation),
      contrast: shift(light.contrast),
      shadows: share(light.shadows, 0),
    },
    darkness: share(env.darknessLevel ?? raw.darkness, 0),
    darknessLock: asBoolean(env.darknessLock, false),
    syncDarkness: pickEnum(
      ['default', 'enabled', 'disabled'] as const,
      asRecord(asRecord(raw.flags).pf2e).syncDarkness,
      'default',
    ),
    environment: {
      cycle: asBoolean(env.cycle, true),
      base: ambience(env.base, 0, 0),
      dark: ambience(env.dark, 257, -0.25),
    },
  };
}

/** The last id of a reference: `Scene.a.Region.b` is about `b`. */
const lastIdOf = (uuid: unknown): string => asString(uuid).split('.').at(-1) ?? '';

/** Behaviors of `foundryvtt/pf2e` that tell what a place is like. */
const PLACE_BEHAVIOR_TYPES = new Set(['environment', 'environmentFeature']);

/** A region behavior of Foundry v12 to v14. Scripts come switched off: nobody here has read them yet. */
function importRegionBehavior(item: unknown): RegionBehaviorDocument {
  const raw = asRecord(item);
  const type = asString(raw.type);
  const system = asRecord(raw.system);
  const base = {
    ...preserveFoundryId(raw),
    name: asString(raw.name),
    disabled: asBoolean(raw.disabled, false),
  };
  const known = asArray(system.events).filter((event): event is RegionEvent =>
    (REGION_EVENTS as readonly unknown[]).includes(event),
  );
  const events = system.events === undefined ? {} : { events: known };
  const idsOf = (list: unknown): string[] => asArray(list).map(lastIdOf).filter(Boolean);

  switch (type) {
    case 'teleportToken': {
      const places = [...asArray(system.destinations), system.destination];
      const placement = TELEPORT_PLACEMENTS.find((it) => it === system.placement);
      return createDocument('RegionBehavior', {
        ...base,
        type: 'teleport',
        destinations: places.flatMap((uuid) => {
          const [, sceneId, kind, regionId] = asString(uuid).split('.');
          return sceneId && kind === 'Region' && regionId ? [{ sceneId, regionId }] : [];
        }),
        choice: asBoolean(system.choice, false),
        revealed: asBoolean(system.revealed, false),
        ...(placement ? { placement } : {}),
        snap: asBoolean(system.snap, true),
      });
    }
    case 'changeLevel': {
      const given = asArray(system.movementActions);
      return createDocument('RegionBehavior', {
        ...base,
        type: 'changeLevel',
        movementActions: TOKEN_MOVEMENT_ACTIONS.filter((action) => given.includes(action)),
      });
    }
    case 'adjustDarknessLevel':
      return createDocument('RegionBehavior', {
        ...base,
        type: 'darkness',
        mode: DARKNESS_MODES[asNumber(system.mode, 0)] ?? 'override',
        modifier: Math.max(0, Math.min(1, asNumber(system.modifier, 0))),
      });
    case 'suppressWeather':
      return createDocument('RegionBehavior', { ...base, type: 'suppressWeather' });
    case 'pauseGame':
      return createDocument('RegionBehavior', {
        ...base,
        type: 'pauseGame',
        once: asBoolean(system.once, false),
      });
    case 'displayScrollingText':
      return createDocument('RegionBehavior', {
        ...base,
        ...events,
        type: 'scrollingText',
        text: asString(system.text).slice(0, 500),
        color: normalizeHex(system.color, '#ffffff'),
        visibility: REGION_TEXT_AUDIENCES[asNumber(system.visibility, 2)] ?? 'anyone',
        once: asBoolean(system.once, false),
      });
    case 'applyActiveEffect':
      return createDocument('RegionBehavior', {
        ...base,
        type: 'applyEffect',
        // The effect of an item here is the item itself
        effects: asArray(system.effects)
          .map((uuid) => asString(uuid).replace(/\.ActiveEffect\.[^.]+$/, ''))
          .filter(Boolean),
      });
    case 'executeMacro':
      return createDocument('RegionBehavior', {
        ...base,
        ...events,
        type: 'executeMacro',
        disabled: true,
        macroId: lastIdOf(system.uuid) || null,
      });
    case 'executeScript':
      return createDocument('RegionBehavior', {
        ...base,
        ...events,
        type: 'executeScript',
        disabled: true,
        source: asString(system.source),
      });
    case 'toggleBehavior':
      return createDocument('RegionBehavior', {
        ...base,
        ...events,
        type: 'toggleBehavior',
        enable: idsOf(system.enable),
        disable: idsOf(system.disable),
      });
    case 'modifyMovementCost': {
      const given = asRecord(system.difficulties);
      return createDocument('RegionBehavior', {
        ...base,
        type: 'movementCost',
        difficulties: Object.fromEntries(
          TOKEN_MOVEMENT_ACTIONS.flatMap((action) => {
            const value = given[action];
            if (value === undefined) return [];
            return [
              [action, value === null ? null : Math.max(0, Math.min(100, asNumber(value, 1)))],
            ];
          }),
        ),
      });
    }
    default:
      return createDocument('RegionBehavior', {
        ...base,
        type: 'custom',
        handlerId: type || 'foundry.behavior',
        isPublic: PLACE_BEHAVIOR_TYPES.has(type),
        config: system,
      });
  }
}

const roundPx = (value: number): number => Math.round(value * 100) / 100;
const fromCorner = (value: unknown, corner: number): number => roundPx(asNumber(value, 0) - corner);

/**
 * Where the map begins on the canvas of Foundry: after the padding, which is a whole number of cells, and
 * moved against the offset of the background (`calculateDimensions` of its grids, `Scene#getDimensions`).
 */
function pictureCorner(
  raw: JsonRecord,
  type: GridType,
  size: number,
  scene: { width: number; height: number },
): { x: number; y: number } {
  const padding = clampNumber(raw.padding, 0.25, 0, 0.5);
  const [inRows, inColumns] = [type.endsWith('-r'), type.endsWith('-q')];
  // Rows of hexagons go into each other
  const row = (size * Math.sqrt(3)) / 2;
  const cells = (side: number, step: number): number => Math.ceil((padding * side) / step);
  const columns = cells(scene.width, inColumns ? row : size);
  const rows = cells(scene.height, inRows ? row : size);
  const bg = asRecord(raw.background);
  // After an odd number of rows the map would begin with the other half of a hexagon
  const x = columns * (inColumns ? row : size) + (inRows && rows % 2 === 1 ? size / 2 : 0);
  const y = rows * (inRows ? row : size) + (inColumns && columns % 2 === 1 ? size / 2 : 0);
  return {
    x: x - asNumber(bg.offsetX ?? raw.shiftX, 0),
    y: y - asNumber(bg.offsetY ?? raw.shiftY, 0),
  };
}

export function importFoundryScene(rawInput: unknown): FoundrySceneImportResult {
  const raw = asRecord(rawInput);
  const warnings: string[] = [];

  // Foundry v12/v13 stores `grid` as an object; v10/v11 stores numeric `grid` + `gridType`/`gridDistance`/`gridUnits`
  const gridObj = raw.grid && typeof raw.grid === 'object' ? asRecord(raw.grid) : null;
  const gridSize = Math.max(16, Math.min(1024, asNumber(gridObj ? gridObj.size : raw.grid, 100)));
  const gridType = mapFoundryGridType(gridObj ? gridObj.type : raw.gridType);
  const gridDistance = Math.max(0.1, asNumber(gridObj ? gridObj.distance : raw.gridDistance, 5));
  const gridUnits = asString(gridObj ? gridObj.units : raw.gridUnits, 'фт') || 'фт';
  const gridColor = normalizeHex(gridObj ? gridObj.color : raw.gridColor, '#c9b07a');
  const gridAlpha = Math.max(
    0,
    Math.min(1, asNumber(gridObj ? gridObj.alpha : raw.gridAlpha, 0.2)),
  );

  const bg = asRecord(raw.background);
  const width = Math.max(100, Math.round(asNumber(raw.width, 4000)));
  const height = Math.max(100, Math.round(asNumber(raw.height, 3000)));
  const corner = pictureCorner(raw, gridType, gridSize, { width, height });
  /** Here everything is counted from the corner of the map, there from the corner of its padding. */
  const placeOf = (doc: JsonRecord) => ({
    x: fromCorner(doc.x, corner.x),
    y: fromCorner(doc.y, corner.y),
  });

  // Walls (including `wall-height` module flags)
  const walls: WallDocument[] = asArray(raw.walls).map((item) => {
    const w = asRecord(item);
    const coords = asArray(w.c);
    const flags = asRecord(w.flags);
    const wallHeight = asRecord(flags['wall-height']);
    const bottom = asNullableNumber(wallHeight.bottom);
    const top = asNullableNumber(wallHeight.top);
    const threshold = asRecord(w.threshold);

    return createDocument(
      'Wall',
      {
        c: [
          fromCorner(coords[0], corner.x),
          fromCorner(coords[1], corner.y),
          fromCorner(coords[2], corner.x),
          fromCorner(coords[3], corner.y),
        ],
        move: asNumber(w.move, 20) <= 0 ? 'none' : 'normal',
        sight: mapFoundryWallRestriction(w.sight),
        light: mapFoundryWallRestriction(w.light),
        sound: mapFoundryWallRestriction(w.sound),
        dir: mapFoundryWallDirection(w.dir),
        door: mapFoundryDoorType(w.door),
        ds: mapFoundryDoorState(w.ds),
        doorSound: asString(w.doorSound) || null,
        animation: mapFoundryDoorAnimation(w.animation),
        threshold: {
          light: asNullableNumber(threshold.light),
          sight: asNullableNumber(threshold.sight),
          sound: asNullableNumber(threshold.sound),
          attenuation: asBoolean(threshold.attenuation, false),
        },
        elevation: {
          bottom,
          top: bottom !== null && top !== null && top < bottom ? bottom : top,
        },
        flags: { foundry: { sourceId: asString(w._id) } },
      },
      preserveFoundryId(w),
    );
  });

  // Lights (including Foundry v12/v13 negative darkness lights)
  const lights: AmbientLightDocument[] = asArray(raw.lights).map((item) => {
    const l = asRecord(item);
    return createDocument(
      'AmbientLight',
      {
        ...placeOf(l),
        elevation: asNumber(l.elevation, 0),
        rotation: asNumber(l.rotation, 0),
        walls: asBoolean(l.walls, true),
        vision: asBoolean(l.vision, false),
        hidden: asBoolean(l.hidden, false),
        config: importFoundryLightConfig(asRecord(l.config)),
      },
      preserveFoundryId(l),
    );
  });

  // Ambient Sounds
  const sounds: AmbientSoundDocument[] = asArray(raw.sounds).map((item) => {
    const snd = asRecord(item);
    const d = asRecord(snd.darkness);
    const effects = asRecord(snd.effects);
    return createDocument(
      'AmbientSound',
      {
        ...placeOf(snd),
        elevation: asNumber(snd.elevation, 0),
        radius: Math.max(0, asNumber(snd.radius, 20)),
        path: asString(snd.path),
        repeat: asBoolean(snd.repeat, true),
        volume: Math.max(0, Math.min(1, asNumber(snd.volume, 0.5))),
        walls: asBoolean(snd.walls, true),
        easing: asBoolean(snd.easing, true),
        hidden: asBoolean(snd.hidden, false),
        darkness: {
          min: Math.max(0, Math.min(1, asNumber(d.min, 0))),
          max: Math.max(0, Math.min(1, asNumber(d.max, 1))),
        },
        effects: { base: soundEffect(effects.base), muffled: soundEffect(effects.muffled) },
      },
      preserveFoundryId(snd),
    );
  });

  // Tiles (those of the foreground by elevation, with the flags of Levels)
  const core = foundryGeneration(raw);
  const foregroundElevation = asNumber(raw.foregroundElevation, 20);
  const tiles: TileDocument[] = asArray(raw.tiles).map((item) => {
    const t = asRecord(item);
    const tex = asRecord(t.texture);
    const occ = asRecord(t.occlusion);
    const rest = asRecord(t.restrictions);
    const flags = asRecord(t.flags);
    const levelsFlags = asRecord(flags.levels);
    const video = asRecord(t.video);
    const isRoof = asBoolean(t.roof, false) || asNumber(occ.mode, 1) === 2;
    const elevation =
      asNullableNumber(levelsFlags.rangeBottom) ??
      // Before v12 a tile above the tokens had a flag and no elevation
      (asNumber(t.elevation, 0) ||
        (isRoof || asBoolean(t.overhead, false) ? foregroundElevation : 0));

    return createDocument(
      'Tile',
      {
        texture: {
          src: asString(tex.src || t.img),
          assetHash: null,
          scaleX: asNumber(tex.scaleX, 1),
          scaleY: asNumber(tex.scaleY, 1),
          tint: normalizeHex(tex.tint, null),
          alphaThreshold: Math.max(0, Math.min(1, asNumber(tex.alphaThreshold, 0.75))),
        },
        ...placeOf(t),
        width: Math.max(1, asNumber(t.width, 100)),
        height: Math.max(1, asNumber(t.height, 100)),
        elevation,
        sort: Math.round(asNumber(t.sort ?? t.z, 0)),
        rotation: asNumber(t.rotation, 0),
        alpha: Math.max(0, Math.min(1, asNumber(t.alpha, 1))),
        hidden: asBoolean(t.hidden, false),
        locked: asBoolean(t.locked, false),
        restrictions: {
          light: asBoolean(rest.light, isRoof),
          weather: asBoolean(rest.weather, isRoof),
        },
        occlusion: {
          mode: mapFoundryOcclusionMode(occ.mode, core),
          alpha: Math.max(0, Math.min(1, asNumber(occ.alpha, 0))),
        },
        video: {
          loop: asBoolean(video.loop, true),
          autoplay: asBoolean(video.autoplay, true),
          volume: Math.max(0, Math.min(1, asNumber(video.volume, 0))),
        },
      },
      preserveFoundryId(t),
    );
  });

  // Scene Regions (Foundry v12 / v13)
  const regions: RegionDocument[] = asArray(raw.regions).map((item) => {
    const r = asRecord(item);
    const shapes: RegionShape[] = [];
    for (const sItem of asArray(r.shapes)) {
      const sh = asRecord(sItem);
      const kind = asString(sh.type);
      if (kind === 'rectangle') {
        shapes.push({
          type: 'rectangle',
          x: asNumber(sh.x, 0),
          y: asNumber(sh.y, 0),
          width: Math.max(1, asNumber(sh.width, 100)),
          height: Math.max(1, asNumber(sh.height, 100)),
          rotation: asNumber(sh.rotation, 0),
          hole: asBoolean(sh.hole, false),
        });
      } else if (kind === 'ellipse') {
        shapes.push({
          type: 'ellipse',
          x: asNumber(sh.x, 0),
          y: asNumber(sh.y, 0),
          radiusX: Math.max(1, asNumber(sh.radiusX, 50)),
          radiusY: Math.max(1, asNumber(sh.radiusY, 50)),
          rotation: asNumber(sh.rotation, 0),
          hole: asBoolean(sh.hole, false),
        });
      } else if (kind === 'polygon') {
        const pts = asArray(sh.points).map((p) => asNumber(p, 0));
        if (pts.length >= 6) {
          shapes.push({
            type: 'polygon',
            points: pts,
            hole: asBoolean(sh.hole, false),
          });
        }
      } else {
        const shape = importTemplateShape(
          kind,
          sh,
          Math.max(1, asNumber(asRecord(raw.grid).size, 100)),
        );
        if (shape) shapes.push(shape);
      }
    }

    const behaviors = asArray(r.behaviors).map(importRegionBehavior);

    const elev = asRecord(r.elevation);
    // CONST.REGION_VISIBILITY
    const visibility = (['layer', 'gm', 'always', 'observer', 'layerUnlocked'] as const)[
      asNumber(r.visibility, 0)
    ];
    const restriction = asRecord(r.restriction);
    const restrictionType = (['move', 'sight', 'light', 'sound'] as const).find(
      (type) => type === restriction.type,
    );

    return createDocument(
      'Region',
      {
        name: asString(r.name, 'Регион') || 'Регион',
        color: normalizeHex(r.color, '#c9b07a'),
        shapes: shapes.map((shape) => shiftShape(shape, -corner.x, -corner.y)),
        elevation: {
          bottom: asNullableNumber(elev.bottom),
          top: asNullableNumber(elev.top),
        },
        ...(visibility ? { visibility } : {}),
        highlightMode: r.highlightMode === 'coverage' ? 'coverage' : 'shapes',
        displayMeasurements: asBoolean(r.displayMeasurements, false),
        restriction: {
          enabled: asBoolean(restriction.enabled, false),
          type: restrictionType ?? 'move',
          priority: Math.max(0, Math.trunc(asNumber(restriction.priority, 0))),
        },
        attachment: { token: asString(asRecord(r.attachment).token) || null },
        locked: asBoolean(r.locked, false),
        behaviors,
      },
      preserveFoundryId(r),
    );
  });

  // Notes (Map Pins)
  const notes: NoteDocument[] = asArray(raw.notes).map((item) => {
    const n = asRecord(item);
    return createDocument(
      'Note',
      {
        entryId: asString(n.entryId) || null,
        pageId: asString(n.pageId) || null,
        ...placeOf(n),
        elevation: asNumber(n.elevation, 0),
        sort: Math.round(asNumber(n.sort, 0)),
        icon: notePictureOf(asString(asRecord(n.texture).src) || asString(n.icon)),
        iconSize: Math.max(32, Math.min(1000, asNumber(n.iconSize, 40))),
        iconTint: normalizeHex(asRecord(n.texture).tint ?? n.iconTint, null),
        text: asString(n.text),
        fontFamily: asString(n.fontFamily) === 'Signika' ? '' : asString(n.fontFamily),
        fontSize: Math.max(8, Math.min(128, asNumber(n.fontSize, 32))),
        textAnchor: FOUNDRY_TEXT_ANCHORS[asNumber(n.textAnchor, 1)] ?? 'bottom',
        textColor: normalizeHex(n.textColor, '#ffffff'),
        global: asBoolean(n.global, false),
      },
      preserveFoundryId(n),
    );
  });

  // Drawings
  const drawings: DrawingDocument[] = asArray(raw.drawings).map((item) => {
    const d = asRecord(item);
    const sh = asRecord(d.shape);
    const shapeTypeRaw = asString(sh.type, 'r');
    const shapeType =
      shapeTypeRaw === 'e' || shapeTypeRaw === 'ellipse'
        ? 'ellipse'
        : shapeTypeRaw === 'p' || shapeTypeRaw === 'polygon'
          ? 'polygon'
          : shapeTypeRaw === 'f' || shapeTypeRaw === 'freehand'
            ? 'freehand'
            : 'rect';
    return createDocument(
      'Drawing',
      {
        ...placeOf(d),
        elevation: asNumber(d.elevation, 0),
        sort: Math.round(asNumber(d.sort ?? d.z, 0)),
        rotation: asNumber(d.rotation, 0),
        // Before v13 the factor was doubled when the line was drawn
        bezierFactor: Math.max(0, Math.min(1, asNumber(d.bezierFactor, 0) * (core < 13 ? 2 : 1))),
        interface: asBoolean(d.interface, false),
        shape: {
          type: shapeType,
          width: Math.max(0, asNumber(sh.width, 100)),
          height: Math.max(0, asNumber(sh.height, 100)),
          points: asArray(sh.points).map((p) => asNumber(p, 0)),
        },
        fillType: (['none', 'solid', 'pattern'] as const)[asNumber(d.fillType, 0)] ?? 'none',
        texture: asString(d.texture) || null,
        fillColor: normalizeHex(d.fillColor, '#c9b07a'),
        fillAlpha: Math.max(0, Math.min(1, asNumber(d.fillAlpha, 0.3))),
        strokeWidth: Math.max(0, asNumber(d.strokeWidth, 4)),
        strokeColor: normalizeHex(d.strokeColor, '#e6e4e0'),
        strokeAlpha: Math.max(0, Math.min(1, asNumber(d.strokeAlpha, 1))),
        text: asString(d.text),
        fontFamily: asString(d.fontFamily, ''),
        fontSize: Math.max(6, Math.min(256, asNumber(d.fontSize, 24))),
        textColor: normalizeHex(d.textColor, '#e6e4e0'),
        textAlpha: Math.max(0, Math.min(1, asNumber(d.textAlpha, 1))),
        hidden: asBoolean(d.hidden, false),
        locked: asBoolean(d.locked, false),
      },
      preserveFoundryId(d),
    );
  });

  // Tokens
  const tokens: TokenDocument[] = asArray(raw.tokens).map((item) => {
    const tk = asRecord(item);
    return createDocument(
      'Token',
      {
        ...importFoundryTokenBase(tk, ''),
        name: asString(tk.name, 'Токен') || 'Токен',
        actorId: asString(tk.actorId) || null,
        actorLink: asBoolean(tk.actorLink, false),
        ...placeOf(tk),
        elevation: asNumber(tk.elevation, 0),
        hidden: asBoolean(tk.hidden, false),
        locked: asBoolean(tk.locked, false),
        delta: importFoundryTokenDelta(asRecord(tk.delta ?? tk.actorData)),
      },
      preserveFoundryId(tk),
    );
  });

  const bgSrc = asString(bg.src || raw.img);
  if (
    bgSrc &&
    !bgSrc.startsWith('http') &&
    !bgSrc.startsWith('data:') &&
    !bgSrc.startsWith('asset://')
  ) {
    warnings.push(
      `Фоновое изображение сцены "${bgSrc}" ссылается на локальный путь Foundry — загрузите файл текстуры отдельно при необходимости.`,
    );
  }

  const initial = asRecord(raw.initial);
  const systemId = asString(asRecord(raw._stats).systemId) || 'pf2e';
  const system = asRecord(raw.flags)[systemId];
  const level = asNumber(asRecord(raw.ownership).default, OWNERSHIP_LEVELS.NONE);
  const { NONE, LIMITED, OBSERVER, OWNER } = OWNERSHIP_LEVELS;
  // The grid begins at the corner of the padding; rows of hexagons repeat after two
  const row = gridSize * Math.sqrt(3);
  const periodX = gridType.endsWith('-q') ? row : gridSize;
  const periodY = gridType.endsWith('-r') ? row : gridSize;
  const gridShift = (at: number, period: number): number =>
    roundPx((((-at % period) + period) % period) % period);

  const scene = createDocument(
    'Scene',
    {
      name:
        asString(raw.name, 'Импортированная сцена (Foundry)') || 'Импортированная сцена (Foundry)',
      navigation: asBoolean(raw.navigation, true),
      navOrder: Math.round(asNumber(raw.navOrder, 0)),
      navName: asString(raw.navName),
      background: {
        src: bgSrc,
        assetHash: null,
        color: normalizeHex(raw.backgroundColor, '#1c1c1e'),
        scaleX: asNumber(bg.scaleX, 1),
        scaleY: asNumber(bg.scaleY, 1),
        rotation: asNumber(bg.rotation, 0),
      },
      foreground: asString(raw.foreground) || null,
      foregroundElevation,
      width,
      height,
      padding: Math.max(0, Math.min(1, asNumber(raw.padding, 0.25))),
      grid: {
        type: gridType,
        size: gridSize,
        distance: gridDistance,
        units: gridUnits,
        color: gridColor,
        alpha: gridAlpha,
        offsetX: gridShift(corner.x, periodX),
        offsetY: gridShift(corner.y, periodY),
        style: pickEnum(GRID_STYLES, gridObj?.style, 'solidLines'),
        thickness: clampNumber(gridObj?.thickness, 1, 0.5, 10),
      },
      ...(asNullableNumber(initial.x) !== null && asNullableNumber(initial.y) !== null
        ? { initialView: { ...placeOf(initial), scale: clampNumber(initial.scale, 1, 0.05, 10) } }
        : {}),
      journalId: asString(raw.journal) || null,
      journalPageId: asString(raw.journalEntryPage) || null,
      playlistId: asString(raw.playlist) || null,
      playlistSoundId: asString(raw.playlistSound) || null,
      weather: pickEnum(
        SCENE_WEATHER,
        raw.weather === 'autumnLeaves' ? 'leaves' : raw.weather,
        'none',
      ),
      ownership: {
        default: [LIMITED, OBSERVER, OWNER].find((it) => it === level) ?? NONE,
        users: {},
      },
      tokenVision: asBoolean(raw.tokenVision, true),
      ...importFoundryAtmosphere(raw),
      walls,
      lights,
      sounds,
      tiles,
      regions,
      notes,
      drawings,
      tokens,
      flags: {
        foundry: { sourceId: asString(raw._id) },
        // What the game system keeps about the scene
        ...(system ? { [systemId]: asRecord(system) } : {}),
      },
    },
    preserveFoundryId(raw),
  );

  return { scene, warnings };
}

// ---------------------------------------------------------------------------
// 2. Foundry Item & Actor Importers
// ---------------------------------------------------------------------------

export function importFoundryItem(rawInput: unknown): ItemDocument {
  const raw = asRecord(rawInput);
  const system = { ...asRecord(raw.system ?? raw.data) };
  const desc = asRecord(system.description);
  if (typeof desc.value === 'string') {
    system.description = { ...desc, value: convertFoundryLinks(desc.value) };
  }

  return createDocument(
    'Item',
    {
      name: asString(raw.name, 'Предмет') || 'Предмет',
      type: asString(raw.type, 'base') || 'base',
      img: asString(raw.img),
      system,
      effects: asArray(raw.effects).map(importFoundryEffect),
      flags: { foundry: { sourceId: asString(raw._id) } },
    },
    preserveFoundryId(raw),
  );
}

export function importFoundryActor(rawInput: unknown): ActorDocument {
  const raw = asRecord(rawInput);
  const proto = asRecord(raw.prototypeToken ?? raw.token);
  const system = { ...asRecord(raw.system ?? raw.data) };

  // Convert Foundry links inside common actor notes/biography fields
  const details = asRecord(system.details);
  if (typeof details.publicNotes === 'string') {
    system.details = { ...details, publicNotes: convertFoundryLinks(details.publicNotes) };
  }

  return createDocument(
    'Actor',
    {
      name: asString(raw.name, 'Актор') || 'Актор',
      type: asString(raw.type, 'base') || 'base',
      img: asString(raw.img),
      system,
      items: asArray(raw.items).map(importFoundryItem),
      effects: asArray(raw.effects).map(importFoundryEffect),
      prototypeToken: {
        ...importFoundryTokenBase(proto, asString(raw.img)),
        name: asString(proto.name || raw.name, 'Токен') || 'Токен',
        actorLink: asBoolean(proto.actorLink, false),
        appendNumber: asBoolean(proto.appendNumber, false),
        prependAdjective: asBoolean(proto.prependAdjective, false),
        randomImg: asBoolean(proto.randomImg, false),
      },
      flags: { foundry: { sourceId: asString(raw._id) } },
    },
    preserveFoundryId(raw),
  );
}

// ---------------------------------------------------------------------------
// 3. Foundry JournalEntry Importer (v10–v13 Multi-Page & v9 Legacy)
// ---------------------------------------------------------------------------

export function importFoundryJournal(rawInput: unknown): JournalEntryDocument {
  const raw = asRecord(rawInput);
  const rawPages = asArray(raw.pages);
  const pages: JournalPageDocument[] = [];

  if (rawPages.length > 0) {
    for (let idx = 0; idx < rawPages.length; idx++) {
      const p = asRecord(rawPages[idx]);
      const pType = asString(p.type, 'text');
      const titleObj = asRecord(p.title);
      const name = asString(p.name, `Страница ${idx + 1}`) || `Страница ${idx + 1}`;
      const sort = Math.round(asNumber(p.sort, idx * 10));
      const title = {
        show: asBoolean(titleObj.show, true),
        level: Math.max(1, Math.min(4, Math.round(asNumber(titleObj.level, 1)))),
      };

      if (pType === 'image') {
        const imgObj = asRecord(p.image);
        pages.push(
          createDocument(
            'JournalPage',
            {
              type: 'image',
              name,
              sort,
              title,
              src: asString(p.src),
              caption: asString(imgObj.caption),
            },
            preserveFoundryId(p),
          ),
        );
      } else if (pType === 'pdf') {
        pages.push(
          createDocument(
            'JournalPage',
            {
              type: 'pdf',
              name,
              sort,
              title,
              src: asString(p.src),
            },
            preserveFoundryId(p),
          ),
        );
      } else if (pType === 'video') {
        const vid = asRecord(p.video);
        pages.push(
          createDocument(
            'JournalPage',
            {
              type: 'video',
              name,
              sort,
              title,
              src: asString(p.src),
              controls: asBoolean(vid.controls, true),
              loop: asBoolean(vid.loop, false),
              autoplay: asBoolean(vid.autoplay, false),
              volume: Math.max(0, Math.min(1, asNumber(vid.volume, 0.5))),
            },
            preserveFoundryId(p),
          ),
        );
      } else {
        const textObj = asRecord(p.text);
        const rawHtml = asString(textObj.content || p.content);
        const { publicHtml, secretHtml } = extractFoundrySecrets(rawHtml);
        pages.push(
          createDocument(
            'JournalPage',
            {
              type: 'text',
              name,
              sort,
              title,
              content: publicHtml,
              secretHtml,
              format: asNumber(textObj.format, 1) === 2 ? 'markdown' : 'html',
            },
            preserveFoundryId(p),
          ),
        );
      }
    }
  } else if (typeof raw.content === 'string') {
    // Legacy Foundry v9 single-body JournalEntry
    const { publicHtml, secretHtml } = extractFoundrySecrets(raw.content);
    pages.push(
      createDocument('JournalPage', {
        type: 'text',
        name: asString(raw.name, 'Страница 1') || 'Страница 1',
        content: publicHtml,
        secretHtml,
      }),
    );
  }

  return createDocument(
    'JournalEntry',
    {
      name: asString(raw.name, 'Журнал (Foundry)') || 'Журнал (Foundry)',
      img: asString(raw.img) || null,
      pages,
      flags: { foundry: { sourceId: asString(raw._id) } },
    },
    preserveFoundryId(raw),
  );
}

// ---------------------------------------------------------------------------
// 4. Foundry RollTable & Playlist Importers
// ---------------------------------------------------------------------------

export function importFoundryRollTable(rawInput: unknown): RollTableDocument {
  const raw = asRecord(rawInput);
  const results: TableResultDocument[] = asArray(raw.results).map((item) => {
    const r = asRecord(item);
    const rawType = r.type;
    let type: TableResultDocument['type'] = 'text';
    if (rawType === 1 || rawType === 'document') type = 'document';
    else if (rawType === 2 || rawType === 'pack' || rawType === 'compendium') type = 'compendium';

    const rangeArr = asArray(r.range);
    const min = Math.round(asNumber(rangeArr[0], 1));
    const max = Math.max(min, Math.round(asNumber(rangeArr[1], min)));

    return createDocument(
      'TableResult',
      {
        type,
        text: convertFoundryLinks(asString(r.text || r.description)),
        img: asString(r.img),
        documentCollection: asString(r.documentCollection) || null,
        documentId: asString(r.documentId) || null,
        weight: Math.max(1, Math.round(asNumber(r.weight, 1))),
        range: [min, max],
        drawn: asBoolean(r.drawn, false),
      },
      preserveFoundryId(r),
    );
  });

  return createDocument(
    'RollTable',
    {
      name: asString(raw.name, 'Таблица бросков') || 'Таблица бросков',
      img: asString(raw.img),
      description: convertFoundryLinks(asString(raw.description)),
      formula: asString(raw.formula, '1d20') || '1d20',
      replacement: asBoolean(raw.replacement, true),
      displayRoll: asBoolean(raw.displayRoll, true),
      results,
      flags: { foundry: { sourceId: asString(raw._id) } },
    },
    preserveFoundryId(raw),
  );
}

export function importFoundryPlaylist(rawInput: unknown): PlaylistDocument {
  const raw = asRecord(rawInput);
  const modeCode = asNumber(raw.mode, 0);
  const mode: PlaylistDocument['mode'] =
    modeCode < 0
      ? 'disabled'
      : modeCode === 1
        ? 'shuffle'
        : modeCode === 2
          ? 'simultaneous'
          : 'sequential';

  const channelRaw = asString(raw.channel, 'music');
  const channel: PlaylistDocument['channel'] =
    channelRaw === 'environment' || channelRaw === 'interface' ? channelRaw : 'music';

  const sounds: PlaylistSoundDocument[] = asArray(raw.sounds).map((item, idx) => {
    const s = asRecord(item);
    return createDocument(
      'PlaylistSound',
      {
        name: asString(s.name, `Трек ${idx + 1}`) || `Трек ${idx + 1}`,
        description: asString(s.description),
        path: asString(s.path),
        playing: false,
        repeat: asBoolean(s.repeat, false),
        volume: Math.max(0, Math.min(1, asNumber(s.volume, 0.5))),
        fade: asNullableNumber(s.fade),
        sort: Math.round(asNumber(s.sort, idx * 10)),
      },
      preserveFoundryId(s),
    );
  });

  return createDocument(
    'Playlist',
    {
      name: asString(raw.name, 'Плейлист') || 'Плейлист',
      description: asString(raw.description),
      channel,
      mode,
      fade: Math.max(0, Math.round(asNumber(raw.fade, 500))),
      sorting: asString(raw.sorting) === 'm' ? 'm' : 'a',
      sounds,
      flags: { foundry: { sourceId: asString(raw._id) } },
    },
    preserveFoundryId(raw),
  );
}

// ---------------------------------------------------------------------------
// 5. Foundry Compendium Pack Importer (JSON Array or NeDB/LevelDB NDJSON)
// ---------------------------------------------------------------------------

export interface FoundryCompendiumMeta {
  id?: string;
  label: string;
  documentType: CompendiumPackDocument['documentType'];
  system?: string | null;
  packageId?: string;
}

export interface FoundryCompendiumImportResult {
  pack: CompendiumPackDocument;
  documents: Record<string, unknown>[];
  entries: SearchableEntry[];
}

export function importFoundryCompendium(
  rawOrNdjson: string | readonly unknown[],
  meta: FoundryCompendiumMeta,
): FoundryCompendiumImportResult {
  let rawDocs: unknown[];
  if (typeof rawOrNdjson === 'string') {
    const trimmed = rawOrNdjson.trim();
    if (trimmed.startsWith('[')) {
      rawDocs = JSON.parse(trimmed) as unknown[];
    } else {
      rawDocs = trimmed
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as unknown);
    }
  } else {
    rawDocs = [...rawOrNdjson];
  }

  const pack = createDocument(
    'CompendiumPack',
    {
      label: meta.label,
      documentType: meta.documentType,
      system: meta.system ?? null,
      packageId: meta.packageId ?? 'foundry-import',
      entryCount: rawDocs.length,
    },
    meta.id ? { id: meta.id } : undefined,
  );

  const documents: Record<string, unknown>[] = [];
  const entries: SearchableEntry[] = [];

  for (const rawItem of rawDocs) {
    let doc: Record<string, unknown>;
    switch (meta.documentType) {
      case 'Scene':
        doc = importFoundryScene(rawItem).scene;
        break;
      case 'Actor':
        doc = importFoundryActor(rawItem);
        break;
      case 'Item':
        doc = importFoundryItem(rawItem);
        break;
      case 'JournalEntry':
        doc = importFoundryJournal(rawItem);
        break;
      case 'RollTable':
        doc = importFoundryRollTable(rawItem);
        break;
      case 'Playlist':
        doc = importFoundryPlaylist(rawItem);
        break;
      default:
        doc = asRecord(rawItem);
        break;
    }

    const id = asString(doc.id, createDocument('Wall').id);
    const name = asString(doc.name, 'Без названия');
    const sys = asRecord(doc.system);
    const traits = asRecord(sys.traits);
    const levelObj = asRecord(sys.level);
    const tags = asArray(traits.value).filter((t): t is string => typeof t === 'string');

    documents.push(doc);
    entries.push({
      id,
      documentType: meta.documentType,
      name,
      tags,
      source: 'compendium',
      packId: pack.id,
      system: meta.system ?? undefined,
      level: asNullableNumber(levelObj.value ?? sys.level) ?? undefined,
      rarity: asString(traits.rarity) || undefined,
      img: asString(doc.img) || null,
    });
  }

  pack.entryCount = documents.length;
  return { pack, documents, entries };
}

// ---------------------------------------------------------------------------
// 6. Auto-detecting Foundry Single-File Importer (for drag & drop in UI)
// ---------------------------------------------------------------------------

export type FoundryAutoImportResult =
  | { documentType: 'Scene'; document: SceneDocument; warnings: string[] }
  | { documentType: 'Actor'; document: ActorDocument; warnings: string[] }
  | { documentType: 'Item'; document: ItemDocument; warnings: string[] }
  | { documentType: 'JournalEntry'; document: JournalEntryDocument; warnings: string[] }
  | { documentType: 'RollTable'; document: RollTableDocument; warnings: string[] }
  | { documentType: 'Playlist'; document: PlaylistDocument; warnings: string[] };

export function autoImportFoundryJson(input: string | unknown): FoundryAutoImportResult {
  const parsed = typeof input === 'string' ? (JSON.parse(input) as unknown) : input;
  const rec = asRecord(parsed);

  if (Array.isArray(rec.walls) || Array.isArray(rec.lights) || rec.grid !== undefined) {
    const res = importFoundryScene(rec);
    return { documentType: 'Scene', document: res.scene, warnings: res.warnings };
  }
  if (Array.isArray(rec.pages) || (typeof rec.content === 'string' && !rec.formula)) {
    return { documentType: 'JournalEntry', document: importFoundryJournal(rec), warnings: [] };
  }
  if (Array.isArray(rec.results) && typeof rec.formula === 'string') {
    return { documentType: 'RollTable', document: importFoundryRollTable(rec), warnings: [] };
  }
  if (Array.isArray(rec.sounds) && rec.channel !== undefined) {
    return { documentType: 'Playlist', document: importFoundryPlaylist(rec), warnings: [] };
  }
  if (rec.prototypeToken !== undefined || Array.isArray(rec.items)) {
    return { documentType: 'Actor', document: importFoundryActor(rec), warnings: [] };
  }
  return { documentType: 'Item', document: importFoundryItem(rec), warnings: [] };
}
