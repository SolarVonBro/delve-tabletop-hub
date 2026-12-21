import type { StorageAdapter } from '@delve/shared';
import { clamp, type Bounds } from '../math/index.js';

export const DEFAULT_TILE_SIZE = 512;
export const DEFAULT_TILING_THRESHOLD_PX = 2048;

export type TileImageFormat = 'webp' | 'png' | 'avif';

export interface TileLevelSpec {
  lod: number;
  /** World pixels per texture pixel (2^lod). */
  downsampleFactor: number;
  /** Width of the full map at this LOD in pixels. */
  pixelWidth: number;
  /** Height of the full map at this LOD in pixels. */
  pixelHeight: number;
  cols: number;
  rows: number;
  /** World-space span covered by a full interior tile at this LOD. */
  worldTileSize: number;
}

export interface TilePyramidSpec {
  width: number;
  height: number;
  tileSize: number;
  maxLod: number;
  format: TileImageFormat;
  levels: TileLevelSpec[];
  totalTiles: number;
}

export interface TileDescriptor {
  key: string;
  lod: number;
  col: number;
  row: number;
  worldX: number;
  worldY: number;
  worldWidth: number;
  worldHeight: number;
  pixelWidth: number;
  pixelHeight: number;
  /** Estimated uncompressed RGBA VRAM footprint in bytes. */
  vramBytes: number;
}

export interface TilePyramidManifest {
  spec: TilePyramidSpec;
  baseHash: string;
  /** Map from TileDescriptor.key (`${lod}/${col}/${row}`) to SHA-256 asset hash in StorageAdapter. */
  tileHashes: Record<string, string>;
}

export function makeTileKey(lod: number, col: number, row: number): string {
  return `${lod}/${col}/${row}`;
}

export function needsTilePyramid(
  width: number,
  height: number,
  thresholdPx = DEFAULT_TILING_THRESHOLD_PX,
): boolean {
  return width > thresholdPx || height > thresholdPx;
}

/**
 * Computes the complete LOD pyramid specification for a map of any dimensions.
 * LOD 0 = native resolution; LOD `maxLod` fits in a single tile (<= tileSize x tileSize).
 */
export function buildTilePyramidSpec(
  width: number,
  height: number,
  tileSize = DEFAULT_TILE_SIZE,
  format: TileImageFormat = 'webp',
): TilePyramidSpec {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const safeTile = Math.max(64, Math.round(tileSize));

  const maxDim = Math.max(safeW, safeH);
  const maxLod = maxDim <= safeTile ? 0 : Math.ceil(Math.log2(maxDim / safeTile));
  const levels: TileLevelSpec[] = [];
  let totalTiles = 0;

  for (let lod = 0; lod <= maxLod; lod++) {
    const downsampleFactor = 1 << lod;
    const pixelWidth = Math.max(1, Math.ceil(safeW / downsampleFactor));
    const pixelHeight = Math.max(1, Math.ceil(safeH / downsampleFactor));
    const cols = Math.ceil(pixelWidth / safeTile);
    const rows = Math.ceil(pixelHeight / safeTile);
    levels.push({
      lod,
      downsampleFactor,
      pixelWidth,
      pixelHeight,
      cols,
      rows,
      worldTileSize: safeTile * downsampleFactor,
    });
    totalTiles += cols * rows;
  }

  return {
    width: safeW,
    height: safeH,
    tileSize: safeTile,
    maxLod,
    format,
    levels,
    totalTiles,
  };
}

/**
 * Selects the optimal LOD level for the current camera zoom, display DPR, and preset LOD bias.
 * Guarantees crisp 1:1 texel density without wasting VRAM on zoomed-out scenes.
 */
export function selectLodForZoom(
  spec: TilePyramidSpec,
  cameraScale: number,
  resolution = 1,
  lodBias = 0,
): number {
  const effectiveScale = Math.max(0.01, cameraScale * Math.max(0.5, resolution));
  // Keep crisp native LOD 0 at normal zoom levels instead of dropping prematurely to half-res LOD 1
  const rawLod = Math.floor(-Math.log2(effectiveScale) + lodBias + 0.01);
  return clamp(rawLod, 0, spec.maxLod);
}

export function describeTile(
  spec: TilePyramidSpec,
  lod: number,
  col: number,
  row: number,
): TileDescriptor {
  const level = spec.levels[lod]!;
  const worldX = col * level.worldTileSize;
  const worldY = row * level.worldTileSize;
  const worldWidth = Math.min(level.worldTileSize, spec.width - worldX);
  const worldHeight = Math.min(level.worldTileSize, spec.height - worldY);
  const pixelWidth = Math.max(1, Math.min(spec.tileSize, level.pixelWidth - col * spec.tileSize));
  const pixelHeight = Math.max(1, Math.min(spec.tileSize, level.pixelHeight - row * spec.tileSize));
  return {
    key: makeTileKey(lod, col, row),
    lod,
    col,
    row,
    worldX,
    worldY,
    worldWidth,
    worldHeight,
    pixelWidth,
    pixelHeight,
    vramBytes: pixelWidth * pixelHeight * 4,
  };
}

/**
 * Returns ONLY the tiles intersecting the visible camera world bounds at the requested LOD,
 * prioritized closest-to-viewport-center first.
 */
export function getVisibleTiles(
  spec: TilePyramidSpec,
  visibleBounds: Bounds,
  lod: number,
): TileDescriptor[] {
  const safeLod = clamp(Math.round(lod), 0, spec.maxLod);
  const level = spec.levels[safeLod]!;

  const minX = Math.max(0, visibleBounds.minX);
  const minY = Math.max(0, visibleBounds.minY);
  const maxX = Math.min(spec.width, visibleBounds.maxX);
  const maxY = Math.min(spec.height, visibleBounds.maxY);

  if (maxX <= minX || maxY <= minY) {
    return [];
  }

  const minCol = Math.max(0, Math.floor(minX / level.worldTileSize));
  const maxCol = Math.min(level.cols - 1, Math.floor((maxX - 0.001) / level.worldTileSize));
  const minRow = Math.max(0, Math.floor(minY / level.worldTileSize));
  const maxRow = Math.min(level.rows - 1, Math.floor((maxY - 0.001) / level.worldTileSize));

  const centerX = (visibleBounds.minX + visibleBounds.maxX) * 0.5;
  const centerY = (visibleBounds.minY + visibleBounds.maxY) * 0.5;

  const tiles: TileDescriptor[] = [];
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      tiles.push(describeTile(spec, safeLod, col, row));
    }
  }

  tiles.sort((a, b) => {
    const da = Math.hypot(
      a.worldX + a.worldWidth * 0.5 - centerX,
      a.worldY + a.worldHeight * 0.5 - centerY,
    );
    const db = Math.hypot(
      b.worldX + b.worldWidth * 0.5 - centerX,
      b.worldY + b.worldHeight * 0.5 - centerY,
    );
    return da - db;
  });

  return tiles;
}

export interface SliceableImageSource {
  width: number;
  height: number;
}

export interface TileEncoder {
  encodeRegion(
    source: SliceableImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dw: number,
    dh: number,
    format: TileImageFormat,
    quality: number,
  ): Promise<Uint8Array>;
}

/**
 * Default browser / OffscreenCanvas tile encoder (WebP 512x512).
 */
export function createCanvasTileEncoder(): TileEncoder {
  return {
    async encodeRegion(source, sx, sy, sw, sh, dw, dh, format, quality): Promise<Uint8Array> {
      const mimeType = `image/${format}`;
      if (typeof OffscreenCanvas !== 'undefined') {
        const canvas = new OffscreenCanvas(dw, dh);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Failed to acquire OffscreenCanvas 2D context');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source as CanvasImageSource, sx, sy, sw, sh, 0, 0, dw, dh);
        const blob = await canvas.convertToBlob({ type: mimeType, quality });
        return new Uint8Array(await blob.arrayBuffer());
      }
      if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = dw;
        canvas.height = dh;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Failed to acquire Canvas 2D context');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source as CanvasImageSource, sx, sy, sw, sh, 0, 0, dw, dh);
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Canvas toBlob failed'))),
            mimeType,
            quality,
          );
        });
        return new Uint8Array(await blob.arrayBuffer());
      }
      throw new Error('No Canvas/OffscreenCanvas encoder available in this environment');
    },
  };
}

export interface SliceImageOptions {
  baseHash: string;
  tileSize?: number;
  format?: TileImageFormat;
  quality?: number;
  encoder?: TileEncoder;
  onProgress?: (completed: number, total: number) => void;
}

/**
 * Slices an image > 2048px into a multi-LOD 512x512 WebP tile pyramid and persists
 * every tile content-addressed by SHA-256 into StorageAdapter (OPFS / IndexedDB).
 */
export async function sliceImageToTilePyramid(
  source: SliceableImageSource,
  storage: StorageAdapter,
  options: SliceImageOptions,
): Promise<TilePyramidManifest> {
  const format = options.format ?? 'webp';
  const quality = options.quality ?? 0.94;
  const spec = buildTilePyramidSpec(
    source.width,
    source.height,
    options.tileSize ?? DEFAULT_TILE_SIZE,
    format,
  );
  const encoder = options.encoder ?? createCanvasTileEncoder();
  const tileHashes: Record<string, string> = {};

  let completed = 0;
  for (const level of spec.levels) {
    for (let row = 0; row < level.rows; row++) {
      for (let col = 0; col < level.cols; col++) {
        const desc = describeTile(spec, level.lod, col, row);
        const bytes = await encoder.encodeRegion(
          source,
          desc.worldX,
          desc.worldY,
          desc.worldWidth,
          desc.worldHeight,
          desc.pixelWidth,
          desc.pixelHeight,
          format,
          quality,
        );
        const meta = await storage.putAsset(bytes, {
          mimeType: `image/${format}`,
          filename: `${options.baseHash}_lod${level.lod}_${col}_${row}.${format}`,
        });
        tileHashes[desc.key] = meta.hash;
        completed += 1;
        options.onProgress?.(completed, spec.totalTiles);
      }
    }
  }

  return {
    spec,
    baseHash: options.baseHash,
    tileHashes,
  };
}
