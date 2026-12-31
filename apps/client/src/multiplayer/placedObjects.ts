import type { ClientCommandAction } from '@delve/networking';
import type { DrawingDocument, NoteDocument, RegionDocument, SceneDocument } from '@delve/shared';

/** Lists of a scene that players, too, may add to: each of them owns what they have put there. */
export const PLACED_FIELDS = ['regions', 'drawings', 'notes'] as const;
export type PlacedField = (typeof PLACED_FIELDS)[number];

export interface PlacedCanvas {
  getRegions(): readonly RegionDocument[];
  setRegions(docs: readonly RegionDocument[]): void;
  getDrawings(): readonly DrawingDocument[];
  setDrawings(docs: readonly DrawingDocument[]): void;
  getNotes(): readonly NoteDocument[];
  setNotes(docs: readonly NoteDocument[]): void;
}

type PlacedDoc = Readonly<Record<string, unknown>> & { readonly id: string };

const readPlaced = (canvas: PlacedCanvas, field: PlacedField): PlacedDoc[] => {
  const docs =
    field === 'regions'
      ? canvas.getRegions()
      : field === 'drawings'
        ? canvas.getDrawings()
        : canvas.getNotes();
  return docs as unknown as PlacedDoc[];
};

export function writePlaced(
  canvas: PlacedCanvas,
  field: PlacedField,
  docs: readonly { readonly id: string }[],
): void {
  if (field === 'regions') canvas.setRegions(docs as readonly RegionDocument[]);
  else if (field === 'drawings') canvas.setDrawings(docs as readonly DrawingDocument[]);
  else canvas.setNotes(docs as readonly NoteDocument[]);
}

/** Equal content, whatever the order of the keys: the host puts documents into the order of their schema. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => key in right && sameValue(left[key], right[key]))
  );
}

function changedFields(stored: PlacedDoc, current: PlacedDoc): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(current)) {
    if (!sameValue(stored[key], value)) patch[key] = value;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * A player's side of the regions, drawings and pins of the scene: what they place, change or remove on
 * their canvas goes to the host, and what the host has comes back. An object that is on its way stays on
 * the canvas as the person left it; one the host refuses goes back to what the host has.
 */
export class PlacedObjects {
  /** Versions the host has not answered for yet (`null`: removed), by the id of the object. */
  private readonly sent = new Map<string, PlacedDoc | null>();

  constructor(
    private readonly options: {
      canvas: PlacedCanvas;
      getScene: () => Readonly<SceneDocument> | null;
      send: (action: ClientCommandAction) => Promise<void>;
      onShown?: () => void;
    },
  ) {}

  /** Shows what the host has, except for what this person has changed a moment ago. */
  show(field: PlacedField): void {
    const { canvas, getScene, onShown } = this.options;
    const stored = (getScene()?.[field] ?? []) as unknown as PlacedDoc[];
    const here = new Map(readPlaced(canvas, field).map((doc) => [doc.id, doc]));
    const shown: PlacedDoc[] = [];
    for (const doc of stored) {
      const own = this.sent.has(doc.id) ? here.get(doc.id) : doc;
      if (own) shown.push(own);
    }
    for (const id of this.sent.keys()) {
      const own = here.get(id);
      if (own && !stored.some((doc) => doc.id === id)) shown.push(own);
    }
    writePlaced(canvas, field, shown);
    onShown?.();
  }

  /** Sends what is different on the canvas; an object already on its way goes again after the answer. */
  send(): void {
    const { canvas, getScene } = this.options;
    const scene = getScene();
    if (!scene) return;
    for (const field of PLACED_FIELDS) {
      const target = { collection: 'Scene', parentId: scene.id, field } as const;
      const stored = new Map(
        (scene[field] as unknown as PlacedDoc[]).map((doc) => [doc.id, doc] as const),
      );
      const here = new Set<string>();
      for (const doc of readPlaced(canvas, field)) {
        here.add(doc.id);
        if (this.sent.has(doc.id)) continue;
        const old = stored.get(doc.id);
        const patch = old ? changedFields(old, doc) : null;
        if (!old) {
          this.command(field, doc.id, doc, {
            ...target,
            type: 'embedded.create',
            data: { ...doc },
          });
        } else if (patch) {
          this.command(field, doc.id, doc, {
            ...target,
            type: 'embedded.update',
            id: doc.id,
            patch,
          });
        }
      }
      for (const id of stored.keys()) {
        if (here.has(id) || this.sent.has(id)) continue;
        this.command(field, id, null, { ...target, type: 'embedded.delete', id });
      }
    }
  }

  /** Another scene is on the canvas: answers about the old one change nothing on it. */
  forget(): void {
    this.sent.clear();
  }

  private command(
    field: PlacedField,
    id: string,
    doc: PlacedDoc | null,
    action: ClientCommandAction,
  ): void {
    this.sent.set(id, doc);
    const answered = (accepted: boolean): void => {
      if (this.sent.get(id) !== doc) return;
      this.sent.delete(id);
      const now = readPlaced(this.options.canvas, field).find((item) => item.id === id) ?? null;
      if (accepted && !sameValue(now, doc)) this.send();
      else this.show(field);
    };
    this.options.send(action).then(
      () => answered(true),
      () => answered(false),
    );
  }
}
