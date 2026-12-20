import type { DoorController, TokenManager } from '@delve/engine';
import type { SceneDocument, TokenDocument, WallDocument } from '@delve/shared';

/**
 * Keeps the canvas and a multiplayer session in step, both ways:
 *
 * - session → canvas: token moves (animated), tokens appearing / disappearing (the host's filter decides
 *   what a player sees), token changes, door states, and on a player's screen the whole scene when the GM
 *   shows another one or edits its walls, lights or map;
 * - canvas → session: moves the local person made by dragging, door use, and on the GM's side hiding,
 *   revealing, rotating and raising tokens.
 *
 * Diffs rely on the session's structural sharing: an unchanged token or wall is the same object in the
 * next version of the scene, so the work per update is proportional to what changed.
 */

/** The part of the canvas engine the bridge drives (VttCanvasEngine satisfies it). */
export interface BridgeCanvas {
  readonly tokens: Pick<
    TokenManager,
    'getToken' | 'upsertToken' | 'removeToken' | 'moveToken' | 'on'
  >;
  readonly doors: Pick<DoorController, 'on'>;
  setDoorState(wallId: string, ds: WallDocument['ds']): Promise<boolean>;
}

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
  ): Promise<void>;
  sendCommand(action: {
    type: 'door.toggle';
    sceneId: string;
    wallId: string;
    state?: 'closed' | 'open' | 'locked';
  }): Promise<void>;
}

export interface SessionCanvasBridge {
  /** Takes the session's current scene as what the canvas shows (after the canvas loaded a scene). */
  resync(): void;
  dispose(): void;
}

const REMOTE_MOVE_MS = 150;
/** Token fields only the GM changes from the canvas; positions travel through `tokens:moved`. */
const GM_TOKEN_FIELDS = ['hidden', 'elevation', 'rotation'] as const;
const GM_TOKEN_REASONS = new Set(['hidden', 'elevation', 'rotate']);

/** Scene fields that do not require reloading the canvas when they change. */
const LIVE_SCENE_FIELDS = new Set([
  'tokens',
  'walls',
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
}

/**
 * Applies the difference between two versions of the same scene to the canvas. `full` also applies
 * non-positional token changes (a player's screen follows everything); the GM's canvas is the source of
 * those changes and only takes positions and door states that players caused.
 */
function pullScene(
  canvas: BridgeCanvas,
  prev: SceneDocument,
  next: SceneDocument,
  full: boolean,
): PullResult {
  let structural = !onlyFieldsDiffer(
    prev as unknown as Record<string, unknown>,
    next as unknown as Record<string, unknown>,
    LIVE_SCENE_FIELDS,
  );

  if (prev.tokens !== next.tokens) {
    const before = new Map(prev.tokens.map((t) => [t.id, t]));
    for (const token of next.tokens) {
      const old = before.get(token.id);
      before.delete(token.id);
      if (old === token) continue;
      const current = canvas.tokens.getToken(token.id);
      if (!current) {
        if (full) canvas.tokens.upsertToken(token);
        continue;
      }
      const positional =
        !old ||
        onlyFieldsDiffer(
          old as unknown as Record<string, unknown>,
          token as unknown as Record<string, unknown>,
          POSITION,
        );
      if (positional || !full) {
        if (current.x !== token.x || current.y !== token.y) {
          const moved = canvas.tokens.moveToken(token.id, token.x, token.y, {
            animate: true,
            durationMs: REMOTE_MOVE_MS,
            snap: false,
          });
          if (!moved && full) canvas.tokens.upsertToken(token);
        }
        if (!full) continue;
      }
      if (!positional) canvas.tokens.upsertToken(token);
    }
    if (full) for (const id of before.keys()) canvas.tokens.removeToken(id);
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
  return { structural };
}

/**
 * GM side: players' moves and door use show up on the GM's canvas; the GM's own moves, door use and
 * token visibility go to the host, which filters and broadcasts them.
 */
export function bindHostToCanvas(options: {
  host: BridgeHost;
  canvas: BridgeCanvas;
  getSceneId: () => string | null;
}): SessionCanvasBridge {
  const { host, canvas, getSceneId } = options;
  let shown: SceneDocument | null = null;
  let applying = false;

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
      applying = true;
      try {
        pullScene(canvas, shown, next, false);
      } finally {
        applying = false;
      }
    }
    shown = next;
  });

  const offMoved = canvas.tokens.on('tokens:moved', ({ moves }) => {
    const id = getSceneId();
    if (applying || !id || moves.length === 0) return;
    host.patchTokensAsHost(
      id,
      moves.map((m) => ({ id: m.id, patch: { x: m.toX, y: m.toY } })),
    );
  });

  const offChanged = canvas.tokens.on('tokens:changed', ({ reason }) => {
    const id = getSceneId();
    if (applying || !id || !GM_TOKEN_REASONS.has(reason)) return;
    const scene = host.peekDocument('Scene', id);
    if (!scene) return;
    const patches: { id: string; patch: Partial<TokenDocument> }[] = [];
    for (const token of scene.tokens) {
      const current = canvas.tokens.getToken(token.id);
      if (!current) continue;
      const patch: Partial<TokenDocument> = {};
      let changed = false;
      for (const field of GM_TOKEN_FIELDS) {
        if (current[field] !== token[field]) {
          (patch as Record<string, unknown>)[field] = current[field];
          changed = true;
        }
      }
      if (changed) patches.push({ id: token.id, patch });
    }
    if (patches.length) host.patchTokensAsHost(id, patches);
  });

  const offDoor = canvas.doors.on('door:stateChanged', ({ wallId, nextState }) => {
    const id = getSceneId();
    if (applying || !id) return;
    host.setDoorStateAsHost(id, wallId, nextState);
  });

  return {
    resync: peekShown,
    dispose() {
      offMutation();
      offMoved();
      offChanged();
      offDoor();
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
  /** Loads a whole scene into the canvas and the surrounding UI (levels, darkness, fog...). */
  showScene: (scene: SceneDocument) => void;
}): SessionCanvasBridge {
  const { client, canvas, showScene } = options;
  let shown: SceneDocument | null = null;
  let applying = false;

  const sync = (): void => {
    const next = client.peekActiveScene() as SceneDocument | null;
    if (!next || next === shown) return;
    applying = true;
    try {
      if (!shown || shown.id !== next.id) {
        showScene(next);
      } else if (pullScene(canvas, shown, next, true).structural) {
        showScene(next);
      }
    } finally {
      applying = false;
    }
    shown = next;
  };

  const offDelta = client.onDelta(sync);
  const offSnapshot = client.onSnapshot(sync);

  const offMoved = canvas.tokens.on('tokens:moved', ({ moves }) => {
    if (applying || !shown) return;
    for (const move of moves) {
      void client.moveTokenOptimistic(shown.id, move.id, move.toX, move.toY).catch(() => {});
    }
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

  return {
    resync() {
      shown = null;
      sync();
    },
    dispose() {
      offDelta();
      offSnapshot();
      offMoved();
      offDoor();
    },
  };
}
