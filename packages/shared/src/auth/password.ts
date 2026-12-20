import { sha256BytesSync, toHex } from '../storage/hash.js';

/**
 * Passwords of world users (a player picks themself from the world's list and types a password).
 *
 * The host never sees or stores the password: it keeps a PBKDF2 verifier (`User.passwordHash`, stripped
 * from everything sent to players). On join the host hands out a one-time nonce and the player answers
 * with `HMAC(verifier, nonce)`, so nothing replayable crosses the wire — this matters on plain `ws://`
 * LAN links. Pages served by the desktop's LAN server are not a secure context (no `crypto.subtle`), so
 * every primitive has a pure-JS fallback that gives the same bytes.
 */
export const USER_PASSWORD_ITERATIONS = 20_000;
const BLOCK = 64;
const encoder = new TextEncoder();

/** HMAC-SHA-256 (RFC 2104) over the pure-JS digest. */
export function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  let k = key.length > BLOCK ? sha256BytesSync(key) : key;
  if (k.length < BLOCK) {
    const padded = new Uint8Array(BLOCK);
    padded.set(k);
    k = padded;
  }
  const inner = new Uint8Array(BLOCK + data.length);
  const outer = new Uint8Array(BLOCK + 32);
  for (let i = 0; i < BLOCK; i++) {
    inner[i] = k[i]! ^ 0x36;
    outer[i] = k[i]! ^ 0x5c;
  }
  inner.set(data, BLOCK);
  outer.set(sha256BytesSync(inner), BLOCK);
  return sha256BytesSync(outer);
}

/** PBKDF2-HMAC-SHA-256 (RFC 8018); Web Crypto when available, the same result in pure JS otherwise. */
export async function pbkdf2Sha256(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  length = 32,
): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const key = await subtle.importKey('raw', copyBuffer(password), 'PBKDF2', false, [
        'deriveBits',
      ]);
      const bits = await subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: copyBuffer(salt), iterations },
        key,
        length * 8,
      );
      return new Uint8Array(bits);
    } catch {
      // fall through to the pure-JS implementation (exotic runtimes without PBKDF2)
    }
  }
  return pbkdf2Sha256Sync(password, salt, iterations, length);
}

export function pbkdf2Sha256Sync(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  length = 32,
): Uint8Array {
  const out = new Uint8Array(length);
  const blockSalt = new Uint8Array(salt.length + 4);
  blockSalt.set(salt);
  for (let block = 1, offset = 0; offset < length; block++, offset += 32) {
    new DataView(blockSalt.buffer).setUint32(salt.length, block);
    let u = hmacSha256(password, blockSalt);
    const t = u.slice();
    for (let i = 1; i < iterations; i++) {
      u = hmacSha256(password, u);
      for (let j = 0; j < 32; j++) t[j]! ^= u[j]!;
    }
    out.set(t.subarray(0, Math.min(32, length - offset)), offset);
  }
  return out;
}

/** The verifier the host stores for a user: bound to the world and the user, so it is useless elsewhere. */
export async function deriveUserPasswordVerifier(
  password: string,
  worldId: string,
  userId: string,
): Promise<string> {
  const bytes = await pbkdf2Sha256(
    encoder.encode(password.normalize('NFKC')),
    encoder.encode(`delve-user-v1:${worldId}:${userId}`),
    USER_PASSWORD_ITERATIONS,
  );
  return toHex(bytes);
}

/** What a joining player sends: proof of the password for this one nonce. */
export function userPasswordProof(verifierHex: string, nonce: string): string {
  return toHex(hmacSha256(fromHex(verifierHex), encoder.encode(`delve-user-proof-v1:${nonce}`)));
}

/** Host side: checks a proof in constant time. */
export function verifyUserPasswordProof(
  verifierHex: string,
  nonce: string,
  proof: string,
): boolean {
  const expected = userPasswordProof(verifierHex, nonce);
  if (proof.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ proof.charCodeAt(i);
  return diff === 0;
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
