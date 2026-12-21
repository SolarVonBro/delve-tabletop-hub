/**
 * Shared constants. Kept out of `worker.ts`: a Workers entry module may export only handlers
 * and Durable Object classes — the runtime refuses to start on any other export.
 */

/** Header the Worker uses to tell a room which code it serves. */
export const ROOM_CODE_HEADER = 'X-Delve-Room';

/**
 * Keep-alive frames. Plain strings, not JSON: the Durable Object answers them with
 * `setWebSocketAutoResponse` without waking up. Must match `@delve/networking`'s SignalingClient.
 */
export const HEARTBEAT_PING = 'ping';
export const HEARTBEAT_PONG = 'pong';

/** Reported by `/health`. */
export const SIGNALING_SERVICE_VERSION = '1.14.0';
