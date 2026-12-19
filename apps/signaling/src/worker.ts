import type {
  CfDurableObjectState,
  CfResponseInit,
  CfWebSocket,
  CfWebSocketPair,
  SignalingWorkerEnv,
} from './cfTypes.js';
import { generateRoomCode, normalizeRoomCode } from './roomCode.js';
import { SignalingRoomCore, type SignalingSocketSink } from './roomCore.js';
import { resolveIceConfig, type TurnBrokerConfig } from './turnCredentials.js';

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
  }

  async fetch(request: Request): Promise<Response> {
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

  async webSocketClose(ws: CfWebSocket, _code: number, reason: string): Promise<void> {
    this.core.handleDisconnect(ws as unknown as SignalingSocketSink, reason || 'close');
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

    if (url.pathname === '/health') {
      return Response.json(
        {
          ok: true,
          service: 'delve-tabletop-signaling',
          zeroStorage: true,
        },
        { headers },
      );
    }

    if (url.pathname === '/api/ice') {
      const tag = url.searchParams.get('peer') ?? 'guest';
      const ice = await resolveIceConfig(buildTurnConfig(env), tag);
      return Response.json(ice, { headers });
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

      const id = env.SIGNALING_ROOMS.idFromName(roomCode);
      const stub = env.SIGNALING_ROOMS.get(id);
      return stub.fetch(request);
    }

    return Response.json({ error: 'NOT_FOUND' }, { status: 404, headers });
  },
};
