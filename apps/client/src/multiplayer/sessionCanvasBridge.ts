import type { ActivePing, DoorController, PingSystem, TokenManager } from '@delve/engine';
import type {
  ClientCommandAction,
  EphemeralWireMessage,
  MoveWaypoint,
  TokenMoveFields,
  TokenRights,
  TokenTextEntry,
  TokenTexts,
  UserTargets,
} from '@delve/networking';
import {
  pickPlayerTokenPatch,
  type MeasuredTemplateDocument,
  type SceneDocument,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';

/**
 * Keeps the canvas and a multiplayer session in step, both ways:
 *
 * - session → canvas: token moves (animated), tokens appearing / disappearing (the host's filter decides
 *   what a player sees), token changes, door states, and on a player's screen the whole scene when the GM
 *   shows another one or edits its walls, lights or map;
 * - canvas → session: moves the local person made by dragging, door use and token edits. The GM's edits
 *   are applied as they are; a player's go to the host as commands, limited to the fields a player may
 *   change on tokens of their own actors.
 *
 * Areas placed on the scene go both ways as well: a player sends the ones they put or removed.
 *
 * Targets go both ways too: everybody sees what the others target, and the host needs a player's targets
 * for their rolls.
 *
 * Pings are shown to everybody who looks at the same scene.
 *
 * Diffs rely on the session's structural sharing: an unchanged token or wall is the same object in the
 * next version of the scene, so the work per update is proportional to what changed.
 */

/** The part of the canvas engine the bridge drives (VttCanvasEngine satisfies it). */
export interface BridgeCanvas {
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
  getTemplates(): readonly MeasuredTemplateDocument[];
  setTemplates(templates: readonly MeasuredTemplateDocument[]): void;
  readonly pings: Pick<PingSystem, 'on'>;
  showPing(ping: Pick<ActivePing, 'x' | 'y' | 'style' | 'userId' | 'color'>): void;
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
  ): number;
  setDoorStateAsHost(sceneId: string, wallId: string, ds: WallDocument['ds']): boolean;
  upsertDocument(collection: 'Scene', doc: SceneDocument): number;
  setTargetsAsHost(sceneId: string, tokenIds: readonly string[]): void;
  pingAsHost(ping: Omit<MapPing, 'type' | 'userId'>): void;
  onEphemeral(handler: (peerId: string, msg: EphemeralWireMessage) => void): () => void;
  getUserTargets(): UserTargets[];
  onTargets(handler: (targets: UserTargets) => void): () => void;
}

/** What a player's side needs from the client engine. */
export interface BridgeClient {
  /** The stored active scene, not a copy: versions are compared by reference. */
  peekActiveScene(): Readonly<SceneDocument> | null;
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
  sendCommand(action: ClientCommandAction): Promise<void>;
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
  /** The person placed or removed an area on the canvas (nothing to do on the GM's side). */
  sendTemplates(): void;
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

/** Scene fields that do not require reloading the canvas when they change. */
const LIVE_SCENE_FIELDS = new Set([
  'tokens',
  'walls',
  'templates',
  'updatedAt',
  'active',
  'navigation',
  'ownership',
  'sort',
  '_stats',
]);

function onlyFieldsDiffer(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  fields: ReadonlySet<string>,
): boolean {
  for (const key of Object.keys(b)) {
    if (!fields.has(key) && a[key] !== b[key]) return false;
  }
  for (const key of Object.keys(a)) {
    if (!(key in b)) return false;
  }
  return true;
}

const POSITION = new Set(['x', 'y']);
const DOOR_STATE = new Set(['ds']);

interface PullResult {
  /** The scene changed beyond tokens and doors (walls moved, lights, map, grid...). */
  structural: boolean;
  /** Tokens whose document changed on the canvas other than by moving. */
  tokenIds: string[];
}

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
      current !== null &&
      old !== undefined &&
      onlyFieldsDiffer(
        old as unknown as Record<string, unknown>,
        token as unknown as Record<string, unknown>,
        POSITION,
      );
    const moved =
      current !== null &&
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

/**
 * Applies the difference between two versions of the same scene to the canvas: everything on a player's
 * screen (`follow`), only what players caused on the GM's (`merge`).
 */
function pullScene(
  canvas: BridgeCanvas,
  prev: SceneDocument,
  next: SceneDocument,
  mode: 'follow' | 'merge',
): PullResult {
  let structural = !onlyFieldsDiffer(
    prev as unknown as Record<string, unknown>,
    next as unknown as Record<string, unknown>,
    LIVE_SCENE_FIELDS,
  );
  let tokenIds: string[] = [];
  if (prev.tokens !== next.tokens) {
    tokenIds = (mode === 'follow' ? followTokens : mergeTokens)(canvas, prev, next);
  }

  if (prev.walls !== next.walls) {
    if (prev.walls.length !== next.walls.length) {
      structural = true;
    } else {
      const before = new Map(prev.walls.map((w) => [w.id, w]));
      for (const wall of next.walls) {
        const old = before.get(wall.id);
        if (old === wall) continue;
        if (
          old &&
          onlyFieldsDiffer(
            old as unknown as Record<string, unknown>,
            wall as unknown as Record<string, unknown>,
            DOOR_STATE,
          )
        ) {
          if (old.ds !== wall.ds) void canvas.setDoorState(wall.id, wall.ds);
        } else {
          structural = true;
        }
      }
    }
  }
  return { structural, tokenIds };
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
    canvas.pings.on('ping:created', ({ userId, x, y, style, color }) => {
      const sceneId = getSceneId();
      if (sceneId && userId === getViewerId()) send({ sceneId, x, y, style, color });
    }),
  ];
  return () => offs.forEach((off) => off());
}

const sameIds = (
  a: readonly { readonly id: string }[],
  b: readonly { readonly id: string }[],
): boolean => a.length === b.length && a.every((doc, index) => doc.id === b[index]!.id);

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
  /** A player placed or removed an area. */
  onTemplatesChanged?: () => void;
  /** The shown scene has changed, and not by the GM's hand on this canvas. */
  onSceneFollowed?: (before: SceneDocument, after: SceneDocument) => void;
}): SessionCanvasBridge {
  const { host, canvas, getSceneId, getViewerId, onTokensChanged, onTemplatesChanged } = options;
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
    if (collection !== 'Scene' || id !== getSceneId()) return;
    const next = doc as SceneDocument | null;
    if (!next) {
      shown = null;
      return;
    }
    if (shown && shown.id === next.id) {
      const prev = shown;
      shown = next;
      let tokenIds: string[];
      const outer = applying;
      applying = true;
      try {
        tokenIds = pullScene(canvas, prev, next, 'merge').tokenIds;
      } finally {
        applying = outer;
      }
      // The GM's own areas are on the canvas already
      if (!sameIds(canvas.getTemplates(), next.templates)) {
        canvas.setTemplates(next.templates);
        onTemplatesChanged?.();
      }
      if (!sending) options.onSceneFollowed?.(prev, next);
      if (tokenIds.length > 0) onTokensChanged?.(tokenIds);
      return;
    }
    shown = next;
  });

  const offMoved = canvas.tokens.on('tokens:moved', ({ moves }) => {
    const id = getSceneId();
    if (applying || !id || moves.length === 0) return;
    const patches = moves.map(({ id: tokenId, toX: x, toY: y }) => {
      const { movementHistory } = canvas.tokens.getToken(tokenId) ?? {};
      return { id: tokenId, patch: { x, y, ...(movementHistory ? { movementHistory } : {}) } };
    });
    send(() => host.patchTokensAsHost(id, patches));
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

  return {
    resync: peekShown,
    publishScene(scene) {
      if (scene.id !== getSceneId()) return;
      send(() => host.upsertDocument('Scene', scene));
      peekShown();
    },
    sendTemplates() {},
    undoMove: () => Promise.resolve(null),
    dispose() {
      offMutation();
      offMoved();
      offChanged();
      offDoor();
      offTargets();
      offPings();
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
  /** Areas appeared on the canvas or went from it. */
  onTemplatesChanged?: () => void;
  /** Damage or an effect to show over a token of the scene on the canvas. */
  showTokenTexts?: (tokenId: string, entries: readonly TokenTextEntry[]) => void;
}): SessionCanvasBridge {
  const { client, canvas, getViewerId, showScene, onTokensChanged } = options;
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
  /** The same for areas. */
  const placingAreas = new Map<string, MeasuredTemplateDocument>();

  const showTemplates = (): void => {
    const stored = client.peekActiveScene()?.templates ?? [];
    for (const { id } of stored) placingAreas.delete(id);
    canvas.setTemplates([...stored, ...placingAreas.values()]);
    options.onTemplatesChanged?.();
  };

  const sendTemplates = (): void => {
    const scene = client.peekActiveScene();
    if (disposed || applying || !shown || !scene || scene.id !== shown.id) return;
    const target = { collection: 'Scene', parentId: scene.id, field: 'templates' } as const;
    const current = new Map(canvas.getTemplates().map((tpl) => [tpl.id, tpl]));
    const stored = new Set(scene.templates.map((tpl) => tpl.id));
    for (const [id, tpl] of current) {
      if (stored.has(id) || placingAreas.has(id)) continue;
      placingAreas.set(id, tpl);
      client
        .sendCommand({
          ...target,
          type: 'embedded.create',
          data: tpl as unknown as Record<string, unknown>,
        })
        .catch(() => {
          placingAreas.delete(id);
          if (!disposed) showTemplates();
        });
    }
    for (const id of stored) {
      if (current.has(id)) continue;
      client.sendCommand({ ...target, type: 'embedded.delete', id }).catch(() => {
        if (!disposed) showTemplates();
      });
    }
  };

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
        placingAreas.clear();
        showScene(next);
      } else {
        const pulled = pullScene(canvas, shown, next, 'follow');
        tokenIds = pulled.tokenIds;
        if (pulled.structural) showScene(next);
        else if (shown.templates !== next.templates) showTemplates();
      }
    } finally {
      applying = false;
    }
    if (shown?.tokens !== next.tokens) trackTokens(next);
    shown = next;
    if (tokenIds.length > 0) onTokensChanged?.(tokenIds);
  };

  const offDelta = client.onDelta(sync);
  const offSnapshot = client.onSnapshot(sync);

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

  const offDoor = canvas.doors.on('door:stateChanged', ({ wallId, nextState }) => {
    if (applying || !shown) return;
    void client
      .sendCommand({ type: 'door.toggle', sceneId: shown.id, wallId, state: nextState })
      .catch(() => {
        // Refused (locked door, paused game): show the door as the host has it.
        const wall = client.peekActiveScene()?.walls.find((w) => w.id === wallId);
        if (wall) void canvas.setDoorState(wall.id, wall.ds);
      });
  });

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
    sendTemplates,
    async undoMove() {
      for (let step = steps.pop(); step; step = steps.pop()) {
        // One the host has refused did not happen
        const moves = (await Promise.all(step.moves)).filter((id) => id !== null);
        if (step.sceneId !== shown?.id || moves.length === 0) continue;
        let done = false;
        for (const moveId of moves.reverse()) {
          const sent = client.sendCommand({ type: 'token.undoMove', moveId });
          done = (await sent.then(() => true, () => false)) || done;
        }
        return done;
      }
      return null;
    },
    dispose() {
      disposed = true;
      offDelta();
      offSnapshot();
      offMoved();
      offChanged();
      offDoor();
      offTargets();
      offPings();
      offTexts();
    },
  };
}
