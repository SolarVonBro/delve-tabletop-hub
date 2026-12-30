import {
  CORE_PERMISSIONS_SETTING,
  canControlToken,
  cloneDefault,
  deriveUserPasswordVerifier,
  generateId,
  hasWorldPermission,
  isGamemaster,
  normalizeWorldPermissions,
  settingDocumentId,
  userPasswordProof,
  type AclUser,
  type ActorDocument,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type JournalPageDocument,
  type SceneDocument,
  type TokenDocument,
  type UserRole,
} from '@delve/shared';
import {
  PROTOCOL_VERSION,
  decodeEphemeralMessage,
  decodeStateMessage,
  encodeEphemeralMessage,
  encodeStateMessage,
  type AuthMethod,
  type ClientCommand,
  type ClientCommandAction,
  type EphemeralWireMessage,
  type DocumentRefreshPayload,
  type JournalPageRefreshPayload,
  type SharedImage,
  type SharedSheet,
  type TokenTexts,
  type TradeEvent,
  type UserTargets,
  type LobbyCharacterChoice,
  type LobbyPlayerInfo,
  type MoveWaypoint,
  type StateWireMessage,
  type WireDeltaOp,
  type WorldJoinInfo,
} from '../protocol/index.js';
import type { ConnectionState, PeerLink } from '../transport/index.js';
import { applyWireDeltaOp } from './deltaLog.js';
import { hashSessionPassword } from './hostEngine.js';

/**
 * Probes an already-connected host link for public lobby metadata (world cover, title, system,
 * guest policy, and selectable world users) before the player picks how to sign in.
 * Leaves the `PeerLink` open so `ClientStateEngine.connect(link)` can reuse it directly.
 */
export function probeHostWorldInfo(link: PeerLink, timeoutMs = 8_000): Promise<WorldJoinInfo> {
  return new Promise<WorldJoinInfo>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      unsubFrame();
      unsubState();
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('HOST_TIMEOUT: Host did not respond to world info probe.'));
    }, timeoutMs);

    const unsubFrame = link.onFrame((channel, bytes) => {
      if (settled || channel !== 'state') return;
      try {
        const msg = decodeStateMessage(bytes);
        if (msg.type === 'auth.worldInfo') {
          settled = true;
          cleanup();
          const { type: _t, ...info } = msg;
          resolve(info);
        }
      } catch {
        // Ignore non-state or malformed frames during probe
      }
    });

    const unsubState = link.onStateChange((state, reason) => {
      if (settled) return;
      if (state === 'disconnected' || state === 'failed') {
        settled = true;
        cleanup();
        reject(new Error(reason || 'HOST_OFFLINE: Connection closed before world info arrived.'));
      }
    });

    const ok = link.send(
      'state',
      encodeStateMessage({ type: 'auth.hello', protocolVersion: PROTOCOL_VERSION }),
    );
    if (!ok && !settled) {
      settled = true;
      cleanup();
      reject(new Error('HOST_OFFLINE: Link is not connected.'));
    }
  });
}

export interface ClientAuthConfig {
  displayName: string;
  authMethod: AuthMethod;
  /** World user id when `authMethod === 'user'`. */
  targetUserId?: string;
  /** Password of the chosen world user (answered via PBKDF2 + HMAC challenge, never sent in cleartext). */
  userPassword?: string;
  delveUid?: string;
  /**
   * Answers the host's Delve identity challenge: write `nonce` into your own member record of the host's
   * Delve world (`DelveRepository.writeVttProof`). Without it a `delve` join continues as a guest.
   */
  proveDelveIdentity?: (delveWorldId: string, nonce: string) => Promise<void>;
  email?: string;
  /** Optional session room password (separate from per-user passwords). */
  password?: string;
  preferredRole?: UserRole;
}

export interface ClientStateEngineOptions {
  auth: ClientAuthConfig;
  /** Throttle interval in ms for 30 Hz ephemeral updates (default 33 ms). */
  ephemeralThrottleMs?: number;
  /** Ping keepalive / RTT interval in ms (default 5000 ms; 0 disables auto-ping timer). */
  pingIntervalMs?: number;
}

interface PendingOptimisticMove {
  cmdId: string;
  sceneId: string;
  tokenId: string;
  prevX: number;
  prevY: number;
  prevElevation: number;
  prevRotation: number;
  targetX: number;
  targetY: number;
  targetElevation: number;
  /** Fields sent with the move, as they were before it. */
  prevFields: TokenMoveFields;
}

/** Token fields a drag may change together with the position. */
export type TokenMoveFields = Partial<Pick<TokenDocument, 'movementAction' | 'sort'>>;

/** A token edit the host has not answered yet: it stays visible over older updates from the host. */
interface PendingTokenEdit {
  sceneId: string;
  tokenId: string;
  patch: Record<string, unknown>;
}

/** What this user may do with a token, by the documents and permissions the host sent. */
export interface TokenRights {
  /** Owns the token's actor (or is a game master): may move it and change its state of play. */
  control: boolean;
  configure: boolean;
  delete: boolean;
  create: boolean;
  gamemaster: boolean;
}

export interface ReconcileEvent {
  cmdId: string;
  reason: string;
  code: string;
  sceneId?: string;
  tokenId?: string;
}

/** Result of asking the host for a targeted, freshly filtered journal page. */
export type JournalPageRefreshResult =
  | {
      readonly status: 'updated' | 'unchanged';
      readonly page: JournalPageDocument;
    }
  | {
      readonly status:
        | 'entry-forbidden'
        | 'entry-missing'
        | 'page-forbidden'
        | 'page-missing'
        | 'invalid'
        | 'unavailable';
    };

/** A document check source without its reference, used to ask the host for fresh filtered data. */
export interface DocumentRefreshTarget {
  readonly kind: 'actor' | 'item' | 'embedded-item' | 'token' | 'token-item' | 'chat-message';
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly messageId?: string;
  /** Opaque evicted reference from the clicked check source (never a field path). */
  readonly referenceId?: string;
}

/** Result of asking the host for one freshly filtered actor, item or token. */
export type DocumentRefreshResult =
  | { readonly status: 'updated' | 'unchanged' }
  | {
      readonly status: 'forbidden' | 'missing' | 'invalid' | 'unavailable';
    };

/**
 * Client-Side VTT State Engine with:
 * - Filtered authoritative world mirror + monotonic `lastSeq` tracking.
 * - Optimistic local token movement prediction + smooth reconciliation on reject/divergence.
 * - 30 Hz throttled ephemeral channel sender (`cursor`, `token.drag`, `ruler.preview`, `ping.map`).
 * - Seamless mid-session reconnection (`sync.resume(lastSeq)`) with zero page reloads.
 */
export class ClientStateEngine {
  private readonly auth: ClientAuthConfig;
  private readonly ephemeralThrottleMs: number;
  private readonly pingIntervalMs: number;

  private link: PeerLink | null = null;
  private unsubFrame: (() => void) | null = null;
  private unsubState: (() => void) | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private userId: string | null = null;
  private resumeToken: string | null = null;
  private verifiedDelveUid: string | null = null;
  private role: UserRole | null = null;
  private worldId: string | null = null;
  private worldTitle = '';
  private lastSeq = 0;
  private rttMs = 0;
  private hasInitialSnapshot = false;
  private resumedLastReconnect = false;

  private players: LobbyPlayerInfo[] = [];
  private availableCharacters: LobbyCharacterChoice[] = [];

  private readonly collections = new Map<CoreDocumentType, Map<string, Record<string, unknown>>>();
  private readonly pendingOptimistic = new Map<string, PendingOptimisticMove>();
  private readonly pendingTokenEdits = new Map<string, PendingTokenEdit>();
  private readonly pendingCmdResolvers = new Map<
    string,
    { resolve: (result?: unknown) => void; reject: (err: Error) => void }
  >();
  private readonly lastEphemeralSentAt = new Map<string, number>();

  private welcomeResolver: {
    resolve: (msg: Extract<StateWireMessage, { type: 'auth.welcome' }>) => void;
    reject: (err: Error) => void;
  } | null = null;

  private readonly deltaHooks = new Set<(ops: WireDeltaOp[], seq: number) => void>();
  private readonly snapshotHooks = new Set<(seq: number) => void>();
  private readonly welcomeHooks = new Set<
    (msg: Extract<StateWireMessage, { type: 'auth.welcome' }>) => void
  >();
  private readonly ephemeralHooks = new Set<(msg: EphemeralWireMessage) => void>();
  private readonly stateMsgHooks = new Set<(msg: StateWireMessage) => void>();
  private readonly rosterHooks = new Set<(players: LobbyPlayerInfo[]) => void>();
  private readonly targetHooks = new Set<(targets: UserTargets) => void>();
  private readonly textHooks = new Set<(texts: TokenTexts) => void>();
  private readonly imageHooks = new Set<(image: SharedImage) => void>();
  private readonly sheetHooks = new Set<(sheet: SharedSheet) => void>();
  private readonly tradeHooks = new Set<(event: TradeEvent) => void>();
  /** What the other users at the table target. */
  private readonly targets = new Map<string, UserTargets>();
  private ownTargets: { sceneId: string; tokenIds: string[] } | null = null;
  private readonly reconcileHooks = new Set<(ev: ReconcileEvent) => void>();
  private readonly connectionHooks = new Set<(state: ConnectionState) => void>();

  constructor(options: ClientStateEngineOptions) {
    this.auth = options.auth;
    this.ephemeralThrottleMs = options.ephemeralThrottleMs ?? 33;
    this.pingIntervalMs = options.pingIntervalMs ?? 0;
  }

  getUserId(): string | null {
    return this.userId;
  }

  getRole(): UserRole | null {
    return this.role;
  }

  getWorldId(): string | null {
    return this.worldId;
  }

  getWorldTitle(): string {
    return this.worldTitle;
  }

  getLastSeq(): number {
    return this.lastSeq;
  }

  getRttMs(): number {
    return this.rttMs || this.link?.getMetrics().rttMs || 0;
  }

  didResumeLastReconnect(): boolean {
    return this.resumedLastReconnect;
  }

  getLobbyPlayers(): LobbyPlayerInfo[] {
    return [...this.players];
  }

  getAvailableCharacters(): LobbyCharacterChoice[] {
    return [...this.availableCharacters];
  }

  getDocument<K extends CoreDocumentType>(
    collection: K,
    id: string,
  ): CoreDocumentTypeMap[K] | null {
    const raw = this.collections.get(collection)?.get(id);
    return raw ? (cloneDefault(raw) as CoreDocumentTypeMap[K]) : null;
  }

  listDocuments<K extends CoreDocumentType>(collection: K): CoreDocumentTypeMap[K][] {
    const colMap = this.collections.get(collection);
    if (!colMap) return [];
    const out: CoreDocumentTypeMap[K][] = [];
    for (const doc of colMap.values()) {
      out.push(cloneDefault(doc) as CoreDocumentTypeMap[K]);
    }
    return out;
  }

  /**
   * Attaches a `PeerLink` (initial connect or replacement link after reconnect)
   * and performs authentication + automatic delta catch-up (`sync.resume(lastSeq)`).
   */
  async connect(link: PeerLink): Promise<Extract<StateWireMessage, { type: 'auth.welcome' }>> {
    this.detachCurrentLink();
    this.link = link;

    this.unsubFrame = link.onFrame((channel, bytes) => {
      if (channel === 'state') {
        try {
          this.handleStateMessage(decodeStateMessage(bytes));
        } catch {
          // Ignore corrupted state frame
        }
      } else {
        try {
          const msg = decodeEphemeralMessage(bytes);
          for (const cb of this.ephemeralHooks) cb(msg);
        } catch {
          // Ignore corrupted ephemeral frame
        }
      }
    });

    this.unsubState = link.onStateChange((state) => {
      for (const cb of this.connectionHooks) cb(state);
      if (state === 'connected' && this.hasInitialSnapshot) {
        // Same link came back online after a transient drop -> resume seamlessly!
        void this.sendJoinHandshake();
      }
    });

    if (this.pingIntervalMs > 0) {
      this.pingTimer = setInterval(() => this.sendPing(), this.pingIntervalMs);
    }

    const welcomePromise = new Promise<Extract<StateWireMessage, { type: 'auth.welcome' }>>(
      (resolve, reject) => {
        this.welcomeResolver = { resolve, reject };
      },
    );

    await this.sendJoinHandshake();
    return welcomePromise;
  }

  sendRawStateMessage(msg: StateWireMessage): boolean {
    if (!this.link || this.link.getState() !== 'connected') return false;
    return this.link.send('state', encodeStateMessage(msg));
  }

  sendPing(): boolean {
    return this.sendRawStateMessage({ type: 'ping', t: Date.now() });
  }

  /**
   * Sends a validated command to the host and resolves once acknowledged (or rejects on ACL/error).
   */
  sendCommand<T = void>(action: ClientCommandAction, cmdId = generateId()): Promise<T> {
    if (!this.link || this.link.getState() !== 'connected') {
      return Promise.reject(new Error('Not connected to host'));
    }

    const command: ClientCommand = {
      cmdId,
      clientTime: Date.now(),
      action,
    };

    const promise = new Promise<T>((resolve, reject) => {
      this.pendingCmdResolvers.set(cmdId, { resolve: (result) => resolve(result as T), reject });
    });

    const sent = this.link.send('state', encodeStateMessage({ type: 'cmd', command }));
    if (!sent) {
      this.pendingCmdResolvers.delete(cmdId);
      return Promise.reject(new Error('Failed to transmit command over state channel'));
    }
    return promise;
  }

  /**
   * Asks the host for one journal page filtered for this user. Only that page travels; the local
   * mirror is patched with an embedded op so the workspace refreshes through the normal sink.
   */
  async refreshJournalPage(
    journalEntryId: string,
    pageId: string,
  ): Promise<JournalPageRefreshResult> {
    let answer: JournalPageRefreshPayload | null;
    try {
      answer = await this.sendCommand<JournalPageRefreshPayload | null>({
        type: 'journal.refreshPage',
        journalEntryId,
        pageId,
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      if (text.includes('JOURNAL_ENTRY_FORBIDDEN')) {
        this.dropLocalDocument('JournalEntry', journalEntryId);
        return { status: 'entry-forbidden' };
      }
      if (text.includes('JOURNAL_ENTRY_NOT_FOUND')) {
        this.dropLocalDocument('JournalEntry', journalEntryId);
        return { status: 'entry-missing' };
      }
      if (text.includes('JOURNAL_PAGE_FORBIDDEN')) {
        this.dropLocalPage(journalEntryId, pageId);
        return { status: 'page-forbidden' };
      }
      if (text.includes('JOURNAL_PAGE_NOT_FOUND')) {
        this.dropLocalPage(journalEntryId, pageId);
        return { status: 'page-missing' };
      }
      if (text.includes('INVALID_JOURNAL_PAGE_REF') || text.includes('VALIDATION_FAILED')) {
        return { status: 'invalid' };
      }
      return { status: 'unavailable' };
    }
    const page = answer?.page;
    if (!page || page.id !== pageId) return { status: 'unavailable' };
    const existing = this.collections.get('JournalEntry')?.get(journalEntryId);
    if (!existing) return { status: 'unchanged', page };
    const pages = Array.isArray(existing['pages']) ? (existing['pages'] as unknown[]) : [];
    const previous = pages.find(
      (candidate) =>
        candidate !== null &&
        typeof candidate === 'object' &&
        (candidate as { id?: unknown }).id === pageId,
    );
    if (JSON.stringify(previous) === JSON.stringify(page)) {
      return { status: 'unchanged', page };
    }
    const op: WireDeltaOp = {
      kind: 'embedded.put',
      collection: 'JournalEntry',
      parentId: journalEntryId,
      field: 'pages',
      id: pageId,
      doc: page as unknown as Record<string, unknown>,
    };
    applyWireDeltaOp(this.collections, op);
    for (const cb of this.deltaHooks) cb([op], this.lastSeq);
    return { status: 'updated', page };
  }

  /**
   * Asks the host for one actor, item or token, freshly filtered for this user. The local mirror
   * receives only that document (or loses it when access was revoked), never a full snapshot.
   */
  async refreshDocumentSource(target: DocumentRefreshTarget): Promise<DocumentRefreshResult> {
    let answer: DocumentRefreshPayload | null;
    try {
      answer = await this.sendCommand<DocumentRefreshPayload | null>({
        type: 'document.refresh',
        sourceKind: target.kind,
        ...(target.actorId ? { actorId: target.actorId } : {}),
        ...(target.itemId ? { itemId: target.itemId } : {}),
        ...(target.sceneId ? { sceneId: target.sceneId } : {}),
        ...(target.tokenId ? { tokenId: target.tokenId } : {}),
        ...(target.messageId ? { messageId: target.messageId } : {}),
        ...(target.referenceId ? { referenceId: target.referenceId } : {}),
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      if (text.includes('SOURCE_FORBIDDEN') || text.includes('SOURCE_NOT_FOUND')) {
        this.dropRefreshTarget(target);
        return {
          status: text.includes('SOURCE_FORBIDDEN') ? 'forbidden' : 'missing',
        };
      }
      if (text.includes('INVALID_DOCUMENT_REF') || text.includes('VALIDATION_FAILED')) {
        return { status: 'invalid' };
      }
      return { status: 'unavailable' };
    }
    if (!answer || typeof answer.document !== 'object' || answer.document === null) {
      return { status: 'unavailable' };
    }
    const expectedKind =
      target.kind === 'actor' || target.kind === 'embedded-item'
        ? 'actor'
        : target.kind === 'item'
          ? 'item'
          : target.kind === 'chat-message'
            ? 'chat-message'
            : 'token';
    if (answer.kind !== expectedKind) return { status: 'unavailable' };
    if (answer.kind === 'chat-message') {
      const id = target.messageId ?? '';
      if (!id || answer.messageId !== id || answer.document['id'] !== id) {
        return { status: 'unavailable' };
      }
      const existing = this.collections.get('ChatMessage')?.get(id);
      if (existing && JSON.stringify(existing) === JSON.stringify(answer.document)) {
        return { status: 'unchanged' };
      }
      // The host original keeps its `updatedAt`: a filtered view is a new client document.
      const previousUpdatedAt =
        existing && typeof existing['updatedAt'] === 'number' ? existing['updatedAt'] : 0;
      const doc = {
        ...answer.document,
        updatedAt: Math.max(Date.now(), previousUpdatedAt + 1),
      };
      const op: WireDeltaOp = {
        kind: 'doc.put',
        collection: 'ChatMessage',
        id,
        doc,
      };
      applyWireDeltaOp(this.collections, op);
      for (const cb of this.deltaHooks) cb([op], this.lastSeq);
      return { status: 'updated' };
    }
    if (answer.kind === 'actor') {
      const id = target.actorId ?? '';
      if (!id || answer.document['id'] !== id) return { status: 'unavailable' };
      const existing = this.collections.get('Actor')?.get(id);
      if (existing && JSON.stringify(existing) === JSON.stringify(answer.document)) {
        return { status: 'unchanged' };
      }
      const op: WireDeltaOp = {
        kind: 'doc.put',
        collection: 'Actor',
        id,
        doc: answer.document,
      };
      applyWireDeltaOp(this.collections, op);
      for (const cb of this.deltaHooks) cb([op], this.lastSeq);
      return { status: 'updated' };
    }
    if (answer.kind === 'item') {
      const id = target.itemId ?? '';
      if (!id || answer.document['id'] !== id) return { status: 'unavailable' };
      const existing = this.collections.get('Item')?.get(id);
      if (existing && JSON.stringify(existing) === JSON.stringify(answer.document)) {
        return { status: 'unchanged' };
      }
      const op: WireDeltaOp = {
        kind: 'doc.put',
        collection: 'Item',
        id,
        doc: answer.document,
      };
      applyWireDeltaOp(this.collections, op);
      for (const cb of this.deltaHooks) cb([op], this.lastSeq);
      return { status: 'updated' };
    }
    const sceneId = answer.sceneId ?? target.sceneId ?? '';
    const tokenId = target.tokenId ?? '';
    const documentId = answer.document['id'];
    if (!sceneId || !tokenId || documentId !== tokenId) return { status: 'unavailable' };
    const scene = this.collections.get('Scene')?.get(sceneId);
    const list = Array.isArray(scene?.['tokens']) ? (scene['tokens'] as unknown[]) : [];
    const previous = list.find(
      (entry) =>
        entry !== null && typeof entry === 'object' && (entry as { id?: unknown }).id === tokenId,
    );
    if (previous && JSON.stringify(previous) === JSON.stringify(answer.document)) {
      return { status: 'unchanged' };
    }
    const op: WireDeltaOp = {
      kind: 'embedded.put',
      collection: 'Scene',
      parentId: sceneId,
      field: 'tokens',
      id: tokenId,
      doc: answer.document,
    };
    applyWireDeltaOp(this.collections, op);
    for (const cb of this.deltaHooks) cb([op], this.lastSeq);
    return { status: 'updated' };
  }

  private dropRefreshTarget(target: DocumentRefreshTarget): void {
    if (target.kind === 'actor' || target.kind === 'embedded-item') {
      if (target.actorId) this.dropLocalDocument('Actor', target.actorId);
      return;
    }
    if (target.kind === 'item') {
      if (target.itemId) this.dropLocalDocument('Item', target.itemId);
      return;
    }
    if (target.kind === 'chat-message') {
      if (target.messageId) this.dropLocalDocument('ChatMessage', target.messageId);
      return;
    }
    if (target.sceneId && target.tokenId) {
      this.dropLocalToken(target.sceneId, target.tokenId);
    }
  }

  private dropLocalToken(sceneId: string, tokenId: string): void {
    const scene = this.collections.get('Scene')?.get(sceneId);
    if (!scene) return;
    const tokens = Array.isArray(scene['tokens']) ? (scene['tokens'] as unknown[]) : [];
    if (
      !tokens.some(
        (entry) =>
          entry !== null && typeof entry === 'object' && (entry as { id?: unknown }).id === tokenId,
      )
    ) {
      return;
    }
    const op: WireDeltaOp = {
      kind: 'embedded.delete',
      collection: 'Scene',
      parentId: sceneId,
      field: 'tokens',
      id: tokenId,
    };
    applyWireDeltaOp(this.collections, op);
    for (const cb of this.deltaHooks) cb([op], this.lastSeq);
  }

  private dropLocalDocument(collection: CoreDocumentType, id: string): void {
    const docs = this.collections.get(collection);
    if (!docs?.has(id)) return;
    docs.delete(id);
    const op: WireDeltaOp = { kind: 'doc.delete', collection, id };
    for (const cb of this.deltaHooks) cb([op], this.lastSeq);
  }

  private dropLocalPage(journalEntryId: string, pageId: string): void {
    const existing = this.collections.get('JournalEntry')?.get(journalEntryId);
    if (!existing) return;
    const pages = Array.isArray(existing['pages']) ? (existing['pages'] as unknown[]) : [];
    const present = pages.some(
      (candidate) =>
        candidate !== null &&
        typeof candidate === 'object' &&
        (candidate as { id?: unknown }).id === pageId,
    );
    if (!present) return;
    const op: WireDeltaOp = {
      kind: 'embedded.delete',
      collection: 'JournalEntry',
      parentId: journalEntryId,
      field: 'pages',
      id: pageId,
    };
    applyWireDeltaOp(this.collections, op);
    for (const cb of this.deltaHooks) cb([op], this.lastSeq);
  }

  /**
   * Moves a token optimistically on the local client for instant (< 1 ms) responsiveness,
   * while sending the authoritative `token.move` command to the host.
   * Automatically reconciles smoothly if the host rejects or adjusts the position.
   */
  moveTokenOptimistic(
    sceneId: string,
    tokenId: string,
    x: number,
    y: number,
    elevation?: number,
    rotation?: number,
    waypoints?: readonly MoveWaypoint[],
    fields: TokenMoveFields = {},
  ): Promise<string> {
    const extra: TokenMoveFields = {
      ...(fields.movementAction !== undefined ? { movementAction: fields.movementAction } : {}),
      ...(fields.sort !== undefined ? { sort: fields.sort } : {}),
    };
    // Read the stored scene without copying it (documents here are immutable values).
    const scene = (this.collections.get('Scene')?.get(sceneId) ?? null) as SceneDocument | null;
    const token = scene?.tokens.find((t) => t.id === tokenId);
    const cmdId = generateId();

    if (scene && token) {
      this.pendingOptimistic.set(cmdId, {
        cmdId,
        sceneId,
        tokenId,
        prevX: token.x,
        prevY: token.y,
        prevElevation: token.elevation,
        prevRotation: token.rotation,
        targetX: x,
        targetY: y,
        targetElevation: elevation ?? token.elevation,
        prevFields: {
          ...(extra.movementAction !== undefined ? { movementAction: token.movementAction } : {}),
          ...(extra.sort !== undefined ? { sort: token.sort } : {}),
        },
      });

      const localOp: WireDeltaOp = {
        kind: 'embedded.patch',
        collection: 'Scene',
        parentId: sceneId,
        field: 'tokens',
        id: tokenId,
        diff: {
          x,
          y,
          ...(elevation !== undefined ? { elevation } : {}),
          ...(rotation !== undefined ? { rotation } : {}),
          ...extra,
        },
      };
      applyWireDeltaOp(this.collections, localOp);
      for (const cb of this.deltaHooks) cb([localOp], this.lastSeq);
    }

    if (!this.link || this.link.getState() !== 'connected') {
      return Promise.reject(new Error('Not connected to host'));
    }

    const promise = new Promise<string>((resolve, reject) => {
      this.pendingCmdResolvers.set(cmdId, { resolve: () => resolve(cmdId), reject });
    });

    this.link.send(
      'state',
      encodeStateMessage({
        type: 'cmd',
        command: {
          cmdId,
          clientTime: Date.now(),
          action: {
            type: 'token.move',
            sceneId,
            tokenId,
            x,
            y,
            elevation,
            rotation,
            ...(waypoints ? { waypoints: waypoints.map((p) => ({ ...p })) } : {}),
            ...extra,
          },
        },
      }),
    );

    return promise;
  }

  /**
   * Changes a token of the user's own actor. The change is applied to the local mirror at once and kept
   * on top of host updates until the host answers; a refusal brings back the host's version.
   */
  updateTokenOptimistic(
    sceneId: string,
    tokenId: string,
    patch: Record<string, unknown>,
  ): Promise<void> {
    const cmdId = generateId();
    const sent = this.sendCommand({ type: 'token.update', sceneId, tokenId, patch }, cmdId);
    // Not connected, or an in-memory host that has answered already: nothing to predict.
    if (!this.pendingCmdResolvers.has(cmdId)) return sent;
    const edit: PendingTokenEdit = { sceneId, tokenId, patch: cloneDefault(patch) };
    this.pendingTokenEdits.set(cmdId, edit);
    const op = this.tokenEditOp(edit);
    applyWireDeltaOp(this.collections, op);
    for (const cb of this.deltaHooks) cb([op], this.lastSeq);
    return sent;
  }

  /** What the user may do with `token` (the host checks again on every command). */
  getTokenRights(token: TokenDocument): TokenRights {
    if (!this.userId || this.role === null) {
      return { control: false, configure: false, delete: false, create: false, gamemaster: false };
    }
    const user: AclUser = { id: this.userId, role: this.role };
    const actor = token.actorId
      ? ((this.collections.get('Actor')?.get(token.actorId) ?? null) as ActorDocument | null)
      : null;
    const setting = this.collections
      .get('Setting')
      ?.get(settingDocumentId(CORE_PERMISSIONS_SETTING.namespace, CORE_PERMISSIONS_SETTING.key));
    const matrix = normalizeWorldPermissions(setting?.['value']);
    const control = canControlToken(token, actor, user);
    return {
      control,
      configure: control && hasWorldPermission(user, 'tokenConfigure', matrix),
      delete: control && hasWorldPermission(user, 'tokenDelete', matrix),
      create: control && hasWorldPermission(user, 'tokenCreate', matrix),
      gamemaster: isGamemaster(user),
    };
  }

  /** Whether the GM paused the game. */
  isWorldPaused(): boolean {
    const world = this.worldId ? this.collections.get('World')?.get(this.worldId) : undefined;
    return world?.['paused'] === true;
  }

  /** The clock of the world, in seconds. */
  getWorldTime(): number {
    const world = this.worldId ? this.collections.get('World')?.get(this.worldId) : undefined;
    return Number(world?.['worldTime'] ?? 0);
  }

  private tokenEditOp(edit: PendingTokenEdit): WireDeltaOp {
    return {
      kind: 'embedded.patch',
      collection: 'Scene',
      parentId: edit.sceneId,
      field: 'tokens',
      id: edit.tokenId,
      diff: edit.patch,
    };
  }

  /** Puts unanswered edits back over the tokens the host's update touched. */
  private reapplyTokenEdits(ops: readonly WireDeltaOp[]): void {
    if (this.pendingTokenEdits.size === 0) return;
    const touched = new Set<string>();
    for (const op of ops) {
      if ('field' in op && op.field === 'tokens') touched.add(op.id);
    }
    for (const edit of this.pendingTokenEdits.values()) {
      if (touched.has(edit.tokenId)) applyWireDeltaOp(this.collections, this.tokenEditOp(edit));
    }
  }

  selectCharacter(actorId: string | null): Promise<void> {
    return this.sendCommand({ type: 'user.selectCharacter', actorId });
  }

  /**
   * Sends high-frequency ephemeral messages (`cursor`, `token.drag`, `ruler.preview`, `ping.map`)
   * over the unreliable `ephemeral` channel with automatic 30 Hz throttling for continuous streams.
   */
  sendEphemeral(msg: EphemeralWireMessage, force = false): boolean {
    if (!this.link || this.link.getState() !== 'connected') return false;

    const isContinuous =
      msg.type === 'cursor' || msg.type === 'token.drag' || msg.type === 'ruler.preview';
    if (isContinuous && !force && this.ephemeralThrottleMs > 0) {
      const now = Date.now();
      const key = msg.type === 'token.drag' ? `drag:${msg.tokenId}` : msg.type;
      const last = this.lastEphemeralSentAt.get(key) ?? 0;
      if (now - last < this.ephemeralThrottleMs) {
        return false;
      }
      this.lastEphemeralSentAt.set(key, now);
    }

    return this.link.send('ephemeral', encodeEphemeralMessage(msg));
  }

  private dropTargetsOf(userId: string): void {
    const old = this.targets.get(userId);
    if (!old) return;
    this.targets.delete(userId);
    for (const cb of this.targetHooks) cb({ ...old, tokenIds: [] });
  }

  /** Tells the others what this user targets now. */
  setTargets(sceneId: string, tokenIds: readonly string[]): void {
    this.ownTargets = tokenIds.length > 0 ? { sceneId, tokenIds: [...tokenIds] } : null;
    this.sendTargets(sceneId, tokenIds);
  }

  private sendTargets(sceneId: string, tokenIds: readonly string[]): void {
    this.sendRawStateMessage({
      type: 'user.targets',
      userId: this.userId ?? '',
      color: '',
      sceneId,
      tokenIds: [...tokenIds],
    });
  }

  getUserTargets(): UserTargets[] {
    return [...this.targets.values()];
  }

  onTargets(handler: (targets: UserTargets) => void): () => void {
    this.targetHooks.add(handler);
    return () => this.targetHooks.delete(handler);
  }

  onTokenTexts(handler: (texts: TokenTexts) => void): () => void {
    this.textHooks.add(handler);
    return () => this.textHooks.delete(handler);
  }

  onImageShown(handler: (image: SharedImage) => void): () => void {
    this.imageHooks.add(handler);
    return () => this.imageHooks.delete(handler);
  }

  onSheetShown(handler: (sheet: SharedSheet) => void): () => void {
    this.sheetHooks.add(handler);
    return () => this.sheetHooks.delete(handler);
  }

  onTradeEvent(handler: (event: TradeEvent) => void): () => void {
    this.tradeHooks.add(handler);
    return () => this.tradeHooks.delete(handler);
  }

  onDelta(handler: (ops: WireDeltaOp[], seq: number) => void): () => void {
    this.deltaHooks.add(handler);
    return () => this.deltaHooks.delete(handler);
  }

  onSnapshot(handler: (seq: number) => void): () => void {
    this.snapshotHooks.add(handler);
    return () => this.snapshotHooks.delete(handler);
  }

  /** Called for every `auth.welcome` (initial join and each seamless resume/reconnect). */
  onWelcome(
    handler: (msg: Extract<StateWireMessage, { type: 'auth.welcome' }>) => void,
  ): () => void {
    this.welcomeHooks.add(handler);
    return () => this.welcomeHooks.delete(handler);
  }

  onEphemeral(handler: (msg: EphemeralWireMessage) => void): () => void {
    this.ephemeralHooks.add(handler);
    return () => this.ephemeralHooks.delete(handler);
  }

  onStateMessage(handler: (msg: StateWireMessage) => void): () => void {
    this.stateMsgHooks.add(handler);
    return () => this.stateMsgHooks.delete(handler);
  }

  onRosterChange(handler: (players: LobbyPlayerInfo[]) => void): () => void {
    this.rosterHooks.add(handler);
    return () => this.rosterHooks.delete(handler);
  }

  onReconcile(handler: (ev: ReconcileEvent) => void): () => void {
    this.reconcileHooks.add(handler);
    return () => this.reconcileHooks.delete(handler);
  }

  onConnectionChange(handler: (state: ConnectionState) => void): () => void {
    this.connectionHooks.add(handler);
    return () => this.connectionHooks.delete(handler);
  }

  getActiveScene(): SceneDocument | null {
    const scenes = this.listDocuments('Scene');
    return scenes.find((s) => s.active) ?? scenes[0] ?? null;
  }

  /**
   * The active scene as stored, no copy. Read-only: every update stores a new version that shares its
   * unchanged tokens and walls with the previous one, so a renderer can diff versions by reference.
   */
  peekActiveScene(): Readonly<SceneDocument> | null {
    const scenes = this.collections.get('Scene');
    if (!scenes) return null;
    let first: SceneDocument | null = null;
    for (const doc of scenes.values()) {
      const scene = doc as SceneDocument;
      if (scene.active) return scene;
      first ??= scene;
    }
    return first;
  }

  dispose(): void {
    this.detachCurrentLink();
    for (const pending of this.pendingCmdResolvers.values()) {
      pending.reject(new Error('ClientStateEngine disposed'));
    }
    this.pendingCmdResolvers.clear();
    this.pendingOptimistic.clear();
    this.pendingTokenEdits.clear();
  }

  private detachCurrentLink(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.unsubFrame?.();
    this.unsubState?.();
    this.unsubFrame = null;
    this.unsubState = null;
  }

  private async answerDelveChallenge(delveWorldId: string, nonce: string): Promise<void> {
    let ok = false;
    if (this.auth.proveDelveIdentity) {
      try {
        await this.auth.proveDelveIdentity(delveWorldId, nonce);
        ok = true;
      } catch {
        ok = false;
      }
    }
    this.link?.send('state', encodeStateMessage({ type: 'auth.delveProof', ok }));
  }

  private async answerUserChallenge(worldId: string, userId: string, nonce: string): Promise<void> {
    let proof = '';
    if (this.auth.userPassword !== undefined) {
      try {
        const verifier = await deriveUserPasswordVerifier(this.auth.userPassword, worldId, userId);
        proof = userPasswordProof(verifier, nonce);
      } catch {
        proof = '';
      }
    }
    this.link?.send('state', encodeStateMessage({ type: 'auth.userProof', proof }));
  }

  /** Delve account the host verified for this player (`null` = joined as a guest). */
  getVerifiedDelveUid(): string | null {
    return this.verifiedDelveUid;
  }

  private async sendJoinHandshake(): Promise<void> {
    if (!this.link) return;
    const passwordHash = this.auth.password
      ? await hashSessionPassword(this.auth.password)
      : undefined;

    this.link.send(
      'state',
      encodeStateMessage({
        type: 'auth.join',
        protocolVersion: PROTOCOL_VERSION,
        displayName: this.auth.displayName,
        authMethod: this.auth.authMethod,
        targetUserId: this.auth.targetUserId,
        delveUid: this.auth.delveUid,
        email: this.auth.email,
        passwordHash,
        resumeUserId: this.userId ?? undefined,
        resumeToken: this.resumeToken ?? undefined,
        lastSeq: this.hasInitialSnapshot ? this.lastSeq : undefined,
        preferredRole: this.auth.preferredRole,
      }),
    );
  }

  private handleStateMessage(msg: StateWireMessage): void {
    switch (msg.type) {
      case 'pong':
        this.rttMs = Math.max(0, Math.round(Date.now() - msg.t));
        return;

      case 'ping':
        // The host measures this player's round trip with its own clock.
        this.sendRawStateMessage({ type: 'pong', t: msg.t, serverTime: Date.now() });
        return;

      case 'auth.delveChallenge':
        void this.answerDelveChallenge(msg.delveWorldId, msg.nonce);
        return;
      case 'auth.userChallenge':
        void this.answerUserChallenge(msg.worldId, msg.userId, msg.nonce);
        return;
      case 'auth.welcome':
        this.userId = msg.userId;
        this.resumeToken = msg.resumeToken ?? null;
        this.verifiedDelveUid = msg.verifiedDelveUid ?? null;
        this.role = msg.role;
        this.worldId = msg.worldId;
        this.worldTitle = msg.worldTitle;
        this.resumedLastReconnect = msg.resumed;
        this.players = msg.players;
        this.availableCharacters = msg.availableCharacters;
        if (this.welcomeResolver) {
          const r = this.welcomeResolver;
          this.welcomeResolver = null;
          r.resolve(msg);
        }
        for (const cb of this.rosterHooks) cb(this.players);
        // The host forgets a user's targets when the connection drops.
        for (const { userId } of this.getUserTargets()) this.dropTargetsOf(userId);
        if (this.ownTargets) this.sendTargets(this.ownTargets.sceneId, this.ownTargets.tokenIds);
        for (const cb of this.welcomeHooks) cb(msg);
        return;

      case 'user.targets': {
        const { userId, color, sceneId, tokenIds } = msg;
        if (tokenIds.length === 0) {
          this.dropTargetsOf(userId);
          return;
        }
        const targets = { userId, color, sceneId, tokenIds };
        this.targets.set(userId, targets);
        for (const cb of this.targetHooks) cb(targets);
        return;
      }

      case 'token.texts': {
        const { sceneId, tokenId, entries } = msg;
        for (const cb of this.textHooks) cb({ sceneId, tokenId, entries });
        return;
      }

      case 'image.show':
        for (const cb of this.imageHooks) cb({ src: String(msg.src), title: String(msg.title) });
        return;

      case 'sheet.show':
        for (const cb of this.sheetHooks) {
          cb({
            documentType: msg.documentType === 'JournalEntry' ? 'JournalEntry' : 'Actor',
            documentId: String(msg.documentId),
            ...(typeof msg.tab === 'string' ? { tab: msg.tab } : {}),
          });
        }
        return;

      case 'trade.event':
        for (const cb of this.tradeHooks) cb(msg.event);
        return;

      case 'auth.error':
        if (this.welcomeResolver) {
          const r = this.welcomeResolver;
          this.welcomeResolver = null;
          r.reject(new Error(`${msg.code}: ${msg.message}`));
        }
        return;

      case 'lobby.players':
        this.players = msg.players;
        if (msg.availableCharacters) {
          this.availableCharacters = msg.availableCharacters;
        }
        for (const cb of this.rosterHooks) cb(this.players);
        return;

      case 'snapshot':
        this.collections.clear();
        for (const [col, docs] of Object.entries(msg.collections)) {
          const map = new Map<string, Record<string, unknown>>();
          for (const doc of docs ?? []) {
            if (typeof doc['id'] === 'string') {
              map.set(doc['id'], cloneDefault(doc));
            }
          }
          this.collections.set(col as CoreDocumentType, map);
        }
        this.lastSeq = msg.seq;
        this.hasInitialSnapshot = true;
        this.pendingOptimistic.clear();
        this.pendingTokenEdits.clear();
        for (const cb of this.snapshotHooks) cb(msg.seq);
        return;

      case 'delta.batch': {
        for (const op of msg.ops) {
          applyWireDeltaOp(this.collections, op);
        }
        this.lastSeq = Math.max(this.lastSeq, msg.toSeq);

        if (msg.ackCmdIds) {
          for (const cmdId of msg.ackCmdIds) {
            this.pendingOptimistic.delete(cmdId);
            this.pendingTokenEdits.delete(cmdId);
            const resolver = this.pendingCmdResolvers.get(cmdId);
            if (resolver) {
              this.pendingCmdResolvers.delete(cmdId);
              resolver.resolve();
            }
          }
        }
        this.reapplyTokenEdits(msg.ops);
        for (const cb of this.deltaHooks) cb(msg.ops, this.lastSeq);
        return;
      }

      case 'cmd.ack': {
        this.pendingOptimistic.delete(msg.cmdId);
        this.pendingTokenEdits.delete(msg.cmdId);
        const resolver = this.pendingCmdResolvers.get(msg.cmdId);
        if (resolver) {
          this.pendingCmdResolvers.delete(msg.cmdId);
          resolver.resolve(msg.result);
        }
        return;
      }

      case 'cmd.reject': {
        const opt = this.pendingOptimistic.get(msg.cmdId);
        this.pendingOptimistic.delete(msg.cmdId);
        this.pendingTokenEdits.delete(msg.cmdId);

        if (msg.correction) {
          applyWireDeltaOp(this.collections, msg.correction);
          this.reapplyTokenEdits([msg.correction]);
          for (const cb of this.deltaHooks) cb([msg.correction], this.lastSeq);
        } else if (opt) {
          const rollbackOp: WireDeltaOp = {
            kind: 'embedded.patch',
            collection: 'Scene',
            parentId: opt.sceneId,
            field: 'tokens',
            id: opt.tokenId,
            diff: {
              x: opt.prevX,
              y: opt.prevY,
              elevation: opt.prevElevation,
              rotation: opt.prevRotation,
              ...opt.prevFields,
            },
          };
          applyWireDeltaOp(this.collections, rollbackOp);
          for (const cb of this.deltaHooks) cb([rollbackOp], this.lastSeq);
        }

        for (const cb of this.reconcileHooks) {
          cb({
            cmdId: msg.cmdId,
            code: msg.code,
            reason: msg.message,
            sceneId: opt?.sceneId,
            tokenId: opt?.tokenId,
          });
        }

        const resolver = this.pendingCmdResolvers.get(msg.cmdId);
        if (resolver) {
          this.pendingCmdResolvers.delete(msg.cmdId);
          resolver.reject(new Error(`${msg.code}: ${msg.message}`));
        }
        return;
      }

      default:
        // Forward asset messages and extensions
        for (const cb of this.stateMsgHooks) cb(msg);
        return;
    }
  }
}
