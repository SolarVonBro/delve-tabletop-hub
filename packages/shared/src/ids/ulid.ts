const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CROCKFORD_LOOKUP: Record<string, number> = Object.fromEntries(
  Array.from(CROCKFORD_ALPHABET).map((ch, idx) => [ch, idx]),
);

const ULID_TIME_LEN = 10;
const ULID_RANDOM_LEN = 16;
const ULID_MAX_TIME = 2 ** 48 - 1;
const ULID_REGEX = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface RandomBytesProvider {
  nextBytes(length: number): Uint8Array;
}

const cryptoBytesProvider: RandomBytesProvider = {
  nextBytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    globalThis.crypto.getRandomValues(out);
    return out;
  },
};

function encodeTime(now: number): string {
  if (!Number.isInteger(now) || now < 0 || now > ULID_MAX_TIME) {
    throw new RangeError(`ULID timestamp out of range: ${now}`);
  }
  let remaining = now;
  const chars = new Array<string>(ULID_TIME_LEN);
  for (let i = ULID_TIME_LEN - 1; i >= 0; i--) {
    chars[i] = CROCKFORD_ALPHABET[remaining % 32]!;
    remaining = Math.floor(remaining / 32);
  }
  return chars.join('');
}

function encodeRandom(provider: RandomBytesProvider): number[] {
  // 80 bits = 16 Crockford base32 characters (5 bits each).
  // Read 10 random bytes = 80 bits cleanly with zero modulo bias.
  const bytes = provider.nextBytes(10);
  const digits = new Array<number>(ULID_RANDOM_LEN);
  let bitBuffer = 0;
  let bitCount = 0;
  let digitIdx = 0;
  for (let i = 0; i < bytes.length; i++) {
    bitBuffer = (bitBuffer << 8) | bytes[i]!;
    bitCount += 8;
    while (bitCount >= 5 && digitIdx < ULID_RANDOM_LEN) {
      bitCount -= 5;
      digits[digitIdx++] = (bitBuffer >>> bitCount) & 31;
    }
  }
  return digits;
}

function digitsToString(digits: readonly number[]): string {
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    out += CROCKFORD_ALPHABET[digits[i]!]!;
  }
  return out;
}

function incrementDigits(digits: number[]): boolean {
  for (let i = digits.length - 1; i >= 0; i--) {
    if (digits[i]! < 31) {
      digits[i] = digits[i]! + 1;
      return true;
    }
    digits[i] = 0;
  }
  return false;
}

export interface MonotonicUlidGenerator {
  (timestamp?: number): string;
}

/**
 * Creates a strictly monotonic Crockford Base32 ULID generator.
 * Calls within the same millisecond increment the 80-bit random component,
 * preserving lexicographical sort order for SQLite / IndexedDB indexes and logs.
 */
export function createMonotonicUlidGenerator(
  provider: RandomBytesProvider = cryptoBytesProvider,
): MonotonicUlidGenerator {
  let lastTime = -1;
  let lastRandom: number[] | null = null;

  return (timestamp: number = Date.now()): string => {
    const time = Math.floor(timestamp);
    if (time < 0 || time > ULID_MAX_TIME) {
      throw new RangeError(`ULID timestamp out of range: ${timestamp}`);
    }

    if (lastRandom !== null && time <= lastTime) {
      const nextDigits = lastRandom.slice();
      const incremented = incrementDigits(nextDigits);
      if (incremented) {
        lastRandom = nextDigits;
        return encodeTime(lastTime) + digitsToString(lastRandom);
      }
      // 80-bit overflow within same millisecond: advance logical clock by 1ms
      lastTime += 1;
      lastRandom = encodeRandom(provider);
      return encodeTime(lastTime) + digitsToString(lastRandom);
    }

    lastTime = time;
    lastRandom = encodeRandom(provider);
    return encodeTime(time) + digitsToString(lastRandom);
  };
}

const defaultUlidGenerator = createMonotonicUlidGenerator();

export function generateUlid(timestamp?: number): string {
  return defaultUlidGenerator(timestamp);
}

/**
 * Generates an RFC 4122 v4 UUID using Web Crypto.
 */
export function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = cryptoBytesProvider.nextBytes(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Primary entity ID generator for Delve Tabletop Hub documents (monotonic ULID).
 */
export function generateId(timestamp?: number): string {
  return generateUlid(timestamp);
}

export function isValidUlid(value: string): boolean {
  return ULID_REGEX.test(value);
}

export function isValidUuid(value: string): boolean {
  return UUID_V4_REGEX.test(value);
}

/**
 * Extracts the UTC millisecond timestamp embedded in a ULID.
 */
export function decodeUlidTime(ulid: string): number {
  const normalized = ulid.toUpperCase();
  if (!isValidUlid(normalized)) {
    throw new Error(`Invalid ULID: "${ulid}"`);
  }
  let time = 0;
  for (let i = 0; i < ULID_TIME_LEN; i++) {
    const val = CROCKFORD_LOOKUP[normalized[i]!];
    if (val === undefined) {
      throw new Error(`Invalid ULID character: "${normalized[i]}"`);
    }
    time = time * 32 + val;
  }
  return time;
}

export interface DocumentUuidSegment {
  type: string;
  id: string;
}

export interface ParsedDocumentUuid {
  source: 'world' | 'compendium';
  packId?: string;
  segments: DocumentUuidSegment[];
}

/**
 * Parses Foundry-compatible hierarchical document references:
 * - "Actor.01J..."
 * - "Scene.01J....Token.01J..."
 * - "Compendium.pf2e.spells.01J..."
 */
export function parseDocumentUuid(uuid: string): ParsedDocumentUuid {
  const parts = uuid.split('.').filter(Boolean);
  if (parts.length < 2) {
    throw new Error(`Invalid document UUID: "${uuid}"`);
  }

  if (parts[0] === 'Compendium') {
    if (parts.length < 4) {
      throw new Error(`Invalid compendium UUID: "${uuid}"`);
    }
    const packId = `${parts[1]}.${parts[2]}`;
    const rest = parts.slice(3);
    if (rest.length === 1) {
      return {
        source: 'compendium',
        packId,
        segments: [{ type: 'Entry', id: rest[0]! }],
      };
    }
    if (rest.length % 2 !== 0) {
      throw new Error(`Malformed compendium UUID segments: "${uuid}"`);
    }
    const segments: DocumentUuidSegment[] = [];
    for (let i = 0; i < rest.length; i += 2) {
      segments.push({ type: rest[i]!, id: rest[i + 1]! });
    }
    return { source: 'compendium', packId, segments };
  }

  if (parts.length % 2 !== 0) {
    throw new Error(`Malformed document UUID segments: "${uuid}"`);
  }
  const segments: DocumentUuidSegment[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    segments.push({ type: parts[i]!, id: parts[i + 1]! });
  }
  return { source: 'world', segments };
}

export function buildDocumentUuid(
  segments: readonly DocumentUuidSegment[],
  packId?: string,
): string {
  if (segments.length === 0) {
    throw new Error('Cannot build document UUID from empty segments');
  }
  if (packId) {
    if (segments.length === 1 && segments[0]!.type === 'Entry') {
      return `Compendium.${packId}.${segments[0]!.id}`;
    }
    return `Compendium.${packId}.${segments.map((s) => `${s.type}.${s.id}`).join('.')}`;
  }
  return segments.map((s) => `${s.type}.${s.id}`).join('.');
}
