// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import { describe, expect, it } from 'vitest';
import { createDocument, type ItemDocument } from '@delve/shared';
import type { ExtensionRegistry, SheetContext } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { phase19MessagesEn, phase19MessagesRu } from '../../i18n/phase19Messages';
import DocumentSheetWindow from './DocumentSheetWindow.vue';
import { documentSheetWindowId, openDocumentSheetWindow } from './index';

const Sheet = { template: '<p>sheet</p>' };

function open(isGm: boolean) {
  let doc = createDocument('Item', { name: 'Flaming Axe', type: 'weapon' }) as ItemDocument;
  const revision = ref(0);
  const ctx = {
    documentType: 'Item',
    getDocument: () => doc,
    getRawDocument: () => doc,
    revision,
    isGm,
    editable: true,
    locale: ref('en'),
  } as unknown as SheetContext<ItemDocument>;
  const registry = {
    resolveSheet: () => ({ component: Sheet }),
    getActorItems: () => ({
      sheetRefusal: (item: ItemDocument) => (item.system.secret ? 'Its nature is unclear.' : null),
    }),
  } as unknown as ExtensionRegistry;

  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', phase19MessagesRu);
  ui.i18n.registerMessages('en', phase19MessagesEn);
  ui.i18n.setLocale('en');
  const { windows } = ui;
  openDocumentSheetWindow(
    windows,
    { ctx, registry, documentId: doc.id, documentName: doc.name, documentType: 'Item' },
    ui.i18n,
  );
  const id = windows.stack.top()!.id;
  mount(DocumentSheetWindow, {
    props: { ctx, registry, windowId: id },
    global: { plugins: [ui] },
  });
  const change = async (patch: Partial<ItemDocument>): Promise<void> => {
    doc = { ...doc, ...patch };
    revision.value += 1;
    await nextTick();
  };
  return { window: () => windows.stack.get(id), change };
}

describe('the window of a sheet', () => {
  it('is named after its document, also when that is renamed', async () => {
    const { window, change } = open(true);
    const before = window()?.title;
    expect(before).toContain('Flaming Axe');
    await change({ name: 'Frost Axe' });
    expect(window()?.title).toBe(before?.replace('Flaming', 'Frost'));
  });

  it('closes for a player, and only for a player, once the item is a secret', async () => {
    const [gm, player] = [open(true), open(false)];
    await gm.change({ system: { secret: true } });
    await player.change({ system: { secret: true } });
    expect(gm.window()).toBeDefined();
    expect(player.window()).toBeUndefined();
  });

  it('keeps the same window state on reopen and creates a new identity after closing', async () => {
    const doc = createDocument('Item', { name: 'Axe', type: 'weapon' }) as ItemDocument;
    const ctx = {
      documentType: 'Item',
      getDocument: () => doc,
      getRawDocument: () => doc,
      revision: ref(0),
      isGm: true,
      editable: true,
      locale: ref('en'),
    } as unknown as SheetContext<ItemDocument>;
    const registry = {
      resolveSheet: () => ({ component: Sheet }),
    } as unknown as ExtensionRegistry;
    const ui = createDelveUi();
    ui.i18n.registerMessages('ru', phase19MessagesRu);
    ui.i18n.registerMessages('en', phase19MessagesEn);
    ui.i18n.setLocale('en');
    const { windows } = ui;
    const params = {
      ctx,
      registry,
      documentId: doc.id,
      documentName: doc.name,
      documentType: 'Item' as const,
    };

    openDocumentSheetWindow(windows, params, ui.i18n);
    const id = documentSheetWindowId('Item', doc.id);
    const first = windows.stack.get(id);
    expect(first).toBeDefined();

    // Reopening the same window replaces props.ctx but keeps the same WindowState identity.
    openDocumentSheetWindow(windows, { ...params, ctx: { ...ctx } as SheetContext }, ui.i18n);
    expect(windows.stack.get(id)).toBe(first);

    await windows.close(id, { force: true });
    openDocumentSheetWindow(windows, params, ui.i18n);
    const reopened = windows.stack.get(id);
    expect(reopened).toBeDefined();
    expect(reopened).not.toBe(first);
    expect(documentSheetWindowId('Actor', 'hero-1')).toBe('sheet:Actor:hero-1');
    expect(documentSheetWindowId('Actor', 'token:t1')).toBe('sheet:Actor:token:t1');
  });
});
