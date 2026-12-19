import { describe, expect, it } from 'vitest';
import {
  SignalingRoomCore,
  buildJoinUrl,
  generateCoturnHmacCredential,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  resolveIceConfig,
  type SignalingServerMessage,
  type SignalingSocketSink,
} from './index.js';

function createMockSink() {
  const sent: SignalingServerMessage[] = [];
  let closed = false;
  const sink: SignalingSocketSink = {
    send(raw: string) {
      sent.push(JSON.parse(raw) as SignalingServerMessage);
    },
    close() {
      closed = true;
    },
  };
  return {
    sink,
    sent,
    isClosed: () => closed,
    last: () => sent[sent.length - 1],
  };
}

describe('apps/signaling — room codes, TURN credentials, and SignalingRoomCore', () => {
  it('generates and normalizes unambiguous DLV-XXXX codes and join URLs', () => {
    for (let i = 0; i < 30; i++) {
      const code = generateRoomCode();
      expect(isValidRoomCode(code)).toBe(true);
      expect(code.slice(4)).not.toMatch(/[0O1IL]/);
    }

    expect(normalizeRoomCode('dlv-8f2k')).toBe('DLV-8F2K');
    expect(normalizeRoomCode('8f2k')).toBe('DLV-8F2K');
    expect(normalizeRoomCode('https://play.delve.app/#join/DLV-8F2K')).toBe('DLV-8F2K');
    expect(normalizeRoomCode('https://play.delve.app/?join=dlv8f2k')).toBe('DLV-8F2K');
    expect(normalizeRoomCode('INVALID-0000')).toBeNull();
    expect(buildJoinUrl('https://play.delve.app/', '8f2k')).toBe(
      'https://play.delve.app/#join/DLV-8F2K',
    );
  });

  it('issues Cloudflare TURN, coturn HMAC-SHA1, and STUN fallback ICE configs', async () => {
    // 1. Coturn HMAC-SHA1
    const hmac = await generateCoturnHmacCredential(
      'super-secret',
      'peer_1',
      3600,
      () => 1_700_000_000,
    );
    expect(hmac.username).toBe('1700003600:peer_1');
    expect(hmac.credential.length).toBeGreaterThan(20);

    const coturnBundle = await resolveIceConfig(
      {
        turnSharedSecret: 'super-secret',
        turnUrls: [
          'turn:turn.delve.app:3478?transport=udp',
          'turns:turn.delve.app:443?transport=tcp',
        ],
        ttlSeconds: 3600,
        nowSeconds: () => 1_700_000_000,
      },
      'peer_1',
    );
    expect(coturnBundle.hasTurn).toBe(true);
    expect(coturnBundle.provider).toBe('coturn-hmac');
    expect(coturnBundle.iceServers).toHaveLength(2);
    expect(coturnBundle.iceServers[1]?.username).toBe('1700003600:peer_1');

    // 2. Cloudflare Realtime TURN API (mocked fetch)
    const cfBundle = await resolveIceConfig(
      {
        cfTurnKeyId: 'cf-key-123',
        cfTurnApiToken: 'cf-token-abc',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              iceServers: [
                {
                  urls: ['turn:turn.cloudflare.com:3478?transport=udp'],
                  username: 'cf-user',
                  credential: 'cf-pass',
                },
              ],
            }),
            { status: 200 },
          ),
      },
      'peer_2',
    );
    expect(cfBundle.hasTurn).toBe(true);
    expect(cfBundle.provider).toBe('cloudflare-turn');
    expect(cfBundle.iceServers.some((s) => s.username === 'cf-user')).toBe(true);

    // 3. STUN-only fallback when CF TURN fails and no coturn configured
    const stunBundle = await resolveIceConfig({
      cfTurnKeyId: 'bad-key',
      cfTurnApiToken: 'bad-token',
      fetchImpl: async () => new Response('unauthorized', { status: 401 }),
    });
    expect(stunBundle.hasTurn).toBe(false);
    expect(stunBundle.provider).toBe('stun-only');
    expect(stunBundle.iceServers).toHaveLength(1);
  });

  it('orchestrates host registration, peer join, SDP/ICE relay, host resume, and zero storage', async () => {
    const room = new SignalingRoomCore({
      publicClientUrl: 'https://play.delve.app',
      turnConfig: {
        turnSharedSecret: 'secret-key',
        turnUrls: ['turn:turn.delve.app:3478'],
      },
    });

    const host = createMockSink();
    const player = createMockSink();

    // Host registers room
    await room.handleMessage(host.sink, {
      type: 'host.register',
      roomCode: 'DLV-8F2K',
      worldTitle: 'Хроники Дельвы',
      hasPassword: true,
      lanUrl: 'ws://192.168.1.42:8787',
    });

    const reg = host.last();
    expect(reg?.type).toBe('host.registered');
    if (reg?.type !== 'host.registered') throw new Error('expected host.registered');
    expect(reg.roomCode).toBe('DLV-8F2K');
    expect(reg.joinUrl).toBe('https://play.delve.app/#join/DLV-8F2K');
    expect(reg.ice.hasTurn).toBe(true);

    // Player joins by code
    await room.handleMessage(player.sink, {
      type: 'peer.join',
      roomCode: '8f2k',
      peerId: 'player_aria',
      displayName: 'Ария',
    });

    const joined = player.last();
    expect(joined?.type).toBe('peer.joined');
    if (joined?.type !== 'peer.joined') throw new Error('expected peer.joined');
    expect(joined.hostOnline).toBe(true);
    expect(joined.hasPassword).toBe(true);
    expect(joined.lanUrl).toBe('ws://192.168.1.42:8787');
    expect(joined.ice.hasTurn).toBe(true);

    // Host receives notification about player
    expect(host.last()).toEqual({
      type: 'room.peerJoined',
      peerId: 'player_aria',
      displayName: 'Ария',
    });

    // SDP offer/answer & ICE candidate forwarding
    await room.handleMessage(player.sink, {
      type: 'signal.offer',
      targetPeerId: 'host',
      sdp: 'v=0 offer-sdp',
    });
    expect(host.last()).toEqual({
      type: 'signal.offer',
      fromPeerId: 'player_aria',
      sdp: 'v=0 offer-sdp',
    });

    await room.handleMessage(host.sink, {
      type: 'signal.answer',
      targetPeerId: 'player_aria',
      sdp: 'v=0 answer-sdp',
    });
    expect(player.last()).toEqual({
      type: 'signal.answer',
      fromPeerId: 'host',
      sdp: 'v=0 answer-sdp',
    });

    // Stateless relay fallback frame
    await room.handleMessage(player.sink, {
      type: 'relay.frame',
      targetPeerId: 'host',
      channel: 'state',
      payloadBase64: 'AQID',
    });
    expect(host.last()).toEqual({
      type: 'relay.frame',
      fromPeerId: 'player_aria',
      channel: 'state',
      payloadBase64: 'AQID',
    });

    // Host disconnects and reconnects with hostToken
    room.handleDisconnect(host.sink, 'network drop');
    expect(player.last()).toEqual({ type: 'room.hostStatus', online: false });

    const host2 = createMockSink();
    await room.handleMessage(host2.sink, {
      type: 'host.register',
      roomCode: 'DLV-8F2K',
      hostToken: reg.hostToken,
    });
    expect(host2.sent[0]?.type).toBe('host.registered');
    if (host2.sent[0]?.type === 'host.registered') {
      expect(host2.sent[0].resumed).toBe(true);
    }
    expect(player.last()).toEqual({ type: 'room.hostStatus', online: true });

    // Zero private game content persisted on signaling server
    const stats = room.getStats();
    expect(stats.storedGameBytes).toBe(0);
    expect(stats.hostOnline).toBe(true);
    expect(stats.peerCount).toBe(1);
  });
});
