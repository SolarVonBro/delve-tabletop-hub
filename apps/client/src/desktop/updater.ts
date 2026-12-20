/** Signed auto-updates from GitHub Releases (`latest.json`, see apps/desktop/src-tauri/tauri.conf.json). */
export interface DesktopUpdate {
  version: string;
  notes: string;
  install(onProgress?: (percent: number) => void): Promise<void>;
}

export async function checkDesktopUpdate(): Promise<DesktopUpdate | null> {
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check({ timeout: 15_000 });
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body ?? '',
    install: async (onProgress) => {
      let total = 0;
      let done = 0;
      await update.downloadAndInstall((ev) => {
        if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
        else if (ev.event === 'Progress') {
          done += ev.data.chunkLength;
          if (total > 0) onProgress?.(Math.min(100, Math.round((done / total) * 100)));
        }
      });
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    },
  };
}
