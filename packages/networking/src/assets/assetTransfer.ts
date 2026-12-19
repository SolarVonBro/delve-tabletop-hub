import { sha256Hex, type StorageAdapter } from '@delve/shared';
import {
  ASSET_PRIORITIES,
  type AssetManifestEntry,
  type AssetPriority,
  type StateWireMessage,
} from '../protocol/index.js';
import type { ClientStateEngine, HostStateEngine } from '../sync/index.js';

export const ASSET_CHUNK_SIZE = 64 * 1024; // 64 KB chunks

export interface HostAssetServerOptions {
  host: HostStateEngine;
  storage: StorageAdapter;
  chunkSize?: number;
  /** Max 64 KB chunks pushed per pump tick per peer to keep game state traffic responsive. */
  maxChunksPerTick?: number;
  /** Delay between pump ticks in ms (0 = immediate microtask). */
  pumpDelayMs?: number;
  maxAssetBytes?: number;
}

export interface HostAssetStats {
  bytesServed: number;
  chunksServed: number;
  pendingRequests: number;
}

interface QueuedTransfer {
  hash: string;
  priority: AssetPriority;
  enqueuedAt: number;
  data?: Uint8Array;
  mimeType?: string;
  totalChunks?: number;
  nextChunkIndex: number;
}

/**
 * Host-side content-addressed asset server.
 * Serves missing SHA-256 assets in 64 KB binary chunks strictly ordered by priority
 * (CRITICAL low-LOD & visible tiles -> HIGH portraits -> NORMAL background tiles -> LOW audio).
 */
export class HostAssetServer {
  private readonly host: HostStateEngine;
  private readonly storage: StorageAdapter;
  private readonly chunkSize: number;
  private readonly maxChunksPerTick: number;
  private readonly pumpDelayMs: number;
  private readonly maxAssetBytes: number;

  private readonly cdnUrls = new Map<string, string>();
  private readonly peerQueues = new Map<string, QueuedTransfer[]>();
  private readonly pumpTimers = new Map<string, ReturnType<typeof setTimeout>>();

  private bytesServed = 0;
  private chunksServed = 0;
  private unsubHost: (() => void) | null = null;

  constructor(options: HostAssetServerOptions) {
    this.host = options.host;
    this.storage = options.storage;
    this.chunkSize = Math.max(4 * 1024, options.chunkSize ?? ASSET_CHUNK_SIZE);
    this.maxChunksPerTick = Math.max(1, options.maxChunksPerTick ?? 4);
    this.pumpDelayMs = Math.max(0, options.pumpDelayMs ?? 0);
    this.maxAssetBytes = options.maxAssetBytes ?? 64 * 1024 * 1024; // 64 MB cap per single asset

    this.unsubHost = this.host.onStateMessage((peerId, msg) => {
      if (msg.type === 'asset.request') {
        void this.handleAssetRequest(peerId, msg.items);
      }
    });
  }

  getStats(): HostAssetStats {
    let pendingRequests = 0;
    for (const q of this.peerQueues.values()) pendingRequests += q.length;
    return {
      bytesServed: this.bytesServed,
      chunksServed: this.chunksServed,
      pendingRequests,
    };
  }

  /**
   * Stores an asset into the host's content-addressed `StorageAdapter` and returns a manifest entry.
   */
  async registerAsset(
    data: Uint8Array,
    options: {
      mimeType: string;
      priority?: AssetPriority;
      filename?: string;
      cdnUrl?: string;
    },
  ): Promise<AssetManifestEntry> {
    const meta = await this.storage.putAsset(data, {
      mimeType: options.mimeType,
      filename: options.filename,
    });
    if (options.cdnUrl) {
      this.cdnUrls.set(meta.hash, options.cdnUrl);
    }
    return {
      hash: meta.hash,
      size: meta.size,
      mimeType: meta.mimeType,
      priority: options.priority ?? ASSET_PRIORITIES.NORMAL,
      filename: meta.filename,
      cdnUrl: options.cdnUrl ?? this.cdnUrls.get(meta.hash),
    };
  }

  setCdnUrl(hash: string, cdnUrl: string): void {
    this.cdnUrls.set(hash, cdnUrl);
  }

  sendManifest(peerId: string, entries: AssetManifestEntry[], sceneId?: string): boolean {
    const enriched = entries.map((e) => ({
      ...e,
      cdnUrl: e.cdnUrl ?? this.cdnUrls.get(e.hash),
    }));
    return this.host.sendStateMessageToPeer(peerId, {
      type: 'asset.manifest',
      sceneId,
      entries: enriched,
    });
  }

  broadcastManifest(entries: AssetManifestEntry[], sceneId?: string): void {
    const enriched = entries.map((e) => ({
      ...e,
      cdnUrl: e.cdnUrl ?? this.cdnUrls.get(e.hash),
    }));
    this.host.broadcastStateMessage({
      type: 'asset.manifest',
      sceneId,
      entries: enriched,
    });
  }

  dispose(): void {
    this.unsubHost?.();
    this.unsubHost = null;
    for (const timer of this.pumpTimers.values()) {
      clearTimeout(timer);
    }
    this.pumpTimers.clear();
    this.peerQueues.clear();
  }

  private async handleAssetRequest(
    peerId: string,
    items: Array<{ hash: string; priority: AssetPriority }>,
  ): Promise<void> {
    let queue = this.peerQueues.get(peerId);
    if (!queue) {
      queue = [];
      this.peerQueues.set(peerId, queue);
    }

    const now = Date.now();
    for (const item of items) {
      const existing = queue.find((q) => q.hash === item.hash);
      if (existing) {
        // Upgrade priority if requested with higher urgency
        if (item.priority < existing.priority) {
          existing.priority = item.priority;
        }
        continue;
      }
      queue.push({
        hash: item.hash,
        priority: item.priority,
        enqueuedAt: now,
        nextChunkIndex: 0,
      });
    }

    // Strict priority sort (0 CRITICAL -> 3 LOW), FIFO within same tier
    queue.sort((a, b) => a.priority - b.priority || a.enqueuedAt - b.enqueuedAt);
    this.schedulePump(peerId);
  }

  private schedulePump(peerId: string): void {
    if (this.pumpTimers.has(peerId)) return;
    const timer = setTimeout(() => {
      this.pumpTimers.delete(peerId);
      void this.pumpPeer(peerId);
    }, this.pumpDelayMs);
    this.pumpTimers.set(peerId, timer);
  }

  private async pumpPeer(peerId: string): Promise<void> {
    const queue = this.peerQueues.get(peerId);
    if (!queue || queue.length === 0) return;

    const link = this.host.getPeerLink(peerId);
    if (!link || link.getState() !== 'connected') {
      this.peerQueues.delete(peerId);
      return;
    }

    let chunksSentThisTick = 0;

    while (queue.length > 0 && chunksSentThisTick < this.maxChunksPerTick) {
      // Keep highest-priority item at front even if urgent requests arrived mid-stream
      queue.sort((a, b) => a.priority - b.priority || a.enqueuedAt - b.enqueuedAt);
      const current = queue[0]!;

      if (!current.data) {
        const stored = await this.storage.getAsset(current.hash);
        if (!stored) {
          this.host.sendStateMessageToPeer(peerId, {
            type: 'asset.error',
            hash: current.hash,
            code: 'NOT_FOUND',
            message: `Asset ${current.hash.slice(0, 12)} not found on host.`,
          });
          queue.shift();
          continue;
        }
        if (stored.data.byteLength > this.maxAssetBytes) {
          this.host.sendStateMessageToPeer(peerId, {
            type: 'asset.error',
            hash: current.hash,
            code: 'TOO_LARGE',
            message: `Asset exceeds max limit of ${this.maxAssetBytes} bytes.`,
          });
          queue.shift();
          continue;
        }
        current.data = stored.data;
        current.mimeType = stored.meta.mimeType;
        current.totalChunks = Math.max(1, Math.ceil(stored.data.byteLength / this.chunkSize));
      }

      const start = current.nextChunkIndex * this.chunkSize;
      const end = Math.min(current.data.byteLength, start + this.chunkSize);
      const slice = current.data.subarray(start, end);

      const ok = this.host.sendStateMessageToPeer(peerId, {
        type: 'asset.chunk',
        hash: current.hash,
        index: current.nextChunkIndex,
        totalChunks: current.totalChunks!,
        totalBytes: current.data.byteLength,
        mimeType: current.mimeType!,
        data: slice,
      });

      if (!ok) {
        // Peer disconnected or congested; abort pump
        return;
      }

      this.bytesServed += slice.byteLength;
      this.chunksServed += 1;
      chunksSentThisTick += 1;
      current.nextChunkIndex += 1;

      if (current.nextChunkIndex >= current.totalChunks!) {
        queue.shift();
      }
    }

    if (queue.length > 0) {
      this.schedulePump(peerId);
    } else {
      this.peerQueues.delete(peerId);
    }
  }
}

export interface AssetTransferProgress {
  totalRequested: number;
  completed: number;
  cacheHits: number;
  cdnHits: number;
  p2pHits: number;
  bytesFromHost: number;
  bytesFromCdn: number;
  inFlightCount: number;
}

export interface ClientAssetManagerOptions {
  client: ClientStateEngine;
  storage: StorageAdapter;
  /** Optional custom fetch for public Delve / Firebase CDN assets. */
  fetchImpl?: typeof fetch;
  /** Enable direct CDN bypass when `cdnUrl` is provided in manifest (default `true`). */
  enableCdnBypass?: boolean;
}

interface IncomingAssembly {
  hash: string;
  totalChunks: number;
  totalBytes: number;
  mimeType: string;
  filename?: string;
  chunks: Array<Uint8Array | undefined>;
  receivedCount: number;
}

/**
 * Client-side SHA-256 content-addressed asset receiver and local OPFS/IndexedDB cache manager.
 *
 * - Checks local `StorageAdapter` first -> 0 bytes downloaded for cached assets!
 * - Downloads public CDN assets directly (verified by SHA-256) to save GM upload bandwidth.
 * - Reassembles prioritized 64 KB P2P chunks and validates SHA-256 before committing to cache.
 */
export class ClientAssetManager {
  private readonly client: ClientStateEngine;
  private readonly storage: StorageAdapter;
  private readonly fetchImpl: typeof fetch;
  private readonly enableCdnBypass: boolean;

  private readonly manifestMeta = new Map<string, AssetManifestEntry>();
  private readonly assemblies = new Map<string, IncomingAssembly>();
  private readonly waiters = new Map<
    string,
    Array<{ resolve: (bytes: Uint8Array) => void; reject: (err: Error) => void }>
  >();

  private readonly completionOrder: string[] = [];
  private totalRequested = 0;
  private completed = 0;
  private cacheHits = 0;
  private cdnHits = 0;
  private p2pHits = 0;
  private bytesFromHost = 0;
  private bytesFromCdn = 0;

  private unsubClient: (() => void) | null = null;
  private readonly progressHooks = new Set<(progress: AssetTransferProgress) => void>();
  private readonly readyHooks = new Set<(hash: string, source: 'cache' | 'cdn' | 'p2p') => void>();

  constructor(options: ClientAssetManagerOptions) {
    this.client = options.client;
    this.storage = options.storage;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.enableCdnBypass = options.enableCdnBypass ?? true;

    this.unsubClient = this.client.onStateMessage((msg) => {
      void this.handleStateMessage(msg);
    });
  }

  getProgress(): AssetTransferProgress {
    return {
      totalRequested: this.totalRequested,
      completed: this.completed,
      cacheHits: this.cacheHits,
      cdnHits: this.cdnHits,
      p2pHits: this.p2pHits,
      bytesFromHost: this.bytesFromHost,
      bytesFromCdn: this.bytesFromCdn,
      inFlightCount: this.assemblies.size,
    };
  }

  getCompletionOrder(): readonly string[] {
    return this.completionOrder;
  }

  onProgress(handler: (progress: AssetTransferProgress) => void): () => void {
    this.progressHooks.add(handler);
    return () => this.progressHooks.delete(handler);
  }

  onAssetReady(handler: (hash: string, source: 'cache' | 'cdn' | 'p2p') => void): () => void {
    this.readyHooks.add(handler);
    return () => this.readyHooks.delete(handler);
  }

  /**
   * Resolves when an asset with the given SHA-256 hash is available in local `StorageAdapter`.
   */
  async waitForAsset(hash: string, timeoutMs = 15_000): Promise<Uint8Array> {
    const existing = await this.storage.getAsset(hash);
    if (existing) return existing.data;

    return new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for asset ${hash.slice(0, 12)}`));
      }, timeoutMs);

      const list = this.waiters.get(hash) ?? [];
      list.push({
        resolve: (bytes) => {
          clearTimeout(timer);
          resolve(bytes);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.waiters.set(hash, list);
    });
  }

  /**
   * Manually processes a manifest (also called automatically when host pushes `asset.manifest`).
   */
  async processManifest(entries: readonly AssetManifestEntry[]): Promise<void> {
    const sorted = [...entries].sort((a, b) => a.priority - b.priority);
    const missingForP2p: Array<{ hash: string; priority: AssetPriority }> = [];

    for (const entry of sorted) {
      this.manifestMeta.set(entry.hash, entry);
      this.totalRequested += 1;

      // 1. Local OPFS / IndexedDB cache check -> 0 bytes transferred!
      if (await this.storage.hasAsset(entry.hash)) {
        this.cacheHits += 1;
        this.completed += 1;
        this.completionOrder.push(entry.hash);
        const stored = await this.storage.getAsset(entry.hash);
        if (stored) this.resolveWaiters(entry.hash, stored.data);
        for (const cb of this.readyHooks) cb(entry.hash, 'cache');
        continue;
      }

      // 2. Direct CDN fetch when available (saves GM upload bandwidth)
      if (this.enableCdnBypass && entry.cdnUrl) {
        const fetched = await this.tryFetchFromCdn(entry);
        if (fetched) {
          this.cdnHits += 1;
          this.bytesFromCdn += fetched.byteLength;
          this.completed += 1;
          this.completionOrder.push(entry.hash);
          this.resolveWaiters(entry.hash, fetched);
          for (const cb of this.readyHooks) cb(entry.hash, 'cdn');
          continue;
        }
      }

      // 3. Request missing asset from Host P2P in priority order
      missingForP2p.push({ hash: entry.hash, priority: entry.priority });
    }

    this.emitProgress();

    if (missingForP2p.length > 0) {
      this.client.sendRawStateMessage({
        type: 'asset.request',
        items: missingForP2p,
      });
    }
  }

  dispose(): void {
    this.unsubClient?.();
    this.unsubClient = null;
    for (const list of this.waiters.values()) {
      for (const w of list) w.reject(new Error('ClientAssetManager disposed'));
    }
    this.waiters.clear();
    this.assemblies.clear();
  }

  private async tryFetchFromCdn(entry: AssetManifestEntry): Promise<Uint8Array | null> {
    if (!entry.cdnUrl) return null;
    try {
      const response = await this.fetchImpl(entry.cdnUrl);
      if (!response.ok) return null;
      const buf = new Uint8Array(await response.arrayBuffer());
      const actualHash = await sha256Hex(buf);
      if (actualHash !== entry.hash) {
        return null;
      }
      await this.storage.putAsset(buf, {
        hash: entry.hash,
        mimeType: entry.mimeType,
        filename: entry.filename,
      });
      return buf;
    } catch {
      return null;
    }
  }

  private async handleStateMessage(msg: StateWireMessage): Promise<void> {
    if (msg.type === 'asset.manifest') {
      await this.processManifest(msg.entries);
      return;
    }

    if (msg.type === 'asset.error') {
      this.assemblies.delete(msg.hash);
      this.rejectWaiters(msg.hash, new Error(`${msg.code}: ${msg.message}`));
      this.emitProgress();
      return;
    }

    if (msg.type === 'asset.chunk') {
      await this.handleAssetChunk(msg);
    }
  }

  private async handleAssetChunk(
    msg: Extract<StateWireMessage, { type: 'asset.chunk' }>,
  ): Promise<void> {
    if (msg.index < 0 || msg.index >= msg.totalChunks || msg.totalChunks <= 0) {
      return;
    }

    let assembly = this.assemblies.get(msg.hash);
    if (!assembly) {
      const meta = this.manifestMeta.get(msg.hash);
      assembly = {
        hash: msg.hash,
        totalChunks: msg.totalChunks,
        totalBytes: msg.totalBytes,
        mimeType: msg.mimeType,
        filename: meta?.filename,
        chunks: new Array<Uint8Array | undefined>(msg.totalChunks),
        receivedCount: 0,
      };
      this.assemblies.set(msg.hash, assembly);
    }

    if (!assembly.chunks[msg.index]) {
      assembly.chunks[msg.index] = msg.data;
      assembly.receivedCount += 1;
      this.bytesFromHost += msg.data.byteLength;
    }

    if (assembly.receivedCount < assembly.totalChunks) {
      this.emitProgress();
      return;
    }

    // Reassemble complete payload and verify cryptographic SHA-256 integrity
    this.assemblies.delete(msg.hash);
    let totalLen = 0;
    for (const chunk of assembly.chunks) {
      totalLen += chunk?.byteLength ?? 0;
    }

    const assembled = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of assembly.chunks) {
      if (chunk) {
        assembled.set(chunk, offset);
        offset += chunk.byteLength;
      }
    }

    const actualHash = await sha256Hex(assembled);
    if (actualHash !== msg.hash) {
      this.rejectWaiters(
        msg.hash,
        new Error(`SHA-256 integrity mismatch for asset ${msg.hash.slice(0, 12)}`),
      );
      this.emitProgress();
      return;
    }

    await this.storage.putAsset(assembled, {
      hash: msg.hash,
      mimeType: assembly.mimeType,
      filename: assembly.filename,
    });

    this.p2pHits += 1;
    this.completed += 1;
    this.completionOrder.push(msg.hash);
    this.resolveWaiters(msg.hash, assembled);
    for (const cb of this.readyHooks) cb(msg.hash, 'p2p');
    this.emitProgress();
  }

  private resolveWaiters(hash: string, bytes: Uint8Array): void {
    const list = this.waiters.get(hash);
    if (!list) return;
    this.waiters.delete(hash);
    for (const w of list) w.resolve(bytes);
  }

  private rejectWaiters(hash: string, err: Error): void {
    const list = this.waiters.get(hash);
    if (!list) return;
    this.waiters.delete(hash);
    for (const w of list) w.reject(err);
  }

  private emitProgress(): void {
    const snap = this.getProgress();
    for (const cb of this.progressHooks) cb(snap);
  }
}
