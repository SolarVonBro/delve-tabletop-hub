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
  | { type: 'room.peerJoined'; peerId: string; displayName: string }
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

  private ws: WebSocketLike | null = null;
  private closedByUser = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRegistration: SignalingOutgoing | null = null;

  private readonly messageHandlers = new Set<(msg: SignalingIncoming) => void>();
  private readonly statusHandlers = new Set<(connected: boolean) => void>();

  constructor(options: SignalingClientOptions) {
    this.url = options.url;
    this.wsFactory = options.webSocketFactory ?? defaultWebSocketFactory;
    this.reconnectEnabled = options.reconnect ?? true;
    this.reconnectBaseMs = options.reconnectBaseMs ?? 500;
    this.reconnectMaxMs = options.reconnectMaxMs ?? 10_000;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WS_OPEN;
  }

  connect(): Promise<void> {
    if (this.isConnected()) return Promise.resolve();
    this.closedByUser = false;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = this.wsFactory(this.url);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        for (const cb of this.statusHandlers) cb(true);
        if (this.lastRegistration) {
          this.send(this.lastRegistration);
        }
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        try {
          const parsed = JSON.parse(ev.data) as SignalingIncoming;
          for (const cb of this.messageHandlers) cb(parsed);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = (err) => {
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error('Signaling WebSocket error'));
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        for (const cb of this.statusHandlers) cb(false);
        if (!settled) {
          settled = true;
          reject(new Error('Signaling WebSocket closed before open'));
        }
        if (!this.closedByUser && this.reconnectEnabled) {
          this.scheduleReconnect();
        }
      };
    });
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
    if (msg.type === 'host.register' || msg.type === 'peer.join') {
      this.lastRegistration = msg;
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
        reject(new Error(`Timed out waiting for signaling message "${type}"`));
      }, timeoutMs);

      const unsub = this.onMessage((msg) => {
        if (msg.type === type) {
          clearTimeout(timer);
          unsub();
          resolve(msg as Extract<SignalingIncoming, { type: T }>);
        } else if (msg.type === 'error') {
          clearTimeout(timer);
          unsub();
          reject(new Error(`Signaling error (${msg.code}): ${msg.message}`));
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
