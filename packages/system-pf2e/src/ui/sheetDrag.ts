import type { Ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { resolvePf2eIcon } from '../icons/index.js';
import { DELVE_DRAG_MIME, takeDropped } from './sheetDrops.js';

type Payload = Record<string, unknown>;

export interface SheetDrag {
  /** Something of the actor that is no item: a toggle, a blast, a strike of a rule. */
  readonly dragCard: (
    ev: DragEvent,
    card: { id: string; name: string; img?: string } & Payload,
  ) => void;
  readonly dragItem: (
    ev: DragEvent,
    item: ItemDocument,
    actionKind: 'spell' | 'item' | 'action',
    extra?: Payload,
  ) => void;
  readonly dropSheet: (ev: DragEvent) => void;
  readonly dropGear: (ev: DragEvent, containerId: string | null) => void;
}

/** What is dragged off a sheet says whose it is, so that another sheet or a token can take it. */
export function useSheetDrag(
  ctx: SheetContext<ActorDocument>,
  actor: Readonly<Ref<ActorDocument | null>>,
): SheetDrag {
  function dragCard(
    ev: DragEvent,
    card: { id: string; name: string; img?: string } & Payload,
  ): void {
    if (!actor.value || !ev.dataTransfer || ctx.isCompendiumPreview) return;
    const json = JSON.stringify({
      kind: 'SystemAction',
      ...card,
      img: resolvePf2eIcon(card.img, 'action'),
      actorId: actor.value.id,
      ...(ctx.tokenId ? { tokenId: ctx.tokenId } : {}),
    });
    ev.dataTransfer.setData(DELVE_DRAG_MIME, json);
    ev.dataTransfer.setData('text/plain', json);
    ev.dataTransfer.effectAllowed = 'copy';
  }

  const dragItem: SheetDrag['dragItem'] = (ev, item, actionKind, extra = {}) =>
    dragCard(ev, {
      id: `pf2e-${actionKind}-${item.id}`,
      name: item.name,
      img: resolvePf2eIcon(item.img, item.type),
      itemId: item.id,
      actionKind,
      subtitle: item.type,
      ...extra,
    });

  function receive(ev: DragEvent, place?: Parameters<typeof takeDropped>[3]): void {
    if (ctx.isCompendiumPreview) return;
    const raw = ctx.getRawDocument();
    if (raw) takeDropped(ctx, raw, ev, place);
  }

  return {
    dragCard,
    dragItem,
    dropSheet: (ev) => receive(ev),
    dropGear: (ev, containerId) => receive(ev, { containerId, inventory: true }),
  };
}
