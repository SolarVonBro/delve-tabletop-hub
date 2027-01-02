import { Container } from 'pixi.js';

/**
 * Strict 12-layer VTT Canvas z-order (from bottom to top).
 * Each layer is isolated as an independent PixiJS v8 RenderGroup for minimal GPU rebuilds.
 */
export const CANVAS_LAYER_ORDER = [
  'background',
  // Tiles and drawings that cover no token
  'ground',
  'grid',
  'auras',
  // The tokens and, between them by elevation, the other tiles and drawings
  'tokens',
  'walls',
  'lighting',
  'fog',
  'weather',
  'vfx',
  // Above the fog, as in Foundry: an area for all is seen by all
  'regions',
  'interface',
] as const;

export type CanvasLayerName = (typeof CANVAS_LAYER_ORDER)[number];

export interface LayerDescriptor {
  name: CanvasLayerName;
  zIndex: number;
  gmOnly: boolean;
  isRenderGroup: boolean;
}

export const CANVAS_LAYER_DESCRIPTORS: ReadonlyArray<LayerDescriptor> = CANVAS_LAYER_ORDER.map(
  (name, index) => ({
    name,
    zIndex: index * 10,
    gmOnly: name === 'walls',
    isRenderGroup: true,
  }),
);

/**
 * Manages the canonical 12 PixiJS v8 RenderGroup containers in strict z-order.
 */
export class LayerStack {
  public readonly worldRoot: Container;
  private readonly layers = new Map<CanvasLayerName, Container>();

  constructor() {
    this.worldRoot = new Container();
    this.worldRoot.label = 'delve-world-root';
    this.worldRoot.sortableChildren = true;

    for (const desc of CANVAS_LAYER_DESCRIPTORS) {
      const container = new Container();
      container.label = `layer-${desc.name}`;
      container.zIndex = desc.zIndex;
      container.isRenderGroup = desc.isRenderGroup;
      container.sortableChildren = true;
      this.layers.set(desc.name, container);
      this.worldRoot.addChild(container);
    }
  }

  getLayer(name: CanvasLayerName): Container {
    const layer = this.layers.get(name);
    if (!layer) {
      throw new Error(`Unknown canvas layer "${name}"`);
    }
    return layer;
  }

  getOrderedLayers(): Array<{ name: CanvasLayerName; container: Container; zIndex: number }> {
    return CANVAS_LAYER_DESCRIPTORS.map((d) => ({
      name: d.name,
      container: this.getLayer(d.name),
      zIndex: d.zIndex,
    }));
  }

  setLayerVisibility(name: CanvasLayerName, visible: boolean): void {
    this.getLayer(name).visible = visible;
  }

  applyViewerRole(isGm: boolean): void {
    for (const desc of CANVAS_LAYER_DESCRIPTORS) {
      if (desc.gmOnly) {
        this.getLayer(desc.name).visible = isGm;
      }
    }
  }

  destroy(): void {
    this.worldRoot.destroy({ children: true });
    this.layers.clear();
  }
}
