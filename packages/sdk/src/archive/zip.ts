/**
 * Zero-dependency ZIP archive reader & writer (STORE + DEFLATE via Web CompressionStream).
 * Works identically in modern browsers, Tauri WebView, and Node.js 20+.
 * Used for `.delveworld.zip` portable world backups and local `.zip` plugin installation.
 */

export interface ZipFileEntry {
  path: string;
  data: Uint8Array;
  /** Optional raw deflate compression (`true` by default for text/JSON, `false` for already-compressed WebP/PNG). */
  compress?: boolean;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Precompute IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  const Ctor = (
    globalThis as unknown as {
      CompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array>;
    }
  ).CompressionStream;
  if (!Ctor) return null;

  try {
    const stream = new Ctor('deflate-raw');
    const writer = stream.writable.getWriter();
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    void writer.write(copy).then(() => writer.close());

    const chunks: Uint8Array[] = [];
    const reader = stream.readable.getReader();
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

async function inflateRaw(input: Uint8Array): Promise<Uint8Array> {
  const Ctor = (
    globalThis as unknown as {
      DecompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array>;
    }
  ).DecompressionStream;
  if (!Ctor) {
    throw new Error('DecompressionStream(deflate-raw) is not available in this runtime.');
  }
  const stream = new Ctor('deflate-raw');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  void writer.write(copy).then(() => writer.close());

  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Packs a list of file entries into a standards-compliant ZIP archive (`Uint8Array`).
 */
export async function createZipArchive(entries: readonly ZipFileEntry[]): Promise<Uint8Array> {
  const localRecords: Uint8Array[] = [];
  const centralRecords: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const cleanPath = entry.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = textEncoder.encode(cleanPath);
    const uncompressed = entry.data;
    const checksum = crc32(uncompressed);

    let method = 0; // STORE
    let payload = uncompressed;

    if (entry.compress !== false && uncompressed.byteLength > 64) {
      const deflated = await deflateRaw(uncompressed);
      if (deflated && deflated.byteLength < uncompressed.byteLength) {
        method = 8; // DEFLATE
        payload = deflated;
      }
    }

    // Local File Header (30 bytes + filename + payload)
    const local = new Uint8Array(30 + nameBytes.byteLength + payload.byteLength);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5821, true); // Mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, payload.byteLength, true);
    lv.setUint32(22, uncompressed.byteLength, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true); // Extra field len
    local.set(nameBytes, 30);
    local.set(payload, 30 + nameBytes.byteLength);
    localRecords.push(local);

    // Central Directory File Header (46 bytes + filename)
    const central = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5821, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, payload.byteLength, true);
    cv.setUint32(24, uncompressed.byteLength, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true); // Extra len
    cv.setUint16(32, 0, true); // Comment len
    cv.setUint16(34, 0, true); // Disk number
    cv.setUint16(36, 0, true); // Internal attrs
    cv.setUint32(38, 0, true); // External attrs
    cv.setUint32(42, localOffset, true);
    central.set(nameBytes, 46);
    centralRecords.push(central);

    localOffset += local.byteLength;
  }

  let centralSize = 0;
  for (const c of centralRecords) centralSize += c.byteLength;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, localOffset, true);
  ev.setUint16(20, 0, true);

  const totalSize = localOffset + centralSize + eocd.byteLength;
  const archive = new Uint8Array(totalSize);
  let cursor = 0;
  for (const l of localRecords) {
    archive.set(l, cursor);
    cursor += l.byteLength;
  }
  for (const c of centralRecords) {
    archive.set(c, cursor);
    cursor += c.byteLength;
  }
  archive.set(eocd, cursor);
  return archive;
}

/**
 * Extracts all files from a standard ZIP archive (`STORE` and `DEFLATE`) and verifies CRC-32 checksums.
 */
export async function readZipArchive(archive: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);

  // Locate End of Central Directory signature (0x06054b50) scanning backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, archive.byteLength - 65_557);
  for (let i = archive.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: End of Central Directory record not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);
  const files = new Map<string, Uint8Array>();

  let cdCursor = centralOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(cdCursor, true) !== 0x02014b50) {
      throw new Error('Corrupted ZIP Central Directory header.');
    }
    const method = view.getUint16(cdCursor + 10, true);
    const expectedCrc = view.getUint32(cdCursor + 16, true);
    const compressedSize = view.getUint32(cdCursor + 20, true);
    const nameLen = view.getUint16(cdCursor + 28, true);
    const extraLen = view.getUint16(cdCursor + 30, true);
    const commentLen = view.getUint16(cdCursor + 32, true);
    const localHeaderOffset = view.getUint32(cdCursor + 42, true);

    const filePath = textDecoder.decode(archive.subarray(cdCursor + 46, cdCursor + 46 + nameLen));
    cdCursor += 46 + nameLen + extraLen + commentLen;

    if (filePath.endsWith('/')) continue; // directory entry

    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Corrupted ZIP local header for "${filePath}".`);
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = archive.subarray(dataStart, dataStart + compressedSize);

    let extracted: Uint8Array;
    if (method === 0) {
      extracted = rawSlice.slice();
    } else if (method === 8) {
      extracted = await inflateRaw(rawSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for "${filePath}".`);
    }

    const actualCrc = crc32(extracted);
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 mismatch for "${filePath}" in ZIP archive.`);
    }
    files.set(filePath, extracted);
  }

  return files;
}

export function encodeUtf8(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export function decodeUtf8(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}
