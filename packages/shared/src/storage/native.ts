/**
 * Optional capability of native storage backends (the desktop app): slices a map image into a WebP tile
 * pyramid stored as assets of the same storage, off the UI thread and outside the webview. The layout is
 * the engine's `buildTilePyramidSpec` (tile keys `${lod}/${col}/${row}`).
 */
export interface NativeTilePyramidSlicer {
  sliceTilePyramid(
    bytes: Uint8Array,
    options: { baseHash: string; tileSize: number; quality: number; profile?: string },
  ): Promise<{ width: number; height: number; tileHashes: Record<string, string> }>;
}

export function isNativeTilePyramidSlicer(value: unknown): value is NativeTilePyramidSlicer {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<NativeTilePyramidSlicer>).sliceTilePyramid === 'function'
  );
}
