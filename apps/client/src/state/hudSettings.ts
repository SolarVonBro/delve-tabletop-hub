import type { SettingDefinition } from '@delve/sdk';

/**
 * `pf2e-hud` settings. All are per device (scope `client`), except the health status table and what the
 * players see of an encounter, which the GM decides for the whole world.
 */
export type TokenHudActivation = 'first' | 'second' | 'hover' | 'disabled';
export type TokenHudMode = 'exploded' | 'left' | 'right';
export type TooltipDistanceMode = 'never' | 'idiot' | 'smart' | 'weird';
export type PersistentHudDisplay = 'left' | 'middle' | 'disabled';
export type PersistentHudSelection = 'manual' | 'select' | 'combat';

export interface HudSettings {
  tokenActivation: TokenHudActivation;
  tokenMode: TokenHudMode;
  tooltipDistance: TooltipDistanceMode;
  tooltipStatus: boolean;
  tooltipDelay: number;
  tooltipDraw: number;
  persistentDisplay: PersistentHudDisplay;
  persistentSelection: PersistentHudSelection;
  shortcutSlots: number;
  autoFill: boolean;
  tokenAvatar: boolean;
  shiftEffect: boolean;
  useModifiers: boolean;
  highestSpeed: boolean;
  alwaysFilter: boolean;
  showEffectPanel: boolean;
  cleanPortrait: boolean;
  lockOwned: boolean;
  showEffects: boolean;
  trackerEnabled: boolean;
  trackerScaling: boolean;
  trackerCollapsed: boolean;
  trackerStarted: boolean;
  trackerPartyObserved: boolean;
}

function define(
  key: keyof HudSettings,
  type: 'boolean' | 'number' | 'select',
  value: unknown,
  extra: Partial<SettingDefinition<unknown>> = {},
): SettingDefinition<unknown> {
  return {
    key: `hud.${key}`,
    name: `game.hudSettings.${key}.name`,
    hint: `game.hudSettings.${key}.hint`,
    scope: 'client',
    type,
    default: value,
    ...extra,
  };
}

function choices(key: keyof HudSettings, values: readonly string[]): Partial<SettingDefinition<unknown>> {
  return {
    choices: Object.fromEntries(values.map((v) => [v, `game.hudSettings.${key}.choices.${v}`])),
  };
}

export const HUD_SETTINGS: readonly SettingDefinition<unknown>[] = [
  define('tokenActivation', 'select', 'first', choices('tokenActivation', ['first', 'second', 'hover', 'disabled'])),
  define('tokenMode', 'select', 'exploded', choices('tokenMode', ['exploded', 'left', 'right'])),
  define('tooltipDistance', 'select', 'idiot', choices('tooltipDistance', ['never', 'idiot', 'smart', 'weird'])),
  define('tooltipStatus', 'boolean', true),
  define('tooltipDelay', 'number', 250, { range: { min: 0, max: 2000, step: 50 } }),
  define('tooltipDraw', 'number', 4, { range: { min: 0, max: 20, step: 1 } }),
  define('persistentDisplay', 'select', 'left', choices('persistentDisplay', ['left', 'middle', 'disabled'])),
  define('persistentSelection', 'select', 'manual', choices('persistentSelection', ['manual', 'select', 'combat'])),
  define('shortcutSlots', 'number', 0, { range: { min: 0, max: 36, step: 2 } }),
  define('autoFill', 'boolean', true),
  define('tokenAvatar', 'boolean', false),
  define('shiftEffect', 'boolean', false),
  define('useModifiers', 'boolean', true),
  define('highestSpeed', 'boolean', false),
  define('alwaysFilter', 'boolean', false),
  define('showEffectPanel', 'boolean', true),
  define('trackerEnabled', 'boolean', true),
  define('trackerScaling', 'boolean', true),
  define('trackerStarted', 'boolean', false, { scope: 'world', combat: true }),
  define('trackerPartyObserved', 'boolean', false, { scope: 'world', combat: true }),
  define('trackerCollapsed', 'boolean', false, { hidden: true }),
  define('cleanPortrait', 'boolean', false, { hidden: true }),
  define('lockOwned', 'boolean', false, { hidden: true }),
  define('showEffects', 'boolean', true, { hidden: true }),
];

/** Stored value, or the default when a saved value is not (or no longer) allowed. */
export function readHudSettings(get: (key: string) => unknown): HudSettings {
  const out: Record<string, unknown> = {};
  for (const def of HUD_SETTINGS) {
    const raw = get(def.key);
    let value = def.default;
    if (def.type === 'boolean' && typeof raw === 'boolean') value = raw;
    else if (def.type === 'select' && typeof raw === 'string' && def.choices && raw in def.choices) {
      value = raw;
    } else if (def.type === 'number' && typeof raw === 'number' && Number.isFinite(raw)) {
      value = Math.min(def.range?.max ?? raw, Math.max(def.range?.min ?? raw, raw));
    }
    out[def.key.slice('hud.'.length)] = value;
  }
  return out as unknown as HudSettings;
}

/** The Token HUD is off when the Persistent HUD already follows the selection (`token.ts` `_configurate`). */
export function tokenHudEnabled(s: HudSettings): boolean {
  return (
    s.tokenActivation !== 'disabled' &&
    (s.persistentDisplay === 'disabled' || s.persistentSelection !== 'select')
  );
}

// --- Per-world, per-device HUD data: persistent actor, favourites, journal --------------------------

export const OWNED_ACTORS_LIMIT = 8;

export interface HudWorldData {
  /** Persistent actor: a linked actor, or one unlinked token (`tokenId`). */
  savedActorId: string | null;
  savedTokenId: string | null;
  favorites: string[];
  journalId: string | null;
}

/** Every trial world has an id of its own, so the device forgets the worlds saved longest ago. */
export const WORLDS_KEPT = 100;

export function withRecentWorld<T>(all: Record<string, T>, key: string, data: T): Record<string, T> {
  const others = Object.entries(all).filter(([other]) => other !== key);
  return Object.fromEntries([...others, [key, data] as const].slice(-WORLDS_KEPT));
}

const WORLD_KEY = 'delve.hud.world.v1';
const EMPTY: HudWorldData = { savedActorId: null, savedTokenId: null, favorites: [], journalId: null };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function safeStorage(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readAll(storage: Store | null): Record<string, Partial<HudWorldData>> {
  try {
    const data = JSON.parse(storage?.getItem(WORLD_KEY) ?? '{}') as unknown;
    return data && typeof data === 'object' ? (data as Record<string, Partial<HudWorldData>>) : {};
  } catch {
    return {};
  }
}

const id = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function loadHudWorldData(key: string, storage: Store | null = safeStorage()): HudWorldData {
  const raw = readAll(storage)[key];
  if (!raw) return { ...EMPTY, favorites: [] };
  return {
    savedActorId: id(raw.savedActorId),
    savedTokenId: id(raw.savedTokenId),
    journalId: id(raw.journalId),
    favorites: Array.isArray(raw.favorites)
      ? raw.favorites.filter((f): f is string => typeof f === 'string').slice(0, OWNED_ACTORS_LIMIT)
      : [],
  };
}

export function saveHudWorldData(
  key: string,
  data: HudWorldData,
  storage: Store | null = safeStorage(),
): void {
  try {
    storage?.setItem(WORLD_KEY, JSON.stringify(withRecentWorld(readAll(storage), key, data)));
  } catch {
    // Quota or private mode: the choice still applies until the page is closed.
  }
}

/** Newest favourite first, without duplicates, at most eight. */
export function addFavorite(favorites: readonly string[], actorId: string): string[] {
  return [actorId, ...favorites.filter((f) => f !== actorId)].slice(0, OWNED_ACTORS_LIMIT);
}

// --- Distance label ---------------------------------------------------------------------------------

const FEET = new Set(['ft', 'feet', 'фт', 'фут', 'футы', "'"]);

/** Tooltip distance: feet, metres or squares; scenes with other units show their own value. */
export function formatHudDistance(
  distance: number,
  gridUnits: string,
  mode: TooltipDistanceMode,
): { value: string; unit: 'feet' | 'meter' | 'square' | null } | null {
  if (mode === 'never') return null;
  if (!FEET.has(gridUnits.trim().toLowerCase())) return { value: distance.toFixed(0), unit: null };
  if (mode === 'smart') return { value: (distance * 0.3).toFixed(1), unit: 'meter' };
  if (mode === 'weird') return { value: (distance * 0.2).toFixed(0), unit: 'square' };
  return { value: distance.toFixed(0), unit: 'feet' };
}
