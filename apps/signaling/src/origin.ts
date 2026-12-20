/**
 * Which web pages may open a signaling socket. Browsers always send `Origin` on a
 * WebSocket upgrade, so a list stops other sites from using this server (and its TURN
 * quota) from their visitors' browsers. Native clients send no `Origin` and are allowed.
 */

/** Parses a comma-separated list; `*` allows everything; `http://localhost:*` allows any port. */
export function parseOriginList(value?: string | null): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isOriginAllowed(
  origin: string | null | undefined,
  allowList: readonly string[],
): boolean {
  if (allowList.length === 0 || allowList.includes('*')) return true;
  if (!origin || origin === 'null') return true;
  const clean = origin.trim().replace(/\/+$/, '').toLowerCase();
  for (const rule of allowList) {
    const r = rule.toLowerCase();
    if (r === clean) return true;
    if (r.endsWith(':*')) {
      const base = r.slice(0, -2);
      if (clean === base || clean.startsWith(`${base}:`)) {
        const port = clean.slice(base.length + 1);
        if (port === '' || /^\d{1,5}$/.test(port)) return true;
      }
    }
  }
  return false;
}
