import { isDesktopShell } from './ipc.js';

export interface LanHostInfo {
  /** `ws://<host>/ws` of the desktop host that served this page. */
  wsUrl: string;
  roomCode: string | null;
  worldTitle: string | null;
  version: string | null;
}

/**
 * A browser that opened `http://<host-ip>:30120/` on the local network got this client from a desktop
 * host: it can join over the LAN WebSocket directly, without the internet or the signaling server.
 */
export async function detectLanHost(): Promise<LanHostInfo | null> {
  if (typeof window === 'undefined' || isDesktopShell() || window.location.protocol !== 'http:') {
    return null;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch('/delve-lan.json', { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) return null;
    const info = (await res.json()) as Record<string, unknown>;
    if (info.app !== 'delve-tabletop-hub') return null;
    const ws = typeof info.ws === 'string' ? info.ws : '/ws';
    return {
      wsUrl: `ws://${window.location.host}${ws}`,
      roomCode: typeof info.roomCode === 'string' ? info.roomCode : null,
      worldTitle: typeof info.worldTitle === 'string' ? info.worldTitle : null,
      version: typeof info.version === 'string' ? info.version : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
