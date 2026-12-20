/**
 * Minimal ambient interfaces for Cloudflare Workers & Durable Objects
 * so `@delve/signaling` compiles cleanly with strict TypeScript and zero extra runtime dependencies.
 */

export interface CfWebSocket {
  send(message: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  accept?(): void;
  serializeAttachment?(value: unknown): void;
  deserializeAttachment?(): unknown;
}

export interface CfWebSocketPair {
  0: CfWebSocket;
  1: CfWebSocket;
}

export interface CfDurableObjectId {
  toString(): string;
}

export interface CfDurableObjectStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface CfDurableObjectNamespace {
  idFromName(name: string): CfDurableObjectId;
  get(id: CfDurableObjectId): CfDurableObjectStub;
}

export interface CfDurableObjectState {
  acceptWebSocket(ws: CfWebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): CfWebSocket[];
  waitUntil?(promise: Promise<unknown>): void;
  /** Answers a fixed request frame without waking the object (Hibernation API). */
  setWebSocketAutoResponse?(pair: unknown): void;
}

export interface SignalingWorkerEnv {
  SIGNALING_ROOMS: CfDurableObjectNamespace;
  PUBLIC_CLIENT_URL?: string;
  STUN_URLS?: string;
  CF_TURN_KEY_ID?: string;
  CF_TURN_API_TOKEN?: string;
  TURN_SHARED_SECRET?: string;
  TURN_URLS?: string;
  TURN_CREDENTIAL_TTL_SECONDS?: string;
  ALLOW_ORIGIN?: string;
  /** Comma-separated page origins allowed to open signaling sockets (empty = any). */
  ALLOWED_ORIGINS?: string;
}

export interface CfResponseInit extends ResponseInit {
  webSocket?: CfWebSocket;
}
