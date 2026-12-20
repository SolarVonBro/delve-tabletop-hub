import type { TransportChannel, TransportKind } from '../protocol/index.js';
import type {
  ConnectionState,
  FrameHandler,
  PeerLink,
  StateChangeHandler,
  TransportMetrics,
} from './types.js';

export interface ReconnectingPeerLinkOptions {
  peerId: string;
  /** Opens a fresh, connected link. `attempt` is 0 for the first connection. */
  connect: (attempt: number) => Promise<PeerLink>;
  /** Delays before reconnect attempts; the last value repeats (default 0.5 s … 8 s). */
  backoffMs?: readonly number[];
  /** Stop trying after this long without a link; the state becomes `failed` until `retry()` (default 3 min). */
  giveUpAfterMs?: number;
  /** A link stuck in `reconnecting` (ICE blip that never heals) is replaced after this long (default 10 s). */
  stallTimeoutMs?: number;
  /** Called before each reconnect attempt (1, 2, …) and with the error of a failed one. */
  onAttempt?: (attempt: number, error?: unknown) => void;
}

const DEFAULT_BACKOFF = [500, 1_000, 2_000, 4_000, 8_000] as const;

/**
 * A link that outlives its transport. A player on mobile internet changes networks, a laptop
 * sleeps, a router drops UDP: the inner link (WebRTC, relay or LAN) fails, this wrapper opens
 * a new one through `connect()` with backoff and reports `reconnecting` → `connected`. The
 * `ClientStateEngine` sees the same link come back and resumes with `sync.resume(lastSeq)`, so
 * nothing on screen reloads.
 */
export class ReconnectingPeerLink implements PeerLink {
  readonly peerId: string;

  private readonly connectFn: (attempt: number) => Promise<PeerLink>;
  private readonly backoffMs: readonly number[];
  private readonly giveUpAfterMs: number;
  private readonly stallTimeoutMs: number;
  private readonly onAttempt?: (attempt: number, error?: unknown) => void;

  private inner: PeerLink | null = null;
  private unsubInnerFrame: (() => void) | null = null;
  private unsubInnerState: (() => void) | null = null;
  private lastKind: TransportKind = 'webrtc-p2p';
  private state: ConnectionState = 'idle';
  private closed = false;
  private attempts = 0;
  private loopRunning = false;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeRetry: (() => void) | null = null;

  private readonly frameHandlers = new Set<FrameHandler>();
  private readonly stateHandlers = new Set<StateChangeHandler>();

  constructor(options: ReconnectingPeerLinkOptions) {
    this.peerId = options.peerId;
    this.connectFn = options.connect;
    this.backoffMs = options.backoffMs?.length ? options.backoffMs : DEFAULT_BACKOFF;
    this.giveUpAfterMs = options.giveUpAfterMs ?? 180_000;
    this.stallTimeoutMs = options.stallTimeoutMs ?? 10_000;
    this.onAttempt = options.onAttempt;
  }

  get transportKind(): TransportKind {
    return this.inner?.transportKind ?? this.lastKind;
  }

  /** The transport currently carrying traffic (for diagnostics). */
  getInner(): PeerLink | null {
    return this.inner;
  }

  /** Opens the first link. Rejects (and leaves the state `failed`) when it cannot connect. */
  async start(): Promise<void> {
    if (this.closed) throw new Error('Link closed');
    this.transition('connecting');
    try {
      const link = await this.connectFn(0);
      if (this.closed) {
        link.close('Link closed while connecting');
        return;
      }
      this.attach(link);
    } catch (err) {
      this.transition('failed', err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  /** After `failed` (gave up), starts trying again at once. */
  retry(): void {
    if (this.closed) return;
    if (this.loopRunning) {
      this.wakeRetry?.();
      return;
    }
    if (this.state === 'failed' || this.state === 'disconnected') void this.reconnectLoop();
  }

  getState(): ConnectionState {
    return this.state;
  }

  getMetrics(): TransportMetrics {
    const m = this.inner?.getMetrics();
    return {
      transportKind: this.transportKind,
      state: this.state,
      rttMs: m?.rttMs ?? 0,
      bytesSent: m?.bytesSent ?? 0,
      bytesReceived: m?.bytesReceived ?? 0,
      messagesSent: m?.messagesSent ?? 0,
      messagesReceived: m?.messagesReceived ?? 0,
      reconnectAttempts: this.attempts,
    };
  }

  send(channel: TransportChannel, data: Uint8Array): boolean {
    if (!this.inner || this.state !== 'connected') return false;
    return this.inner.send(channel, data);
  }

  onFrame(handler: FrameHandler): () => void {
    this.frameHandlers.add(handler);
    return () => this.frameHandlers.delete(handler);
  }

  onStateChange(handler: StateChangeHandler): () => void {
    this.stateHandlers.add(handler);
    return () => this.stateHandlers.delete(handler);
  }

  close(reason = 'closed'): void {
    if (this.closed) return;
    this.closed = true;
    this.clearStall();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.wakeRetry?.();
    const inner = this.detach();
    inner?.close(reason);
    this.transition('disconnected', reason);
  }

  private attach(link: PeerLink): void {
    this.inner = link;
    this.lastKind = link.transportKind;
    this.unsubInnerFrame = link.onFrame((channel, data) => {
      for (const h of this.frameHandlers) h(channel, data);
    });
    this.unsubInnerState = link.onStateChange((next, reason) =>
      this.onInnerState(link, next, reason),
    );
    const now = link.getState();
    if (now === 'connected') {
      this.transition('connected');
    } else if (now === 'failed' || now === 'disconnected') {
      this.onInnerState(link, now, 'link closed on arrival');
    } else {
      this.transition('reconnecting', 'waiting for link');
      this.armStall(link);
    }
  }

  private detach(): PeerLink | null {
    const inner = this.inner;
    this.unsubInnerFrame?.();
    this.unsubInnerState?.();
    this.unsubInnerFrame = null;
    this.unsubInnerState = null;
    if (inner) this.lastKind = inner.transportKind;
    this.inner = null;
    return inner;
  }

  private onInnerState(link: PeerLink, next: ConnectionState, reason?: string): void {
    if (this.closed || link !== this.inner) return;
    if (next === 'connected') {
      this.clearStall();
      this.lastKind = link.transportKind;
      this.transition('connected');
    } else if (next === 'reconnecting' || next === 'connecting') {
      this.transition('reconnecting', reason);
      this.armStall(link);
    } else if (next === 'failed' || next === 'disconnected') {
      this.clearStall();
      this.detach();
      link.close(reason ?? 'link lost');
      void this.reconnectLoop(reason);
    }
  }

  private armStall(link: PeerLink): void {
    if (this.stallTimer) return;
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      if (this.closed || link !== this.inner || link.getState() === 'connected') return;
      this.detach();
      link.close('link stalled');
      void this.reconnectLoop('link stalled');
    }, this.stallTimeoutMs);
  }

  private clearStall(): void {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.retryTimer = null;
        this.wakeRetry = null;
        resolve();
      };
      this.wakeRetry = done;
      this.retryTimer = setTimeout(done, ms);
    });
  }

  private async reconnectLoop(reason?: string): Promise<void> {
    if (this.loopRunning || this.closed) return;
    this.loopRunning = true;
    this.transition('reconnecting', reason ?? 'link lost');
    const deadline = Date.now() + this.giveUpAfterMs;
    let step = 0;
    try {
      while (!this.closed) {
        const delay = this.backoffMs[Math.min(step, this.backoffMs.length - 1)]!;
        await this.sleep(delay);
        if (this.closed) return;
        this.attempts += 1;
        step += 1;
        this.onAttempt?.(this.attempts);
        try {
          const link = await this.connectFn(this.attempts);
          if (this.closed) {
            link.close('Link closed while reconnecting');
            return;
          }
          this.attach(link);
          return;
        } catch (err) {
          this.onAttempt?.(this.attempts, err);
          if (Date.now() >= deadline) {
            this.transition('failed', err instanceof Error ? err.message : String(err));
            return;
          }
        }
      }
    } finally {
      this.loopRunning = false;
    }
  }

  private transition(next: ConnectionState, reason?: string): void {
    if (this.state === next) return;
    this.state = next;
    for (const h of this.stateHandlers) h(next, reason);
  }
}
