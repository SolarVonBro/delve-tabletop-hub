import { describe, expect, it } from 'vitest';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  type SceneDocument,
} from '@delve/shared';
import {
  SignalingRoomCore,
  type SignalingSocketSink,
} from '../../../../apps/signaling/src/index.js';
import { ASSET_PRIORITIES } from '../protocol/index.js';
import {
  createMemoryTransportPair,
  type RtcDataChannelLike,
  type RtcIceCandidateLike,
  type RtcPeerConnectionFactory,
  type RtcPeerConnectionLike,
  type RtcSessionDescriptionLike,
  type WebSocketFactory,
  type WebSocketLike,
} from '../transport/index.js';
import { ClientSessionController, HostSessionController } from './index.js';

// Wall-clock budgets hold on a dev machine; shared CI runners are slower and noisy.
const PERF_SLACK = process.env.CI ? 4 : 1;

function makeBytes(size: number, seed: number): Uint8Array {
  const buf = new Uint8Array(size);
  let s = seed | 1;
  for (let i = 0; i < size; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    buf[i] = s & 0xff;
  }
  return buf;
}

/**
 * Emulates the deployed Worker: every `/ws/<ROOM>` URL reaches its own room (Durable Object),
 * so a client that forgets the code in the URL lands in an empty room, as in production.
 */
function createRoomWsFactory(rooms: (code: string) => SignalingRoomCore): WebSocketFactory {
  return (url: string) => {
    // Reject LAN probe URLs to simulate two devices behind separate NATs (home router + mobile 4G)
    if (url.startsWith('ws://192.168.')) {
      const dead: WebSocketLike = {
        readyState: 3,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send() {},
        close() {},
      };
      queueMicrotask(() => dead.onerror?.(new Error('LAN unreachable across NAT')));
      return dead;
    }

    const code = decodeURIComponent(url.match(/\/ws\/([^/?#]+)/)?.[1] ?? 'NO-ROOM');
    const room = rooms(code);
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
        if (readyState === 1) ws.onmessage?.({ data: raw });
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

function createCrossNatRtcPair(oneWayDelayMs: number): {
  hostFactory: RtcPeerConnectionFactory;
  clientFactory: RtcPeerConnectionFactory;
} {
  let hostPc: DualNatPc | null = null;
  let clientPc: DualNatPc | null = null;
  let created = 0;

  class DualNatDc implements RtcDataChannelLike {
    readonly label: string;
    readyState: 'connecting' | 'open' | 'closing' | 'closed' = 'connecting';
    bufferedAmount = 0;
    binaryType = 'arraybuffer';
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    peer: DualNatDc | null = null;

    constructor(label: string) {
      this.label = label;
    }

    open(): void {
      if (this.readyState === 'open') return;
      this.readyState = 'open';
      this.onopen?.();
    }

    send(data: ArrayBuffer | Uint8Array | string): void {
      if (this.readyState !== 'open' || !this.peer || this.peer.readyState !== 'open') return;
      const copy = data instanceof Uint8Array ? data.slice() : data;
      const target = this.peer;
      if (oneWayDelayMs <= 0) {
        queueMicrotask(() => target.onmessage?.({ data: copy }));
      } else {
        setTimeout(() => {
          if (target.readyState === 'open') target.onmessage?.({ data: copy });
        }, oneWayDelayMs);
      }
    }

    close(): void {
      this.readyState = 'closed';
      this.onclose?.();
    }
  }

  class DualNatPc implements RtcPeerConnectionLike {
    connectionState = 'new';
    iceConnectionState = 'new';
    onicecandidate: ((ev: { candidate: RtcIceCandidateLike | null }) => void) | null = null;
    ondatachannel: ((ev: { channel: RtcDataChannelLike }) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    oniceconnectionstatechange: (() => void) | null = null;
    private readonly channels: DualNatDc[] = [];
    private readonly isHost: boolean;

    constructor(isHost: boolean) {
      this.isHost = isHost;
    }

    createDataChannel(label: string): RtcDataChannelLike {
      const dc = new DualNatDc(label);
      this.channels.push(dc);
      return dc;
    }

    async createOffer(): Promise<RtcSessionDescriptionLike> {
      return { type: 'offer', sdp: 'v=0 cross-nat-offer' };
    }

    async createAnswer(): Promise<RtcSessionDescriptionLike> {
      return { type: 'answer', sdp: 'v=0 cross-nat-answer' };
    }

    async setLocalDescription(): Promise<void> {
      queueMicrotask(() => {
        // Symmetric 4G NAT triggers automatic Cloudflare/coturn TURN relay candidate
        this.onicecandidate?.({
          candidate: {
            candidate: 'candidate:1 1 udp 16777215 198.51.100.10 3478 typ relay',
            sdpMid: '0',
            sdpMLineIndex: 0,
          },
        });
      });
    }

    async setRemoteDescription(desc: RtcSessionDescriptionLike): Promise<void> {
      if (desc.type === 'answer') {
        const remote = this.isHost ? clientPc : hostPc;
        if (!remote) return;
        this.connectionState = 'connected';
        this.iceConnectionState = 'connected';
        remote.connectionState = 'connected';
        remote.iceConnectionState = 'connected';
        for (const ch of this.channels) {
          const remoteCh = new DualNatDc(ch.label);
          ch.peer = remoteCh;
          remoteCh.peer = ch;
          remote.ondatachannel?.({ channel: remoteCh });
          ch.open();
          remoteCh.open();
        }
        this.onconnectionstatechange?.();
        remote.onconnectionstatechange?.();
      }
    }

    async addIceCandidate(): Promise<void> {}

    async getStats(): Promise<Map<string, Record<string, unknown>>> {
      const m = new Map<string, Record<string, unknown>>();
      m.set('l', { type: 'local-candidate', candidateType: 'relay' });
      m.set('r', { type: 'remote-candidate', candidateType: 'srflx' });
      m.set('p', {
        type: 'candidate-pair',
        state: 'succeeded',
        localCandidateId: 'l',
        remoteCandidateId: 'r',
        currentRoundTripTime: (oneWayDelayMs * 2) / 1000,
      });
      return m;
    }

    close(): void {
      this.connectionState = 'closed';
      for (const ch of this.channels) ch.close();
    }
  }

  return {
    hostFactory: () => {
      created += 1;
      hostPc = new DualNatPc(true);
      return hostPc;
    },
    clientFactory: () => {
      created += 1;
      clientPc = new DualNatPc(false);
      return clientPc;
    },
    /** Kills the player's current connection, as a network switch on a phone would. */
    breakClient: () => {
      const pc = clientPc;
      if (!pc) return;
      pc.connectionState = 'failed';
      pc.iceConnectionState = 'failed';
      pc.oniceconnectionstatechange?.();
    },
    peerConnectionsCreated: () => created,
  };
}

function createRoomDirectory() {
  const rooms = new Map<string, SignalingRoomCore>();
  const turnConfig = {
    turnSharedSecret: 'delve-turn-hmac-secret',
    turnUrls: ['turn:turn.delve.app:3478?transport=udp', 'turns:turn.delve.app:443?transport=tcp'],
  };
  const get = (code: string) => {
    let room = rooms.get(code);
    if (!room) {
      room = new SignalingRoomCore({
        publicClientUrl: 'https://play.delve.app',
        boundRoomCode: code,
        turnConfig,
      });
      rooms.set(code, room);
    }
    return room;
  };
  return { get, rooms };
}

describe('Phase 5 Readiness E2E — Cross-NAT Room Code, 4K Scene Transfer, <40ms Move, Reconnect', () => {
  it('connects Home NAT host and Mobile 4G player via DLV-XXXX link, transfers 4K tiled scene, moves tokens < 40 ms, and survives network drop', async () => {
    const hostStorage = new MemoryStorageAdapter();
    const clientStorage = new MemoryStorageAdapter();
    await hostStorage.open();
    await clientStorage.open();

    // 1. Signaling rooms with TURN credentials (home NAT + symmetric 4G NAT)
    const directory = createRoomDirectory();
    const wsFactory = createRoomWsFactory(directory.get);
    const rtcPair = createCrossNatRtcPair(6); // ~12 ms simulated RTT (< 40 ms budget)

    // 2. Host opens world with a 4K (4096x4096) scene + hero + hidden boss
    const heroActor = createDocument('Actor', {
      name: 'Валирий',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    });
    const bossActor = createDocument('Actor', {
      name: 'Лич-Архимаг',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    const heroToken = createDocument('Token', {
      name: 'Валирий',
      actorId: heroActor.id,
      x: 400,
      y: 400,
      hidden: false,
    });
    const hiddenBoss = createDocument('Token', {
      name: 'Скрытый Лич',
      actorId: bossActor.id,
      x: 3200,
      y: 3200,
      hidden: true,
    });
    const scene4k: SceneDocument = createDocument('Scene', {
      name: 'Цитадель 4K',
      width: 4096,
      height: 4096,
      active: true,
      tokens: [heroToken, hiddenBoss],
    });
    const world = createDocument('World', {
      title: 'Кампания Дельвы',
      activeSceneId: scene4k.id,
    });
    const gmUser = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });

    const hostSession = new HostSessionController({
      world,
      gmUser,
      storage: hostStorage,
      password: 'tavern-secret',
      signalingUrl: 'wss://signaling.delve.app/ws',
      defaultSignalingUrl: 'https://signaling.delve.app',
      lanUrl: 'ws://192.168.1.15:8787',
      batchWindowMs: 0,
      webSocketFactory: wsFactory,
      rtcFactory: rtcPair.hostFactory,
    });

    hostSession.state.upsertDocument('Actor', heroActor, { broadcast: false });
    hostSession.state.upsertDocument('Actor', bossActor, { broadcast: false });
    hostSession.state.upsertDocument('Scene', scene4k, { broadcast: false });

    const info = await hostSession.open();
    expect(info.roomCode).toMatch(/^DLV-[A-Z0-9]{4}$/);
    expect(info.joinUrl).toBe(`https://play.delve.app/#join/${info.roomCode}`);
    expect(info.hasTurn).toBe(true);

    // Register 4K scene assets on host: 120 KB LOD0 preview + 4x 96 KB visible tiles + 2x 128 KB background tiles
    const preview4k = await hostSession.assets.registerAsset(makeBytes(120 * 1024, 1), {
      mimeType: 'image/webp',
      priority: ASSET_PRIORITIES.CRITICAL,
      filename: 'citadel-4k-preview.webp',
    });
    const visibleTile = await hostSession.assets.registerAsset(makeBytes(96 * 1024, 2), {
      mimeType: 'image/webp',
      priority: ASSET_PRIORITIES.CRITICAL,
      filename: 'tile-z2-0-0.webp',
    });
    const bgTile1 = await hostSession.assets.registerAsset(makeBytes(128 * 1024, 3), {
      mimeType: 'image/webp',
      priority: ASSET_PRIORITIES.NORMAL,
      filename: 'tile-z2-3-3.webp',
    });
    const bgTile2 = await hostSession.assets.registerAsset(makeBytes(128 * 1024, 4), {
      mimeType: 'image/webp',
      priority: ASSET_PRIORITIES.NORMAL,
      filename: 'tile-z2-3-4.webp',
    });

    // 3. Mobile 4G player clicks the 1-click `#join/DLV-XXXX` invitation link
    const clientSession = new ClientSessionController({
      roomCodeOrUrl: info.joinUrl,
      signalingUrl: 'wss://signaling.delve.app/ws',
      storage: clientStorage,
      pingIntervalMs: 0,
      lanTimeoutMs: 50,
      webrtcTimeoutMs: 2_000,
      webSocketFactory: wsFactory,
      rtcFactory: rtcPair.clientFactory,
      auth: {
        displayName: 'София (4G)',
        authMethod: 'delve',
        delveUid: 'delve_uid_sofia',
        email: 'sofia@delve.app',
        password: 'tavern-secret',
      },
    });

    const status = await clientSession.connect();
    expect(status.roomCode).toBe(info.roomCode);
    expect(status.transportKind).toBe('webrtc-turn');
    expect(status.connectionState).toBe('connected');
    expect(status.availableCharacters.map((c) => c.actorId)).toEqual([heroActor.id]);

    // Select character in lobby
    await clientSession.state.selectCharacter(heroActor.id);

    // Wait for filtered 4K scene snapshot
    await new Promise((r) => setTimeout(r, 25));
    const clientScene = clientSession.state.getDocument('Scene', scene4k.id)!;
    expect(clientScene.width).toBe(4096);
    expect(clientScene.height).toBe(4096);
    expect(clientScene.tokens.map((t) => t.id)).toEqual([heroToken.id]); // Hidden boss excluded!

    // 4. Broadcast 4K asset manifest -> streamed in 64 KB chunks with priority ordering
    hostSession.assets.broadcastManifest([bgTile2, bgTile1, visibleTile, preview4k], scene4k.id);
    await Promise.all([
      clientSession.assets.waitForAsset(preview4k.hash),
      clientSession.assets.waitForAsset(visibleTile.hash),
      clientSession.assets.waitForAsset(bgTile1.hash),
      clientSession.assets.waitForAsset(bgTile2.hash),
    ]);
    const order = clientSession.assets.getCompletionOrder();
    expect(order.indexOf(preview4k.hash)).toBeLessThan(order.indexOf(bgTile2.hash));
    expect(order.indexOf(visibleTile.hash)).toBeLessThan(order.indexOf(bgTile2.hash));

    // 5. Token movement latency < 40 ms + optimistic instant response
    const moveStart = performance.now();
    const movePromise = clientSession.state.moveTokenOptimistic(scene4k.id, heroToken.id, 650, 720);
    // Instant local prediction before RTT
    expect(clientSession.state.getDocument('Scene', scene4k.id)!.tokens[0]?.x).toBe(650);
    await movePromise;
    const moveElapsedMs = performance.now() - moveStart;
    expect(moveElapsedMs).toBeLessThan(40 * PERF_SLACK);
    expect(hostSession.state.getDocument('Scene', scene4k.id)!.tokens[0]?.x).toBe(650);

    // 6. Simulate mid-session network outage + replacement reconnected link with `sync.resume(lastSeq)`
    const seqBeforeOutage = clientSession.state.getLastSeq();
    const reconnectPair = createMemoryTransportPair('peer_4g_reconnected', {
      oneWayLatencyMs: 4,
      transportKind: 'webrtc-p2p',
    });

    // While client is disconnected, GM moves hero to 900, 950 and advances world time
    const hostSceneNow = hostSession.state.getDocument('Scene', scene4k.id)!;
    hostSession.state.upsertDocument('Scene', {
      ...hostSceneNow,
      tokens: hostSceneNow.tokens.map((t) =>
        t.id === heroToken.id ? { ...t, x: 900, y: 950 } : { ...t, x: 2500 },
      ),
    });

    hostSession.attachDirectPeer(reconnectPair.hostLink);
    const resumedWelcome = await clientSession.state.connect(reconnectPair.clientLink);
    await new Promise((r) => setTimeout(r, 25));

    expect(resumedWelcome.resumed).toBe(true);
    expect(clientSession.state.getLastSeq()).toBeGreaterThan(seqBeforeOutage);
    expect(clientSession.state.getLastSeq()).toBe(hostSession.state.getSeq());
    const syncedScene = clientSession.state.getDocument('Scene', scene4k.id)!;
    expect(syncedScene.tokens.map((t) => t.id)).toEqual([heroToken.id]);
    expect(syncedScene.tokens[0]?.x).toBe(900);
    expect(syncedScene.tokens[0]?.y).toBe(950);

    // Exactly one room was used, and it stores zero game content.
    expect([...directory.rooms.keys()]).toEqual([info.roomCode]);
    expect(directory.get(info.roomCode).getStats().storedGameBytes).toBe(0);

    clientSession.disconnect();
    hostSession.close();
  });

  it('heals a dropped player link by renegotiating through signaling and keeps quality bars live', async () => {
    const hostStorage = new MemoryStorageAdapter();
    const clientStorage = new MemoryStorageAdapter();
    await hostStorage.open();
    await clientStorage.open();
    const directory = createRoomDirectory();
    const wsFactory = createRoomWsFactory(directory.get);
    const rtc = createCrossNatRtcPair(3);

    const token = createDocument('Token', { name: 'Мира', x: 100, y: 100 });
    const scene = createDocument('Scene', { name: 'Мост', active: true, tokens: [token] });
    const world = createDocument('World', { title: 'Мост', activeSceneId: scene.id });
    const gmUser = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    const host = new HostSessionController({
      world,
      gmUser,
      storage: hostStorage,
      signalingUrl: 'signaling.delve.app',
      batchWindowMs: 0,
      peerPingIntervalMs: 20,
      webSocketFactory: wsFactory,
      rtcFactory: rtc.hostFactory,
      publicBaseUrl: 'https://solarvonbro.github.io/delve-tabletop-hub/',
    });
    host.state.upsertDocument('Scene', scene, { broadcast: false });
    const info = await host.open();
    // A non-default server travels inside the invite link.
    expect(info.joinUrl).toBe(
      `https://solarvonbro.github.io/delve-tabletop-hub/?signaling=wss%3A%2F%2Fsignaling.delve.app#join/${info.roomCode}`,
    );
    expect(info.internet).toBe(true);
    expect(info.iceProvider).toBe('coturn-hmac');

    const phases: string[] = [];
    const client = new ClientSessionController({
      roomCodeOrUrl: info.joinUrl,
      signalingUrl: 'https://signaling.delve.app/',
      storage: clientStorage,
      pingIntervalMs: 0,
      webrtcTimeoutMs: 2_000,
      webSocketFactory: wsFactory,
      rtcFactory: rtc.clientFactory,
      onPhase: (p) => phases.push(p),
      auth: { displayName: 'Мира', authMethod: 'guest' },
    });
    await client.connect();
    expect(phases).toEqual(['signaling', 'room', 'webrtc', 'connected']);
    expect(client.getStatus().transportKind).toBe('webrtc-turn');

    // Host pings: the player's bars are measured and reach the roster.
    await new Promise((r) => setTimeout(r, 120));
    const seen = host.getPlayers().find((p) => p.name === 'Мира');
    expect(seen?.quality).toBe('good');
    expect(seen?.transportKind).toBe('webrtc-turn');
    expect(client.state.getLobbyPlayers().find((p) => p.name === 'Мира')?.quality).toBe('good');

    // The phone switches networks: the WebRTC connection dies.
    const before = rtc.peerConnectionsCreated();
    rtc.breakClient();
    expect(client.getStatus().connectionState).toBe('reconnecting');
    // Meanwhile the GM moves the token.
    const hostScene = host.state.getDocument('Scene', scene.id)!;
    host.state.upsertDocument('Scene', {
      ...hostScene,
      tokens: hostScene.tokens.map((t) => ({ ...t, x: 640 })),
    });

    for (let i = 0; i < 60 && client.getStatus().connectionState !== 'connected'; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    await new Promise((r) => setTimeout(r, 30));
    expect(client.getStatus().connectionState).toBe('connected');
    expect(rtc.peerConnectionsCreated()).toBe(before + 2); // one new pc on each side
    expect(client.state.didResumeLastReconnect()).toBe(true);
    expect(client.state.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(640);
    expect(client.state.getLastSeq()).toBe(host.state.getSeq());
    expect(host.getPlayers().filter((p) => p.name === 'Мира')).toHaveLength(1);

    client.disconnect();
    host.close();
  });

  for (const route of ['relay', 'direct'] as const) {
    it(`keeps the player's seat when only their signaling socket drops (${route})`, async () => {
      const hostStorage = new MemoryStorageAdapter();
      const clientStorage = new MemoryStorageAdapter();
      await hostStorage.open();
      await clientStorage.open();
      const directory = createRoomDirectory();
      const wsFactory = createRoomWsFactory(directory.get);
      const clientSockets: WebSocketLike[] = [];
      const clientWs: WebSocketFactory = (url) => {
        const ws = wsFactory(url);
        clientSockets.push(ws);
        return ws;
      };
      const rtc = createCrossNatRtcPair(2);
      const blocked: RtcPeerConnectionFactory = () => {
        throw new Error('WebRTC blocked by the network');
      };

      const token = createDocument('Token', { name: 'Мира', x: 100, y: 100 });
      const scene = createDocument('Scene', { name: 'Мост', active: true, tokens: [token] });
      const world = createDocument('World', { title: 'Мост', activeSceneId: scene.id });
      const gmUser = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
      const host = new HostSessionController({
        world,
        gmUser,
        storage: hostStorage,
        signalingUrl: 'signaling.delve.app',
        defaultSignalingUrl: 'signaling.delve.app',
        batchWindowMs: 0,
        peerPingIntervalMs: 0,
        webSocketFactory: wsFactory,
        rtcFactory: rtc.hostFactory,
        publicBaseUrl: 'https://solarvonbro.github.io/delve-tabletop-hub/',
      });
      host.state.upsertDocument('Scene', scene, { broadcast: false });
      const info = await host.open();

      const client = new ClientSessionController({
        roomCodeOrUrl: info.joinUrl,
        signalingUrl: 'signaling.delve.app',
        storage: clientStorage,
        pingIntervalMs: 0,
        webrtcTimeoutMs: 2_000,
        webSocketFactory: clientWs,
        rtcFactory: route === 'relay' ? blocked : rtc.clientFactory,
        auth: { displayName: 'Мира', authMethod: 'guest' },
      });
      await client.connect();
      expect(client.getStatus().transportKind).toBe(route === 'relay' ? 'relay' : 'webrtc-turn');
      const pcsBefore = rtc.peerConnectionsCreated();

      // The player's socket to the signaling server dies (Wi-Fi hiccup, server redeploy).
      clientSockets.at(-1)!.close(1006, 'network');
      const hostScene = host.state.getDocument('Scene', scene.id)!;
      host.state.upsertDocument('Scene', {
        ...hostScene,
        tokens: hostScene.tokens.map((t) => ({ ...t, x: 512 })),
      });

      for (let i = 0; i < 80; i++) {
        const x = client.state.getDocument('Scene', scene.id)?.tokens[0]?.x;
        if (x === 512 && client.getStatus().connectionState === 'connected') break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(client.getStatus().connectionState).toBe('connected');
      expect(client.state.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(512);
      expect(client.state.getLastSeq()).toBe(host.state.getSeq());
      // Same seat: one roster row, online; a direct link was never torn down.
      const rows = host.getPlayers().filter((p) => p.name === 'Мира');
      expect(rows).toHaveLength(1);
      expect(rows[0]!.online).toBe(true);
      if (route === 'direct') expect(rtc.peerConnectionsCreated()).toBe(pcsBefore);

      client.disconnect();
      host.close();
    });
  }

  it("catches a relayed player up after the GM's own signaling socket blinks", async () => {
    const hostStorage = new MemoryStorageAdapter();
    const clientStorage = new MemoryStorageAdapter();
    await hostStorage.open();
    await clientStorage.open();
    const directory = createRoomDirectory();
    const wsFactory = createRoomWsFactory(directory.get);
    const hostSockets: WebSocketLike[] = [];
    const hostWs: WebSocketFactory = (url) => {
      const ws = wsFactory(url);
      hostSockets.push(ws);
      return ws;
    };
    const rtc = createCrossNatRtcPair(2);

    const token = createDocument('Token', { name: 'Мира', x: 100, y: 100 });
    const scene = createDocument('Scene', { name: 'Мост', active: true, tokens: [token] });
    const world = createDocument('World', { title: 'Мост', activeSceneId: scene.id });
    const gmUser = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    const host = new HostSessionController({
      world,
      gmUser,
      storage: hostStorage,
      signalingUrl: 'signaling.delve.app',
      defaultSignalingUrl: 'signaling.delve.app',
      batchWindowMs: 0,
      peerPingIntervalMs: 0,
      webSocketFactory: hostWs,
      rtcFactory: rtc.hostFactory,
      publicBaseUrl: 'https://solarvonbro.github.io/delve-tabletop-hub/',
    });
    host.state.upsertDocument('Scene', scene, { broadcast: false });
    const info = await host.open();
    const client = new ClientSessionController({
      roomCodeOrUrl: info.joinUrl,
      signalingUrl: 'signaling.delve.app',
      storage: clientStorage,
      pingIntervalMs: 0,
      webSocketFactory: wsFactory,
      rtcFactory: () => {
        throw new Error('WebRTC blocked by the network');
      },
      auth: { displayName: 'Мира', authMethod: 'guest' },
    });
    await client.connect();
    expect(client.getStatus().transportKind).toBe('relay');

    // The GM's socket drops; the GM keeps playing. The player's own link never notices.
    hostSockets.at(-1)!.close(1006, 'network');
    const hostScene = host.state.getDocument('Scene', scene.id)!;
    host.state.upsertDocument('Scene', {
      ...hostScene,
      tokens: hostScene.tokens.map((t) => ({ ...t, x: 777 })),
    });
    expect(client.state.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(100);

    for (let i = 0; i < 80; i++) {
      if (client.state.getDocument('Scene', scene.id)?.tokens[0]?.x === 777) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(hostSockets.length).toBe(2);
    expect(client.state.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(777);
    expect(client.state.getLastSeq()).toBe(host.state.getSeq());

    client.disconnect();
    host.close();
  });
});
