import type { TransportKind } from '../protocol/index.js';
import { LanWebSocketPeerLink } from './lanWebSocketTransport.js';
import { RelayFallbackPeerLink } from './relayFallbackTransport.js';
import type { SignalingClient } from './signalingClient.js';
import type {
  IceServerSpec,
  PeerLink,
  RtcPeerConnectionFactory,
  WebSocketFactory,
} from './types.js';
import { WebRtcPeerLink } from './webrtcTransport.js';

export interface HybridConnectOptions {
  /** Peer ID of the remote endpoint (`'host'` on the client side). */
  targetPeerId: string;
  signaling: SignalingClient;
  iceServers: IceServerSpec[];
  /** Optional LAN WebSocket endpoint advertised by the host on the local subnet. */
  lanUrl?: string | null;
  /** Prefer LAN before WebRTC when `lanUrl` is available (default `true`). */
  preferLan?: boolean;
  lanTimeoutMs?: number;
  webrtcTimeoutMs?: number;
  allowRelayFallback?: boolean;
  webSocketFactory?: WebSocketFactory;
  rtcFactory?: RtcPeerConnectionFactory;
  /** Reports which tier is being tried, for progress text. */
  onPhase?: (phase: 'lan' | 'webrtc' | 'relay') => void;
}

export interface HybridConnectResult {
  link: PeerLink;
  selectedTransport: TransportKind;
  attempts: Array<{ transport: string; ok: boolean; reason?: string }>;
}

/**
 * Automatic 3-tier zero-config transport negotiation:
 * 1. Direct LAN WebSocket (`< 2 ms`, offline-capable) when host is reachable on the local subnet.
 * 2. WebRTC P2P DataChannel (direct STUN ~85% / automatic TURN relay ~15% for strict symmetric NAT).
 * 3. Transparent WebSocket Relay Fallback when corporate firewalls block UDP/WebRTC entirely.
 */
export async function connectHybridClientTransport(
  options: HybridConnectOptions,
): Promise<HybridConnectResult> {
  const attempts: Array<{ transport: string; ok: boolean; reason?: string }> = [];
  const preferLan = options.preferLan ?? true;
  const allowRelay = options.allowRelayFallback ?? true;

  // Tier 1: Direct LAN WebSocket probe
  if (preferLan && options.lanUrl) {
    options.onPhase?.('lan');
    const lanLink = new LanWebSocketPeerLink({
      peerId: options.targetPeerId,
      url: options.lanUrl,
      webSocketFactory: options.webSocketFactory,
      connectTimeoutMs: options.lanTimeoutMs ?? 450,
    });
    try {
      await lanLink.connect();
      attempts.push({ transport: 'lan-ws', ok: true });
      return { link: lanLink, selectedTransport: 'lan-ws', attempts };
    } catch (err) {
      lanLink.close('LAN probe failed');
      attempts.push({
        transport: 'lan-ws',
        ok: false,
        reason: err instanceof Error ? err.message : 'LAN unreachable',
      });
    }
  }

  // Tier 2: WebRTC P2P / Auto-TURN DataChannel
  options.onPhase?.('webrtc');
  let rtcLink: WebRtcPeerLink | null = null;
  try {
    rtcLink = new WebRtcPeerLink({
      peerId: options.targetPeerId,
      initiator: true,
      signaling: options.signaling,
      iceServers: options.iceServers,
      rtcFactory: options.rtcFactory,
      connectTimeoutMs: options.webrtcTimeoutMs ?? 8_000,
    });
    await rtcLink.startOffer();
    await rtcLink.waitUntilConnected();
    await rtcLink.refreshStats();
    attempts.push({ transport: rtcLink.transportKind, ok: true });
    return {
      link: rtcLink,
      selectedTransport: rtcLink.transportKind,
      attempts,
    };
  } catch (err) {
    // Release the peer connection and its signaling listener before falling back.
    rtcLink?.close('WebRTC attempt failed');
    attempts.push({
      transport: 'webrtc',
      ok: false,
      reason: err instanceof Error ? err.message : 'WebRTC negotiation failed',
    });
  }

  // Tier 3: Transparent Relay Fallback
  if (allowRelay && options.signaling.isConnected()) {
    options.onPhase?.('relay');
    const relayLink = new RelayFallbackPeerLink({
      peerId: options.targetPeerId,
      signaling: options.signaling,
    });
    attempts.push({ transport: 'relay', ok: true });
    return {
      link: relayLink,
      selectedTransport: 'relay',
      attempts,
    };
  }

  const summary = attempts.map((a) => `${a.transport}: ${a.reason ?? 'failed'}`).join('; ');
  throw new Error(`NO_TRANSPORT: all transports failed (${summary})`);
}
