import type { TransportKind } from './types.js';

/** Connection quality as people see it: green, yellow, red bars, or grey when offline. */
export type ConnectionQuality = 'good' | 'fair' | 'poor' | 'offline';

/**
 * Round-trip thresholds. A tabletop game is turn-based: 150 ms feels instant when dragging a
 * token, up to 400 ms is usable, beyond that moves visibly lag.
 */
export const QUALITY_RTT_MS = { good: 150, fair: 400 } as const;

export interface QualityInput {
  online: boolean;
  rttMs: number;
  /** No answer to recent pings although the link reports connected. */
  stale?: boolean;
  /** The link is healing (`reconnecting`). */
  reconnecting?: boolean;
  transportKind?: TransportKind;
}

export function connectionQuality(input: QualityInput): ConnectionQuality {
  if (!input.online) return 'offline';
  if (input.reconnecting || input.stale) return 'poor';
  const rtt = Number.isFinite(input.rttMs) ? Math.max(0, input.rttMs) : 0;
  if (rtt <= QUALITY_RTT_MS.good) return 'good';
  if (rtt <= QUALITY_RTT_MS.fair) return 'fair';
  return 'poor';
}

/** Short machine name of the path a player's traffic takes (for i18n keys and icons). */
export type ConnectionRoute = 'host' | 'lan' | 'direct' | 'turn' | 'relay' | 'local';

export function connectionRoute(kind: TransportKind, isHost = false): ConnectionRoute {
  if (isHost) return 'host';
  switch (kind) {
    case 'lan-ws':
      return 'lan';
    case 'webrtc-p2p':
      return 'direct';
    case 'webrtc-turn':
      return 'turn';
    case 'relay':
      return 'relay';
    default:
      return 'local';
  }
}
