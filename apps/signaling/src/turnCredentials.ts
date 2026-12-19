/**
 * Ephemeral STUN / TURN ICE server credential generator.
 * Supports:
 * 1. Cloudflare Realtime TURN API (1 TB/month free tier)
 * 2. Self-hosted coturn RFC 5389 HMAC-SHA1 time-limited credentials
 * 3. Free public STUN fallback pool
 */

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface TurnBrokerConfig {
  stunUrls?: string[];
  cfTurnKeyId?: string;
  cfTurnApiToken?: string;
  turnSharedSecret?: string;
  turnUrls?: string[];
  ttlSeconds?: number;
  fetchImpl?: typeof fetch;
  nowSeconds?: () => number;
}

export interface IceConfigBundle {
  iceServers: IceServerEntry[];
  hasTurn: boolean;
  provider: 'cloudflare-turn' | 'coturn-hmac' | 'stun-only';
  expiresAt: number;
}

export const DEFAULT_STUN_URLS: readonly string[] = [
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
];

const DEFAULT_TTL_SECONDS = 43_200; // 12 hours

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

/**
 * Generates RFC 5389 / coturn REST API ephemeral TURN credentials using HMAC-SHA1.
 */
export async function generateCoturnHmacCredential(
  sharedSecret: string,
  userTag: string,
  ttlSeconds = DEFAULT_TTL_SECONDS,
  nowSeconds: () => number = () => Math.floor(Date.now() / 1000),
): Promise<{ username: string; credential: string; expiresAt: number }> {
  const expiresAt = nowSeconds() + Math.max(60, Math.floor(ttlSeconds));
  const sanitizedTag = userTag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'peer';
  const username = `${expiresAt}:${sanitizedTag}`;

  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(sharedSecret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(username));
  return {
    username,
    credential: bytesToBase64(new Uint8Array(sig)),
    expiresAt,
  };
}

/**
 * Requests short-lived ICE/TURN credentials from Cloudflare Realtime TURN API.
 */
export async function fetchCloudflareTurnServers(
  keyId: string,
  apiToken: string,
  ttlSeconds = DEFAULT_TTL_SECONDS,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<IceServerEntry[]> {
  const endpoint = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`;
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ttl: Math.max(60, Math.floor(ttlSeconds)) }),
  });

  if (!response.ok) {
    throw new Error(`Cloudflare TURN API error: HTTP ${response.status}`);
  }

  const body = (await response.json()) as { iceServers?: IceServerEntry | IceServerEntry[] };
  if (!body.iceServers) return [];
  return Array.isArray(body.iceServers) ? body.iceServers : [body.iceServers];
}

/**
 * Resolves the best available STUN + ephemeral TURN bundle for a connecting peer.
 * Never throws on upstream TURN failure — degrades gracefully to coturn or STUN pool.
 */
export async function resolveIceConfig(
  config: TurnBrokerConfig,
  userTag = 'delve',
): Promise<IceConfigBundle> {
  const ttl = Math.max(60, config.ttlSeconds ?? DEFAULT_TTL_SECONDS);
  const nowSec = config.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const stunUrls =
    config.stunUrls && config.stunUrls.length > 0 ? config.stunUrls : [...DEFAULT_STUN_URLS];
  const baseStun: IceServerEntry = { urls: stunUrls };

  // 1. Primary: Cloudflare Realtime TURN (1 TB/mo free)
  if (config.cfTurnKeyId && config.cfTurnApiToken) {
    try {
      const cfServers = await fetchCloudflareTurnServers(
        config.cfTurnKeyId,
        config.cfTurnApiToken,
        ttl,
        config.fetchImpl ?? globalThis.fetch,
      );
      if (cfServers.length > 0) {
        return {
          iceServers: [baseStun, ...cfServers],
          hasTurn: true,
          provider: 'cloudflare-turn',
          expiresAt: nowSec() + ttl,
        };
      }
    } catch {
      // Fall through to coturn / STUN-only gracefully
    }
  }

  // 2. Secondary: Self-hosted coturn HMAC ephemeral credentials
  if (config.turnSharedSecret && config.turnUrls && config.turnUrls.length > 0) {
    const creds = await generateCoturnHmacCredential(config.turnSharedSecret, userTag, ttl, nowSec);
    return {
      iceServers: [
        baseStun,
        {
          urls: config.turnUrls,
          username: creds.username,
          credential: creds.credential,
        },
      ],
      hasTurn: true,
      provider: 'coturn-hmac',
      expiresAt: creds.expiresAt,
    };
  }

  // 3. Fallback: Public STUN pool
  return {
    iceServers: [baseStun],
    hasTurn: false,
    provider: 'stun-only',
    expiresAt: nowSec() + ttl,
  };
}
