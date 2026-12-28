import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext, SheetDropPayload } from '@delve/sdk';
import { INVENTORY_TARGET, MYSTIFIED_TARGET } from '../creation/spellItems.js';
import { rec, text } from '../hud/shared.js';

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
  'editable' | 'isGm' | 'isLootable' | 'handleDrop' | 'draggedItem' | 'isCompendiumPreview'
>;

export const payloadOf = (data: Record<string, unknown>): SheetDropPayload => {
  const conditionValue =
    typeof data.conditionValue === 'number' && Number.isFinite(data.conditionValue)
      ? data.conditionValue
      : undefined;
  const rawDocument = rec(data.rawDocument);
  return {
    kind: text(data.kind),
    id: text(data.id),
    name: text(data.name) || text(data.id) || text(data.uuid),
    packId: text(data.packId) || undefined,
    documentType: text(data.documentType) || undefined,
    uuid: text(data.uuid) || undefined,
    slug: text(data.slug) || undefined,
    itemType: text(data.itemType) || undefined,
    ...(conditionValue !== undefined ? { conditionValue } : {}),
    ...(Object.keys(rawDocument).length > 0 ? { rawDocument } : {}),
    actorId: text(data.actorId) || undefined,
    tokenId: text(data.tokenId) || undefined,
    itemId: text(data.itemId) || undefined,
  };
};

/** Item of the sheet itself that is being dragged. */
export function ownDragged(
  ctx: DropContext,
  actor: ActorDocument,
  data: Record<string, unknown>,
): ItemDocument | null {
  if (data.actorId !== actor.id || ctx.draggedItem?.(payloadOf(data))) return null;
  return actor.items.find((it) => it.id === data.itemId) ?? null;
}

/** Takes in what comes from outside (`ActorSheetPF2e#_handleDroppedItem`). */
export function takeDropped(
  ctx: DropContext,
  actor: ActorDocument,
  ev: DragEvent,
  place: { readonly containerId?: string | null; readonly inventory?: boolean } = {},
): void {
  if (ctx.isCompendiumPreview) return;
  const data = ctx.editable || ctx.isLootable ? readDrag(ev) : null;
  if (!data || ownDragged(ctx, actor, data)) return;
  const { containerId = null, inventory = false } = place;
  const payload: SheetDropPayload = {
    ...payloadOf(data),
    targetContainerId: containerId,
    // A spell dropped among the gear becomes a scroll or a wand; the GM hides a thing with Alt
    targetSlot: ev.altKey && ctx.isGm ? MYSTIFIED_TARGET : inventory ? INVENTORY_TARGET : undefined,
  };
  // Attacks and spells of others are cards, not things
  if (payload.kind === 'SystemAction' && data.actionKind !== 'item') return;
  // Coins of the actor itself stay where they are
  if (data.actorId === actor.id && !ctx.draggedItem?.(payload)) return;
  if (payload.id || payload.uuid) ctx.handleDrop(payload);
}
