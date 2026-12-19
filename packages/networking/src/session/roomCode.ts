const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const VALID_CODE_REGEX = /^DLV-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4,10}$/;

function randomUint32(): number {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return arr[0]!;
}

/**
 * Generates an unambiguous short session code (`DLV-8F2K`).
 */
export function generateSessionCode(length = 4): string {
  const safeLen = Math.max(4, Math.min(10, Math.floor(length)));
  let suffix = '';
  for (let i = 0; i < safeLen; i++) {
    suffix += CODE_ALPHABET[randomUint32() % CODE_ALPHABET.length]!;
  }
  return `DLV-${suffix}`;
}

/**
 * Parses a raw room code, bare 4-char suffix, or full `#join/DLV-XXXX` URL.
 */
export function parseJoinCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  const hashMatch = trimmed.match(/#\/?join\/([A-Za-z0-9-]+)/i);
  if (hashMatch?.[1]) {
    candidate = hashMatch[1];
  } else {
    const queryMatch = trimmed.match(/[?&](?:join|room|code)=([A-Za-z0-9-]+)/i);
    if (queryMatch?.[1]) {
      candidate = queryMatch[1];
    }
  }

  const upper = candidate.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!upper) return null;

  let formatted = upper;
  if (!formatted.startsWith('DLV-')) {
    if (formatted.startsWith('DLV') && formatted.length > 3) {
      formatted = `DLV-${formatted.slice(3)}`;
    } else if (!formatted.includes('-')) {
      formatted = `DLV-${formatted}`;
    }
  }

  return VALID_CODE_REGEX.test(formatted) ? formatted : null;
}

export function buildSessionJoinUrl(baseUrl: string, roomCode: string): string {
  const code = parseJoinCode(roomCode) ?? roomCode;
  const cleanBase = baseUrl.replace(/#.*$/, '').replace(/\/+$/, '');
  return `${cleanBase}/#join/${code}`;
}
