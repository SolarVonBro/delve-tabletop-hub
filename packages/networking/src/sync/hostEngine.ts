import {
  TOKEN_PRIVACY_NAMESPACE,
  TOKEN_PRIVACY_SETTING_KEYS,
  applyPlayerTokenPatch,
  buildPlayerToken,
  TOKEN_NAMES_SETTING_KEY,
  canReadJournalEntry,
  canReadJournalPage,
  filterDocumentForUser,
  filterJournalPageForUserById,
  isGmFlagKey,
  JOURNAL_CHECK_ID_PATTERN,
  JOURNAL_CHECK_REF_PARAM,
  JOURNAL_CHECK_REF_PREFIX,
  journalCheckReferenceId,
  redactJournalCheckParams,
  sameTextOutsideChecks,
  sanitizeTextOnPlayerSave,
  serializeJournalCheckParams,
  stripHostCheckReferences,
  stripSecretHtml,
  textNeedsProtectionForViewer,
  containsCheckReference,
  checkReferenceIdsInText,
  tokenPrivacyFromSettings,
  visibleJournalChecks,
  journalPageSourceRevision,
  ACTOR_RICH_TEXT_FIELDS,
  ITEM_RICH_TEXT_FIELDS,
  rawTokenActor,
  tokenActorFieldText,
  effectiveTokenItems,
  referenceHasKind,
  resolveItemChain,
  textAtPath,
  writeTextAtPath,
  deleteAtPath,
  walkItemChains,
  variantAliasOf,
  itemSubitems,
  embeddedSpellOfItem,
  chatMessageFieldText,
  formatLinkParams,
  parseLinkParams,
  mapTextLinks,
  checkGroup,
  type DocumentCheckFilterInput,
  type DocumentCheckSource,
  type ItemChainStep,
  type VisibilityViewer,
  type ActorViewFilter,
  CORE_PERMISSIONS_SETTING,
  DEFAULT_WORLD_PERMISSIONS,
  hasWorldPermission,
  normalizeWorldPermissions,
  settingDocumentId,
  DiceEngine,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  buildCardRolls,
  buildChatCardRecord,
  cardOfMessage,
  chatVisibility,
  canControlToken,
  canCreateDocument,
  canDelete,
  canEdit,
  cloneDefault,
  createDocument,
  filterCollectionForUser,
  generateId,
  hasPlayerOwner,
  isGamemaster,
  resolveChatVoice,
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
  type ActorDocument,
  type ChatMessageDocument,
  fightingTokens,
  recordMovement,
  type CombatDocument,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type EmbeddedDocumentType,
  type HostFilterContext,
  type JournalCheckFilterInput,
  type JournalCheckSource,
  type JournalEntryDocument,
  type LinkParams,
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
  type EphemeralWireMessage,
  type SharedImage,
  type SharedSheet,
  type TokenTexts,
  type ItemTransfer,
  type ChatRepostRequest,
  type TradeAct,
  type TradeEvent,
  type TradeParty,
  type UserTargets,
  type JoinUserOption,
  type LobbyCharacterChoice,
  type LobbyPlayerInfo,
  type MoveWaypoint,
  type StateWireMessage,
  type WireDeltaOp,
  type WorldJoinInfo,
} from '../protocol/index.js';
import type { PeerLink } from '../transport/index.js';
import {
  DeltaRingBuffer,
  computeFilteredOpsForUser,
  computeRefilterOps,
  computeTokenVisibilityOps,
  filterTokensForUser,
  type DeltaLogEntry,
} from './deltaLog.js';
import {
  HostedJournalCheckRegistry,
  sanitizeDocumentCheckSource,
  type HostedCheckResolution,
  type HostedJournalCheck,
  type HostedJournalCheckRegistryOptions,
} from './hostedJournalChecks.js';

export interface HostJournalCheckOptions extends HostedJournalCheckRegistryOptions {
  /** Override for diagnostics/tests; production uses the SHA-256 content revision. */
  readonly revision?: (content: string) => string;
}

export type TokenMoveValidator = (params: {
  scene: SceneDocument;
  token: TokenDocument;
  x: number;
  y: number;
  elevation: number;
  /** Token positions between the start and (x, y); absent when the peer did not say how it moved. */
  waypoints?: readonly MoveWaypoint[];
  user: AclUser;
}) => { allowed: boolean; x?: number; y?: number; elevation?: number; reason?: string };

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
  rollResolver?: PlayerRollResolver;
  /** What the game system shows of an actor to a player who does not own it. */
  actorView?: ActorViewFilter;
  /** What everybody may take from a dead creature. */
  tokenRemains?: TokenRemainsReader;
  /** Limits (and optional revision hook for tests) of the per-session journal check registry. */
  journalChecks?: HostJournalCheckOptions;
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
    templates: 'MeasuredTemplate',
    notes: 'Note',
    regions: 'Region',
  },
  JournalEntry: { pages: 'JournalPage' },
  RollTable: { results: 'TableResult' },
  Cards: { cards: 'Card' },
  Playlist: { sounds: 'PlaylistSound' },
  Combat: { combatants: 'Combatant' },
};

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
function cleanDamageRef(value: unknown, onInvalidCheckSource?: () => void): RollDamageRef | null {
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
  const link = linkOf(raw['link']);
  if (link.invalidCheckSource) onInvalidCheckSource?.();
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
    ...(link.invalidCheckSource ? {} : link),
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

/**
 * The link in a text a roll comes from. Whether the player may use the text, the workspace decides.
 * An unsupported or malformed `checkSource` is flagged so the command is rejected: it never turns
 * into an ordinary check without a source.
 */
function linkOf(value: unknown): { link?: TextLinkRef; invalidCheckSource?: boolean } {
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
  const checked = sanitizeDocumentCheckSource(raw['checkSource']);
  const paramRecord = Object.fromEntries(params);
  const carriesReference =
    journalCheckReferenceId(paramRecord) !== null ||
    params.some(
      ([key, value]) =>
        key === JOURNAL_CHECK_REF_PARAM ||
        (key === 'dc' && value.includes(JOURNAL_CHECK_REF_PREFIX)),
    );
  const invalidCheckSource = checked.invalid || (carriesReference && !checked.source);
  const link: TextLinkRef = {
    params: paramRecord,
    ...Object.fromEntries(origins),
    ...(checked.source ? { checkSource: checked.source } : {}),
  };
  return { link, ...(invalidCheckSource ? { invalidCheckSource: true } : {}) };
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

const TEMPLATE_SHAPES = ['circle', 'cone', 'ray', 'rect'] as const;

/** Card of a player without a roll of its own: only known fields, only sane sizes. */
export function sanitizeChatCard(card: unknown, onInvalidCheckSource?: () => void): PlayerCard {
  const raw = (card && typeof card === 'object' ? card : {}) as Record<string, unknown>;
  const damageFormula = clampText(raw['damageFormula'], MAX_DAMAGE_FORMULA);
  const damageType = clampText(raw['damageType'], 40);
  const damageRef = cleanDamageRef(raw['damageRef'], onInvalidCheckSource);
  const cardRank = Math.trunc(Number(raw['rank'] ?? NaN));
  const actions = cleanActions(raw['actions']);
  const notes = cleanNotes(raw['notes']);
  const area = (raw['template'] ?? {}) as Record<string, unknown>;
  const areaLabel = clampText(area['label'], 80);
  const shape = TEMPLATE_SHAPES.find((t) => t === area['t']);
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
    ...(cardRank >= 1 && cardRank <= 10 ? { rank: cardRank } : {}),
    ...cleanKinds(raw['damageKinds']),
    ...cleanLook(raw),
    ...(Array.isArray(raw['footer'])
      ? { footer: raw['footer'].slice(0, 12).map((line) => clampText(line, 120)) }
      : {}),
    ...(raw['footerHidden'] === true ? { footerHidden: true } : {}),
    ...(raw['collapsed'] === true ? { collapsed: true } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    ...(shape && size('distance') > 0
      ? {
          template: {
            t: shape,
            distance: size('distance'),
            ...(size('width') > 0 ? { width: size('width') } : {}),
            ...(size('angle') > 0 ? { angle: Math.min(360, size('angle')) } : {}),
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
export function sanitizeRollCard(
  card: unknown,
  onInvalidCheckSource?: () => void,
): StructuredRollCard {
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
  const damageRef = cleanDamageRef(raw['damageRef'], onInvalidCheckSource);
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
      const link = linkOf(ref['link']);
      if (link.invalidCheckSource) onInvalidCheckSource?.();
      out.check = {
        action,
        ...(slug('variant') ? { variant: slug('variant') } : {}),
        ...(slug('statistic') ? { statistic: slug('statistic') } : {}),
        ...(slug('item') ? { item: slug('item') } : {}),
        ...usageOf(ref['usage']),
        ...(ref['map'] === 1 || ref['map'] === 2 ? { map: ref['map'] } : {}),
        ...(Array.isArray(ref['options']) ? { options: cleanOptions(ref['options']) } : {}),
        ...(link.invalidCheckSource ? {} : link),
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

/** A repost asks to put readable check links into a new message; only the host builds its text. */
export function sanitizeChatRepost(value: unknown): ChatRepostRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const rawOrigin =
    raw['origin'] && typeof raw['origin'] === 'object' && !Array.isArray(raw['origin'])
      ? (raw['origin'] as Record<string, unknown>)
      : null;
  if (!rawOrigin) return null;
  const idOf = (key: string): string | undefined => {
    const candidate = rawOrigin[key];
    return typeof candidate === 'string' &&
      JOURNAL_CHECK_ID_PATTERN.test(candidate) &&
      candidate.length > 0
      ? candidate
      : undefined;
  };
  const origin = {
    ...(idOf('journalEntryId') ? { journalEntryId: idOf('journalEntryId')! } : {}),
    ...(idOf('pageId') ? { pageId: idOf('pageId')! } : {}),
    ...(idOf('actorId') ? { actorId: idOf('actorId')! } : {}),
    ...(idOf('itemId') ? { itemId: idOf('itemId')! } : {}),
    ...(idOf('sceneId') ? { sceneId: idOf('sceneId')! } : {}),
    ...(idOf('tokenId') ? { tokenId: idOf('tokenId')! } : {}),
    ...(idOf('messageId') ? { messageId: idOf('messageId')! } : {}),
  };
  if (Object.keys(origin).length === 0) return null;
  if (!Array.isArray(raw['posts']) || raw['posts'].length === 0) return null;
  const posts = raw['posts'].slice(0, 24).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const post = entry as Record<string, unknown>;
    const text = clampText(post['text'], 4_000);
    const name = clampText(post['name'], 200);
    return text ? [{ text, name, hidden: post['hidden'] === true }] : [];
  });
  return posts.length > 0 ? { origin, posts } : null;
}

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

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export interface HostMutationEvent {
  seq: number;
  collection: CoreDocumentType;
  id: string;
  /**
   * The new authoritative document (null when deleted): the stored object itself, shared with the
   * engine's immutable store — read it, never modify it (copy with `getDocument` to edit).
   */
  doc: Readonly<CoreDocumentTypeMap[CoreDocumentType]> | null;
}

export class HostStateEngine {
  readonly worldId: string;
  private readonly gmUser: UserDocument;
  private readonly storage?: StorageAdapter;
  private readonly fallbackPermissions: WorldPermissionMatrix;
  private readonly batchWindowMs: number;
  private readonly maxPeers: number;
  private readonly tokenMoveValidator?: TokenMoveValidator;
  /** Moves of every user since they came to the table. */
  private readonly moves = new Map<string, Map<string, RememberedMove>>();
  private readonly rollResolver?: PlayerRollResolver;
  private readonly actorView?: ActorViewFilter;
  private readonly tokenRemains?: TokenRemainsReader;
  private readonly delveIdentity: DelveIdentityVerifier | null;
  private readonly diceEngine: DiceEngine;
  private readonly deltaLog: DeltaRingBuffer;
  /** Per-session references to hidden check links of world journal pages; belongs to this world only. */
  private readonly hostedJournalChecks: HostedJournalCheckRegistry;
  /**
   * Authorized item transfers confirmed by this host (`item.transfer`). The original item is kept
   * only until the target actor receives it (or a short expiry) so a filtered copy can get its host
   * text back. Ordinary removals never create an entry.
   */
  private readonly pendingItemTransfers = new Map<
    string,
    {
      readonly userId: string;
      readonly fromActorId: string;
      readonly toActorId: string;
      readonly itemId: string;
      readonly item: ItemDocument;
      readonly expiresAt: number;
    }
  >();
  private static readonly PENDING_TRANSFER_TTL_MS = 15_000;
  private readonly journalPageRevision: (content: string) => string;
  /** Bounded cache of document rich-text field revisions (pure function of the original text). */
  private readonly documentRevisions = new Map<string, string>();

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
    this.rollResolver = options.rollResolver;
    this.actorView = options.actorView;
    this.tokenRemains = options.tokenRemains;
    this.delveIdentity = options.delveIdentity ?? null;
    this.diceEngine = options.diceEngine ?? new DiceEngine();
    this.deltaLog = new DeltaRingBuffer(options.maxDeltaHistory ?? 2048);
    const journalCheckOptions = options.journalChecks ?? {};
    this.hostedJournalChecks = new HostedJournalCheckRegistry(journalCheckOptions);
    this.journalPageRevision = journalCheckOptions.revision ?? journalPageSourceRevision;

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
    options?: { broadcast?: boolean; cmdId?: string; originUserId?: string },
  ): number {
    const before = this.peekDocument(collection, doc.id);
    if (collection === 'JournalEntry') {
      this.syncJournalCheckInvalidation(
        before as JournalEntryDocument | null,
        doc as unknown as JournalEntryDocument,
      );
    } else if (collection === 'ChatMessage') {
      this.syncChatCheckInvalidation(
        before as ChatMessageDocument | null,
        doc as unknown as ChatMessageDocument,
      );
    }
    this.putDocumentInternal(collection, doc, true);
    if (collection === 'Actor')
      this.consumePendingTransfersForActor(doc as unknown as ActorDocument);
    if (options?.broadcast === false) {
      return this.deltaLog.getSeq();
    }
    return this.recordAndQueueMutation(collection, doc.id, before, doc, options);
  }

  /**
   * Token changes made on the GM's own canvas (moves, hiding, rotation, elevation): one commit for the
   * whole batch, through the same path as a player's `token.move` (shallow copies, broadcast as embedded
   * patches, hidden tokens filtered per player) but without ACL checks, since the host is the GM.
   * Returns how many tokens actually changed.
   */
  patchTokensAsHost(
    sceneId: string,
    patches: ReadonlyArray<{ id: string; patch: Partial<TokenDocument> }>,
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
    if (tokens) this.commitDocument('Scene', { ...scene, tokens, updatedAt: Date.now() });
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
    if (collection === 'JournalEntry') this.hostedJournalChecks.invalidateEntry(id);
    else if (collection === 'ChatMessage') this.hostedJournalChecks.invalidateChatMessage(id);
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
    const encoded = encodeEphemeralMessage({ type: 'ping.map', userId: this.gmUserId, ...ping });
    for (const peer of this.peers.values()) {
      if (peer.authenticated && peer.user) peer.link.send('ephemeral', encoded);
    }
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
      scene && chosen.length > 0 && (scene.active || isGamemaster(user))
        ? filterTokensForUser(scene, chosen, user, this.buildHostFilterContext())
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

  /** Shows text over a token to every player who can see it. The caller leaves out what is for the GM only. */
  announceTokenTexts(texts: TokenTexts): void {
    const scene = this.peekDocument('Scene', texts.sceneId);
    const token = scene?.tokens.find((t) => t.id === texts.tokenId);
    if (!scene?.active || !token || texts.entries.length === 0) return;
    for (const session of this.peers.values()) {
      if (!session.authenticated || !session.user) continue;
      const user: AclUser = { id: session.user.id, role: session.user.role };
      const seen = filterTokensForUser(scene, [token], user, this.buildHostFilterContext());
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
    this.hostedJournalChecks.clear();
    this.pendingItemTransfers.clear();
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

  private rewriteJournalCheck(
    input: JournalCheckFilterInput,
    revisions: Map<string, { content: string; revision: string }>,
  ): LinkParams {
    const journal = this.peekDocument('JournalEntry', input.journalEntryId);
    const currentPage = journal?.pages.find((page) => page.id === input.pageId);
    if (
      !journal ||
      !currentPage ||
      currentPage.type !== 'text' ||
      currentPage.content !== (input.page.type === 'text' ? input.page.content : '')
    ) {
      // A stale copy is being diffed while the host already has a newer page: never issue a live
      // reference for content that is no longer shipped.
      return redactJournalCheckParams(input.params);
    }
    const cacheKey = `${input.journalEntryId}\u0000${input.pageId}`;
    let cached = revisions.get(cacheKey);
    if (!cached || cached.content !== currentPage.content) {
      cached = {
        content: currentPage.content,
        revision: this.journalPageRevision(currentPage.content),
      };
      revisions.set(cacheKey, cached);
    }
    const record = this.hostedJournalChecks.issue({
      userId: input.user.id,
      journalEntryId: input.journalEntryId,
      pageId: input.pageId,
      checkIndex: input.checkIndex,
      variantIndex: input.variantIndex,
      sourceRevision: cached.revision,
    });
    return serializeJournalCheckParams(input.params, record.referenceId, input.viewer);
  }

  /** Invalidates references whose page content disappeared or changed. Rights are checked on every resolve. */
  private syncJournalCheckInvalidation(
    before: JournalEntryDocument | null,
    after: JournalEntryDocument | null,
  ): void {
    if (!before) return;
    if (!after) {
      this.hostedJournalChecks.invalidateEntry(before.id);
      return;
    }
    const afterPages = new Map(after.pages.map((page) => [page.id, page]));
    for (const oldPage of before.pages) {
      const next = afterPages.get(oldPage.id);
      const removed = !next;
      const typeChanged = next !== undefined && next.type !== oldPage.type;
      const contentChanged =
        next !== undefined &&
        oldPage.type === 'text' &&
        next.type === 'text' &&
        oldPage.content !== next.content;
      if (removed || typeChanged || contentChanged) {
        this.hostedJournalChecks.invalidatePage(before.id, oldPage.id);
      }
    }
  }

  /** Only edited chat text fields invalidate their grants; unrelated message changes keep them. */
  private syncChatCheckInvalidation(
    before: ChatMessageDocument | null,
    after: ChatMessageDocument | null,
  ): void {
    if (!before) return;
    if (!after) {
      this.hostedJournalChecks.invalidateChatMessage(before.id);
      return;
    }
    const paths = new Set<string>(['content']);
    const rolls = Array.isArray(before.rolls) ? (before.rolls as unknown[]) : [];
    for (let rollIndex = 0; rollIndex < rolls.length; rollIndex += 1) {
      const roll = rolls[rollIndex];
      const notes =
        roll &&
        typeof roll === 'object' &&
        Array.isArray((roll as Record<string, unknown>)['notes'])
          ? ((roll as Record<string, unknown>)['notes'] as unknown[])
          : [];
      for (let noteIndex = 0; noteIndex < notes.length; noteIndex += 1) {
        paths.add(`rolls.${rollIndex}.notes.${noteIndex}.text`);
      }
    }
    for (const path of paths) {
      if (chatMessageFieldText(before, path) !== chatMessageFieldText(after, path)) {
        this.hostedJournalChecks.invalidateChatMessage(before.id, path);
      }
    }
  }

  /**
   * Resolves a journal-page check reference for this user: the registry, the current journal/page,
   * read permissions, block visibility and the page revision are all checked on the host.
   */
  resolveJournalCheckSource(user: AclUser, source: JournalCheckSource): HostedCheckResolution {
    if (source.kind !== 'journal-page') return { ok: false, reason: 'invalid' };
    const record = this.hostedJournalChecks.get(source.referenceId);
    if (!record) {
      return {
        ok: false,
        reason: this.hostedJournalChecks.isStale(source.referenceId, user.id)
          ? 'stale'
          : 'unavailable',
      };
    }
    if (record.userId !== user.id) return { ok: false, reason: 'forbidden' };
    if (
      record.kind !== 'journal-page' ||
      !referenceHasKind(source.referenceId, 'journal-page') ||
      record.journalEntryId !== source.journalEntryId ||
      record.pageId !== source.pageId
    ) {
      return { ok: false, reason: 'invalid' };
    }
    const journal = this.peekDocument('JournalEntry', record.journalEntryId);
    if (!journal) {
      this.hostedJournalChecks.invalidateEntry(record.journalEntryId);
      return { ok: false, reason: 'stale' };
    }
    const page = journal.pages.find((candidate) => candidate.id === record.pageId);
    if (!page || page.type !== 'text') {
      this.hostedJournalChecks.invalidatePage(record.journalEntryId, record.pageId!);
      return { ok: false, reason: 'stale' };
    }
    if (!canReadJournalPage(journal, page, user)) {
      return { ok: false, reason: 'forbidden' };
    }
    if (this.journalPageRevision(page.content) !== record.sourceRevision) {
      this.hostedJournalChecks.invalidatePage(record.journalEntryId, record.pageId!);
      return { ok: false, reason: 'stale' };
    }
    const viewer = {
      isGm: isGamemaster(user),
      viewerIsOwner:
        resolveOwnership(page.ownership, user, journal.ownership) >= OWNERSHIP_LEVELS.OWNER,
    };
    const check = visibleJournalChecks(page.content, viewer).find(
      (candidate) =>
        candidate.checkIndex === record.checkIndex &&
        candidate.variantIndex === record.variantIndex,
    );
    if (!check) return { ok: false, reason: 'forbidden' };
    return { ok: true, params: check.params };
  }

  private sourceOfRecord(
    record: HostedJournalCheck,
    referenceId: string,
  ): DocumentCheckSource | null {
    if (record.kind === 'journal-page') {
      return record.journalEntryId && record.pageId
        ? {
            kind: 'journal-page',
            journalEntryId: record.journalEntryId,
            pageId: record.pageId,
            referenceId,
          }
        : null;
    }
    if (record.kind === 'chat-message') {
      return record.messageId
        ? { kind: 'chat-message', messageId: record.messageId, referenceId }
        : null;
    }
    if (record.kind === 'actor') {
      return record.actorId ? { kind: 'actor', actorId: record.actorId, referenceId } : null;
    }
    if (record.kind === 'item') {
      return record.itemId ? { kind: 'item', itemId: record.itemId, referenceId } : null;
    }
    if (record.kind === 'embedded-item') {
      return record.actorId && record.itemId
        ? {
            kind: 'embedded-item',
            actorId: record.actorId,
            itemId: record.itemId,
            referenceId,
          }
        : null;
    }
    if (record.kind === 'token') {
      return record.sceneId && record.tokenId
        ? {
            kind: 'token',
            sceneId: record.sceneId,
            tokenId: record.tokenId,
            referenceId,
          }
        : null;
    }
    return record.sceneId && record.tokenId && record.itemId
      ? {
          kind: 'token-item',
          sceneId: record.sceneId,
          tokenId: record.tokenId,
          itemId: record.itemId,
          referenceId,
        }
      : null;
  }

  /** Resolves one client-visible host reference back to its current original parameters. */
  private resolveCheckReferenceForUser(user: AclUser, referenceId: string): LinkParams | null {
    const record = this.hostedJournalChecks.get(referenceId);
    if (!record || record.userId !== user.id) return null;
    const source = this.sourceOfRecord(record, referenceId);
    if (!source) return null;
    const resolved = this.resolveDocumentCheckSource(user, source);
    return resolved.ok ? resolved.params : null;
  }

  /** Restores original `@Check` parameters in incoming card/repost/chat text; never stores markers. */
  private restoreIncomingChatChecks(content: string, user: AclUser): string {
    if (!containsCheckReference(content)) return content;
    const restored = mapTextLinks(content, {
      check: (params) => {
        const referenceId = journalCheckReferenceId(params);
        if (!referenceId) return params;
        return this.resolveCheckReferenceForUser(user, referenceId);
      },
    });
    return stripHostCheckReferences(restored);
  }

  /** Removes client-only check references from an incoming card before it is stored. */
  private scrubIncomingCardValue(value: unknown, user: AclUser, depth = 0): void {
    if (depth > 12 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const entry of value) this.scrubIncomingCardValue(entry, user, depth + 1);
      return;
    }
    const record = value as Record<string, unknown>;
    if ('checkSource' in record) delete record['checkSource'];
    for (const [key, entry] of Object.entries(record)) {
      if (
        typeof entry === 'string' &&
        key !== 'params' &&
        entry.includes('@Check[') &&
        containsCheckReference(entry)
      ) {
        record[key] = this.restoreIncomingChatChecks(entry, user);
      }
    }
    if (
      record['params'] &&
      typeof record['params'] === 'object' &&
      !Array.isArray(record['params'])
    ) {
      const params = record['params'] as Record<string, string>;
      const referenceId = journalCheckReferenceId(params);
      if (referenceId) {
        const resolved = this.resolveCheckReferenceForUser(user, referenceId);
        if (resolved) {
          record['params'] = { ...resolved };
        } else {
          for (const key of [
            'dc',
            'shown',
            'adjustment',
            'against',
            'defense',
            'immutable',
            JOURNAL_CHECK_REF_PARAM,
          ]) {
            delete params[key];
          }
        }
      } else {
        delete params[JOURNAL_CHECK_REF_PARAM];
      }
    }
    for (const entry of Object.values(record)) {
      if (entry && typeof entry === 'object') this.scrubIncomingCardValue(entry, user, depth + 1);
    }
  }

  private postRepost(
    session: ConnectedPeerSession,
    cmdId: string,
    action: Extract<ClientCommandAction, { type: 'chat.send' }>,
    request: ChatRepostRequest,
    user: UserDocument,
    aclUser: AclUser,
  ): void {
    const built = this.buildRepostContent(aclUser, request);
    if (!built.ok) {
      this.rejectCmd(
        session,
        cmdId,
        built.reason === 'forbidden' ? 'FORBIDDEN' : 'VALIDATION_FAILED',
        built.reason === 'forbidden' ? 'REPOST_FORBIDDEN' : 'CHECK_UNAVAILABLE',
      );
      return;
    }
    const sourceMessage = request.origin.messageId
      ? this.peekDocument('ChatMessage', request.origin.messageId)
      : null;
    // The speaker and the mechanics source belong to the original message, not to the reposting
    // client: the author stays the reposting user, the roller is chosen when a check is clicked.
    const speaker = sourceMessage
      ? cloneDefault(sourceMessage.speaker)
      : this.speakerOf(user, aclUser, action.speaker);
    const inheritsPrivacy =
      sourceMessage !== null &&
      (sourceMessage.rollMode !== 'public' ||
        sourceMessage.blind ||
        sourceMessage.whisper.length > 0);
    let rollMode: ChatMessageDocument['rollMode'];
    let whisper: string[];
    let blind: boolean;
    if (inheritsPrivacy) {
      rollMode = sourceMessage!.rollMode;
      const existing = sourceMessage!.whisper.filter((id) => this.peekDocument('User', id));
      if (sourceMessage!.whisper.length > 0 && existing.length === 0) {
        this.rejectCmd(session, cmdId, 'FORBIDDEN', 'REPOST_NO_AUDIENCE');
        return;
      }
      whisper = existing;
      blind = sourceMessage!.blind || rollMode === 'blindroll';
    } else {
      rollMode = action.rollMode ?? 'public';
      const requestedWhisper = action.whisper ?? [];
      const existing = requestedWhisper.filter((id) => this.peekDocument('User', id));
      if (requestedWhisper.length > 0 && existing.length === 0) {
        this.rejectCmd(session, cmdId, 'FORBIDDEN', 'REPOST_NO_AUDIENCE');
        return;
      }
      whisper = existing;
      blind = rollMode === 'blindroll';
    }
    const delveFlags = (sourceMessage?.flags?.['delve'] ?? {}) as Record<string, unknown>;
    const sourceItem =
      sourceMessage &&
      delveFlags['item'] &&
      typeof delveFlags['item'] === 'object' &&
      !Array.isArray(delveFlags['item'])
        ? (delveFlags['item'] as ItemDocument)
        : undefined;
    const sourceItemId =
      typeof delveFlags['itemId'] === 'string' ? cleanSlug(delveFlags['itemId']) : '';
    const itemId = sourceMessage
      ? sourceItemId || undefined
      : cleanSlug(action.itemId) || undefined;
    const rank =
      typeof delveFlags['rank'] === 'number' && Number.isFinite(delveFlags['rank'])
        ? delveFlags['rank']
        : undefined;
    const msgDoc: ChatMessageDocument = createDocument('ChatMessage', {
      author: user.id,
      style: 'ic',
      content: built.content,
      flavor: '',
      rollMode,
      blind,
      whisper,
      speaker,
      flags: textOriginFlags({ itemId, rank }, sourceMessage ? sourceItem : undefined),
    });
    this.upsertDocument('ChatMessage', msgDoc, { cmdId, originUserId: user.id });
  }

  /** Whether this user owns the actor a message speaks for (or is the GM). */
  private sourceMessageOwnedBy(message: ChatMessageDocument, user: AclUser): boolean {
    if (isGamemaster(user)) return true;
    const actor = message.speaker.actor ? this.peekDocument('Actor', message.speaker.actor) : null;
    return !!actor && resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OWNER;
  }

  private originalCheckFieldForRecord(record: HostedJournalCheck): string | undefined {
    if (record.kind === 'journal-page') {
      const journal = record.journalEntryId
        ? this.peekDocument('JournalEntry', record.journalEntryId)
        : null;
      const page = journal?.pages.find((candidate) => candidate.id === record.pageId);
      return page?.type === 'text' ? page.content : undefined;
    }
    if (record.kind === 'chat-message') {
      const message = record.messageId ? this.peekDocument('ChatMessage', record.messageId) : null;
      return message && record.fieldPath
        ? chatMessageFieldText(message, record.fieldPath)
        : undefined;
    }
    if (!record.fieldPath) return undefined;
    return this.currentDocumentFieldText({
      kind: record.kind,
      ...(record.actorId ? { actorId: record.actorId } : {}),
      ...(record.itemId ? { itemId: record.itemId } : {}),
      ...(record.sceneId ? { sceneId: record.sceneId } : {}),
      ...(record.tokenId ? { tokenId: record.tokenId } : {}),
      ...(record.chain ? { chain: record.chain } : {}),
      fieldPath: record.fieldPath,
    } as DocumentCheckFilterInput);
  }

  private checkVisibleToEveryone(record: HostedJournalCheck, text: string | undefined): boolean {
    if (text === undefined) return false;
    return visibleJournalChecks(text, { isGm: false, viewerIsOwner: false }).some(
      (candidate) =>
        candidate.checkIndex === record.checkIndex &&
        candidate.variantIndex === record.variantIndex,
    );
  }

  private sameCheckParams(a: LinkParams, b: LinkParams): boolean {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    return aKeys.length === bKeys.length && aKeys.every((key) => a[key] === b[key]);
  }

  private originMatchesRecord(
    origin: ChatRepostRequest['origin'],
    record: HostedJournalCheck,
  ): boolean {
    if (record.kind === 'chat-message') {
      return !!origin.messageId && origin.messageId === record.messageId;
    }
    if (record.kind === 'journal-page') {
      return (
        !!origin.journalEntryId &&
        origin.journalEntryId === record.journalEntryId &&
        !!origin.pageId &&
        origin.pageId === record.pageId
      );
    }
    if (record.kind === 'actor') {
      return origin.actorId === record.actorId;
    }
    if (record.kind === 'item') {
      return !!origin.itemId && origin.itemId === record.itemId;
    }
    if (record.kind === 'embedded-item') {
      return origin.actorId === record.actorId && origin.itemId === record.itemId;
    }
    if (record.kind === 'token') {
      return origin.sceneId === record.sceneId && origin.tokenId === record.tokenId;
    }
    return (
      origin.sceneId === record.sceneId &&
      origin.tokenId === record.tokenId &&
      origin.itemId === record.itemId
    );
  }

  /** Who may repost a message: its author, the owner of its speaker or the GM. */
  private mayRepostMessage(message: ChatMessageDocument, user: AclUser): boolean {
    return (
      isGamemaster(user) || message.author === user.id || this.sourceMessageOwnedBy(message, user)
    );
  }

  /** Validates one reposted check against its current source and returns the original parameters. */
  private resolveRepostPost(
    user: AclUser,
    origin: ChatRepostRequest['origin'],
    post: ChatRepostRequest['posts'][number],
  ):
    | { readonly ok: true; readonly params: LinkParams; readonly label: string }
    | {
        readonly ok: false;
        readonly reason: 'unavailable' | 'forbidden' | 'invalid';
      } {
    const match = /^\s*@Check\[((?:[^[\]]|\[[^\]]*\])+)\](?:\{([^}]*)\})?\s*$/.exec(post.text);
    if (!match) return { ok: false, reason: 'invalid' };
    const params = parseLinkParams(match[1] ?? '');
    const label = (match[2] ?? '').trim();
    const referenceId = journalCheckReferenceId(params);
    if (referenceId) {
      const record = this.hostedJournalChecks.get(referenceId);
      if (!record || record.userId !== user.id) return { ok: false, reason: 'unavailable' };
      if (!this.originMatchesRecord(origin, record)) return { ok: false, reason: 'invalid' };
      if (record.kind === 'chat-message') {
        const message = record.messageId
          ? this.peekDocument('ChatMessage', record.messageId)
          : null;
        if (!message) return { ok: false, reason: 'unavailable' };
        if (!this.mayRepostMessage(message, user)) return { ok: false, reason: 'forbidden' };
      }
      const source = this.sourceOfRecord(record, referenceId);
      if (!source) return { ok: false, reason: 'invalid' };
      const resolved = this.resolveDocumentCheckSource(user, source);
      if (!resolved.ok) {
        return {
          ok: false,
          reason:
            resolved.reason === 'forbidden' || resolved.reason === 'invalid'
              ? resolved.reason
              : 'unavailable',
        };
      }
      // A check in a closed HTML block is never shared with a wider audience.
      if (!this.checkVisibleToEveryone(record, this.originalCheckFieldForRecord(record))) {
        return { ok: false, reason: 'forbidden' };
      }
      return { ok: true, params: resolved.params, label };
    }
    // Original parameters without a guest reference (GM view, legacy public checks).
    if (origin.messageId) {
      const message = this.peekDocument('ChatMessage', origin.messageId);
      if (!message) return { ok: false, reason: 'unavailable' };
      if (!this.mayRepostMessage(message, user)) return { ok: false, reason: 'forbidden' };
      const filtered = filterDocumentForUser('ChatMessage', message, user, this.aclOnlyContext());
      if (!filtered || filtered.blindRedacted) return { ok: false, reason: 'forbidden' };
      const owner = this.sourceMessageOwnedBy(message, user);
      const viewer: VisibilityViewer = isGamemaster(user)
        ? { isGm: true, viewerIsOwner: true }
        : { isGm: false, viewerIsOwner: owner };
      const fields: string[] = ['content'];
      const rolls = Array.isArray(message.rolls) ? (message.rolls as unknown[]) : [];
      for (let rollIndex = 0; rollIndex < rolls.length; rollIndex += 1) {
        const roll = rolls[rollIndex] as Record<string, unknown> | undefined;
        const notes = Array.isArray(roll?.['notes']) ? (roll!['notes'] as unknown[]) : [];
        for (let noteIndex = 0; noteIndex < notes.length; noteIndex += 1) {
          fields.push(`rolls.${rollIndex}.notes.${noteIndex}.text`);
        }
      }
      for (const fieldPath of fields) {
        const text = chatMessageFieldText(message, fieldPath);
        if (text === undefined) continue;
        const visible = visibleJournalChecks(text, viewer);
        const found = visible.find((candidate) => this.sameCheckParams(candidate.params, params));
        if (!found) continue;
        const publicVisible = visibleJournalChecks(text, {
          isGm: false,
          viewerIsOwner: false,
        }).some(
          (candidate) =>
            candidate.checkIndex === found.checkIndex &&
            candidate.variantIndex === found.variantIndex,
        );
        if (!publicVisible) return { ok: false, reason: 'forbidden' };
        return { ok: true, params: found.params, label };
      }
      return { ok: false, reason: 'forbidden' };
    }
    if (origin.journalEntryId || origin.pageId) {
      if (!origin.journalEntryId || !origin.pageId) return { ok: false, reason: 'invalid' };
      const journal = this.peekDocument('JournalEntry', origin.journalEntryId);
      const page = journal?.pages.find((candidate) => candidate.id === origin.pageId);
      if (!journal || !page || page.type !== 'text') {
        return { ok: false, reason: 'unavailable' };
      }
      if (!canReadJournalPage(journal, page, user)) return { ok: false, reason: 'forbidden' };
      const visible = visibleJournalChecks(
        page.content,
        isGamemaster(user)
          ? { isGm: true, viewerIsOwner: true }
          : {
              isGm: false,
              viewerIsOwner:
                resolveOwnership(page.ownership, user, journal.ownership) >= OWNERSHIP_LEVELS.OWNER,
            },
      );
      const found = visible.find((candidate) => this.sameCheckParams(candidate.params, params));
      if (!found) return { ok: false, reason: 'forbidden' };
      const publicVisible = visibleJournalChecks(page.content, {
        isGm: false,
        viewerIsOwner: false,
      }).some(
        (candidate) =>
          candidate.checkIndex === found.checkIndex &&
          candidate.variantIndex === found.variantIndex,
      );
      if (!publicVisible) return { ok: false, reason: 'forbidden' };
      return { ok: true, params: found.params, label };
    }
    // Document rich text without a guest reference: the GM may repost from a current source.
    const actorId = origin.actorId;
    const itemId = origin.itemId;
    const sceneId = origin.sceneId;
    const tokenId = origin.tokenId;
    if (actorId) {
      const actor = this.peekDocument('Actor', actorId);
      if (!actor) return { ok: false, reason: 'unavailable' };
      if (
        !isGamemaster(user) &&
        resolveOwnership(actor.ownership, user) < OWNERSHIP_LEVELS.OBSERVER
      ) {
        return { ok: false, reason: 'forbidden' };
      }
      if (itemId) {
        let found = false;
        walkItemChains(actor.items, (entry) => {
          if (entry.id === itemId || entry.id.startsWith(`${itemId}-spell`)) found = true;
        });
        if (!found) return { ok: false, reason: 'unavailable' };
      }
    } else if (itemId) {
      const item = this.peekDocument('Item', itemId);
      if (!item) return { ok: false, reason: 'unavailable' };
      if (
        !isGamemaster(user) &&
        resolveOwnership(item.ownership, user) < OWNERSHIP_LEVELS.OBSERVER
      ) {
        return { ok: false, reason: 'forbidden' };
      }
    } else if (sceneId || tokenId) {
      const scene = sceneId ? this.peekDocument('Scene', sceneId) : null;
      const token = scene?.tokens.find((candidate) => candidate.id === tokenId);
      if (!scene || !token) return { ok: false, reason: 'unavailable' };
    } else {
      return { ok: false, reason: 'invalid' };
    }
    if (!isGamemaster(user)) return { ok: false, reason: 'forbidden' };
    return { ok: true, params, label };
  }

  private buildRepostContent(
    user: AclUser,
    request: ChatRepostRequest,
  ):
    | { readonly ok: true; readonly content: string }
    | { readonly ok: false; readonly reason: 'unavailable' | 'forbidden' | 'invalid' } {
    const escapeHtml = (value: string): string =>
      value.replace(
        /[&<>"]/g,
        (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!,
      );
    const links: string[] = [];
    for (const post of request.posts) {
      const resolved = this.resolveRepostPost(user, request.origin, post);
      if (!resolved.ok) return resolved;
      const label = resolved.label || post.name;
      const check = `@Check[${formatLinkParams(resolved.params)}]${label ? `{${label}}` : ''}`;
      links.push(
        post.name
          ? `<span${post.hidden ? ' data-secret="gm"' : ''}>${escapeHtml(post.name)}</span> ${check}`
          : check,
      );
    }
    const content = `<p>${links.length > 1 ? checkGroup(links) : links.join('')}</p>`;
    return { ok: true, content };
  }

  private currentDocumentFieldText(input: DocumentCheckFilterInput): string | undefined {
    if (input.kind === 'chat-message') {
      const message = input.messageId ? this.peekDocument('ChatMessage', input.messageId) : null;
      return message ? chatMessageFieldText(message, input.fieldPath) : undefined;
    }
    if (input.kind === 'actor') {
      const actor = input.actorId ? this.peekDocument('Actor', input.actorId) : null;
      return actor ? textAtPath(actor, input.fieldPath) : undefined;
    }
    if (input.kind === 'item') {
      const chain =
        input.chain && input.chain.length > 0
          ? input.chain
          : input.itemId
            ? ([{ rel: 'item', id: input.itemId, nth: 0 }] satisfies ItemChainStep[])
            : [];
      const rootId = chain[0]?.id;
      const root = rootId ? this.peekDocument('Item', rootId) : null;
      if (!root) return undefined;
      const item = resolveItemChain([root], chain);
      return item ? textAtPath(item, input.fieldPath) : undefined;
    }
    if (input.kind === 'embedded-item') {
      const actor = input.actorId ? this.peekDocument('Actor', input.actorId) : null;
      if (!actor || !input.chain) return undefined;
      const item = resolveItemChain(actor.items, input.chain);
      return item ? textAtPath(item, input.fieldPath) : undefined;
    }
    const scene = input.sceneId ? this.peekDocument('Scene', input.sceneId) : null;
    const token = scene?.tokens.find((entry) => entry.id === input.tokenId);
    if (!token) return undefined;
    const base = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
    if (!base) return undefined;
    if (input.kind === 'token') return tokenActorFieldText(token, base, input.fieldPath);
    if (!input.chain) return undefined;
    const item = resolveItemChain(effectiveTokenItems(token, base), input.chain);
    return item ? textAtPath(item, input.fieldPath) : undefined;
  }

  private documentFieldRevision(content: string): string {
    let revision = this.documentRevisions.get(content);
    if (revision !== undefined) {
      this.documentRevisions.delete(content);
      this.documentRevisions.set(content, revision);
      return revision;
    }
    revision = this.journalPageRevision(content);
    this.documentRevisions.set(content, revision);
    if (this.documentRevisions.size > 4096) {
      const oldest = this.documentRevisions.keys().next().value;
      if (oldest !== undefined) this.documentRevisions.delete(oldest);
    }
    return revision;
  }

  private rewriteDocumentCheck(
    input: DocumentCheckFilterInput,
    currentFields: Map<string, string | null>,
    grantTokens: Map<string, string>,
  ): LinkParams {
    const chainKey =
      input.chain && input.chain.length > 0
        ? input.chain.map((step) => `${step.rel}:${step.id ?? ''}:${step.nth ?? ''}`).join('>')
        : '';
    const cacheKey = [
      'doc',
      input.kind,
      input.actorId ?? '',
      input.itemId ?? '',
      input.sceneId ?? '',
      input.tokenId ?? '',
      input.messageId ?? '',
      input.fieldPath,
      chainKey,
    ].join('\u0000');
    let current: string | null;
    if (currentFields.has(cacheKey)) {
      current = currentFields.get(cacheKey) ?? null;
    } else {
      current = this.currentDocumentFieldText(input) ?? null;
      currentFields.set(cacheKey, current);
    }
    if (current === null || current !== input.fieldText) {
      return redactJournalCheckParams(input.params);
    }
    const revision = this.documentFieldRevision(input.fieldText);
    const grantKey = `${cacheKey}\u0000${input.user.id}\u0000${revision}`;
    let token = grantTokens.get(grantKey);
    if (token !== undefined && !this.hostedJournalChecks.hasActiveToken(token)) {
      token = undefined;
    }
    if (token === undefined) {
      const record = this.hostedJournalChecks.issueDocument({
        userId: input.user.id,
        kind: input.kind,
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.itemId ? { itemId: input.itemId } : {}),
        ...(input.sceneId ? { sceneId: input.sceneId } : {}),
        ...(input.tokenId ? { tokenId: input.tokenId } : {}),
        ...(input.messageId ? { messageId: input.messageId } : {}),
        ...(input.chain ? { chain: input.chain } : {}),
        fieldPath: input.fieldPath,
        checkIndex: input.checkIndex,
        variantIndex: input.variantIndex,
        sourceRevision: revision,
      });
      token = record.referenceId.replace(/\.\d+\.\d+$/, '');
      grantTokens.set(grantKey, token);
    }
    const referenceId = `${token}.${input.checkIndex}.${input.variantIndex}`;
    return serializeJournalCheckParams(input.params, referenceId, input.viewer);
  }

  /** Context for an internal ACL check: no new references are issued by these filters. */
  private aclOnlyContext(): HostFilterContext {
    const ctx = this.buildHostFilterContext();
    return { ...ctx, journalCheck: undefined, documentCheck: undefined };
  }

  private invalidateAndStale(referenceId: string): {
    readonly ok: false;
    readonly reason: 'stale';
  } {
    this.hostedJournalChecks.invalidateReference(referenceId);
    return { ok: false, reason: 'stale' };
  }

  /**
   * Resolves any document check reference for this user: the per-session grant, the exact source
   * identity, current ACL, the supported text field, its revision and the visible `@Check` block
   * are all checked against the host's own documents.
   */
  resolveDocumentCheckSource(user: AclUser, source: DocumentCheckSource): HostedCheckResolution {
    if (source.kind === 'journal-page') return this.resolveJournalCheckSource(user, source);
    const record = this.hostedJournalChecks.get(source.referenceId);
    if (!record) {
      return {
        ok: false,
        reason: this.hostedJournalChecks.isStale(source.referenceId, user.id)
          ? 'stale'
          : 'unavailable',
      };
    }
    if (record.userId !== user.id) return { ok: false, reason: 'forbidden' };
    if (record.kind !== source.kind || !referenceHasKind(source.referenceId, source.kind)) {
      return { ok: false, reason: 'invalid' };
    }
    const resolved = this.resolveDocumentGrant(user, source, record);
    if (!resolved.ok) return resolved;
    const { fieldText, viewer } = resolved;
    if (this.journalPageRevision(fieldText) !== record.sourceRevision) {
      return this.invalidateAndStale(source.referenceId);
    }
    const check = visibleJournalChecks(fieldText, viewer).find(
      (candidate) =>
        candidate.checkIndex === record.checkIndex &&
        candidate.variantIndex === record.variantIndex,
    );
    if (!check) return { ok: false, reason: 'forbidden' };
    return { ok: true, params: check.params };
  }

  private resolveDocumentGrant(
    user: AclUser,
    source: Exclude<DocumentCheckSource, { kind: 'journal-page' }>,
    record: HostedJournalCheck,
  ):
    | { readonly ok: true; readonly fieldText: string; readonly viewer: VisibilityViewer }
    | { readonly ok: false; readonly reason: 'unavailable' | 'forbidden' | 'stale' | 'invalid' } {
    const aclCtx = this.aclOnlyContext();
    const gm = isGamemaster(user);
    const invalid = { ok: false, reason: 'invalid' } as const;
    const forbidden = { ok: false, reason: 'forbidden' } as const;

    if (source.kind === 'chat-message') {
      if (!record.messageId || source.messageId !== record.messageId) return invalid;
      const message = this.peekDocument('ChatMessage', record.messageId);
      if (!message) {
        this.hostedJournalChecks.invalidateChatMessage(record.messageId);
        return { ok: false, reason: 'stale' };
      }
      const fieldPath = record.fieldPath;
      if (!fieldPath) return invalid;
      const originalText = chatMessageFieldText(message, fieldPath);
      if (originalText === undefined) {
        this.hostedJournalChecks.invalidateChatMessage(record.messageId, fieldPath);
        return { ok: false, reason: 'stale' };
      }
      const filtered = filterDocumentForUser('ChatMessage', message, user, aclCtx);
      if (!filtered || filtered.blindRedacted) return forbidden;
      const filteredText = chatMessageFieldText(filtered, fieldPath);
      if (filteredText === undefined) return forbidden;
      const noteMatch = /^rolls\.(\d+)\.notes\.(\d+)\.text$/.exec(fieldPath);
      if (noteMatch) {
        const rolls = Array.isArray(message.rolls) ? (message.rolls as unknown[]) : [];
        const roll = rolls[Number(noteMatch[1])] as Record<string, unknown> | undefined;
        const notes = Array.isArray(roll?.['notes']) ? (roll!['notes'] as unknown[]) : [];
        const note = notes[Number(noteMatch[2])] as Record<string, unknown> | undefined;
        const visibility = note?.['visibility'];
        const owner =
          gm ||
          (message.speaker.actor
            ? resolveOwnership(
                this.peekDocument('Actor', message.speaker.actor)?.ownership,
                user,
              ) >= OWNERSHIP_LEVELS.OWNER
            : false);
        if (visibility === 'owner' ? !owner : visibility !== undefined) return forbidden;
      } else if (fieldPath === 'content' && !filteredText.includes('@Check[')) {
        return forbidden;
      }
      const owner =
        gm ||
        (message.speaker.actor
          ? resolveOwnership(this.peekDocument('Actor', message.speaker.actor)?.ownership, user) >=
            OWNERSHIP_LEVELS.OWNER
          : false);
      const viewer: VisibilityViewer = gm
        ? { isGm: true, viewerIsOwner: true }
        : { isGm: false, viewerIsOwner: owner };
      if (
        !visibleJournalChecks(originalText, viewer).some(
          (candidate) =>
            candidate.checkIndex === record.checkIndex &&
            candidate.variantIndex === record.variantIndex,
        )
      ) {
        return forbidden;
      }
      return { ok: true, fieldText: originalText, viewer };
    }

    const checkItem = (
      rawItems: readonly ItemDocument[],
      fieldPath: string | undefined,
      itemIdFromSource: string,
    ): { ok: true; text: string } | { ok: false; reason: 'forbidden' | 'stale' | 'invalid' } => {
      if (!record.chain || record.chain.length === 0 || !fieldPath) return invalid;
      const item = resolveItemChain(rawItems, record.chain);
      if (!item) return { ok: false, reason: 'stale' };
      if (item.id !== record.itemId) return { ok: false, reason: 'stale' };
      if (itemIdFromSource !== record.itemId && !variantAliasOf(itemIdFromSource, item)) {
        return invalid;
      }
      const text = textAtPath(item, fieldPath);
      if (text === undefined) return { ok: false, reason: 'stale' };
      return { ok: true, text };
    };

    if (source.kind === 'actor') {
      if (source.actorId !== record.actorId) return invalid;
      const actor = this.peekDocument('Actor', record.actorId!);
      if (!actor) return this.invalidateAndStale(source.referenceId);
      const level = resolveOwnership(actor.ownership, user);
      if (!gm && level < OWNERSHIP_LEVELS.LIMITED) return forbidden;
      const viewer: VisibilityViewer = gm
        ? { isGm: true, viewerIsOwner: true }
        : { isGm: false, viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER };
      const filtered = filterDocumentForUser('Actor', actor, user, aclCtx);
      if (!filtered) return forbidden;
      if (!record.fieldPath || textAtPath(filtered, record.fieldPath) === undefined)
        return forbidden;
      const text = textAtPath(actor, record.fieldPath);
      if (text === undefined) return this.invalidateAndStale(source.referenceId);
      return { ok: true, fieldText: text, viewer };
    }

    if (source.kind === 'item') {
      if (!record.chain || record.chain.length === 0) return invalid;
      const rootId = record.chain[0]?.id;
      const root = rootId ? this.peekDocument('Item', rootId) : null;
      if (!root) return this.invalidateAndStale(source.referenceId);
      const checked = checkItem([root], record.fieldPath, source.itemId);
      if (!checked.ok) {
        return checked.reason === 'stale' ? this.invalidateAndStale(source.referenceId) : checked;
      }
      const level = resolveOwnership(root.ownership, user);
      if (!gm && level < OWNERSHIP_LEVELS.LIMITED) return forbidden;
      const viewer: VisibilityViewer = gm
        ? { isGm: true, viewerIsOwner: true }
        : { isGm: false, viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER };
      const filtered = filterDocumentForUser('Item', root, user, aclCtx);
      if (!filtered) return forbidden;
      const filteredLeaf = resolveItemChain([filtered], record.chain);
      if (
        !filteredLeaf ||
        !record.fieldPath ||
        textAtPath(filteredLeaf, record.fieldPath) === undefined
      ) {
        return forbidden;
      }
      return { ok: true, fieldText: checked.text, viewer };
    }

    if (source.kind === 'embedded-item') {
      if (source.actorId !== record.actorId) return invalid;
      const actor = this.peekDocument('Actor', record.actorId!);
      if (!actor) return this.invalidateAndStale(source.referenceId);
      const checked = checkItem(actor.items, record.fieldPath, source.itemId);
      if (!checked.ok) {
        return checked.reason === 'stale' ? this.invalidateAndStale(source.referenceId) : checked;
      }
      const level = resolveOwnership(actor.ownership, user);
      if (!gm && level < OWNERSHIP_LEVELS.LIMITED) return forbidden;
      const viewer: VisibilityViewer = gm
        ? { isGm: true, viewerIsOwner: true }
        : { isGm: false, viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER };
      const filtered = filterDocumentForUser('Actor', actor, user, aclCtx);
      if (!filtered) return forbidden;
      if (!record.chain || record.chain.length === 0 || !record.fieldPath) return invalid;
      const filteredItem = resolveItemChain(filtered.items, record.chain);
      if (!filteredItem || textAtPath(filteredItem, record.fieldPath) === undefined)
        return forbidden;
      return { ok: true, fieldText: checked.text, viewer };
    }

    if (source.kind === 'token') {
      if (source.sceneId !== record.sceneId || source.tokenId !== record.tokenId) return invalid;
      const scene = this.peekDocument('Scene', record.sceneId!);
      const token = scene?.tokens.find((entry) => entry.id === record.tokenId);
      if (!scene || !token) return this.invalidateAndStale(source.referenceId);
      if (token.actorLink) return this.invalidateAndStale(source.referenceId);
      const base = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
      const effective = rawTokenActor(token, base);
      if (!effective) return this.invalidateAndStale(source.referenceId);
      const level = base ? resolveOwnership(base.ownership, user) : OWNERSHIP_LEVELS.NONE;
      const viewer: VisibilityViewer = gm
        ? { isGm: true, viewerIsOwner: true }
        : { isGm: false, viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER };
      const filtered = filterTokensForUser(scene, [token], user, aclCtx);
      const filteredToken = filtered?.[0];
      if (!filteredToken) return forbidden;
      const filteredField = textAtPath(
        { system: (filteredToken.delta as Record<string, unknown>)['system'] ?? {} },
        record.fieldPath ?? '',
      );
      if (!record.fieldPath || filteredField === undefined) return forbidden;
      const text = textAtPath(effective, record.fieldPath);
      if (text === undefined) return this.invalidateAndStale(source.referenceId);
      return { ok: true, fieldText: text, viewer };
    }

    if (source.kind === 'token-item') {
      if (source.sceneId !== record.sceneId || source.tokenId !== record.tokenId) return invalid;
      const scene = this.peekDocument('Scene', record.sceneId!);
      const token = scene?.tokens.find((entry) => entry.id === record.tokenId);
      if (!scene || !token) return this.invalidateAndStale(source.referenceId);
      const base = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
      const effective = rawTokenActor(token, base);
      if (!effective) return this.invalidateAndStale(source.referenceId);
      const checked = checkItem(effective.items, record.fieldPath, source.itemId);
      if (!checked.ok) {
        return checked.reason === 'stale' ? this.invalidateAndStale(source.referenceId) : checked;
      }
      const level = base ? resolveOwnership(base.ownership, user) : OWNERSHIP_LEVELS.NONE;
      const viewer: VisibilityViewer = gm
        ? { isGm: true, viewerIsOwner: true }
        : { isGm: false, viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER };
      const filtered = filterTokensForUser(scene, [token], user, aclCtx);
      const filteredToken = filtered?.[0];
      if (!filteredToken) return forbidden;
      if (!record.chain || !record.fieldPath) return invalid;
      const filteredItems = Array.isArray((filteredToken.delta as Record<string, unknown>)['items'])
        ? ((filteredToken.delta as Record<string, unknown>)['items'] as ItemDocument[])
        : [];
      const filteredRemains = filteredToken.flags?.['core']?.['remains'] as
        { items?: ItemDocument[] } | undefined;
      const filteredItem =
        resolveItemChain(filteredItems, record.chain) ??
        resolveItemChain(filteredRemains?.items ?? [], record.chain);
      if (!filteredItem || textAtPath(filteredItem, record.fieldPath) === undefined)
        return forbidden;
      return { ok: true, fieldText: checked.text, viewer };
    }

    return invalid;
  }

  private actorHasItemId(actor: ActorDocument, itemId: string): boolean {
    if (!itemId) return false;
    let found = false;
    walkItemChains(actor.items, (item) => {
      if (found) return;
      if (item.id === itemId || variantAliasOf(itemId, item)) found = true;
    });
    return found;
  }

  private ownershipViewer(
    ownership: ActorDocument['ownership'] | ItemDocument['ownership'] | undefined,
    user: AclUser,
  ): VisibilityViewer {
    const level = ownership ? resolveOwnership(ownership, user) : OWNERSHIP_LEVELS.NONE;
    return { isGm: false, viewerIsOwner: level >= OWNERSHIP_LEVELS.OWNER };
  }

  /** Keeps GM-only flags of an existing document/item on a player's saved copy. */
  private preserveGmFlags(existingFlags: unknown, incomingFlags: unknown): void {
    const existing = isPlainRecord(existingFlags) ? existingFlags : null;
    const incoming = isPlainRecord(incomingFlags) ? incomingFlags : null;
    if (!existing || !incoming) return;
    for (const [ns, data] of Object.entries(existing)) {
      if (isGmFlagKey(ns)) {
        incoming[ns] = structuredClone(data);
        continue;
      }
      if (!isPlainRecord(data)) continue;
      const target = isPlainRecord(incoming[ns]) ? (incoming[ns] as Record<string, unknown>) : {};
      for (const [key, value] of Object.entries(data)) {
        if (isGmFlagKey(key)) target[key] = structuredClone(value);
      }
      if (Object.keys(target).length > 0) incoming[ns] = target;
    }
  }

  /** Restores hidden strings of a player-saved object from the host original and cleans markers. */
  private sanitizeExistingFields(
    existingRoot: unknown,
    incomingRoot: unknown,
    fieldPaths: readonly string[],
    viewer: VisibilityViewer,
    locked: string[],
    user: AclUser,
    kind: Exclude<DocumentCheckSource['kind'], 'journal-page'>,
    targetActorId?: string,
  ): void {
    if (!incomingRoot || typeof incomingRoot !== 'object' || Array.isArray(incomingRoot)) return;
    const boundActorId =
      kind === 'actor' && isPlainRecord(existingRoot) && typeof existingRoot['id'] === 'string'
        ? existingRoot['id']
        : undefined;
    for (const path of fieldPaths) {
      const original = textAtPath(existingRoot, path);
      if (original === undefined) {
        // A field the host does not have yet must never store a host-only check reference.
        const added = textAtPath(incomingRoot, path);
        if (typeof added === 'string' && containsCheckReference(added)) {
          writeTextAtPath(
            incomingRoot,
            path,
            this.restoreNewRichText(added, path, user, viewer, kind, {
              ...(boundActorId ? { boundActorId } : {}),
              ...(targetActorId ? { targetActorId } : {}),
              locked,
            }),
          );
        }
        continue;
      }
      const incoming = textAtPath(incomingRoot, path);
      if (typeof incoming !== 'string') {
        writeTextAtPath(incomingRoot, path, original);
        continue;
      }
      // Byte-identical text is already the host original: nothing to restore or report.
      if (incoming === original) continue;
      if (textNeedsProtectionForViewer(original, viewer)) {
        // A protected field is never taken from a player save: restore the host original once.
        const normalFilteredCopy = sameTextOutsideChecks(original, incoming, viewer);
        writeTextAtPath(incomingRoot, path, original);
        if (!normalFilteredCopy) locked.push(path);
        continue;
      }
      const result = sanitizeTextOnPlayerSave(original, incoming, viewer);
      if (result.text !== incoming) writeTextAtPath(incomingRoot, path, result.text);
      if (result.protected) {
        const normalFilteredCopy = sameTextOutsideChecks(original, incoming, viewer);
        if (!normalFilteredCopy) locked.push(path);
      }
    }
  }

  /** Plain system strings that contained hidden HTML stay byte-for-byte what the host stored. */
  private preserveHiddenStrings(
    existing: unknown,
    incoming: unknown,
    viewer: VisibilityViewer,
    skipKeys: ReadonlySet<string> = new Set(),
  ): void {
    if (!isPlainRecord(existing) || !isPlainRecord(incoming)) return;
    for (const [key, oldValue] of Object.entries(existing)) {
      if (skipKeys.has(key)) continue;
      const newValue = incoming[key];
      if (Object.is(oldValue, newValue)) continue;
      if (typeof oldValue === 'string' && typeof newValue === 'string') {
        if (stripSecretHtml(oldValue, viewer) !== oldValue) incoming[key] = oldValue;
        continue;
      }
      if (isPlainRecord(oldValue) && isPlainRecord(newValue)) {
        this.preserveHiddenStrings(oldValue, newValue, viewer, skipKeys);
      }
    }
  }

  /**
   * Current host text of a grant's source field, only while the user may still read that source.
   * Never falls back to a historical copy: a stale revision or a revoked permission cannot be
   * returned here.
   */
  private readableSourceFieldText(record: HostedJournalCheck, user: AclUser): string | undefined {
    if (record.kind === 'journal-page' || record.kind === 'chat-message' || !record.fieldPath) {
      return undefined;
    }
    const gm = isGamemaster(user);
    const readable = (
      ownership: ActorDocument['ownership'] | ItemDocument['ownership'] | undefined,
    ) => gm || resolveOwnership(ownership, user) >= OWNERSHIP_LEVELS.OWNER;
    if (record.kind === 'actor') {
      const actor = record.actorId ? this.peekDocument('Actor', record.actorId) : null;
      if (!actor || !readable(actor.ownership)) return undefined;
      return textAtPath(actor, record.fieldPath);
    }
    if (record.kind === 'item') {
      const rootId = record.chain?.[0]?.id;
      const root = rootId ? this.peekDocument('Item', rootId) : null;
      if (!root || !readable(root.ownership)) return undefined;
      const item = record.chain ? resolveItemChain([root], record.chain) : null;
      if (!item || item.id !== record.itemId) return undefined;
      return textAtPath(item, record.fieldPath);
    }
    if (record.kind === 'embedded-item') {
      const actor = record.actorId ? this.peekDocument('Actor', record.actorId) : null;
      if (!actor || !readable(actor.ownership)) return undefined;
      const item = record.chain ? resolveItemChain(actor.items, record.chain) : null;
      if (!item || item.id !== record.itemId) return undefined;
      return textAtPath(item, record.fieldPath);
    }
    const scene = record.sceneId ? this.peekDocument('Scene', record.sceneId) : null;
    const token = scene?.tokens.find((entry) => entry.id === record.tokenId);
    if (!scene || !token || (!gm && token.hidden)) return undefined;
    const base = token.actorId ? this.peekDocument('Actor', token.actorId) : null;
    if (!base || (!gm && resolveOwnership(base.ownership, user) < OWNERSHIP_LEVELS.OWNER)) {
      return undefined;
    }
    if (record.kind === 'token') return tokenActorFieldText(token, base, record.fieldPath);
    const item = record.chain
      ? resolveItemChain(effectiveTokenItems(token, base), record.chain)
      : null;
    if (!item || item.id !== record.itemId) return undefined;
    return textAtPath(item, record.fieldPath);
  }

  private pendingTransferKey(userId: string, fromActorId: string, itemId: string): string {
    return `${userId}\u0000${fromActorId}\u0000${itemId}`;
  }

  private prunePendingTransfers(now = Date.now()): void {
    for (const [key, pending] of this.pendingItemTransfers) {
      if (pending.expiresAt <= now) this.pendingItemTransfers.delete(key);
    }
  }

  private getPendingTransfer(
    userId: string,
    fromActorId: string,
    itemId: string,
    toActorId: string,
  ) {
    this.prunePendingTransfers();
    const pending = this.pendingItemTransfers.get(
      this.pendingTransferKey(userId, fromActorId, itemId),
    );
    if (
      !pending ||
      pending.userId !== userId ||
      pending.fromActorId !== fromActorId ||
      pending.toActorId !== toActorId ||
      pending.itemId !== itemId
    ) {
      return null;
    }
    return pending;
  }

  private partyActorId(party: TradeParty): string | null {
    if (party.actorId && this.peekDocument('Actor', party.actorId)) return party.actorId;
    if (!party.tokenId) return null;
    for (const scene of this.collections.get('Scene')?.values() ?? []) {
      const token = (scene as unknown as SceneDocument).tokens.find(
        (entry) => entry.id === party.tokenId,
      );
      if (token?.actorId && this.peekDocument('Actor', token.actorId)) return token.actorId;
    }
    return null;
  }

  /**
   * The host confirms an `item.transfer` operation before it runs. Only such a confirmed operation
   * authorizes restoring original text of a removed item in the specific receiving actor.
   */
  private rememberAuthorizedTransfer(user: UserDocument, transfer: ItemTransfer): string | null {
    const fromActorId = this.partyActorId(transfer.from);
    const toActorId = this.partyActorId(transfer.to);
    if (!fromActorId || !toActorId || fromActorId === toActorId) return null;
    const source = this.peekDocument('Actor', fromActorId);
    const item = source?.items.find((entry) => entry.id === transfer.itemId);
    if (!item) return null;
    this.prunePendingTransfers();
    const key = this.pendingTransferKey(user.id, fromActorId, item.id);
    this.pendingItemTransfers.delete(key);
    this.pendingItemTransfers.set(key, {
      userId: user.id,
      fromActorId,
      toActorId,
      itemId: item.id,
      item: structuredClone(item),
      expiresAt: Date.now() + HostStateEngine.PENDING_TRANSFER_TTL_MS,
    });
    while (this.pendingItemTransfers.size > 128) {
      const oldest = this.pendingItemTransfers.keys().next().value;
      if (oldest === undefined) break;
      this.pendingItemTransfers.delete(oldest);
    }
    return key;
  }

  /** An authorized moved item reached its target: nothing more needs to be kept on the host. */
  private consumePendingTransfersForActor(actor: ActorDocument): void {
    this.prunePendingTransfers();
    const ids = new Set(actor.items.map((entry) => entry.id));
    for (const [key, pending] of [...this.pendingItemTransfers]) {
      if (pending.toActorId === actor.id && ids.has(pending.itemId)) {
        this.pendingItemTransfers.delete(key);
      }
    }
  }

  private restoreNewRichText(
    text: string,
    fieldPath: string,
    user: AclUser,
    viewer: VisibilityViewer,
    expectedKind: Exclude<DocumentCheckSource['kind'], 'journal-page'>,
    options: {
      readonly boundActorId?: string;
      readonly targetActorId?: string;
      readonly locked?: string[];
      readonly pendingUsed?: Set<string>;
    } = {},
  ): string {
    if (!containsCheckReference(text)) return text;
    for (const referenceId of checkReferenceIdsInText(text)) {
      const record = this.hostedJournalChecks.get(referenceId);
      if (
        !record ||
        record.userId !== user.id ||
        record.kind !== expectedKind ||
        record.fieldPath !== fieldPath ||
        (options.boundActorId !== undefined && record.actorId !== options.boundActorId)
      ) {
        continue;
      }
      let original = this.readableSourceFieldText(record, user);
      if (
        original === undefined &&
        record.kind === 'embedded-item' &&
        record.actorId &&
        record.itemId &&
        options.targetActorId &&
        options.targetActorId !== record.actorId
      ) {
        const actor = this.peekDocument('Actor', record.actorId);
        const gm = isGamemaster(user);
        const sourceReadable =
          actor && (gm || resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OWNER);
        const itemStillExists =
          sourceReadable && record.chain
            ? resolveItemChain(actor.items, record.chain) !== null
            : false;
        if (sourceReadable && !itemStillExists) {
          // Only an item moved by a host-confirmed operation may be restored in its receiving actor.
          const rootId = record.chain?.[0]?.id ?? record.itemId;
          const key = this.pendingTransferKey(user.id, record.actorId, rootId);
          const pending = this.getPendingTransfer(
            user.id,
            record.actorId,
            rootId,
            options.targetActorId,
          );
          if (pending) {
            const leaf = record.chain
              ? resolveItemChain([pending.item], record.chain)
              : pending.item;
            if (leaf) {
              original = textAtPath(leaf, record.fieldPath);
              if (original !== undefined) options.pendingUsed?.add(key);
            }
          }
        }
      }
      // Only a filtered copy of the very same text may get the original back; a forged or
      // unrelated marker never pulls hidden text of another document into this one.
      if (original !== undefined && sameTextOutsideChecks(original, text, viewer)) {
        return original;
      }
    }
    const stripped = stripHostCheckReferences(text);
    if (stripped !== text) options.locked?.push(fieldPath);
    return stripped;
  }

  private sanitizeNewActorTree(actor: ActorDocument, user: AclUser): void {
    const viewer = this.ownershipViewer(actor.ownership, user);
    for (const path of ACTOR_RICH_TEXT_FIELDS) {
      const text = textAtPath(actor, path);
      if (typeof text !== 'string' || !containsCheckReference(text)) continue;
      writeTextAtPath(
        actor,
        path,
        this.restoreNewRichText(text, path, user, viewer, 'actor', { boundActorId: actor.id }),
      );
    }
    for (const item of actor.items) {
      this.sanitizeNewItemTree(item, user, viewer, 'embedded-item', {
        targetActorId: actor.id,
      });
    }
  }

  private sanitizeNewItemTree(
    item: ItemDocument,
    user: AclUser,
    viewer: VisibilityViewer,
    kind: 'item' | 'embedded-item' | 'token-item',
    options: {
      readonly targetActorId?: string;
      readonly locked?: string[];
      readonly pendingUsed?: Set<string>;
    } = {},
  ): void {
    // The transfer context is consumed only after this whole item, its subitems and its embedded
    // spell were handled: one rich-text field must not lose the original for the following ones.
    const pendingUsed = options.pendingUsed ?? new Set<string>();
    const ownsPending = options.pendingUsed === undefined;
    const withPending = { ...options, pendingUsed };
    for (const path of ITEM_RICH_TEXT_FIELDS) {
      const text = textAtPath(item, path);
      if (typeof text !== 'string' || !containsCheckReference(text)) continue;
      writeTextAtPath(
        item,
        path,
        this.restoreNewRichText(text, path, user, viewer, kind, withPending),
      );
    }
    const subitems = itemSubitems(item);
    for (const sub of subitems) this.sanitizeNewItemTree(sub, user, viewer, kind, withPending);
    const spell = embeddedSpellOfItem(item);
    if (spell) {
      for (const path of ITEM_RICH_TEXT_FIELDS) {
        const text = textAtPath(spell, path);
        if (typeof text !== 'string' || !containsCheckReference(text)) continue;
        writeTextAtPath(
          spell,
          path,
          this.restoreNewRichText(text, path, user, viewer, kind, withPending),
        );
      }
    }
    if (ownsPending) {
      for (const key of pendingUsed) this.pendingItemTransfers.delete(key);
    }
  }

  /** Protects one item's editable/hidden text, nested subitems and embedded spell. */
  private protectItemContent(
    existing: ItemDocument,
    incoming: ItemDocument,
    viewer: VisibilityViewer,
    user: AclUser,
    locked: string[],
    kind: 'item' | 'embedded-item' | 'token-item' = 'embedded-item',
    targetActorId?: string,
  ): void {
    if (typeof existing.gmNotes === 'string') incoming.gmNotes = existing.gmNotes;
    if (isPlainRecord(existing.flags) && isPlainRecord(incoming.flags)) {
      this.preserveGmFlags(existing.flags, incoming.flags);
    } else if (isPlainRecord(existing.flags)) {
      incoming.flags = structuredClone(existing.flags) as ItemDocument['flags'];
    }
    this.sanitizeExistingFields(
      existing,
      incoming,
      ITEM_RICH_TEXT_FIELDS,
      viewer,
      locked,
      user,
      kind,
      targetActorId,
    );
    if (isPlainRecord(incoming.system)) {
      this.preserveHiddenStrings(
        existing.system,
        incoming.system,
        viewer,
        new Set(['subitems', 'spell']),
      );
    }
    const existingRawSpell = isPlainRecord(existing.system)
      ? (existing.system as Record<string, unknown>)['spell']
      : undefined;
    const existingRawSubitems = isPlainRecord(existing.system)
      ? (existing.system as Record<string, unknown>)['subitems']
      : undefined;
    if (isPlainRecord(incoming.system)) {
      const incSystem = incoming.system as Record<string, unknown>;
      if (Array.isArray(incSystem['subitems'])) {
        const existingSubs = itemSubitems(existing);
        const incomingSubs = itemSubitems(incoming);
        this.protectItemArray(
          existingSubs,
          incomingSubs,
          viewer,
          user,
          locked,
          kind,
          targetActorId,
        );
      } else if (Array.isArray(existingRawSubitems)) {
        incSystem['subitems'] = structuredClone(existingRawSubitems);
      }
      const existingSpell = embeddedSpellOfItem(existing);
      const incomingRawSpell = incSystem['spell'];
      if (existingSpell) {
        if (
          isPlainRecord(existingRawSpell) &&
          isPlainRecord(incomingRawSpell) &&
          isPlainRecord(incomingRawSpell['system'])
        ) {
          this.sanitizeExistingFields(
            existingSpell,
            incomingRawSpell,
            ITEM_RICH_TEXT_FIELDS,
            viewer,
            locked,
            user,
            kind,
            targetActorId,
          );
          this.preserveHiddenStrings(existingSpell.system, incomingRawSpell['system'], viewer);
        } else if (isPlainRecord(existingRawSpell)) {
          incSystem['spell'] = structuredClone(existingRawSpell);
        }
      }
    }
    // Nested subitems were protected above; their own subitems/revisions are recursive through
    // `protectItemArray`, and an embedded spell is handled as the holder's nested item.
  }

  private protectItemArray(
    existingItems: readonly ItemDocument[],
    incomingItems: readonly ItemDocument[],
    viewer: VisibilityViewer,
    user: AclUser,
    locked: string[],
    kind: 'item' | 'embedded-item' | 'token-item' = 'embedded-item',
    targetActorId?: string,
  ): void {
    const existingById = new Map<string, ItemDocument[]>();
    for (const item of existingItems) {
      const group = existingById.get(item.id);
      if (group) group.push(item);
      else existingById.set(item.id, [item]);
    }
    const counts = new Map<string, number>();
    for (const incoming of incomingItems) {
      if (!isPlainRecord(incoming) || typeof incoming.id !== 'string') continue;
      const nth = counts.get(incoming.id) ?? 0;
      counts.set(incoming.id, nth + 1);
      const existing = existingById.get(incoming.id)?.[nth] ?? null;
      if (existing) {
        this.protectItemContent(existing, incoming, viewer, user, locked, kind, targetActorId);
      } else {
        this.sanitizeNewItemTree(incoming, user, viewer, kind, {
          ...(targetActorId ? { targetActorId } : {}),
          locked,
        });
      }
    }
  }

  private protectActorUpdate(
    existing: ActorDocument,
    incoming: ActorDocument,
    user: AclUser,
    locked: string[],
  ): void {
    const viewer = this.ownershipViewer(existing.ownership, user);
    this.sanitizeExistingFields(
      existing,
      incoming,
      ACTOR_RICH_TEXT_FIELDS,
      viewer,
      locked,
      user,
      'actor',
      existing.id,
    );
    if (isPlainRecord(existing.flags) && isPlainRecord(incoming.flags)) {
      this.preserveGmFlags(existing.flags, incoming.flags);
    } else if (isPlainRecord(existing.flags)) {
      incoming.flags = structuredClone(existing.flags) as ActorDocument['flags'];
    }
    if (isPlainRecord(incoming.system)) {
      this.preserveHiddenStrings(existing.system, incoming.system, viewer, new Set(['items']));
    }
    if (Array.isArray(incoming.items)) {
      this.protectItemArray(
        existing.items,
        incoming.items,
        viewer,
        user,
        locked,
        'embedded-item',
        existing.id,
      );
    }
  }

  private protectItemUpdate(
    existing: ItemDocument,
    incoming: ItemDocument,
    user: AclUser,
    locked: string[],
  ): void {
    const viewer = this.ownershipViewer(existing.ownership, user);
    this.protectItemContent(existing, incoming, viewer, user, locked, 'item');
  }

  private protectTokenUpdate(
    existing: TokenDocument | null,
    incoming: TokenDocument,
    baseActor: ActorDocument | null,
    user: AclUser,
    locked: string[],
  ): TokenDocument {
    if (!baseActor) return incoming;
    const viewer = this.ownershipViewer(baseActor.ownership, user);
    const oldDelta = isPlainRecord(existing?.delta)
      ? (existing!.delta as Record<string, unknown>)
      : {};
    const newDelta = isPlainRecord(incoming.delta)
      ? (incoming.delta as Record<string, unknown>)
      : {};
    const oldSystem = isPlainRecord(oldDelta['system'])
      ? (oldDelta['system'] as Record<string, unknown>)
      : undefined;
    let newSystem = isPlainRecord(newDelta['system'])
      ? (newDelta['system'] as Record<string, unknown>)
      : undefined;
    const oldWrapper = oldSystem ? { system: oldSystem } : undefined;
    const ensureNewSystem = (): Record<string, unknown> => {
      if (!newSystem) {
        newSystem = {};
        newDelta['system'] = newSystem;
      }
      return newSystem;
    };
    for (const path of ACTOR_RICH_TEXT_FIELDS) {
      const oldDeltaText = oldWrapper ? textAtPath(oldWrapper, path) : undefined;
      const newDeltaText = newSystem ? textAtPath({ system: newSystem }, path) : undefined;
      // A move/rotation carries no rich-text change: do not re-parse the actor's descriptions.
      if (oldDeltaText === newDeltaText) continue;
      const effectiveText = existing
        ? tokenActorFieldText(existing, baseActor, path)
        : textAtPath(baseActor, path);
      if (effectiveText === undefined) continue;
      if (textNeedsProtectionForViewer(effectiveText, viewer)) {
        // A hidden delta override can neither be edited nor removed to reveal another version.
        if (oldDeltaText !== undefined) {
          if (!newSystem || newDeltaText === undefined) {
            writeTextAtPath({ system: ensureNewSystem() }, path, oldDeltaText);
            locked.push(path);
          } else if (newDeltaText !== oldDeltaText) {
            writeTextAtPath({ system: newSystem }, path, oldDeltaText);
            if (!sameTextOutsideChecks(effectiveText, newDeltaText, viewer)) locked.push(path);
          }
        } else if (newSystem && newDeltaText !== undefined) {
          deleteAtPath({ system: newSystem }, path);
          if (!sameTextOutsideChecks(effectiveText, newDeltaText, viewer)) locked.push(path);
        }
        continue;
      }
      if (typeof newDeltaText !== 'string') continue;
      const wrapper = { system: newSystem! };
      if (oldDeltaText === undefined && containsCheckReference(newDeltaText)) {
        // A sheet save copied the filtered base actor into the token delta: do not materialize it.
        deleteAtPath(wrapper, path);
        continue;
      }
      const result = sanitizeTextOnPlayerSave(oldDeltaText ?? effectiveText, newDeltaText, viewer);
      const nextValue =
        oldDeltaText === undefined && result.text === effectiveText ? undefined : result.text;
      if (nextValue === undefined) deleteAtPath(wrapper, path);
      else if (nextValue !== newDeltaText) writeTextAtPath(wrapper, path, nextValue);
      if (result.protected) {
        const baseText = oldDeltaText ?? effectiveText;
        const normalCopy =
          sameTextOutsideChecks(baseText, newDeltaText, viewer) ||
          sameTextOutsideChecks(effectiveText, newDeltaText, viewer);
        if (!normalCopy) locked.push(path);
      }
    }
    if (oldDelta['items'] !== newDelta['items'] && Array.isArray(newDelta['items'])) {
      const oldItems = Array.isArray(oldDelta['items'])
        ? (oldDelta['items'] as ItemDocument[])
        : [];
      const newItems = newDelta['items'] as ItemDocument[];
      const kept: ItemDocument[] = [];
      const oldById = new Map<string, ItemDocument[]>();
      for (const item of oldItems) {
        if (!isPlainRecord(item) || typeof item.id !== 'string') continue;
        const list = oldById.get(item.id) ?? [];
        list.push(item);
        oldById.set(item.id, list);
      }
      const counts = new Map<string, number>();
      for (const incomingItem of newItems) {
        if (!isPlainRecord(incomingItem) || typeof incomingItem.id !== 'string') continue;
        const id = incomingItem.id;
        const nth = counts.get(id) ?? 0;
        counts.set(id, nth + 1);
        const oldOverride = oldById.get(id)?.[nth] ?? null;
        const baseItem = baseActor.items.find((entry) => entry.id === id) ?? null;
        if (oldOverride) {
          this.protectItemContent(oldOverride, incomingItem, viewer, user, locked, 'token-item');
          kept.push(incomingItem);
          continue;
        }
        if (baseItem) {
          if (JSON.stringify(baseItem) === JSON.stringify(incomingItem)) continue;
          this.protectItemContent(baseItem, incomingItem, viewer, user, locked, 'token-item');
          kept.push(incomingItem);
          continue;
        }
        this.sanitizeNewItemTree(incomingItem, user, viewer, 'token-item', { locked });
        kept.push(incomingItem);
      }
      if (kept.length === 0) delete newDelta['items'];
      else newDelta['items'] = kept;
    }
    return incoming;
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
    // One filtering pass keeps at most one revision per text page: hundreds of checks hash once.
    const revisions = new Map<string, { content: string; revision: string }>();
    const currentFields = new Map<string, string | null>();
    const grantTokens = new Map<string, string>();
    return {
      actorsById,
      journalsById,
      tokenPrivacy: this.tokenPrivacy(),
      users,
      findToken: this.tokenFinder(),
      actorView: this.actorView,
      tokenRemains: this.tokenRemains,
      systemSetting: this.systemSetting(),
      journalCheck: (input) => this.rewriteJournalCheck(input, revisions),
      documentCheck: (input) => this.rewriteDocumentCheck(input, currentFields, grantTokens),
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
    let before: HostFilterContext;
    let affected: ((token: TokenDocument) => boolean) | undefined;
    let refilterChatsForActor: string | null = null;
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
      if (ownershipChanged(entry, user)) refilterChatsForActor = entry.id;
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
    // Cards of this creature gain or lose the mechanics a viewer may see with its ownership.
    if (refilterChatsForActor) {
      for (const raw of this.collections.get('ChatMessage')?.values() ?? []) {
        const message = raw as unknown as ChatMessageDocument;
        if (message.speaker.actor !== refilterChatsForActor) continue;
        ops.push(...computeRefilterOps('ChatMessage', message, user, before, ctx));
      }
    }
    // Conditions of a creature are on its sheet too
    if (entry.collection === 'Setting') ops.push(...this.actorViewOps(user, before, ctx));
    return ops;
  }

  /** Tokens of every scene that look different to a player by the rules of `after`. */
  private tokenOps(
    user: AclUser,
    before: HostFilterContext,
    after: HostFilterContext,
    affected?: (token: TokenDocument) => boolean,
  ): WireDeltaOp[] {
    return [...this.collections.get('Scene')!.values()].flatMap((raw) =>
      computeTokenVisibilityOps(raw as unknown as SceneDocument, user, before, after, affected),
    );
  }

  /** One token as this player may see it, as an op that replaces their copy. */
  private tokenPutFor(
    user: AclUser,
    scene: SceneDocument,
    token: TokenDocument,
  ): WireDeltaOp | undefined {
    const visible = filterTokensForUser(scene, [token], user, this.buildHostFilterContext())?.[0];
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
    options?: { cmdId?: string; originUserId?: string },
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
      cb({ seq: entry.seq, collection, id, doc: afterDoc });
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

  private markPeerOffline(session: ConnectedPeerSession): void {
    session.authenticated = false;
    if (session.user) {
      this.hostedJournalChecks.clearUser(session.user.id);
      for (const [key, pending] of [...this.pendingItemTransfers]) {
        if (pending.userId === session.user.id) this.pendingItemTransfers.delete(key);
      }
      this.applyTargets(session.user, '', []);
    }
    if (session.user && session.user.active) {
      const updated: UserDocument = { ...session.user, active: false, updatedAt: Date.now() };
      session.user = updated;
      this.upsertDocument('User', updated);
    }
    this.broadcastRoster();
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
        for (const token of filterTokensForUser(scene, tokens, aclUser, ctx) ?? []) {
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

  private rejectResolverFailure(session: ConnectedPeerSession, cmdId: string, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('CHECK_UNAVAILABLE')) {
      this.rejectCmd(session, cmdId, 'VALIDATION_FAILED', 'CHECK_UNAVAILABLE');
    } else {
      this.rejectCmd(session, cmdId, 'INTERNAL_ERROR', 'The check failed.');
    }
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
    if (card) this.scrubIncomingCardValue(card, user);
    const content = this.restoreIncomingChatChecks(action.content ?? '', {
      id: user.id,
      role: user.role,
    });
    const msgDoc: ChatMessageDocument = createDocument('ChatMessage', {
      author: user.id,
      style: 'roll',
      content,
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
    this.prunePendingTransfers();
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
          const waypoints = readWaypoints(action.waypoints);
          if (
            waypoints === null ||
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
            { cmdId: cmd.cmdId, originUserId: user.id },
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
          if (wall.door === 'none') {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'Wall is not a door.');
            return;
          }
          if (!gm && (wall.ds === 'locked' || (wall.door === 'secret' && wall.ds !== 'open'))) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Door is locked or secret.');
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
          return;
        }

        case 'chat.send': {
          if (action.repost !== undefined) {
            const repost = sanitizeChatRepost(action.repost);
            if (!repost) {
              this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'INVALID_REPOST');
              return;
            }
            this.postRepost(session, cmd.cmdId, action, repost, user, aclUser);
            return;
          }
          let invalidCheck = false;
          const card = action.card
            ? sanitizeChatCard(action.card, () => {
                invalidCheck = true;
              })
            : null;
          if (invalidCheck) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'CHECK_UNAVAILABLE');
            return;
          }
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
          if (card) this.scrubIncomingCardValue(card, aclUser);
          const incomingItem = action.item ? cloneDefault(action.item) : undefined;
          if (incomingItem) this.scrubIncomingCardValue(incomingItem, aclUser);
          const record =
            card &&
            buildChatCardRecord(this.rollResolver?.prepareCard?.(card, { user, speaker }) ?? card);
          const content = this.restoreIncomingChatChecks(action.content, aclUser);
          const text = card
            ? { content, rolls: record ? [record] : [] }
            : rollInlineFormulas(content, this.diceEngine);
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
              {
                itemId: cleanSlug(action.itemId) || undefined,
                rank: card?.rank ?? card?.damageRef?.rank,
              },
              card && cleanCardItem(incomingItem),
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

        case 'item.transfer': {
          const transfer = sanitizeItemTransfer(action.transfer);
          if (!transfer) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'Nothing to hand over.');
            return;
          }
          const pendingKey = this.rollResolver?.transferItem
            ? this.rememberAuthorizedTransfer(user, transfer)
            : null;
          const refuse = (value: unknown): boolean => typeof value === 'string' || value === false;
          const cancelIfRefused = <T>(value: T): T => {
            if (pendingKey && refuse(value)) this.pendingItemTransfers.delete(pendingKey);
            return value;
          };
          const answer = this.rollResolver?.transferItem?.({ user, transfer });
          const result =
            answer instanceof Promise
              ? answer.then(cancelIfRefused, (err) => {
                  if (pendingKey) this.pendingItemTransfers.delete(pendingKey);
                  throw err;
                })
              : cancelIfRefused(answer);
          this.answerCmd(session, cmd.cmdId, result);
          return;
        }

        case 'check.prepare': {
          const speaker = this.speakerOf(user, aclUser, action.speaker);
          let invalidCheck = false;
          const card = sanitizeRollCard(action.card, () => {
            invalidCheck = true;
          });
          if (invalidCheck) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'CHECK_UNAVAILABLE');
            return;
          }
          let result: unknown;
          try {
            result = this.rollResolver?.preview?.({ user, card, speaker });
          } catch (err) {
            this.rejectResolverFailure(session, cmd.cmdId, err);
            return;
          }
          this.answerCmd(session, cmd.cmdId, result);
          return;
        }

        case 'chat.roll': {
          const speaker = this.speakerOf(user, aclUser, action.speaker);
          let invalidCheck = false;
          const card = action.card
            ? sanitizeRollCard(action.card, () => {
                invalidCheck = true;
              })
            : null;
          if (invalidCheck) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'CHECK_UNAVAILABLE');
            return;
          }
          if (!card || !this.rollResolver) {
            this.rollForPlayer(session, cmd.cmdId, action, speaker, {
              formula: action.formula,
              card,
            });
            return;
          }
          let prepared: ReturnType<PlayerRollResolver['prepare']>;
          try {
            prepared = this.rollResolver.prepare({
              user,
              formula: action.formula,
              card,
              speaker,
            });
          } catch (err) {
            this.rejectResolverFailure(session, cmd.cmdId, err);
            return;
          }
          if (prepared instanceof Promise) {
            prepared.then(
              (roll) => this.rollForPlayer(session, cmd.cmdId, action, speaker, roll),
              (err) => this.rejectResolverFailure(session, cmd.cmdId, err),
            );
          } else {
            this.rollForPlayer(session, cmd.cmdId, action, speaker, prepared);
          }
          return;
        }

        case 'journal.refreshPage': {
          const journalEntryId =
            typeof action.journalEntryId === 'string' ? action.journalEntryId : '';
          const pageId = typeof action.pageId === 'string' ? action.pageId : '';
          if (
            !JOURNAL_CHECK_ID_PATTERN.test(journalEntryId) ||
            !JOURNAL_CHECK_ID_PATTERN.test(pageId)
          ) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'INVALID_JOURNAL_PAGE_REF');
            return;
          }
          const journal = this.peekDocument('JournalEntry', journalEntryId);
          if (!journal) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'JOURNAL_ENTRY_NOT_FOUND');
            return;
          }
          if (!canReadJournalEntry(journal, aclUser)) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'JOURNAL_ENTRY_FORBIDDEN');
            return;
          }
          const page = journal.pages.find((candidate) => candidate.id === pageId);
          if (!page) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'JOURNAL_PAGE_NOT_FOUND');
            return;
          }
          if (!canReadJournalPage(journal, page, aclUser)) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'JOURNAL_PAGE_FORBIDDEN');
            return;
          }
          const filtered = filterJournalPageForUserById(
            journal,
            pageId,
            aclUser,
            this.buildHostFilterContext(),
          );
          if (!filtered) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'JOURNAL_PAGE_FORBIDDEN');
            return;
          }
          this.answerCmd(session, cmd.cmdId, { page: filtered });
          return;
        }

        case 'document.refresh': {
          const kind = action.sourceKind;
          const ids = {
            actorId: typeof action.actorId === 'string' ? action.actorId : '',
            itemId: typeof action.itemId === 'string' ? action.itemId : '',
            sceneId: typeof action.sceneId === 'string' ? action.sceneId : '',
            tokenId: typeof action.tokenId === 'string' ? action.tokenId : '',
            messageId: typeof action.messageId === 'string' ? action.messageId : '',
          };
          const validId = (value: string): boolean =>
            value.length > 0 && JOURNAL_CHECK_ID_PATTERN.test(value);
          const priorityReferenceId =
            typeof action.referenceId === 'string' && validId(action.referenceId)
              ? action.referenceId
              : undefined;
          const beginPriority = (kind: Exclude<DocumentCheckSource['kind'], 'journal-page'>) =>
            priorityReferenceId
              ? this.hostedJournalChecks.beginPriorityRestore({
                  userId: aclUser.id,
                  referenceId: priorityReferenceId,
                  kind,
                  ...(ids.actorId ? { actorId: ids.actorId } : {}),
                  ...(ids.itemId ? { itemId: ids.itemId } : {}),
                  ...(ids.sceneId ? { sceneId: ids.sceneId } : {}),
                  ...(ids.tokenId ? { tokenId: ids.tokenId } : {}),
                  ...(ids.messageId ? { messageId: ids.messageId } : {}),
                })
              : null;
          const refreshCtx = this.buildHostFilterContext();
          if (kind === 'chat-message') {
            if (!validId(ids.messageId)) {
              this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'INVALID_DOCUMENT_REF');
              return;
            }
            const message = this.peekDocument('ChatMessage', ids.messageId);
            if (!message) {
              this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'SOURCE_NOT_FOUND');
              return;
            }
            const releasePriority = beginPriority('chat-message');
            let filtered: ChatMessageDocument | null;
            try {
              filtered = filterDocumentForUser('ChatMessage', message, aclUser, refreshCtx);
            } finally {
              releasePriority?.();
            }
            if (!filtered) {
              this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'SOURCE_FORBIDDEN');
              return;
            }
            this.answerCmd(session, cmd.cmdId, {
              kind: 'chat-message',
              messageId: message.id,
              document: filtered as unknown as Record<string, unknown>,
            });
            return;
          }
          if (kind === 'actor' || kind === 'embedded-item') {
            if (!validId(ids.actorId) || (kind === 'embedded-item' && !validId(ids.itemId))) {
              this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'INVALID_DOCUMENT_REF');
              return;
            }
            const actor = this.peekDocument('Actor', ids.actorId);
            if (!actor) {
              this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'SOURCE_NOT_FOUND');
              return;
            }
            if (kind === 'embedded-item' && !this.actorHasItemId(actor, ids.itemId)) {
              this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'SOURCE_NOT_FOUND');
              return;
            }
            const releasePriority = beginPriority(kind);
            let filtered: ActorDocument | null;
            try {
              filtered = filterDocumentForUser('Actor', actor, aclUser, refreshCtx);
            } finally {
              releasePriority?.();
            }
            if (!filtered) {
              this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'SOURCE_FORBIDDEN');
              return;
            }
            if (kind === 'embedded-item' && !this.actorHasItemId(filtered, ids.itemId)) {
              this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'SOURCE_FORBIDDEN');
              return;
            }
            this.answerCmd(session, cmd.cmdId, {
              kind: 'actor',
              document: filtered as unknown as Record<string, unknown>,
            });
            return;
          }
          if (kind === 'item') {
            if (!validId(ids.itemId)) {
              this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'INVALID_DOCUMENT_REF');
              return;
            }
            const item = this.peekDocument('Item', ids.itemId);
            if (!item) {
              this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'SOURCE_NOT_FOUND');
              return;
            }
            const releasePriority = beginPriority('item');
            let filtered: ItemDocument | null;
            try {
              filtered = filterDocumentForUser('Item', item, aclUser, refreshCtx);
            } finally {
              releasePriority?.();
            }
            if (!filtered) {
              this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'SOURCE_FORBIDDEN');
              return;
            }
            this.answerCmd(session, cmd.cmdId, {
              kind: 'item',
              document: filtered as unknown as Record<string, unknown>,
            });
            return;
          }
          if (
            !validId(ids.sceneId) ||
            !validId(ids.tokenId) ||
            (kind === 'token-item' && !validId(ids.itemId))
          ) {
            this.rejectCmd(session, cmd.cmdId, 'VALIDATION_FAILED', 'INVALID_DOCUMENT_REF');
            return;
          }
          const scene = this.peekDocument('Scene', ids.sceneId);
          const token = scene?.tokens.find((entry) => entry.id === ids.tokenId);
          if (!scene || !token) {
            this.rejectCmd(session, cmd.cmdId, 'NOT_FOUND', 'SOURCE_NOT_FOUND');
            return;
          }
          const releasePriority = beginPriority(kind);
          let filteredTokens: TokenDocument[] | null;
          try {
            filteredTokens = filterTokensForUser(scene, [token], aclUser, refreshCtx);
          } finally {
            releasePriority?.();
          }
          const filteredToken = filteredTokens?.[0];
          if (!filteredToken) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'SOURCE_FORBIDDEN');
            return;
          }
          this.answerCmd(session, cmd.cmdId, {
            kind: 'token',
            sceneId: scene.id,
            document: filteredToken as unknown as Record<string, unknown>,
          });
          return;
        }

        case 'doc.create': {
          if (!canCreateDocument(action.collection, aclUser, this.permissions())) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', `Cannot create ${action.collection}.`);
            return;
          }
          const created = createDocument(action.collection, action.data as Record<string, unknown>);
          if (!gm && action.collection === 'Item') {
            const createdItem = created as unknown as ItemDocument;
            this.sanitizeNewItemTree(
              createdItem,
              aclUser,
              this.ownershipViewer(createdItem.ownership, aclUser),
              'item',
            );
          } else if (!gm && action.collection === 'Actor') {
            this.sanitizeNewActorTree(created as unknown as ActorDocument, aclUser);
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
          const lockedFields: string[] = [];
          if (!gm) {
            if ('gmNotes' in existing)
              merged['gmNotes'] = (existing as Record<string, unknown>)['gmNotes'];
            if ('ownership' in existing) {
              merged['ownership'] = (existing as Record<string, unknown>)['ownership'];
            }
            if (action.collection === 'Actor') {
              this.protectActorUpdate(
                existing as unknown as ActorDocument,
                merged as unknown as ActorDocument,
                aclUser,
                lockedFields,
              );
            } else if (action.collection === 'Item') {
              this.protectItemUpdate(
                existing as unknown as ItemDocument,
                merged as unknown as ItemDocument,
                aclUser,
                lockedFields,
              );
            }
          }
          if (lockedFields.length > 0) {
            this.answerCmd(session, cmd.cmdId, { protectedFields: lockedFields });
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
              embeddedType === 'MeasuredTemplate' ||
              embeddedType === 'Token') &&
              canCreateDocument(embeddedType, aclUser, this.permissions()));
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
            const tokenWithProtectedText = this.protectTokenUpdate(
              null,
              built.token,
              actor,
              aclUser,
              [],
            );
            newItem = tokenWithProtectedText as unknown as Record<string, unknown>;
          } else {
            const parsed = validateDocument(embeddedType, {
              ...cloneDefault(action.data),
              id,
              author: user.id,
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
          const isAuthor = existingItem['author'] === user.id;
          if (!gm && !isAuthor) {
            this.rejectCmd(session, cmd.cmdId, 'FORBIDDEN', 'Cannot edit embedded document.');
            return;
          }
          let updatedItem = safeDeepMerge(existingItem, action.patch);
          updatedItem['id'] = action.id;
          if (!gm && embeddedType) {
            updatedItem['author'] = user.id;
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
          } else if (!gm && existingItem['author'] !== user.id) {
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
    this.scrubIncomingCardValue(card, aclUser);
    const record = buildChatCardRecord(
      this.rollResolver?.prepareCard?.(card, { user, speaker }) ?? card,
    );
    this.upsertDocument(
      'ChatMessage',
      {
        ...message,
        content: this.restoreIncomingChatChecks(action.content, aclUser),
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
    const protectedToken = isGamemaster(user)
      ? result.token
      : this.protectTokenUpdate(token, result.token, actor, user, []);
    const applied = protectedToken as unknown as Record<string, unknown>;
    const asRequested = Object.entries(requested).every(
      ([key, value]) => JSON.stringify(applied[key]) === JSON.stringify(value),
    );
    if (!asRequested) {
      const put = this.tokenPutFor(user, scene, protectedToken);
      if (put) session.pendingOps.push(put);
    }
    const tokens = [...scene.tokens];
    tokens[idx] = protectedToken;
    this.commitDocument(
      'Scene',
      { ...scene, tokens, updatedAt: Date.now() },
      { cmdId, originUserId: user.id },
    );
  }

  private handleEphemeralMessage(session: ConnectedPeerSession, msg: EphemeralWireMessage): void {
    if (!session.authenticated || !session.user) return;
    const aclUser: AclUser = { id: session.user.id, role: session.user.role };
    const gm = isGamemaster(aclUser);

    // Stamp authoritative userId so peers cannot spoof another user
    let sanitized: EphemeralWireMessage = { ...msg, userId: session.user.id };

    if (sanitized.type === 'ping.map' && !this.allowed(aclUser, 'pingMap')) return;
    if (sanitized.type === 'cursor' && !this.allowed(aclUser, 'showCursor')) return;

    if (sanitized.type === 'ping.map' && sanitized.style === 'pull' && !gm) {
      sanitized = { ...sanitized, style: 'pulse' };
    }

    if (sanitized.type === 'token.drag') {
      const scene = this.getDocument('Scene', sanitized.sceneId);
      const token = scene?.tokens.find((t) => t.id === sanitized.tokenId);
      if (!token) return;
      const actor = token.actorId ? this.getDocument('Actor', token.actorId) : null;
      if (!canControlToken(token, actor, aclUser)) return;
    }

    for (const cb of this.ephemeralHooks) {
      cb(session.peerId, sanitized);
    }

    const encoded = encodeEphemeralMessage(sanitized);
    for (const other of this.peers.values()) {
      if (!other.authenticated || !other.user || other.peerId === session.peerId) continue;
      // Never leak hidden token drag previews to non-GM players
      if (sanitized.type === 'token.drag') {
        const scene = this.getDocument('Scene', sanitized.sceneId);
        const token = scene?.tokens.find((t) => t.id === sanitized.tokenId);
        if (token?.hidden && !isGamemaster({ id: other.user.id, role: other.user.role })) {
          continue;
        }
      }
      other.link.send('ephemeral', encoded);
    }
  }
}
