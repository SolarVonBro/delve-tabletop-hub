/**
 * Signaling server addresses. People paste whatever they have (`delve.example.workers.dev`,
 * `https://…`, `wss://…/ws`); the client always talks to `wss://<host>/ws/<ROOM>`, because the
 * Worker routes every room to its own Durable Object by the code in the path.
 */

/** Normalizes any spelling of a signaling server into its `ws(s)://host[:port][/prefix]` base, or `null`. */
export function normalizeSignalingBase(raw: string | null | undefined): string | null {
  let value = (raw ?? '').trim();
  if (!value) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    const local = /^(localhost|127\.|\[?::1\]?|192\.168\.|10\.)/i.test(value);
    value = `${local ? 'ws' : 'wss'}://${value}`;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const scheme = url.protocol.toLowerCase();
  if (scheme === 'https:') url.protocol = 'wss:';
  else if (scheme === 'http:') url.protocol = 'ws:';
  else if (scheme !== 'wss:' && scheme !== 'ws:') return null;
  if (!url.hostname) return null;
  let path = url.pathname.replace(/\/+$/, '');
  // Drop a trailing `/ws` or `/ws/DLV-XXXX` so the room can be appended again.
  path = path.replace(/\/ws(\/[^/]*)?$/i, '');
  return `${url.protocol}//${url.host}${path}`;
}

/** The WebSocket URL of one room: `wss://host/ws/DLV-8F2K`. */
export function signalingRoomUrl(base: string, roomCode: string): string {
  const clean = normalizeSignalingBase(base) ?? base.replace(/\/+$/, '');
  return `${clean}/ws/${encodeURIComponent(roomCode)}`;
}

/** The HTTP(S) URL of a server endpoint (`/health`), for reachability checks. */
export function signalingHttpUrl(base: string, path = '/health'): string {
  const clean = normalizeSignalingBase(base) ?? base;
  return clean.replace(/^ws(s?):/i, 'http$1:') + path;
}

/**
 * Invite link a player opens. The server is named in the link only when the host uses a
 * different one than the client build ships with, so ordinary links stay short.
 */
export function buildInviteUrl(
  publicBaseUrl: string,
  roomCode: string,
  signalingBase: string | null,
  defaultSignalingBase: string | null,
): string {
  const base = publicBaseUrl.replace(/#.*$/, '');
  const [path, query = ''] = base.split('?');
  const params = new URLSearchParams(query);
  const mine = normalizeSignalingBase(signalingBase);
  const builtIn = normalizeSignalingBase(defaultSignalingBase);
  if (mine && mine !== builtIn) params.set('signaling', mine);
  else params.delete('signaling');
  const cleanPath = (path ?? '').replace(/\/+$/, '') + '/';
  const qs = params.toString();
  return `${cleanPath}${qs ? `?${qs}` : ''}#join/${roomCode}`;
}
