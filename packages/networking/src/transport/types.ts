import type { TransportChannel, TransportKind } from '../protocol/index.js';

export type ConnectionState =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed';

export interface IceServerSpec {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface TransportMetrics {
  transportKind: TransportKind;
  state: ConnectionState;
  rttMs: number;
  bytesSent: number;
  bytesReceived: number;
  messagesSent: number;
  messagesReceived: number;
  reconnectAttempts: number;
}

export type FrameHandler = (channel: TransportChannel, data: Uint8Array) => void;
export type StateChangeHandler = (state: ConnectionState, reason?: string) => void;

/**
 * Bidirectional dual-channel peer link (`state` ordered/reliable + `ephemeral` unordered/unreliable).
 * Implemented uniformly by WebRTC DataChannel, LAN WebSocket, Relay Fallback, and Memory links.
 */
export interface PeerLink {
  readonly peerId: string;
  readonly transportKind: TransportKind;

  getState(): ConnectionState;
  getMetrics(): TransportMetrics;

  send(channel: TransportChannel, data: Uint8Array): boolean;
  onFrame(handler: FrameHandler): () => void;
  onStateChange(handler: StateChangeHandler): () => void;

  close(reason?: string): void;
}

/**
 * Minimal browser/Node compatible WebSocket interface for Signaling and LAN transports.
 */
export interface WebSocketLike {
  readonly readyState: number;
  binaryType: string;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

/**
 * Minimal subset of WebRTC interfaces used by `WebRTCTransport`.
 * Matches standard browser `RTCPeerConnection` / `RTCDataChannel` and enables full headless testing.
 */
export interface RtcDataChannelLike {
  readonly label: string;
  readonly readyState: 'connecting' | 'open' | 'closing' | 'closed';
  readonly bufferedAmount: number;
  binaryType: string;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  send(data: ArrayBuffer | Uint8Array | string): void;
  close(): void;
}

export interface RtcSessionDescriptionLike {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface RtcIceCandidateLike {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  type?: string;
}

export interface RtcPeerConnectionLike {
  readonly connectionState: string;
  readonly iceConnectionState: string;
  onicecandidate: ((ev: { candidate: RtcIceCandidateLike | null }) => void) | null;
  ondatachannel: ((ev: { channel: RtcDataChannelLike }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  oniceconnectionstatechange: (() => void) | null;
  createDataChannel(
    label: string,
    init?: { ordered?: boolean; maxRetransmits?: number },
  ): RtcDataChannelLike;
  createOffer(): Promise<RtcSessionDescriptionLike>;
  createAnswer(): Promise<RtcSessionDescriptionLike>;
  setLocalDescription(desc: RtcSessionDescriptionLike): Promise<void>;
  setRemoteDescription(desc: RtcSessionDescriptionLike): Promise<void>;
  addIceCandidate(candidate: RtcIceCandidateLike | null): Promise<void>;
  restartIce?(): void;
  getStats?(): Promise<Map<string, Record<string, unknown>>>;
  close(): void;
}

export type RtcPeerConnectionFactory = (config: {
  iceServers: IceServerSpec[];
}) => RtcPeerConnectionLike;
