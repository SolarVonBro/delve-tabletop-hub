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
  ctx: SheetContext<ActorDocument> | (() => SheetContext<ActorDocument>),
  actor: Readonly<Ref<ActorDocument | null>>,
): SheetDrag {
  // A reopened window replaces its props.ctx; always read the current context instead of the first one.
  const currentCtx = (): SheetContext<ActorDocument> => (typeof ctx === 'function' ? ctx() : ctx);

  function dragCard(
    ev: DragEvent,
    card: { id: string; name: string; img?: string } & Payload,
  ): void {
    const current = currentCtx();
    if (!actor.value || !ev.dataTransfer || current.isCompendiumPreview) return;
    const json = JSON.stringify({
      kind: 'SystemAction',
      ...card,
      img: resolvePf2eIcon(card.img, 'action'),
      actorId: actor.value.id,
      ...(current.tokenId ? { tokenId: current.tokenId } : {}),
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
    const current = currentCtx();
    if (current.isCompendiumPreview) return;
    const raw = current.getRawDocument();
    if (raw) takeDropped(current, raw, ev, place);
  }

  return {
    dragCard,
    dragItem,
    dropSheet: (ev) => receive(ev),
    dropGear: (ev, containerId) => receive(ev, { containerId, inventory: true }),
  };
}
