/**
 * Short, human-friendly session codes (`DLV-8F2K`) and join URL helpers.
 * Uses an unambiguous Crockford-like alphabet excluding 0/O/1/I/L.
 */

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const PREFIX = 'DLV';
const SUFFIX_LENGTH = 4;
const VALID_CODE_REGEX = /^DLV-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4,10}$/;

function randomUint32(): number {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return arr[0]!;
}

/**
 * Generates a short session code such as `DLV-8F2K`.
 */
export function generateRoomCode(length = SUFFIX_LENGTH): string {
  const safeLen = Math.max(4, Math.min(10, Math.floor(length)));
  let suffix = '';
  for (let i = 0; i < safeLen; i++) {
    suffix += CODE_ALPHABET[randomUint32() % CODE_ALPHABET.length]!;
  }
  return `${PREFIX}-${suffix}`;
}

/**
 * Normalizes raw user input (full join URL, hash fragment, or bare suffix `8f2k`) into `DLV-XXXX`.
 * Returns `null` if input cannot represent a valid room code.
 */
export function normalizeRoomCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;

  // Support full URLs like `https://play.delve.app/#join/DLV-8F2K` or `?join=DLV-8F2K`
  const hashMatch = trimmed.match(/#\/?join\/([A-Za-z0-9-]+)/i);
  if (hashMatch?.[1]) {
    candidate = hashMatch[1];
  } else {
    const queryMatch = trimmed.match(/[?&](?:join|room|code)=([A-Za-z0-9-]+)/i);
    if (queryMatch?.[1]) {
      candidate = queryMatch[1];
    }
  }

  // Normalize confusable characters (O->0 rejected, I/L rejected, lowercase->upper)
  const upper = candidate.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!upper) return null;

  let formatted = upper;
  if (!formatted.startsWith(`${PREFIX}-`)) {
    if (formatted.startsWith(PREFIX) && formatted.length > PREFIX.length) {
      formatted = `${PREFIX}-${formatted.slice(PREFIX.length)}`;
    } else if (!formatted.includes('-')) {
      formatted = `${PREFIX}-${formatted}`;
    }
  }

  return VALID_CODE_REGEX.test(formatted) ? formatted : null;
}

export function isValidRoomCode(code: string): boolean {
  return VALID_CODE_REGEX.test(code);
}

/**
 * Builds a shareable 1-click join URL (`https://play.delve.app/#join/DLV-8F2K`).
 */
export function buildJoinUrl(baseUrl: string, roomCode: string): string {
  const normalized = normalizeRoomCode(roomCode) ?? roomCode;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/#join/${normalized}`;
}

/**
 * Generates an opaque, cryptographically random host resume token or peer ID.
 */
export function generateOpaqueToken(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}
