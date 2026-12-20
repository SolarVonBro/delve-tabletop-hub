import type {
  ConnectionState,
  FrameHandler,
  PeerLink,
  StateChangeHandler,
  TransportChannel,
  TransportMetrics,
} from '@delve/networking';
import { toBytes, type DesktopIpc } from './ipc.js';

/** Same framing as `LanWebSocketPeerLink`: one tag byte, then the payload. */
const TAG_STATE = 0x00;
const TAG_EPHEMERAL = 0x01;
const KIND_OPEN = 0;
const KIND_FRAME = 1;
const KIND_CLOSE = 2;

export interface DesktopLanInfo {
  port: number;
  addresses: string[];
  urls: string[];
  loopbackOnly: boolean;
}

export interface DesktopLanAdapter {
  name: string;
  ip: string;
  isPrivate: boolean;
}

/**
 * A LAN player connected to the desktop host's WebSocket server. Frames to the player are queued and sent
 * in order, batched into one IPC call while the previous one is in flight (state messages must never be
 * reordered; bursts of asset chunks cost one round trip instead of one per chunk).
 */
export class DesktopLanPeerLink implements PeerLink {
  readonly transportKind = 'lan-ws' as const;
  private state: ConnectionState = 'connected';
  private readonly frameHandlers = new Set<FrameHandler>();
  private readonly stateHandlers = new Set<StateChangeHandler>();
  private readonly queue: Uint8Array[] = [];
  private inFlight = false;
  private bytesSent = 0;
  private bytesReceived = 0;
  private messagesSent = 0;
  private messagesReceived = 0;

  constructor(
    readonly peerId: string,
    readonly remoteAddress: string,
    private readonly server: DesktopLanServer,
  ) {}

  getState(): ConnectionState {
    return this.state;
  }

  getMetrics(): TransportMetrics {
    return {
      transportKind: this.transportKind,
      state: this.state,
      rttMs: 1,
      bytesSent: this.bytesSent,
      bytesReceived: this.bytesReceived,
      messagesSent: this.messagesSent,
      messagesReceived: this.messagesReceived,
      reconnectAttempts: 0,
    };
  }

  send(channel: TransportChannel, data: Uint8Array): boolean {
    if (this.state !== 'connected') return false;
    const packet = new Uint8Array(data.byteLength + 1);
    packet[0] = channel === 'ephemeral' ? TAG_EPHEMERAL : TAG_STATE;
    packet.set(data, 1);
    this.queue.push(packet);
    this.bytesSent += packet.byteLength;
    this.messagesSent += 1;
    this.flush();
    return true;
  }

  private flush(): void {
    if (this.inFlight || this.queue.length === 0 || this.state !== 'connected') return;
    const frames = this.queue.splice(0, this.queue.length);
    let size = 0;
    for (const f of frames) size += 4 + f.byteLength;
    const body = new Uint8Array(size);
    const view = new DataView(body.buffer);
    let off = 0;
    for (const f of frames) {
      view.setUint32(off, f.byteLength, true);
      body.set(f, off + 4);
      off += 4 + f.byteLength;
    }
    this.inFlight = true;
    void this.server
      .sendBatch(this.peerId, body)
      .catch(() => undefined)
      .finally(() => {
        this.inFlight = false;
        this.flush();
      });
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
    if (this.state === 'disconnected') return;
    void this.server.closePeer(this.peerId);
    this.transition('disconnected', reason);
  }

  /** @internal Bytes from the player (tag + payload). */
  deliver(raw: Uint8Array): void {
    if (raw.byteLength === 0) return;
    this.bytesReceived += raw.byteLength;
    this.messagesReceived += 1;
    const channel: TransportChannel = raw[0] === TAG_EPHEMERAL ? 'ephemeral' : 'state';
    const payload = raw.subarray(1);
    for (const h of this.frameHandlers) {
      try {
        h(channel, payload);
      } catch {
        // A faulty handler must not break the link.
      }
    }
  }

  /** @internal The player's socket closed. */
  remoteClosed(reason: string): void {
    this.transition('disconnected', reason);
  }

  private transition(state: ConnectionState, reason?: string): void {
    if (this.state === state) return;
    this.state = state;
    this.queue.length = 0;
    for (const h of this.stateHandlers) h(state, reason);
  }
}

/**
 * Host side of the desktop LAN server (Rust: HTTP for the web client + assets, WebSocket per player).
 * Each player becomes a `PeerLink` for `HostSessionController.attachDirectPeer`.
 */
export class DesktopLanServer {
  private readonly peers = new Map<string, DesktopLanPeerLink>();
  private onPeer: ((link: DesktopLanPeerLink) => void) | null = null;
  private info: DesktopLanInfo | null = null;

  constructor(private readonly ipc: DesktopIpc) {}

  get running(): DesktopLanInfo | null {
    return this.info;
  }

  async listAdapters(): Promise<DesktopLanAdapter[]> {
    return this.ipc.invoke<DesktopLanAdapter[]>('lan_list_adapters');
  }

  async start(options: {
    port?: number;
    bindIp?: string | null;
    loopbackOnly?: boolean;
    onPeer: (link: DesktopLanPeerLink) => void;
  }): Promise<DesktopLanInfo> {
    this.onPeer = options.onPeer;
    const events = await this.ipc.channel<ArrayBuffer | number[]>((msg) =>
      this.onPacket(toBytes(msg)),
    );
    this.info = await this.ipc.invoke<DesktopLanInfo>('lan_start', {
      port: options.port ?? null,
      bindIp: options.bindIp ?? null,
      loopbackOnly: options.loopbackOnly ?? false,
      events,
    });
    return this.info;
  }

  /** Public details served at `/delve-lan.json` (room code, world title). */
  async setPublicInfo(info: Record<string, unknown>): Promise<void> {
    await this.ipc.invoke('lan_set_info', { info });
  }

  async stop(): Promise<void> {
    for (const link of this.peers.values()) link.remoteClosed('LAN server stopped');
    this.peers.clear();
    this.info = null;
    await this.ipc.invoke('lan_stop');
  }

  /** @internal */
  sendBatch(peerId: string, body: Uint8Array): Promise<boolean> {
    return this.ipc.invoke<boolean>('lan_send', body, { headers: { 'x-peer': peerId } });
  }

  /** @internal */
  async closePeer(peerId: string): Promise<void> {
    this.peers.delete(peerId);
    await this.ipc.invoke('lan_close_peer', { peerId });
  }

  private onPacket(packet: Uint8Array): void {
    if (packet.byteLength < 2) return;
    const kind = packet[0];
    const idLen = packet[1]!;
    const peerId = new TextDecoder().decode(packet.subarray(2, 2 + idLen));
    const payload = packet.subarray(2 + idLen);
    if (kind === KIND_OPEN) {
      const link = new DesktopLanPeerLink(peerId, new TextDecoder().decode(payload), this);
      this.peers.set(peerId, link);
      this.onPeer?.(link);
    } else if (kind === KIND_FRAME) {
      this.peers.get(peerId)?.deliver(payload);
    } else if (kind === KIND_CLOSE) {
      this.peers.get(peerId)?.remoteClosed(new TextDecoder().decode(payload) || 'closed');
      this.peers.delete(peerId);
    }
  }
}
