import { Container, Graphics, ImageSource, Text, Texture, type TextStyleOptions } from 'pixi.js';
import type { DrawingDocument, SceneLevel } from '@delve/shared';
import { releaseTexture } from '../assets/releaseTexture.js';
import { loadImageTexture } from '../assets/textureLoader.js';
import type { StackPlace } from '../levels/index.js';
import { parseHexColor, type Point } from '../math/index.js';
import { inDrawOrder, objectBox, pointInBox, topmost } from '../objects/index.js';
import { isClosedLine, smoothLine } from './drawingPath.js';
import { MapFonts, mapFontFamilies } from './mapFonts.js';

interface DrawingNode {
  container: Container;
  graphics: Graphics;
  text: Text | null;
  /** What the node shows; documents are replaced and never changed in place. */
  drawn: DrawingDocument | null;
}

/** Who looks at the drawings: a hidden one is shown to the GM and to its author. */
export interface DrawingViewer {
  isGm: boolean;
  viewerId: string;
}

export interface DrawingRenderOptions extends DrawingViewer {
  /** Where each drawing stands among the tokens, by `drawing:<id>`. */
  places: ReadonlyMap<string, StackPlace>;
  activeLevel: SceneLevel | null;
  /** The drawing in the works, in its true look. */
  draft: DrawingDocument | null;
  /** Its text is being written: a field over the map shows it. */
  writtenId: string | null;
}

export const isDrawingShown = (
  doc: DrawingDocument,
  { isGm, viewerId }: DrawingViewer,
  level: SceneLevel | null = null,
): boolean =>
  (!doc.hidden || isGm || doc.author === viewerId) && (!level || doc.elevation < level.top);

/** The look of the text of a drawing; the field in which it is written looks the same. */
export function drawingTextStyle(doc: DrawingDocument): {
  fontFamily: string[];
  fontSize: number;
  fill: number;
  outline: number;
  outlineWidth: number;
  wrapWidth: number;
} {
  const fill = parseHexColor(doc.textColor, 0xe6e4e0);
  const brightest = Math.max(fill >> 16, (fill >> 8) & 0xff, fill & 0xff);
  return {
    fontFamily: mapFontFamilies(doc.fontFamily),
    fontSize: doc.fontSize,
    fill,
    outline: brightest > 153 ? 0x000000 : 0xffffff,
    outlineWidth: Math.max(Math.round(doc.fontSize / 32), 2),
    // The text may stick out of its box a little before it goes on in a new line
    wrapWidth: doc.shape.width * 1.5,
  };
}

function pixiTextStyle(doc: DrawingDocument): TextStyleOptions {
  const look = drawingTextStyle(doc);
  return {
    fontFamily: look.fontFamily,
    fontSize: look.fontSize,
    fill: look.fill,
    align: 'center',
    wordWrap: true,
    wordWrapWidth: look.wrapWidth,
    padding: look.outlineWidth * 4,
    stroke: { color: look.outline, width: look.outlineWidth, join: 'round' },
    dropShadow: {
      color: 0x000000,
      alpha: 1,
      angle: Math.PI / 4,
      blur: Math.max(Math.round(look.fontSize / 16), 2),
      distance: Math.max(Math.round(look.fontSize / 16), 2),
    },
  };
}

/**
 * Draws the drawings: rectangles, ellipses, polygons, freehand lines and their text. They stand in one stack
 * with the tiles and the tokens; information drawings have a view of their own above the light and the fog.
 */
export class DrawingLayerRenderer {
  readonly interfaceView = new Container({
    label: 'delve-drawings-interface',
    sortableChildren: true,
  });
  readonly draftView = new Container({ label: 'delve-drawing-draft' });

  private readonly nodes = new Map<string, DrawingNode>();
  private draft: DrawingNode | null = null;
  /** Pictures of the patterns; `null` while one is on its way or cannot be had. */
  private readonly patterns = new Map<string, Texture | null>();
  private readonly fonts = new MapFonts(() => this.redraw(({ text }) => text !== ''));

  constructor(
    private readonly ground: Container,
    private readonly amongTokens: Container,
    private readonly onLoaded: () => void = () => {},
  ) {}

  hitTestDrawing(
    drawings: readonly DrawingDocument[],
    worldPoint: Point,
    viewer: DrawingViewer,
  ): DrawingDocument | null {
    return topmost(
      drawings,
      (doc) => isDrawingShown(doc, viewer) && pointInBox(worldPoint, objectBox('drawing', doc)!, 6),
    );
  }

  render(drawings: readonly DrawingDocument[], options: DrawingRenderOptions): void {
    const shown = new Set<string>();
    for (const [order, doc] of inDrawOrder(drawings).entries()) {
      if (!isDrawingShown(doc, options, options.activeLevel)) continue;
      shown.add(doc.id);
      let node = this.nodes.get(doc.id);
      if (!node) {
        node = this.createNode(doc.id);
        this.nodes.set(doc.id, node);
      }
      const place = options.places.get(`drawing:${doc.id}`);
      const parent = doc.interface
        ? this.interfaceView
        : place?.raised
          ? this.amongTokens
          : this.ground;
      if (node.container.parent !== parent) parent.addChild(node.container);
      node.container.zIndex = doc.interface ? order : (place?.zIndex ?? 0);
      node.container.alpha = doc.hidden ? 0.45 : 1;
      this.pose(node, doc);
      if (node.text) node.text.visible = doc.id !== options.writtenId;
    }
    for (const [id, node] of this.nodes) {
      if (shown.has(id)) continue;
      node.container.destroy({ children: true });
      this.nodes.delete(id);
    }

    this.draftView.visible = options.draft !== null;
    if (!options.draft) return;
    if (!this.draft) {
      this.draft = this.createNode('draft');
      this.draftView.addChild(this.draft.container);
    }
    this.pose(this.draft, options.draft);
  }

  private createNode(id: string): DrawingNode {
    const container = new Container({ label: `drawing-${id}` });
    const graphics = new Graphics();
    container.addChild(graphics);
    return { container, graphics, text: null, drawn: null };
  }

  private pose(node: DrawingNode, doc: DrawingDocument): void {
    // Turned about the centre
    const { width, height } = doc.shape;
    node.container.pivot.set(width / 2, height / 2);
    node.container.position.set(doc.x + width / 2, doc.y + height / 2);
    node.container.angle = doc.rotation;
    if (node.drawn === doc) return;
    node.drawn = doc;
    this.drawShape(node.graphics, doc);

    if (doc.text === '') {
      node.text?.destroy();
      node.text = null;
      return;
    }
    if (!node.text) {
      node.text = new Text({ anchor: 0.5, resolution: 2 });
      node.container.addChild(node.text);
    }
    void this.fonts.want(doc.fontFamily, doc.text);
    node.text.style = pixiTextStyle(doc);
    node.text.text = doc.text;
    node.text.alpha = doc.textAlpha;
    node.text.position.set(width / 2, height / 2);
  }

  private drawShape(g: Graphics, doc: DrawingDocument): void {
    g.clear();
    const { type, width, height, points } = doc.shape;
    const isLine = type === 'polygon' || type === 'freehand';
    const closed = !isLine || isClosedLine(doc);
    // The line of a box lies within it
    const inset = isLine ? 0 : doc.strokeWidth / 2;
    const [across, down] = [Math.max(0, width - inset * 2), Math.max(0, height - inset * 2)];
    if (type === 'rect') g.rect(inset, inset, across, down);
    else if (type === 'ellipse') g.ellipse(width / 2, height / 2, across / 2, down / 2);
    else {
      const line = smoothLine(points, doc.bezierFactor, closed);
      if (!line) return;
      g.moveTo(line.start.x, line.start.y);
      for (const { to, via } of line.pieces) {
        const [first, second] = via;
        if (first && second) g.bezierCurveTo(first.x, first.y, second.x, second.y, to.x, to.y);
        else if (first) g.quadraticCurveTo(first.x, first.y, to.x, to.y);
        else g.lineTo(to.x, to.y);
      }
      if (closed) g.closePath();
    }

    if (doc.fillType !== 'none' && doc.fillAlpha > 0) {
      const pattern = doc.fillType === 'pattern' ? this.pattern(doc.texture) : null;
      g.fill({
        color: parseHexColor(doc.fillColor, 0xc9b07a),
        alpha: doc.fillAlpha,
        ...(pattern ? { texture: pattern, textureSpace: 'global' as const } : {}),
      });
    }
    if (doc.strokeWidth > 0 && doc.strokeAlpha > 0) {
      g.stroke({
        color: parseHexColor(doc.strokeColor, 0xe6e4e0),
        width: doc.strokeWidth,
        alpha: doc.strokeAlpha,
        cap: 'round',
        join: type === 'rect' ? 'miter' : 'round',
      });
    }
  }

  /** The picture that fills an area over and over. */
  private pattern(src: string | null): Texture | null {
    if (!src) return null;
    const known = this.patterns.get(src);
    if (known !== undefined) return known;
    this.patterns.set(src, null);
    void loadImageTexture(src).then((texture) => {
      if (!texture || this.interfaceView.destroyed) return;
      // Other users of the picture do not repeat it
      const source = new ImageSource({
        resource: texture.source.resource as ImageSource['resource'],
        addressMode: 'repeat',
      });
      this.patterns.set(src, new Texture({ source }));
      this.redraw((doc) => doc.texture === src);
    });
    return null;
  }

  /** What these drawings need has loaded. */
  private redraw(which: (doc: DrawingDocument) => boolean): void {
    for (const node of [...this.nodes.values(), this.draft]) {
      if (node?.drawn && which(node.drawn)) node.drawn = null;
    }
    this.onLoaded();
  }

  destroy(): void {
    for (const { container } of this.nodes.values()) container.destroy({ children: true });
    this.nodes.clear();
    this.interfaceView.destroy({ children: true });
    this.draftView.destroy({ children: true });
    for (const texture of this.patterns.values()) if (texture) releaseTexture(texture);
    this.patterns.clear();
  }
}
