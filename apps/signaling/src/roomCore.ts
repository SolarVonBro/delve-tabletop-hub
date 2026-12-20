import {
  buildJoinUrl,
  generateOpaqueToken,
  generateRoomCode,
  normalizeRoomCode,
} from './roomCode.js';
import {
  resolveIceConfig,
  type IceConfigBundle,
  type TurnBrokerConfig,
} from './turnCredentials.js';
import { HEARTBEAT_PING, HEARTBEAT_PONG } from './constants.js';

/**
 * Signaling wire messages exchanged strictly for WebRTC handshake, ICE/TURN config,
 * and optional stateless fallback relay frames.
 * ZERO game documents, chat logs, or binary assets are ever persisted here.
 */
export type SignalingClientMessage =
  | {
      type: 'host.register';
      roomCode?: string;
      hostToken?: string;
      worldTitle?: string;
      hasPassword?: boolean;
      lanUrl?: string | null;
      maxPeers?: number;
    }
  | {
      type: 'peer.join';
      roomCode: string;
      peerId?: string;
      displayName?: string;
      /**
       * The peer lost its direct link and wants a fresh one: the host drops the old
       * WebRTC link for this peer even if it still looks connected on its side.
       */
      renegotiate?: boolean;
    }
  | {
      type: 'signal.offer';
      targetPeerId: string;
      sdp: string;
    }
  | {
      type: 'signal.answer';
      targetPeerId: string;
      sdp: string;
    }
  | {
      type: 'signal.ice';
      targetPeerId: string;
      candidate: Record<string, unknown> | null;
    }
  | {
      type: 'relay.frame';
      targetPeerId: string;
      channel: 'state' | 'ephemeral';
      payloadBase64: string;
    }
  | {
      type: 'ice.refresh';
    }
  | {
      type: 'ping';
      t: number;
    };

export type SignalingServerMessage =
  | {
      type: 'host.registered';
      roomCode: string;
      hostToken: string;
      joinUrl: string;
      ice: IceConfigBundle;
      resumed: boolean;
    }
  | {
      type: 'peer.joined';
      roomCode: string;
      peerId: string;
      hostOnline: boolean;
      worldTitle: string;
      hasPassword: boolean;
      lanUrl: string | null;
      ice: IceConfigBundle;
    }
  | {
      type: 'room.peerJoined';
      peerId: string;
      displayName: string;
      renegotiate?: true;
    }
  | {
      type: 'room.peerLeft';
      peerId: string;
      reason: string;
    }
  | {
      type: 'room.hostStatus';
      online: boolean;
    }
  | {
      type: 'signal.offer';
      fromPeerId: string;
      sdp: string;
    }
  | {
      type: 'signal.answer';
      fromPeerId: string;
      sdp: string;
    }
  | {
      type: 'signal.ice';
      fromPeerId: string;
      candidate: Record<string, unknown> | null;
    }
  | {
      type: 'relay.frame';
      fromPeerId: string;
      channel: 'state' | 'ephemeral';
      payloadBase64: string;
    }
  | {
      type: 'ice.config';
      ice: IceConfigBundle;
    }
  | {
      type: 'pong';
      t: number;
      serverTime: number;
    }
  | {
      type: 'error';
      code:
        | 'INVALID_JSON'
        | 'INVALID_ROOM_CODE'
        | 'ROOM_NOT_FOUND'
        | 'ROOM_FULL'
        | 'HOST_EXISTS'
        | 'HOST_OFFLINE'
        | 'NOT_REGISTERED'
        | 'TARGET_NOT_FOUND'
        | 'PAYLOAD_TOO_LARGE';
      message: string;
    };

export interface SignalingSocketSink {
  send(data: string): void;
  close?(code?: number, reason?: string): void;
  /** Cloudflare hibernatable WebSocket attachment (survives the Durable Object being evicted). */
  serializeAttachment?(value: unknown): void;
  deserializeAttachment?(): unknown;
}

export interface SignalingRoomOptions {
  publicClientUrl?: string;
  turnConfig?: TurnBrokerConfig;
  defaultMaxPeers?: number;
  maxRelayFrameBytes?: number;
  nowMs?: () => number;
  /** Room code this instance serves (the Durable Object is addressed by it). */
  boundRoomCode?: string | null;
}

/** Room facts every registered socket carries, so a woken-up room can rebuild itself. */
interface PersistedRoomMeta {
  roomCode: string;
  hostToken: string | null;
  worldTitle: string;
  hasPassword: boolean;
  lanUrl: string | null;
  maxPeers: number;
}

interface PersistedSocketMeta {
  v: 1;
  id: string;
  role: 'host' | 'peer';
  displayName: string;
  joinedAt: number;
  room: PersistedRoomMeta;
}

function isPersistedSocketMeta(value: unknown): value is PersistedSocketMeta {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<PersistedSocketMeta>;
  return (
    v.v === 1 &&
    typeof v.id === 'string' &&
    (v.role === 'host' || v.role === 'peer') &&
    typeof v.displayName === 'string' &&
    !!v.room &&
    typeof v.room.roomCode === 'string'
  );
}

interface ConnectedSocketMeta {
  id: string;
  role: 'host' | 'peer';
  displayName: string;
  sink: SignalingSocketSink;
  joinedAt: number;
}

export interface SignalingRoomStats {
  roomCode: string | null;
  hostOnline: boolean;
  peerCount: number;
  storedGameBytes: 0;
}

const DEFAULT_MAX_PEERS = 24;
const DEFAULT_MAX_RELAY_BYTES = 256 * 1024; // 256 KB max single stateless relay frame

/**
 * Pure, in-memory signaling room state machine shared between the Cloudflare Durable Object
 * and headless Node tests. Keeps zero persistent game data or assets.
 */
export class SignalingRoomCore {
  private readonly publicClientUrl: string;
  private readonly turnConfig: TurnBrokerConfig;
  private readonly defaultMaxPeers: number;
  private readonly maxRelayFrameBytes: number;
  private readonly nowMs: () => number;

  private boundRoomCode: string | null = null;
  private roomCode: string | null = null;
  private hostToken: string | null = null;
  private worldTitle = '';
  private hasPassword = false;
  private lanUrl: string | null = null;
  private maxPeers: number;

  private hostSocket: ConnectedSocketMeta | null = null;
  private readonly peers = new Map<string, ConnectedSocketMeta>();
  private readonly socketIndex = new Map<SignalingSocketSink, ConnectedSocketMeta>();

  constructor(options: SignalingRoomOptions = {}) {
    this.publicClientUrl = options.publicClientUrl ?? 'https://play.delve.app';
    this.turnConfig = options.turnConfig ?? {};
    this.defaultMaxPeers = options.defaultMaxPeers ?? DEFAULT_MAX_PEERS;
    this.maxPeers = this.defaultMaxPeers;
    this.maxRelayFrameBytes = options.maxRelayFrameBytes ?? DEFAULT_MAX_RELAY_BYTES;
    this.nowMs = options.nowMs ?? (() => Date.now());
    if (options.boundRoomCode) this.bindRoomCode(options.boundRoomCode);
  }

  /**
   * Fixes the code this room answers to (taken from the connection URL). A host may not
   * register a different code here, so two rooms can never share one Durable Object.
   */
  bindRoomCode(code: string | null | undefined): void {
    if (this.boundRoomCode || !code) return;
    const normalized = normalizeRoomCode(code);
    if (normalized) this.boundRoomCode = normalized;
  }

  /**
   * Rebuilds the room from the attachments of sockets that are still open after the
   * Durable Object was evicted (WebSocket Hibernation keeps sockets, not memory).
   */
  rehydrate(sockets: Iterable<SignalingSocketSink>): void {
    let room: PersistedRoomMeta | null = null;
    let fromHost = false;
    for (const sink of sockets) {
      let raw: unknown;
      try {
        raw = sink.deserializeAttachment?.();
      } catch {
        raw = null;
      }
      if (!isPersistedSocketMeta(raw)) continue;
      const meta: ConnectedSocketMeta = {
        id: raw.id,
        role: raw.role,
        displayName: raw.displayName,
        sink,
        joinedAt: raw.joinedAt,
      };
      this.socketIndex.set(sink, meta);
      if (raw.role === 'host') {
        this.hostSocket = meta;
        room = raw.room;
        fromHost = true;
      } else {
        this.peers.set(raw.id, meta);
        if (!fromHost) room = raw.room;
      }
    }
    if (room) {
      this.boundRoomCode ??= room.roomCode;
      this.roomCode = room.roomCode;
      this.hostToken = room.hostToken;
      this.worldTitle = room.worldTitle;
      this.hasPassword = room.hasPassword;
      this.lanUrl = room.lanUrl;
      this.maxPeers = room.maxPeers;
    }
  }

  private roomMeta(): PersistedRoomMeta | null {
    if (!this.roomCode) return null;
    return {
      roomCode: this.roomCode,
      hostToken: this.hostToken,
      worldTitle: this.worldTitle,
      hasPassword: this.hasPassword,
      lanUrl: this.lanUrl,
      maxPeers: this.maxPeers,
    };
  }

  private persist(meta: ConnectedSocketMeta): void {
    const room = this.roomMeta();
    if (!room || !meta.sink.serializeAttachment) return;
    const value: PersistedSocketMeta = {
      v: 1,
      id: meta.id,
      role: meta.role,
      displayName: meta.displayName,
      joinedAt: meta.joinedAt,
      room,
    };
    try {
      meta.sink.serializeAttachment(value);
    } catch {
      // Attachment too large or socket closing: the room still works until eviction.
    }
  }

  private persistAll(): void {
    if (this.hostSocket) this.persist(this.hostSocket);
    for (const peer of this.peers.values()) this.persist(peer);
  }

  getStats(): SignalingRoomStats {
    return {
      roomCode: this.roomCode,
      hostOnline: this.hostSocket !== null,
      peerCount: this.peers.size,
      storedGameBytes: 0,
    };
  }

  private sendMsg(sink: SignalingSocketSink, msg: SignalingServerMessage): void {
    try {
      sink.send(JSON.stringify(msg));
    } catch {
      // Socket already closing; cleanup happens via handleDisconnect
    }
  }

  async handleRawMessage(sink: SignalingSocketSink, raw: string): Promise<void> {
    if (raw === HEARTBEAT_PING) {
      // Cloudflare answers this itself (auto-response); this covers local runs and tests.
      sink.send(HEARTBEAT_PONG);
      return;
    }
    let parsed: SignalingClientMessage;
    try {
      parsed = JSON.parse(raw) as SignalingClientMessage;
    } catch {
      this.sendMsg(sink, {
        type: 'error',
        code: 'INVALID_JSON',
        message: 'Malformed JSON signaling frame.',
      });
      return;
    }
    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      this.sendMsg(sink, {
        type: 'error',
        code: 'INVALID_JSON',
        message: 'Missing signaling message type.',
      });
      return;
    }
    await this.handleMessage(sink, parsed);
  }

  async handleMessage(sink: SignalingSocketSink, msg: SignalingClientMessage): Promise<void> {
    switch (msg.type) {
      case 'ping':
        this.sendMsg(sink, { type: 'pong', t: msg.t, serverTime: this.nowMs() });
        return;

      case 'host.register':
        await this.handleHostRegister(sink, msg);
        return;

      case 'peer.join':
        await this.handlePeerJoin(sink, msg);
        return;

      case 'ice.refresh': {
        const meta = this.socketIndex.get(sink);
        if (!meta) {
          this.sendMsg(sink, {
            type: 'error',
            code: 'NOT_REGISTERED',
            message: 'Register as host or join as peer before requesting ICE credentials.',
          });
          return;
        }
        const ice = await resolveIceConfig(this.turnConfig, meta.id);
        this.sendMsg(sink, { type: 'ice.config', ice });
        return;
      }

      case 'signal.offer':
      case 'signal.answer':
      case 'signal.ice':
      case 'relay.frame':
        this.routePeerSignal(sink, msg);
        return;
    }
  }

  handleDisconnect(sink: SignalingSocketSink, reason = 'disconnect'): void {
    const meta = this.socketIndex.get(sink);
    if (!meta) return;
    this.socketIndex.delete(sink);

    if (meta.role === 'host') {
      if (this.hostSocket?.sink === sink) {
        this.hostSocket = null;
        for (const peer of this.peers.values()) {
          this.sendMsg(peer.sink, { type: 'room.hostStatus', online: false });
        }
      }
      return;
    }

    const existing = this.peers.get(meta.id);
    if (existing?.sink === sink) {
      this.peers.delete(meta.id);
      if (this.hostSocket) {
        this.sendMsg(this.hostSocket.sink, {
          type: 'room.peerLeft',
          peerId: meta.id,
          reason,
        });
      }
    }
  }

  private async handleHostRegister(
    sink: SignalingSocketSink,
    msg: Extract<SignalingClientMessage, { type: 'host.register' }>,
  ): Promise<void> {
    const requestedCode = msg.roomCode ? normalizeRoomCode(msg.roomCode) : null;
    if (msg.roomCode && !requestedCode) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'INVALID_ROOM_CODE',
        message: 'Room code must follow format DLV-XXXX.',
      });
      return;
    }
    if (this.boundRoomCode && requestedCode && requestedCode !== this.boundRoomCode) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'INVALID_ROOM_CODE',
        message: `This connection serves room ${this.boundRoomCode}; connect to /ws/${requestedCode} instead.`,
      });
      return;
    }

    const isResume =
      this.roomCode !== null &&
      this.hostToken !== null &&
      msg.hostToken !== undefined &&
      msg.hostToken === this.hostToken;

    if (this.hostSocket !== null && this.hostSocket.sink !== sink && !isResume) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'HOST_EXISTS',
        message: 'This room already has an active host.',
      });
      return;
    }

    if (isResume && this.hostSocket && this.hostSocket.sink !== sink) {
      this.socketIndex.delete(this.hostSocket.sink);
      this.hostSocket.sink.close?.(4001, 'Replaced by resumed host');
    }

    if (!isResume) {
      this.roomCode = this.boundRoomCode ?? requestedCode ?? this.roomCode ?? generateRoomCode();
      this.hostToken = generateOpaqueToken(16);
    }

    this.worldTitle = (msg.worldTitle ?? this.worldTitle ?? 'Delve VTT').slice(0, 120);
    this.hasPassword = Boolean(msg.hasPassword);
    this.lanUrl = msg.lanUrl ?? null;
    this.maxPeers = Math.max(1, Math.min(64, msg.maxPeers ?? this.defaultMaxPeers));

    const meta: ConnectedSocketMeta = {
      id: 'host',
      role: 'host',
      displayName: 'Host',
      sink,
      joinedAt: this.nowMs(),
    };
    this.hostSocket = meta;
    this.socketIndex.set(sink, meta);
    this.persistAll();

    const ice = await resolveIceConfig(this.turnConfig, `host-${this.roomCode}`);
    this.sendMsg(sink, {
      type: 'host.registered',
      roomCode: this.roomCode!,
      hostToken: this.hostToken!,
      joinUrl: buildJoinUrl(this.publicClientUrl, this.roomCode!),
      ice,
      resumed: isResume,
    });

    // Notify already-waiting peers that host is online and inform host about them
    for (const peer of this.peers.values()) {
      this.sendMsg(peer.sink, { type: 'room.hostStatus', online: true });
      this.sendMsg(sink, {
        type: 'room.peerJoined',
        peerId: peer.id,
        displayName: peer.displayName,
      });
    }
  }

  private async handlePeerJoin(
    sink: SignalingSocketSink,
    msg: Extract<SignalingClientMessage, { type: 'peer.join' }>,
  ): Promise<void> {
    const code = normalizeRoomCode(msg.roomCode);
    if (!code) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'INVALID_ROOM_CODE',
        message: 'Invalid room code.',
      });
      return;
    }

    if (!this.roomCode || this.roomCode !== code) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: `Session ${code} was not found or has closed.`,
      });
      return;
    }

    const peerId =
      msg.peerId && /^[A-Za-z0-9_-]{4,48}$/.test(msg.peerId)
        ? msg.peerId
        : `peer_${generateOpaqueToken(6)}`;

    const existing = this.peers.get(peerId);
    if (!existing && this.peers.size >= this.maxPeers) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'ROOM_FULL',
        message: 'Session has reached its player limit.',
      });
      return;
    }

    if (existing && existing.sink !== sink) {
      this.socketIndex.delete(existing.sink);
      existing.sink.close?.(4002, 'Reconnected from another socket');
    }

    const displayName = (msg.displayName ?? 'Игрок').trim().slice(0, 64) || 'Игрок';
    const meta: ConnectedSocketMeta = {
      id: peerId,
      role: 'peer',
      displayName,
      sink,
      joinedAt: this.nowMs(),
    };
    this.peers.set(peerId, meta);
    this.socketIndex.set(sink, meta);
    this.persist(meta);

    const ice = await resolveIceConfig(this.turnConfig, peerId);
    this.sendMsg(sink, {
      type: 'peer.joined',
      roomCode: this.roomCode,
      peerId,
      hostOnline: this.hostSocket !== null,
      worldTitle: this.worldTitle,
      hasPassword: this.hasPassword,
      lanUrl: this.lanUrl,
      ice,
    });

    if (this.hostSocket) {
      this.sendMsg(this.hostSocket.sink, {
        type: 'room.peerJoined',
        peerId,
        displayName,
        ...(msg.renegotiate ? { renegotiate: true as const } : {}),
      });
    }
  }

  private routePeerSignal(
    sink: SignalingSocketSink,
    msg: Extract<
      SignalingClientMessage,
      { type: 'signal.offer' | 'signal.answer' | 'signal.ice' | 'relay.frame' }
    >,
  ): void {
    const sender = this.socketIndex.get(sink);
    if (!sender) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'NOT_REGISTERED',
        message: 'Must register or join a room before signaling.',
      });
      return;
    }

    if (msg.type === 'relay.frame' && msg.payloadBase64.length > this.maxRelayFrameBytes * 1.4) {
      this.sendMsg(sink, {
        type: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Relay frame exceeds maximum permitted chunk size.',
      });
      return;
    }

    let target: ConnectedSocketMeta;
    if (sender.role === 'peer') {
      // Peers may ONLY signal the host (star topology — host-authoritative)
      if (!this.hostSocket) {
        this.sendMsg(sink, {
          type: 'error',
          code: 'HOST_OFFLINE',
          message: 'Host is currently offline.',
        });
        return;
      }
      target = this.hostSocket;
    } else {
      const peerTarget = this.peers.get(msg.targetPeerId);
      if (!peerTarget) {
        this.sendMsg(sink, {
          type: 'error',
          code: 'TARGET_NOT_FOUND',
          message: `Peer "${msg.targetPeerId}" is not connected.`,
        });
        return;
      }
      target = peerTarget;
    }

    switch (msg.type) {
      case 'signal.offer':
        this.sendMsg(target.sink, { type: 'signal.offer', fromPeerId: sender.id, sdp: msg.sdp });
        return;
      case 'signal.answer':
        this.sendMsg(target.sink, { type: 'signal.answer', fromPeerId: sender.id, sdp: msg.sdp });
        return;
      case 'signal.ice':
        this.sendMsg(target.sink, {
          type: 'signal.ice',
          fromPeerId: sender.id,
          candidate: msg.candidate,
        });
        return;
      case 'relay.frame':
        this.sendMsg(target.sink, {
          type: 'relay.frame',
          fromPeerId: sender.id,
          channel: msg.channel,
          payloadBase64: msg.payloadBase64,
        });
        return;
    }
  }
}
