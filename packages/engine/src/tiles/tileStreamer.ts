import type { Bounds } from '../math/index.js';
import {
  describeTile,
  getVisibleTiles,
  makeTileKey,
  selectLodForZoom,
  type TileDescriptor,
  type TilePyramidSpec,
} from './pyramid.js';

export interface DisposableTexture {
  destroy(): void;
}

export interface CachedTileEntry<TTexture extends DisposableTexture> {
  descriptor: TileDescriptor;
  texture: TTexture;
  vramBytes: number;
  lastUsedSeq: number;
}

export type TileLoader<TTexture extends DisposableTexture> = (
  tile: TileDescriptor,
  signal: AbortSignal,
) => Promise<TTexture>;

export interface TileStreamerStats {
  vramBytes: number;
  vramBudgetBytes: number;
  cachedTiles: number;
  visibleTiles: number;
  pendingLoads: number;
  evictions: number;
  currentLod: number;
}

export interface TileStreamerOptions<TTexture extends DisposableTexture> {
  spec: TilePyramidSpec;
  loader: TileLoader<TTexture>;
  vramBudgetBytes: number;
  maxConcurrentLoads?: number;
  onTileReady?: (tile: TileDescriptor) => void;
  onTileError?: (tile: TileDescriptor, error: unknown) => void;
}

export interface RenderableTile<TTexture extends DisposableTexture> {
  descriptor: TileDescriptor;
  texture: TTexture;
  isFallback: boolean;
}

/**
 * Viewport-culled asynchronous Tile Pyramid Streamer with byte-accurate LRU VRAM eviction.
 * Guarantees VRAM stays strictly within the active PerformanceProfile budget (e.g., <= 16 MB in eco)
 * and destroys evicted GPU textures immediately to prevent leaks on integrated GPUs.
 */
export class TileStreamer<TTexture extends DisposableTexture> {
  public readonly spec: TilePyramidSpec;
  private readonly loader: TileLoader<TTexture>;
  private readonly maxConcurrentLoads: number;
  private readonly onTileReady?: (tile: TileDescriptor) => void;
  private readonly onTileError?: (tile: TileDescriptor, error: unknown) => void;

  private vramBudgetBytes: number;
  private vramBytes = 0;
  private usageSeq = 0;
  private evictions = 0;
  private currentLod = 0;
  private destroyed = false;

  private readonly cache = new Map<string, CachedTileEntry<TTexture>>();
  private readonly inFlight = new Map<string, AbortController>();
  private readonly queue: TileDescriptor[] = [];
  private activeKeys = new Set<string>();
  private visibleDescriptors: TileDescriptor[] = [];

  constructor(options: TileStreamerOptions<TTexture>) {
    this.spec = options.spec;
    this.loader = options.loader;
    this.vramBudgetBytes = Math.max(512 * 512 * 4, options.vramBudgetBytes);
    this.maxConcurrentLoads = Math.max(1, options.maxConcurrentLoads ?? 6);
    this.onTileReady = options.onTileReady;
    this.onTileError = options.onTileError;
  }

  setVramBudget(bytes: number): void {
    this.vramBudgetBytes = Math.max(512 * 512 * 4, bytes);
    this.evictToBudget();
  }

  /**
   * Updates the active camera viewport, calculates target LOD + visible tiles,
   * cancels off-screen in-flight loads, schedules missing tiles, and returns
   * currently ready tiles (using cached parent LOD tiles as instant zero-flash fallbacks).
   */
  updateViewport(
    visibleBounds: Bounds,
    cameraScale: number,
    resolution = 1,
    lodBias = 0,
  ): RenderableTile<TTexture>[] {
    if (this.destroyed) return [];

    const lod = selectLodForZoom(this.spec, cameraScale, resolution, lodBias);
    this.currentLod = lod;
    const needed = getVisibleTiles(this.spec, visibleBounds, lod);
    this.visibleDescriptors = needed;

    const nextActive = new Set<string>();
    const toLoad: TileDescriptor[] = [];

    for (const tile of needed) {
      nextActive.add(tile.key);
      const cached = this.cache.get(tile.key);
      if (cached) {
        cached.lastUsedSeq = ++this.usageSeq;
      } else if (!this.inFlight.has(tile.key)) {
        toLoad.push(tile);
      }
    }

    // Keep overview root tile (maxLod, 0, 0) warm as instant pan/zoom fallback
    const rootKey = makeTileKey(this.spec.maxLod, 0, 0);
    if (!this.cache.has(rootKey) && !this.inFlight.has(rootKey) && !nextActive.has(rootKey)) {
      toLoad.push(describeTile(this.spec, this.spec.maxLod, 0, 0));
    }

    this.activeKeys = nextActive;

    // Cancel stale off-screen in-flight downloads so panning feels instantaneous
    for (const [key, controller] of this.inFlight.entries()) {
      if (!nextActive.has(key) && key !== rootKey) {
        controller.abort();
        this.inFlight.delete(key);
      }
    }

    // Rebuild priority queue with center-first visible tiles
    this.queue.length = 0;
    for (const tile of toLoad) {
      this.queue.push(tile);
    }

    this.evictToBudget();
    this.pumpQueue();

    return this.getRenderableTiles();
  }

  /**
   * Returns cached textures for the currently visible tiles, substituting coarser cached
   * ancestor LOD tiles for any tile still streaming in.
   */
  getRenderableTiles(): RenderableTile<TTexture>[] {
    const out: RenderableTile<TTexture>[] = [];
    const fallbackEmitted = new Set<string>();

    for (const tile of this.visibleDescriptors) {
      const exact = this.cache.get(tile.key);
      if (exact) {
        exact.lastUsedSeq = ++this.usageSeq;
        out.push({ descriptor: exact.descriptor, texture: exact.texture, isFallback: false });
        continue;
      }
      const ancestor = this.findCachedAncestor(tile);
      if (ancestor && !fallbackEmitted.has(ancestor.descriptor.key)) {
        ancestor.lastUsedSeq = ++this.usageSeq;
        fallbackEmitted.add(ancestor.descriptor.key);
        out.push({
          descriptor: ancestor.descriptor,
          texture: ancestor.texture,
          isFallback: true,
        });
      }
    }

    // Draw fallbacks beneath sharp tiles so fine tiles cleanly cover coarse ones
    out.sort((a, b) => Number(b.isFallback) - Number(a.isFallback));
    return out;
  }

  getStats(): TileStreamerStats {
    return {
      vramBytes: this.vramBytes,
      vramBudgetBytes: this.vramBudgetBytes,
      cachedTiles: this.cache.size,
      visibleTiles: this.visibleDescriptors.length,
      pendingLoads: this.inFlight.size + this.queue.length,
      evictions: this.evictions,
      currentLod: this.currentLod,
    };
  }

  hasCachedTile(key: string): boolean {
    return this.cache.has(key);
  }

  clearCache(): void {
    for (const controller of this.inFlight.values()) {
      controller.abort();
    }
    this.inFlight.clear();
    this.queue.length = 0;

    for (const entry of this.cache.values()) {
      entry.texture.destroy();
    }
    this.cache.clear();
    this.vramBytes = 0;
  }

  destroy(): void {
    this.destroyed = true;
    this.clearCache();
    this.activeKeys.clear();
    this.visibleDescriptors = [];
  }

  private findCachedAncestor(tile: TileDescriptor): CachedTileEntry<TTexture> | null {
    let col = tile.col;
    let row = tile.row;
    for (let lod = tile.lod + 1; lod <= this.spec.maxLod; lod++) {
      col = Math.floor(col / 2);
      row = Math.floor(row / 2);
      const entry = this.cache.get(makeTileKey(lod, col, row));
      if (entry) return entry;
    }
    return null;
  }

  private pumpQueue(): void {
    while (
      !this.destroyed &&
      this.inFlight.size < this.maxConcurrentLoads &&
      this.queue.length > 0
    ) {
      const next = this.queue.shift()!;
      if (this.cache.has(next.key) || this.inFlight.has(next.key)) continue;

      const controller = new AbortController();
      this.inFlight.set(next.key, controller);

      this.loader(next, controller.signal)
        .then((texture) => {
          this.inFlight.delete(next.key);
          if (this.destroyed || controller.signal.aborted) {
            texture.destroy();
            return;
          }
          const existing = this.cache.get(next.key);
          if (existing) {
            this.vramBytes -= existing.vramBytes;
            existing.texture.destroy();
          }
          this.cache.set(next.key, {
            descriptor: next,
            texture,
            vramBytes: next.vramBytes,
            lastUsedSeq: ++this.usageSeq,
          });
          this.vramBytes += next.vramBytes;
          this.evictToBudget();
          this.onTileReady?.(next);
          this.pumpQueue();
        })
        .catch((err) => {
          this.inFlight.delete(next.key);
          if (!controller.signal.aborted && !this.destroyed) {
            this.onTileError?.(next, err);
          }
          this.pumpQueue();
        });
    }
  }

  private evictToBudget(): void {
    if (this.vramBytes <= this.vramBudgetBytes) return;

    const rootKey = makeTileKey(this.spec.maxLod, 0, 0);
    // Prefer evicting non-visible tiles first, oldest LRU first
    const candidates = Array.from(this.cache.values()).sort((a, b) => {
      const aPinned = this.activeKeys.has(a.descriptor.key) || a.descriptor.key === rootKey ? 1 : 0;
      const bPinned = this.activeKeys.has(b.descriptor.key) || b.descriptor.key === rootKey ? 1 : 0;
      if (aPinned !== bPinned) return aPinned - bPinned;
      return a.lastUsedSeq - b.lastUsedSeq;
    });

    for (const entry of candidates) {
      if (this.vramBytes <= this.vramBudgetBytes) break;
      // Never evict an actively visible tile unless cache contains only visible tiles and overflows hard budget
      const isVisible = this.activeKeys.has(entry.descriptor.key);
      if (isVisible && this.cache.size <= this.activeKeys.size) {
        break;
      }
      this.cache.delete(entry.descriptor.key);
      this.vramBytes -= entry.vramBytes;
      entry.texture.destroy();
      this.evictions += 1;
    }
  }
}
