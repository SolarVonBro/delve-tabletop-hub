import type { IceServerSpec, WebSocketFactory, WebSocketLike } from './types.js';

export interface SignalingIceBundle {
  iceServers: IceServerSpec[];
  hasTurn: boolean;
  provider: 'cloudflare-turn' | 'coturn-hmac' | 'stun-only';
  expiresAt: number;
}

export type SignalingIncoming =
  | {
      type: 'host.registered';
      roomCode: string;
      hostToken: string;
      joinUrl: string;
      ice: SignalingIceBundle;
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
      ice: SignalingIceBundle;
    }
  | { type: 'room.peerJoined'; peerId: string; displayName: string; renegotiate?: true }
  | { type: 'room.peerLeft'; peerId: string; reason: string }
  | { type: 'room.hostStatus'; online: boolean }
  | { type: 'signal.offer'; fromPeerId: string; sdp: string }
  | { type: 'signal.answer'; fromPeerId: string; sdp: string }
  | { type: 'signal.ice'; fromPeerId: string; candidate: Record<string, unknown> | null }
  | {
      type: 'relay.frame';
      fromPeerId: string;
      channel: 'state' | 'ephemeral';
      payloadBase64: string;
    }
  | { type: 'ice.config'; ice: SignalingIceBundle }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'error'; code: string; message: string };

export type SignalingOutgoing =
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
      /** Ask the host to drop its old link to this peer and accept a fresh offer. */
      renegotiate?: boolean;
    }
  | { type: 'signal.offer'; targetPeerId: string; sdp: string }
  | { type: 'signal.answer'; targetPeerId: string; sdp: string }
  | { type: 'signal.ice'; targetPeerId: string; candidate: Record<string, unknown> | null }
  | {
      type: 'relay.frame';
      targetPeerId: string;
      channel: 'state' | 'ephemeral';
      payloadBase64: string;
    }
  | { type: 'ice.refresh' }
  | { type: 'ping'; t: number };

export interface SignalingClientOptions {
  url: string;
  webSocketFactory?: WebSocketFactory;
  reconnect?: boolean;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  /** How long the first connection may take before `SIGNALING_UNREACHABLE` (default 10 s). */
  connectTimeoutMs?: number;
  /**
   * Keep-alive period (default 20 s, 0 = off). A mobile network can drop a socket silently;
   * without an answer within `heartbeatTimeoutMs` (default 8 s) the socket is replaced.
   */
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
}

/** Keep-alive frames; the server (or Cloudflare's auto-response) answers ping with pong. */
export const SIGNALING_HEARTBEAT_PING = 'ping';
export const SIGNALING_HEARTBEAT_PONG = 'pong';

/**
 * Codes a person can act on. Server codes come from `apps/signaling`; the rest are raised
 * by the client (`SIGNALING_UNREACHABLE`, `SIGNALING_TIMEOUT`).
 */
export type SignalingErrorCode =
  | 'SIGNALING_UNREACHABLE'
  | 'SIGNALING_TIMEOUT'
  | 'INVALID_ROOM_CODE'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'HOST_EXISTS'
  | 'HOST_OFFLINE'
  | 'NOT_REGISTERED'
  | 'TARGET_NOT_FOUND'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_JSON';

/** Error whose message starts with its code (`ROOM_NOT_FOUND: …`), so UIs can map it to text. */
export class SignalingError extends Error {
  readonly code: SignalingErrorCode;
  constructor(code: SignalingErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'SignalingError';
    this.code = code;
  }
}

const WS_OPEN = 1;

function defaultWebSocketFactory(url: string): WebSocketLike {
  const Ctor = (globalThis as unknown as { WebSocket?: new (u: string) => WebSocketLike })
    .WebSocket;
  if (!Ctor) {
    throw new Error('Global WebSocket is not available; pass custom webSocketFactory.');
  }
  return new Ctor(url);
}

/**
 * WebSocket signaling client communicating with `apps/signaling` Cloudflare Worker.
 * Handles room registration, peer joining, SDP/ICE exchange, TURN config refresh, and reconnects.
 */
export class SignalingClient {
  private readonly url: string;
  private readonly wsFactory: WebSocketFactory;
  private readonly reconnectEnabled: boolean;
  private readonly reconnectBaseMs: number;
  private readonly reconnectMaxMs: number;
  private readonly connectTimeoutMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly heartbeatTimeoutMs: number;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatDeadline: ReturnType<typeof setTimeout> | null = null;

  private ws: WebSocketLike | null = null;
  private closedByUser = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRegistration: SignalingOutgoing | null = null;
  /** A reconnected socket re-sent its registration and waits for the room's reply. */
  private awaitingRegistration = false;

  private readonly messageHandlers = new Set<(msg: SignalingIncoming) => void>();
  private readonly statusHandlers = new Set<(connected: boolean) => void>();

  constructor(options: SignalingClientOptions) {
    this.url = options.url;
    this.wsFactory = options.webSocketFactory ?? defaultWebSocketFactory;
    this.reconnectEnabled = options.reconnect ?? true;
    this.reconnectBaseMs = options.reconnectBaseMs ?? 500;
    this.reconnectMaxMs = options.reconnectMaxMs ?? 10_000;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10_000;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 20_000;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 8_000;
  }

  /** The room URL this client talks to. */
  getUrl(): string {
    return this.url;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WS_OPEN;
  }

  connect(): Promise<void> {
    if (this.isConnected()) return Promise.resolve();
    this.closedByUser = false;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let ws: WebSocketLike;
      try {
        ws = this.wsFactory(this.url);
      } catch (err) {
        reject(
          new SignalingError(
            'SIGNALING_UNREACHABLE',
            err instanceof Error ? err.message : String(err),
          ),
        );
        return;
      }
      this.ws = ws;
      const openTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (this.ws === ws) this.ws = null;
        try {
          ws.close(4000, 'connect timeout');
        } catch {
          // ignore
        }
        reject(new SignalingError('SIGNALING_UNREACHABLE', 'connection timed out'));
        if (!this.closedByUser && this.reconnectEnabled) this.scheduleReconnect();
      }, this.connectTimeoutMs);

      ws.onopen = () => {
        clearTimeout(openTimer);
        this.reconnectAttempts = 0;
        this.startHeartbeat(ws);
        if (this.lastRegistration) {
          // Report the socket as up only once the room knows it again: a frame sent before the
          // server's reply would be refused as unregistered and silently lost.
          this.awaitingRegistration = true;
          this.send(this.lastRegistration);
        } else {
          for (const cb of this.statusHandlers) cb(true);
        }
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        // Any frame proves the socket is alive.
        this.clearHeartbeatDeadline();
        if (ev.data === SIGNALING_HEARTBEAT_PONG) return;
        try {
          const parsed = JSON.parse(ev.data) as SignalingIncoming;
          for (const cb of this.messageHandlers) cb(parsed);
          if (
            this.awaitingRegistration &&
            (parsed.type === 'peer.joined' || parsed.type === 'host.registered')
          ) {
            this.awaitingRegistration = false;
            for (const cb of this.statusHandlers) cb(true);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(openTimer);
          reject(
            new SignalingError(
              'SIGNALING_UNREACHABLE',
              err instanceof Error ? err.message : 'WebSocket error',
            ),
          );
        }
      };

      ws.onclose = () => {
        clearTimeout(openTimer);
        if (!settled) {
          settled = true;
          reject(new SignalingError('SIGNALING_UNREACHABLE', 'closed before open'));
        }
        this.socketGone(ws);
      };
    });
  }

  /** The socket closed or stopped answering: report it and schedule a reconnect. */
  private socketGone(ws: WebSocketLike): void {
    ws.onclose = null;
    ws.onmessage = null;
    ws.onerror = null;
    // A newer socket is already in charge: this one's end changes nothing.
    if (this.ws !== null && this.ws !== ws) return;
    this.ws = null;
    this.stopHeartbeat();
    this.awaitingRegistration = false;
    for (const cb of this.statusHandlers) cb(false);
    if (!this.closedByUser && this.reconnectEnabled) {
      this.scheduleReconnect();
    }
  }

  private startHeartbeat(ws: WebSocketLike): void {
    this.stopHeartbeat();
    if (this.heartbeatIntervalMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      if (this.ws !== ws || ws.readyState !== WS_OPEN || this.heartbeatDeadline) return;
      try {
        ws.send(SIGNALING_HEARTBEAT_PING);
      } catch {
        // The deadline below handles a dead socket.
      }
      this.heartbeatDeadline = setTimeout(() => {
        this.heartbeatDeadline = null;
        if (this.ws !== ws) return;
        // A silent drop: no close event will come soon, so give up on this socket now.
        this.socketGone(ws);
        try {
          ws.close(4001, 'heartbeat timeout');
        } catch {
          // ignore
        }
      }, this.heartbeatTimeoutMs);
    }, this.heartbeatIntervalMs);
  }

  private clearHeartbeatDeadline(): void {
    if (this.heartbeatDeadline) {
      clearTimeout(this.heartbeatDeadline);
      this.heartbeatDeadline = null;
    }
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.clearHeartbeatDeadline();
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delay = Math.min(
      this.reconnectMaxMs,
      this.reconnectBaseMs * Math.pow(2, this.reconnectAttempts),
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closedByUser) return;
      void this.connect().catch(() => {
        // Next reconnect scheduled by onclose
      });
    }, delay);
  }

  send(msg: SignalingOutgoing): boolean {
    if (msg.type === 'host.register') {
      this.lastRegistration = msg;
    } else if (msg.type === 'peer.join') {
      // A socket reconnect must not ask the host to tear down a healthy link.
      const { renegotiate: _renegotiate, ...plain } = msg;
      this.lastRegistration = plain;
    }
    if (!this.isConnected() || !this.ws) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  waitForMessage<T extends SignalingIncoming['type']>(
    type: T,
    timeoutMs = 8_000,
  ): Promise<Extract<SignalingIncoming, { type: T }>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        unsub();
        reject(new SignalingError('SIGNALING_TIMEOUT', `no "${type}" reply`));
      }, timeoutMs);

      const unsub = this.onMessage((msg) => {
        if (msg.type === type) {
          clearTimeout(timer);
          unsub();
          resolve(msg as Extract<SignalingIncoming, { type: T }>);
        } else if (msg.type === 'error') {
          clearTimeout(timer);
          unsub();
          reject(new SignalingError(msg.code as SignalingErrorCode, msg.message));
        }
      });
    });
  }

  async registerHost(
    params: Omit<Extract<SignalingOutgoing, { type: 'host.register' }>, 'type'>,
    timeoutMs = 8_000,
  ): Promise<Extract<SignalingIncoming, { type: 'host.registered' }>> {
    const wait = this.waitForMessage('host.registered', timeoutMs);
    this.send({ type: 'host.register', ...params });
    const reg = await wait;
    // Save hostToken so automatic signaling reconnect resumes seamlessly
    this.lastRegistration = {
      type: 'host.register',
      ...params,
      roomCode: reg.roomCode,
      hostToken: reg.hostToken,
    };
    return reg;
  }

  async joinRoom(
    params: Omit<Extract<SignalingOutgoing, { type: 'peer.join' }>, 'type'>,
    timeoutMs = 8_000,
  ): Promise<Extract<SignalingIncoming, { type: 'peer.joined' }>> {
    const wait = this.waitForMessage('peer.joined', timeoutMs);
    this.send({ type: 'peer.join', ...params });
    const joined = await wait;
    this.lastRegistration = {
      type: 'peer.join',
      roomCode: joined.roomCode,
      peerId: joined.peerId,
      displayName: params.displayName,
    };
    return joined;
  }

  /** Resolves once the room reports its host online (immediately if `alreadyOnline`). */
  waitForHostOnline(alreadyOnline: boolean, timeoutMs = 15_000): Promise<void> {
    if (alreadyOnline) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        unsub();
        reject(new SignalingError('HOST_OFFLINE', 'the host has not opened the game'));
      }, timeoutMs);
      const unsub = this.onMessage((msg) => {
        if (msg.type === 'room.hostStatus' && msg.online) {
          clearTimeout(timer);
          unsub();
          resolve();
        }
      });
    });
  }

  onMessage(handler: (msg: SignalingIncoming) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onStatusChange(handler: (connected: boolean) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  close(): void {
    this.closedByUser = true;
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.close(1000, 'Client closed');
    }
  }
}
