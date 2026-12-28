// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext, SheetDropPayload } from '@delve/sdk';
import { createPf2eActor } from '../schemas/index.js';
import { DELVE_DRAG_MIME } from './sheetDrops.js';
import { useSheetDrag } from './sheetDrag.js';

function ctx(options: {
  preview?: boolean;
  tokenId?: string;
  handleDrop?: (payload: SheetDropPayload) => void;
}): SheetContext<ActorDocument> {
  return {
    documentType: 'Actor',
    tokenId: options.tokenId,
    isCompendiumPreview: options.preview ?? false,
    editable: true,
    getRawDocument: () => actor,
    handleDrop: options.handleDrop ?? (() => undefined),
  } as unknown as SheetContext<ActorDocument>;
}

const actor = createPf2eActor('character', 'Hero');

function dragEvent(payload?: Record<string, unknown>) {
  const data = new Map<string, string>();
  if (payload) data.set(DELVE_DRAG_MIME, JSON.stringify(payload));
  const stored = new Map<string, string>();
  return {
    dataTransfer: {
      getData: (type: string) => data.get(type) ?? '',
      setData: (type: string, value: string) => {
        stored.set(type, value);
        data.set(type, value);
      },
      effectAllowed: '',
    },
    stored,
  };
}

describe('useSheetDrag reads the current sheet context after a window reopens', () => {
  it('drags with the latest token context and blocks a reopened compendium preview', () => {
    let current = ctx({ tokenId: 'token-a' });
    const actorRef = ref<ActorDocument | null>(actor);
    const drag = useSheetDrag(() => current, actorRef);

    const first = dragEvent();
    drag.dragCard(first as unknown as DragEvent, { id: 'card-1', name: 'Strike' });
    expect(JSON.parse(first.stored.get(DELVE_DRAG_MIME) ?? '{}')).toMatchObject({
      kind: 'SystemAction',
      actorId: actor.id,
      tokenId: 'token-a',
    });

    current = ctx({ tokenId: 'token-b' });
    const second = dragEvent();
    drag.dragCard(second as unknown as DragEvent, { id: 'card-1', name: 'Strike' });
    expect(JSON.parse(second.stored.get(DELVE_DRAG_MIME) ?? '{}')).toMatchObject({
      tokenId: 'token-b',
    });

    current = ctx({ tokenId: 'token-b', preview: true });
    const blocked = dragEvent();
    drag.dragCard(blocked as unknown as DragEvent, { id: 'card-1', name: 'Strike' });
    expect(blocked.stored.get(DELVE_DRAG_MIME)).toBeUndefined();
  });

  it('drops with the latest editing rights and rejects drops once the window is a preview', () => {
    const calls: SheetDropPayload[] = [];
    let current = ctx({ handleDrop: (payload) => calls.push(payload) });
    const actorRef = ref<ActorDocument | null>(actor);
    const drag = useSheetDrag(() => current, actorRef);

    const drop = dragEvent({ kind: 'Item', id: 'sword', name: 'Longsword' });
    drag.dropSheet(drop as unknown as DragEvent);
    expect(calls.map((it) => it.id)).toEqual(['sword']);

    current = ctx({ handleDrop: (payload) => calls.push(payload), preview: true });
    const previewDrop = dragEvent({ kind: 'Item', id: 'shield', name: 'Shield' });
    drag.dropSheet(previewDrop as unknown as DragEvent);
    expect(calls.map((it) => it.id)).toEqual(['sword']);
  });

  it('still accepts a direct sheet context for existing callers', () => {
    const handleDrop = vi.fn();
    const drag = useSheetDrag(ctx({ handleDrop }), ref(actor));
    const drop = dragEvent({ kind: 'Item', id: 'potion', name: 'Potion' });
    drag.dropSheet(drop as unknown as DragEvent);
    expect(handleDrop).toHaveBeenCalledWith(expect.objectContaining({ id: 'potion' }));
  });
});
