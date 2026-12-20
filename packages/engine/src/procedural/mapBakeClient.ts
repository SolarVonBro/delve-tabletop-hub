import { paintMap, type MapPlan } from './mapPainter.js';
import type { MapBakeRequest, MapBakeResponse } from './mapBake.worker.js';

export interface BakedMapImage {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
}

export interface BakeMapOptions {
  quality?: number;
  /** Bake on the calling thread (tests / no Worker). */
  forceInline?: boolean;
  workerFactory?: () => Worker;
}

/**
 * Bakes a procedural map plan into an image. Painting (~2 million pixels for a starter scene) and
 * WebP encoding run in a Web Worker. Returns `null` where no canvas encoder exists (Node tests).
 */
export async function bakeProceduralMap(
  plan: MapPlan,
  options: BakeMapOptions = {},
): Promise<BakedMapImage | null> {
  const quality = options.quality ?? 0.86;
  const canSpawn =
    !options.forceInline && typeof Worker !== 'undefined' && typeof window !== 'undefined';
  if (!canSpawn) {
    if (typeof OffscreenCanvas === 'undefined' || typeof ImageData === 'undefined') return null;
    const canvas = new OffscreenCanvas(plan.width, plan.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.putImageData(new ImageData(paintMap(plan), plan.width, plan.height), 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: blob.type || 'image/webp',
      width: plan.width,
      height: plan.height,
    };
  }
  const worker = options.workerFactory
    ? options.workerFactory()
    : new Worker(new URL('./mapBake.worker.js', import.meta.url), { type: 'module' });
  try {
    const req: MapBakeRequest = { id: 1, plan, quality };
    const res = await new Promise<MapBakeResponse>((resolve, reject) => {
      worker.onmessage = (ev: MessageEvent<MapBakeResponse>) => resolve(ev.data);
      worker.onerror = (ev) => reject(new Error(`Map bake worker error: ${ev.message}`));
      worker.postMessage(req);
    });
    if (res.type === 'error') throw new Error(res.message);
    return {
      bytes: new Uint8Array(res.bytes),
      mimeType: res.mimeType,
      width: plan.width,
      height: plan.height,
    };
  } finally {
    worker.terminate();
  }
}
