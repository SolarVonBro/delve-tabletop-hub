import {
  DOOR_SOUND_RADIUS,
  TOKEN_PRIVACY_NAMESPACE,
  TOKEN_PRIVACY_SETTING_KEYS,
  applyPlayerTokenPatch,
  buildPlayerToken,
  TOKEN_NAMES_SETTING_KEY,
  filterDocumentForUser,
  tokenPrivacyFromSettings,
  type ActorViewFilter,
  CORE_PERMISSIONS_SETTING,
  DEFAULT_WORLD_PERMISSIONS,
  hasWorldPermission,
  normalizeWorldPermissions,
  settingDocumentId,
  DiceEngine,
  OWNERSHIP_LEVELS,
  carryAttachedRegions,
  USER_ROLES,
  buildCardRolls,
  buildChatCardRecord,
  cardOfMessage,
  chatVisibility,
  canControlToken,
  canCreateDocument,
  canDelete,
  canEdit,
  canObserve,
  cloneDefault,
  createDocument,
  addFogCells,
  decodeFogRleBase64,
  volumeAt,
  encodeFogRleBase64,
  fogDocumentId,
  fogGridSize,
  readFogCells,
  filterCollectionForUser,
  generateId,
  hasPlayerOwner,
  isGamemaster,
  isPrimaryGamemaster,
  resolveChatVoice,
  isEffectAreaShape,
  mayBrowseScene,
  resolveOwnership,
  rollInlineFormulas,
  textOriginFlags,
  type ItemDocument,
  safeDeepMerge,
  serializeRoll,
  sha256Hex,
  validateDocument,
  verifyUserPasswordProof,
  type AclUser,
  withholdScripts,
  type ActorDocument,
  type ChatMessageDocument,
  fightingTokens,
  recordMovement,
  type CombatDocument,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type EmbeddedDocumentType,
  type HostFilterContext,
  type JournalEntryDocument,
  type RegionDocument,
  type SceneDocument,
  type SettingDocument,
  type StorageAdapter,
  type TokenRemainsReader,
  CARD_ACTION_PREFIX,
  type ChatCardFollowUp,
  type ChatCardOutcomeNote,
  type RollCheckRef,
  type RollDamageRef,
  type RollEdits,
  type RegionTextAudience,
  type RerollKeep,
  type RollInspection,
  type StructuredChatCardInput,
  type TextLinkRef,
  type StructuredRollCard,
  type TokenDocument,
  type TokenPrivacy,
  type UserDocument,
  type UserRole,
  type WallDocument,
  type WorldPermissionKey,
  type WorldPermissionMatrix,
  type WorldDocument,
} from '@delve/shared';
import {
  PROTOCOL_VERSION,
  decodeEphemeralMessage,
  connectionQuality,
  decodeStateMessage,
  encodeEphemeralMessage,
  encodeStateMessage,
  type AuthMethod,
  type ClientCommand,
  type ClientCommandAction,
  type CombatantAct,
  type DoorSoundMessage,
  type EphemeralWireMessage,
  type ScenePictures,
  type SharedImage,
  type SharedSheet,
  type TokenTexts,
  type ItemTransfer,
  type TradeAct,
  type RegionNotice,
  type RegionQuestion,
  type TradeEvent,
  type TradeParty,
  type UserTargets,
  type JoinUserOption,
  type LobbyCharacterChoice,
  type LobbyPlayerInfo,
  type MoveWaypoint,
  type PresenceMessage,
  type StateWireMessage,
  type WireDeltaOp,
  type WorldJoinInfo,
} from '../protocol/index.js';
import type { PeerLink } from '../transport/index.js';
import {
  DeltaRingBuffer,
  computeFilteredOpsForUser,
  computeRefilterOps,
  computeVisibilityOps,
  filterItemsForUser,
  type DeltaLogEntry,
} from './deltaLog.js';

export type TokenMoveValidator = (params: {
  scene: SceneDocument;
  token: TokenDocument;
  x: number;
  y: number;
  elevation: number;
  /** How it moves from now on, when the move changes that. */
  movementAction?: TokenDocument['movementAction'];
  /** Token positions between the start and (x, y); absent when the peer did not say how it moved. */
  waypoints?: readonly MoveWaypoint[];
  user: AclUser;
}) => {
  allowed: boolean;
  /** Where the token gets, when something on the way keeps it, and the points it has passed. */
  x?: number;
  y?: number;
  elevation?: number;
  waypoints?: readonly MoveWaypoint[];
  reason?: string;
};

/** How a token got to its new place. */
export interface TokenWay {
  /** Points between the start and the end. */
  readonly waypoints?: readonly MoveWaypoint[];
}

/** Whether the creatures of a player are close enough to use a door. */
export type DoorUseValidator = (params: {
  scene: SceneDocument;
  wall: WallDocument;
  user: AclUser;
}) => boolean;

/**
 * Verifies that a joining peer controls the Delve account it claims (`auth.join.delveUid`). The host issues a
 * one-time nonce, the peer writes it into its own `worlds/{delveWorldId}/members/{uid}` record (only that
 * account may), and `verify` reads it back. Without a verifier, claims are ignored and peers join as guests.
 */
export interface DelveIdentityVerifier {
  readonly delveWorldId: string;
  verify(delveUid: string, nonce: string): Promise<boolean>;
}

/** Speaker a player names in `chat.send` / `chat.roll`. */
interface PeerSpeaker {
  readonly sceneId?: string | null;
  readonly actorId?: string | null;
  readonly tokenId?: string | null;
  readonly alias?: string | null;
}

const MAX_ROLLS_PER_MESSAGE = 20;
const MAX_TRADE_GOODS = 1000;
const MAX_TRADE_PIECES = 1_000_000_000;

/** A check of a player as the host is about to roll it. */
export interface PlayerRoll {
  readonly user: UserDocument;
  readonly formula: string;
  readonly card: StructuredRollCard;
  readonly speaker: ChatMessageDocument['speaker'];
}

/**
 * Completes the check of a player with what only the host knows: the DC of the target, flanking, flat
 * checks. `rolled` receives the finished message, so that its result can be applied.
 */
export interface PlayerRollResolver {
  prepare(roll: PlayerRoll): PreparedPlayerRoll | Promise<PreparedPlayerRoll>;
  /** What the player sees before the roll; `null` = the system does not know this check. */
  preview?(roll: Omit<PlayerRoll, 'formula'>): unknown;
  rolled(message: ChatMessageDocument, user: UserDocument): void;
  /** Item, spell or action card of a player: buttons only for the owner, the DC as the world shows it. */
  prepareCard?(card: PlayerCard, by: Pick<PlayerRoll, 'user' | 'speaker'>): PlayerCard;
  /** Damage of a card, applied to creatures the player runs, or taken back; the answer is for the player. */
  applyDamage?(request: PlayerDamage): unknown;
  undoDamage?(message: ChatMessageDocument, user: UserDocument): unknown;
  /** The player's own check once more; the answer says why it was not possible. */
  reroll?(
    message: ChatMessageDocument,
    choice: { readonly resource?: string; readonly keep: RerollKeep },
    user: UserDocument,
  ): unknown;
  /** The total of a check becomes the initiative of its creature. */
  setInitiative?(message: ChatMessageDocument, user: UserDocument): unknown;
  /** Hit points typed over a token the player runs. */
  damageToken?(request: {
    readonly user: UserDocument;
    readonly tokenId: string;
    readonly amount: number;
  }): unknown;
  /** A turn, a delay or leaving the encounter, for a combatant the player runs. */
  actInCombat?(request: PlayerCombatAct): unknown;
  addToCombat?(request: {
    readonly user: UserDocument;
    readonly combatId: string;
    readonly tokenIds: readonly string[];
  }): unknown;
  /** A trade between two users; the answer is a `TradeNote` when it cannot be done. */
  trade?(request: { readonly user: UserDocument; readonly act: TradeAct }): unknown;
  /** The answer to a question of a region (`askAboutRegion`). */
  answerRegion?(request: {
    readonly user: UserDocument;
    readonly questionId: string;
    readonly optionId: string | null;
  }): unknown;
  /** Loot: the resolver checks what the player may take; the answer says why it was not possible. */
  transferItem?(request: { readonly user: UserDocument; readonly transfer: ItemTransfer }): unknown;
}

export interface PlayerCombatAct {
  readonly user: UserDocument;
  readonly combatId: string;
  readonly combatantId: string;
  readonly act: CombatantAct;
}

/** Checked by the host: the player sees the message and owns every token. */
export interface PlayerDamage {
  readonly user: UserDocument;
  readonly message: ChatMessageDocument;
  readonly rollIndex: number;
  readonly multiplier: number;
  readonly addend: number;
  readonly tokenIds: readonly string[];
  readonly shieldBlock?: string | true;
}

const DAMAGE_MULTIPLIERS: readonly number[] = [-1, 0.5, 1, 2, 3];
const COMBATANT_ACTS: readonly CombatantAct[] = [
  'endTurn',
  'previousTurn',
  'delay',
  'join',
  'remove',
];

export interface PreparedPlayerRoll {
  readonly formula: string;
  /** Somebody else than the player speaks for: damage of a text comes from its creature. */
  readonly speaker?: ChatMessageDocument['speaker'];
  /** Seen by fewer people than the player asked for: initiative of a hidden creature. */
  readonly rollMode?: ChatMessageDocument['rollMode'];
  readonly card: StructuredRollCard;
}

export type PlayerCard = Omit<StructuredChatCardInput, 'content'>;

export interface HostStateEngineOptions {
  /** Proof of Delve identity for joining players (host signed in to Delve with the world bound). */
  delveIdentity?: DelveIdentityVerifier;
  world: WorldDocument;
  gmUser: UserDocument;
  storage?: StorageAdapter;
  /**
   * Role permissions used until the world setting `core.permissions` exists in the host state
   * (that setting, edited in Settings -> Permissions, always wins).
   */
  permissions?: WorldPermissionMatrix;
  /** Optional room password (stored hashed in memory — never transmitted in cleartext). */
  password?: string | null;
  /** Delta batching interval in ms (default 16 ms; set 0 for immediate flush). */
  batchWindowMs?: number;
  maxDeltaHistory?: number;
  maxPeers?: number;
  tokenMoveValidator?: TokenMoveValidator;
  doorUseValidator?: DoorUseValidator;
  rollResolver?: PlayerRollResolver;
  /** What the game system shows of an actor to a player who does not own it. */
  actorView?: ActorViewFilter;
  /** What everybody may take from a dead creature. */
  tokenRemains?: TokenRemainsReader;
  diceEngine?: DiceEngine;
  /**
   * Ping every player this often to measure round-trip time and connection quality
   * (0 = off, the default; `HostSessionController` uses 4 s). Changes reach everyone's roster.
   */
  peerPingIntervalMs?: number;
}

interface ConnectedPeerSession {
  peerId: string;
  link: PeerLink;
  user: UserDocument | null;
  authenticated: boolean;
  authMethod: AuthMethod;
  /** A join waiting for the answer to its Delve identity challenge. */
  pendingDelve?: {
    msg: Extract<StateWireMessage, { type: 'auth.join' }>;
    cleanName: string;
    nonce: string;
    expiresAt: number;
  };
  /** A join waiting for the HMAC password proof of a world user. */
  pendingUser?: {
    msg: Extract<StateWireMessage, { type: 'auth.join' }>;
    targetUserId: string;
    nonce: string;
    expiresAt: number;
  };
  rttMs: number;
  lastSeenAt: number;
  /** When the last answer to a host ping arrived (0 = none yet). */
  lastPongAt: number;
  /** When the first unanswered host ping was sent (0 = none outstanding). */
  pingSentAt: number;
  pendingOps: WireDeltaOp[];
  pendingAckCmdIds: string[];
  pendingFromSeq: number | null;
  pendingToSeq: number;
  /** The player has every change visible to it up to this host seq. */
  deliveredSeq: number;
  /** Changes were dropped while this link was down; catch up when it is back. */
  missedDeltas: boolean;
  unsubFrame: () => void;
  unsubState: () => void;
}

const DEFAULT_PLAYER_COLORS = [
  '#c9b07a',
  '#5fa8d3',
  '#7bc96f',
  '#e07a5f',
  '#b5838d',
  '#f2cc8f',
  '#81b29a',
  '#a890fe',
];

const EMBEDDED_TYPE_BY_FIELD: Record<string, Record<string, EmbeddedDocumentType>> = {
  Scene: {
    tokens: 'Token',
    walls: 'Wall',
    lights: 'AmbientLight',
    sounds: 'AmbientSound',
    tiles: 'Tile',
    drawings: 'Drawing',
    notes: 'Note',
    regions: 'Region',
  },
  JournalEntry: { pages: 'JournalPage' },
  RollTable: { results: 'TableResult' },
  Cards: { cards: 'Card' },
  Playlist: { sounds: 'PlaylistSound' },
  Combat: { combatants: 'Combatant' },
};

/** Regions go with the tokens they are attached to, whoever has moved them. */
function carryRegions(before: Readonly<SceneDocument>, after: SceneDocument): void {
  if (before.tokens === after.tokens) return;
  if (!after.regions.some(({ attachment }) => attachment.token)) return;
  const old = new Map(before.regions.map((region) => [region.id, region]));
  after.regions = carryAttachedRegions(
    after.regions,
    new Map(before.tokens.map((token) => [token.id, token])),
    new Map(after.tokens.map((token) => [token.id, token])),
    after.grid.size,
    // The canvas of the GM has carried it already, or somebody has changed it in the same step
    (region) => {
      const was = old.get(region.id);
      return was !== region && JSON.stringify(was?.shapes) !== JSON.stringify(region.shapes);
    },
  ) as RegionDocument[];
}

const ALL_COLLECTIONS: readonly CoreDocumentType[] = [
  'World',
  'User',
  'Scene',
  'Actor',
  'Item',
  'JournalEntry',
  'RollTable',
  'Cards',
  'Macro',
  'Playlist',
  'Combat',
  'ChatMessage',
  'Folder',
  'CompendiumPack',
  'FogExploration',
  'Setting',
];

/** More targets than this from one user are not shared. */
const MAX_TARGETS = 200;
/** The ruler of one person goes no further than this many points. */
const MAX_RULER_POINTS = 256;
const DELVE_PROOF_TIMEOUT_MS = 60_000;

/** More than a drag ruler ever holds: a longer list is not a path somebody drew. */
const MAX_MOVE_WAYPOINTS = 128;

/** The waypoints of a move from an untrusted peer: `undefined` when absent, `null` when malformed. */
function readWaypoints(raw: unknown): MoveWaypoint[] | undefined | null {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length > MAX_MOVE_WAYPOINTS) return null;
  const out: MoveWaypoint[] = [];
  for (const point of raw as unknown[]) {
    const { x, y, elevation } = (point ?? {}) as Record<string, unknown>;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (elevation !== undefined && !Number.isFinite(elevation)) return null;
    out.push({
      x: x as number,
      y: y as number,
      ...(elevation !== undefined ? { elevation: elevation as number } : {}),
    });
  }
  return out;
}

/** A move a player may take back (`cmdId` of the move is its key). */
interface RememberedMove {
  readonly sceneId: string;
  readonly before: TokenDocument;
  readonly after: TokenDocument;
}
/** As many steps as the history of a canvas layer has in Foundry v13. */
const MAX_REMEMBERED_MOVES = 100;

const UNREPLACEABLE_KEYS = new Set(['id', '__proto__', 'constructor', 'prototype']);
const ROLL_KINDS = new Set(['check', 'attack', 'damage', 'spell', 'save', 'skill']);

type LoggedChange = Pick<DeltaLogEntry, 'collection' | 'id' | 'beforeDoc' | 'afterDoc'>;

function isTokenPrivacySetting(entry: LoggedChange, systemId: string): boolean {
  if (entry.collection !== 'Setting') return false;
  const doc = (entry.afterDoc ?? entry.beforeDoc) as SettingDocument | null;
  if (doc?.scope === 'world' && doc.namespace === systemId && doc.key === TOKEN_NAMES_SETTING_KEY) {
    return true;
  }
  return (
    doc?.namespace === TOKEN_PRIVACY_NAMESPACE &&
    doc.scope === 'world' &&
    TOKEN_PRIVACY_SETTING_KEYS.has(doc.key)
  );
}

/** The game system may show an actor differently by its own settings. */
function isSystemSetting(entry: LoggedChange, systemId: string): boolean {
  if (entry.collection !== 'Setting') return false;
  const doc = (entry.afterDoc ?? entry.beforeDoc) as SettingDocument | null;
  return doc?.scope === 'world' && doc.namespace === systemId;
}

/** Whether the players' view of a token's name was switched on this scene. */
function nameplatesChanged(entry: LoggedChange): boolean {
  if (entry.collection !== 'Scene' || !entry.beforeDoc || !entry.afterDoc) return false;
  const before = (entry.beforeDoc as SceneDocument).tokens;
  const after = (entry.afterDoc as SceneDocument).tokens;
  if (before === after) return false;
  const modes = new Map(before.map((t) => [t.id, t.displayName]));
  return after.some((t) => modes.has(t.id) && modes.get(t.id) !== t.displayName);
}

/** Whether an actor change gave this user more or less of the actor. */
function ownershipChanged(entry: LoggedChange, user: AclUser): boolean {
  if (entry.collection !== 'Actor') return false;
  const before = entry.beforeDoc as ActorDocument | null;
  const after = entry.afterDoc as ActorDocument | null;
  return resolveOwnership(before?.ownership, user) !== resolveOwnership(after?.ownership, user);
}

/** Whether an actor change gave the actor its first player owner or took the last one away. */
function playerOwnerChanged(entry: LoggedChange, users: readonly AclUser[]): boolean {
  if (entry.collection !== 'Actor') return false;
  return (
    hasPlayerOwner(entry.beforeDoc as ActorDocument | null, users) !==
    hasPlayerOwner(entry.afterDoc as ActorDocument | null, users)
  );
}

/** A user joined the world, left it or got another role: the set of player-owned actors may differ. */
function userRoleChanged(entry: LoggedChange): boolean {
  if (entry.collection !== 'User') return false;
  const before = entry.beforeDoc as UserDocument | null;
  const after = entry.afterDoc as UserDocument | null;
  return before?.role !== after?.role;
}

const DEGREES_OF_SUCCESS = ['criticalSuccess', 'success', 'failure', 'criticalFailure'] as const;

function clampText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

const outcomesOf = (entry: Record<string, unknown>) => {
  const outcomes = entry['outcomes'];
  return Array.isArray(outcomes)
    ? { outcomes: DEGREES_OF_SUCCESS.filter((d) => outcomes.includes(d)) }
    : {};
};

const cleanTraits = (traits: readonly unknown[]): string[] =>
  traits
    .slice(0, 32)
    .map((tr) => clampText(tr, 40))
    .filter(Boolean);

function cleanActions(actions: unknown): ChatCardFollowUp[] {
  if (!Array.isArray(actions)) return [];
  return actions.slice(0, 16).flatMap((a) => {
    const entry = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
    const label = clampText(entry['label'], 80);
    const actionId = clampText(entry['actionId'], 200);
    if (!label || !actionId.startsWith(CARD_ACTION_PREFIX)) return [];
    const dc = Number(entry['dc'] ?? NaN);
    return [
      {
        label,
        actionId,
        ...outcomesOf(entry),
        ...(entry['bySelected'] === true ? { bySelected: true } : {}),
        ...(Number.isFinite(dc) ? { dc: Math.max(0, Math.min(199, Math.trunc(dc))) } : {}),
        ...(entry['after'] === 'damage' || entry['after'] === 'template'
          ? { after: entry['after'] }
          : {}),
        ...(typeof entry['row'] === 'string' ? { row: entry['row'].slice(0, 20) } : {}),
        ...(typeof entry['actionCost'] === 'string'
          ? { actionCost: entry['actionCost'].slice(0, 12) }
          : {}),
        ...(entry['disabled'] === true ? { disabled: true } : {}),
      },
    ];
  });
}

/** Picture and action cost of a card. */
function cleanLook(raw: Record<string, unknown>): { img?: string; actionCost?: string } {
  // Pictures of the system only: any other address would be opened by every player
  const img = clampText(raw['img'], 300);
  const cost = raw['actionCost'];
  return {
    ...(/^\.\/systems\/[\w./-]+$/.test(img) && !img.includes('..') ? { img } : {}),
    ...(typeof cost === 'number' || typeof cost === 'string'
      ? { actionCost: String(cost).slice(0, 12) }
      : {}),
  };
}

/** Every part of the damage with its types. */
const MAX_DAMAGE_FORMULA = 600;

const cleanSlug = (value: unknown): string => clampText(value, 80).replace(/[^\w:.+-]/g, '');

const cleanOptions = (options: readonly unknown[]): string[] =>
  options
    .slice(0, 32)
    .map((option) => clampText(option, 120))
    .filter(Boolean);

const DAMAGE_SOURCES = ['strike', 'spell', 'blast', 'text'] as const;
const STRIKE_USAGES = ['thrown', 'melee', 'melee-thrown'] as const;
const DAMAGE_USAGES = [...STRIKE_USAGES, 'ranged'] as const;
const DAMAGE_OUTCOMES = ['criticalSuccess', 'success', 'failure'] as const;

const usageOf = (value: unknown): Pick<RollCheckRef, 'usage'> => {
  const usage = STRIKE_USAGES.find((known) => known === value);
  return usage ? { usage } : {};
};

/** Names what deals the damage; the host counts it itself. */
function cleanDamageRef(value: unknown): RollDamageRef | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const source = DAMAGE_SOURCES.find((known) => known === raw['source']);
  const item = cleanSlug(raw['item']);
  if (!source || !item) return null;
  const usage = DAMAGE_USAGES.find((known) => known === raw['usage']);
  const outcome = DAMAGE_OUTCOMES.find((known) => known === raw['outcome']);
  const [entry, variant, damageType] = ['entry', 'variant', 'damageType'].map((key) =>
    cleanSlug(raw[key]),
  );
  const rank = Math.trunc(Number(raw['rank'] ?? NaN));
  const message = idFrom(raw['message']);
  const { map, cost, options } = raw;
  return {
    source,
    item,
    ...(usage ? { usage } : {}),
    ...(entry ? { entry } : {}),
    ...(rank >= 1 && rank <= 10 ? { rank } : {}),
    ...(variant ? { variant } : {}),
    ...(damageType ? { damageType } : {}),
    ...(cost === 1 || cost === 2 ? { cost } : {}),
    ...(outcome ? { outcome } : {}),
    ...(map === 1 || map === 2 ? { map } : {}),
    ...(Array.isArray(options) ? { options: cleanOptions(options) } : {}),
    ...linkOf(raw['link']),
    ...(message ? { message } : {}),
  };
}

const MAX_ITEM_LENGTH = 40_000;

/** An item that goes along with a card. It is read as data only and never gets onto an actor. */
function cleanCardItem(value: unknown): ItemDocument | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const [id, type] = [cleanSlug(raw['id']), cleanSlug(raw['type'])];
  const { system } = raw;
  if (!id || !type || !system || typeof system !== 'object') return null;
  if (JSON.stringify(system).length > MAX_ITEM_LENGTH) return null;
  const img = clampText(raw['img'], 300);
  return createDocument('Item', {
    id,
    type,
    name: clampText(raw['name'], 200),
    img: /^(\.\/)?systems\/[\w./-]+$/.test(img) && !img.includes('..') ? img : '',
    system: system as Record<string, unknown>,
  });
}

const LINK_ORIGINS = ['actorId', 'tokenId', 'itemId', 'messageId'] as const;

/** The link in a text a roll comes from. Whether the player may use the text, the workspace decides. */
function linkOf(value: unknown): { link?: TextLinkRef } {
  if (!value || typeof value !== 'object') return {};
  const raw = value as Record<string, unknown>;
  const params = Object.entries((raw['params'] ?? {}) as Record<string, unknown>)
    .slice(0, 24)
    .flatMap(([key, text]) => {
      const known = clampText(text, key === 'value' ? 1_000 : 400);
      return /^[a-z-]{1,24}$/.test(key) && known ? [[key, known] as const] : [];
    });
  const origins = LINK_ORIGINS.flatMap((key) => {
    const id = clampText(raw[key], 64);
    return id ? [[key, id] as const] : [];
  });
  return { link: { params: Object.fromEntries(params), ...Object.fromEntries(origins) } };
}

function cleanNotes(notes: unknown): ChatCardOutcomeNote[] {
  if (!Array.isArray(notes)) return [];
  return notes.slice(0, 8).flatMap((note) => {
    const entry = (note && typeof note === 'object' ? note : {}) as Record<string, unknown>;
    const text = clampText(entry['text'], 700);
    const title = clampText(entry['title'], 120);
    return text ? [{ text, ...(title ? { title } : {}), ...outcomesOf(entry) }] : [];
  });
}

function cleanKinds(raw: unknown): { damageKinds?: ('damage' | 'healing')[] } {
  const kinds = (['damage', 'healing'] as const).filter(
    (kind) => Array.isArray(raw) && raw.includes(kind),
  );
  return kinds.length > 0 ? { damageKinds: kinds } : {};
}

/** Only the GM reads it, as plain text. */
function cleanInspection(value: unknown): { inspect?: RollInspection } {
  if (!value || typeof value !== 'object') return {};
  const raw = value as Record<string, unknown>;
  const type = cleanSlug(raw['type']);
  if (!type) return {};
  return {
    inspect: {
      type,
      domains: clampText(raw['domains'], 2000),
      options: clampText(raw['options'], 20_000),
    },
  };
}

/** Card of a player without a roll of its own: only known fields, only sane sizes. */
export function sanitizeChatCard(card: unknown): PlayerCard {
  const raw = (card && typeof card === 'object' ? card : {}) as Record<string, unknown>;
  const damageFormula = clampText(raw['damageFormula'], MAX_DAMAGE_FORMULA);
  const damageType = clampText(raw['damageType'], 40);
  const damageRef = cleanDamageRef(raw['damageRef']);
  const actions = cleanActions(raw['actions']);
  const notes = cleanNotes(raw['notes']);
  const area = (raw['template'] ?? {}) as Record<string, unknown>;
  const areaLabel = clampText(area['label'], 80);
  const { shape } = area;
  const size = (key: string): number => {
    const value = Number(area[key]);
    return Number.isFinite(value) ? Math.max(0, Math.min(1000, value)) : 0;
  };
  return {
    title: clampText(raw['title'], 200),
    ...(Array.isArray(raw['traits']) ? { traits: cleanTraits(raw['traits']) } : {}),
    ...(damageFormula ? { damageFormula } : {}),
    ...(damageType ? { damageType } : {}),
    ...(damageRef ? { damageRef } : {}),
    ...cleanKinds(raw['damageKinds']),
    ...cleanLook(raw),
    ...(Array.isArray(raw['footer'])
      ? { footer: raw['footer'].slice(0, 12).map((line) => clampText(line, 120)) }
      : {}),
    ...(raw['footerHidden'] === true ? { footerHidden: true } : {}),
    ...(raw['collapsed'] === true ? { collapsed: true } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    ...(isEffectAreaShape(shape) && size('distance') > 0
      ? {
          template: {
            shape,
            distance: size('distance'),
            ...(size('width') > 0 ? { width: size('width') } : {}),
            ...(areaLabel ? { label: areaLabel } : {}),
          },
        }
      : {}),
    ...(actions.length > 0 ? { actions } : {}),
    ...cleanInspection(raw['inspect']),
  };
}

/**
 * A roll card comes from an untrusted peer: keep known fields only, with bounded sizes and types.
 * The degree of success is never taken from the peer; the host derives it from its own roll and the DC.
 */
export function sanitizeRollCard(card: unknown): StructuredRollCard {
  const raw = (card && typeof card === 'object' ? card : {}) as Record<string, unknown>;
  const out: StructuredRollCard = {};
  if (typeof raw['kind'] === 'string' && ROLL_KINDS.has(raw['kind'])) {
    out.kind = raw['kind'] as StructuredRollCard['kind'];
  }
  if (Array.isArray(raw['modifiers'])) {
    out.modifiers = raw['modifiers'].slice(0, 48).flatMap((m) => {
      if (!m || typeof m !== 'object') return [];
      const mod = m as Record<string, unknown>;
      const value = Number(mod['value']);
      if (!Number.isFinite(value)) return [];
      return [
        {
          label: clampText(mod['label'], 120),
          value: Math.max(-999, Math.min(999, Math.trunc(value))),
          type: clampText(mod['type'], 40) || undefined,
          enabled: mod['enabled'] !== false,
          suppressed: mod['suppressed'] === true,
        },
      ];
    });
  }
  if (Array.isArray(raw['traits'])) out.traits = cleanTraits(raw['traits']);
  const dc = Number(raw['dc']);
  if (raw['dc'] !== undefined && Number.isFinite(dc))
    out.dc = Math.max(-99, Math.min(199, Math.trunc(dc)));
  if (raw['dcHidden'] === true) out.dcHidden = true;
  const damageFormula = clampText(raw['damageFormula'], MAX_DAMAGE_FORMULA);
  if (damageFormula) out.damageFormula = damageFormula;
  const damageRef = cleanDamageRef(raw['damageRef']);
  if (damageRef) out.damageRef = damageRef;
  const damageType = clampText(raw['damageType'], 40);
  if (damageType) out.damageType = damageType;
  const notes = cleanNotes(raw['notes']);
  if (notes.length > 0) out.notes = notes;
  const actions = cleanActions(raw['actions']);
  if (actions.length > 0) out.actions = actions;
  Object.assign(out, cleanKinds(raw['damageKinds']));
  if (raw['suppressDamageButtons'] === true) out.suppressDamageButtons = true;
  // Persistent damage hurts nobody but the creature that rolls it
  if (raw['hitsSpeaker'] === true && out.kind === 'damage') {
    out.hitsSpeaker = true;
    if (Array.isArray(raw['damageOptions'])) out.damageOptions = cleanOptions(raw['damageOptions']);
    if (raw['degreeOfSuccess'] === 'criticalSuccess') out.degreeOfSuccess = 'criticalSuccess';
  }
  if (raw['rollTwice'] === 'fortune' || raw['rollTwice'] === 'misfortune') {
    out.rollTwice = raw['rollTwice'];
  }
  const title = clampText(raw['title'], 200);
  if (title) out.title = title;
  const targetTokenId = clampText(raw['targetTokenId'], 64);
  if (targetTokenId) out.targetTokenId = targetTokenId;
  Object.assign(out, cleanLook(raw));
  if (raw['check'] && typeof raw['check'] === 'object') {
    const ref = raw['check'] as Record<string, unknown>;
    const slug = (key: string): string => cleanSlug(ref[key]);
    const action = slug('action');
    if (action) {
      out.check = {
        action,
        ...(slug('variant') ? { variant: slug('variant') } : {}),
        ...(slug('statistic') ? { statistic: slug('statistic') } : {}),
        ...(slug('item') ? { item: slug('item') } : {}),
        ...usageOf(ref['usage']),
        ...(ref['map'] === 1 || ref['map'] === 2 ? { map: ref['map'] } : {}),
        ...(Array.isArray(ref['options']) ? { options: cleanOptions(ref['options']) } : {}),
        ...linkOf(ref['link']),
        ...(ref['versus'] === 'text' ? { versus: 'text' } : {}),
        ...(ref['initiative'] === true ? { initiative: true } : {}),
      };
      const card = (ref['card'] ?? {}) as Record<string, unknown>;
      const messageId = clampText(card['messageId'], 64);
      const actionId = clampText(card['actionId'], 200);
      if (messageId && actionId) out.check = { ...out.check, card: { messageId, actionId } };
    }
  }
  const edits = cleanEdits(raw['edits']);
  if (edits) out.edits = edits;
  return out;
}

const DAMAGE_DICE = [4, 6, 8, 10, 12] as const;

/** Type and category of damage added in the dialog; the system ignores those it does not know. */
const damageKind = (raw: Record<string, unknown>): { damageType?: string; category?: string } => {
  const [damageType, category] = [cleanSlug(raw['damageType']), cleanSlug(raw['category'])];
  return { ...(damageType ? { damageType } : {}), ...(category ? { category } : {}) };
};

/** What the player changed in the dialog of the roll. */
function cleanEdits(value: unknown): RollEdits | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const slugs = (key: string): string[] =>
    (Array.isArray(raw[key]) ? raw[key] : [])
      .slice(0, 48)
      .map((slug) => clampText(slug, 120))
      .filter(Boolean);
  const added = (Array.isArray(raw['added']) ? raw['added'] : []).slice(0, 12).flatMap((entry) => {
    const { label, value: amount, type, ...damage } = (entry ?? {}) as Record<string, unknown>;
    const number = Math.trunc(Number(amount));
    return Number.isFinite(number) && number !== 0
      ? [
          {
            label: clampText(label, 80),
            value: Math.max(-999, Math.min(999, number)),
            type: clampText(type, 20),
            ...damageKind(damage),
          },
        ]
      : [];
  });
  const dice = (Array.isArray(raw['dice']) ? raw['dice'] : []).slice(0, 12).flatMap((entry) => {
    const { label, number, faces, ...damage } = (entry ?? {}) as Record<string, unknown>;
    const count = Math.trunc(Number(number));
    const size = DAMAGE_DICE.find((known) => known === faces);
    return size && count >= 1 && count <= 99
      ? [{ label: clampText(label, 80), number: count, faces: size, ...damageKind(damage) }]
      : [];
  });
  const { substitution, rollTwice } = raw;
  return {
    off: slugs('off'),
    on: slugs('on'),
    added,
    ...(dice.length > 0 ? { dice } : {}),
    ...(substitution === null || typeof substitution === 'string'
      ? { substitution: substitution && clampText(substitution, 80) }
      : {}),
    ...(rollTwice === 'normal' || rollTwice === 'fortune' || rollTwice === 'misfortune'
      ? { rollTwice }
      : {}),
  };
}

/** A dead creature whose things players see, before or after a change. */
const leavesRemains = (
  token: TokenDocument,
  before: HostFilterContext,
  after: HostFilterContext,
): boolean =>
  [before, after].some((ctx) => {
    const actor = ctx.actorsById?.get(token.actorId ?? '');
    return Boolean(actor && ctx.tokenRemains?.(token, actor, ctx));
  });

const idFrom = (from: unknown): string => clampText(from, 64);

function partyFrom(from: unknown): TradeParty {
  const { actorId, tokenId } = (from && typeof from === 'object' ? from : {}) as TradeParty;
  return {
    ...(idFrom(actorId) ? { actorId: idFrom(actorId) } : {}),
    ...(idFrom(tokenId) ? { tokenId: idFrom(tokenId) } : {}),
  };
}

const piecesFrom = (from: unknown): number =>
  Math.max(0, Math.min(MAX_TRADE_PIECES, Math.trunc(Number(from)) || 0));

/** What a player asks to take or to put away; `null` = nothing is named. */
export function sanitizeItemTransfer(value: unknown): ItemTransfer | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const [from, to] = [partyFrom(raw['from']), partyFrom(raw['to'])];
  const [itemId, containerId] = [idFrom(raw['itemId']), idFrom(raw['containerId'])];
  const quantity = piecesFrom(raw['quantity']);
  const isNamed = [from, to].every((side) => side.actorId || side.tokenId);
  if (!isNamed || !itemId || quantity === 0) return null;
  return {
    from,
    to,
    itemId,
    quantity,
    ...(containerId ? { containerId } : {}),
    ...(raw['newStack'] === true ? { newStack: true } : {}),
    ...(raw['isGift'] === true ? { isGift: true } : {}),
  };
}

/** What a player sent about a trade, with nothing in it but what a trade knows. */
export function sanitizeTradeAct(value: unknown): TradeAct | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (raw['kind'] === 'request') {
    const itemId = idFrom(raw['itemId']);
    const gift = piecesFrom(raw['gift']);
    if (raw['gift'] !== undefined && (!itemId || gift === 0)) return null;
    return {
      kind: 'request',
      self: partyFrom(raw['self']),
      trader: partyFrom(raw['trader']),
      ...(itemId ? { itemId } : {}),
      ...(gift > 0 ? { gift } : {}),
    };
  }
  const tradeId = idFrom(raw['tradeId']);
  if (!tradeId) return null;
  switch (raw['kind']) {
    case 'answer':
      return { kind: 'answer', tradeId, accepted: raw['accepted'] === true };
    case 'abort':
    case 'sync':
      return { kind: raw['kind'], tradeId };
    case 'update': {
      const { marked, accepted, seen } = raw;
      return {
        kind: 'update',
        tradeId,
        ...(marked && typeof marked === 'object'
          ? {
              marked: Object.fromEntries(
                Object.entries(marked)
                  .slice(0, MAX_TRADE_GOODS)
                  .map(([goodId, count]) => [idFrom(goodId), piecesFrom(count)] as const)
                  .filter(([goodId, count]) => goodId && count > 0),
              ),
            }
          : {}),
        ...(typeof accepted === 'boolean' ? { accepted } : {}),
        ...(typeof seen === 'number' ? { seen } : {}),
      };
    }
    default:
      return null;
  }
}

function randomSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Resume secrets are kept only as hashes (`User.sessionToken`, which the ACL filter never sends). */
export function hashResumeToken(token: string): Promise<string> {
  return hashSessionPassword(token, 'delve-resume-v1');
}

export async function hashSessionPassword(
  password: string,
  salt = 'delve-room-v1',
): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  return sha256Hex(bytes);
}

/**
 * Host-Authoritative VTT State Engine.
 *
 * Responsibilities:
 * - Single source of truth for all VTT documents + monotonic `seq` DeltaRingBuffer.
 * - Strict ACL validation on every incoming command (`@delve/shared`).
 * - Strict host-side secret filtering (`filterDocumentForUser`) on snapshots, live deltas, and replayed deltas.
 * - 16 ms delta batching per connected peer.
 * - Guest & Delve account authentication, password verification, lobby roster & character assignment.
 * - Validated ephemeral packet forwarding (cursors, drag previews, ruler previews, pings).
 */
const PERSIST_DELAY_MS = 500;

export interface HostMutationEvent {
  seq: number;
  collection: CoreDocumentType;
  id: string;
  /**
   * The new authoritative document (null when deleted): the stored object itself, shared with the
   * engine's immutable store — read it, never modify it (copy with `getDocument` to edit).
   */
  doc: Readonly<CoreDocumentTypeMap[CoreDocumentType]> | null;
  /** Who did it, when it was a player. */
  originUserId?: string;
  /** Tokens that have walked, by their id; those that only stand elsewhere were put there. */
  ways?: ReadonlyMap<string, TokenWay>;
}

interface CommitOptions {
  broadcast?: boolean;
  cmdId?: string;
  originUserId?: string;
  ways?: ReadonlyMap<string, TokenWay>;
}

export class HostStateEngine {
  readonly worldId: string;
  private readonly gmUser: UserDocument;
  private readonly storage?: StorageAdapter;
  private readonly fallbackPermissions: WorldPermissionMatrix;
  private readonly batchWindowMs: number;
  private readonly maxPeers: number;
  private readonly tokenMoveValidator?: TokenMoveValidator;
  private readonly doorUseValidator?: DoorUseValidator;
  /** Users whose token is in a scene that is not the active one; everybody meets in the next active one. */
  private readonly sentTo = new Map<string, string>();
  /** Moves of every user since they came to the table. */
  private readonly moves = new Map<string, Map<string, RememberedMove>>();
  private readonly rollResolver?: PlayerRollResolver;
  private readonly actorView?: ActorViewFilter;
  private readonly tokenRemains?: TokenRemainsReader;
  private readonly delveIdentity: DelveIdentityVerifier | null;
  private readonly diceEngine: DiceEngine;
  private readonly deltaLog: DeltaRingBuffer;

  private passwordHashPromise: Promise<string | null>;
  private hasPasswordFlag: boolean;

  private readonly collections = new Map<CoreDocumentType, Map<string, Record<string, unknown>>>();
  private readonly peers = new Map<string, ConnectedPeerSession>();
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly peerPingIntervalMs: number;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Transport + quality of every player at the last roster broadcast. */
  private lastQualitySignature = '';
  private colorCursor = 0;
  /** Latest version of each changed document, written to storage at most every PERSIST_DELAY_MS. */
  private readonly persistQueue = new Map<string, { collection: CoreDocumentType; doc: unknown }>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly stateMsgHooks = new Set<(peerId: string, msg: StateWireMessage) => void>();
  private readonly ephemeralHooks = new Set<(peerId: string, msg: EphemeralWireMessage) => void>();
  private readonly rosterHooks = new Set<(players: LobbyPlayerInfo[]) => void>();
  private readonly targetHooks = new Set<(targets: UserTargets) => void>();
  /** What each user at the table targets now. */
  private readonly targets = new Map<string, UserTargets>();
  private readonly mutationHooks = new Set<(event: HostMutationEvent) => void>();

  constructor(options: HostStateEngineOptions) {
    this.worldId = options.world.id;
    this.gmUser = cloneDefault(options.gmUser);
    this.storage = options.storage;
    this.fallbackPermissions = normalizeWorldPermissions(
      options.permissions ?? DEFAULT_WORLD_PERMISSIONS,
    );
    this.batchWindowMs = options.batchWindowMs ?? 16;
    this.maxPeers = options.maxPeers ?? 24;
    this.peerPingIntervalMs = Math.max(0, options.peerPingIntervalMs ?? 0);
    if (this.peerPingIntervalMs > 0) {
      this.pingTimer = setInterval(() => void this.pingPeers(), this.peerPingIntervalMs);
    }
    this.tokenMoveValidator = options.tokenMoveValidator;
    this.doorUseValidator = options.doorUseValidator;
    this.rollResolver = options.rollResolver;
    this.actorView = options.actorView;
    this.tokenRemains = options.tokenRemains;
    this.delveIdentity = options.delveIdentity ?? null;
    this.diceEngine = options.diceEngine ?? new DiceEngine();
    this.deltaLog = new DeltaRingBuffer(options.maxDeltaHistory ?? 2048);

    this.hasPasswordFlag = Boolean(options.password && options.password.length > 0);
    this.passwordHashPromise = this.hasPasswordFlag
      ? hashSessionPassword(options.password!)
      : Promise.resolve(null);

    for (const col of ALL_COLLECTIONS) {
      this.collections.set(col, new Map());
    }

    this.putDocumentInternal('World', cloneDefault(options.world), false);
    this.putDocumentInternal('User', { ...this.gmUser, active: true }, false);
  }

  hasPassword(): boolean {
    return this.hasPasswordFlag;
  }

  setPassword(password: string | null): void {
    this.hasPasswordFlag = Boolean(password && password.length > 0);
    this.passwordHashPromise = this.hasPasswordFlag
      ? hashSessionPassword(password!)
      : Promise.resolve(null);
  }

  /** Role permissions in force: the world setting `core.permissions`, else the engine's fallback. */
  permissions(): WorldPermissionMatrix {
    const doc = this.peekDocument(
      'Setting',
      settingDocumentId(CORE_PERMISSIONS_SETTING.namespace, CORE_PERMISSIONS_SETTING.key),
    );
    return doc ? normalizeWorldPermissions(doc.value) : this.fallbackPermissions;
  }

  private allowed(user: AclUser, key: WorldPermissionKey): boolean {
    return hasWorldPermission(user, key, this.permissions());
  }

  /** An assistant may edit anything but what would make them more than an assistant. */
  private raisesOwnRights(user: AclUser, collection: CoreDocumentType, doc: unknown): boolean {
    if (isPrimaryGamemaster(user)) return false;
    if (collection === 'User') return (doc as UserDocument).role > user.role;
    if (collection !== 'Setting') return false;
    const { id, value } = doc as SettingDocument;
    const { namespace, key } = CORE_PERMISSIONS_SETTING;
    if (id !== settingDocumentId(namespace, key)) return false;
    const [now, next] = [this.permissions(), normalizeWorldPermissions(value)];
    return next.regionScript.join() !== now.regionScript.join();
  }

  getSeq(): number {
    return this.deltaLog.getSeq();
  }

  getWorld(): WorldDocument {
    return this.getDocument('World', this.worldId)!;
  }

  /**
   * Public lobby info for the player Join Screen (`auth.hello` → `auth.worldInfo`).
   * Never includes GM credentials, password verifiers, session tokens, or hidden actors.
   */
  getWorldJoinInfo(): WorldJoinInfo {
    const world = this.getWorld();
    const actorsById = new Map<string, ActorDocument>();
    for (const actor of this.listDocuments('Actor')) {
      actorsById.set(actor.id, actor);
    }
    const onlineIds = new Set<string>();
    for (const s of this.peers.values()) {
      if (s.authenticated && s.user) onlineIds.add(s.user.id);
    }
    const users: JoinUserOption[] = [];
    for (const u of this.listDocuments('User')) {
      // GM seat is never selectable over the network.
      if (u.id === this.gmUser.id || u.role === USER_ROLES.GM) continue;
      const charDoc = u.characterId ? actorsById.get(u.characterId) : null;
      users.push({
        userId: u.id,
        name: u.name,
        role: u.role,
        color: u.color,
        avatar: u.avatar,
        hasPassword: Boolean(u.passwordHash),
        hasDelveAccount: Boolean(u.delveUid),
        online: onlineIds.has(u.id),
        characterId: u.characterId,
        characterName: charDoc?.name ?? null,
      });
    }
    return {
      protocolVersion: PROTOCOL_VERSION,
      worldId: world.id,
      worldTitle: world.title,
      worldDescription: world.description,
      worldCover: world.cover ?? null,
      systemId: world.system,
      allowGuests: world.allowGuests ?? true,
      hasRoomPassword: this.hasPasswordFlag,
      delveWorldId: this.delveIdentity?.delveWorldId ?? world.delveWorldId ?? null,
      users,
    };
  }

  getDocument<K extends CoreDocumentType>(
    collection: K,
    id: string,
  ): CoreDocumentTypeMap[K] | null {
    const raw = this.collections.get(collection)?.get(id);
    return raw ? (cloneDefault(raw) as CoreDocumentTypeMap[K]) : null;
  }

  listDocuments<K extends CoreDocumentType>(collection: K): CoreDocumentTypeMap[K][] {
    const map = this.collections.get(collection);
    if (!map) return [];
    const out: CoreDocumentTypeMap[K][] = [];
    for (const doc of map.values()) {
      out.push(cloneDefault(doc) as CoreDocumentTypeMap[K]);
    }
    return out;
  }

  /**
   * Seeds or mutates an authoritative document directly from the host (GM).
   * Records a delta in `DeltaRingBuffer` and schedules ACL-filtered broadcast to all connected peers.
   */
  upsertDocument<K extends CoreDocumentType>(
    collection: K,
    doc: CoreDocumentTypeMap[K],
    options?: { broadcast?: boolean; cmdId?: string; originUserId?: string },
  ): number {
    // The caller keeps its object: store (and log) a private copy.
    return this.commitDocument(collection, cloneDefault(doc), options);
  }

  /**
   * Stores a document the engine built itself and records the transition. The store is immutable: a
   * mutation never edits a stored document, it stores a new object that shares its unchanged parts with
   * the previous version (`{ ...scene, tokens }` keeps the 500 walls). That is what lets the delta log
   * keep references and the filter skip unchanged embedded items.
   */
  private commitDocument<K extends CoreDocumentType>(
    collection: K,
    doc: CoreDocumentTypeMap[K],
    options?: CommitOptions,
  ): number {
    const before = this.peekDocument(collection, doc.id);
    if (collection === 'Scene') {
      const [old, next] = [before, doc] as unknown as [SceneDocument | null, SceneDocument];
      if (old) carryRegions(old, next);
      // A script runs on the machine of the GM: an assistant needs a right for it
      const author = options?.originUserId
        ? this.peekDocument('User', options.originUserId)
        : this.gmUser;
      if (next.regions !== old?.regions && !(author && this.allowed(author, 'regionScript'))) {
        next.regions = withholdScripts(old?.regions ?? [], next.regions);
      }
    }
    this.putDocumentInternal(collection, doc, true);
    const gathers =
      collection === 'Scene' &&
      (doc as unknown as SceneDocument).active &&
      !(before as unknown as SceneDocument | null)?.active;
    if (options?.broadcast === false) {
      return this.deltaLog.getSeq();
    }
    const seq = this.recordAndQueueMutation(collection, doc.id, before, doc, options);
    if (gathers) for (const userId of [...this.sentTo.keys()]) this.sendUserToScene(userId, null);
    return seq;
  }

  /**
   * Token changes made on the GM's own canvas (moves, hiding, rotation, elevation): one commit for the
   * whole batch, through the same path as a player's `token.move` (shallow copies, broadcast as embedded
   * patches, hidden tokens filtered per player) but without ACL checks, since the host is the GM.
   * Returns how many tokens actually changed. `ways`: those the GM has walked, not just put elsewhere.
   */
  patchTokensAsHost(
    sceneId: string,
    patches: ReadonlyArray<{ id: string; patch: Partial<TokenDocument> }>,
    ways?: ReadonlyMap<string, TokenWay>,
  ): number {
    const scene = this.peekDocument('Scene', sceneId);
    if (!scene) return 0;
    let tokens: TokenDocument[] | null = null;
    let changed = 0;
    for (const { id, patch } of patches) {
      const list = tokens ?? scene.tokens;
      const idx = list.findIndex((t) => t.id === id);
      if (idx < 0) continue;
      const token = list[idx]!;
      const keys = Object.keys(patch) as (keyof TokenDocument)[];
      if (keys.every((k) => Object.is(token[k], patch[k]))) continue;
      tokens ??= [...scene.tokens];
      tokens[idx] = { ...token, ...patch, id: token.id };
      changed++;
    }
    if (tokens) {
      this.commitDocument('Scene', { ...scene, tokens, updatedAt: Date.now() }, { ways });
    }
    return changed;
  }

  /** The GM paused or resumed the game on their own screen: players see it and their moves stop. */
  setPausedAsHost(paused: boolean): boolean {
    const world = this.peekDocument('World', this.worldId);
    if (!world || world.paused === paused) return false;
    this.commitDocument('World', { ...world, paused, updatedAt: Date.now() });
    return true;
  }

  /** The clock of the world, in seconds: the players see what their effects have left. */
  setWorldTimeAsHost(worldTime: number): boolean {
    const world = this.peekDocument('World', this.worldId);
    if (!world || world.worldTime === worldTime) return false;
    this.commitDocument('World', { ...world, worldTime, updatedAt: Date.now() });
    return true;
  }

  /** A door opened, closed or locked on the GM's own canvas. */
  setDoorStateAsHost(sceneId: string, wallId: string, ds: WallDocument['ds']): boolean {
    const scene = this.peekDocument('Scene', sceneId);
    const idx = scene?.walls.findIndex((w) => w.id === wallId) ?? -1;
    if (!scene || idx < 0) return false;
    const wall = scene.walls[idx]!;
    if (wall.door === 'none' || wall.ds === ds) return false;
    const walls = [...scene.walls];
    walls[idx] = { ...wall, ds };
    this.commitDocument('Scene', { ...scene, walls, updatedAt: Date.now() });
    return true;
  }

  /**
   * The stored document itself, no copy. Read-only: the store is immutable and later versions share
   * unchanged parts with it, which is what lets callers diff versions by reference.
   */
  peekDocument<K extends CoreDocumentType>(
    collection: K,
    id: string,
  ): CoreDocumentTypeMap[K] | null {
    return (this.collections.get(collection)?.get(id) ?? null) as CoreDocumentTypeMap[K] | null;
  }

  deleteDocument<K extends CoreDocumentType>(
    collection: K,
    id: string,
    options?: { broadcast?: boolean; cmdId?: string; originUserId?: string },
  ): boolean {
    const before = this.peekDocument(collection, id);
    if (!before) return false;
    this.collections.get(collection)?.delete(id);
    this.persistQueue.delete(`${collection}\u0000${id}`);
    if (this.storage?.isOpen()) {
      void this.storage.deleteDocument(this.worldId, collection, id).catch(() => {});
    }
    if (options?.broadcast !== false) {
      this.recordAndQueueMutation(collection, id, before, null, options);
    }
    return true;
  }

  /**
   * Attaches an incoming remote peer link (WebRTC, LAN WebSocket, Relay, or Memory).
   */
  attachPeer(link: PeerLink): void {
    const existing = this.peers.get(link.peerId);
    if (existing) {
      existing.unsubFrame();
      existing.unsubState();
    }

    const session: ConnectedPeerSession = {
      peerId: link.peerId,
      link,
      user: existing?.user ?? null,
      authenticated: false,
      authMethod: existing?.authMethod ?? 'guest',
      rttMs: link.getMetrics().rttMs,
      lastSeenAt: Date.now(),
      lastPongAt: 0,
      pingSentAt: 0,
      pendingOps: [],
      pendingAckCmdIds: [],
      pendingFromSeq: null,
      pendingToSeq: this.deltaLog.getSeq(),
      deliveredSeq: this.deltaLog.getSeq(),
      missedDeltas: false,
      unsubFrame: () => {},
      unsubState: () => {},
    };

    session.unsubFrame = link.onFrame((channel, bytes) => {
      session.lastSeenAt = Date.now();
      if (channel === 'state') {
        try {
          const msg = decodeStateMessage(bytes);
          void this.handleStateMessage(session, msg);
        } catch {
          // Ignore malformed frame
        }
      } else {
        try {
          const msg = decodeEphemeralMessage(bytes);
          this.handleEphemeralMessage(session, msg);
        } catch {
          // Ignore malformed ephemeral frame
        }
      }
    });

    session.unsubState = link.onStateChange((state) => {
      if (state === 'disconnected' || state === 'failed') {
        this.markPeerOffline(session);
      } else if (state === 'connected' && session.missedDeltas && session.authenticated) {
        // The same link came back (e.g. the host's own socket to the relay blinked) while the
        // player's side never noticed: send what it missed. Ops are idempotent puts/patches,
        // so a resume the player asks for itself on top of this does no harm.
        session.missedDeltas = false;
        this.handleSyncResume(session, session.deliveredSeq);
      }
    });

    this.peers.set(link.peerId, session);
  }

  detachPeer(peerId: string): void {
    const session = this.peers.get(peerId);
    if (!session) return;
    session.unsubFrame();
    session.unsubState();
    this.markPeerOffline(session);
    this.peers.delete(peerId);
    this.broadcastRoster();
  }

  getPeerLink(peerId: string): PeerLink | null {
    return this.peers.get(peerId)?.link ?? null;
  }

  sendStateMessageToPeer(peerId: string, msg: StateWireMessage): boolean {
    const session = this.peers.get(peerId);
    if (!session) return false;
    return session.link.send('state', encodeStateMessage(msg));
  }

  broadcastStateMessage(msg: StateWireMessage, excludePeerId?: string): void {
    const frame = encodeStateMessage(msg);
    for (const session of this.peers.values()) {
      if (session.authenticated && session.peerId !== excludePeerId) {
        session.link.send('state', frame);
      }
    }
  }

  getLobbyPlayers(): LobbyPlayerInfo[] {
    const players: LobbyPlayerInfo[] = [
      {
        peerId: 'host',
        userId: this.gmUser.id,
        name: this.gmUser.name,
        role: this.gmUser.role,
        color: this.gmUser.color,
        authMethod: 'delve',
        characterId: this.gmUser.characterId,
        online: true,
        transportKind: 'memory',
        rttMs: 0,
        lastSeenAt: Date.now(),
        quality: 'good',
      },
    ];

    for (const session of this.peers.values()) {
      if (!session.user) continue;
      const linkState = session.link.getState();
      if (linkState !== 'connected' && this.isBack(session)) continue;
      const online =
        session.authenticated && (linkState === 'connected' || linkState === 'reconnecting');
      const rttMs = session.rttMs || session.link.getMetrics().rttMs;
      players.push({
        peerId: session.peerId,
        userId: session.user.id,
        name: session.user.name,
        role: session.user.role,
        color: session.user.color,
        authMethod: session.authMethod,
        characterId: session.user.characterId,
        online: session.authenticated && linkState === 'connected',
        transportKind: session.link.transportKind,
        rttMs,
        lastSeenAt: session.lastSeenAt,
        quality: connectionQuality({
          online,
          rttMs,
          reconnecting: linkState === 'reconnecting',
          stale: this.isPingStale(session),
          transportKind: session.link.transportKind,
        }),
      });
    }
    return players;
  }

  getAvailableCharacters(forUser: AclUser): LobbyCharacterChoice[] {
    const actors = this.listDocuments('Actor');
    const users = this.listDocuments('User');
    const claimedByActor = new Map<string, string>();
    for (const u of users) {
      if (u.characterId) claimedByActor.set(u.characterId, u.id);
    }

    const choices: LobbyCharacterChoice[] = [];
    for (const actor of actors) {
      if (actor.type !== 'character') continue;
      const level = resolveOwnership(actor.ownership, forUser);
      if (isGamemaster(forUser) || level >= OWNERSHIP_LEVELS.OWNER) {
        choices.push({
          actorId: actor.id,
          name: actor.name,
          img: actor.img,
          claimedByUserId: claimedByActor.get(actor.id) ?? null,
        });
      }
    }
    return choices;
  }

  /**
   * Immediately flushes all queued delta batches across all connected peers.
   */
  flushNow(): void {
    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }

    const now = Date.now();
    const seqNow = this.deltaLog.getSeq();
    for (const session of this.peers.values()) {
      if (!session.authenticated || session.link.getState() !== 'connected') {
        if (session.authenticated && session.pendingOps.length > 0) session.missedDeltas = true;
        session.pendingOps.length = 0;
        session.pendingAckCmdIds.length = 0;
        session.pendingFromSeq = null;
        continue;
      }
      if (session.pendingOps.length === 0 && session.pendingAckCmdIds.length === 0) {
        if (!session.missedDeltas) session.deliveredSeq = seqNow;
        continue;
      }

      const batch: StateWireMessage = {
        type: 'delta.batch',
        fromSeq: session.pendingFromSeq ?? session.pendingToSeq,
        toSeq: session.pendingToSeq,
        serverTime: now,
        ops: session.pendingOps.splice(0, session.pendingOps.length),
        ackCmdIds:
          session.pendingAckCmdIds.length > 0
            ? session.pendingAckCmdIds.splice(0, session.pendingAckCmdIds.length)
            : undefined,
      };
      session.pendingFromSeq = null;
      if (!session.link.send('state', encodeStateMessage(batch))) {
        session.missedDeltas = true;
      } else if (!session.missedDeltas) {
        session.deliveredSeq = seqNow;
      }
    }
  }

  onStateMessage(handler: (peerId: string, msg: StateWireMessage) => void): () => void {
    this.stateMsgHooks.add(handler);
    return () => this.stateMsgHooks.delete(handler);
  }

  /** A ping of the GM: everybody sees it, whichever scene they look at decides whether it is drawn. */
  pingAsHost(
    ping: Omit<Extract<EphemeralWireMessage, { type: 'ping.map' }>, 'type' | 'userId'>,
  ): void {
    this.relayEphemeral({ type: 'ping.map', userId: this.gmUserId, ...ping });
  }

  /** The cursor or the ruler of the GM. */
  showAsHost(presence: PresenceMessage): void {
    this.relayEphemeral({ ...presence, userId: this.gmUserId });
  }

  /** The GM has used a door: those who are close hear it. */
  soundDoorAsHost(sceneId: string, wallId: string, kind: DoorSoundMessage['kind']): void {
    this.soundDoor({ sceneId, wallId, kind, userId: this.gmUserId });
  }

  onEphemeral(handler: (peerId: string, msg: EphemeralWireMessage) => void): () => void {
    this.ephemeralHooks.add(handler);
    return () => this.ephemeralHooks.delete(handler);
  }

  onRosterChange(handler: (players: LobbyPlayerInfo[]) => void): () => void {
    this.rosterHooks.add(handler);
    return () => this.rosterHooks.delete(handler);
  }

  /** Targets chosen by players. */
  onTargets(handler: (targets: UserTargets) => void): () => void {
    this.targetHooks.add(handler);
    return () => this.targetHooks.delete(handler);
  }

  getUserTargets(): UserTargets[] {
    return [...this.targets.values()];
  }

  getTargetsOf(userId: string): readonly string[] {
    return this.targets.get(userId)?.tokenIds ?? [];
  }

  /** The GM's own targets: players see them on the tokens they can see. */
  setTargetsAsHost(sceneId: string, tokenIds: readonly string[]): void {
    this.applyTargets(this.gmUser, sceneId, tokenIds);
  }

  private applyTargets(user: UserDocument, sceneId: string, tokenIds: readonly string[]): void {
    const wanted = { userId: user.id, color: user.color, sceneId, tokenIds: [...tokenIds] };
    const targets = this.targetsFor({ id: user.id, role: user.role }, wanted);
    if (targets.tokenIds.length === 0 && !this.targets.has(user.id)) return;
    if (targets.tokenIds.length > 0) this.targets.set(user.id, targets);
    else this.targets.delete(user.id);
    if (user.id !== this.gmUser.id) for (const cb of this.targetHooks) cb(targets);
    for (const session of this.peers.values()) {
      if (session.user?.id !== user.id) this.sendTargets(session, targets);
    }
  }

  /** Only tokens that exist and that this user can see: a target never gives a hidden token away. */
  private targetsFor(user: AclUser, targets: UserTargets): UserTargets {
    const scene = this.peekDocument('Scene', targets.sceneId);
    const ids = new Set(targets.tokenIds.slice(0, MAX_TARGETS));
    const chosen = scene?.tokens.filter((token) => ids.has(token.id)) ?? [];
    const seen =
      scene && chosen.length > 0 && (this.isShownTo(user, scene) || isGamemaster(user))
        ? filterItemsForUser(scene, 'tokens', chosen, user, this.buildHostFilterContext())
        : [];
    return { ...targets, tokenIds: (seen ?? []).map((token) => token.id) };
  }

  private sendTargets(session: ConnectedPeerSession, targets: UserTargets): void {
    if (!session.authenticated || !session.user) return;
    const user: AclUser = { id: session.user.id, role: session.user.role };
    session.link.send(
      'state',
      encodeStateMessage({ type: 'user.targets', ...this.targetsFor(user, targets) }),
    );
  }

  /** The scene on the screen of this user: the active one, or the one their token went to. */
  private isShownTo(user: AclUser, scene: Readonly<SceneDocument>): boolean {
    const sent = this.sentTo.get(user.id);
    return sent ? sent === scene.id : scene.active;
  }

  /** Where this user is, if it is not the active scene. */
  sceneOfUser(userId: string): string | null {
    return this.sentTo.get(userId) ?? null;
  }

  /**
   * Shows a user a scene that is not the active one: their token has gone there. `null` brings them back.
   * They see the whole scene, as far as players may.
   */
  sendUserToScene(userId: string, sceneId: string | null): void {
    const target = sceneId ? this.peekDocument('Scene', sceneId) : null;
    const next = target && !target.active ? target.id : null;
    const last = this.sentTo.get(userId) ?? null;
    if (next === last) return;
    const before = this.buildHostFilterContext();
    if (next) this.sentTo.set(userId, next);
    else this.sentTo.delete(userId);
    const after = this.buildHostFilterContext();
    const session = [...this.peers.values()].find(
      (it) => it.authenticated && it.user?.id === userId,
    );
    if (!session?.user) return;
    const user: AclUser = { id: session.user.id, role: session.user.role };
    const opsFor = (id: string | null): WireDeltaOp[] => {
      const scene = id && this.peekDocument('Scene', id);
      return scene ? computeRefilterOps('Scene', scene, user, before, after) : [];
    };
    // The new scene is there before they look at it, the old one goes after
    this.flushNow();
    this.sendOps(session, opsFor(next));
    this.sendSceneShown(session);
    this.sendOps(session, opsFor(last));
  }

  private sendOps(session: ConnectedPeerSession, ops: WireDeltaOp[]): void {
    if (ops.length === 0) return;
    session.pendingFromSeq ??= this.deltaLog.getSeq();
    session.pendingToSeq = this.deltaLog.getSeq();
    session.pendingOps.push(...ops);
    this.flushNow();
  }

  private sendSceneShown(session: ConnectedPeerSession): void {
    const sceneId = this.sentTo.get(session.user!.id) ?? null;
    session.link.send('state', encodeStateMessage({ type: 'scene.show', sceneId }));
  }

  /** Whether a region may speak to this user about a token: `gm`, `observer` of its actor, or `anyone`. */
  private isAudience(user: AclUser, token: TokenDocument, audience: RegionTextAudience): boolean {
    if (audience === 'anyone' || isGamemaster(user)) return true;
    const actor = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
    return (
      audience === 'observer' &&
      actor !== null &&
      resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OBSERVER
    );
  }

  /** Asks a user where their token goes; `false` when they are not at the table. */
  askAboutRegion(userId: string, question: RegionQuestion): boolean {
    const session = [...this.peers.values()].find(
      (it) => it.authenticated && it.user?.id === userId,
    );
    return (
      session?.link.send('state', encodeStateMessage({ type: 'region.question', question })) ??
      false
    );
  }

  /** Shows the message of a region to those who look at its scene, or only to the other game masters. */
  announceRegion(sceneId: string, notice: RegionNotice, gmOnly = false): void {
    const scene = this.peekDocument('Scene', sceneId);
    if (!scene) return;
    for (const session of this.peers.values()) {
      if (!session.authenticated || !session.user) continue;
      const user: AclUser = { id: session.user.id, role: session.user.role };
      if (!isGamemaster(user) && (gmOnly || !this.isShownTo(user, scene))) continue;
      session.link.send('state', encodeStateMessage({ type: 'region.notice', notice }));
    }
  }

  /** Shows text over a token to every player who can see it. The caller leaves out what is for the GM only. */
  announceTokenTexts(texts: TokenTexts, audience: RegionTextAudience = 'anyone'): void {
    const scene = this.peekDocument('Scene', texts.sceneId);
    const token = scene?.tokens.find((t) => t.id === texts.tokenId);
    if (!scene || !token || texts.entries.length === 0) return;
    for (const session of this.peers.values()) {
      if (!session.authenticated || !session.user) continue;
      const user: AclUser = { id: session.user.id, role: session.user.role };
      if (!this.isShownTo(user, scene) || !this.isAudience(user, token, audience)) continue;
      const seen = filterItemsForUser(
        scene,
        'tokens',
        [token],
        user,
        this.buildHostFilterContext(),
      );
      if (!seen?.length) continue;
      session.link.send('state', encodeStateMessage({ type: 'token.texts', ...texts }));
    }
  }

  /** Opens a picture for every player at the table; returns how many there are. */
  showImage({ src, title }: SharedImage): number {
    const sessions = [...this.peers.values()].filter((it) => it.authenticated && it.user);
    const frame = encodeStateMessage({ type: 'image.show', src, title });
    for (const session of sessions) session.link.send('state', frame);
    return sessions.length;
  }

  /** Asks everybody at the table to load the files of a scene that is not shown yet. */
  preloadScene({ maps, files }: ScenePictures): void {
    const frame = encodeStateMessage({ type: 'scene.preload', maps, files });
    for (const session of this.peers.values()) {
      if (session.authenticated && session.user) session.link.send('state', frame);
    }
  }

  /** Opens a document sheet for every connected player who may view it; returns how many received it. */
  showSheet({ documentType, documentId, tab }: SharedSheet): number {
    const doc = this.getDocument(documentType, documentId);
    if (!doc) return 0;
    const frame = encodeStateMessage({
      type: 'sheet.show',
      documentType,
      documentId,
      ...(tab ? { tab } : {}),
    });
    let sent = 0;
    for (const session of this.peers.values()) {
      if (!session.authenticated || !session.user) continue;
      const user: AclUser = { id: session.user.id, role: session.user.role };
      if (!isGamemaster(user) && resolveOwnership(doc.ownership, user) < OWNERSHIP_LEVELS.LIMITED) {
        continue;
      }
      session.link.send('state', frame);
      sent += 1;
    }
    return sent;
  }

  /** Tells one user about their trade; `false` when they are not at the table. */
  sendTradeEvent(userId: string, event: TradeEvent): boolean {
    const session = [...this.peers.values()].find(
      (it) => it.authenticated && it.user?.id === userId,
    );
    return session?.link.send('state', encodeStateMessage({ type: 'trade.event', event })) ?? false;
  }

  /** Pings, targets and rulers are told apart by color: one nobody has yet, the GM included. */
  private freePlayerColor(): string {
    const taken = new Set(this.listDocuments('User').map((user) => user.color.toLowerCase()));
    const free = DEFAULT_PLAYER_COLORS.find((color) => !taken.has(color));
    return free ?? DEFAULT_PLAYER_COLORS[this.colorCursor++ % DEFAULT_PLAYER_COLORS.length]!;
  }

  onMutation(handler: (event: HostMutationEvent) => void): () => void {
    this.mutationHooks.add(handler);
    return () => this.mutationHooks.delete(handler);
  }

  dispose(): void {
    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.flushPersist();
    for (const session of this.peers.values()) {
      session.unsubFrame();
      session.unsubState();
    }
    this.peers.clear();
  }

  private putDocumentInternal<K extends CoreDocumentType>(
    collection: K,
    doc: CoreDocumentTypeMap[K],
    persist: boolean,
  ): void {
    const colMap = this.collections.get(collection)!;
    colMap.set(doc.id, doc as unknown as Record<string, unknown>);
    if (persist && this.storage?.isOpen()) {
      // Token steps and drags change a scene many times a second: persist the latest version only.
      this.persistQueue.set(`${collection}\u0000${doc.id}`, { collection, doc });
      this.persistTimer ??= setTimeout(() => this.flushPersist(), PERSIST_DELAY_MS);
    }
  }

  private flushPersist(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    if (!this.storage?.isOpen()) {
      this.persistQueue.clear();
      return;
    }
    for (const { collection, doc } of this.persistQueue.values()) {
      void this.storage
        .putDocument(this.worldId, collection, doc as CoreDocumentTypeMap[typeof collection])
        .catch(() => {});
    }
    this.persistQueue.clear();
  }

  private buildHostFilterContext(): HostFilterContext {
    const actorsById = new Map<string, ActorDocument>();
    for (const [id, raw] of this.collections.get('Actor')!.entries()) {
      actorsById.set(id, raw as unknown as ActorDocument);
    }
    const journalsById = new Map<string, JournalEntryDocument>();
    for (const [id, raw] of this.collections.get('JournalEntry')!.entries()) {
      journalsById.set(id, raw as unknown as JournalEntryDocument);
    }
    const users: { id: string; role: AclUser['role']; name: string }[] = [];
    for (const raw of this.collections.get('User')!.values()) {
      const { id, role, name } = raw as unknown as UserDocument;
      users.push({ id, role, name });
    }
    return {
      actorsById,
      journalsById,
      tokenPrivacy: this.tokenPrivacy(),
      users,
      findToken: this.tokenFinder(),
      actorView: this.actorView,
      tokenRemains: this.tokenRemains,
      systemSetting: this.systemSetting(),
      sentTo: new Map(this.sentTo),
    };
  }

  /** Reads world settings of the game system. `override` stands in for a stored document. */
  private systemSetting(override?: {
    id: string;
    doc: SettingDocument | null;
  }): (key: string) => unknown {
    return (key) => {
      const id = settingDocumentId(this.systemId(), key);
      return (override?.id === id ? override.doc : this.peekDocument('Setting', id))?.value;
    };
  }

  /** Actors that did not change themselves, but look different to a player by the rules of `after`. */
  private actorViewOps(
    user: AclUser,
    before: HostFilterContext,
    after: HostFilterContext,
  ): WireDeltaOp[] {
    return [...this.collections.get('Actor')!.values()].flatMap((raw) =>
      computeRefilterOps('Actor', raw as unknown as ActorDocument, user, before, after),
    );
  }

  /** Looks tokens up on every scene; the index is built on first use. `replaced` stands in for a scene. */
  private tokenFinder(replaced?: SceneDocument): (id: string) => TokenDocument | undefined {
    let index: Map<string, TokenDocument> | null = null;
    return (id) => {
      if (!index) {
        index = new Map();
        for (const raw of this.collections.get('Scene')!.values()) {
          const scene = raw as unknown as SceneDocument;
          for (const token of (scene.id === replaced?.id ? replaced : scene).tokens) {
            index.set(token.id, token);
          }
        }
      }
      return index.get(id);
    };
  }

  private systemId(): string {
    const world = this.peekDocument('World', this.worldId);
    return world?.system ?? '';
  }

  /**
   * The combat tracker and the chat name creatures. When the names players may see changed (the setting,
   * a nameplate, an owner), both are sent again as they look now.
   */
  private nameVisibilityOps(
    entry: LoggedChange,
    user: AclUser,
    before: HostFilterContext | null,
    ctx: HostFilterContext,
  ): WireDeltaOp[] {
    const on = (c: HostFilterContext): boolean => c.tokenPrivacy?.namesFollowTokens === true;
    let old = before;
    if (entry.collection === 'Scene' && on(ctx) && entry.beforeDoc && entry.afterDoc) {
      if (!nameplatesChanged(entry)) return [];
      old = { ...ctx, findToken: this.tokenFinder(entry.beforeDoc as SceneDocument) };
    }
    if (!old || (!on(old) && !on(ctx))) return [];
    const ops: WireDeltaOp[] = [];
    for (const raw of this.collections.get('Combat')!.values()) {
      ops.push(...computeRefilterOps('Combat', raw as unknown as CombatDocument, user, old, ctx));
    }
    for (const raw of this.collections.get('ChatMessage')!.values()) {
      ops.push(
        ...computeRefilterOps('ChatMessage', raw as unknown as ChatMessageDocument, user, old, ctx),
      );
    }
    return ops;
  }

  /**
   * What players may learn about other tokens, from the GM's world settings. `override` stands in for a
   * stored setting document (the version before a change).
   */
  private tokenPrivacy(override?: { id: string; doc: SettingDocument | null }): TokenPrivacy {
    const read = (namespace: string, key: string): unknown => {
      const id = settingDocumentId(namespace, key);
      const doc = override?.id === id ? override.doc : this.peekDocument('Setting', id);
      return doc?.value;
    };
    return tokenPrivacyFromSettings(
      (key) => read(TOKEN_PRIVACY_NAMESPACE, key),
      (key) => read(this.systemId(), key),
    );
  }

  /**
   * Token data of scenes that did not change themselves, but look different to a player after this
   * mutation: a privacy setting was switched, an actor changed hands, or a user changed role.
   */
  private tokenVisibilityOps(
    entry: LoggedChange,
    user: AclUser,
    ctx: HostFilterContext,
  ): WireDeltaOp[] {
    if (isGamemaster(user)) return [];
    if (entry.collection === 'Scene') return this.nameVisibilityOps(entry, user, null, ctx);
    if (entry.collection === 'JournalEntry') return this.pinOps(entry, user, ctx);
    let before: HostFilterContext;
    let affected: ((token: TokenDocument) => boolean) | undefined;
    if (isTokenPrivacySetting(entry, this.systemId())) {
      const doc = entry.beforeDoc as SettingDocument | null;
      before = { ...ctx, tokenPrivacy: this.tokenPrivacy({ id: entry.id, doc }) };
    } else if (isSystemSetting(entry, this.systemId())) {
      const doc = entry.beforeDoc as SettingDocument | null;
      before = { ...ctx, systemSetting: this.systemSetting({ id: entry.id, doc }) };
      return [
        ...this.actorViewOps(user, before, ctx),
        ...this.tokenOps(user, before, ctx, (token) => leavesRemains(token, before, ctx)),
      ];
    } else if (entry.collection === 'Actor') {
      const old = entry.beforeDoc as ActorDocument | null;
      const actorsById = new Map(ctx.actorsById);
      if (old) actorsById.set(entry.id, old);
      else actorsById.delete(entry.id);
      before = { ...ctx, actorsById };
      const isOf = (token: TokenDocument): boolean => token.actorId === entry.id;
      if (!ownershipChanged(entry, user) && !playerOwnerChanged(entry, ctx.users ?? [])) {
        return this.tokenOps(
          user,
          before,
          ctx,
          (token) => isOf(token) && leavesRemains(token, before, ctx),
        );
      }
      affected = isOf;
    } else if (userRoleChanged(entry)) {
      const old = entry.beforeDoc as UserDocument | null;
      const users = (ctx.users ?? []).filter((u) => u.id !== entry.id);
      if (old) users.push({ id: old.id, role: old.role, name: old.name });
      before = { ...ctx, users };
      affected = (token) => token.actorId !== null;
    } else {
      return [];
    }
    const ops = this.tokenOps(user, before, ctx, affected);
    ops.push(...this.nameVisibilityOps(entry, user, before, ctx));
    // Conditions of a creature are on its sheet too
    if (entry.collection === 'Setting') ops.push(...this.actorViewOps(user, before, ctx));
    return ops;
  }

  /** Pins of a journal entry that has changed: others may see them now, or under another name. */
  private pinOps(entry: LoggedChange, user: AclUser, ctx: HostFilterContext): WireDeltaOp[] {
    const journalsById = new Map(ctx.journalsById);
    if (entry.beforeDoc) journalsById.set(entry.id, entry.beforeDoc as JournalEntryDocument);
    else journalsById.delete(entry.id);
    return [...this.collections.get('Scene')!.values()].flatMap((raw) =>
      computeVisibilityOps(
        raw as unknown as SceneDocument,
        'notes',
        user,
        { ...ctx, journalsById },
        ctx,
        ({ entryId }) => entryId === entry.id,
      ),
    );
  }

  /** Tokens of every scene that look different to a player by the rules of `after`. */
  private tokenOps(
    user: AclUser,
    before: HostFilterContext,
    after: HostFilterContext,
    affected?: (token: TokenDocument) => boolean,
  ): WireDeltaOp[] {
    return [...this.collections.get('Scene')!.values()].flatMap((raw) =>
      computeVisibilityOps(
        raw as unknown as SceneDocument,
        'tokens',
        user,
        before,
        after,
        affected,
      ),
    );
  }

  /** One token as this player may see it, as an op that replaces their copy. */
  private tokenPutFor(
    user: AclUser,
    scene: SceneDocument,
    token: TokenDocument,
  ): WireDeltaOp | undefined {
    const visible = filterItemsForUser(
      scene,
      'tokens',
      [token],
      user,
      this.buildHostFilterContext(),
    )?.[0];
    if (!visible) return undefined;
    return {
      kind: 'embedded.put',
      collection: 'Scene',
      parentId: scene.id,
      field: 'tokens',
      id: token.id,
      doc: visible as unknown as Record<string, unknown>,
    };
  }

  private recordAndQueueMutation<K extends CoreDocumentType>(
    collection: K,
    id: string,
    beforeDoc: CoreDocumentTypeMap[K] | null,
    afterDoc: CoreDocumentTypeMap[K] | null,
    options?: CommitOptions,
  ): number {
    const entry = this.deltaLog.append({
      timestamp: Date.now(),
      collection,
      id,
      beforeDoc,
      afterDoc,
      cmdId: options?.cmdId,
      originUserId: options?.originUserId,
    });

    const ctx = this.buildHostFilterContext();

    for (const session of this.peers.values()) {
      if (!session.authenticated || !session.user) continue;
      const aclUser: AclUser = { id: session.user.id, role: session.user.role };
      const ops = computeFilteredOpsForUser(collection, id, beforeDoc, afterDoc, aclUser, ctx);
      ops.push(...this.tokenVisibilityOps({ collection, id, beforeDoc, afterDoc }, aclUser, ctx));
      const isOrigin = Boolean(options?.cmdId && options.originUserId === session.user.id);

      if (ops.length > 0 || isOrigin) {
        if (session.pendingFromSeq === null) {
          session.pendingFromSeq = entry.seq;
        }
        session.pendingToSeq = entry.seq;
        session.pendingOps.push(...ops);
        if (isOrigin && options?.cmdId) {
          session.pendingAckCmdIds.push(options.cmdId);
        }
      }
    }

    for (const cb of this.mutationHooks) {
      cb({
        seq: entry.seq,
        collection,
        id,
        doc: afterDoc,
        originUserId: options?.originUserId,
        ways: options?.ways,
      });
    }

    if (this.batchWindowMs <= 0) {
      this.flushNow();
    } else if (!this.batchTimer) {
      this.batchTimer = setTimeout(() => this.flushNow(), this.batchWindowMs);
    }

    return entry.seq;
  }

  private buildFilteredSnapshot(user: AclUser): StateWireMessage {
    const ctx = this.buildHostFilterContext();
    const filtered: Partial<Record<CoreDocumentType, Record<string, unknown>[]>> = {};

    for (const col of ALL_COLLECTIONS) {
      // Stored documents directly: the filter copies what it sends.
      const docs = [...(this.collections.get(col)?.values() ?? [])];
      if (docs.length === 0) continue;
      const visible = filterCollectionForUser(
        col,
        docs as CoreDocumentTypeMap[typeof col][],
        user,
        ctx,
      );
      if (visible.length > 0) {
        filtered[col] = visible as unknown as Record<string, unknown>[];
      }
    }

    return {
      type: 'snapshot',
      seq: this.deltaLog.getSeq(),
      worldId: this.worldId,
      collections: filtered,
    };
  }

  /** The person has another live connection: they came back before the old one was given up. */
  private isBack(session: ConnectedPeerSession): boolean {
    return [...this.peers.values()].some(
      (other) =>
        other !== session &&
        other.authenticated &&
        other.user?.id === session.user?.id &&
        other.link.getState() === 'connected',
    );
  }

  private markPeerOffline(session: ConnectedPeerSession): void {
    session.authenticated = false;
    if (session.user && this.isBack(session)) {
      this.broadcastRoster();
      return;
    }
    if (session.user) {
      this.applyTargets(session.user, '', []);
      this.dropPresence(session);
    }
    if (session.user && session.user.active) {
      const updated: UserDocument = { ...session.user, active: false, updatedAt: Date.now() };
      session.user = updated;
      this.upsertDocument('User', updated);
    }
    this.broadcastRoster();
  }

  /** The cursor and the ruler of somebody who has left go from the screens of the others. */
  private dropPresence(session: ConnectedPeerSession): void {
    const gone = { userId: session.user!.id, sceneId: '', color: '' };
    const messages: PresenceMessage[] = [
      { type: 'cursor', ...gone, x: 0, y: 0 },
      { type: 'ruler.preview', ...gone, waypoints: [], label: '' },
    ];
    for (const msg of messages) {
      for (const cb of this.ephemeralHooks) cb(session.peerId, msg);
      this.relayEphemeral(msg, session.peerId);
    }
  }

  /** A ping has gone unanswered for three intervals although the link says connected. */
  private isPingStale(session: ConnectedPeerSession): boolean {
    if (this.peerPingIntervalMs <= 0 || session.pingSentAt === 0) return false;
    return Date.now() - session.pingSentAt > this.peerPingIntervalMs * 3;
  }

  private qualitySignature(players: LobbyPlayerInfo[]): string {
    return players
      .map((p) => `${p.peerId}:${p.online ? 1 : 0}:${p.transportKind}:${p.quality ?? ''}`)
      .join('|');
  }

  /**
   * One quality round: ping every authenticated player (they echo the host clock back), refresh
   * the WebRTC selected pair (direct vs TURN) and tell everyone when someone's bars changed.
   */
  private async pingPeers(): Promise<void> {
    const now = Date.now();
    const frame = encodeStateMessage({ type: 'ping', t: now });
    for (const session of this.peers.values()) {
      if (!session.authenticated) continue;
      if (session.pingSentAt === 0) session.pingSentAt = now;
      session.link.send('state', frame);
      const refresh = (session.link as { refreshStats?: () => Promise<unknown> }).refreshStats;
      if (typeof refresh === 'function') {
        try {
          await refresh.call(session.link);
        } catch {
          // Stats are best-effort
        }
      }
    }
    const signature = this.qualitySignature(this.getLobbyPlayers());
    if (signature !== this.lastQualitySignature) {
      this.broadcastRoster();
    } else {
      // RTT numbers still move: refresh the host's own roster view without network traffic.
      const players = this.getLobbyPlayers();
      for (const cb of this.rosterHooks) cb(players);
    }
  }

  private broadcastRoster(): void {
    const players = this.getLobbyPlayers();
    this.lastQualitySignature = this.qualitySignature(players);
    for (const cb of this.rosterHooks) cb(players);
    for (const session of this.peers.values()) {
      if (!session.authenticated || !session.user) continue;
      const aclUser: AclUser = { id: session.user.id, role: session.user.role };
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'lobby.players',
          players,
          availableCharacters: this.getAvailableCharacters(aclUser),
        }),
      );
    }
  }

  private async handleStateMessage(
    session: ConnectedPeerSession,
    msg: StateWireMessage,
  ): Promise<void> {
    if (msg.type === 'ping') {
      session.link.send(
        'state',
        encodeStateMessage({ type: 'pong', t: msg.t, serverTime: Date.now() }),
      );
      return;
    }

    if (msg.type === 'pong') {
      const now = Date.now();
      session.rttMs = Math.max(0, Math.round(now - msg.t));
      session.lastPongAt = now;
      session.pingSentAt = 0;
      return;
    }

    if (msg.type === 'auth.hello') {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.worldInfo',
          ...this.getWorldJoinInfo(),
        }),
      );
      return;
    }

    if (msg.type === 'auth.join') {
      await this.handleAuthJoin(session, msg);
      return;
    }

    if (msg.type === 'auth.delveProof') {
      await this.handleDelveProof(session, msg.ok);
      return;
    }

    if (msg.type === 'auth.userProof') {
      await this.handleUserProof(session, msg.proof);
      return;
    }

    if (!session.authenticated || !session.user) {
      return;
    }

    if (msg.type === 'sync.resume') {
      this.handleSyncResume(session, msg.lastSeq);
      return;
    }

    if (msg.type === 'cmd') {
      this.handleClientCommand(session, msg.command);
      return;
    }

    if (msg.type === 'user.targets') {
      const aclUser: AclUser = { id: session.user.id, role: session.user.role };
      if (!this.allowed(aclUser, 'targetSet') || !Array.isArray(msg.tokenIds)) return;
      this.applyTargets(session.user, String(msg.sceneId), msg.tokenIds.map(String));
      return;
    }

    // Forward extension messages (e.g. `asset.request`) to attached subsystems
    for (const cb of this.stateMsgHooks) {
      cb(session.peerId, msg);
    }
  }

  private async handleAuthJoin(
    session: ConnectedPeerSession,
    msg: Extract<StateWireMessage, { type: 'auth.join' }>,
  ): Promise<void> {
    if (msg.protocolVersion !== PROTOCOL_VERSION) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'PROTOCOL_MISMATCH',
          message: `Protocol version ${msg.protocolVersion} does not match host version ${PROTOCOL_VERSION}.`,
        }),
      );
      return;
    }

    const expectedHash = await this.passwordHashPromise;
    if (expectedHash && msg.passwordHash !== expectedHash) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'BAD_PASSWORD',
          message: 'Wrong session password.',
        }),
      );
      return;
    }

    const cleanName = msg.displayName.trim().slice(0, 64);
    if (!cleanName && msg.authMethod !== 'user') {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'INVALID_NAME',
          message: 'A player name is required.',
        }),
      );
      return;
    }

    const activeCount = Array.from(this.peers.values()).filter((p) => p.authenticated).length;
    if (!session.authenticated && activeCount >= this.maxPeers) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'WORLD_FULL',
          message: 'The room is full.',
        }),
      );
      return;
    }

    // A returning peer takes its user back only with the secret it got in `auth.welcome`; a Delve account
    // claim or password-protected user seat needs a proof first.
    const resumed = await this.resumableUser(msg);
    if (resumed) {
      await this.completeJoin(
        session,
        msg,
        cleanName || resumed.name,
        resumed,
        resumed.delveUid,
        resumed.delveUid ? 'delve' : msg.authMethod,
      );
      return;
    }

    if (msg.authMethod === 'user') {
      const target = msg.targetUserId ? this.getDocument('User', msg.targetUserId) : null;
      if (!target || target.id === this.gmUser.id || target.role === USER_ROLES.GM) {
        session.link.send(
          'state',
          encodeStateMessage({
            type: 'auth.error',
            code: 'USER_NOT_FOUND',
            message: 'The selected user does not exist in this world.',
          }),
        );
        return;
      }
      if (this.isUserOnlineElsewhere(target.id, session.peerId)) {
        session.link.send(
          'state',
          encodeStateMessage({
            type: 'auth.error',
            code: 'USER_IN_USE',
            message: 'This user is already connected.',
          }),
        );
        return;
      }
      if (target.passwordHash) {
        const nonce = randomSecret();
        session.pendingUser = {
          msg,
          targetUserId: target.id,
          nonce,
          expiresAt: Date.now() + DELVE_PROOF_TIMEOUT_MS,
        };
        session.link.send(
          'state',
          encodeStateMessage({
            type: 'auth.userChallenge',
            worldId: this.worldId,
            userId: target.id,
            nonce,
          }),
        );
        return;
      }
      await this.completeJoin(session, msg, target.name, target, target.delveUid, 'user');
      return;
    }

    if (msg.authMethod === 'delve' && msg.delveUid && this.delveIdentity) {
      const nonce = randomSecret();
      session.pendingDelve = {
        msg,
        cleanName,
        nonce,
        expiresAt: Date.now() + DELVE_PROOF_TIMEOUT_MS,
      };
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.delveChallenge',
          delveWorldId: this.delveIdentity.delveWorldId,
          nonce,
        }),
      );
      return;
    }

    const world = this.getWorld();
    const allowGuests = world.allowGuests ?? true;
    if (!allowGuests) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: msg.authMethod === 'delve' ? 'DELVE_AUTH_REQUIRED' : 'GUESTS_DISABLED',
          message:
            msg.authMethod === 'delve'
              ? 'The Delve account could not be verified for this world.'
              : 'The GM has turned guest access off.',
        }),
      );
      return;
    }

    await this.completeJoin(session, msg, cleanName, null, null, 'guest');
  }

  private isUserOnlineElsewhere(userId: string, exceptPeerId: string): boolean {
    for (const s of this.peers.values()) {
      if (s.peerId !== exceptPeerId && s.authenticated && s.user?.id === userId) {
        return true;
      }
    }
    return false;
  }

  /** Id of the host's own (GM) user: never handed to a peer. */
  get gmUserId(): string {
    return this.gmUser.id;
  }

  private async resumableUser(
    msg: Extract<StateWireMessage, { type: 'auth.join' }>,
  ): Promise<UserDocument | null> {
    if (!msg.resumeUserId || !msg.resumeToken) return null;
    const user = this.getDocument('User', msg.resumeUserId);
    if (!user || user.id === this.gmUser.id || !user.sessionToken) return null;
    return user.sessionToken === (await hashResumeToken(msg.resumeToken)) ? user : null;
  }

  private async handleUserProof(session: ConnectedPeerSession, proof: string): Promise<void> {
    const pending = session.pendingUser;
    if (!pending || session.authenticated) return;
    session.pendingUser = undefined;

    if (Date.now() > pending.expiresAt) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'BAD_PASSWORD',
          message: 'The password check timed out.',
        }),
      );
      return;
    }

    const target = this.getDocument('User', pending.targetUserId);
    if (!target || target.id === this.gmUser.id || target.role === USER_ROLES.GM) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'USER_NOT_FOUND',
          message: 'The selected user does not exist in this world.',
        }),
      );
      return;
    }
    if (this.isUserOnlineElsewhere(target.id, session.peerId)) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'USER_IN_USE',
          message: 'This user is already connected.',
        }),
      );
      return;
    }
    if (
      !target.passwordHash ||
      !verifyUserPasswordProof(target.passwordHash, pending.nonce, proof)
    ) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'BAD_PASSWORD',
          message: 'Wrong user password.',
        }),
      );
      return;
    }

    await this.completeJoin(session, pending.msg, target.name, target, target.delveUid, 'user');
  }

  private async handleDelveProof(session: ConnectedPeerSession, ok: boolean): Promise<void> {
    const pending = session.pendingDelve;
    if (!pending || session.authenticated) return;
    session.pendingDelve = undefined;
    let verifiedUid: string | null = null;
    if (ok && Date.now() <= pending.expiresAt && this.delveIdentity && pending.msg.delveUid) {
      try {
        if (await this.delveIdentity.verify(pending.msg.delveUid, pending.nonce))
          verifiedUid = pending.msg.delveUid;
      } catch {
        verifiedUid = null;
      }
    }
    const allowGuests = this.getWorld().allowGuests ?? true;
    if (!verifiedUid && !allowGuests) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'auth.error',
          code: 'DELVE_AUTH_REQUIRED',
          message: 'The Delve account could not be verified for this world.',
        }),
      );
      return;
    }
    await this.completeJoin(
      session,
      pending.msg,
      pending.cleanName,
      null,
      verifiedUid,
      verifiedUid ? 'delve' : 'guest',
    );
  }

  private async completeJoin(
    session: ConnectedPeerSession,
    msg: Extract<StateWireMessage, { type: 'auth.join' }>,
    cleanName: string,
    resumed: UserDocument | null,
    verifiedDelveUid: string | null,
    resolvedMethod?: AuthMethod,
  ): Promise<void> {
    let existingUser: UserDocument | null = resumed;
    if (!existingUser && verifiedDelveUid) {
      existingUser =
        this.listDocuments('User').find(
          (u) => u.delveUid === verifiedDelveUid && u.id !== this.gmUser.id,
        ) ?? null;
    }

    let userDoc: UserDocument;
    if (existingUser) {
      userDoc = {
        ...existingUser,
        name: cleanName,
        active: true,
        updatedAt: Date.now(),
      };
    } else {
      // Never allow untrusted clients to self-escalate to GM/Assistant!
      const safeRole: UserRole =
        msg.preferredRole === USER_ROLES.TRUSTED ? USER_ROLES.TRUSTED : USER_ROLES.PLAYER;
      const color = this.freePlayerColor();
      userDoc = createDocument('User', {
        name: cleanName,
        role: safeRole,
        color,
        active: true,
        delveUid: verifiedDelveUid,
        email: msg.email ?? null,
      });
    }
    const resumeToken = randomSecret();
    userDoc = { ...userDoc, sessionToken: await hashResumeToken(resumeToken) };

    session.user = userDoc;
    session.authMethod = resolvedMethod ?? (userDoc.delveUid ? 'delve' : 'guest');
    session.authenticated = true;

    this.upsertDocument('User', userDoc);
    this.flushNow();

    const aclUser: AclUser = { id: userDoc.id, role: userDoc.role };
    const canResume =
      typeof msg.lastSeq === 'number' &&
      msg.lastSeq >= 0 &&
      this.deltaLog.getSince(msg.lastSeq) !== null;

    const world = this.getWorld();
    session.link.send(
      'state',
      encodeStateMessage({
        type: 'auth.welcome',
        protocolVersion: PROTOCOL_VERSION,
        userId: userDoc.id,
        role: userDoc.role,
        worldId: this.worldId,
        worldTitle: world.title,
        seq: this.deltaLog.getSeq(),
        resumed: canResume,
        players: this.getLobbyPlayers(),
        availableCharacters: this.getAvailableCharacters(aclUser),
        resumeToken,
        verifiedDelveUid: userDoc.delveUid,
      }),
    );

    if (canResume && typeof msg.lastSeq === 'number') {
      this.handleSyncResume(session, msg.lastSeq);
    } else {
      session.link.send('state', encodeStateMessage(this.buildFilteredSnapshot(aclUser)));
    }
    session.deliveredSeq = this.deltaLog.getSeq();
    session.missedDeltas = false;
    this.sendSceneShown(session);

    this.broadcastRoster();
    for (const targets of this.targets.values()) {
      if (targets.userId !== userDoc.id) this.sendTargets(session, targets);
    }
  }

  private handleSyncResume(session: ConnectedPeerSession, lastSeq: number): void {
    if (!session.user) return;
    const aclUser: AclUser = { id: session.user.id, role: session.user.role };
    const missed = this.deltaLog.getSince(lastSeq);

    if (missed === null) {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'sync.resyncRequired',
          reason: lastSeq > this.deltaLog.getSeq() ? 'SEQ_AHEAD' : 'BUFFER_EVICTED',
          currentSeq: this.deltaLog.getSeq(),
        }),
      );
      session.link.send('state', encodeStateMessage(this.buildFilteredSnapshot(aclUser)));
      session.deliveredSeq = this.deltaLog.getSeq();
      return;
    }

    if (missed.length === 0) {
      return;
    }

    const ctx = this.buildHostFilterContext();
    const ops: WireDeltaOp[] = [];
    for (const entry of missed) {
      const filteredOps = computeFilteredOpsForUser(
        entry.collection,
        entry.id,
        entry.beforeDoc,
        entry.afterDoc,
        aclUser,
        ctx,
      );
      ops.push(...filteredOps);
    }
    // Old entries are filtered with today's rules. If the rules themselves changed meanwhile, the diffs
    // do not say how the untouched tokens look now: send those as they are.
    if (
      !isGamemaster(aclUser) &&
      missed.some(
        (e) =>
          e.collection === 'Actor' ||
          isTokenPrivacySetting(e, this.systemId()) ||
          isSystemSetting(e, this.systemId()) ||
          userRoleChanged(e),
      )
    ) {
      const users = ctx.users ?? [];
      const changed = missed.some(
        (e) =>
          isTokenPrivacySetting(e, this.systemId()) ||
          isSystemSetting(e, this.systemId()) ||
          userRoleChanged(e),
      )
        ? null
        : new Set(
            missed
              .filter((e) => ownershipChanged(e, aclUser) || playerOwnerChanged(e, users))
              .map((e) => e.id),
          );
      const edited = new Map(
        missed.flatMap((e) =>
          e.collection === 'Actor' ? [[e.id, e.beforeDoc as ActorDocument | null] as const] : [],
        ),
      );
      const looksNew = (token: TokenDocument): boolean => {
        const { actorId } = token;
        if (!changed || actorId === null) return !changed;
        if (changed.has(actorId)) return true;
        const old = edited.get(actorId);
        if (old === undefined) return false;
        const actorsById = new Map(ctx.actorsById);
        if (old) actorsById.set(actorId, old);
        return leavesRemains(token, { ...ctx, actorsById }, ctx);
      };
      for (const raw of this.collections.get('Scene')!.values()) {
        const scene = raw as unknown as SceneDocument;
        const tokens = scene.tokens.filter(looksNew);
        if (tokens.length === 0) continue;
        for (const token of filterItemsForUser(scene, 'tokens', tokens, aclUser, ctx) ?? []) {
          ops.push({
            kind: 'embedded.put',
            collection: 'Scene',
            parentId: scene.id,
            field: 'tokens',
            id: token.id,
            doc: token as unknown as Record<string, unknown>,
          });
        }
      }
    }

    if (!isGamemaster(aclUser)) {
      const seenAnew = missed.some(
        (e) =>
          isTokenPrivacySetting(e, this.systemId()) ||
          userRoleChanged(e) ||
          (ctx.tokenPrivacy?.namesFollowTokens &&
            (nameplatesChanged(e) || playerOwnerChanged(e, ctx.users ?? []))),
      );
      const actorsAnew = seenAnew || missed.some((e) => isSystemSetting(e, this.systemId()));
      const changed = [
        ...(actorsAnew ? (['Actor'] as const) : []),
        ...(seenAnew ? (['Combat', 'ChatMessage'] as const) : []),
      ];
      for (const collection of changed) {
        for (const raw of this.collections.get(collection)!.values()) {
          const visible = filterDocumentForUser(
            collection,
            raw as unknown as CoreDocumentTypeMap[typeof collection],
            aclUser,
            ctx,
          );
          if (!visible) continue;
          const doc = visible as unknown as Record<string, unknown>;
          ops.push({ kind: 'doc.put', collection, id: visible.id, doc });
        }
      }
    }

    session.link.send(
      'state',
      encodeStateMessage({
        type: 'delta.batch',
        fromSeq: missed[0]!.seq,
        toSeq: missed[missed.length - 1]!.seq,
        serverTime: Date.now(),
        ops,
      }),
    );
    session.deliveredSeq = this.deltaLog.getSeq();
  }

  private rejectCmd(
    session: ConnectedPeerSession,
    cmdId: string,
    code: Extract<StateWireMessage, { type: 'cmd.reject' }>['code'],
    message: string,
    correction?: WireDeltaOp,
  ): void {
    session.link.send(
      'state',
      encodeStateMessage({
        type: 'cmd.reject',
        cmdId,
        code,
        message,
        correction,
      }),
    );
  }

  /** Rolls the dice of a player and posts the message. */
  private rollForPlayer(
    session: ConnectedPeerSession,
    cmdId: string,
    action: Extract<ClientCommandAction, { type: 'chat.roll' }>,
    speaker: ChatMessageDocument['speaker'],
    {
      formula,
      card,
      speaker: dealer,
      rollMode: seenBy,
    }: Omit<PreparedPlayerRoll, 'card'> & {
      readonly card: StructuredRollCard | null;
    },
  ): void {
    const user = session.user!;
    const more = card ? [] : (action.moreFormulas ?? []).slice(0, MAX_ROLLS_PER_MESSAGE - 1);
    const wrong = [formula, ...more].find((line) => !this.diceEngine.validate(line).valid);
    if (wrong !== undefined) {
      this.rejectCmd(session, cmdId, 'VALIDATION_FAILED', `Bad formula: ${wrong}`);
      return;
    }
    const evaluated = this.diceEngine.roll(formula, { evaluatePersistent: card?.hitsSpeaker });
    const rollMode = seenBy ?? action.rollMode ?? 'public';
    const msgDoc: ChatMessageDocument = createDocument('ChatMessage', {
      author: user.id,
      style: 'roll',
      content: action.content ?? '',
      flavor: action.flavor ?? '',
      rollMode,
      blind: rollMode === 'blindroll',
      whisper: action.whisper ?? [],
      rolls: card
        ? buildCardRolls(evaluated, card, this.diceEngine)
        : [evaluated, ...more.map((line) => this.diceEngine.roll(line))].map(serializeRoll),
      speaker: dealer ?? speaker,
    });
    this.upsertDocument('ChatMessage', msgDoc, { cmdId, originUserId: user.id });
    if (card) this.rollResolver?.rolled(msgDoc, user);
  }

  private handleClientCommand(session: ConnectedPeerSession, cmd: ClientCommand): void {
    const user = session.user!;
    const aclUser: AclUser = { id: user.id, role: user.role };
    const world = this.getWorld();
    const gm = isGamemaster(aclUser);
    const action = cmd.action;

    try {
      switch (action.type) {
        case 'world.pause': {
          if (!gm) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Only GM can pause or unpause.');
            return;
          }
          const updated: WorldDocument = { ...world, paused: action.paused, updatedAt: Date.now() };
          this.upsertDocument('World', updated, { cmdId: cmd.cmdId, originUserId: user.id });
          return;
        }

        case 'scene.activate': {
          if (!gm) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Only GM can activate scenes.');
            return;
          }
          const target = this.getDocument('Scene', action.sceneId);
          if (!target) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Scene not found.');
            return;
          }
          for (const scene of this.listDocuments('Scene')) {
            const shouldBeActive = scene.id === action.sceneId;
            if (scene.active !== shouldBeActive) {
              this.upsertDocument(
                'Scene',
                { ...scene, active: shouldBeActive, updatedAt: Date.now() },
                { cmdId: shouldBeActive ? cmd.cmdId : undefined, originUserId: user.id },
              );
            }
          }
          this.upsertDocument(
            'World',
            { ...world, activeSceneId: action.sceneId, updatedAt: Date.now() },
            { cmdId: cmd.cmdId, originUserId: user.id },
          );
          return;
        }

        case 'scene.view': {
          const target = this.peekDocument('Scene', String(action.sceneId));
          if (!target || !(target.active || mayBrowseScene(target, aclUser))) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Scene not found.');
            return;
          }
          this.sendUserToScene(user.id, target.id);
          this.answerCmd(session, cmd.cmdId, null);
          return;
        }

        case 'user.selectCharacter': {
          if (action.actorId !== null) {
            const actor = this.getDocument('Actor', action.actorId);
            if (!actor) {
              this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Character actor not found.');
              return;
            }
            if (!gm && !canEdit(actor, aclUser)) {
              this.rejectCmd(
                session,
                cmd.cmdId,
                'FORBIDDEN',
                'No ownership over selected character.',
              );
              return;
            }
          }
          const updated: UserDocument = {
            ...user,
            characterId: action.actorId,
            updatedAt: Date.now(),
          };
          session.user = updated;
          this.upsertDocument('User', updated, { cmdId: cmd.cmdId, originUserId: user.id });
          this.broadcastRoster();
          return;
        }

        case 'token.move': {
          const scene = this.peekDocument('Scene', action.sceneId);
          if (!scene) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Scene not found.');
            return;
          }
          const idx = scene.tokens.findIndex((t) => t.id === action.tokenId);
          if (idx < 0) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Token not found.');
            return;
          }
          const token = scene.tokens[idx]!;
          const makeCorrection = (): WireDeltaOp => ({
            kind: 'embedded.patch',
            collection: 'Scene',
            parentId: scene.id,
            field: 'tokens',
            id: token.id,
            diff: {
              x: token.x,
              y: token.y,
              elevation: token.elevation,
              rotation: token.rotation,
              movementAction: token.movementAction,
              sort: token.sort,
            },
          });

          if (world.paused && !gm) {
            this.rejectCmd(session, cmd.cmdId, 'PAUSED', 'Game is paused.', makeCorrection());
            return;
          }
          const actor = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
          if (!canControlToken(token, actor, aclUser)) {
            this.rejectCmd(
              session,
              cmd.cmdId,
              'FORBIDDEN',
              'You do not have permission to move this token.',
              token.hidden ? undefined : makeCorrection(),
            );
            return;
          }

          if (token.locked && !gm) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Token is locked.', makeCorrection());
            return;
          }

          let nextX = action.x;
          let nextY = action.y;
          let nextElev = action.elevation ?? token.elevation;
          const nextRotation = action.rotation ?? token.rotation;
          const given = readWaypoints(action.waypoints);
          let waypoints: readonly MoveWaypoint[] | undefined = given ?? undefined;
          if (
            given === null ||
            ![nextX, nextY, nextElev, nextRotation].every((n) => Number.isFinite(n))
          ) {
            this.rejectCmd(
              session,
              cmd.cmdId,
              'VALIDATION_FAILED',
              'Invalid position.',
              makeCorrection(),
            );
            return;
          }
          if (this.tokenMoveValidator) {
            const check = this.tokenMoveValidator({
              scene,
              token,
              x: nextX,
              y: nextY,
              elevation: nextElev,
              ...(action.movementAction ? { movementAction: action.movementAction } : {}),
              ...(waypoints ? { waypoints } : {}),
              user: aclUser,
            });
            if (!check.allowed) {
              this.rejectCmd(
                session,
                cmd.cmdId,
                'COLLISION_BLOCKED',
                check.reason ?? 'Movement blocked.',
                makeCorrection(),
              );
              return;
            }
            nextX = check.x ?? nextX;
            nextY = check.y ?? nextY;
            nextElev = check.elevation ?? nextElev;
            waypoints = check.waypoints ?? waypoints;
          }

          // Fields chosen with the drag follow the same rules as `token.update`; nothing else of the
          // command is read, so a move cannot carry any other field.
          const edit = applyPlayerTokenPatch({
            token,
            patch: { movementAction: action.movementAction, sort: action.sort },
            actor,
            gm,
            configure: this.allowed(aclUser, 'tokenConfigure'),
            paused: world.paused,
          });
          if (!edit.ok) {
            this.rejectCmd(session, cmd.cmdId, edit.code, edit.message, makeCorrection());
            return;
          }

          const updatedTokens = [...scene.tokens];
          const combats = (this.collections.get('Combat')?.values() ??
            []) as Iterable<CombatDocument>;
          const to = {
            x: nextX,
            y: nextY,
            elevation: nextElev,
            waypoints: waypoints?.map((p) => ({ ...p, elevation: p.elevation ?? token.elevation })),
          };
          updatedTokens[idx] = {
            ...edit.token,
            ...(fightingTokens(combats).has(token.id)
              ? { movementHistory: recordMovement(token, to, edit.token.movementAction) }
              : {}),
            x: nextX,
            y: nextY,
            elevation: nextElev,
            rotation: nextRotation,
          };
          this.commitDocument(
            'Scene',
            { ...scene, tokens: updatedTokens, updatedAt: Date.now() },
            {
              cmdId: cmd.cmdId,
              originUserId: user.id,
              ways: new Map([[token.id, waypoints ? { waypoints } : {}]]),
            },
          );
          this.rememberMove(user.id, cmd.cmdId, scene.id, token, updatedTokens[idx]!);
          return;
        }

        case 'token.undoMove': {
          this.handleUndoMove(session, cmd.cmdId, action.moveId);
          return;
        }

        case 'token.update': {
          this.handleTokenUpdate(session, cmd.cmdId, action.sceneId, action.tokenId, action.patch);
          return;
        }

        case 'fog.explore': {
          this.handleFogExplore(session, cmd.cmdId, action);
          return;
        }

        case 'door.toggle': {
          if (!this.allowed(aclUser, 'doorToggle')) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Not allowed to open doors.');
            return;
          }
          if (world.paused && !gm) {
            this.rejectCmd(session, cmd.cmdId, 'PAUSED', 'Game is paused.');
            return;
          }
          const scene = this.peekDocument('Scene', action.sceneId);
          if (!scene) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Scene not found.');
            return;
          }
          const idx = scene.walls.findIndex((w) => w.id === action.wallId);
          if (idx < 0) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Wall not found.');
            return;
          }
          const wall = scene.walls[idx]!;
          // For the players a secret door is a wall like any other
          if (wall.door === 'none' || (wall.door === 'secret' && !gm)) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'Wall is not a door.');
            return;
          }
          if (!gm && this.doorUseValidator?.({ scene, wall, user: aclUser }) === false) {
            this.rejectCmd(session, cmd.cmdId, 'OUT_OF_REACH', 'The door is out of reach.');
            return;
          }
          if (!gm && wall.ds === 'locked') {
            this.rejectCmd(session, cmd.cmdId, 'LOCKED', 'The door is locked.');
            return;
          }
          const nextState =
            action.state && (gm || action.state !== 'locked')
              ? action.state
              : wall.ds === 'open'
                ? 'closed'
                : 'open';

          const updatedWalls = [...scene.walls];
          updatedWalls[idx] = { ...wall, ds: nextState };
          this.commitDocument(
            'Scene',
            { ...scene, walls: updatedWalls, updatedAt: Date.now() },
            { cmdId: cmd.cmdId, originUserId: user.id },
          );
          // A GM says themselves what is heard: they may open a door silently
          if (!gm && nextState !== wall.ds) {
            const kind = nextState === 'open' ? 'open' : 'close';
            this.soundDoor({ sceneId: scene.id, wallId: wall.id, kind, userId: user.id });
          }
          return;
        }

        case 'chat.send': {
          const card = action.card ? sanitizeChatCard(action.card) : null;
          if (action.replaces !== undefined) {
            this.replaceCard(session, cmd.cmdId, action, card);
            return;
          }
          let speaker = this.speakerOf(user, aclUser, action.speaker);
          let style: ChatMessageDocument['style'] = 'ic';
          if (!card) {
            const voice = resolveChatVoice(
              { style: action.style ?? 'ooc', explicitStyle: action.style !== undefined },
              speaker.actor !== null,
            );
            if (!voice) {
              this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'No creature to speak for.');
              return;
            }
            style = voice.style;
            if (!voice.asCreature) speaker = this.speakerOf(user, aclUser, { actorId: null });
          }
          const rollMode = action.rollMode ?? 'public';
          const whisper = (action.whisper ?? []).filter((id) => this.peekDocument('User', id));
          if (action.whisper?.length && whisper.length === 0) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Nobody to whisper to.');
            return;
          }
          const record =
            card &&
            buildChatCardRecord(this.rollResolver?.prepareCard?.(card, { user, speaker }) ?? card);
          const text = card
            ? { content: action.content, rolls: record ? [record] : [] }
            : rollInlineFormulas(action.content, this.diceEngine);
          const msgDoc: ChatMessageDocument = createDocument('ChatMessage', {
            author: user.id,
            style,
            ...text,
            flavor: action.flavor ?? '',
            rollMode,
            blind: rollMode === 'blindroll',
            whisper,
            speaker,
            flags: textOriginFlags(
              { itemId: cleanSlug(action.itemId) || undefined, rank: card?.damageRef?.rank },
              card && cleanCardItem(action.item),
            ),
          });
          this.upsertDocument('ChatMessage', msgDoc, { cmdId: cmd.cmdId, originUserId: user.id });
          return;
        }

        case 'chat.reveal': {
          const existing = this.getDocument('ChatMessage', action.messageId);
          // The author of a blind roll does not know its result and must not show it either
          if (!existing || (!gm && (existing.author !== user.id || existing.blind))) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Cannot change who sees this message.');
            return;
          }
          this.upsertDocument(
            'ChatMessage',
            {
              ...existing,
              ...chatVisibility(action.visible === true, this.gmUserIds()),
              updatedAt: Math.max(Date.now(), existing.updatedAt + 1),
            },
            { cmdId: cmd.cmdId, originUserId: user.id },
          );
          return;
        }

        case 'chat.action': {
          const message = this.getDocument('ChatMessage', action.messageId);
          const seen =
            message &&
            filterDocumentForUser('ChatMessage', message, aclUser, this.buildHostFilterContext());
          if (!message || !seen || (seen as ChatMessageDocument).blindRedacted) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Message not found.');
            return;
          }
          const findToken = this.tokenFinder();
          const mayRun = (tokenId: unknown): tokenId is string => {
            const token = typeof tokenId === 'string' ? findToken(tokenId) : undefined;
            const actor = token?.actorId ? this.peekDocument('Actor', token.actorId) : null;
            return token !== undefined && canControlToken(token, actor, aclUser);
          };
          if (action.action === 'setInitiative') {
            if (message.author !== user.id || !mayRun(message.speaker.token)) {
              this.rejectCmd(
                session,
                cmd.cmdId,
                'FORBIDDEN',
                'This roll belongs to somebody else.',
              );
              return;
            }
            this.answerCmd(session, cmd.cmdId, this.rollResolver?.setInitiative?.(message, user));
            return;
          }
          if (action.action === 'reroll') {
            const actor = message.speaker.actor
              ? this.peekDocument('Actor', message.speaker.actor)
              : null;
            const owns =
              actor && resolveOwnership(actor.ownership, aclUser) >= OWNERSHIP_LEVELS.OWNER;
            if ((message.author !== user.id && !gm) || !(owns || mayRun(message.speaker.token))) {
              this.rejectCmd(
                session,
                cmd.cmdId,
                'FORBIDDEN',
                'This roll belongs to somebody else.',
              );
              return;
            }
            const resource = cleanSlug(action.resource);
            const keep = action.keep === 'higher' || action.keep === 'lower' ? action.keep : 'new';
            this.answerCmd(
              session,
              cmd.cmdId,
              this.rollResolver?.reroll?.(
                message,
                { ...(resource ? { resource } : {}), keep },
                user,
              ),
            );
            return;
          }
          if (action.action === 'undoDamage') {
            const card = cardOfMessage(message);
            const report = card?.['damageReport'] as { tokenId?: string } | undefined;
            if (!card?.['damageUndo'] || card['undone'] === true || !mayRun(report?.tokenId)) {
              this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Cannot take this damage back.');
              return;
            }
            this.answerCmd(session, cmd.cmdId, this.rollResolver?.undoDamage?.(message, user));
            return;
          }
          const tokenIds = [...new Set(Array.isArray(action.tokenIds) ? action.tokenIds : [])];
          if (action.action !== 'applyDamage' || tokenIds.length === 0 || tokenIds.length > 50) {
            this.rejectCmd(
              session,
              cmd.cmdId,
              'VALIDATION_FAILED',
              'Nobody to deal the damage to.',
            );
            return;
          }
          if (!tokenIds.every(mayRun)) {
            this.rejectCmd(
              session,
              cmd.cmdId,
              'FORBIDDEN',
              'These creatures belong to somebody else.',
            );
            return;
          }
          const { rollIndex = 0, multiplier = 1, shieldBlock } = action;
          if (!message.rolls[rollIndex] || !DAMAGE_MULTIPLIERS.includes(multiplier)) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'No such damage.');
            return;
          }
          const addend = Math.trunc(Number(action.addend ?? 0)) || 0;
          this.answerCmd(
            session,
            cmd.cmdId,
            this.rollResolver?.applyDamage?.({
              user,
              message,
              rollIndex,
              multiplier,
              addend: Math.max(-9999, Math.min(9999, addend)),
              tokenIds,
              ...(shieldBlock === true || typeof shieldBlock === 'string' ? { shieldBlock } : {}),
            }),
          );
          return;
        }

        case 'token.damage': {
          const { tokenId, amount } = action;
          const token = this.tokenFinder()(tokenId);
          const actor = token?.actorId ? this.peekDocument('Actor', token.actorId) : null;
          if (!token || !canControlToken(token, actor, aclUser)) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Token not found.');
            return;
          }
          if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 9999) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'No such damage.');
            return;
          }
          this.answerCmd(
            session,
            cmd.cmdId,
            this.rollResolver?.damageToken?.({ user, tokenId, amount }),
          );
          return;
        }

        case 'combat.act':
        case 'combat.add': {
          const combat = this.getDocument('Combat', action.combatId);
          const seen =
            combat &&
            filterDocumentForUser('Combat', combat, aclUser, this.buildHostFilterContext());
          if (!combat || !seen) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Encounter not found.');
            return;
          }
          const findToken = this.tokenFinder();
          const mayRun = (tokenId: unknown): boolean => {
            const token = typeof tokenId === 'string' ? findToken(tokenId) : undefined;
            const actor = token?.actorId ? this.peekDocument('Actor', token.actorId) : null;
            return token !== undefined && canControlToken(token, actor, aclUser);
          };
          if (action.type === 'combat.add') {
            const tokenIds = [...new Set(Array.isArray(action.tokenIds) ? action.tokenIds : [])];
            if (tokenIds.length === 0 || tokenIds.length > 50 || !tokenIds.every(mayRun)) {
              this.rejectCmd(
                session,
                cmd.cmdId,
                'FORBIDDEN',
                'These creatures belong to somebody else.',
              );
              return;
            }
            this.answerCmd(
              session,
              cmd.cmdId,
              this.rollResolver?.addToCombat?.({ user, combatId: combat.id, tokenIds }),
            );
            return;
          }
          const { act, combatantId } = action;
          const combatant = seen.combatants.find((c) => c.id === combatantId);
          if (!combatant || !COMBATANT_ACTS.includes(act)) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Combatant not found.');
            return;
          }
          const hasTurn =
            combat.turn !== null && combat.combatants[combat.turn]?.id === combatantId;
          const changesTurn = act === 'endTurn' || act === 'previousTurn';
          const canRunCombatant =
            mayRun(combatant.tokenId) ||
            (Boolean(combatant.tokenGroupId) &&
              (() => {
                const actor = combatant.actorId
                  ? this.peekDocument('Actor', combatant.actorId)
                  : null;
                return Boolean(
                  actor && resolveOwnership(actor.ownership, aclUser) >= OWNERSHIP_LEVELS.OWNER,
                );
              })());
          if (!canRunCombatant || (changesTurn && !hasTurn)) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'It is somebody else who acts.');
            return;
          }
          this.answerCmd(
            session,
            cmd.cmdId,
            this.rollResolver?.actInCombat?.({ user, combatId: combat.id, combatantId, act }),
          );
          return;
        }

        case 'trade.act': {
          const act = sanitizeTradeAct(action.act);
          if (!act) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'No such step of a trade.');
            return;
          }
          this.answerCmd(session, cmd.cmdId, this.rollResolver?.trade?.({ user, act }));
          return;
        }

        case 'region.answer': {
          const { questionId, optionId } = action;
          this.answerCmd(
            session,
            cmd.cmdId,
            this.rollResolver?.answerRegion?.({
              user,
              questionId: String(questionId),
              optionId: typeof optionId === 'string' ? optionId : null,
            }),
          );
          return;
        }

        case 'item.transfer': {
          const transfer = sanitizeItemTransfer(action.transfer);
          if (!transfer) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'Nothing to hand over.');
            return;
          }
          this.answerCmd(session, cmd.cmdId, this.rollResolver?.transferItem?.({ user, transfer }));
          return;
        }

        case 'check.prepare': {
          const speaker = this.speakerOf(user, aclUser, action.speaker);
          const result = this.rollResolver?.preview?.({
            user,
            card: sanitizeRollCard(action.card),
            speaker,
          });
          this.answerCmd(session, cmd.cmdId, result);
          return;
        }

        case 'chat.roll': {
          const speaker = this.speakerOf(user, aclUser, action.speaker);
          const card = action.card ? sanitizeRollCard(action.card) : null;
          if (!card || !this.rollResolver) {
            this.rollForPlayer(session, cmd.cmdId, action, speaker, {
              formula: action.formula,
              card,
            });
            return;
          }
          const prepared = this.rollResolver.prepare({
            user,
            formula: action.formula,
            card,
            speaker,
          });
          if (prepared instanceof Promise) {
            prepared.then(
              (roll) => this.rollForPlayer(session, cmd.cmdId, action, speaker, roll),
              () => this.rejectCmd(session, cmd.cmdId, 'INTERNAL_ERROR', 'The check failed.'),
            );
          } else {
            this.rollForPlayer(session, cmd.cmdId, action, speaker, prepared);
          }
          return;
        }

        case 'doc.create': {
          if (!canCreateDocument(action.collection, aclUser, this.permissions())) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', `Cannot create ${action.collection}.`);
            return;
          }
          const created = createDocument(action.collection, action.data as Record<string, unknown>);
          if (this.raisesOwnRights(aclUser, action.collection, created)) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Only the GM grants these rights.');
            return;
          }
          this.upsertDocument(action.collection, created, {
            cmdId: cmd.cmdId,
            originUserId: user.id,
          });
          return;
        }

        case 'doc.update': {
          const existing = this.getDocument(action.collection, action.id);
          if (!existing) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', `${action.collection} not found.`);
            return;
          }
          const owned = existing as unknown as { ownership?: UserDocument['flags'] };
          if (!gm && !canEdit(owned as Parameters<typeof canEdit>[0], aclUser)) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', `Cannot edit ${action.collection}.`);
            return;
          }
          const merged = safeDeepMerge(
            existing as unknown as Record<string, unknown>,
            action.patch,
          );
          for (const key of action.replace ?? []) {
            if (typeof key === 'string' && key in action.patch && !UNREPLACEABLE_KEYS.has(key)) {
              merged[key] = cloneDefault(action.patch[key]);
            }
          }
          merged['id'] = existing.id;
          merged['updatedAt'] = Date.now();
          // Non-GMs may not overwrite `gmNotes` or `ownership`
          if (!gm) {
            if ('gmNotes' in existing)
              merged['gmNotes'] = (existing as Record<string, unknown>)['gmNotes'];
            if ('ownership' in existing) {
              merged['ownership'] = (existing as Record<string, unknown>)['ownership'];
            }
          }
          if (this.raisesOwnRights(aclUser, action.collection, merged)) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Only the GM grants these rights.');
            return;
          }
          this.upsertDocument(
            action.collection,
            merged as unknown as CoreDocumentTypeMap[typeof action.collection],
            { cmdId: cmd.cmdId, originUserId: user.id },
          );
          return;
        }

        case 'doc.delete': {
          const existing = this.getDocument(action.collection, action.id);
          if (!existing) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', `${action.collection} not found.`);
            return;
          }
          const ownMessage =
            action.collection === 'ChatMessage' &&
            (existing as ChatMessageDocument).author === user.id;
          if (
            !gm &&
            !ownMessage &&
            !canDelete(existing as Parameters<typeof canDelete>[0], aclUser)
          ) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', `Cannot delete ${action.collection}.`);
            return;
          }
          this.deleteDocument(action.collection, action.id, {
            cmdId: cmd.cmdId,
            originUserId: user.id,
          });
          return;
        }

        case 'embedded.create': {
          const parent = this.peekDocument(action.collection, action.parentId);
          if (!parent) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Parent document not found.');
            return;
          }
          const embeddedType = EMBEDDED_TYPE_BY_FIELD[action.collection]?.[action.field];
          if (!embeddedType) {
            this.rejectCmd(
              session,
              cmd.cmdId,
              'VALIDATION_FAILED',
              `Unsupported embedded field ${action.field}.`,
            );
            return;
          }
          const allowed =
            gm ||
            ((embeddedType === 'Drawing' ||
              embeddedType === 'Region' ||
              embeddedType === 'Note' ||
              embeddedType === 'Token') &&
              canCreateDocument(embeddedType, aclUser, this.permissions()) &&
              (embeddedType !== 'Note' || this.ownsNote(aclUser, action.data)));
          if (!allowed) {
            this.rejectCmd(
              session,
              cmd.cmdId,
              'FORBIDDEN',
              `Cannot create embedded ${embeddedType}.`,
            );
            return;
          }
          const parentRec = { ...parent } as unknown as Record<string, unknown>;
          const list = Array.isArray(parentRec[action.field])
            ? [...(parentRec[action.field] as Array<Record<string, unknown>>)]
            : [];
          const id = typeof action.data['id'] === 'string' ? action.data['id'] : generateId();
          if (list.some((item) => item['id'] === id)) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'This id is already in use.');
            return;
          }
          let newItem: Record<string, unknown>;
          if (embeddedType === 'Token' && !gm) {
            // Placing a token of an actor needs that actor; the GM's fields come from its prototype.
            const actorId = action.data['actorId'];
            const actor = typeof actorId === 'string' ? this.peekDocument('Actor', actorId) : null;
            if (!actor || !canEdit(actor, aclUser)) {
              this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'You do not own this actor.');
              return;
            }
            const built = buildPlayerToken({
              data: cloneDefault(action.data),
              actor,
              configure: this.allowed(aclUser, 'tokenConfigure'),
              id,
            });
            if (!built.ok) {
              this.rejectCmd(session, cmd.cmdId, built.code, built.message);
              return;
            }
            newItem = built.token as unknown as Record<string, unknown>;
          } else {
            if (embeddedType === 'Region' && !gm) {
              if (this.peekDocument('World', this.worldId)?.paused) {
                this.rejectCmd(session, cmd.cmdId, 'PAUSED', 'Game is paused.');
                return;
              }
              // What a region does is up to the GM
              if (Array.isArray(action.data['behaviors']) && action.data['behaviors'].length > 0) {
                this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Behaviors belong to the GM.');
                return;
              }
            }
            const parsed = validateDocument(embeddedType, {
              ...cloneDefault(action.data),
              id,
              ...(embeddedType === 'Region' ? {} : { author: user.id }),
              ...(embeddedType === 'Region' && !gm
                ? {
                    ownership: {
                      default: OWNERSHIP_LEVELS.NONE,
                      users: { [user.id]: OWNERSHIP_LEVELS.OWNER },
                    },
                    attachment: this.ownAttachment(aclUser, action.parentId, action.data),
                  }
                : {}),
            });
            if (!parsed.success) {
              this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', `Invalid ${embeddedType}.`);
              return;
            }
            newItem = parsed.data as unknown as Record<string, unknown>;
          }
          list.push(newItem);
          parentRec[action.field] = list;
          parentRec['updatedAt'] = Date.now();
          this.commitDocument(
            action.collection,
            parentRec as unknown as CoreDocumentTypeMap[typeof action.collection],
            { cmdId: cmd.cmdId, originUserId: user.id },
          );
          return;
        }

        case 'embedded.update': {
          const parent = this.peekDocument(action.collection, action.parentId);
          if (!parent) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Parent document not found.');
            return;
          }
          const parentRec = { ...parent } as unknown as Record<string, unknown>;
          const list = Array.isArray(parentRec[action.field])
            ? [...(parentRec[action.field] as Array<Record<string, unknown>>)]
            : [];
          const idx = list.findIndex((item) => item['id'] === action.id);
          if (idx < 0) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Embedded document not found.');
            return;
          }
          const existingItem = list[idx]!;
          const embeddedType = EMBEDDED_TYPE_BY_FIELD[action.collection]?.[action.field];
          if (embeddedType === 'Token') {
            this.handleTokenUpdate(session, cmd.cmdId, action.parentId, action.id, action.patch);
            return;
          }
          const mayEdit = this.mayEditEmbedded(aclUser, embeddedType, existingItem);
          let updatedItem = safeDeepMerge(existingItem, action.patch);
          updatedItem['id'] = action.id;
          // Nobody links a pin to an entry of somebody else
          if (!mayEdit || !this.mayEditEmbedded(aclUser, embeddedType, updatedItem)) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Cannot edit embedded document.');
            return;
          }
          if (!gm && embeddedType) {
            if ('author' in existingItem) updatedItem['author'] = existingItem['author'];
            if (embeddedType === 'Region') {
              updatedItem['ownership'] = existingItem['ownership'];
              updatedItem['behaviors'] = existingItem['behaviors'];
              if ('attachment' in action.patch) {
                updatedItem['attachment'] = this.ownAttachment(
                  aclUser,
                  action.parentId,
                  updatedItem,
                );
              }
            }
            const parsed = validateDocument(embeddedType, updatedItem);
            if (!parsed.success) {
              this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', `Invalid ${embeddedType}.`);
              return;
            }
            updatedItem = parsed.data as unknown as Record<string, unknown>;
          }
          list[idx] = updatedItem;
          parentRec[action.field] = list;
          parentRec['updatedAt'] = Date.now();
          this.commitDocument(
            action.collection,
            parentRec as unknown as CoreDocumentTypeMap[typeof action.collection],
            { cmdId: cmd.cmdId, originUserId: user.id },
          );
          return;
        }

        case 'embedded.delete': {
          const parent = this.peekDocument(action.collection, action.parentId);
          if (!parent) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Parent document not found.');
            return;
          }
          const parentRec = { ...parent } as unknown as Record<string, unknown>;
          const list = Array.isArray(parentRec[action.field])
            ? [...(parentRec[action.field] as Array<Record<string, unknown>>)]
            : [];
          const idx = list.findIndex((item) => item['id'] === action.id);
          if (idx < 0) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'Embedded document not found.');
            return;
          }
          const existingItem = list[idx]!;
          if (EMBEDDED_TYPE_BY_FIELD[action.collection]?.[action.field] === 'Token') {
            const token = existingItem as unknown as TokenDocument;
            const actor = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
            if (!canControlToken(token, actor, aclUser) || !this.allowed(aclUser, 'tokenDelete')) {
              this.rejectCmd(
                session,
                cmd.cmdId,
                'FORBIDDEN',
                'Cannot delete this token.',
                this.tokenPutFor(aclUser, parent as SceneDocument, token),
              );
              return;
            }
          } else if (
            !this.mayEditEmbedded(
              aclUser,
              EMBEDDED_TYPE_BY_FIELD[action.collection]?.[action.field],
              existingItem,
            )
          ) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Cannot delete embedded document.');
            return;
          }
          list.splice(idx, 1);
          parentRec[action.field] = list;
          parentRec['updatedAt'] = Date.now();
          this.commitDocument(
            action.collection,
            parentRec as unknown as CoreDocumentTypeMap[typeof action.collection],
            { cmdId: cmd.cmdId, originUserId: user.id },
          );
          return;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Command execution failed';
      this.rejectCmd(session, cmd.cmdId, 'INTERNAL_ERROR', message);
    }
  }

  /**
   * Who a message of a player is spoken by: only a creature the player owns lends its name, so nobody
   * can write in the name of the GM or of somebody else's character.
   */
  private speakerOf(
    user: UserDocument,
    aclUser: AclUser,
    wanted?: PeerSpeaker,
  ): ChatMessageDocument['speaker'] {
    const scene = wanted?.sceneId ?? this.getWorld().activeSceneId;
    const token = wanted?.tokenId
      ? (scene ? this.peekDocument('Scene', scene) : undefined)?.tokens.find(
          (t) => t.id === wanted.tokenId,
        )
      : undefined;
    const actorId =
      token?.actorId ?? (wanted?.actorId === undefined ? user.characterId : wanted.actorId);
    const actor = actorId ? this.peekDocument('Actor', actorId) : null;
    if (!actor || !canEdit(actor, aclUser)) {
      return { scene, actor: null, token: null, alias: user.name };
    }
    const own = token?.actorId === actor.id ? token : undefined;
    return { scene, actor: actor.id, token: own?.id ?? null, alias: own?.name || actor.name };
  }

  private gmUserIds(): string[] {
    return this.listDocuments('User')
      .filter((user) => user.role >= USER_ROLES.ASSISTANT)
      .map((user) => user.id);
  }

  /** Another variant of a spell goes into the message of the cast; its speaker and readers stay. */
  private replaceCard(
    session: ConnectedPeerSession,
    cmdId: string,
    action: Extract<ClientCommandAction, { type: 'chat.send' }>,
    card: PlayerCard | null,
  ): void {
    const user = session.user!;
    const aclUser: AclUser = { id: user.id, role: user.role };
    const message = this.getDocument('ChatMessage', action.replaces ?? '');
    const seen =
      message &&
      filterDocumentForUser('ChatMessage', message, aclUser, this.buildHostFilterContext());
    if (!message || !seen || !card || cardOfMessage(message)?.['cardOnly'] !== true) {
      this.rejectCmd(session, cmdId, 'NOT_FOUND', 'Card not found.');
      return;
    }
    const { speaker } = message;
    const actor = speaker.actor ? this.peekDocument('Actor', speaker.actor) : null;
    if (!actor || !canEdit(actor, aclUser)) {
      this.rejectCmd(session, cmdId, 'FORBIDDEN', 'This card belongs to somebody else.');
      return;
    }
    const record = buildChatCardRecord(
      this.rollResolver?.prepareCard?.(card, { user, speaker }) ?? card,
    );
    this.upsertDocument(
      'ChatMessage',
      {
        ...message,
        content: action.content,
        flavor: action.flavor ?? '',
        rolls: record ? [record] : [],
        updatedAt: Math.max(Date.now(), message.updatedAt + 1),
      },
      { cmdId, originUserId: user.id },
    );
  }

  /** Acknowledges a command with what the workspace says to it. */
  private answerCmd(session: ConnectedPeerSession, cmdId: string, result: unknown): void {
    const answer = (value: unknown): void => {
      session.link.send(
        'state',
        encodeStateMessage({
          type: 'cmd.ack',
          cmdId,
          seq: session.deliveredSeq,
          result: value ?? null,
        }),
      );
    };
    if (result instanceof Promise) void result.then(answer, () => answer(null));
    else answer(result);
  }

  /** `token.update`: the owner of the token's actor changes it; every field is checked. */
  private rememberMove(
    userId: string,
    moveId: string,
    sceneId: string,
    before: TokenDocument,
    after: TokenDocument,
  ): void {
    if (before.x === after.x && before.y === after.y && before.elevation === after.elevation)
      return;
    const own = this.moves.get(userId) ?? new Map<string, RememberedMove>();
    this.moves.set(userId, own);
    own.set(moveId, { sceneId, before, after });
    // The oldest goes first
    if (own.size > MAX_REMEMBERED_MOVES) own.delete(own.keys().next().value!);
  }

  /**
   * `TokenDocument#revertRecordedMovement`: the token goes back to where it was, and so does what it has
   * walked this turn. A move that somebody has built upon since, or that belongs to a turn that is over,
   * stays.
   */
  private handleUndoMove(session: ConnectedPeerSession, cmdId: string, moveId: string): void {
    const user: AclUser = { id: session.user!.id, role: session.user!.role };
    const own = this.moves.get(user.id);
    const move = own?.get(moveId);
    const scene = move && this.peekDocument('Scene', move.sceneId);
    const token = scene?.tokens.find((t) => t.id === move!.after.id);
    if (!move || !scene || !token) {
      this.rejectCmd(session, cmdId, 'NOT_FOUND', 'There is no such move to undo.');
      return;
    }
    const actor = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
    const gm = isGamemaster(user);
    if (this.peekDocument('World', this.worldId)?.paused && !gm) {
      this.rejectCmd(session, cmdId, 'PAUSED', 'Game is paused.');
      return;
    }
    if (!canControlToken(token, actor, user) || (token.locked && !gm)) {
      this.rejectCmd(session, cmdId, 'FORBIDDEN', 'You do not have permission to move this token.');
      return;
    }
    own!.delete(moveId);
    const { before, after } = move;
    const isThere =
      token.x === after.x &&
      token.y === after.y &&
      JSON.stringify(token.movementHistory) === JSON.stringify(after.movementHistory);
    if (!isThere) {
      this.rejectCmd(session, cmdId, 'VALIDATION_FAILED', 'The token has moved on since.');
      return;
    }
    const { x, y, elevation, movementHistory } = before;
    const back = { ...token, x, y, elevation, movementHistory };
    // Turned, or told to move in another way, since: that was no part of the move
    if (token.rotation === after.rotation) back.rotation = before.rotation;
    if (token.movementAction === after.movementAction) back.movementAction = before.movementAction;
    this.commitDocument(
      'Scene',
      {
        ...scene,
        tokens: scene.tokens.map((t) => (t.id === token.id ? back : t)),
        updatedAt: Date.now(),
      },
      { cmdId, originUserId: user.id },
    );
  }

  private handleTokenUpdate(
    session: ConnectedPeerSession,
    cmdId: string,
    sceneId: string,
    tokenId: string,
    patch: unknown,
  ): void {
    const user: AclUser = { id: session.user!.id, role: session.user!.role };
    const scene = this.peekDocument('Scene', sceneId);
    const idx = scene?.tokens.findIndex((t) => t.id === tokenId) ?? -1;
    if (!scene || idx < 0) {
      this.rejectCmd(session, cmdId, 'NOT_FOUND', 'Token not found.');
      return;
    }
    const token = scene.tokens[idx]!;
    const actor = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
    if (!canControlToken(token, actor, user)) {
      // A hidden token answers like one that does not exist.
      if (token.hidden) this.rejectCmd(session, cmdId, 'NOT_FOUND', 'Token not found.');
      else {
        this.rejectCmd(
          session,
          cmdId,
          'FORBIDDEN',
          'You do not have permission to change this token.',
          this.tokenPutFor(user, scene, token),
        );
      }
      return;
    }
    const requested =
      patch !== null && typeof patch === 'object' ? (patch as Record<string, unknown>) : {};
    const result = applyPlayerTokenPatch({
      token,
      patch: cloneDefault(requested),
      actor,
      gm: isGamemaster(user),
      configure: this.allowed(user, 'tokenConfigure'),
      paused: this.peekDocument('World', this.worldId)?.paused ?? false,
    });
    if (!result.ok) {
      this.rejectCmd(
        session,
        cmdId,
        result.code,
        result.message,
        this.tokenPutFor(user, scene, token),
      );
      return;
    }
    // The peer already shows what it asked for. Where the host decided otherwise (parsed values, the look
    // of a variant), a diff against the host's previous version would not tell: send the token itself.
    const applied = result.token as unknown as Record<string, unknown>;
    const asRequested = Object.entries(requested).every(
      ([key, value]) => JSON.stringify(applied[key]) === JSON.stringify(value),
    );
    if (!asRequested) {
      const put = this.tokenPutFor(user, scene, result.token);
      if (put) session.pendingOps.push(put);
    }
    const tokens = [...scene.tokens];
    tokens[idx] = result.token;
    this.commitDocument(
      'Scene',
      { ...scene, tokens, updatedAt: Date.now() },
      { cmdId, originUserId: user.id },
    );
  }

  /**
   * Whether a user may change or remove something on a scene: a drawing or an area belongs to its author,
   * a pin to the owners of its journal entry, or to everybody who may place pins when it has none.
   */
  private mayEditEmbedded(
    user: AclUser,
    type: EmbeddedDocumentType | undefined,
    item: Readonly<Record<string, unknown>>,
  ): boolean {
    if (isGamemaster(user)) return true;
    if (type === 'Note') return this.allowed(user, 'noteCreate') && this.ownsNote(user, item);
    if (type === 'Region') return canEdit(item as Parameters<typeof canEdit>[0], user);
    return typeof item['author'] === 'string' && item['author'] === user.id;
  }

  /** A player attaches a region only to a token they control; to another one it is not attached at all. */
  private ownAttachment(
    user: AclUser,
    sceneId: string,
    region: Readonly<Record<string, unknown>>,
  ): RegionDocument['attachment'] {
    const { token: tokenId } = (region['attachment'] ?? {}) as Partial<
      RegionDocument['attachment']
    >;
    const token = this.peekDocument('Scene', sceneId)?.tokens.find(({ id }) => id === tokenId);
    const actor = token?.actorId ? this.peekDocument('Actor', token.actorId) : null;
    return { token: token && canControlToken(token, actor, user) ? token.id : null };
  }

  private ownsNote(user: AclUser, note: Readonly<Record<string, unknown>>): boolean {
    const entryId = note['entryId'] ?? null;
    if (entryId === null) return true;
    const entry = typeof entryId === 'string' ? this.peekDocument('JournalEntry', entryId) : null;
    return entry !== null && canEdit(entry, user);
  }

  /** Adds what a player has seen to the fog the host keeps for them, or for the party. */
  private handleFogExplore(
    session: ConnectedPeerSession,
    cmdId: string,
    action: Extract<ClientCommandAction, { type: 'fog.explore' }>,
  ): void {
    const user = session.user!;
    const scene = this.peekDocument('Scene', action.sceneId);
    const seen =
      scene &&
      (this.isShownTo(user, scene) ||
        resolveOwnership(scene.ownership, user) >= OWNERSHIP_LEVELS.LIMITED);
    if (!seen) {
      this.rejectCmd(session, cmdId, 'NOT_FOUND', 'Scene not found.');
      return;
    }
    const size = fogGridSize(scene.width, scene.height);
    const id = fogDocumentId(scene.id, scene.sharedFog ? null : user.id);
    const stored = this.peekDocument('FogExploration', id);
    const fits = action.cols === size.cols && action.rows === size.rows;
    if (!scene.fogExploration || !fits || (action.continues && !stored)) {
      this.answerCmd(session, cmdId, null);
      return;
    }
    const cells = stored ? readFogCells(stored, size) : new Uint8Array(size.cols * size.rows);
    if (!addFogCells(cells, decodeFogRleBase64(String(action.cells), cells.length))) {
      this.answerCmd(session, cmdId, null);
      return;
    }
    const doc = createDocument('FogExploration', {
      ...stored,
      id,
      sceneId: scene.id,
      userId: scene.sharedFog ? null : user.id,
      shared: scene.sharedFog,
      explored: encodeFogRleBase64(cells),
      ...size,
      timestamp: Date.now(),
    });
    this.commitDocument('FogExploration', doc, { cmdId, originUserId: user.id });
  }

  private handleEphemeralMessage(session: ConnectedPeerSession, msg: EphemeralWireMessage): void {
    if (!session.authenticated || !session.user) return;
    const aclUser: AclUser = { id: session.user.id, role: session.user.role };
    const gm = isGamemaster(aclUser);

    // Stamp authoritative userId so peers cannot spoof another user
    let sanitized: EphemeralWireMessage = { ...msg, userId: session.user.id };

    if (sanitized.type === 'ping.map' && !this.allowed(aclUser, 'pingMap')) return;
    if (sanitized.type === 'cursor' && !this.allowed(aclUser, 'showCursor')) return;
    if (sanitized.type === 'ruler.preview') {
      if (!this.allowed(aclUser, 'showRuler') || !Array.isArray(sanitized.waypoints)) return;
      sanitized = {
        ...sanitized,
        waypoints: sanitized.waypoints
          .slice(0, MAX_RULER_POINTS)
          .map(({ x, y }) => ({ x: Number(x), y: Number(y) })),
        label: String(sanitized.label).slice(0, 80),
      };
    }

    if (sanitized.type === 'ping.map') {
      // Only the GM moves the views of the others
      const { zoom, ...ping } = sanitized;
      const pull = ping.style === 'pull' && gm;
      sanitized = {
        ...ping,
        style: ping.style === 'pull' && !gm ? 'pulse' : ping.style,
        ...(pull && Number.isFinite(zoom) && Number(zoom) > 0 ? { zoom } : {}),
      };
    }

    if (sanitized.type === 'token.drag') {
      const scene = this.getDocument('Scene', sanitized.sceneId);
      const token = scene?.tokens.find((t) => t.id === sanitized.tokenId);
      if (!token) return;
      const actor = token.actorId ? this.getDocument('Actor', token.actorId) : null;
      if (!canControlToken(token, actor, aclUser)) return;
    }

    if (sanitized.type === 'door.sound') {
      if (gm) this.soundDoor(sanitized, session.peerId);
      return;
    }

    for (const cb of this.ephemeralHooks) {
      cb(session.peerId, sanitized);
    }

    this.relayEphemeral(sanitized, session.peerId);
  }

  /**
   * Lets everybody hear a door who has a creature close to it. Players are not told where a secret door
   * is, only how loud it sounds to them.
   */
  private soundDoor(
    {
      sceneId,
      wallId,
      kind,
      userId,
    }: Pick<DoorSoundMessage, 'sceneId' | 'wallId' | 'kind' | 'userId'>,
    fromPeerId?: string,
  ): void {
    const scene = this.peekDocument('Scene', sceneId);
    const wall = scene?.walls.find(({ id }) => id === wallId);
    if (!scene || !wall || wall.door === 'none') return;
    const sound: DoorSoundMessage = {
      type: 'door.sound',
      userId,
      sceneId,
      kind,
      wallId,
      sound: wall.doorSound,
      volume: 1,
    };
    // The one at the screen of the host hears what the others do
    if (userId !== this.gmUserId) for (const cb of this.ephemeralHooks) cb(fromPeerId ?? '', sound);

    const { size, distance } = scene.grid;
    const [x1, y1, x2, y2] = wall.c;
    const at = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    for (const { authenticated, user, peerId, link } of this.peers.values()) {
      if (!authenticated || !user || peerId === fromPeerId) continue;
      const aclUser: AclUser = { id: user.id, role: user.role };
      if (isGamemaster(aclUser)) {
        link.send('ephemeral', encodeEphemeralMessage(sound));
        continue;
      }
      const ears = scene.tokens
        .filter(({ hidden, actorId }) => {
          const actor = !hidden && actorId ? this.peekDocument('Actor', actorId) : null;
          return actor !== null && canObserve(actor, aclUser);
        })
        .map(({ x, y, width, height }) => ({
          x: x + (width * size) / 2,
          y: y + (height * size) / 2,
        }));
      const volume = volumeAt(at, ears, DOOR_SOUND_RADIUS, size / distance);
      if (volume <= 0) continue;
      const known = wall.door === 'secret' ? null : wallId;
      link.send('ephemeral', encodeEphemeralMessage({ ...sound, wallId: known, volume }));
    }
  }

  /** Passes on what somebody does right now to everybody else who may know of it. */
  private relayEphemeral(msg: EphemeralWireMessage, fromPeerId?: string): void {
    const encoded = encodeEphemeralMessage(msg);
    // Never leak a hidden token by its drag or by the ruler it leaves
    const tokenId = msg.type === 'token.drag' || msg.type === 'ruler.preview' ? msg.tokenId : null;
    const scene = tokenId ? this.peekDocument('Scene', msg.sceneId) : null;
    const secret =
      Boolean(tokenId) && (scene?.tokens.find((t) => t.id === tokenId)?.hidden ?? true);
    for (const other of this.peers.values()) {
      if (!other.authenticated || !other.user || other.peerId === fromPeerId) continue;
      if (secret && !isGamemaster({ id: other.user.id, role: other.user.role })) continue;
      other.link.send('ephemeral', encoded);
    }
  }
}
