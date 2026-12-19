import type { StorageAdapter, UserDocument, WorldDocument } from '@delve/shared';
import {
  ClientAssetManager,
  HostAssetServer,
  type AssetTransferProgress,
} from '../assets/index.js';
import type { LobbyCharacterChoice, LobbyPlayerInfo, TransportKind } from '../protocol/index.js';
import {
  ClientStateEngine,
  HostStateEngine,
  type ClientAuthConfig,
  type DelveIdentityVerifier,
  type TokenMoveValidator,
} from '../sync/index.js';
import {
  RelayFallbackPeerLink,
  SignalingClient,
  WebRtcPeerLink,
  connectHybridClientTransport,
  type ConnectionState,
  type IceServerSpec,
  type PeerLink,
  type RtcPeerConnectionFactory,
  type WebSocketFactory,
} from '../transport/index.js';
import { buildSessionJoinUrl, generateSessionCode, parseJoinCode } from './roomCode.js';

export interface OpenHostSessionOptions {
  world: WorldDocument;
  gmUser: UserDocument;
  storage: StorageAdapter;
  password?: string | null;
  roomCode?: string;
  /** Signaling Worker WebSocket URL (omit for local/LAN-only or loopback session). */
  signalingUrl?: string | null;
  /** Optional LAN WebSocket endpoint advertised to peers on the same local subnet. */
  lanUrl?: string | null;
  publicBaseUrl?: string;
  batchWindowMs?: number;
  maxPeers?: number;
  tokenMoveValidator?: TokenMoveValidator;
  webSocketFactory?: WebSocketFactory;
  rtcFactory?: RtcPeerConnectionFactory;
  /** Verifies Delve identities of joining players (host bound to a Delve world); see `HostStateEngineOptions`. */
  delveIdentity?: DelveIdentityVerifier;
}

export interface HostSessionInfo {
  roomCode: string;
  joinUrl: string;
  lanUrl: string | null;
  hasPassword: boolean;
  hasTurn: boolean;
  signalingConnected: boolean;
}

/**
 * High-level Host Session controller uniting:
 * - `SignalingClient` (short code `DLV-XXXX`, SDP/ICE, TURN credentials)
 * - Automatic WebRTC + RelayFallback peer acceptance
 * - `HostStateEngine` (authoritative ACL + secret-filtered delta sync)
 * - `HostAssetServer` (64 KB SHA-256 prioritized chunk streaming)
 */
export class HostSessionController {
  readonly state: HostStateEngine;
  readonly assets: HostAssetServer;

  private readonly signaling: SignalingClient | null;
  private readonly rtcFactory?: RtcPeerConnectionFactory;
  private readonly activePeerLinks = new Map<string, PeerLink>();

  private roomCode: string;
  private joinUrl: string;
  private lanUrl: string | null;
  private iceServers: IceServerSpec[] = [];
  private hasTurn = false;
  private unsubSignaling: (() => void) | null = null;

  constructor(options: OpenHostSessionOptions) {
    this.roomCode = parseJoinCode(options.roomCode ?? '') ?? generateSessionCode();
    this.lanUrl = options.lanUrl ?? null;
    this.joinUrl = buildSessionJoinUrl(
      options.publicBaseUrl ?? 'https://play.delve.app',
      this.roomCode,
    );
    this.rtcFactory = options.rtcFactory;

    this.state = new HostStateEngine({
      world: options.world,
      gmUser: options.gmUser,
      storage: options.storage,
      password: options.password,
      batchWindowMs: options.batchWindowMs ?? 16,
      maxPeers: options.maxPeers,
      tokenMoveValidator: options.tokenMoveValidator,
      delveIdentity: options.delveIdentity,
    });

    this.assets = new HostAssetServer({
      host: this.state,
      storage: options.storage,
    });

    this.signaling = options.signalingUrl
      ? new SignalingClient({
          url: options.signalingUrl,
          webSocketFactory: options.webSocketFactory,
        })
      : null;
  }

  async open(): Promise<HostSessionInfo> {
    if (this.signaling) {
      await this.signaling.connect();
      const world = this.state.getWorld();
      const reg = await this.signaling.registerHost({
        roomCode: this.roomCode,
        worldTitle: world.title,
        hasPassword: this.state.hasPassword(),
        lanUrl: this.lanUrl,
      });

      this.roomCode = reg.roomCode;
      this.joinUrl = reg.joinUrl;
      this.iceServers = reg.ice.iceServers;
      this.hasTurn = reg.ice.hasTurn;

      this.unsubSignaling = this.signaling.onMessage((msg) => {
        if (msg.type === 'room.peerJoined') {
          this.prepareWebRtcForPeer(msg.peerId);
        } else if (msg.type === 'relay.frame') {
          this.ensureRelayLinkForPeer(msg.fromPeerId);
        } else if (msg.type === 'room.peerLeft') {
          const existing = this.activePeerLinks.get(msg.peerId);
          existing?.close('Peer left signaling room');
          this.activePeerLinks.delete(msg.peerId);
          this.state.detachPeer(msg.peerId);
        }
      });
    }

    return this.getInfo();
  }

  getInfo(): HostSessionInfo {
    return {
      roomCode: this.roomCode,
      joinUrl: this.joinUrl,
      lanUrl: this.lanUrl,
      hasPassword: this.state.hasPassword(),
      hasTurn: this.hasTurn,
      signalingConnected: this.signaling?.isConnected() ?? false,
    };
  }

  getPlayers(): LobbyPlayerInfo[] {
    return this.state.getLobbyPlayers();
  }

  /**
   * Attaches a direct peer link (LAN WebSocket server socket or in-memory loopback pair).
   */
  attachDirectPeer(link: PeerLink): void {
    this.activePeerLinks.set(link.peerId, link);
    this.state.attachPeer(link);
  }

  close(): void {
    this.unsubSignaling?.();
    this.unsubSignaling = null;
    for (const link of this.activePeerLinks.values()) {
      link.close('Host closed session');
    }
    this.activePeerLinks.clear();
    this.assets.dispose();
    this.state.dispose();
    this.signaling?.close();
  }

  private prepareWebRtcForPeer(peerId: string): void {
    if (!this.signaling) return;
    const prev = this.activePeerLinks.get(peerId);
    if (prev && prev.getState() === 'connected') return;

    const rtcLink = new WebRtcPeerLink({
      peerId,
      initiator: false,
      signaling: this.signaling,
      iceServers: this.iceServers,
      rtcFactory: this.rtcFactory,
    });
    this.activePeerLinks.set(peerId, rtcLink);
    this.state.attachPeer(rtcLink);
  }

  private ensureRelayLinkForPeer(peerId: string): void {
    if (!this.signaling) return;
    const current = this.activePeerLinks.get(peerId);
    if (current?.transportKind === 'relay') return;

    // Peer fell back to RelayFallbackTransport due to corporate firewall -> attach matching relay link!
    current?.close('Switched to relay fallback');
    const relayLink = new RelayFallbackPeerLink({
      peerId,
      signaling: this.signaling,
    });
    this.activePeerLinks.set(peerId, relayLink);
    this.state.attachPeer(relayLink);
  }
}

export interface JoinSessionOptions {
  /** Room code (`DLV-XXXX`) or full `#join/DLV-XXXX` URL. */
  roomCodeOrUrl: string;
  auth: ClientAuthConfig;
  storage: StorageAdapter;
  signalingUrl?: string | null;
  /** Optional direct link (for local LAN or loopback demo without signaling). */
  directLink?: PeerLink;
  lanTimeoutMs?: number;
  webrtcTimeoutMs?: number;
  preferLan?: boolean;
  allowRelayFallback?: boolean;
  pingIntervalMs?: number;
  webSocketFactory?: WebSocketFactory;
  rtcFactory?: RtcPeerConnectionFactory;
  fetchImpl?: typeof fetch;
}

export interface ClientSessionStatus {
  roomCode: string;
  worldTitle: string;
  userId: string | null;
  connectionState: ConnectionState;
  transportKind: TransportKind;
  rttMs: number;
  players: LobbyPlayerInfo[];
  availableCharacters: LobbyCharacterChoice[];
  assetProgress: AssetTransferProgress;
}

/**
 * High-level Client Session controller uniting:
 * - Room code / `#join/DLV-XXXX` URL parsing
 * - Automatic 3-tier transport negotiation (`LAN` -> `WebRTC P2P / Auto-TURN` -> `Relay`)
 * - `ClientStateEngine` (optimistic prediction, soft reconciliation, `sync.resume(lastSeq)`)
 * - `ClientAssetManager` (SHA-256 local OPFS/IndexedDB cache + 64 KB prioritized chunks)
 */
export class ClientSessionController {
  readonly state: ClientStateEngine;
  readonly assets: ClientAssetManager;
  readonly roomCode: string;

  private readonly options: JoinSessionOptions;
  private signaling: SignalingClient | null = null;
  private activeLink: PeerLink | null = null;
  private transportKind: TransportKind = 'memory';

  constructor(options: JoinSessionOptions) {
    const parsed = parseJoinCode(options.roomCodeOrUrl);
    if (!parsed) {
      throw new Error(`Invalid Delve session code: "${options.roomCodeOrUrl}"`);
    }
    this.roomCode = parsed;
    this.options = options;

    this.state = new ClientStateEngine({
      auth: options.auth,
      pingIntervalMs: options.pingIntervalMs ?? 5_000,
    });

    this.assets = new ClientAssetManager({
      client: this.state,
      storage: options.storage,
      fetchImpl: options.fetchImpl,
    });
  }

  async connect(): Promise<ClientSessionStatus> {
    if (this.options.directLink) {
      this.activeLink = this.options.directLink;
      this.transportKind = this.options.directLink.transportKind;
      await this.state.connect(this.activeLink);
      return this.getStatus();
    }

    if (!this.options.signalingUrl) {
      throw new Error('Either signalingUrl or directLink must be provided to join a session.');
    }

    this.signaling = new SignalingClient({
      url: this.options.signalingUrl,
      webSocketFactory: this.options.webSocketFactory,
    });
    await this.signaling.connect();

    const joined = await this.signaling.joinRoom({
      roomCode: this.roomCode,
      displayName: this.options.auth.displayName,
    });

    const negotiated = await connectHybridClientTransport({
      targetPeerId: 'host',
      signaling: this.signaling,
      iceServers: joined.ice.iceServers,
      lanUrl: joined.lanUrl,
      preferLan: this.options.preferLan ?? true,
      lanTimeoutMs: this.options.lanTimeoutMs,
      webrtcTimeoutMs: this.options.webrtcTimeoutMs,
      allowRelayFallback: this.options.allowRelayFallback ?? true,
      webSocketFactory: this.options.webSocketFactory,
      rtcFactory: this.options.rtcFactory,
    });

    this.activeLink = negotiated.link;
    this.transportKind = negotiated.selectedTransport;
    await this.state.connect(this.activeLink);
    return this.getStatus();
  }

  getStatus(): ClientSessionStatus {
    return {
      roomCode: this.roomCode,
      worldTitle: this.state.getWorldTitle(),
      userId: this.state.getUserId(),
      connectionState: this.activeLink?.getState() ?? 'idle',
      transportKind: this.transportKind,
      rttMs: this.state.getRttMs(),
      players: this.state.getLobbyPlayers(),
      availableCharacters: this.state.getAvailableCharacters(),
      assetProgress: this.assets.getProgress(),
    };
  }

  disconnect(): void {
    this.assets.dispose();
    this.state.dispose();
    this.activeLink?.close('User left session');
    this.activeLink = null;
    this.signaling?.close();
    this.signaling = null;
  }
}
