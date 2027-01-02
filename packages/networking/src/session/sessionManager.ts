import type {
  ActorViewFilter,
  StorageAdapter,
  TokenRemainsReader,
  UserDocument,
  WorldDocument,
} from '@delve/shared';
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
  type PlayerRollResolver,
  type DoorUseValidator,
  type TokenMoveValidator,
} from '../sync/index.js';
import {
  RelayFallbackPeerLink,
  SignalingClient,
  WebRtcPeerLink,
  buildInviteUrl,
  signalingRoomUrl,
  type ConnectionState,
  type IceServerSpec,
  type PeerLink,
  type RtcPeerConnectionFactory,
  type SignalingIceBundle,
  type WebSocketFactory,
} from '../transport/index.js';
import {
  openInternetJoin,
  type InternetJoin,
  type InternetJoinPhase,
} from './internetConnector.js';
import { generateSessionCode, parseJoinCode } from './roomCode.js';

export interface OpenHostSessionOptions {
  world: WorldDocument;
  gmUser: UserDocument;
  storage: StorageAdapter;
  password?: string | null;
  roomCode?: string;
  /**
   * Signaling server base (`wss://host`, `https://host` or a bare host; omit for LAN-only or
   * loopback sessions). The room path `/ws/<code>` is added here.
   */
  signalingUrl?: string | null;
  /** The server the client build ships with: invite links name the server only when it differs. */
  defaultSignalingUrl?: string | null;
  /** Ping players for round-trip time and quality this often (default 4 s, 0 = off). */
  peerPingIntervalMs?: number;
  /** How long a relayed player's seat survives a dropped signaling socket (default 45 s). */
  relayLeaveGraceMs?: number;
  /** Optional LAN WebSocket endpoint advertised to peers on the same local subnet. */
  lanUrl?: string | null;
  publicBaseUrl?: string;
  batchWindowMs?: number;
  maxPeers?: number;
  tokenMoveValidator?: TokenMoveValidator;
  doorUseValidator?: DoorUseValidator;
  rollResolver?: PlayerRollResolver;
  /** What the game system shows of an actor to a player who does not own it. */
  actorView?: ActorViewFilter;
  /** What everybody may take from a dead creature. */
  tokenRemains?: TokenRemainsReader;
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
  /** Where TURN credentials come from (`stun-only` = players behind strict NAT use the relay). */
  iceProvider: SignalingIceBundle['provider'] | null;
  /** The session is reachable over the internet (signaling configured). */
  internet: boolean;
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
  private iceProvider: SignalingIceBundle['provider'] | null = null;
  private unsubSignaling: (() => void) | null = null;
  private unsubSignalingStatus: (() => void) | null = null;
  private readonly infoHandlers = new Set<(info: HostSessionInfo) => void>();
  private readonly leaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly relayLeaveGraceMs: number;

  constructor(options: OpenHostSessionOptions) {
    this.roomCode = parseJoinCode(options.roomCode ?? '') ?? generateSessionCode();
    this.lanUrl = options.lanUrl ?? null;
    this.joinUrl = buildInviteUrl(
      options.publicBaseUrl ?? 'https://play.delve.app',
      this.roomCode,
      options.signalingUrl ?? null,
      options.defaultSignalingUrl ?? null,
    );
    this.rtcFactory = options.rtcFactory;
    this.relayLeaveGraceMs = options.relayLeaveGraceMs ?? 45_000;

    this.state = new HostStateEngine({
      world: options.world,
      gmUser: options.gmUser,
      storage: options.storage,
      password: options.password,
      batchWindowMs: options.batchWindowMs ?? 16,
      maxPeers: options.maxPeers,
      tokenMoveValidator: options.tokenMoveValidator,
      doorUseValidator: options.doorUseValidator,
      rollResolver: options.rollResolver,
      actorView: options.actorView,
      tokenRemains: options.tokenRemains,
      delveIdentity: options.delveIdentity,
      peerPingIntervalMs: options.peerPingIntervalMs ?? 4_000,
    });

    this.assets = new HostAssetServer({
      host: this.state,
      storage: options.storage,
    });

    this.signaling = options.signalingUrl
      ? new SignalingClient({
          url: signalingRoomUrl(options.signalingUrl, this.roomCode),
          webSocketFactory: options.webSocketFactory,
        })
      : null;
  }

  /** Signaling connection and TURN status changes (for the invite dialog). */
  onInfoChange(handler: (info: HostSessionInfo) => void): () => void {
    this.infoHandlers.add(handler);
    return () => this.infoHandlers.delete(handler);
  }

  private emitInfo(): void {
    const info = this.getInfo();
    for (const h of this.infoHandlers) h(info);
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
      this.iceServers = reg.ice.iceServers;
      this.hasTurn = reg.ice.hasTurn;
      this.iceProvider = reg.ice.provider;

      this.unsubSignalingStatus = this.signaling.onStatusChange(() => this.emitInfo());
      this.unsubSignaling = this.signaling.onMessage((msg) => {
        if (msg.type === 'host.registered') {
          // Re-registered after a signaling reconnect: fresh TURN credentials.
          this.iceServers = msg.ice.iceServers;
          this.hasTurn = msg.ice.hasTurn;
          this.iceProvider = msg.ice.provider;
          this.emitInfo();
        } else if (msg.type === 'ice.config') {
          this.iceServers = msg.ice.iceServers;
          this.hasTurn = msg.ice.hasTurn;
          this.iceProvider = msg.ice.provider;
        } else if (msg.type === 'room.peerJoined') {
          this.cancelPeerLeave(msg.peerId);
          this.prepareWebRtcForPeer(msg.peerId, msg.renegotiate === true);
        } else if (msg.type === 'relay.frame') {
          this.cancelPeerLeave(msg.fromPeerId);
          this.ensureRelayLinkForPeer(msg.fromPeerId);
        } else if (msg.type === 'room.peerLeft') {
          this.handlePeerLeft(msg.peerId);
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
      iceProvider: this.iceProvider,
      internet: this.signaling !== null,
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
    this.unsubSignalingStatus?.();
    this.unsubSignalingStatus = null;
    this.infoHandlers.clear();
    for (const timer of this.leaveTimers.values()) clearTimeout(timer);
    this.leaveTimers.clear();
    for (const link of this.activePeerLinks.values()) {
      link.close('Host closed session');
    }
    this.activePeerLinks.clear();
    this.assets.dispose();
    this.state.dispose();
    this.signaling?.close();
  }

  /**
   * Gets ready for a player's WebRTC offer. A plain (re)join keeps a healthy link — the
   * player's signaling socket may simply have reconnected; `renegotiate` means the player lost
   * its link and is about to offer a new one, so the old link goes even if it still looks up.
   */
  private prepareWebRtcForPeer(peerId: string, renegotiate = false): void {
    if (!this.signaling) return;
    const prev = this.activePeerLinks.get(peerId);
    if (prev && prev.getState() === 'connected' && !renegotiate) return;

    const rtcLink = new WebRtcPeerLink({
      peerId,
      initiator: false,
      signaling: this.signaling,
      iceServers: this.iceServers,
      rtcFactory: this.rtcFactory,
    });
    this.activePeerLinks.set(peerId, rtcLink);
    // Attach first so the engine drops the old link's listeners before it is closed.
    this.state.attachPeer(rtcLink);
    if (prev && prev !== rtcLink) prev.close('Replaced by a renegotiated link');
  }

  /**
   * A player's signaling socket went away. A direct (LAN/WebRTC) link does not need it and stays
   * while it is up; a relay link waits a grace period, because the player's socket reconnects
   * with the same peer id and the seat (session, roster row) should survive a short drop.
   */
  private handlePeerLeft(peerId: string): void {
    const link = this.activePeerLinks.get(peerId);
    if (!link) {
      this.state.detachPeer(peerId);
      return;
    }
    if (link.transportKind !== 'relay') {
      if (link.getState() === 'connected') return;
      this.dropPeer(peerId, link);
      return;
    }
    this.cancelPeerLeave(peerId);
    this.leaveTimers.set(
      peerId,
      setTimeout(() => {
        this.leaveTimers.delete(peerId);
        this.dropPeer(peerId, link);
      }, this.relayLeaveGraceMs),
    );
  }

  private cancelPeerLeave(peerId: string): void {
    const timer = this.leaveTimers.get(peerId);
    if (timer === undefined) return;
    clearTimeout(timer);
    this.leaveTimers.delete(peerId);
  }

  private dropPeer(peerId: string, link: PeerLink): void {
    if (this.activePeerLinks.get(peerId) !== link) return;
    link.close('Peer left signaling room');
    this.activePeerLinks.delete(peerId);
    this.state.detachPeer(peerId);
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
  /** Signaling server base; the room path is added automatically. */
  signalingUrl?: string | null;
  /** Progress of the internet connection (join screen text). */
  onPhase?: (phase: InternetJoinPhase) => void;
  /** Called by `disconnect()`: releases what came with a `directLink` (its signaling client). */
  onDisconnect?: () => void;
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
  private internet: InternetJoin | null = null;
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

    this.internet = await openInternetJoin({
      signalingBase: this.options.signalingUrl,
      roomCode: this.roomCode,
      displayName: this.options.auth.displayName,
      preferLan: this.options.preferLan,
      lanTimeoutMs: this.options.lanTimeoutMs,
      webrtcTimeoutMs: this.options.webrtcTimeoutMs,
      allowRelayFallback: this.options.allowRelayFallback,
      webSocketFactory: this.options.webSocketFactory,
      rtcFactory: this.options.rtcFactory,
      onPhase: this.options.onPhase,
    });

    this.activeLink = this.internet.link;
    this.transportKind = this.internet.link.transportKind;
    await this.state.connect(this.activeLink);
    return this.getStatus();
  }

  /** The link to the host (a reconnecting one for internet sessions). */
  getLink(): PeerLink | null {
    return this.activeLink;
  }

  getStatus(): ClientSessionStatus {
    return {
      roomCode: this.roomCode,
      worldTitle: this.state.getWorldTitle(),
      userId: this.state.getUserId(),
      connectionState: this.activeLink?.getState() ?? 'idle',
      transportKind: this.activeLink?.transportKind ?? this.transportKind,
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
    this.internet?.close('User left session');
    this.internet = null;
    const release = this.options.onDisconnect;
    if (release) {
      try {
        release();
      } catch {
        // ignore
      }
    }
  }
}
