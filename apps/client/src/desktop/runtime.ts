import { DesktopLanServer } from './lanServer.js';
import { DesktopStorageAdapter } from './desktopStorage.js';
import { createTauriIpc, isDesktopShell, type DesktopIpc } from './ipc.js';

export interface DesktopAppInfo {
  version: string;
  platform: string;
  selftest: boolean;
  dataDir: string;
  cpuThreads: number;
}

export interface DesktopRuntime {
  ipc: DesktopIpc;
  info: DesktopAppInfo;
  /** Persistent SQLite storage of the local world (the browser keeps it in memory). */
  storage: DesktopStorageAdapter;
  lan: DesktopLanServer;
}

/**
 * Hosted browser client (GitHub Pages) that invites from the desktop app point to: players join by link
 * without installing anything. Override at build time with `VITE_DELVE_PUBLIC_URL`.
 */
export const PUBLIC_WEB_CLIENT_URL: string =
  (import.meta.env.VITE_DELVE_PUBLIC_URL as string | undefined) ||
  'https://solarvonbro.github.io/delve-tabletop-hub/';

let current: DesktopRuntime | null = null;

/** Resolves the native shell before the UI mounts; `null` in browsers (nothing is loaded there). */
export async function initDesktopRuntime(): Promise<DesktopRuntime | null> {
  if (!isDesktopShell()) return null;
  const ipc = await createTauriIpc();
  const info = await ipc.invoke<DesktopAppInfo>('app_info');
  const storage = new DesktopStorageAdapter(ipc);
  await storage.open();
  current = { ipc, info, storage, lan: new DesktopLanServer(ipc) };
  return current;
}

export function desktopRuntime(): DesktopRuntime | null {
  return current;
}
