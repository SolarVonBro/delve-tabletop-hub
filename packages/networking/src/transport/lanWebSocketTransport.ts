import type { TransportChannel, TransportKind } from '../protocol/index.js';
import type {
  ConnectionState,
  FrameHandler,
  PeerLink,
  StateChangeHandler,
  TransportMetrics,
  WebSocketFactory,
  WebSocketLike,
} from './types.js';

const CHANNEL_STATE_TAG = 0x00;
const CHANNEL_EPHEMERAL_TAG = 0x01;
const WS_OPEN = 1;

export interface LanWebSocketTransportOptions {
  peerId: string;
  url: string;
  webSocketFactory?: WebSocketFactory;
  connectTimeoutMs?: number;
}

function defaultWsFactory(url: string): WebSocketLike {
  const Ctor = (globalThis as unknown as { WebSocket?: new (u: string) => WebSocketLike })
    .WebSocket;
  if (!Ctor) {
    throw new Error('Global WebSocket is not available; pass webSocketFactory.');
  }
  return new Ctor(url);
}

function extractBinary(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

/**
 * Direct LAN / localhost WebSocket transport (`< 2 ms`, zero internet dependency).
 * Multiplexes `state` and `ephemeral` channels via a 1-byte header prefix over a binary WebSocket.
 */
export class LanWebSocketPeerLink implements PeerLink {
  readonly peerId: string;
  readonly transportKind: TransportKind = 'lan-ws';

  private readonly url: string;
  private readonly wsFactory: WebSocketFactory;
  private readonly connectTimeoutMs: number;

  private ws: WebSocketLike | null = null;
  private state: ConnectionState = 'idle';
  private rttMs = 1;
  private bytesSent = 0;
  private bytesReceived = 0;
  private messagesSent = 0;
  private messagesReceived = 0;
  private reconnectAttempts = 0;

  private readonly frameHandlers = new Set<FrameHandler>();
  private readonly stateHandlers = new Set<StateChangeHandler>();

  constructor(options: LanWebSocketTransportOptions) {
    this.peerId = options.peerId;
    this.url = options.url;
    this.wsFactory = options.webSocketFactory ?? defaultWsFactory;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 1_500;
  }

  getState(): ConnectionState {
    return this.state;
  }

  setRttMs(rttMs: number): void {
    this.rttMs = Math.max(0, Math.round(rttMs));
  }

  getMetrics(): TransportMetrics {
    return {
      transportKind: this.transportKind,
      state: this.state,
      rttMs: this.rttMs,
      bytesSent: this.bytesSent,
      bytesReceived: this.bytesReceived,
      messagesSent: this.messagesSent,
      messagesReceived: this.messagesReceived,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  connect(): Promise<void> {
    if (this.state === 'connected') return Promise.resolve();
    this.transition('connecting');

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = this.wsFactory(this.url);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close(4000, 'LAN connect timeout');
          this.transition('failed', 'LAN WebSocket connect timeout');
          reject(new Error('LAN WebSocket connect timeout'));
        }
      }, this.connectTimeoutMs);

      ws.onopen = () => {
        clearTimeout(timer);
        this.transition('connected');
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      ws.onmessage = (ev) => {
        const raw = extractBinary(ev.data);
        if (!raw || raw.byteLength < 2) return;
        const channel: TransportChannel = raw[0] === CHANNEL_EPHEMERAL_TAG ? 'ephemeral' : 'state';
        const payload = raw.subarray(1);
        this.bytesReceived += payload.byteLength;
        this.messagesReceived += 1;
        for (const cb of this.frameHandlers) {
          cb(channel, payload);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          this.transition('failed', 'LAN WebSocket connection error');
          reject(new Error('LAN WebSocket connection error'));
        }
      };

      ws.onclose = (ev) => {
        clearTimeout(timer);
        if (this.ws === ws) this.ws = null;
        if (!settled) {
          settled = true;
          this.transition('failed', ev.reason || 'LAN WebSocket closed during connect');
          reject(new Error(ev.reason || 'LAN WebSocket closed'));
        } else {
          this.transition('disconnected', ev.reason || 'LAN WebSocket closed');
        }
      };
    });
  }

  send(channel: TransportChannel, data: Uint8Array): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN || this.state !== 'connected') {
      return false;
    }
    const packet = new Uint8Array(1 + data.byteLength);
    packet[0] = channel === 'ephemeral' ? CHANNEL_EPHEMERAL_TAG : CHANNEL_STATE_TAG;
    packet.set(data, 1);
    this.ws.send(packet);
    this.bytesSent += data.byteLength;
    this.messagesSent += 1;
    return true;
  }

  onFrame(handler: FrameHandler): () => void {
    this.frameHandlers.add(handler);
    return () => this.frameHandlers.delete(handler);
  }

  onStateChange(handler: StateChangeHandler): () => void {
    this.stateHandlers.add(handler);
    return () => this.stateHandlers.delete(handler);
  }

  close(reason = 'closed'): void {
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      socket.close(1000, reason);
    }
    this.transition('disconnected', reason);
  }

  private transition(next: ConnectionState, reason?: string): void {
    if (this.state === next) return;
    this.state = next;
    for (const cb of this.stateHandlers) cb(next, reason);
  }
}

/**
 * Helper to encode a LAN binary packet from a host LAN server side.
 */
export function encodeLanPacket(channel: TransportChannel, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + data.byteLength);
  out[0] = channel === 'ephemeral' ? CHANNEL_EPHEMERAL_TAG : CHANNEL_STATE_TAG;
  out.set(data, 1);
  return out;
}

export function decodeLanPacket(raw: Uint8Array): { channel: TransportChannel; data: Uint8Array } {
  if (raw.byteLength < 1) {
    throw new Error('Empty LAN packet');
  }
  return {
    channel: raw[0] === CHANNEL_EPHEMERAL_TAG ? 'ephemeral' : 'state',
    data: raw.subarray(1),
  };
}
