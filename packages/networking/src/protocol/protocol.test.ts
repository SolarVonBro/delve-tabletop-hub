import { describe, expect, it } from 'vitest';
import { DELETE_KEY, sha256Hex } from '@delve/shared';
import {
  FrameAssembler,
  base64ToBytes,
  bytesToBase64,
  decodeEphemeralMessage,
  decodeStateMessage,
  encodeEphemeralMessage,
  encodeStateMessage,
  splitFrame,
  type EphemeralWireMessage,
  type StateWireMessage,
} from './index.js';

describe('@delve/networking — wire protocol and binary codec', () => {
  it('round-trips delta batches preserving DELETE_KEY sentinels', () => {
    const msg: StateWireMessage = {
      type: 'delta.batch',
      fromSeq: 10,
      toSeq: 12,
      serverTime: 1_700_000_000_000,
      ackCmdIds: ['cmd_1'],
      ops: [
        {
          kind: 'doc.patch',
          collection: 'Actor',
          id: 'actor_1',
          diff: {
            name: 'Лира',
            'flags.temp.expired': DELETE_KEY,
          },
        },
      ],
    };

    const encoded = encodeStateMessage(msg);
    const decoded = decodeStateMessage(encoded);
    expect(decoded).toEqual(msg);
    if (decoded.type === 'delta.batch' && decoded.ops[0]?.kind === 'doc.patch') {
      expect(decoded.ops[0].diff['flags.temp.expired']).toBe(DELETE_KEY);
    }
  });

  it('packs 64 KB asset chunks into zero-base64 binary frames', async () => {
    const payload = new Uint8Array(64 * 1024);
    for (let i = 0; i < payload.length; i++) {
      payload[i] = i & 0xff;
    }
    const hash = await sha256Hex(payload);

    const msg: StateWireMessage = {
      type: 'asset.chunk',
      hash,
      index: 3,
      totalChunks: 16,
      totalBytes: 1024 * 1024,
      mimeType: 'image/webp',
      data: payload,
    };

    const frame = encodeStateMessage(msg);
    // Overhead is strictly header bytes (48 + 10 = 58 bytes), NO 33% base64 bloat
    expect(frame.byteLength).toBe(payload.byteLength + 48 + 'image/webp'.length);

    const decoded = decodeStateMessage(frame);
    expect(decoded.type).toBe('asset.chunk');
    if (decoded.type === 'asset.chunk') {
      expect(decoded.hash).toBe(hash);
      expect(decoded.index).toBe(3);
      expect(decoded.totalChunks).toBe(16);
      expect(decoded.totalBytes).toBe(1024 * 1024);
      expect(decoded.mimeType).toBe('image/webp');
      expect(decoded.data).toEqual(payload);
    }
  });

  it('packs cursor and token.drag into tiny binary ephemeral frames and round-trips base64', () => {
    const cursor: EphemeralWireMessage = {
      type: 'cursor',
      userId: 'u_1',
      sceneId: 's_1',
      x: 1245.5,
      y: 832.25,
      color: '#c9b07a',
    };
    const cursorFrame = encodeEphemeralMessage(cursor);
    expect(cursorFrame.byteLength).toBeLessThan(40);
    expect(decodeEphemeralMessage(cursorFrame)).toEqual(cursor);

    const drag: EphemeralWireMessage = {
      type: 'token.drag',
      userId: 'u_1',
      sceneId: 's_1',
      tokenId: 'tok_hero',
      x: 500,
      y: 600,
      elevation: 10,
    };
    const dragFrame = encodeEphemeralMessage(drag);
    expect(dragFrame.byteLength).toBeLessThan(48);
    expect(decodeEphemeralMessage(dragFrame)).toEqual(drag);

    const b64 = bytesToBase64(dragFrame);
    expect(base64ToBytes(b64)).toEqual(dragFrame);
  });

  it('splits a large message and drops one that lost a part', () => {
    const message = Uint8Array.from({ length: 1000 }, (_, i) => i % 256);
    const parts = splitFrame(message, 109);
    expect(parts).toHaveLength(10);
    expect(splitFrame(message)).toEqual([message]);

    const inbox = new FrameAssembler();
    expect(parts.slice(0, 9).map((part) => inbox.push(part))).toEqual(Array(9).fill(null));
    expect(inbox.push(parts[9]!)).toEqual(message);

    // The connection dropped in the middle: the next message still comes through whole.
    inbox.push(parts[0]!);
    expect(inbox.push(parts[2]!)).toBeNull();
    expect(inbox.push(new Uint8Array([0xd1, 1]))).toEqual(new Uint8Array([0xd1, 1]));
    expect(parts.map((part) => inbox.push(part)).at(-1)).toEqual(message);
  });
});
