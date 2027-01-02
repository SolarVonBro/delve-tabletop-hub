import type { ActivePing, DoorController, PingSystem, TokenManager } from '@delve/engine';
import type {
  DoorSoundMessage,
  EphemeralWireMessage,
  MoveWaypoint,
  TokenMoveFields,
  TokenRights,
  TokenTextEntry,
  TokenTexts,
  TokenWay,
  UserTargets,
} from '@delve/networking';
import {
  pickPlayerTokenPatch,
  type SceneDocument,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';
import { hasJumped } from '../state/regionRuntime';
import { PlayerFog, type FogCanvas, type FogClient } from './fogSync';
import { PLACED_FIELDS, PlacedObjects, writePlaced, type PlacedCanvas } from './placedObjects';

/**
 * Keeps the canvas and a multiplayer session in step, both ways:
 *
 * - session → canvas: token moves (animated), tokens appearing / disappearing (the host's filter decides
 *   what a player sees), token changes, door states, and on a player's screen everything the GM edits:
 *   walls, lights, map and settings change in place, and only another scene is loaded as a whole;
 * - canvas → session: moves the local person made by dragging, door use and token edits. The GM's edits
 *   are applied as they are; a player's go to the host as commands, limited to the fields a player may
 *   change on tokens of their own actors.
 *
 * Areas, drawings and map pins go both ways as well: a player sends what they place, change or remove.
 *
 * The host keeps what a player has explored of the scene.
 *
 * Targets go both ways too: everybody sees what the others target, and the host needs a player's targets
 * for their rolls.
 *
 * Pings are shown to everybody who looks at the same scene, and doors are heard by those close to them.
 *
 * Diffs rely on the session's structural sharing: an unchanged token or wall is the same object in the
 * next version of the scene, so the work per update is proportional to what changed.
 */

/** The part of the canvas engine the bridge drives (VttCanvasEngine satisfies it). */
export interface BridgeCanvas extends PlacedCanvas, FogCanvas {
  readonly tokens: Pick<
    TokenManager,
    | 'getToken'
    | 'getAllTokens'
    | 'upsertToken'
    | 'removeToken'
    | 'moveToken'
    | 'setRemoteTargets'
    | 'getTargetsForUser'
    | 'on'
  >;
  readonly doors: Pick<DoorController, 'on'>;
  setDoorState(wallId: string, ds: WallDocument['ds']): Promise<boolean>;
  setWalls(walls: readonly WallDocument[]): void;
  /** Everything of a scene that has no way of its own here: lights, tiles, regions, settings... */
  followScene(prev: Readonly<SceneDocument>, next: Readonly<SceneDocument>): void;
  readonly pings: Pick<PingSystem, 'on'>;
  showPing(ping: Pick<ActivePing, 'x' | 'y' | 'style' | 'userId' | 'color' | 'zoom'>): void;
}

type MapPing = Extract<EphemeralWireMessage, { type: 'ping.map' }>;

/** What the GM's side needs from the host engine. */
export interface BridgeHost {
  /** The stored scene, not a copy: versions are compared by reference. */
  peekDocument(collection: 'Scene', id: string): Readonly<SceneDocument> | null;
  onMutation(
    handler: (event: { collection: string; id: string; doc: unknown | null }) => void,
  ): () => void;
  patchTokensAsHost(
    sceneId: string,
    patches: ReadonlyArray<{ id: string; patch: Partial<TokenDocument> }>,
    ways?: ReadonlyMap<string, TokenWay>,
  ): number;
  setDoorStateAsHost(sceneId: string, wallId: string, ds: WallDocument['ds']): boolean;
  soundDoorAsHost(sceneId: string, wallId: string, kind: DoorSoundMessage['kind']): void;
  upsertDocument(collection: 'Scene', doc: SceneDocument): number;
  setTargetsAsHost(sceneId: string, tokenIds: readonly string[]): void;
  pingAsHost(ping: Omit<MapPing, 'type' | 'userId'>): void;
  onEphemeral(handler: (peerId: string, msg: EphemeralWireMessage) => void): () => void;
  getUserTargets(): UserTargets[];
  onTargets(handler: (targets: UserTargets) => void): () => void;
}

/** What a player's side needs from the client engine. */
export interface BridgeClient extends FogClient {
  onDelta(handler: () => void): () => void;
  onSnapshot(handler: () => void): () => void;
  moveTokenOptimistic(
    sceneId: string,
    tokenId: string,
    x: number,
    y: number,
    elevation?: number,
    rotation?: number,
    waypoints?: readonly MoveWaypoint[],
    fields?: TokenMoveFields,
  ): Promise<string>;
  updateTokenOptimistic(
    sceneId: string,
    tokenId: string,
    patch: Record<string, unknown>,
  ): Promise<void>;
  getTokenRights(token: TokenDocument): TokenRights;
  setTargets(sceneId: string, tokenIds: readonly string[]): void;
  sendEphemeral(msg: EphemeralWireMessage): boolean;
  onEphemeral(handler: (msg: EphemeralWireMessage) => void): () => void;
  getUserTargets(): UserTargets[];
  onTargets(handler: (targets: UserTargets) => void): () => void;
  onTokenTexts(handler: (texts: TokenTexts) => void): () => void;
}

/** Steps of the undo history of a canvas layer in Foundry v13. */
const MAX_UNDO_STEPS = 100;

export interface SessionCanvasBridge {
  /** Takes the session's current scene as what the canvas shows (after the canvas loaded a scene). */
  resync(): void;
  /**
   * Shares a scene the canvas already shows, after undo or redo replaced it as a whole. On a player's
   * side nothing is published: the canvas goes back to the scene the host has.
   */
  publishScene(scene: SceneDocument): void;
  /**
   * The person placed, changed or removed an area, a drawing or a pin on the canvas. Nothing to do on the
   * GM's side, where the whole scene is published.
   */
  sendPlaced(): void;
  /** The person has seen these cells of the fog for the first time (the GM's fog is not kept here). */
  exploreFog(cells: Uint8Array): void;
  /**
   * A player takes back their last move (on the GM's side the history of the scene does that): `null` when
   * there is none, `false` when it is too late for it.
   */
  undoMove(): Promise<boolean | null>;
  dispose(): void;
}

/** What a drag changed besides the position: it travels with the move, so both apply or neither does. */
function moveFields(stored: TokenDocument | undefined, current: TokenDocument | null) {
  const fields: TokenMoveFields = {};
  if (!stored || !current) return fields;
  if (current.movementAction !== stored.movementAction) {
    fields.movementAction = current.movementAction;
  }
  if (current.sort !== stored.sort) fields.sort = current.sort;
  return fields;
}

const REMOTE_MOVE_MS = 150;
/** Token fields synced from canvas edits; positions travel through `tokens:moved`. */
const TOKEN_EDIT_FIELDS = [
  'hidden',
  'elevation',
  'rotation',
  'sort',
  'locked',
  'disposition',
  'name',
  'width',
  'height',
  'depth',
  'shape',
  'lockRotation',
  'occludable',
  'actorId',
  'actorLink',
  'alpha',
  'circularMask',
  'selectionShape',
  'overlayEffect',
  'movementAction',
  'movementHistory',
  'displayName',
  'displayBars',
  'bar1',
  'bar2',
  'bars',
  'statusEffects',
  'delta',
  'texture',
  'ring',
  'sight',
  'detectionModes',
  'light',
  'auras',
  'variants',
  'activeVariantId',
  'turnMarker',
  'flags',
  'gmNotes',
] as const satisfies readonly (keyof TokenDocument)[];
/** Canvas events after which a token may differ from the session's copy. */
const TOKEN_EDIT_REASONS = new Set([
  'hidden',
  'elevation',
  'rotate',
  'sort',
  'lock',
  'flip',
  'upsert',
  'status',
  'resources',
]);

function tokenFieldChanged(a: unknown, b: unknown): boolean {
  if (a === b) return false;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return JSON.stringify(a) !== JSON.stringify(b);
  }
  return true;
}

/** What was edited on the canvas (`current`) compared with the session's copy (`stored`). */
function diffToken(stored: TokenDocument, current: TokenDocument): Partial<TokenDocument> | null {
  const patch: Record<string, unknown> = {};
  for (const field of TOKEN_EDIT_FIELDS) {
    if (tokenFieldChanged(current[field], stored[field])) patch[field] = current[field];
  }
  return Object.keys(patch).length > 0 ? (patch as Partial<TokenDocument>) : null;
}

/** Scene fields that `BridgeCanvas.followScene` has nothing to do with. */
const OWN_WAY_FIELDS: ReadonlySet<string> = new Set([
  'tokens',
  'walls',
  ...PLACED_FIELDS,
  'updatedAt',
  '_stats',
]);

function onlyFieldsDiffer<T extends object>(
  before: T,
  after: T,
  fields: ReadonlySet<string>,
): boolean {
  const [a, b] = [before as Record<string, unknown>, after as Record<string, unknown>];
  for (const key of Object.keys(b)) {
    if (!fields.has(key) && a[key] !== b[key]) return false;
  }
  for (const key of Object.keys(a)) {
    if (!(key in b)) return false;
  }
  return true;
}

const POSITION = new Set(['x', 'y']);

function moveOnCanvas(canvas: BridgeCanvas, token: TokenDocument): boolean {
  return canvas.tokens.moveToken(token.id, token.x, token.y, {
    animate: true,
    durationMs: REMOTE_MOVE_MS,
    snap: false,
    remote: true,
  });
}

/** Player's screen: every token becomes what the host sent. */
function followTokens(canvas: BridgeCanvas, prev: SceneDocument, next: SceneDocument): string[] {
  const touched: string[] = [];
  const before = new Map(prev.tokens.map((t) => [t.id, t]));
  for (const token of next.tokens) {
    const old = before.get(token.id);
    before.delete(token.id);
    if (old === token) continue;
    const current = canvas.tokens.getToken(token.id);
    const positional =
      current !== null && old !== undefined && onlyFieldsDiffer(old, token, POSITION);
    const moved =
      current !== null &&
      !hasJumped(old, token) &&
      (current.x !== token.x || current.y !== token.y) &&
      moveOnCanvas(canvas, token);
    if (positional && (moved || (current.x === token.x && current.y === token.y))) continue;
    canvas.tokens.upsertToken(token);
    touched.push(token.id);
  }
  for (const id of before.keys()) canvas.tokens.removeToken(id);
  return touched;
}

/**
 * GM's screen: the canvas is where the GM edits, so only what this update changed is taken over, field by
 * field. After the GM's own edit the canvas has those values already and nothing happens; what is left is
 * what players did.
 */
function mergeTokens(canvas: BridgeCanvas, prev: SceneDocument, next: SceneDocument): string[] {
  const touched: string[] = [];
  const before = new Map(prev.tokens.map((t) => [t.id, t]));
  for (const token of next.tokens) {
    const old = before.get(token.id);
    before.delete(token.id);
    if (old === token) continue;
    if (!old) {
      if (!canvas.tokens.getToken(token.id)) {
        canvas.tokens.upsertToken(token);
        touched.push(token.id);
      }
      continue;
    }
    const keys = (Object.keys(token) as (keyof TokenDocument)[]).filter((key) =>
      tokenFieldChanged(old[key], token[key]),
    );
    if (keys.length === 0) continue;
    const current = canvas.tokens.getToken(token.id);
    if (!current) continue;
    const incoming = keys.filter((key) => tokenFieldChanged(current[key], token[key]));
    if (incoming.length === 0) continue;
    const moved =
      !hasJumped(old, token) &&
      incoming.some((key) => POSITION.has(key)) &&
      moveOnCanvas(canvas, { ...current, x: token.x, y: token.y });
    if (moved && incoming.every((key) => POSITION.has(key))) continue;
    const merged: Record<string, unknown> = { ...current };
    for (const key of incoming) merged[key] = token[key];
    canvas.tokens.upsertToken(merged as unknown as TokenDocument);
    touched.push(token.id);
  }
  for (const id of before.keys()) {
    if (canvas.tokens.getToken(id)) canvas.tokens.removeToken(id);
  }
  return touched;
}

/** Door states that changed between two versions of the walls; `null` when walls changed otherwise too. */
function changedDoors(
  prev: readonly WallDocument[],
  next: readonly WallDocument[],
): WallDocument[] | null {
  if (prev.length !== next.length) return null;
  const before = new Map(prev.map((wall) => [wall.id, wall]));
  const doors: WallDocument[] = [];
  for (const wall of next) {
    const old = before.get(wall.id);
    if (old === wall) continue;
    const { ds: _was, ...rest } = old ?? ({} as WallDocument);
    const { ds: _is, ...now } = wall;
    if (JSON.stringify(rest) !== JSON.stringify(now)) return null;
    if (old?.ds !== wall.ds) doors.push(wall);
  }
  return doors;
}

/** Shows the targets of the other users and announces the viewer's own. */
function bindTargets(options: {
  session: Pick<BridgeHost, 'getUserTargets' | 'onTargets'>;
  canvas: BridgeCanvas;
  getViewerId: () => string;
  getSceneId: () => string | null;
  announce: (sceneId: string, tokenIds: readonly string[]) => void;
}): () => void {
  const { session, canvas, getViewerId, getSceneId, announce } = options;
  const show = (targets: UserTargets): void => {
    if (targets.userId === getViewerId()) return;
    const here = targets.sceneId === getSceneId();
    canvas.tokens.setRemoteTargets(targets.userId, targets.color, here ? targets.tokenIds : []);
  };
  const showAll = (): void => session.getUserTargets().forEach(show);
  const announceOwn = (tokenIds: readonly string[]): void => announce(getSceneId() ?? '', tokenIds);

  showAll();
  const own = canvas.tokens.getTargetsForUser(getViewerId());
  if (own.length > 0) announceOwn(own);

  const offs = [
    session.onTargets(show),
    canvas.tokens.on('tokens:targetsChanged', ({ userId, targetIds }) => {
      if (userId === getViewerId()) announceOwn(targetIds);
    }),
    // Another scene was loaded: its tokens may be targeted already.
    canvas.tokens.on('tokens:changed', ({ reason }) => {
      if (reason === 'setTokens') showAll();
    }),
  ];
  return () => offs.forEach((off) => off());
}

/** Pings of the others appear here, and the viewer's own go to the others. */
function bindPings(options: {
  canvas: BridgeCanvas;
  getViewerId: () => string;
  getSceneId: () => string | null;
  listen: (show: (msg: EphemeralWireMessage) => void) => () => void;
  send: (ping: Omit<MapPing, 'type' | 'userId'>) => void;
}): () => void {
  const { canvas, getViewerId, getSceneId, listen, send } = options;
  const offs = [
    listen((msg) => {
      if (msg.type !== 'ping.map' || msg.sceneId !== getSceneId()) return;
      if (msg.userId !== getViewerId()) canvas.showPing(msg);
    }),
    canvas.pings.on('ping:created', ({ userId, x, y, style, color, zoom }) => {
      const sceneId = getSceneId();
      if (!sceneId || userId !== getViewerId()) return;
      send({ sceneId, x, y, style, color, ...(zoom ? { zoom } : {}) });
    }),
  ];
  return () => offs.forEach((off) => off());
}

/** The door sounds of the GM at this canvas go to the others, those of the others are heard here. */
function bindDoorSounds(options: {
  canvas: BridgeCanvas;
  getSceneId: () => string | null;
  listen: (hear: (msg: EphemeralWireMessage) => void) => () => void;
  send: (sceneId: string, wallId: string, kind: DoorSoundMessage['kind']) => void;
  onDoorSound?: (sound: DoorSoundMessage) => void;
}): () => void {
  const { canvas, getSceneId, listen, send, onDoorSound } = options;
  const offs = [
    listen((msg) => {
      if (msg.type === 'door.sound' && msg.sceneId === getSceneId()) onDoorSound?.(msg);
    }),
    canvas.doors.on('door:sound', ({ wallId, kind }) => {
      const sceneId = getSceneId();
      // Only the one who tries a locked door hears that it does not open
      if (sceneId && kind !== 'test') send(sceneId, wallId, kind);
    }),
  ];
  return () => offs.forEach((off) => off());
}

/**
 * GM side: players' moves and door use show up on the GM's canvas; the GM's own moves, door use and
 * token visibility go to the host, which filters and broadcasts them.
 */
export function bindHostToCanvas(options: {
  host: BridgeHost;
  canvas: BridgeCanvas;
  getSceneId: () => string | null;
  /** The GM as the canvas knows them. */
  getViewerId: () => string;
  /** Players changed these tokens (HP, conditions, look): refresh what is computed from them. */
  onTokensChanged?: (tokenIds: string[]) => void;
  /** A player placed, changed or removed an area, a drawing or a pin. */
  onPlacedChanged?: () => void;
  /** Players changed a scene that is not on the canvas. */
  onOtherScene?: (scene: SceneDocument) => void;
  /** The shown scene has changed, and not by the GM's hand on this canvas. */
  onSceneFollowed?: (before: SceneDocument, after: SceneDocument) => void;
  /** Somebody else has used a door. */
  onDoorSound?: (sound: DoorSoundMessage) => void;
}): SessionCanvasBridge {
  const { host, canvas, getSceneId, getViewerId, onTokensChanged, onPlacedChanged } = options;
  let shown: SceneDocument | null = null;
  let applying = false;
  /** The GM's edit of the canvas is on its way to the host. */
  let sending = false;
  const send = (change: () => void): void => {
    sending = true;
    try {
      change();
    } finally {
      sending = false;
    }
  };

  const peekShown = (): void => {
    const id = getSceneId();
    shown = id ? (host.peekDocument('Scene', id) as SceneDocument | null) : null;
  };
  peekShown();

  const offMutation = host.onMutation(({ collection, id, doc }) => {
    if (collection !== 'Scene') return;
    const next = doc as SceneDocument | null;
    if (id !== getSceneId()) {
      if (next) options.onOtherScene?.(next);
      return;
    }
    if (!next) {
      shown = null;
      return;
    }
    if (shown && shown.id === next.id) {
      const prev = shown;
      shown = next;
      // The GM's own edits are on the canvas already, except for what the host makes of a token
      const placed = sending ? [] : PLACED_FIELDS.filter((field) => prev[field] !== next[field]);
      let tokenIds: string[] = [];
      const outer = applying;
      applying = true;
      try {
        if (prev.tokens !== next.tokens) tokenIds = mergeTokens(canvas, prev, next);
        for (const door of changedDoors(prev.walls, next.walls) ?? []) {
          void canvas.setDoorState(door.id, door.ds);
        }
        for (const field of placed) writePlaced(canvas, field, next[field]);
      } finally {
        applying = outer;
      }
      if (placed.length > 0) onPlacedChanged?.();
      if (!sending) options.onSceneFollowed?.(prev, next);
      if (tokenIds.length > 0) onTokensChanged?.(tokenIds);
      return;
    }
    shown = next;
  });

  const offMoved = canvas.tokens.on('tokens:moved', ({ moves }) => {
    const id = getSceneId();
    if (applying || !id || moves.length === 0) return;
    // All at once: regions have to know how high a token was and how it moved
    const patches = moves.map(({ id: tokenId, toX: x, toY: y }) => {
      const token = canvas.tokens.getToken(tokenId);
      if (!token) return { id: tokenId, patch: { x, y } };
      const { elevation, movementAction, movementHistory } = token;
      return { id: tokenId, patch: { x, y, elevation, movementAction, movementHistory } };
    });
    const ways = new Map(moves.map(({ id: tokenId, waypoints }) => [tokenId, { waypoints }]));
    send(() => host.patchTokensAsHost(id, patches, ways));
  });

  const offChanged = canvas.tokens.on('tokens:changed', ({ reason }) => {
    const id = getSceneId();
    if (applying || !id || !TOKEN_EDIT_REASONS.has(reason)) return;
    const scene = host.peekDocument('Scene', id);
    if (!scene) return;
    const patches: { id: string; patch: Partial<TokenDocument> }[] = [];
    for (const token of scene.tokens) {
      const current = canvas.tokens.getToken(token.id);
      if (!current) continue;
      const patch = diffToken(token, current);
      if (patch) patches.push({ id: token.id, patch });
    }
    if (patches.length) send(() => host.patchTokensAsHost(id, patches));
  });

  const offDoor = canvas.doors.on('door:stateChanged', ({ wallId, nextState }) => {
    const id = getSceneId();
    if (applying || !id) return;
    send(() => host.setDoorStateAsHost(id, wallId, nextState));
  });

  const offTargets = bindTargets({
    session: host,
    canvas,
    getViewerId,
    getSceneId,
    announce: (sceneId, tokenIds) => host.setTargetsAsHost(sceneId, tokenIds),
  });
  const offPings = bindPings({
    canvas,
    getViewerId,
    getSceneId,
    listen: (show) => host.onEphemeral((_peerId, msg) => show(msg)),
    send: (ping) => host.pingAsHost(ping),
  });
  const offDoorSounds = bindDoorSounds({
    canvas,
    getSceneId,
    listen: (hear) => host.onEphemeral((_peerId, msg) => hear(msg)),
    send: (...sound) => host.soundDoorAsHost(...sound),
    onDoorSound: options.onDoorSound,
  });

  return {
    resync: peekShown,
    publishScene(scene) {
      if (scene.id !== getSceneId()) return;
      send(() => host.upsertDocument('Scene', scene));
      peekShown();
    },
    sendPlaced() {},
    exploreFog() {},
    undoMove: () => Promise.resolve(null),
    dispose() {
      offMutation();
      offMoved();
      offChanged();
      offDoor();
      offTargets();
      offPings();
      offDoorSounds();
    },
  };
}

/**
 * Player side: the canvas shows the scene the GM shares (already stripped of GM secrets by the host) and
 * follows every change to it; the player's drags and door use go to the host as commands (moves are
 * predicted locally and corrected if the host refuses).
 */
export function bindClientToCanvas(options: {
  client: BridgeClient;
  canvas: BridgeCanvas;
  /** The player as the canvas knows them. */
  getViewerId: () => string;
  /** Loads a whole scene into the canvas and the surrounding UI (levels, darkness, fog...). */
  showScene: (scene: SceneDocument) => void;
  /** The host changed these tokens (HP, conditions, look): refresh what is computed from them. */
  onTokensChanged?: (tokenIds: string[]) => void;
  /** Areas, drawings or pins on the canvas have changed. */
  onPlacedChanged?: () => void;
  /** The GM has changed something else in the shown scene: its map, lights, levels, settings... */
  onSceneFollowed?: (before: SceneDocument, after: SceneDocument) => void;
  /** Damage or an effect to show over a token of the scene on the canvas. */
  showTokenTexts?: (tokenId: string, entries: readonly TokenTextEntry[]) => void;
  /** Somebody else has used a door. */
  onDoorSound?: (sound: DoorSoundMessage) => void;
  /** The host has not let the door be used; `code` says why. */
  onDoorRefused?: (door: WallDocument, code: string) => void;
  /** How often at most the player's exploration goes to the host. */
  exploreEveryMs?: number;
}): SessionCanvasBridge {
  const { client, canvas, getViewerId, showScene, onTokensChanged, onDoorRefused } = options;
  let shown: SceneDocument | null = null;
  let applying = false;
  let disposed = false;
  let flushQueued = false;
  /** Tokens of the shown scene that are on the canvas: one that goes missing was deleted here. */
  const present = new Set<string>();
  /** Every token the host ever showed: anything else on the canvas was placed here. */
  const known = new Set<string>();
  /** Tokens placed here that the host has not confirmed yet. */
  const placing = new Set<string>();
  const placed = new PlacedObjects({
    canvas,
    getScene: () => client.peekActiveScene(),
    send: (action) => client.sendCommand(action),
    onShown: options.onPlacedChanged,
  });
  const fog = new PlayerFog({
    client,
    canvas,
    getViewerId,
    sendEveryMs: options.exploreEveryMs,
  });

  const trackTokens = (scene: SceneDocument): void => {
    const ids = new Set(scene.tokens.map((t) => t.id));
    for (const id of present) if (!ids.has(id)) present.delete(id);
    for (const id of ids) {
      known.add(id);
      if (!present.has(id) && canvas.tokens.getToken(id)) present.add(id);
    }
  };

  /** Puts the host's version of a token back on the canvas (or takes the token off it). */
  const restoreToken = (id: string): void => {
    const stored = client.peekActiveScene()?.tokens.find((t) => t.id === id);
    applying = true;
    try {
      if (stored) {
        canvas.tokens.upsertToken(stored);
        present.add(id);
      } else {
        canvas.tokens.removeToken(id);
      }
    } finally {
      applying = false;
    }
    if (stored) onTokensChanged?.([id]);
  };

  /** Sends what the player changed on the canvas since the last look. */
  const flushEdits = (): void => {
    flushQueued = false;
    const scene = client.peekActiveScene();
    if (disposed || !shown || !scene || scene.id !== shown.id) return;
    const sceneId = scene.id;

    for (const id of [...present]) {
      if (canvas.tokens.getToken(id)) continue;
      const stored = scene.tokens.find((t) => t.id === id);
      present.delete(id);
      if (!stored) continue;
      if (!client.getTokenRights(stored).delete) {
        restoreToken(id);
        continue;
      }
      client
        .sendCommand({
          type: 'embedded.delete',
          collection: 'Scene',
          parentId: sceneId,
          field: 'tokens',
          id,
        })
        .catch(() => restoreToken(id));
    }

    const stored = new Map(scene.tokens.map((t) => [t.id, t]));
    for (const current of canvas.tokens.getAllTokens()) {
      const token = stored.get(current.id);
      if (!token) {
        if (known.has(current.id) || placing.has(current.id)) continue;
        if (!client.getTokenRights(current).create) {
          restoreToken(current.id);
          continue;
        }
        placing.add(current.id);
        client
          .sendCommand({
            type: 'embedded.create',
            collection: 'Scene',
            parentId: sceneId,
            field: 'tokens',
            data: current as unknown as Record<string, unknown>,
          })
          .catch(() => restoreToken(current.id))
          .finally(() => placing.delete(current.id));
        continue;
      }
      const rights = client.getTokenRights(token);
      if (!rights.control) continue;
      if (current.x !== token.x || current.y !== token.y) {
        void client
          .moveTokenOptimistic(
            sceneId,
            token.id,
            current.x,
            current.y,
            undefined,
            undefined,
            undefined,
            moveFields(token, current),
          )
          .catch(() => {});
      }
      const diff = diffToken(
        // The move above has put its fields into the session's copy already.
        client.peekActiveScene()?.tokens.find((t) => t.id === token.id) ?? token,
        current,
      );
      if (!diff) continue;
      // Fields derived from the actor (size, senses, auras) change here too when the player's sheet
      // changes. Without `tokenConfigure` they are not sent: the GM's side derives them itself.
      const patch = rights.gamemaster ? diff : pickPlayerTokenPatch(token, diff, rights);
      if (Object.keys(patch).length === 0) continue;
      void client
        .updateTokenOptimistic(sceneId, token.id, patch as Record<string, unknown>)
        .catch(() => {});
    }
  };

  const sync = (): void => {
    const next = client.peekActiveScene() as SceneDocument | null;
    if (!next || next === shown) return;
    let tokenIds: string[] = [];
    applying = true;
    try {
      if (!shown || shown.id !== next.id) {
        // Loading takes time: what is on the canvas until then belongs to the previous scene.
        for (const token of canvas.tokens.getAllTokens()) known.add(token.id);
        present.clear();
        placed.forget();
        showScene(next);
        fog.reload();
      } else {
        const prev = shown;
        if (prev.tokens !== next.tokens) tokenIds = followTokens(canvas, prev, next);
        if (prev.walls !== next.walls) {
          const doors = changedDoors(prev.walls, next.walls);
          if (doors) for (const door of doors) void canvas.setDoorState(door.id, door.ds);
          else canvas.setWalls(next.walls);
        }
        if (!onlyFieldsDiffer(prev, next, OWN_WAY_FIELDS)) {
          canvas.followScene(prev, next);
          options.onSceneFollowed?.(prev, next);
        }
        for (const field of PLACED_FIELDS) if (prev[field] !== next[field]) placed.show(field);
      }
    } finally {
      applying = false;
    }
    if (shown?.tokens !== next.tokens) trackTokens(next);
    shown = next;
    if (tokenIds.length > 0) onTokensChanged?.(tokenIds);
  };

  /** The host has sent something: the scene, or what is explored of it. */
  const update = (): void => {
    sync();
    fog.follow();
  };
  const offDelta = client.onDelta(update);
  const offSnapshot = client.onSnapshot(update);

  /** What the player has moved here, newest last: the moves of one gesture are one step. */
  const steps: { sceneId: string; moves: Promise<string | null>[] }[] = [];
  let gesture: (typeof steps)[number] | null = null;
  const remember = (sceneId: string, move: Promise<string | null>): void => {
    if (!gesture) {
      gesture = { sceneId, moves: [] };
      steps.push(gesture);
      if (steps.length > MAX_UNDO_STEPS) steps.shift();
      // A region may carry the token on at once: that belongs to the same step
      queueMicrotask(() => (gesture = null));
    }
    gesture.moves.push(move);
  };

  const offMoved = canvas.tokens.on('tokens:moved', ({ moves }) => {
    if (applying || !shown) return;
    for (const move of moves) {
      const { waypoints } = move as { waypoints?: readonly MoveWaypoint[] };
      const stored = client.peekActiveScene()?.tokens.find((t) => t.id === move.id);
      const current = canvas.tokens.getToken(move.id);
      const fields = moveFields(stored, current);
      // The host needs the new height with the move: it writes down the movement of the turn
      const elevation = current?.elevation === stored?.elevation ? undefined : current?.elevation;
      remember(
        shown.id,
        client
          .moveTokenOptimistic(
            shown.id,
            move.id,
            move.toX,
            move.toY,
            elevation,
            undefined,
            waypoints,
            fields,
          )
          .catch(() => null),
      );
    }
  });

  const offChanged = canvas.tokens.on('tokens:changed', ({ reason }) => {
    // The canvas finished loading the scene.
    if (reason === 'setTokens' && shown) trackTokens(shown);
    if (applying || !shown || flushQueued) return;
    if (reason !== 'remove' && !TOKEN_EDIT_REASONS.has(reason)) return;
    // One action often changes a token in several steps: send the result once.
    flushQueued = true;
    queueMicrotask(flushEdits);
  });

  const useDoor = (wallId: string, state: WallDocument['ds']): void => {
    if (applying || !shown) return;
    const sceneId = shown.id;
    void client
      .sendCommand({ type: 'door.toggle', sceneId, wallId, state })
      .catch((error: unknown) => {
        // Refused (locked, too far, paused game): the door stays as the host has it
        const wall = client.peekActiveScene()?.walls.find((w) => w.id === wallId);
        if (!wall) return;
        void canvas.setDoorState(wall.id, wall.ds);
        const [code] = (error instanceof Error ? error.message : '').split(':', 1);
        onDoorRefused?.(wall, code ?? '');
      });
  };
  // A GM changes doors at once, a player waits for the host: what is behind a locked door stays unseen
  const offDoors = [
    canvas.doors.on('door:stateChanged', ({ wallId, nextState }) => useDoor(wallId, nextState)),
    canvas.doors.on('door:requested', ({ wallId, state }) => useDoor(wallId, state)),
  ];

  sync();
  const offTargets = bindTargets({
    session: client,
    canvas,
    getViewerId,
    getSceneId: () => shown?.id ?? null,
    announce: (sceneId, tokenIds) => client.setTargets(sceneId, tokenIds),
  });
  const offPings = bindPings({
    canvas,
    getViewerId,
    getSceneId: () => shown?.id ?? null,
    listen: (show) => client.onEphemeral(show),
    send: (ping) => client.sendEphemeral({ type: 'ping.map', userId: getViewerId(), ...ping }),
  });
  const offDoorSounds = bindDoorSounds({
    canvas,
    getSceneId: () => shown?.id ?? null,
    listen: (hear) => client.onEphemeral(hear),
    // The host fills in how it sounds and for whom
    send: (sceneId, wallId, kind) =>
      client.sendEphemeral({
        type: 'door.sound',
        userId: getViewerId(),
        sceneId,
        wallId,
        kind,
        sound: null,
        volume: 1,
      }),
    onDoorSound: options.onDoorSound,
  });
  const offTexts = client.onTokenTexts(({ sceneId, tokenId, entries }) => {
    if (sceneId === shown?.id) options.showTokenTexts?.(tokenId, entries);
  });

  return {
    resync() {
      shown = null;
      sync();
    },
    publishScene() {
      shown = null;
      sync();
    },
    sendPlaced() {
      if (!disposed && !applying && shown?.id === client.peekActiveScene()?.id) placed.send();
    },
    exploreFog: (cells) => fog.explored(cells),
    async undoMove() {
      for (let step = steps.pop(); step; step = steps.pop()) {
        // One the host has refused did not happen
        const moves = (await Promise.all(step.moves)).filter((id) => id !== null);
        if (step.sceneId !== shown?.id || moves.length === 0) continue;
        let done = false;
        for (const moveId of moves.reverse()) {
          const sent = client.sendCommand({ type: 'token.undoMove', moveId });
          done =
            (await sent.then(
              () => true,
              () => false,
            )) || done;
        }
        return done;
      }
      return null;
    },
    dispose() {
      disposed = true;
      placed.forget();
      fog.dispose();
      offDelta();
      offSnapshot();
      offMoved();
      offChanged();
      offDoors.forEach((off) => off());
      offDoorSounds();
      offTargets();
      offPings();
      offTexts();
    },
  };
}
