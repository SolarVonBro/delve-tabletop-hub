import { toBytes, type DesktopIpc } from './ipc.js';

export interface OpenedFile {
  path: string;
  name: string;
  kind: 'uvtt' | 'delveworld';
  bytes: Uint8Array;
}

/**
 * Files the OS opened with Delve (double click on `.dd2vtt` / `.uvtt` / `.delveworld`, or a second launch).
 * The shell queues them until the UI asks, so files passed at startup are not lost.
 */
export async function watchOpenedFiles(
  ipc: DesktopIpc,
  handler: (file: OpenedFile) => void,
  onError: (message: string) => void = () => undefined,
): Promise<() => void> {
  const drain = async () => {
    const paths = await ipc.invoke<string[]>('take_open_files');
    for (const path of paths) {
      try {
        const bytes = toBytes(await ipc.invoke<ArrayBuffer>('read_open_file', { path }));
        const name = path.split(/[\\/]/).pop() ?? path;
        const kind = name.toLowerCase().endsWith('.delveworld') ? 'delveworld' : 'uvtt';
        handler({ path, name, kind, bytes });
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err));
      }
    }
  };
  const unlisten = await ipc.listen<string[]>('delve://open-files', () => void drain());
  await drain();
  return unlisten;
}
