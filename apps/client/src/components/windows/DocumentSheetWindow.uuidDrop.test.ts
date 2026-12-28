// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import { OWNERSHIP_LEVELS, type ActorDocument } from '@delve/shared';
import { ExtensionRegistry, type SheetContext, type SheetDropPayload } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import DocumentSheetWindow from './DocumentSheetWindow.vue';

const StubSheet = defineComponent({ name: 'StubSheet', setup: () => () => h('div', 'sheet') });

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

function makeCtx(overrides: { editable?: boolean; preview?: boolean } = {}) {
  const handleDrop = vi.fn<(payload: SheetDropPayload) => void>();
  const doc: ActorDocument = {
    id: 'hero-1',
    name: 'Hero',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
  } as unknown as ActorDocument;
  const ctx = {
    documentType: 'Actor',
    getDocument: () => doc,
    getRawDocument: () => doc,
    revision: ref(0),
    isGm: false,
    permission: OWNERSHIP_LEVELS.OWNER,
    editable: overrides.editable ?? true,
    isLimited: false,
    isCompendiumPreview: overrides.preview ?? false,
    locale: ref<'ru' | 'en'>('ru'),
    updateDocument: vi.fn(),
    addEmbeddedItem: vi.fn(),
    updateEmbeddedItem: vi.fn(),
    deleteEmbeddedItem: vi.fn(),
    roll: vi.fn(),
    postChatCard: vi.fn(),
    openItemSheet: vi.fn(),
    openPrototypeTokenConfig: vi.fn(),
    openOwnership: vi.fn(),
    openCompendium: vi.fn(),
    getWorldActors: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: vi.fn(),
    handleDrop,
    getExtraTabs: () => [],
  } as unknown as SheetContext<ActorDocument>;
  return { ctx, handleDrop };
}

function mountSheet(ctx: SheetContext<ActorDocument>) {
  wrapper = mount(DocumentSheetWindow, {
    props: {
      ctx: ctx as SheetContext,
      registry: new ExtensionRegistry(),
      windowId: 'sheet:Actor:hero-1',
      panel: { component: StubSheet, arg: '' },
    },
    global: { plugins: [createDelveUi()] },
  });
  return wrapper;
}

function dropData(payload: unknown) {
  const data: Record<string, string> = {
    'application/x-delve-drag': JSON.stringify(payload),
    'text/plain': JSON.stringify(payload),
  };
  return {
    dataTransfer: {
      getData: (type: string) => data[type] ?? '',
      setData: vi.fn(),
      effectAllowed: '',
    },
  };
}

describe('DocumentSheetWindow compendium UUID drops', () => {
  it('forwards the full UUID, label and condition number to the existing drop handler', async () => {
    const { ctx, handleDrop } = makeCtx();
    const w = mountSheet(ctx);
    await w.get('.sheet-host').trigger(
      'drop',
      dropData({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
        name: 'Блок щитом',
        conditionValue: 2,
      }),
    );
    expect(handleDrop).toHaveBeenCalledTimes(1);
    expect(handleDrop).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
        name: 'Блок щитом',
        conditionValue: 2,
      }),
    );
    expect(handleDrop.mock.calls[0]![0].id).toBe('Compendium.pf2e.feats-srd.Item.Shield Block');
  });

  it('rejects every drop into a read-only compendium preview even if editable is wrongly true', async () => {
    const { ctx, handleDrop } = makeCtx({ editable: true, preview: true });
    const w = mountSheet(ctx);
    await w.get('.sheet-host').trigger(
      'drop',
      dropData({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.spells-srd.Item.Fireball',
        name: 'Fireball',
      }),
    );
    expect(handleDrop).not.toHaveBeenCalled();
  });

  it('rejects a UUID drop on a non-editable sheet', async () => {
    const { ctx, handleDrop } = makeCtx({ editable: false });
    const w = mountSheet(ctx);
    await w.get('.sheet-host').trigger(
      'drop',
      dropData({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.spells-srd.Item.Fireball',
        name: 'Fireball',
      }),
    );
    expect(handleDrop).not.toHaveBeenCalled();
  });

  it('does not forward a forged owner id from a UUID payload on a foreign sheet', async () => {
    const { ctx, handleDrop } = makeCtx({ editable: false });
    const w = mountSheet(ctx);
    await w.get('.sheet-host').trigger(
      'drop',
      dropData({
        kind: 'CompendiumUuid',
        uuid: 'Compendium.pf2e.spells-srd.Item.Fireball',
        name: 'Fireball',
        actorId: 'hero-1',
      }),
    );
    // A CompendiumUuid link is never an item offer from somebody else's actor.
    expect(handleDrop).not.toHaveBeenCalled();
  });
});
