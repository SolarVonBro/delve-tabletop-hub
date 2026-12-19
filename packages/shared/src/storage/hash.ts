/**
 * Computes lowercase SHA-256 hex digest using Web Crypto SubtleCrypto
 * for content-addressed asset deduplication and chunked transfer.
 */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  // Ensure clean ArrayBuffer view for SubtleCrypto compatibility across TS/DOM/Node
  const buffer = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  ) as ArrayBuffer;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}
