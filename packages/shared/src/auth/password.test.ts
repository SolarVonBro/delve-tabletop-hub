import { describe, expect, it } from 'vitest';
import { toHex } from '../storage/hash.js';
import {
  deriveUserPasswordVerifier,
  hmacSha256,
  pbkdf2Sha256,
  pbkdf2Sha256Sync,
  userPasswordProof,
  verifyUserPasswordProof,
} from './password.js';

const enc = new TextEncoder();

describe('world user passwords', () => {
  it('HMAC-SHA-256 matches RFC 4231 test case 2', () => {
    expect(toHex(hmacSha256(enc.encode('Jefe'), enc.encode('what do ya want for nothing?')))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });

  it('HMAC-SHA-256 hashes keys longer than a block (RFC 4231 test case 6)', () => {
    const key = new Uint8Array(131).fill(0xaa);
    const data = enc.encode('Test Using Larger Than Block-Size Key - Hash Key First');
    expect(toHex(hmacSha256(key, data))).toBe(
      '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54',
    );
  });

  it('pure-JS PBKDF2 matches the published PBKDF2-HMAC-SHA-256 vectors', () => {
    const p = enc.encode('password');
    const s = enc.encode('salt');
    expect(toHex(pbkdf2Sha256Sync(p, s, 1))).toBe(
      '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b',
    );
    expect(toHex(pbkdf2Sha256Sync(p, s, 2))).toBe(
      'ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43',
    );
    expect(toHex(pbkdf2Sha256Sync(p, s, 4096))).toBe(
      'c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a',
    );
  });

  it('Web Crypto and the pure-JS fallback derive the same key', async () => {
    const p = enc.encode('пароль мастера');
    const s = enc.encode('delve-user-v1:w:u');
    expect(toHex(await pbkdf2Sha256(p, s, 300))).toBe(toHex(pbkdf2Sha256Sync(p, s, 300)));
  });

  it('binds the verifier to the world and the user', async () => {
    const a = await deriveUserPasswordVerifier('secret', 'world-a', 'user-1');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await deriveUserPasswordVerifier('secret', 'world-b', 'user-1')).not.toBe(a);
    expect(await deriveUserPasswordVerifier('secret', 'world-a', 'user-2')).not.toBe(a);
    // NFKC: the same password typed with a different Unicode composition still matches
    expect(await deriveUserPasswordVerifier('e\u0301', 'w', 'u')).toBe(
      await deriveUserPasswordVerifier('\u00e9', 'w', 'u'),
    );
  });

  it('accepts a proof only for its nonce and verifier', async () => {
    const verifier = await deriveUserPasswordVerifier('secret', 'w', 'u');
    const proof = userPasswordProof(verifier, 'nonce-1');
    expect(verifyUserPasswordProof(verifier, 'nonce-1', proof)).toBe(true);
    expect(verifyUserPasswordProof(verifier, 'nonce-2', proof)).toBe(false);
    const other = await deriveUserPasswordVerifier('wrong', 'w', 'u');
    expect(verifyUserPasswordProof(verifier, 'nonce-1', userPasswordProof(other, 'nonce-1'))).toBe(
      false,
    );
    expect(verifyUserPasswordProof(verifier, 'nonce-1', '')).toBe(false);
  });
});
