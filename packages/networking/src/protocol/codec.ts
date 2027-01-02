import { DELETE_KEY } from '@delve/shared';
import type { EphemeralWireMessage, StateWireMessage } from './types.js';

const FRAME_MAGIC = 0xd1;

const FRAME_KIND_STATE_JSON = 0x01;
const FRAME_KIND_ASSET_CHUNK_BIN = 0x02;
const FRAME_KIND_EPHEMERAL_JSON = 0x03;
const FRAME_KIND_CURSOR_BIN = 0x04;
const FRAME_KIND_TOKEN_DRAG_BIN = 0x05;

export const WIRE_DELETE_SENTINEL = '__$delve_del$__';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function hexTo32Bytes(hex: string): Uint8Array | null {
  if (hex.length !== 64) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) return null;
    out[i] = byte;
  }
  return out;
}

function bytes32ToHex(bytes: Uint8Array, offset: number): string {
  let hex = '';
  for (let i = 0; i < 32; i++) {
    hex += bytes[offset + i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

function encodeJsonWithSentinels(value: unknown): string {
  return JSON.stringify(value, (_key, val: unknown) => {
    if (val === DELETE_KEY) {
      return WIRE_DELETE_SENTINEL;
    }
    return val;
  });
}

function decodeJsonWithSentinels<T>(json: string): T {
  return JSON.parse(json, (_key, val: unknown) => {
    if (val === WIRE_DELETE_SENTINEL) {
      return DELETE_KEY;
    }
    return val;
  }) as T;
}

/**
 * Encodes a `StateWireMessage` into a compact binary frame.
 * `asset.chunk` uses a zero-base64 binary layout (saves ~33% bandwidth on 4K/8K map transfers).
 */
export function encodeStateMessage(msg: StateWireMessage): Uint8Array {
  if (msg.type === 'asset.chunk') {
    const hashBytes = hexTo32Bytes(msg.hash);
    if (hashBytes) {
      const mimeBytes = textEncoder.encode(msg.mimeType);
      const headerLen = 2 + 32 + 4 + 4 + 4 + 2 + mimeBytes.length;
      const frame = new Uint8Array(headerLen + msg.data.byteLength);
      const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);

      frame[0] = FRAME_MAGIC;
      frame[1] = FRAME_KIND_ASSET_CHUNK_BIN;
      frame.set(hashBytes, 2);
      view.setUint32(34, msg.index, false);
      view.setUint32(38, msg.totalChunks, false);
      view.setUint32(42, msg.totalBytes, false);
      view.setUint16(46, mimeBytes.length, false);
      frame.set(mimeBytes, 48);
      frame.set(msg.data, headerLen);
      return frame;
    }
  }

  const jsonBytes = textEncoder.encode(encodeJsonWithSentinels(msg));
  const frame = new Uint8Array(2 + jsonBytes.byteLength);
  frame[0] = FRAME_MAGIC;
  frame[1] = FRAME_KIND_STATE_JSON;
  frame.set(jsonBytes, 2);
  return frame;
}

export function decodeStateMessage(frame: Uint8Array): StateWireMessage {
  if (frame.byteLength < 2 || frame[0] !== FRAME_MAGIC) {
    throw new Error('Invalid Delve networking state frame magic');
  }
  const kind = frame[1];
  if (kind === FRAME_KIND_STATE_JSON) {
    const json = textDecoder.decode(frame.subarray(2));
    return decodeJsonWithSentinels<StateWireMessage>(json);
  }
  if (kind === FRAME_KIND_ASSET_CHUNK_BIN) {
    if (frame.byteLength < 48) {
      throw new Error('Truncated binary asset.chunk frame');
    }
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const hash = bytes32ToHex(frame, 2);
    const index = view.getUint32(34, false);
    const totalChunks = view.getUint32(38, false);
    const totalBytes = view.getUint32(42, false);
    const mimeLen = view.getUint16(46, false);
    const headerLen = 48 + mimeLen;
    if (frame.byteLength < headerLen) {
      throw new Error('Truncated asset.chunk MIME header');
    }
    const mimeType = textDecoder.decode(frame.subarray(48, headerLen));
    const data = frame.slice(headerLen);
    return {
      type: 'asset.chunk',
      hash,
      index,
      totalChunks,
      totalBytes,
      mimeType,
      data,
    };
  }
  throw new Error(`Unsupported state frame kind: 0x${kind?.toString(16)}`);
}

/**
 * Encodes high-frequency ephemeral packets (`cursor`, `token.drag`, `ruler.preview`, `ping.map`, `door.sound`).
 * Hot-path `cursor` and `token.drag` frames serialize into compact binary packets (~35 bytes).
 */
export function encodeEphemeralMessage(msg: EphemeralWireMessage): Uint8Array {
  if (msg.type === 'cursor') {
    const u = textEncoder.encode(msg.userId);
    const s = textEncoder.encode(msg.sceneId);
    const c = textEncoder.encode(msg.color);
    if (u.length <= 255 && s.length <= 255 && c.length <= 255) {
      const frame = new Uint8Array(2 + 16 + 3 + u.length + s.length + c.length);
      const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
      frame[0] = FRAME_MAGIC;
      frame[1] = FRAME_KIND_CURSOR_BIN;
      view.setFloat64(2, msg.x, false);
      view.setFloat64(10, msg.y, false);
      frame[18] = u.length;
      frame[19] = s.length;
      frame[20] = c.length;
      let offset = 21;
      frame.set(u, offset);
      offset += u.length;
      frame.set(s, offset);
      offset += s.length;
      frame.set(c, offset);
      return frame;
    }
  }

  if (msg.type === 'token.drag') {
    const u = textEncoder.encode(msg.userId);
    const s = textEncoder.encode(msg.sceneId);
    const t = textEncoder.encode(msg.tokenId);
    if (u.length <= 255 && s.length <= 255 && t.length <= 255) {
      const frame = new Uint8Array(2 + 20 + 3 + u.length + s.length + t.length);
      const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
      frame[0] = FRAME_MAGIC;
      frame[1] = FRAME_KIND_TOKEN_DRAG_BIN;
      view.setFloat64(2, msg.x, false);
      view.setFloat64(10, msg.y, false);
      view.setFloat32(18, msg.elevation, false);
      frame[22] = u.length;
      frame[23] = s.length;
      frame[24] = t.length;
      let offset = 25;
      frame.set(u, offset);
      offset += u.length;
      frame.set(s, offset);
      offset += s.length;
      frame.set(t, offset);
      return frame;
    }
  }

  const jsonBytes = textEncoder.encode(JSON.stringify(msg));
  const frame = new Uint8Array(2 + jsonBytes.byteLength);
  frame[0] = FRAME_MAGIC;
  frame[1] = FRAME_KIND_EPHEMERAL_JSON;
  frame.set(jsonBytes, 2);
  return frame;
}

export function decodeEphemeralMessage(frame: Uint8Array): EphemeralWireMessage {
  if (frame.byteLength < 2 || frame[0] !== FRAME_MAGIC) {
    throw new Error('Invalid Delve networking ephemeral frame magic');
  }
  const kind = frame[1];
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);

  if (kind === FRAME_KIND_CURSOR_BIN) {
    const x = view.getFloat64(2, false);
    const y = view.getFloat64(10, false);
    const uLen = frame[18]!;
    const sLen = frame[19]!;
    const cLen = frame[20]!;
    let offset = 21;
    const userId = textDecoder.decode(frame.subarray(offset, offset + uLen));
    offset += uLen;
    const sceneId = textDecoder.decode(frame.subarray(offset, offset + sLen));
    offset += sLen;
    const color = textDecoder.decode(frame.subarray(offset, offset + cLen));
    return { type: 'cursor', userId, sceneId, x, y, color };
  }

  if (kind === FRAME_KIND_TOKEN_DRAG_BIN) {
    const x = view.getFloat64(2, false);
    const y = view.getFloat64(10, false);
    const elevation = view.getFloat32(18, false);
    const uLen = frame[22]!;
    const sLen = frame[23]!;
    const tLen = frame[24]!;
    let offset = 25;
    const userId = textDecoder.decode(frame.subarray(offset, offset + uLen));
    offset += uLen;
    const sceneId = textDecoder.decode(frame.subarray(offset, offset + sLen));
    offset += sLen;
    const tokenId = textDecoder.decode(frame.subarray(offset, offset + tLen));
    return { type: 'token.drag', userId, sceneId, tokenId, x, y, elevation };
  }

  if (kind === FRAME_KIND_EPHEMERAL_JSON) {
    return JSON.parse(textDecoder.decode(frame.subarray(2))) as EphemeralWireMessage;
  }

  throw new Error(`Unsupported ephemeral frame kind: 0x${kind?.toString(16)}`);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    let part = '';
    for (let j = 0; j < slice.length; j++) {
      part += String.fromCharCode(slice[j]!);
    }
    binary += part;
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
