import {
  ReconnectingPeerLink,
  SignalingClient,
  connectHybridClientTransport,
  signalingRoomUrl,
  type PeerLink,
  type RtcPeerConnectionFactory,
  type SignalingIceBundle,
  type WebSocketFactory,
} from '../transport/index.js';

/** What the join screen says while connecting. */
export type InternetJoinPhase =
  | 'signaling' // reaching the signaling server
  | 'room' // asking for the room
  | 'host' // the room exists, waiting for the host to come online
  | 'lan' // trying the host's local network address
  | 'webrtc' // direct (P2P) or TURN connection
  | 'relay' // last resort: frames relayed by the signaling server
  | 'connected';

export interface InternetJoinOptions {
  /** Signaling server base (`wss://…`, `https://…` or a bare host). */
  signalingBase: string;
  roomCode: string;
  displayName: string;
  /** Reuse a peer id (e.g. from a previous tab) so the host recognizes the seat. */
  peerId?: string;
  preferLan?: boolean;
  lanTimeoutMs?: number;
  webrtcTimeoutMs?: number;
  allowRelayFallback?: boolean;
  /** How long to wait for an offline host before `HOST_OFFLINE` (default 15 s). */
  hostWaitMs?: number;
  webSocketFactory?: WebSocketFactory;
  rtcFactory?: RtcPeerConnectionFactory;
  onPhase?: (phase: InternetJoinPhase) => void;
  /** Reconnect attempt `n` started (no error) or failed (with error). */
  onReconnectAttempt?: (attempt: number, error?: unknown) => void;
  /** Reconnect tuning (tests). */
  backoffMs?: readonly number[];
  giveUpAfterMs?: number;
  stallTimeoutMs?: number;
}

export interface InternetJoinInfo {
  roomCode: string;
  peerId: string;
  worldTitle: string;
  hasPassword: boolean;
  lanUrl: string | null;
  ice: SignalingIceBundle;
}

export interface InternetJoin {
  /** The link to the host; survives transport changes. */
  link: ReconnectingPeerLink;
  signaling: SignalingClient;
  info: () => InternetJoinInfo;
  close(reason?: string): void;
}

/**
 * Joins a game through the signaling server with zero settings: finds the room, waits for the
 * host, then negotiates LAN → WebRTC (direct or TURN) → server relay. Later drops are healed by
 * renegotiating a fresh link (`peer.join` with `renegotiate`), keeping the same seat.
 */
export async function openInternetJoin(options: InternetJoinOptions): Promise<InternetJoin> {
  const signaling = new SignalingClient({
    url: signalingRoomUrl(options.signalingBase, options.roomCode),
    webSocketFactory: options.webSocketFactory,
  });
  let peerId = options.peerId;
  let info: InternetJoinInfo | null = null;

  const connectOnce = async (attempt: number): Promise<PeerLink> => {
    options.onPhase?.('signaling');
    await signaling.connect();
    options.onPhase?.('room');
    const joined = await signaling.joinRoom({
      roomCode: options.roomCode,
      peerId,
      displayName: options.displayName,
      ...(attempt > 0 ? { renegotiate: true } : {}),
    });
    peerId = joined.peerId;
    info = {
      roomCode: joined.roomCode,
      peerId: joined.peerId,
      worldTitle: joined.worldTitle,
      hasPassword: joined.hasPassword,
      lanUrl: joined.lanUrl,
      ice: joined.ice,
    };
    if (!joined.hostOnline) options.onPhase?.('host');
    await signaling.waitForHostOnline(joined.hostOnline, options.hostWaitMs ?? 15_000);
    const negotiated = await connectHybridClientTransport({
      targetPeerId: 'host',
      signaling,
      iceServers: joined.ice.iceServers,
      lanUrl: joined.lanUrl,
      preferLan: options.preferLan ?? true,
      lanTimeoutMs: options.lanTimeoutMs,
      webrtcTimeoutMs: options.webrtcTimeoutMs,
      allowRelayFallback: options.allowRelayFallback ?? true,
      webSocketFactory: options.webSocketFactory,
      rtcFactory: options.rtcFactory,
      onPhase: options.onPhase,
    });
    options.onPhase?.('connected');
    return negotiated.link;
  };

  const link = new ReconnectingPeerLink({
    peerId: 'host',
    connect: connectOnce,
    onAttempt: options.onReconnectAttempt,
    backoffMs: options.backoffMs,
    giveUpAfterMs: options.giveUpAfterMs,
    stallTimeoutMs: options.stallTimeoutMs,
  });
  try {
    await link.start();
  } catch (err) {
    link.close('join failed');
    signaling.close();
    throw err;
  }

  return {
    link,
    signaling,
    info: () => info!,
    close(reason = 'left') {
      link.close(reason);
      signaling.close();
    },
  };
}
