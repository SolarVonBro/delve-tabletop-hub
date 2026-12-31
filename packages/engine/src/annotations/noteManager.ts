import { Container, Graphics, Text } from 'pixi.js';
import type { JournalEntryDocument, NoteDocument } from '@delve/shared';
import { clamp, parseHexColor, type Point } from '../math/index.js';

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

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolves hover preview content for a Map Note / Pin bound to a JournalEntry & JournalPage.
 */
export function buildNotePreview(
  note: NoteDocument,
  journalsById?: ReadonlyMap<string, JournalEntryDocument>,
  /** Title of a note without a text and a readable journal entry (`CanvasLabels.untitledNote`). */
  untitled = '',
): NoteHoverPreview {
  const entry = note.entryId ? journalsById?.get(note.entryId) : undefined;
  const page =
    entry && note.pageId ? entry.pages.find((p) => p.id === note.pageId) : entry?.pages[0];

  const title = note.text || page?.name || entry?.name || untitled;
  let excerpt = '';
  if (page && page.type === 'text') {
    const plain = stripHtmlTags(page.content);
    excerpt = plain.length > 180 ? `${plain.slice(0, 177)}…` : plain;
  }

  return {
    noteId: note.id,
    entryId: note.entryId,
    pageId: note.pageId,
    title,
    excerpt,
    icon: note.icon,
    position: { x: note.x, y: note.y },
    elevation: note.elevation,
    delveMarkerId: note.delveMarkerId,
  };
}

/**
 * PixiJS v8 Map Pins / Notes Renderer on Layer 14 (`interface`).
 */
export class NoteLayerRenderer {
  public readonly view: Container;
  private readonly graphics: Graphics;
  private readonly labels = new Map<string, Text>();

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-map-notes';
    this.graphics = new Graphics();
    this.view.addChild(this.graphics);
  }

  hitTestNote(
    notes: readonly NoteDocument[],
    worldPoint: Point,
    options: { isGm: boolean; zoomIndependentScale: number },
  ): NoteDocument | null {
    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    for (const note of notes) {
      if (note.hidden && !options.isGm) continue;
      const r = note.iconSize * 0.55 * scale;
      if (Math.hypot(worldPoint.x - note.x, worldPoint.y - note.y) <= r) {
        return note;
      }
    }
    return null;
  }

  render(
    notes: readonly NoteDocument[],
    options: {
      isGm: boolean;
      showNotes?: boolean;
      hoveredNoteId: string | null;
      selectedIds?: ReadonlySet<string>;
      zoomIndependentScale: number;
    },
  ): void {
    this.graphics.clear();
    if (options.showNotes === false) {
      for (const label of this.labels.values()) {
        label.visible = false;
      }
      return;
    }
    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    const activeIds = new Set<string>();

    for (const note of notes) {
      if (note.hidden && !options.isGm) continue;
      activeIds.add(note.id);

      const hovered = note.id === options.hoveredNoteId || options.selectedIds?.has(note.id);
      const r = note.iconSize * 0.45 * scale;
      const tint = parseHexColor(note.iconTint, 0xc9b07a);

      // Pin drop medallion
      this.graphics.circle(note.x, note.y, r);
      this.graphics.fill({ color: 0x1c1c1e, alpha: note.hidden ? 0.5 : 0.92 });
      this.graphics.stroke({
        color: hovered ? 0xdfc58e : tint,
        width: (hovered ? 3 : 2) * scale,
        alpha: 0.95,
      });

      // Inner book/pin emblem diamond
      const inner = r * 0.42;
      this.graphics.poly(
        [
          note.x,
          note.y - inner,
          note.x + inner,
          note.y,
          note.x,
          note.y + inner,
          note.x - inner,
          note.y,
        ],
        true,
      );
      this.graphics.fill({ color: tint, alpha: 0.92 });

      // Show pin caption on hover or when global
      let label = this.labels.get(note.id);
      if (hovered && note.text) {
        if (!label) {
          label = new Text({
            text: note.text,
            style: {
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 12,
              fontWeight: '600',
              fill: parseHexColor(note.textColor, 0xe6e4e0),
              stroke: { color: 0x141416, width: 3 },
            },
          });
          label.anchor.set(0.5, 1);
          this.labels.set(note.id, label);
          this.view.addChild(label);
        }
        label.text = note.text;
        label.x = note.x;
        label.y = note.y - r - 5 * scale;
        label.scale.set(scale);
        label.visible = true;
      } else if (label) {
        label.visible = false;
      }
    }

    for (const [id, label] of this.labels.entries()) {
      if (!activeIds.has(id)) {
        this.view.removeChild(label);
        label.destroy();
        this.labels.delete(id);
      }
    }
  }

  destroy(): void {
    for (const label of this.labels.values()) {
      this.view.removeChild(label);
      label.destroy();
    }
    this.labels.clear();
    this.view.destroy({ children: true });
  }
}
