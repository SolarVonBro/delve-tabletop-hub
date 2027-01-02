import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import {
  NOTE_ICONS,
  type JournalEntryDocument,
  type NoteDocument,
  type TextAnchor,
} from '@delve/shared';
import { loadImageTexture } from '../assets/textureLoader.js';
import { parseHexColor, type Point } from '../math/index.js';
import { MapFonts, mapFontFamilies } from './mapFonts.js';

export interface NoteHoverPreview {
  noteId: string;
  entryId: string | null;
  pageId: string | null;
  title: string;
  excerpt: string;
  icon: string;
  position: Point;
  elevation: number;
  delveMarkerId: string | null;
}

type Journals = ReadonlyMap<string, JournalEntryDocument>;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<\/?(?:a|b|code|em|i|mark|s|small|span|strong|sub|sup|u)(?:\s[^>]*)?>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What a pin is called: its own text, else the name of its page or entry. */
export function noteTitle(note: NoteDocument, journalsById?: Journals, untitled = ''): string {
  const entry = note.entryId ? journalsById?.get(note.entryId) : undefined;
  const page = entry?.pages.find(({ id }) => id === note.pageId);
  return note.text || page?.name || entry?.name || untitled;
}

/**
 * Resolves hover preview content for a Map Note / Pin bound to a JournalEntry & JournalPage.
 */
export function buildNotePreview(
  note: NoteDocument,
  journalsById?: Journals,
  /** Title of a note without a text and a readable journal entry (`CanvasLabels.untitledNote`). */
  untitled = '',
): NoteHoverPreview {
  const entry = note.entryId ? journalsById?.get(note.entryId) : undefined;
  const page = note.pageId ? entry?.pages.find((p) => p.id === note.pageId) : entry?.pages[0];

  let excerpt = '';
  if (page && page.type === 'text') {
    const plain = stripHtmlTags(page.content);
    excerpt = plain.length > 180 ? `${plain.slice(0, 177)}…` : plain;
  }

  return {
    noteId: note.id,
    entryId: note.entryId,
    pageId: note.pageId,
    title: noteTitle(note, journalsById, untitled),
    excerpt,
    icon: note.icon,
    position: { x: note.x, y: note.y },
    elevation: note.elevation,
    delveMarkerId: note.delveMarkerId,
  };
}

const ownPicture = (icon: string): string => `canvas/notes/${icon}.svg`;
const isOwnIcon = (icon: string): boolean => (NOTE_ICONS as readonly string[]).includes(icon);

/** The picture of a pin: one of ours by its name, or a file. */
export function notePicture(icon: string): string {
  if (isOwnIcon(icon)) return ownPicture(icon);
  return /[./:]/.test(icon) ? icon : ownPicture('book');
}

/** Where the text stands: what point of it is fixed, and on which side of the picture. */
const ANCHORS: Readonly<Record<TextAnchor, { anchor: [number, number]; side: [number, number] }>> =
  {
    center: { anchor: [0.5, 0.5], side: [0, 0] },
    bottom: { anchor: [0.5, 0], side: [0, 1] },
    top: { anchor: [0.5, 1], side: [0, -1] },
    left: { anchor: [1, 0.5], side: [-1, 0] },
    right: { anchor: [0, 0.5], side: [1, 0] },
  };
/** From the edge of the picture to the text. */
const LABEL_GAP = 12;
/** From the edge of the picture to that of its plate. */
const PLATE_MARGIN = 2;
const PLATE = 0x1c1c1e;
const BRASS = 0xc9b07a;
const BRASS_BRIGHT = 0xdfc58e;

/** Dark letters need a light outline, and light ones a dark one. */
function outlineOf(color: number): number {
  const brightest = Math.max((color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff) / 255;
  return brightest > 0.6 ? 0x000000 : 0xffffff;
}

interface Pin {
  readonly root: Container;
  readonly plate: Graphics;
  readonly icon: Sprite;
  label: Text | null;
  picture: string;
  /** What the plate was drawn for. */
  plateKey: string;
  labelKey: string;
}

export interface NoteRenderOptions {
  hoveredNoteId: string | null;
  /** The names of all the pins show, not only of the one under the pointer. */
  showLabels: boolean;
  selectedIds: ReadonlySet<string>;
  titleOf: (note: NoteDocument) => string;
}

/** Draws the map pins: a picture on a plate, as large as the scene says, with its name beside it. */
export class NoteLayerRenderer {
  public readonly view = new Container({ label: 'delve-map-notes' });
  private readonly pins = new Map<string, Pin>();
  /** Fonts that have been asked for: they load when a text first needs them. */
  private readonly fonts = new MapFonts(() => {
    for (const pin of this.pins.values()) pin.labelKey = '';
    this.onLoaded();
  });

  constructor(private readonly onLoaded: () => void = () => undefined) {}

  /** The topmost of these pins at this point. */
  hitTestNote(notes: readonly NoteDocument[], { x, y }: Point): NoteDocument | null {
    const hits = inOrder(notes).filter((note) => {
      const reach = note.iconSize / 2 + PLATE_MARGIN;
      return Math.abs(x - note.x) <= reach && Math.abs(y - note.y) <= reach;
    });
    return hits.at(-1) ?? null;
  }

  /** Draws exactly these pins. */
  render(notes: readonly NoteDocument[], options: NoteRenderOptions): void {
    const shown = new Set<string>();
    for (const note of inOrder(notes)) {
      shown.add(note.id);
      const pin = this.pinOf(note);
      const hovered = note.id === options.hoveredNoteId;
      pin.root.position.set(note.x, note.y);
      pin.root.alpha = note.hidden ? 0.5 : 1;
      this.drawPlate(pin, note, hovered, options.selectedIds.has(note.id));
      pin.icon.tint = parseHexColor(note.iconTint, isOwnIcon(note.icon) ? BRASS_BRIGHT : 0xffffff);
      pin.icon.setSize(note.iconSize);
      this.drawLabel(pin, note, hovered || options.showLabels ? options.titleOf(note) : '');
      // The name of the one under the pointer lies over its neighbours
      this.view.addChild(pin.root);
    }
    const hovered = options.hoveredNoteId && this.pins.get(options.hoveredNoteId);
    if (hovered) this.view.addChild(hovered.root);
    for (const [id, pin] of this.pins) {
      if (shown.has(id)) continue;
      pin.root.destroy({ children: true });
      this.pins.delete(id);
    }
  }

  destroy(): void {
    this.pins.clear();
    this.view.destroy({ children: true });
  }

  private pinOf(note: NoteDocument): Pin {
    let pin = this.pins.get(note.id);
    if (!pin) {
      pin = {
        root: new Container(),
        plate: new Graphics(),
        icon: new Sprite({ anchor: 0.5 }),
        label: null,
        picture: '',
        plateKey: '',
        labelKey: '',
      };
      pin.root.addChild(pin.plate, pin.icon);
      this.pins.set(note.id, pin);
    }
    const picture = notePicture(note.icon);
    if (pin.picture !== picture) {
      pin.picture = picture;
      void this.loadPicture(note.id, picture);
    }
    return pin;
  }

  private async loadPicture(id: string, picture: string): Promise<void> {
    const texture: Texture | null =
      (await loadImageTexture(picture)) ?? (await loadImageTexture(ownPicture('book')));
    const pin = this.pins.get(id);
    if (!texture || pin?.picture !== picture) return;
    pin.icon.texture = texture;
    this.onLoaded();
  }

  private drawPlate(pin: Pin, note: NoteDocument, hovered: boolean, selected: boolean): void {
    const key = `${note.iconSize}|${hovered}|${selected}`;
    if (pin.plateKey === key) return;
    pin.plateKey = key;
    const side = note.iconSize + PLATE_MARGIN * 2;
    pin.plate
      .clear()
      .roundRect(-side / 2, -side / 2, side, side, 5)
      .fill({ color: PLATE, alpha: 0.72 })
      .stroke(
        hovered || selected
          ? { color: hovered ? BRASS_BRIGHT : BRASS, width: 3 }
          : { color: BRASS, width: 1, alpha: 0.45 },
      );
  }

  private drawLabel(pin: Pin, note: NoteDocument, title: string): void {
    if (!title) {
      if (pin.label) pin.label.visible = false;
      return;
    }
    const { fontFamily, fontSize, textColor, textAnchor, iconSize } = note;
    const key = JSON.stringify([title, fontFamily, fontSize, textColor]);
    if (pin.labelKey !== key) {
      pin.labelKey = key;
      pin.label?.destroy();
      const fill = parseHexColor(textColor, 0xffffff);
      void this.fonts.want(fontFamily, title);
      pin.label = new Text({
        text: title,
        resolution: 2,
        style: {
          fontFamily: mapFontFamilies(fontFamily),
          fontSize,
          fill,
          stroke: { color: outlineOf(fill), width: 4, join: 'round' },
          align: 'center',
          wordWrap: true,
          wordWrapWidth: fontSize * 16,
        },
      });
      pin.root.addChild(pin.label);
    }
    const { anchor, side } = ANCHORS[textAnchor];
    const offset = iconSize / 2 + LABEL_GAP;
    const label = pin.label!;
    label.visible = true;
    label.anchor.set(...anchor);
    label.position.set(side[0] * offset, side[1] * offset);
  }
}

const inOrder = (notes: readonly NoteDocument[]): readonly NoteDocument[] =>
  notes.some(({ sort }) => sort !== 0) ? [...notes].sort((a, b) => a.sort - b.sort) : notes;
