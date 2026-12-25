import {
  FrameAssembler,
  base64ToBytes,
  bytesToBase64,
  splitFrame,
  type TransportChannel,
  type TransportKind,
} from '../protocol/index.js';
import type { SignalingClient, SignalingIncoming } from './signalingClient.js';
import type {
  ConnectionState,
  FrameHandler,
  PeerLink,
  StateChangeHandler,
  TransportMetrics,
} from './types.js';

export interface RelayFallbackPeerLinkOptions {
  peerId: string;
  signaling: SignalingClient;
}

/**
 * Transparent WebSocket relay fallback transport for strict corporate firewalls
 * that block UDP / WebRTC entirely. Uses stateless `relay.frame` forwarding over `apps/signaling`
 * with zero server-side persistence.
 */
export class RelayFallbackPeerLink implements PeerLink {
  readonly peerId: string;
  readonly transportKind: TransportKind = 'relay';

  private readonly signaling: SignalingClient;
  private readonly assembler = new FrameAssembler();
  private state: ConnectionState;
  private rttMs = 0;
  private bytesSent = 0;
  private bytesReceived = 0;
  private messagesSent = 0;
  private messagesReceived = 0;
  private reconnectAttempts = 0;

  private unsubMessage: (() => void) | null = null;
  private unsubStatus: (() => void) | null = null;

  private readonly frameHandlers = new Set<FrameHandler>();
  private readonly stateHandlers = new Set<StateChangeHandler>();

  constructor(options: RelayFallbackPeerLinkOptions) {
    this.peerId = options.peerId;
    this.signaling = options.signaling;
    this.state = this.signaling.isConnected() ? 'connected' : 'connecting';

    this.unsubMessage = this.signaling.onMessage((msg) => this.handleIncoming(msg));
    this.unsubStatus = this.signaling.onStatusChange((connected) => {
      if (connected) {
        this.transition('connected');
      } else if (this.state !== 'disconnected') {
        this.reconnectAttempts += 1;
        this.transition('reconnecting', 'Signaling relay socket dropped');
      }
    });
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

  send(channel: TransportChannel, data: Uint8Array): boolean {
    if (this.state !== 'connected') return false;
    const ok = (channel === 'state' ? splitFrame(data) : [data]).every((part) =>
      this.signaling.send({
        type: 'relay.frame',
        targetPeerId: this.peerId,
        channel,
        payloadBase64: bytesToBase64(part),
      }),
    );
    if (ok) {
      this.bytesSent += data.byteLength;
      this.messagesSent += 1;
    }
    return ok;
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
    if (this.unsubMessage) {
      this.unsubMessage();
      this.unsubMessage = null;
    }
    if (this.unsubStatus) {
      this.unsubStatus();
      this.unsubStatus = null;
    }
    this.transition('disconnected', reason);
  }

  private handleIncoming(msg: SignalingIncoming): void {
    if (msg.type !== 'relay.frame' || msg.fromPeerId !== this.peerId) return;
    const bytes = base64ToBytes(msg.payloadBase64);
    this.bytesReceived += bytes.byteLength;
    const frame = msg.channel === 'state' ? this.assembler.push(bytes) : bytes;
    if (!frame) return;
    this.messagesReceived += 1;
    for (const cb of this.frameHandlers) {
      cb(msg.channel, frame);
    }
  }

  private transition(next: ConnectionState, reason?: string): void {
    if (this.state === next) return;
    this.state = next;
    for (const cb of this.stateHandlers) cb(next, reason);
  }
}
