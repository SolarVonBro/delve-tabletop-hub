import { Container, Graphics, Text } from 'pixi.js';
import type { DrawingDocument } from '@delve/shared';
import { parseHexColor, type Point } from '../math/index.js';
import { inDrawOrder, objectBox, pointInBox, topmost } from '../objects/index.js';

interface DrawingNode {
  container: Container;
  graphics: Graphics;
  text: Text | null;
}

/** Who looks at the drawings: a hidden one is shown to the GM and to its author. */
export interface DrawingViewer {
  isGm: boolean;
  viewerId: string;
}

const isDrawingShown = (doc: DrawingDocument, { isGm, viewerId }: DrawingViewer): boolean =>
  !doc.hidden || isGm || doc.author === viewerId;

/**
 * PixiJS v8 Drawings Renderer supporting both `drawingsUnder` (Layer 2) and `drawingsOver` (Layer 8):
 * freehand brush strokes, lines, polygons, rectangles, ellipses, styled text, and GM-hidden state.
 * Information drawings have a view of their own above the light and the fog.
 */
export class DrawingLayerRenderer {
  public readonly underView: Container;
  public readonly overView: Container;
  public readonly interfaceView: Container;
  public readonly draftOverlay: Graphics;

  private readonly nodes = new Map<string, DrawingNode>();

  constructor() {
    this.underView = new Container();
    this.underView.label = 'delve-drawings-under';
    this.underView.sortableChildren = true;

    this.overView = new Container();
    this.overView.label = 'delve-drawings-over';
    this.overView.sortableChildren = true;

    this.interfaceView = new Container();
    this.interfaceView.label = 'delve-drawings-interface';
    this.interfaceView.sortableChildren = true;

    this.draftOverlay = new Graphics();
    this.draftOverlay.label = 'delve-drawing-draft';
  }

  hitTestDrawing(
    drawings: readonly DrawingDocument[],
    worldPoint: Point,
    options: DrawingViewer,
  ): DrawingDocument | null {
    return topmost(
      drawings,
      (doc) =>
        isDrawingShown(doc, options) && pointInBox(worldPoint, objectBox('drawing', doc)!, 6),
    );
  }

  render(
    drawings: readonly DrawingDocument[],
    options: DrawingViewer & {
      activeElevation?: number | null;
      draftPoints?: readonly Point[];
      draftShape?: {
        type: 'rect' | 'ellipse';
        x: number;
        y: number;
        width: number;
        height: number;
      } | null;
      draftColor?: string;
    },
  ): void {
    const activeIds = new Set<string>();

    for (const [order, doc] of inDrawOrder(drawings).entries()) {
      if (!isDrawingShown(doc, options)) continue;
      if (
        options.activeElevation !== undefined &&
        options.activeElevation !== null &&
        Math.abs(doc.elevation - options.activeElevation) > 10
      ) {
        continue;
      }

      activeIds.add(doc.id);
      const targetParent = doc.interface
        ? this.interfaceView
        : doc.overhead
          ? this.overView
          : this.underView;
      let node = this.nodes.get(doc.id);

      if (!node) {
        const container = new Container();
        container.label = `drawing-${doc.id}`;
        const graphics = new Graphics();
        container.addChild(graphics);
        node = { container, graphics, text: null };
        this.nodes.set(doc.id, node);
        targetParent.addChild(container);
      } else if (node.container.parent !== targetParent) {
        node.container.parent?.removeChild(node.container);
        targetParent.addChild(node.container);
      }

      // Turned about the centre
      const { width, height } = doc.shape;
      node.container.pivot.set(width * 0.5, height * 0.5);
      node.container.position.set(doc.x + width * 0.5, doc.y + height * 0.5);
      node.container.angle = doc.rotation;
      node.container.zIndex = order;
      node.container.alpha = doc.hidden ? 0.45 : 1;

      this.drawShape(node.graphics, doc);

      if (doc.text.length > 0) {
        if (!node.text) {
          node.text = new Text({
            text: doc.text,
            style: {
              fontFamily: doc.fontFamily || 'Inter, system-ui, sans-serif',
              fontSize: doc.fontSize,
              fill: parseHexColor(doc.textColor, 0xe6e4e0),
              stroke: { color: 0x141416, width: 3 },
            },
          });
          node.text.anchor.set(0.5);
          node.container.addChild(node.text);
        }
        node.text.text = doc.text;
        node.text.alpha = doc.textAlpha;
        node.text.x = doc.shape.width * 0.5;
        node.text.y = doc.shape.height * 0.5;
        node.text.visible = true;
      } else if (node.text) {
        node.text.visible = false;
      }
    }

    for (const [id, node] of this.nodes.entries()) {
      if (!activeIds.has(id)) {
        node.container.parent?.removeChild(node.container);
        node.container.destroy({ children: true });
        this.nodes.delete(id);
      }
    }

    // Live sketch draft preview
    this.draftOverlay.clear();
    if (options.draftShape) {
      const color = parseHexColor(options.draftColor, 0xc9b07a);
      if (options.draftShape.type === 'rect') {
        this.draftOverlay.rect(
          options.draftShape.x,
          options.draftShape.y,
          options.draftShape.width,
          options.draftShape.height,
        );
      } else {
        this.draftOverlay.ellipse(
          options.draftShape.x + options.draftShape.width * 0.5,
          options.draftShape.y + options.draftShape.height * 0.5,
          Math.abs(options.draftShape.width * 0.5),
          Math.abs(options.draftShape.height * 0.5),
        );
      }
      this.draftOverlay.fill({ color, alpha: 0.14 });
      this.draftOverlay.stroke({ color, width: 2, alpha: 0.9 });
    }
    if (options.draftPoints && options.draftPoints.length >= 2) {
      const color = parseHexColor(options.draftColor, 0xc9b07a);
      this.draftOverlay.moveTo(options.draftPoints[0]!.x, options.draftPoints[0]!.y);
      for (let i = 1; i < options.draftPoints.length; i++) {
        this.draftOverlay.lineTo(options.draftPoints[i]!.x, options.draftPoints[i]!.y);
      }
      this.draftOverlay.stroke({ color, width: 4, alpha: 0.9 });
    }
  }

  private drawShape(g: Graphics, doc: DrawingDocument): void {
    g.clear();
    const fillColor = parseHexColor(doc.fillColor, 0xc9b07a);
    const strokeColor = parseHexColor(doc.strokeColor, 0xe6e4e0);
    const hasFill = doc.fillType !== 'none' && doc.fillAlpha > 0;
    const hasStroke = doc.strokeWidth > 0 && doc.strokeAlpha > 0;

    switch (doc.shape.type) {
      case 'rect': {
        g.rect(0, 0, doc.shape.width, doc.shape.height);
        if (hasFill) g.fill({ color: fillColor, alpha: doc.fillAlpha });
        if (hasStroke)
          g.stroke({ color: strokeColor, width: doc.strokeWidth, alpha: doc.strokeAlpha });
        break;
      }
      case 'ellipse': {
        g.ellipse(
          doc.shape.width * 0.5,
          doc.shape.height * 0.5,
          doc.shape.width * 0.5,
          doc.shape.height * 0.5,
        );
        if (hasFill) g.fill({ color: fillColor, alpha: doc.fillAlpha });
        if (hasStroke)
          g.stroke({ color: strokeColor, width: doc.strokeWidth, alpha: doc.strokeAlpha });
        break;
      }
      case 'polygon': {
        if (doc.shape.points.length >= 6) {
          g.poly(doc.shape.points, true);
          if (hasFill) g.fill({ color: fillColor, alpha: doc.fillAlpha });
          if (hasStroke)
            g.stroke({ color: strokeColor, width: doc.strokeWidth, alpha: doc.strokeAlpha });
        }
        break;
      }
      case 'freehand': {
        const pts = doc.shape.points;
        if (pts.length >= 4) {
          g.moveTo(pts[0]!, pts[1]!);
          for (let i = 2; i < pts.length; i += 2) {
            g.lineTo(pts[i]!, pts[i + 1]!);
          }
          if (hasStroke) {
            g.stroke({ color: strokeColor, width: doc.strokeWidth, alpha: doc.strokeAlpha });
          }
        }
        break;
      }
    }
  }

  destroy(): void {
    for (const node of this.nodes.values()) {
      node.container.parent?.removeChild(node.container);
      node.container.destroy({ children: true });
    }
    this.nodes.clear();
    this.underView.destroy({ children: true });
    this.overView.destroy({ children: true });
    this.interfaceView.destroy({ children: true });
    this.draftOverlay.destroy();
  }
}
