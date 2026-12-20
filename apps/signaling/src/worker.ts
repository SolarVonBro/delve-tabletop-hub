import type {
  CfDurableObjectState,
  CfResponseInit,
  CfWebSocket,
  CfWebSocketPair,
  SignalingWorkerEnv,
} from './cfTypes.js';
import { isOriginAllowed, parseOriginList } from './origin.js';
import { generateRoomCode, normalizeRoomCode } from './roomCode.js';
import { SignalingRoomCore, type SignalingSocketSink } from './roomCore.js';
import {
  HEARTBEAT_PING,
  HEARTBEAT_PONG,
  ROOM_CODE_HEADER,
  SIGNALING_SERVICE_VERSION,
} from './constants.js';
import { DEFAULT_STUN_URLS, type TurnBrokerConfig } from './turnCredentials.js';

declare const WebSocketPair: { new (): CfWebSocketPair };

function parseCsv(value?: string): string[] | undefined {
  if (!value) return undefined;
  const items = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function buildTurnConfig(env: SignalingWorkerEnv): TurnBrokerConfig {
  const ttl = env.TURN_CREDENTIAL_TTL_SECONDS ? Number(env.TURN_CREDENTIAL_TTL_SECONDS) : undefined;
  return {
    stunUrls: parseCsv(env.STUN_URLS),
    cfTurnKeyId: env.CF_TURN_KEY_ID,
    cfTurnApiToken: env.CF_TURN_API_TOKEN,
    turnSharedSecret: env.TURN_SHARED_SECRET,
    turnUrls: parseCsv(env.TURN_URLS),
    ttlSeconds: ttl && Number.isFinite(ttl) ? ttl : undefined,
  };
}

function corsHeaders(env: SignalingWorkerEnv): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOW_ORIGIN ?? '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

/**
 * Cloudflare Durable Object managing a single room's WebRTC signaling handshake.
 * Uses the WebSocket Hibernation API for near-zero idle billing and zero storage.
 */
export class DelveSignalingRoom {
  private readonly core: SignalingRoomCore;
  private readonly state: CfDurableObjectState;

  constructor(state: CfDurableObjectState, env: SignalingWorkerEnv) {
    this.state = state;
    this.core = new SignalingRoomCore({
      publicClientUrl: env.PUBLIC_CLIENT_URL,
      turnConfig: buildTurnConfig(env),
    });
    // Woken up after hibernation: sockets survived, memory did not.
    this.core.rehydrate(state.getWebSockets() as unknown as SignalingSocketSink[]);
    // Client keep-alives are answered by the runtime, so an idle room stays asleep.
    const Pair = (
      globalThis as { WebSocketRequestResponsePair?: new (req: string, res: string) => unknown }
    ).WebSocketRequestResponsePair;
    if (Pair && state.setWebSocketAutoResponse) {
      state.setWebSocketAutoResponse(new Pair(HEARTBEAT_PING, HEARTBEAT_PONG));
    }
  }

  async fetch(request: Request): Promise<Response> {
    this.core.bindRoomCode(request.headers.get(ROOM_CODE_HEADER));
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader?.toLowerCase() !== 'websocket') {
      return Response.json(this.core.getStats());
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);

    const init: CfResponseInit = {
      status: 101,
      webSocket: client,
    };
    return new Response(null, init);
  }

  async webSocketMessage(ws: CfWebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw =
      typeof message === 'string' ? message : new TextDecoder().decode(new Uint8Array(message));
    await this.core.handleRawMessage(ws as unknown as SignalingSocketSink, raw);
  }

  async webSocketClose(ws: CfWebSocket, code: number, reason: string): Promise<void> {
    this.core.handleDisconnect(ws as unknown as SignalingSocketSink, reason || 'close');
    // Finish the closing handshake: without the reply a browser keeps the socket in CLOSING for
    // up to a minute, so the client never notices the drop and never reconnects.
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
  }

  async webSocketError(ws: CfWebSocket): Promise<void> {
    this.core.handleDisconnect(ws as unknown as SignalingSocketSink, 'error');
  }
}

export default {
  async fetch(request: Request, env: SignalingWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const headers = corsHeaders(env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const turn = buildTurnConfig(env);
    const turnConfigured = Boolean(
      (turn.cfTurnKeyId && turn.cfTurnApiToken) ||
      (turn.turnSharedSecret && turn.turnUrls && turn.turnUrls.length > 0),
    );

    if (url.pathname === '/health') {
      return Response.json(
        {
          ok: true,
          service: 'delve-tabletop-signaling',
          version: SIGNALING_SERVICE_VERSION,
          zeroStorage: true,
          turnConfigured,
        },
        { headers },
      );
    }

    // Public STUN list only: TURN credentials are handed out inside a room, never to anyone who asks.
    if (url.pathname === '/api/ice') {
      return Response.json(
        {
          iceServers: [{ urls: turn.stunUrls ?? [...DEFAULT_STUN_URLS] }],
          hasTurn: false,
          turnConfigured,
        },
        { headers },
      );
    }

    if (url.pathname === '/api/room/code') {
      return Response.json({ roomCode: generateRoomCode() }, { headers });
    }

    // WebSocket room route: `/ws/DLV-8F2K` or `/ws?room=DLV-8F2K`
    if (url.pathname === '/ws' || url.pathname.startsWith('/ws/')) {
      const rawCode =
        url.pathname.length > 4
          ? decodeURIComponent(url.pathname.slice(4))
          : (url.searchParams.get('room') ?? generateRoomCode());
      const roomCode = normalizeRoomCode(rawCode);
      if (!roomCode) {
        return Response.json(
          { error: 'INVALID_ROOM_CODE', message: 'Expected room code format DLV-XXXX.' },
          { status: 400, headers },
        );
      }

      if (!isOriginAllowed(request.headers.get('Origin'), parseOriginList(env.ALLOWED_ORIGINS))) {
        return Response.json(
          { error: 'ORIGIN_NOT_ALLOWED', message: 'This page may not use this signaling server.' },
          { status: 403, headers },
        );
      }

      const id = env.SIGNALING_ROOMS.idFromName(roomCode);
      const stub = env.SIGNALING_ROOMS.get(id);
      const forwarded = new Headers(request.headers);
      forwarded.set(ROOM_CODE_HEADER, roomCode);
      return stub.fetch(new Request(request, { headers: forwarded }));
    }

    return Response.json({ error: 'NOT_FOUND' }, { status: 404, headers });
  },
};
