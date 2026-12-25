import {
  FrameAssembler,
  splitFrame,
  type TransportChannel,
  type TransportKind,
} from '../protocol/index.js';
import type { SignalingClient, SignalingIncoming } from './signalingClient.js';
import type {
  ConnectionState,
  FrameHandler,
  IceServerSpec,
  PeerLink,
  RtcDataChannelLike,
  RtcIceCandidateLike,
  RtcPeerConnectionFactory,
  RtcPeerConnectionLike,
  StateChangeHandler,
  TransportMetrics,
} from './types.js';

export interface WebRtcPeerLinkOptions {
  peerId: string;
  initiator: boolean;
  signaling: SignalingClient;
  iceServers: IceServerSpec[];
  rtcFactory?: RtcPeerConnectionFactory;
  connectTimeoutMs?: number;
}

function defaultRtcFactory(config: { iceServers: IceServerSpec[] }): RtcPeerConnectionLike {
  const Ctor = (
    globalThis as unknown as {
      RTCPeerConnection?: new (c: { iceServers: IceServerSpec[] }) => RtcPeerConnectionLike;
    }
  ).RTCPeerConnection;
  if (!Ctor) {
    throw new Error('RTCPeerConnection is not available in this runtime.');
  }
  return new Ctor(config);
}

/**
 * The candidate pair the connection actually uses: the transport's `selectedCandidatePairId`
 * (Chrome, Edge, Safari), else a nominated succeeded pair (Firefox), else any succeeded pair.
 */
export function selectedCandidatePair(
  stats: Map<string, Record<string, unknown>>,
): Record<string, unknown> | null {
  let nominated: Record<string, unknown> | null = null;
  let succeeded: Record<string, unknown> | null = null;
  for (const report of stats.values()) {
    if (report['type'] === 'transport' && typeof report['selectedCandidatePairId'] === 'string') {
      const pair = stats.get(report['selectedCandidatePairId']);
      if (pair) return pair;
    }
    if (report['type'] === 'candidate-pair' && report['state'] === 'succeeded') {
      if (report['nominated'] === true || report['selected'] === true) nominated ??= report;
      succeeded ??= report;
    }
  }
  return nominated ?? succeeded;
}

function normalizeIncomingBytes(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

/**
 * WebRTC P2P DataChannel link with dual channels:
 * - `state`: ordered, reliable (game state deltas, commands, chunked assets)
 * - `ephemeral`: unordered, maxRetransmits: 0 (30 Hz cursors, live drag/ruler previews, pings)
 *
 * Automatically leverages STUN for direct P2P (~85% connections) and TURN relay (~15% strict NAT).
 */
export class WebRtcPeerLink implements PeerLink {
  readonly peerId: string;
  private _transportKind: TransportKind = 'webrtc-p2p';

  private readonly initiator: boolean;
  private readonly signaling: SignalingClient;
  private readonly pc: RtcPeerConnectionLike;
  private readonly connectTimeoutMs: number;

  private stateChannel: RtcDataChannelLike | null = null;
  private ephemeralChannel: RtcDataChannelLike | null = null;

  private state: ConnectionState = 'connecting';
  private remoteDescriptionSet = false;
  private offerAccepted = false;
  private readonly pendingRemoteCandidates: Array<RtcIceCandidateLike | null> = [];
  private readonly pendingStateQueue: Uint8Array[] = [];
  private readonly assembler = new FrameAssembler();

  private bytesSent = 0;
  private bytesReceived = 0;
  private messagesSent = 0;
  private messagesReceived = 0;
  private rttMs = 0;
  private reconnectAttempts = 0;

  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubSignaling: (() => void) | null = null;

  private readonly frameHandlers = new Set<FrameHandler>();
  private readonly stateHandlers = new Set<StateChangeHandler>();

  constructor(options: WebRtcPeerLinkOptions) {
    this.peerId = options.peerId;
    this.initiator = options.initiator;
    this.signaling = options.signaling;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 12_000;

    const factory = options.rtcFactory ?? defaultRtcFactory;
    this.pc = factory({ iceServers: options.iceServers });

    this.setupPeerConnection();
    this.unsubSignaling = this.signaling.onMessage((msg) => {
      void this.handleSignalingMessage(msg);
    });

    if (this.initiator) {
      this.createInitiatorChannels();
    }

    this.connectTimer = setTimeout(() => {
      if (this.state === 'connecting') {
        this.transition('failed', 'WebRTC ICE handshake timeout');
      }
    }, this.connectTimeoutMs);
  }

  get transportKind(): TransportKind {
    return this._transportKind;
  }

  getState(): ConnectionState {
    return this.state;
  }

  setRttMs(rttMs: number): void {
    this.rttMs = Math.max(0, Math.round(rttMs));
  }

  getMetrics(): TransportMetrics {
    return {
      transportKind: this._transportKind,
      state: this.state,
      rttMs: this.rttMs,
      bytesSent: this.bytesSent,
      bytesReceived: this.bytesReceived,
      messagesSent: this.messagesSent,
      messagesReceived: this.messagesReceived,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  /**
   * Re-reads the selected candidate pair: whether traffic goes through TURN and the current
   * ICE round-trip time. Cheap; the host calls it with its quality pings.
   */
  async refreshStats(): Promise<TransportMetrics> {
    await this.detectTurnFromStats();
    return this.getMetrics();
  }

  /**
   * Starts the SDP offer handshake (called by the initiating side — typically the joining client).
   */
  async startOffer(): Promise<void> {
    if (!this.initiator) return;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.signaling.send({
      type: 'signal.offer',
      targetPeerId: this.peerId,
      sdp: offer.sdp,
    });
  }

  /**
   * Waits until the reliable `state` DataChannel opens or the connection fails.
   */
  waitUntilConnected(): Promise<void> {
    if (this.state === 'connected') return Promise.resolve();
    if (this.state === 'failed' || this.state === 'disconnected') {
      return Promise.reject(new Error(`WebRTC link already ${this.state}`));
    }
    return new Promise<void>((resolve, reject) => {
      const unsub = this.onStateChange((next, reason) => {
        if (next === 'connected') {
          unsub();
          resolve();
        } else if (next === 'failed' || next === 'disconnected') {
          unsub();
          reject(new Error(reason ?? `WebRTC link ${next}`));
        }
      });
    });
  }

  send(channel: TransportChannel, data: Uint8Array): boolean {
    if (this.state === 'failed' || this.state === 'disconnected') return false;

    const dc = channel === 'state' ? this.stateChannel : this.ephemeralChannel;
    if (!dc || dc.readyState !== 'open') {
      // Reliable state messages queue briefly while channel finishes opening; ephemeral drops cleanly!
      if (channel === 'state' && this.state === 'connecting') {
        this.pendingStateQueue.push(data);
        return true;
      }
      return false;
    }

    try {
      for (const part of channel === 'state' ? splitFrame(data) : [data]) dc.send(part);
      this.bytesSent += data.byteLength;
      this.messagesSent += 1;
      return true;
    } catch {
      return false;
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
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.unsubSignaling) {
      this.unsubSignaling();
      this.unsubSignaling = null;
    }
    try {
      this.stateChannel?.close();
      this.ephemeralChannel?.close();
      this.pc.close();
    } catch {
      // Ignore already-closed RTC resources
    }
    this.transition('disconnected', reason);
  }

  private setupPeerConnection(): void {
    this.pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        // Gathering a relay candidate does not mean it is used: the kind is read from the
        // selected pair once connected (`detectTurnFromStats`).
        const cand = ev.candidate;
        this.signaling.send({
          type: 'signal.ice',
          targetPeerId: this.peerId,
          candidate: {
            candidate: cand.candidate,
            sdpMid: cand.sdpMid ?? null,
            sdpMLineIndex: cand.sdpMLineIndex ?? null,
          },
        });
      }
    };

    this.pc.ondatachannel = (ev) => {
      const ch = ev.channel;
      if (ch.label === 'state') {
        this.attachChannel('state', ch);
      } else if (ch.label === 'ephemeral') {
        this.attachChannel('ephemeral', ch);
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      const iceState = this.pc.iceConnectionState;
      if (iceState === 'disconnected' && this.state === 'connected') {
        // Usually a blip (Wi-Fi roaming, a lost burst): ICE consent checks bring it back by
        // themselves. If it does not come back, the owner renegotiates a fresh link.
        this.reconnectAttempts += 1;
        this.transition('reconnecting', 'ICE disconnected');
      } else if (
        (iceState === 'connected' || iceState === 'completed') &&
        this.state === 'reconnecting'
      ) {
        this.transition('connected');
        void this.detectTurnFromStats();
      } else if (iceState === 'failed') {
        this.transition('failed', 'ICE connection failed');
      }
    };

    this.pc.onconnectionstatechange = () => {
      const connState = this.pc.connectionState;
      if (connState === 'connected') {
        void this.detectTurnFromStats();
      } else if (connState === 'failed') {
        this.transition('failed', 'RTCPeerConnection failed');
      } else if (connState === 'closed') {
        this.transition('disconnected', 'RTCPeerConnection closed');
      }
    };
  }

  private createInitiatorChannels(): void {
    const stateDc = this.pc.createDataChannel('state', { ordered: true });
    const ephemeralDc = this.pc.createDataChannel('ephemeral', {
      ordered: false,
      maxRetransmits: 0,
    });
    this.attachChannel('state', stateDc);
    this.attachChannel('ephemeral', ephemeralDc);
  }

  private attachChannel(kind: TransportChannel, dc: RtcDataChannelLike): void {
    dc.binaryType = 'arraybuffer';
    if (kind === 'state') {
      this.stateChannel = dc;
    } else {
      this.ephemeralChannel = dc;
    }

    dc.onopen = () => {
      this.checkReady();
    };

    dc.onmessage = (ev) => {
      const bytes = normalizeIncomingBytes(ev.data);
      if (!bytes) return;
      this.bytesReceived += bytes.byteLength;
      const frame = kind === 'state' ? this.assembler.push(bytes) : bytes;
      if (!frame) return;
      this.messagesReceived += 1;
      for (const handler of this.frameHandlers) {
        handler(kind, frame);
      }
    };

    dc.onclose = () => {
      if (kind === 'state' && this.state === 'connected') {
        this.transition('disconnected', 'state DataChannel closed');
      }
    };

    if (dc.readyState === 'open') {
      this.checkReady();
    }
  }

  private checkReady(): void {
    if (this.stateChannel?.readyState === 'open') {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.transition('connected');
      while (this.pendingStateQueue.length > 0 && this.stateChannel.readyState === 'open') {
        const queued = this.pendingStateQueue.shift()!;
        this.send('state', queued);
      }
      void this.detectTurnFromStats();
    }
  }

  private async detectTurnFromStats(): Promise<void> {
    if (!this.pc.getStats) return;
    try {
      const stats = await this.pc.getStats();
      const pair = selectedCandidatePair(stats);
      if (!pair) return;
      const localId = pair['localCandidateId'];
      const remoteId = pair['remoteCandidateId'];
      const local = typeof localId === 'string' ? stats.get(localId) : undefined;
      const remote = typeof remoteId === 'string' ? stats.get(remoteId) : undefined;
      this._transportKind =
        local?.['candidateType'] === 'relay' || remote?.['candidateType'] === 'relay'
          ? 'webrtc-turn'
          : 'webrtc-p2p';
      if (typeof pair['currentRoundTripTime'] === 'number') {
        this.rttMs = Math.round(pair['currentRoundTripTime'] * 1000);
      }
    } catch {
      // Ignore browser-specific stats failures
    }
  }

  private async handleSignalingMessage(msg: SignalingIncoming): Promise<void> {
    if (msg.type !== 'signal.offer' && msg.type !== 'signal.answer' && msg.type !== 'signal.ice') {
      return;
    }
    if (msg.fromPeerId !== this.peerId) return;

    try {
      if (msg.type === 'signal.offer' && !this.initiator) {
        // One offer per link: a new attempt from the peer gets a new link.
        if (this.offerAccepted) return;
        this.offerAccepted = true;
        await this.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
        this.remoteDescriptionSet = true;
        await this.flushPendingCandidates();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.signaling.send({
          type: 'signal.answer',
          targetPeerId: this.peerId,
          sdp: answer.sdp,
        });
      } else if (msg.type === 'signal.answer' && this.initiator) {
        await this.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        this.remoteDescriptionSet = true;
        await this.flushPendingCandidates();
      } else if (msg.type === 'signal.ice') {
        const candidate = msg.candidate as RtcIceCandidateLike | null;
        if (!this.remoteDescriptionSet) {
          this.pendingRemoteCandidates.push(candidate);
        } else {
          await this.pc.addIceCandidate(candidate);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'SDP/ICE negotiation failed';
      this.transition('failed', message);
    }
  }

  private async flushPendingCandidates(): Promise<void> {
    while (this.pendingRemoteCandidates.length > 0) {
      const cand = this.pendingRemoteCandidates.shift() ?? null;
      await this.pc.addIceCandidate(cand);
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
