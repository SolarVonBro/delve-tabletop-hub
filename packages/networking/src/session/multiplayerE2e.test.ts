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

function createRoomWsFactory(room: SignalingRoomCore): WebSocketFactory {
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
      hostPc = new DualNatPc(true);
      return hostPc;
    },
    clientFactory: () => {
      clientPc = new DualNatPc(false);
      return clientPc;
    },
  };
}

describe('Phase 5 Readiness E2E — Cross-NAT Room Code, 4K Scene Transfer, <40ms Move, Reconnect', () => {
  it('connects Home NAT host and Mobile 4G player via DLV-XXXX link, transfers 4K tiled scene, moves tokens < 40 ms, and survives network drop', async () => {
    const hostStorage = new MemoryStorageAdapter();
    const clientStorage = new MemoryStorageAdapter();
    await hostStorage.open();
    await clientStorage.open();

    // 1. Signaling room with TURN credentials (home NAT + symmetric 4G NAT)
    const signalingRoom = new SignalingRoomCore({
      publicClientUrl: 'https://play.delve.app',
      turnConfig: {
        turnSharedSecret: 'delve-turn-hmac-secret',
        turnUrls: [
          'turn:turn.delve.app:3478?transport=udp',
          'turns:turn.delve.app:443?transport=tcp',
        ],
      },
    });
    const wsFactory = createRoomWsFactory(signalingRoom);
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

    // Zero private game content persisted on signaling worker!
    expect(signalingRoom.getStats().storedGameBytes).toBe(0);

    clientSession.disconnect();
    hostSession.close();
  });
});
