// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext, SheetDropPayload } from '@delve/sdk';
import { payloadOf, readDrag, takeDropped } from './sheetDrops.js';

function dragEvent(payload: Record<string, unknown>) {
  const raw = JSON.stringify(payload);
  return {
    altKey: false,
    dataTransfer: {
      getData: (type: string) => (type === 'application/x-delve-drag' ? raw : ''),
    },
  } as unknown as DragEvent;
}

function dropContext(overrides: Partial<SheetContext<ActorDocument>> = {}) {
  const handleDrop = vi.fn<(payload: SheetDropPayload) => void>();
  const ctx = {
    editable: true,
    isGm: false,
    isLootable: false,
    isCompendiumPreview: false,
    draggedItem: () => null,
    handleDrop,
    ...overrides,
  } as unknown as SheetContext<ActorDocument>;
  return { ctx, handleDrop };
}

const actor = { id: 'hero-1', name: 'Hero', items: [] } as unknown as ActorDocument;

describe('PF2e sheet drops: compendium UUID forwarding', () => {
  it('preserves uuid, label, condition value, slug and itemType through payloadOf', () => {
    expect(
      payloadOf({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL',
        name: 'Испуг 2',
        conditionValue: 2,
        slug: 'frightened',
        itemType: 'condition',
      }),
    ).toMatchObject({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL',
      name: 'Испуг 2',
      conditionValue: 2,
      slug: 'frightened',
      itemType: 'condition',
    });
    // Old payloads without uuid keep their exact fields.
    expect(payloadOf({ kind: 'Item', id: 'sword-1', name: 'Sword' })).not.toHaveProperty(
      'conditionValue',
    );
  });

  it('preserves both UUID fields and a raw document through payloadOf', () => {
    const rawDocument = { name: 'Potion', type: 'consumable', system: { slug: 'potion' } };
    expect(
      payloadOf({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.equipment-srd.Item.elixirAAAAAAAAAA',
        name: 'Elixir of Life',
        itemType: 'consumable',
        rawDocument,
      }),
    ).toMatchObject({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.equipment-srd.Item.elixirAAAAAAAAAA',
      name: 'Elixir of Life',
      itemType: 'consumable',
      rawDocument,
    });
  });

  it('passes an unresolved UUID payload to the existing host drop handler without an entry id', () => {
    const raw = {
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
      name: 'Блок щитом',
      conditionValue: 2,
    };
    expect(readDrag(dragEvent(raw))).toMatchObject(raw);
    const { ctx, handleDrop } = dropContext();
    takeDropped(ctx, actor, dragEvent(raw));
    expect(handleDrop).toHaveBeenCalledTimes(1);
    expect(handleDrop).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
        name: 'Блок щитом',
        conditionValue: 2,
      }),
    );
    expect(handleDrop.mock.calls[0]![0].id ?? '').toBe('');
  });

  it('does not resolve or accept a drop in a read-only compendium preview or a non-editable sheet', () => {
    const raw = {
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
      name: 'Блок щитом',
    };
    const preview = dropContext({ isCompendiumPreview: true });
    takeDropped(preview.ctx, actor, dragEvent(raw));
    expect(preview.handleDrop).not.toHaveBeenCalled();

    const readOnly = dropContext({ editable: false, isLootable: false });
    takeDropped(readOnly.ctx, actor, dragEvent(raw));
    expect(readOnly.handleDrop).not.toHaveBeenCalled();
  });
});
