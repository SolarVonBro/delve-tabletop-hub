import {
  buildTilePyramidSpec,
  createCanvasTileEncoder,
  describeTile,
  type TileImageFormat,
} from './pyramid.js';

/**
 * Off-main-thread tile slicing: decodes an image and encodes every 512×512 tile of every LOD level.
 * Tile bytes are transferred back to the UI thread, which only stores them (content-addressed).
 */
export interface TileSliceRequest {
  id: number;
  bytes: ArrayBuffer;
  mimeType: string;
  tileSize: number;
  format: TileImageFormat;
  quality: number;
}

export type TileSliceResponse =
  | {
      id: number;
      type: 'ok';
      width: number;
      height: number;
      tiles: Array<{ key: string; bytes: ArrayBuffer }>;
    }
  | { id: number; type: 'error'; message: string };

const encoder = createCanvasTileEncoder();

async function slice(req: TileSliceRequest): Promise<TileSliceResponse> {
  const bitmap = await createImageBitmap(new Blob([req.bytes], { type: req.mimeType }));
  try {
    const spec = buildTilePyramidSpec(bitmap.width, bitmap.height, req.tileSize, req.format);
    const tiles: Array<{ key: string; bytes: ArrayBuffer }> = [];
    for (const level of spec.levels) {
      for (let row = 0; row < level.rows; row++) {
        for (let col = 0; col < level.cols; col++) {
          const d = describeTile(spec, level.lod, col, row);
          const out = await encoder.encodeRegion(
            bitmap,
            d.worldX,
            d.worldY,
            d.worldWidth,
            d.worldHeight,
            d.pixelWidth,
            d.pixelHeight,
            req.format,
            req.quality,
          );
          tiles.push({
            key: d.key,
            bytes: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer,
          });
        }
      }
    }
    return { id: req.id, type: 'ok', width: bitmap.width, height: bitmap.height, tiles };
  } finally {
    bitmap.close();
  }
}

self.onmessage = (ev: MessageEvent<TileSliceRequest>) => {
  void slice(ev.data)
    .then((res) => {
      const transfer = res.type === 'ok' ? res.tiles.map((t) => t.bytes) : [];
      (self as unknown as Worker).postMessage(res, transfer);
    })
    .catch((err: unknown) => {
      (self as unknown as Worker).postMessage({
        id: ev.data.id,
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    });
};
