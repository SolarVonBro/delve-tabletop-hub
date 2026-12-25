/**
 * Large state messages (a whole world for a player who joins) travel in parts: a browser refuses a
 * DataChannel message over 256 KB, and the relay refuses such a frame too. The `state` channel is
 * reliable and ordered, so the parts of one message come one after another.
 */
const PART_MAGIC = 0xd2;
const HEADER_BYTES = 9;

/** Frames up to this size are sent as they are. */
export const MAX_FRAME_BYTES = 128 * 1024;
/** A message larger than this is not put together: the other side must not be able to fill the memory. */
export const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;

export function splitFrame(frame: Uint8Array, maxBytes = MAX_FRAME_BYTES): Uint8Array[] {
  if (frame.byteLength <= maxBytes) return [frame];
  const size = maxBytes - HEADER_BYTES;
  const total = Math.ceil(frame.byteLength / size);
  return Array.from({ length: total }, (_, index) => {
    const body = frame.subarray(index * size, (index + 1) * size);
    const part = new Uint8Array(HEADER_BYTES + body.byteLength);
    const view = new DataView(part.buffer);
    part[0] = PART_MAGIC;
    view.setUint32(1, index, false);
    view.setUint32(5, total, false);
    part.set(body, HEADER_BYTES);
    return part;
  });
}

/** Puts the parts of one link's `state` channel back together. */
export class FrameAssembler {
  private parts: Uint8Array[] = [];
  private total = 0;
  private bytes = 0;

  /** The whole message, or `null` while parts are still missing. */
  push(frame: Uint8Array): Uint8Array | null {
    if (frame[0] !== PART_MAGIC || frame.byteLength < HEADER_BYTES) return frame;
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const index = view.getUint32(1, false);
    const total = view.getUint32(5, false);
    if (index === 0) this.reset(total);
    // A part was lost with a dropped connection: the rest of that message is of no use.
    if (index !== this.parts.length || total !== this.total) {
      this.reset(0);
      return null;
    }
    const body = frame.subarray(HEADER_BYTES);
    this.bytes += body.byteLength;
    if (this.bytes > MAX_MESSAGE_BYTES) {
      this.reset(0);
      return null;
    }
    this.parts.push(body);
    if (this.parts.length < total) return null;

    const whole = new Uint8Array(this.bytes);
    let offset = 0;
    for (const part of this.parts) {
      whole.set(part, offset);
      offset += part.byteLength;
    }
    this.reset(0);
    return whole;
  }

  private reset(total: number): void {
    this.parts = [];
    this.total = total;
    this.bytes = 0;
  }
}
