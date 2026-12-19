import type { TransportChannel, TransportKind } from '../protocol/index.js';
import type {
  ConnectionState,
  FrameHandler,
  PeerLink,
  StateChangeHandler,
  TransportMetrics,
} from './types.js';

export interface MemoryLinkSimulationOptions {
  /** Simulated one-way latency in ms (0 = synchronous microtask delivery). */
  oneWayLatencyMs?: number;
  /** Transport kind reported in diagnostics (e.g. `'webrtc-p2p'`, `'webrtc-turn'`, `'memory'`). */
  transportKind?: TransportKind;
  /** Optional probability [0..1] to drop `ephemeral` packets (simulating UDP packet loss). */
  ephemeralDropRate?: number;
}

/**
 * Deterministic in-memory peer link with latency simulation, ephemeral drop injection,
 * and `simulateDisconnect()` / `simulateReconnect()` for automated E2E multiplayer testing
 * and local in-app split-screen demo mode.
 */
export class MemoryPeerLink implements PeerLink {
  readonly peerId: string;
  readonly transportKind: TransportKind;

  private remote: MemoryPeerLink | null = null;
  private state: ConnectionState = 'connected';
  private oneWayLatencyMs: number;
  private ephemeralDropRate: number;
  private bytesSent = 0;
  private bytesReceived = 0;
  private messagesSent = 0;
  private messagesReceived = 0;
  private reconnectAttempts = 0;

  private readonly frameHandlers = new Set<FrameHandler>();
  private readonly stateHandlers = new Set<StateChangeHandler>();

  constructor(peerId: string, options: MemoryLinkSimulationOptions = {}) {
    this.peerId = peerId;
    this.transportKind = options.transportKind ?? 'memory';
    this.oneWayLatencyMs = options.oneWayLatencyMs ?? 0;
    this.ephemeralDropRate = options.ephemeralDropRate ?? 0;
  }

  /** @internal */
  bindRemote(remote: MemoryPeerLink): void {
    this.remote = remote;
  }

  setLatency(oneWayLatencyMs: number): void {
    this.oneWayLatencyMs = Math.max(0, oneWayLatencyMs);
  }

  getState(): ConnectionState {
    return this.state;
  }

  getMetrics(): TransportMetrics {
    return {
      transportKind: this.transportKind,
      state: this.state,
      rttMs: Math.round(this.oneWayLatencyMs * 2),
      bytesSent: this.bytesSent,
      bytesReceived: this.bytesReceived,
      messagesSent: this.messagesSent,
      messagesReceived: this.messagesReceived,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  send(channel: TransportChannel, data: Uint8Array): boolean {
    if (this.state !== 'connected' || !this.remote || this.remote.state !== 'connected') {
      return false;
    }

    this.bytesSent += data.byteLength;
    this.messagesSent += 1;

    if (channel === 'ephemeral' && this.ephemeralDropRate > 0) {
      if (Math.random() < this.ephemeralDropRate) {
        return true; // Sent onto wire, dropped in transit
      }
    }

    const copy = data.slice();
    const target = this.remote;

    if (this.oneWayLatencyMs <= 0) {
      target.deliver(channel, copy);
    } else {
      setTimeout(() => {
        if (target.state === 'connected') {
          target.deliver(channel, copy);
        }
      }, this.oneWayLatencyMs);
    }
    return true;
  }

  private deliver(channel: TransportChannel, data: Uint8Array): void {
    this.bytesReceived += data.byteLength;
    this.messagesReceived += 1;
    for (const cb of this.frameHandlers) {
      cb(channel, data);
    }
  }

  /**
   * Simulates an abrupt network outage on both sides (e.g., 4G tunnel / Wi-Fi drop).
   */
  simulateNetworkDrop(reason = 'Simulated network outage'): void {
    this.transition('disconnected', reason);
    this.remote?.transition('disconnected', reason);
  }

  /**
   * Restores the link after a simulated outage.
   */
  simulateNetworkRestore(): void {
    this.reconnectAttempts += 1;
    this.transition('connected', 'Network restored');
    if (this.remote) {
      this.remote.reconnectAttempts += 1;
      this.remote.transition('connected', 'Network restored');
    }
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
    this.transition('disconnected', reason);
    if (this.remote && this.remote.state !== 'disconnected') {
      this.remote.transition('disconnected', reason);
    }
  }

  private transition(next: ConnectionState, reason?: string): void {
    if (this.state === next) return;
    this.state = next;
    for (const cb of this.stateHandlers) {
      cb(next, reason);
    }
  }
}

export function createMemoryTransportPair(
  hostSidePeerId: string,
  options: MemoryLinkSimulationOptions = {},
): { hostLink: MemoryPeerLink; clientLink: MemoryPeerLink } {
  const hostLink = new MemoryPeerLink(hostSidePeerId, options);
  const clientLink = new MemoryPeerLink('host', options);
  hostLink.bindRemote(clientLink);
  clientLink.bindRemote(hostLink);
  return { hostLink, clientLink };
}
