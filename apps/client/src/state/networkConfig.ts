import { normalizeSignalingBase, signalingHttpUrl } from '@delve/networking';

/**
 * Signaling server for internet games. Builds take it from `VITE_DELVE_SIGNALING_URL`
 * (CI: repository variable `DELVE_SIGNALING_URL`); otherwise the project's own Worker below,
 * deployed with `npm run deploy -w @delve/signaling`. A person can point the client elsewhere
 * in Settings → Internet play; the choice is per device.
 */
const PROJECT_SIGNALING_URL = 'wss://delve-tabletop-signaling.solarvonbro2.workers.dev';

export const BUILT_IN_SIGNALING_URL: string =
  normalizeSignalingBase(import.meta.env.VITE_DELVE_SIGNALING_URL) ??
  normalizeSignalingBase(PROJECT_SIGNALING_URL) ??
  '';

/** The server this device uses: the person's override, else the built-in one ('' = none). */
export function effectiveSignalingUrl(override: string | null | undefined): string {
  return normalizeSignalingBase(override) ?? BUILT_IN_SIGNALING_URL;
}

export interface SignalingHealth {
  ok: boolean;
  /** Round trip of the health request, ms. */
  latencyMs: number;
  turnConfigured: boolean;
  version: string | null;
  error?: string;
}

/** Asks the server's `/health` endpoint (Settings → Check, invite dialog). */
export async function checkSignalingServer(
  base: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs = 6_000,
): Promise<SignalingHealth> {
  const started = performance.now();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const res = await fetchImpl(signalingHttpUrl(base), { signal: controller?.signal });
    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok) {
      return {
        ok: false,
        latencyMs,
        turnConfigured: false,
        version: null,
        error: `HTTP ${res.status}`,
      };
    }
    const body = (await res.json()) as { ok?: boolean; turnConfigured?: boolean; version?: string };
    return {
      ok: body.ok === true,
      latencyMs,
      turnConfigured: body.turnConfigured === true,
      version: typeof body.version === 'string' ? body.version : null,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      turnConfigured: false,
      version: null,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
