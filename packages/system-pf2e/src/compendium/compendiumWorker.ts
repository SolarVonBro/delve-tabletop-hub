import {
  SegmentedCompendiumRuntime,
  handleCompendiumRequest,
  type CompendiumWorkerRequest,
  type CompendiumWorkerResponse,
} from './segmented.js';

/**
 * Compendium Web Worker: downloads and parses the index (≈30 000 rows) and the segments, and runs
 * every search, so the UI thread never parses multi-megabyte JSON.
 */
const scope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<CompendiumWorkerRequest>) => void) | null;
  postMessage(message: CompendiumWorkerResponse): void;
};

const runtime = new SegmentedCompendiumRuntime((input, init) => fetch(input, init));

scope.onmessage = (ev) => {
  const req = ev.data;
  handleCompendiumRequest(runtime, req).then(
    (result) => scope.postMessage({ id: req.id, ok: true, result }),
    (err: unknown) =>
      scope.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
  );
};
