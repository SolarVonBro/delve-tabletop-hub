import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext, SheetDropPayload } from '@delve/sdk';
import { INVENTORY_TARGET, MYSTIFIED_TARGET } from '../creation/spellItems.js';
import { rec, text } from '../hud/shared.js';
import { isPhysicalItem, itemQuantity, transferQuestion } from '../inventory/index.js';

/** What is dropped on the sheet: things of the directory, of the compendium and of other creatures. */

export const DELVE_DRAG_MIME = 'application/x-delve-drag';

/** The dragged card; `null` for a file or a piece of text. */
export function readDrag(ev: DragEvent): Record<string, unknown> | null {
  if (!ev.dataTransfer) return null;
  try {
    const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
    const data = rec(JSON.parse(raw));
    return data.kind ? data : null;
  } catch {
    return null;
  }
}

type DropContext = Pick<
  SheetContext<ActorDocument>,
  'editable' | 'isGm' | 'handleDrop' | 'draggedItem'
>;

/** Things of another creature that wait for the question how many of them change hands. */
export interface PendingTransfer {
  readonly item: ItemDocument;
  readonly max: number;
  /** The same things are here already: they make one stack unless told otherwise. */
  readonly stackable: boolean;
  readonly give: (quantity: number, newStack: boolean) => void;
}

export const payloadOf = (data: Record<string, unknown>): SheetDropPayload => ({
  kind: text(data.kind),
  id: text(data.id),
  name: text(data.name) || text(data.id),
  packId: text(data.packId) || undefined,
  documentType: text(data.documentType) || undefined,
  actorId: text(data.actorId) || undefined,
  tokenId: text(data.tokenId) || undefined,
  itemId: text(data.itemId) || undefined,
});

/** Item of the sheet itself that is being dragged. */
export function ownDragged(
  ctx: DropContext,
  actor: ActorDocument,
  data: Record<string, unknown>,
): ItemDocument | null {
  if (data.actorId !== actor.id || ctx.draggedItem?.(payloadOf(data))) return null;
  return actor.items.find((it) => it.id === data.itemId) ?? null;
}

/**
 * Takes in what comes from outside (`ActorSheetPF2e#_handleDroppedItem`). Returns the question of the
 * transfer window when a stack comes from another creature (`moveItemBetweenActors`).
 */
export function takeDropped(
  ctx: DropContext,
  actor: ActorDocument,
  ev: DragEvent,
  place: { readonly containerId?: string | null; readonly inventory?: boolean } = {},
): PendingTransfer | null {
  const data = ctx.editable ? readDrag(ev) : null;
  if (!data || ownDragged(ctx, actor, data)) return null;
  const { containerId = null, inventory = false } = place;
  const payload: SheetDropPayload = {
    ...payloadOf(data),
    targetContainerId: containerId,
    // A spell dropped among the gear becomes a scroll or a wand; the GM hides a thing with Alt
    targetSlot: ev.altKey && ctx.isGm ? MYSTIFIED_TARGET : inventory ? INVENTORY_TARGET : undefined,
  };
  // Attacks and spells of others are cards, not things
  if (payload.kind === 'SystemAction' && data.actionKind !== 'item') return null;
  const foreign = ctx.draggedItem?.(payload) ?? null;
  if (!foreign || !isPhysicalItem(foreign)) {
    if (payload.id) ctx.handleDrop(payload);
    return null;
  }
  const question = transferQuestion(actor.items, foreign, containerId);
  const give = (quantity: number, newStack: boolean): void =>
    ctx.handleDrop({ ...payload, quantity, newStack });
  if (!question) {
    give(itemQuantity(foreign), false);
    return null;
  }
  return { item: foreign, ...question, give };
}
