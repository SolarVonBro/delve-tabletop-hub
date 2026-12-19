export type EventHandler<TPayload = unknown> = (payload: TPayload) => void | Promise<void>;
export type WildcardEventHandler<TMap extends Record<string, unknown>> = <
  K extends keyof TMap & string,
>(
  event: K,
  payload: TMap[K],
) => void | Promise<void>;

export type Unsubscribe = () => void;

export interface EventBusOptions {
  onError?: (error: unknown, eventName: string) => void;
}

/**
 * Lightweight, strongly-typed local EventBus with error isolation,
 * one-shot subscriptions, and wildcard listeners.
 */
export class EventBus<TMap extends Record<string, unknown> = Record<string, unknown>> {
  private readonly listeners = new Map<string, Set<EventHandler<unknown>>>();
  private readonly wildcardListeners = new Set<WildcardEventHandler<TMap>>();
  private readonly onError?: (error: unknown, eventName: string) => void;

  constructor(options: EventBusOptions = {}) {
    this.onError = options.onError;
  }

  on<K extends keyof TMap & string>(event: K, handler: EventHandler<TMap[K]>): Unsubscribe {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    const wrapped = handler as EventHandler<unknown>;
    set.add(wrapped);
    return () => {
      this.off(event, handler);
    };
  }

  once<K extends keyof TMap & string>(event: K, handler: EventHandler<TMap[K]>): Unsubscribe {
    const wrapped: EventHandler<TMap[K]> = (payload) => {
      unsubscribe();
      return handler(payload);
    };
    const unsubscribe = this.on(event, wrapped);
    return unsubscribe;
  }

  off<K extends keyof TMap & string>(event: K, handler: EventHandler<TMap[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler as EventHandler<unknown>);
    if (set.size === 0) {
      this.listeners.delete(event);
    }
  }

  onAny(handler: WildcardEventHandler<TMap>): Unsubscribe {
    this.wildcardListeners.add(handler);
    return () => {
      this.wildcardListeners.delete(handler);
    };
  }

  emit<K extends keyof TMap & string>(event: K, payload: TMap[K]): void {
    const handlers = this.listeners.get(event);
    if (handlers) {
      for (const handler of Array.from(handlers)) {
        try {
          const result = handler(payload);
          if (result && typeof (result as Promise<void>).catch === 'function') {
            (result as Promise<void>).catch((err) => this.handleError(err, event));
          }
        } catch (err) {
          this.handleError(err, event);
        }
      }
    }

    for (const wildcard of Array.from(this.wildcardListeners)) {
      try {
        const result = wildcard(event, payload);
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch((err) => this.handleError(err, event));
        }
      } catch (err) {
        this.handleError(err, event);
      }
    }
  }

  async emitAsync<K extends keyof TMap & string>(event: K, payload: TMap[K]): Promise<void> {
    const handlers = this.listeners.get(event);
    if (handlers) {
      for (const handler of Array.from(handlers)) {
        try {
          await handler(payload);
        } catch (err) {
          this.handleError(err, event);
        }
      }
    }

    for (const wildcard of Array.from(this.wildcardListeners)) {
      try {
        await wildcard(event, payload);
      } catch (err) {
        this.handleError(err, event);
      }
    }
  }

  listenerCount<K extends keyof TMap & string>(event?: K): number {
    if (event !== undefined) {
      return this.listeners.get(event)?.size ?? 0;
    }
    let total = this.wildcardListeners.size;
    for (const set of this.listeners.values()) {
      total += set.size;
    }
    return total;
  }

  clear<K extends keyof TMap & string>(event?: K): void {
    if (event !== undefined) {
      this.listeners.delete(event);
      return;
    }
    this.listeners.clear();
    this.wildcardListeners.clear();
  }

  private handleError(error: unknown, eventName: string): void {
    if (this.onError) {
      this.onError(error, eventName);
    }
  }
}
