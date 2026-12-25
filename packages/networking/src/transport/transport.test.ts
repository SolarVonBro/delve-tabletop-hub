import { describe, expect, it } from 'vitest';
import {
  SignalingRoomCore,
  type SignalingSocketSink,
} from '../../../../apps/signaling/src/index.js';
import {
  LanWebSocketPeerLink,
  RelayFallbackPeerLink,
  SignalingClient,
  WebRtcPeerLink,
  connectHybridClientTransport,
  createMemoryTransportPair,
  encodeLanPacket,
  type RtcDataChannelLike,
  type RtcIceCandidateLike,
  type RtcPeerConnectionFactory,
  type RtcPeerConnectionLike,
  type RtcSessionDescriptionLike,
  type WebSocketFactory,
  type WebSocketLike,
} from './index.js';

/**
 * In-memory WebSocket bridge directly connected to a `SignalingRoomCore` instance.
 */
function createSignalingWsFactory(room: SignalingRoomCore): WebSocketFactory {
  return () => {
    let readyState = 0;
    const ws: WebSocketLike = {
      get readyState() {
        return readyState;
      },
      binaryType: 'arraybuffer',
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send(data) {
        if (typeof data === 'string') {
          void room.handleRawMessage(sink, data);
        }
      },
      close(code, reason) {
        readyState = 3;
        room.handleDisconnect(sink, reason ?? 'close');
        ws.onclose?.({ code, reason });
      },
    };
    const sink: SignalingSocketSink = {
      send(raw: string) {
        if (readyState === 1) {
          ws.onmessage?.({ data: raw });
        }
      },
      close(code?: number, reason?: string) {
        readyState = 3;
        ws.onclose?.({ code, reason });
      },
    };
    queueMicrotask(() => {
      if (readyState === 0) {
        readyState = 1;
        ws.onopen?.({});
      }
    });
    return ws;
  };
}

/**
 * Simulated dual-NAT RTCPeerConnection pair for deterministic Node testing.
 */
function createSimulatedRtcPair(mode: 'p2p' | 'turn' | 'blocked'): {
  hostFactory: RtcPeerConnectionFactory;
  clientFactory: RtcPeerConnectionFactory;
} {
  let hostPc: SimPc | null = null;
  let clientPc: SimPc | null = null;

  class SimDc implements RtcDataChannelLike {
    readonly label: string;
    readyState: 'connecting' | 'open' | 'closing' | 'closed' = 'connecting';
    bufferedAmount = 0;
    binaryType = 'arraybuffer';
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    peerDc: SimDc | null = null;

    constructor(label: string) {
      this.label = label;
    }

    open(): void {
      if (this.readyState === 'open') return;
      this.readyState = 'open';
      this.onopen?.();
    }

    send(data: ArrayBuffer | Uint8Array | string): void {
      if (this.readyState !== 'open' || !this.peerDc || this.peerDc.readyState !== 'open') return;
      const payload = data instanceof Uint8Array ? data.slice() : data;
      // As in Chrome: a larger message is refused.
      if (payload instanceof Uint8Array && payload.byteLength > 256 * 1024) {
        throw new TypeError('RTCDataChannel message is too large');
      }
      queueMicrotask(() => {
        this.peerDc?.onmessage?.({ data: payload });
      });
    }

    close(): void {
      this.readyState = 'closed';
      this.onclose?.();
    }
  }

  class SimPc implements RtcPeerConnectionLike {
    connectionState = 'new';
    iceConnectionState = 'new';
    onicecandidate: ((ev: { candidate: RtcIceCandidateLike | null }) => void) | null = null;
    ondatachannel: ((ev: { channel: RtcDataChannelLike }) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    oniceconnectionstatechange: (() => void) | null = null;
    private readonly channels: SimDc[] = [];
    private readonly isHost: boolean;

    constructor(isHost: boolean) {
      this.isHost = isHost;
    }

    private getRemote(): SimPc | null {
      return this.isHost ? clientPc : hostPc;
    }

    createDataChannel(label: string): RtcDataChannelLike {
      const dc = new SimDc(label);
      this.channels.push(dc);
      return dc;
    }

    async createOffer(): Promise<RtcSessionDescriptionLike> {
      return { type: 'offer', sdp: 'v=0 simulated-offer' };
    }

    async createAnswer(): Promise<RtcSessionDescriptionLike> {
      return { type: 'answer', sdp: 'v=0 simulated-answer' };
    }

    async setLocalDescription(): Promise<void> {
      queueMicrotask(() => {
        if (mode === 'blocked') {
          this.iceConnectionState = 'failed';
          this.connectionState = 'failed';
          this.oniceconnectionstatechange?.();
          this.onconnectionstatechange?.();
          return;
        }
        const candStr =
          mode === 'turn'
            ? 'candidate:1 1 udp 16777215 198.51.100.2 3478 typ relay raddr 10.0.0.2 rport 54000'
            : 'candidate:1 1 udp 2122260223 203.0.113.5 54321 typ srflx';
        this.onicecandidate?.({ candidate: { candidate: candStr, sdpMid: '0', sdpMLineIndex: 0 } });
      });
    }

    async setRemoteDescription(desc: RtcSessionDescriptionLike): Promise<void> {
      if (mode === 'blocked') return;
      if (desc.type === 'answer') {
        const remote = this.getRemote();
        if (!remote) return;
        this.connectionState = 'connected';
        this.iceConnectionState = 'connected';
        remote.connectionState = 'connected';
        remote.iceConnectionState = 'connected';
        for (const ch of this.channels) {
          const remoteCh = new SimDc(ch.label);
          ch.peerDc = remoteCh;
          remoteCh.peerDc = ch;
          remote.ondatachannel?.({ channel: remoteCh });
          ch.open();
          remoteCh.open();
        }
        this.onconnectionstatechange?.();
        remote.onconnectionstatechange?.();
      }
    }

    async addIceCandidate(): Promise<void> {
      // Accepted
    }

    async getStats(): Promise<Map<string, Record<string, unknown>>> {
      const map = new Map<string, Record<string, unknown>>();
      map.set('local', {
        type: 'local-candidate',
        candidateType: mode === 'turn' ? 'relay' : 'srflx',
      });
      map.set('remote', {
        type: 'remote-candidate',
        candidateType: mode === 'turn' ? 'relay' : 'srflx',
      });
      map.set('pair', {
        type: 'candidate-pair',
        state: 'succeeded',
        localCandidateId: 'local',
        remoteCandidateId: 'remote',
        currentRoundTripTime: mode === 'turn' ? 0.034 : 0.018,
      });
      return map;
    }

    close(): void {
      this.connectionState = 'closed';
      for (const ch of this.channels) ch.close();
    }
  }

  return {
    hostFactory: () => {
      hostPc = new SimPc(true);
      return hostPc;
    },
    clientFactory: () => {
      clientPc = new SimPc(false);
      return clientPc;
    },
  };
}

describe('@delve/networking — WebRTC, LAN, Relay, Hybrid & Memory transports', () => {
  it('completes WebRTC P2P and auto-TURN dual-channel handshakes through SignalingRoomCore', async () => {
    for (const mode of ['p2p', 'turn'] as const) {
      const room = new SignalingRoomCore({
        turnConfig: {
          turnSharedSecret: 'turn-secret',
          turnUrls: ['turn:turn.delve.app:3478'],
        },
      });
      const wsFactory = createSignalingWsFactory(room);

      const hostSig = new SignalingClient({
        url: 'wss://sig.delve.app/ws',
        webSocketFactory: wsFactory,
      });
      const clientSig = new SignalingClient({
        url: 'wss://sig.delve.app/ws',
        webSocketFactory: wsFactory,
      });
      await hostSig.connect();
      await clientSig.connect();

      const reg = await hostSig.registerHost({ roomCode: 'DLV-9K2M', worldTitle: 'Тест' });
      const rtcPair = createSimulatedRtcPair(mode);

      let hostLink: WebRtcPeerLink | null = null;
      hostSig.onMessage((msg) => {
        if (msg.type === 'room.peerJoined') {
          hostLink = new WebRtcPeerLink({
            peerId: msg.peerId,
            initiator: false,
            signaling: hostSig,
            iceServers: reg.ice.iceServers,
            rtcFactory: rtcPair.hostFactory,
          });
        }
      });

      const joined = await clientSig.joinRoom({
        roomCode: 'DLV-9K2M',
        peerId: 'peer_mobile_4g',
        displayName: 'Игрок 4G',
      });

      const clientLink = new WebRtcPeerLink({
        peerId: 'host',
        initiator: true,
        signaling: clientSig,
        iceServers: joined.ice.iceServers,
        rtcFactory: rtcPair.clientFactory,
      });

      await clientLink.startOffer();
      await clientLink.waitUntilConnected();
      await hostLink!.waitUntilConnected();

      const receivedOnHost: Array<{ ch: string; bytes: Uint8Array }> = [];
      hostLink!.onFrame((ch, bytes) => receivedOnHost.push({ ch, bytes }));

      clientLink.send('state', new Uint8Array([1, 2, 3, 4]));
      clientLink.send('ephemeral', new Uint8Array([9, 8]));
      // A world with a few prepared heroes is larger than one message may be.
      const world = Uint8Array.from({ length: 700_000 }, (_, i) => i % 251);
      expect(clientLink.send('state', world)).toBe(true);
      await new Promise((r) => setTimeout(r, 10));

      expect(receivedOnHost).toHaveLength(3);
      expect(receivedOnHost[0]?.ch).toBe('state');
      expect(receivedOnHost[1]?.ch).toBe('ephemeral');
      expect(Buffer.compare(receivedOnHost[2]!.bytes, world)).toBe(0);
      expect(clientLink.transportKind).toBe(mode === 'turn' ? 'webrtc-turn' : 'webrtc-p2p');

      clientLink.close();
      hostLink!.close();
      clientSig.close();
      hostSig.close();
    }
  });

  it('auto-falls back from unreachable LAN -> blocked WebRTC -> transparent RelayFallbackTransport', async () => {
    const room = new SignalingRoomCore();
    const wsFactory = createSignalingWsFactory(room);

    const hostSig = new SignalingClient({
      url: 'wss://sig.delve.app/ws',
      webSocketFactory: wsFactory,
    });
    const clientSig = new SignalingClient({
      url: 'wss://sig.delve.app/ws',
      webSocketFactory: wsFactory,
    });
    await hostSig.connect();
    await clientSig.connect();

    await hostSig.registerHost({
      roomCode: 'DLV-4F7P',
      lanUrl: 'ws://192.168.0.50:9090',
    });

    const hostRelay = new RelayFallbackPeerLink({
      peerId: 'peer_corp',
      signaling: hostSig,
    });
    const hostFrames: Uint8Array[] = [];
    hostRelay.onFrame((_ch, data) => hostFrames.push(data));

    const joined = await clientSig.joinRoom({
      roomCode: 'DLV-4F7P',
      peerId: 'peer_corp',
    });

    // LAN always fails with error; WebRTC is blocked by corporate firewall
    const failingLanWs: WebSocketFactory = () => {
      const ws: WebSocketLike = {
        readyState: 3,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send() {},
        close() {},
      };
      queueMicrotask(() => ws.onerror?.(new Error('ECONNREFUSED')));
      return ws;
    };

    const blockedRtc = createSimulatedRtcPair('blocked');
    const result = await connectHybridClientTransport({
      targetPeerId: 'host',
      signaling: clientSig,
      iceServers: joined.ice.iceServers,
      lanUrl: joined.lanUrl,
      lanTimeoutMs: 100,
      webrtcTimeoutMs: 250,
      webSocketFactory: failingLanWs,
      rtcFactory: blockedRtc.clientFactory,
    });

    expect(result.selectedTransport).toBe('relay');
    expect(result.attempts.map((a) => `${a.transport}:${a.ok}`)).toEqual([
      'lan-ws:false',
      'webrtc:false',
      'relay:true',
    ]);

    expect(result.link.send('state', new Uint8Array([0xaa, 0xbb, 0xcc]))).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(hostFrames).toHaveLength(1);
    expect(hostFrames[0]).toEqual(new Uint8Array([0xaa, 0xbb, 0xcc]));

    const world = Uint8Array.from({ length: 700_000 }, (_, i) => i % 251);
    expect(result.link.send('state', world)).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(hostFrames).toHaveLength(2);
    expect(Buffer.compare(hostFrames[1]!, world)).toBe(0);

    result.link.close();
    hostRelay.close();
    clientSig.close();
    hostSig.close();
  });

  it('multiplexes state and ephemeral channels over LanWebSocketPeerLink and MemoryPeerLink', async () => {
    const serverInbox: Uint8Array[] = [];
    let serverSocket: WebSocketLike | null = null;
    const lanWsFactory: WebSocketFactory = () => {
      let readyState = 0;
      const ws: WebSocketLike = {
        get readyState() {
          return readyState;
        },
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send(data) {
          if (data instanceof Uint8Array) serverInbox.push(data);
        },
        close() {
          readyState = 3;
          ws.onclose?.({ code: 1000, reason: 'closed' });
        },
      };
      serverSocket = ws;
      queueMicrotask(() => {
        readyState = 1;
        ws.onopen?.({});
      });
      return ws;
    };

    const lan = new LanWebSocketPeerLink({
      peerId: 'host',
      url: 'ws://127.0.0.1:8787',
      webSocketFactory: lanWsFactory,
    });
    await lan.connect();
    expect(lan.getState()).toBe('connected');

    const clientInbox: Array<{ ch: string; data: Uint8Array }> = [];
    lan.onFrame((ch, data) => clientInbox.push({ ch, data }));

    lan.send('state', new Uint8Array([10, 20]));
    lan.send('ephemeral', new Uint8Array([30]));
    expect(serverInbox).toHaveLength(2);
    expect(serverInbox[0]?.[0]).toBe(0x00);
    expect(serverInbox[1]?.[0]).toBe(0x01);

    serverSocket!.onmessage?.({ data: encodeLanPacket('ephemeral', new Uint8Array([77, 88])) });
    expect(clientInbox).toEqual([{ ch: 'ephemeral', data: new Uint8Array([77, 88]) }]);
    lan.close();

    // Memory link drop & restore
    const { hostLink, clientLink } = createMemoryTransportPair('p_1', {
      oneWayLatencyMs: 5,
      transportKind: 'webrtc-p2p',
    });
    expect(clientLink.getMetrics().rttMs).toBe(10);
    clientLink.simulateNetworkDrop();
    expect(clientLink.getState()).toBe('disconnected');
    expect(clientLink.send('state', new Uint8Array([1]))).toBe(false);
    clientLink.simulateNetworkRestore();
    expect(clientLink.getState()).toBe('connected');
    expect(clientLink.getMetrics().reconnectAttempts).toBe(1);
    hostLink.close();
  });
});
