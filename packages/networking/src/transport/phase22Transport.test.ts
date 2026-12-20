import { describe, expect, it } from 'vitest';
import { connectionQuality, connectionRoute } from '../protocol/index.js';
import {
  ReconnectingPeerLink,
  SignalingClient,
  SignalingError,
  WebRtcPeerLink,
  buildInviteUrl,
  createMemoryTransportPair,
  normalizeSignalingBase,
  selectedCandidatePair,
  signalingHttpUrl,
  signalingRoomUrl,
  type ConnectionState,
  type PeerLink,
  type RtcPeerConnectionLike,
  type WebSocketLike,
} from './index.js';

describe('signaling addresses', () => {
  it('accepts whatever people paste and always talks to /ws/<ROOM>', () => {
    expect(normalizeSignalingBase('delve.example.workers.dev')).toBe(
      'wss://delve.example.workers.dev',
    );
    expect(normalizeSignalingBase('https://delve.example.workers.dev/')).toBe(
      'wss://delve.example.workers.dev',
    );
    expect(normalizeSignalingBase('wss://delve.example.workers.dev/ws')).toBe(
      'wss://delve.example.workers.dev',
    );
    expect(normalizeSignalingBase('wss://delve.example.workers.dev/ws/DLV-8F2K')).toBe(
      'wss://delve.example.workers.dev',
    );
    expect(normalizeSignalingBase('localhost:8787')).toBe('ws://localhost:8787');
    expect(normalizeSignalingBase('http://192.168.1.5:8787/sig')).toBe('ws://192.168.1.5:8787/sig');
    expect(normalizeSignalingBase('ftp://nope')).toBeNull();
    expect(normalizeSignalingBase('   ')).toBeNull();

    expect(signalingRoomUrl('https://sig.example/', 'DLV-8F2K')).toBe(
      'wss://sig.example/ws/DLV-8F2K',
    );
    expect(signalingHttpUrl('wss://sig.example')).toBe('https://sig.example/health');
    expect(signalingHttpUrl('ws://localhost:8787')).toBe('http://localhost:8787/health');
  });

  it('names the server in an invite only when it is not the built-in one', () => {
    const pages = 'https://solarvonbro.github.io/delve-tabletop-hub/';
    expect(buildInviteUrl(pages, 'DLV-8F2K', 'wss://sig.example', 'https://sig.example/')).toBe(
      `${pages}#join/DLV-8F2K`,
    );
    expect(buildInviteUrl(pages, 'DLV-8F2K', 'wss://other.example', 'wss://sig.example')).toBe(
      `${pages}?signaling=wss%3A%2F%2Fother.example#join/DLV-8F2K`,
    );
    expect(buildInviteUrl(`${pages}?lang=en#old`, 'DLV-8F2K', null, null)).toBe(
      `${pages}?lang=en#join/DLV-8F2K`,
    );
  });
});

describe('signaling client errors', () => {
  function fakeServer(reply: (msg: Record<string, unknown>) => unknown) {
    return (_url: string): WebSocketLike => {
      const ws: WebSocketLike = {
        readyState: 0,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send(data) {
          const answer = reply(JSON.parse(String(data)) as Record<string, unknown>);
          if (answer) queueMicrotask(() => ws.onmessage?.({ data: JSON.stringify(answer) }));
        },
        close() {
          (ws as { readyState: number }).readyState = 3;
        },
      };
      queueMicrotask(() => {
        (ws as { readyState: number }).readyState = 1;
        ws.onopen?.({});
      });
      return ws;
    };
  }

  it('turns server errors into typed, mappable errors', async () => {
    const client = new SignalingClient({
      url: 'wss://sig.example/ws/DLV-AAAA',
      reconnect: false,
      webSocketFactory: fakeServer(() => ({
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: 'Session DLV-AAAA was not found or has closed.',
      })),
    });
    await client.connect();
    const err = await client.joinRoom({ roomCode: 'DLV-AAAA' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SignalingError);
    expect((err as SignalingError).code).toBe('ROOM_NOT_FOUND');
    expect((err as Error).message.split(':')[0]).toBe('ROOM_NOT_FOUND');
    client.close();
  });

  it('reports an unreachable server instead of hanging', async () => {
    const client = new SignalingClient({
      url: 'wss://down.example/ws/DLV-AAAA',
      reconnect: false,
      connectTimeoutMs: 30,
      webSocketFactory: () => ({
        readyState: 0,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send() {},
        close() {},
      }),
    });
    const err = await client.connect().catch((e: unknown) => e);
    expect((err as SignalingError).code).toBe('SIGNALING_UNREACHABLE');
  });

  it('waits for an offline host and gives up with HOST_OFFLINE', async () => {
    const client = new SignalingClient({
      url: 'wss://sig.example/ws/DLV-AAAA',
      reconnect: false,
      webSocketFactory: fakeServer(() => null),
    });
    await client.connect();
    await expect(client.waitForHostOnline(true)).resolves.toBeUndefined();
    const err = await client.waitForHostOnline(false, 20).catch((e: unknown) => e);
    expect((err as SignalingError).code).toBe('HOST_OFFLINE');
    client.close();
  });
});

describe('signaling keep-alive', () => {
  it('replaces a socket that went silent and re-registers the same seat before reporting it up', async () => {
    interface FakeWs {
      readyState: number;
      binaryType: string;
      onopen: ((ev: unknown) => void) | null;
      onmessage: ((ev: { data: unknown }) => void) | null;
      onclose: ((ev: unknown) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      silent: boolean;
      sent: string[];
      send(data: string): void;
      close(): void;
    }
    const sockets: FakeWs[] = [];
    const factory = (): WebSocketLike => {
      const ws: FakeWs = {
        readyState: 0,
        binaryType: 'arraybuffer',
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        silent: false,
        sent: [],
        send(data) {
          ws.sent.push(data);
          if (ws.silent) return; // a dead mobile link: no answer, no close event
          let reply: string | null = null;
          if (data === 'ping') reply = 'pong';
          else if ((JSON.parse(data) as { type: string }).type === 'peer.join') {
            reply = JSON.stringify({
              type: 'peer.joined',
              roomCode: 'DLV-AAAA',
              peerId: 'peer_seat1',
              hostOnline: true,
              worldTitle: 'Мост',
              hasPassword: false,
              lanUrl: null,
              ice: { iceServers: [], hasTurn: false, provider: 'stun-only', expiresAt: null },
            });
          }
          if (reply) queueMicrotask(() => ws.onmessage?.({ data: reply }));
        },
        close() {
          ws.readyState = 3;
        },
      };
      queueMicrotask(() => {
        ws.readyState = 1;
        ws.onopen?.({});
      });
      sockets.push(ws);
      return ws as unknown as WebSocketLike;
    };
    const client = new SignalingClient({
      url: 'wss://sig.example/ws/DLV-AAAA',
      reconnectBaseMs: 5,
      heartbeatIntervalMs: 15,
      heartbeatTimeoutMs: 20,
      webSocketFactory: factory,
    });
    const statuses: boolean[] = [];
    client.onStatusChange((up) => statuses.push(up));
    await client.connect();
    await client.joinRoom({ roomCode: 'DLV-AAAA', displayName: 'Мира' });

    await new Promise((r) => setTimeout(r, 70));
    expect(sockets).toHaveLength(1); // answered pings keep the socket
    expect(sockets[0]!.sent).toContain('ping');

    sockets[0]!.silent = true;
    for (let i = 0; i < 40 && statuses.length < 3; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(statuses).toEqual([true, false, true]);
    expect(sockets).toHaveLength(2);
    const rejoin = JSON.parse(sockets[1]!.sent[0]!) as Record<string, unknown>;
    expect(rejoin).toMatchObject({ type: 'peer.join', peerId: 'peer_seat1' });
    expect(rejoin.renegotiate).toBeUndefined();
    client.close();
  });
});

describe('reconnecting link', () => {
  it('replaces a dead transport, forwards frames and reports reconnecting → connected', async () => {
    const pairs: Array<ReturnType<typeof createMemoryTransportPair>> = [];
    const link = new ReconnectingPeerLink({
      peerId: 'host',
      backoffMs: [5],
      connect: async () => {
        const pair = createMemoryTransportPair('peer', { transportKind: 'webrtc-p2p' });
        pairs.push(pair);
        return pair.clientLink;
      },
    });
    const states: ConnectionState[] = [];
    link.onStateChange((s) => states.push(s));
    const got: string[] = [];
    link.onFrame((_ch, data) => got.push(new TextDecoder().decode(data)));

    await link.start();
    expect(link.getState()).toBe('connected');
    pairs[0]!.hostLink.send('state', new TextEncoder().encode('one'));
    await new Promise((r) => setTimeout(r, 5));

    pairs[0]!.clientLink.simulateNetworkDrop();
    expect(link.getState()).toBe('reconnecting');
    expect(link.send('state', new Uint8Array([1]))).toBe(false);
    await new Promise((r) => setTimeout(r, 30));
    expect(link.getState()).toBe('connected');
    expect(pairs).toHaveLength(2);
    expect(link.getMetrics().reconnectAttempts).toBe(1);

    // Frames from the dead link are ignored; the new one is forwarded.
    pairs[0]!.hostLink.send('state', new TextEncoder().encode('stale'));
    pairs[1]!.hostLink.send('state', new TextEncoder().encode('two'));
    await new Promise((r) => setTimeout(r, 5));
    expect(got).toEqual(['one', 'two']);
    expect(states).toEqual(['connecting', 'connected', 'reconnecting', 'connected']);

    link.close();
    expect(link.getState()).toBe('disconnected');
  });

  it('gives up after its deadline and starts again on retry()', async () => {
    let allow = false;
    const link = new ReconnectingPeerLink({
      peerId: 'host',
      backoffMs: [2],
      giveUpAfterMs: 15,
      connect: async (attempt) => {
        if (attempt === 0 || allow) return createMemoryTransportPair('peer').clientLink;
        throw new Error('NO_TRANSPORT: offline');
      },
    });
    await link.start();
    (
      link.getInner() as ReturnType<typeof createMemoryTransportPair>['clientLink']
    ).simulateNetworkDrop();
    for (let i = 0; i < 40 && link.getState() !== 'failed'; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(link.getState()).toBe('failed');
    allow = true;
    link.retry();
    for (let i = 0; i < 40 && link.getState() !== 'connected'; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(link.getState()).toBe('connected');
    link.close();
  });

  it('replaces a link stuck in reconnecting', async () => {
    let made = 0;
    const stuck: PeerLink = {
      peerId: 'host',
      transportKind: 'webrtc-turn',
      getState: () => 'reconnecting',
      getMetrics: () => ({
        transportKind: 'webrtc-turn',
        state: 'reconnecting',
        rttMs: 0,
        bytesSent: 0,
        bytesReceived: 0,
        messagesSent: 0,
        messagesReceived: 0,
        reconnectAttempts: 0,
      }),
      send: () => false,
      onFrame: () => () => {},
      onStateChange: () => () => {},
      close: () => {},
    };
    const link = new ReconnectingPeerLink({
      peerId: 'host',
      backoffMs: [1],
      stallTimeoutMs: 10,
      connect: async () => {
        made += 1;
        return made === 1 ? stuck : createMemoryTransportPair('peer').clientLink;
      },
    });
    await link.start();
    expect(link.getState()).toBe('reconnecting');
    await new Promise((r) => setTimeout(r, 40));
    expect(link.getState()).toBe('connected');
    expect(made).toBe(2);
    link.close();
  });
});

describe('connection quality', () => {
  it('maps round-trip, staleness and route', () => {
    expect(connectionQuality({ online: true, rttMs: 40 })).toBe('good');
    expect(connectionQuality({ online: true, rttMs: 260 })).toBe('fair');
    expect(connectionQuality({ online: true, rttMs: 900 })).toBe('poor');
    expect(connectionQuality({ online: true, rttMs: 20, stale: true })).toBe('poor');
    expect(connectionQuality({ online: true, rttMs: 20, reconnecting: true })).toBe('poor');
    expect(connectionQuality({ online: false, rttMs: 20 })).toBe('offline');
    expect(connectionRoute('webrtc-turn')).toBe('turn');
    expect(connectionRoute('webrtc-p2p')).toBe('direct');
    expect(connectionRoute('lan-ws')).toBe('lan');
    expect(connectionRoute('relay')).toBe('relay');
    expect(connectionRoute('memory', true)).toBe('host');
  });
});

describe('WebRTC link', () => {
  it('reads the selected pair, not just any succeeded one', () => {
    const stats = new Map<string, Record<string, unknown>>([
      ['p1', { type: 'candidate-pair', state: 'succeeded', localCandidateId: 'a' }],
      ['p2', { type: 'candidate-pair', state: 'succeeded', localCandidateId: 'b' }],
      ['t', { type: 'transport', selectedCandidatePairId: 'p2' }],
    ]);
    expect(selectedCandidatePair(stats)?.['localCandidateId']).toBe('b');
    stats.delete('t');
    stats.set('p3', {
      type: 'candidate-pair',
      state: 'succeeded',
      nominated: true,
      localCandidateId: 'c',
    });
    expect(selectedCandidatePair(stats)?.['localCandidateId']).toBe('c');
  });

  it('comes back to connected after an ICE blip', async () => {
    const pc: RtcPeerConnectionLike & { fire(state: string): void } = {
      connectionState: 'new',
      iceConnectionState: 'new',
      onicecandidate: null,
      ondatachannel: null,
      onconnectionstatechange: null,
      oniceconnectionstatechange: null,
      createDataChannel: (label) => ({
        label,
        readyState: 'open',
        bufferedAmount: 0,
        binaryType: 'arraybuffer',
        onopen: null,
        onclose: null,
        onerror: null,
        onmessage: null,
        send() {},
        close() {},
      }),
      createOffer: async () => ({ type: 'offer', sdp: 'o' }),
      createAnswer: async () => ({ type: 'answer', sdp: 'a' }),
      setLocalDescription: async () => {},
      setRemoteDescription: async () => {},
      addIceCandidate: async () => {},
      close() {},
      fire(state: string) {
        (this as { iceConnectionState: string }).iceConnectionState = state;
        this.oniceconnectionstatechange?.();
      },
    };
    const signaling = new SignalingClient({ url: 'wss://x/ws/DLV-AAAA', reconnect: false });
    const link = new WebRtcPeerLink({
      peerId: 'host',
      initiator: true,
      signaling,
      iceServers: [],
      rtcFactory: () => pc,
    });
    expect(link.getState()).toBe('connected');
    pc.fire('disconnected');
    expect(link.getState()).toBe('reconnecting');
    pc.fire('connected');
    expect(link.getState()).toBe('connected');
    pc.fire('failed');
    expect(link.getState()).toBe('failed');
    link.close();
  });
});
