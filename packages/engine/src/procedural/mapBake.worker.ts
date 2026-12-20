import { paintMap, type MapPlan } from './mapPainter.js';

/**
 * Off-main-thread map baking: paints a procedural plan and encodes it to WebP.
 * The UI thread only stores the returned bytes as a world asset.
 */
export interface MapBakeRequest {
  id: number;
  plan: MapPlan;
  quality: number;
}

export type MapBakeResponse =
  | { id: number; type: 'ok'; bytes: ArrayBuffer; mimeType: string }
  | { id: number; type: 'error'; message: string };

const scope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<MapBakeRequest>) => void) | null;
  postMessage(message: MapBakeResponse, transfer?: Transferable[]): void;
};

scope.onmessage = (ev) => {
  const req = ev.data;
  encodeMap(req.plan, req.quality).then(
    ({ bytes, mimeType }) =>
      scope.postMessage({ id: req.id, type: 'ok', bytes, mimeType }, [bytes]),
    (err: unknown) =>
      scope.postMessage({
        id: req.id,
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      }),
  );
};

export async function encodeMap(
  plan: MapPlan,
  quality: number,
): Promise<{ bytes: ArrayBuffer; mimeType: string }> {
  const pixels = paintMap(plan);
  const canvas = new OffscreenCanvas(plan.width, plan.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for map baking');
  ctx.putImageData(new ImageData(pixels, plan.width, plan.height), 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  return { bytes: await blob.arrayBuffer(), mimeType: blob.type || 'image/webp' };
}
