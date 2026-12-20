/**
 * Thin seam over the Tauri IPC so the desktop modules stay testable in Node (a fake `DesktopIpc`) and the
 * browser bundle never loads `@tauri-apps/api` (it is imported lazily, only inside the desktop shell).
 */
export type IpcArgs = Record<string, unknown> | Uint8Array | ArrayBuffer;

export interface DesktopIpc {
  invoke<T>(
    cmd: string,
    args?: IpcArgs,
    options?: { headers?: Record<string, string> },
  ): Promise<T>;
  /** A Tauri `Channel` to pass as a command argument; raw byte messages arrive as `ArrayBuffer`. */
  channel<T>(onMessage: (message: T) => void): Promise<unknown>;
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>;
}

export function isDesktopShell(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function createTauriIpc(): Promise<DesktopIpc> {
  const [core, events] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);
  return {
    invoke: (cmd, args, options) =>
      core.invoke(cmd, args, options?.headers ? { headers: options.headers } : undefined),
    channel: async <T>(onMessage: (message: T) => void) => {
      const ch = new core.Channel<T>();
      ch.onmessage = onMessage;
      return ch;
    },
    listen: async <T>(event: string, handler: (payload: T) => void) =>
      events.listen<T>(event, (e) => handler(e.payload)),
  };
}

export function toBytes(data: ArrayBuffer | Uint8Array | number[]): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return Uint8Array.from(data);
}
