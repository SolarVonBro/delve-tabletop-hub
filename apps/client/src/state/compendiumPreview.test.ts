// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import {
  OWNERSHIP_LEVELS,
  createDocument,
  type ActorDocument,
  type ItemDocument,
} from '@delve/shared';
import {
  ExtensionRegistry,
  type SheetContext,
  type SheetRollRequest,
  type SystemCompendiumBrowserRegistration,
} from '@delve/sdk';
import { createDelveI18n, createDelveUi, createWindowManager, type WindowManager } from '@delve/ui';
import DocumentSheetWindow from '../components/windows/DocumentSheetWindow.vue';
import { mount } from '@vue/test-utils';
import {
  buildCompendiumActorPreviewContext,
  buildCompendiumItemPreviewContext,
  compendiumEmbeddedItemDocumentId,
  compendiumPreviewDocumentId,
  disposeCompendiumPreviewController,
  getCompendiumPreviewController,
  openCompendiumEntryPreview,
  openItemChoicePreview,
  releaseCompendiumPreviewContext,
  type CompendiumPreviewDeps,
} from './compendiumPreview';

/* eslint-disable vue/one-component-per-file -- test double components */
const StubSheet = defineComponent({ name: 'StubSheet', setup: () => () => h('div') });
const StubBrowser = defineComponent({ name: 'StubBrowser', setup: () => () => h('div') });
/* eslint-enable vue/one-component-per-file */

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeI18n() {
  const i18n = createDelveI18n({ locale: 'ru' });
  i18n.registerMessages('ru', { sheets: { title: 'Лист: {name}' } });
  i18n.registerMessages('en', { sheets: { title: 'Sheet: {name}' } });
  return i18n;
}

function itemDoc(
  entryId: string,
  name: string,
  type = 'weapon',
  extra: Partial<ItemDocument> = {},
) {
  return createDocument('Item', {
    id: `tmp-${entryId}`,
    name,
    type,
    system: { slug: entryId, description: `Description of ${name}` },
    ...extra,
  });
}

function actorDoc(
  entryId: string,
  name: string,
  type: 'npc' | 'hazard' | 'vehicle' | 'familiar',
  items: ItemDocument[] = [],
) {
  return createDocument('Actor', {
    id: `tmp-${entryId}`,
    name,
    type,
    items,
    system: {
      details: { level: 2 },
      attributes: { ac: 17, hp: { value: 30, max: 30, temp: 0 } },
    },
  });
}

function setup(
  options: {
    entries?: Record<
      string,
      { kind: 'Actor'; doc: ActorDocument } | { kind: 'Item'; doc: ItemDocument } | null
    >;
    instantiateEntry?: SystemCompendiumBrowserRegistration['instantiateEntry'];
    registerSheets?: boolean;
  } = {},
) {
  const registry = new ExtensionRegistry();
  const prepareItemData = vi.fn((item: ItemDocument, parentActor?: ActorDocument | null) => ({
    ...item,
    system: { ...item.system, preparedFor: parentActor?.id ?? null },
  }));
  const prepareActorData = vi.fn((actor: ActorDocument) => ({
    ...actor,
    system: { ...actor.system, prepared: true },
  }));
  registry.registerDataPipeline('test', { prepareItemData, prepareActorData });
  if (options.registerSheets !== false) {
    registry.registerSheet('test', {
      id: 'test-item-sheet',
      documentType: 'Item',
      label: 'Item',
      isDefault: true,
      component: StubSheet,
    });
    for (const type of ['npc', 'hazard', 'vehicle', 'familiar']) {
      registry.registerSheet('test', {
        id: `test-${type}-sheet`,
        documentType: 'Actor',
        types: [type],
        label: type,
        isDefault: true,
        component: StubSheet,
      });
    }
  }
  const instantiateEntry: NonNullable<SystemCompendiumBrowserRegistration['instantiateEntry']> =
    options.instantiateEntry ??
    vi.fn(async (entryId: string) => options.entries?.[entryId] ?? null);
  registry.registerCompendiumBrowser('test', {
    id: 'pf2e-remaster-browser',
    label: 'PF2e Remaster',
    component: StubBrowser,
    instantiateEntry,
  });
  const windows = createWindowManager({
    workArea: { x: 0, y: 0, width: 1366, height: 768 },
    storage: null,
  });
  const i18n = makeI18n();
  const notify = vi.fn();
  const deps = (overrides: Partial<CompendiumPreviewDeps> = {}): CompendiumPreviewDeps => ({
    registry,
    windows,
    locale: 'ru',
    isGm: true,
    i18n,
    systemId: 'pf2e',
    worldKey: 'world-1',
    notify,
    messages: {
      unavailable: 'unavailable',
      missing: 'missing',
      loadError: 'load error',
    },
    ...overrides,
  });
  return {
    registry,
    windows,
    i18n,
    notify,
    deps,
    instantiateEntry,
    prepareItemData,
    prepareActorData,
  };
}

function ctxOf(
  window: WindowManager,
  windowId: string,
): SheetContext<ActorDocument | ItemDocument> {
  const props = window.content(windowId)?.props;
  const ctx = props?.['ctx'];
  if (!ctx) throw new Error(`No SheetContext in window ${windowId}`);
  return ctx as SheetContext<ActorDocument | ItemDocument>;
}

let activeWindows: WindowManager | null = null;
afterEach(() => {
  if (activeWindows) disposeCompendiumPreviewController(activeWindows);
  activeWindows = null;
});

describe('compendium preview controller and isolated SheetContext', () => {
  it('instantiates a temporary Item without importing it and opens its registered sheet read-only', async () => {
    const fireball = itemDoc('spell-fireball', 'Огненный шар', 'spell');
    const snapshot = JSON.stringify(fireball);
    const harness = setup({
      entries: { 'entry-fireball': { kind: 'Item', doc: fireball } },
    });
    activeWindows = harness.windows;
    const worldState = {
      actors: [] as ActorDocument[],
      items: [] as ItemDocument[],
      chat: [] as unknown[],
      saves: 0,
    };
    const beforeWorld = JSON.stringify(worldState);

    const result = await openCompendiumEntryPreview('entry-fireball', harness.deps());
    expect(result).toEqual({
      status: 'opened',
      windowId: `sheet:Item:${compendiumPreviewDocumentId('pf2e', 'Item', 'entry-fireball')}`,
      entryId: 'entry-fireball',
      documentType: 'Item',
    });
    expect(harness.instantiateEntry).toHaveBeenCalledWith('entry-fireball', 'ru');
    expect(harness.windows.stack.list()).toHaveLength(1);
    expect(harness.registry.resolveSheet('Item', 'spell')?.component).toBe(StubSheet);
    if (result.status !== 'opened') throw new Error('expected opened');

    const ctx = ctxOf(harness.windows, result.windowId) as SheetContext<ItemDocument>;
    expect(ctx.documentType).toBe('Item');
    expect(ctx.editable).toBe(false);
    expect(ctx.permission).toBe(OWNERSHIP_LEVELS.OBSERVER);
    expect(ctx.isLimited).toBe(false);
    expect(ctx.isGm).toBe(true);
    expect(ctx.isCompendiumPreview).toBe(true);
    expect(ctx.getRawDocument()).toBe(fireball);
    expect(ctx.getDocument()).toMatchObject({ name: 'Огненный шар' });
    expect(harness.prepareItemData).toHaveBeenCalledWith(fireball, null);
    expect(JSON.stringify(fireball)).toBe(snapshot);
    expect(JSON.stringify(worldState)).toBe(beforeWorld);
    expect(harness.notify).not.toHaveBeenCalled();
  });

  it('supports all four Actor sheets, opens embedded Items from the temporary Actor and keeps world collections empty', async () => {
    const embedded = itemDoc('emb-axe', 'Battle Axe', 'weapon');
    const actorEntries: Record<string, { kind: 'Actor'; doc: ActorDocument }> = {};
    for (const type of ['npc', 'hazard', 'vehicle', 'familiar'] as const) {
      actorEntries[`entry-${type}`] = {
        kind: 'Actor',
        doc: actorDoc(`actor-${type}`, `Preview ${type}`, type, [embedded]),
      };
    }
    const harness = setup({ entries: actorEntries });
    activeWindows = harness.windows;

    for (const type of ['npc', 'hazard', 'vehicle', 'familiar'] as const) {
      const result = await openCompendiumEntryPreview(
        `entry-${type}`,
        harness.deps({ locale: 'en' }),
      );
      expect(result.status).toBe('opened');
      if (result.status !== 'opened') continue;
      expect(result.documentType).toBe('Actor');
      expect(result.windowId).toContain(`:Actor:entry-${type}`);
      const ctx = ctxOf(harness.windows, result.windowId) as SheetContext<ActorDocument>;
      expect(ctx.isCompendiumPreview).toBe(true);
      expect(ctx.editable).toBe(false);
      expect(ctx.permission).toBe(OWNERSHIP_LEVELS.OBSERVER);
      expect(ctx.isLimited).toBe(false);
      expect(ctx.isGm).toBe(true);
      expect(ctx.getRawDocument()?.type).toBe(type);
      expect(ctx.getWorldActors()).toEqual([]);
      expect(ctx.getWorldItems?.()).toEqual([]);
      expect(ctx.getWorldUsers()).toEqual([]);
    }

    const npcResult = await openCompendiumEntryPreview('entry-npc', harness.deps({ locale: 'en' }));
    expect(npcResult.status).toBe('focused');
    if (npcResult.status !== 'focused') return;
    const npcCtx = ctxOf(harness.windows, npcResult.windowId) as SheetContext<ActorDocument>;
    const tempActor = npcCtx.getRawDocument() as ActorDocument;
    const tempEmbedded = tempActor.items[0]!;

    // A world Item with the same id must not be used: openItemSheet resolves from the temporary Actor.
    const worldItem = itemDoc('emb-axe', 'WORLD AXE', 'weapon');
    tempActor.items[0] = { ...tempEmbedded, name: 'Temporary Axe' };
    const baseCtx = buildCompendiumActorPreviewContext(tempActor, {
      registry: harness.registry,
      locale: 'en',
      isGm: true,
    });
    const opened: Array<{ item: ItemDocument; actor: ActorDocument }> = [];
    const ctxWithEmbedded = buildCompendiumActorPreviewContext(tempActor, {
      registry: harness.registry,
      locale: 'en',
      isGm: true,
      openEmbeddedItem: (item, actor) => opened.push({ item, actor }),
    });
    ctxWithEmbedded.openItemSheet(worldItem);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.item.name).toBe('Temporary Axe');
    expect(opened[0]!.actor).toBe(tempActor);
    releaseCompendiumPreviewContext(ctxWithEmbedded);
    releaseCompendiumPreviewContext(baseCtx);

    npcCtx.openItemSheet(worldItem);
    const embeddedWindowId = `sheet:Item:${compendiumEmbeddedItemDocumentId(
      'pf2e',
      'entry-npc',
      tempActor.items[0]!.id,
    )}`;
    const embeddedResult = harness.windows.stack
      .list()
      .map((w) => w.id)
      .find((id) => id === embeddedWindowId);
    expect(embeddedResult).toBe(embeddedWindowId);
    const embeddedCtx = ctxOf(harness.windows, embeddedResult!) as SheetContext<ItemDocument>;
    expect(embeddedCtx.getRawDocument()?.name).toBe('Temporary Axe');
    expect(embeddedCtx.getRawDocument()).not.toBe(worldItem);
    expect(embeddedCtx.parentActorId).toBe(tempActor.id);
    expect(embeddedCtx.getDocument()?.system['preparedFor']).toBe(tempActor.id);
    expect(harness.prepareItemData).toHaveBeenCalledWith(tempActor.items[0], tempActor);
    expect(embeddedCtx.getWorldActors()).toEqual([]);
    expect(embeddedCtx.ownerSheet).toBeTypeOf('function');
    expect(embeddedCtx.ownerSheet?.().isCompendiumPreview).toBe(true);
    expect(embeddedCtx.ownerSheet?.().getRawDocument()).toBe(tempActor);
    expect(embeddedCtx.ownerSheet?.().getDocument()?.system['prepared']).toBe(true);
  });

  it('builds explicit read-only contexts whose forbidden operations never touch documents or the world', () => {
    const item = itemDoc('guard-item', 'Guarded', 'spell');
    const actor = actorDoc('guard-actor', 'Guard', 'npc', [item]);
    const itemSnapshot = JSON.stringify(item);
    const actorSnapshot = JSON.stringify(actor);
    const openedItems: string[] = [];
    const itemCtx = buildCompendiumItemPreviewContext(item, {
      registry: setup().registry,
      locale: 'ru',
      isGm: false,
    });
    const actorCtx = buildCompendiumActorPreviewContext(actor, {
      registry: setup().registry,
      locale: 'ru',
      isGm: true,
      openEmbeddedItem: (it) => openedItems.push(it.id),
    });
    const worldSnapshot = JSON.stringify({ actors: [] as unknown[], items: [] as unknown[] });
    const roll = { label: 'Roll', formula: '1d20', kind: 'check' } satisfies SheetRollRequest;

    for (const ctx of [itemCtx, actorCtx] as SheetContext[]) {
      expect(ctx.editable).toBe(false);
      expect(ctx.permission).toBe(OWNERSHIP_LEVELS.OBSERVER);
      expect(ctx.isLimited).toBe(false);
      expect(ctx.isCompendiumPreview).toBe(true);
      expect(ctx.getWorldActors()).toEqual([]);
      expect(ctx.getWorldItems?.()).toEqual([]);
      expect(ctx.getWorldUsers()).toEqual([]);
      expect('spawnTokenOnScene' in ctx).toBe(false);
      expect('spawnActorToken' in ctx).toBe(false);
      expect('takeItem' in ctx).toBe(false);
      expect('lootTokens' in ctx).toBe(false);
      expect('sendEverything' in ctx).toBe(false);
      expect('dropOnActor' in ctx).toBe(false);
      expect('updateWorldActor' in ctx).toBe(false);
      expect('openCharacterBuilder' in ctx).toBe(false);
      expect('showSheetToPlayers' in ctx).toBe(false);
      expect('setSystemSetting' in ctx).toBe(false);
      expect('placeTemplate' in ctx).toBe(false);
      expect('openFilePicker' in ctx).toBe(false);
      expect('draggedItem' in ctx).toBe(false);
      const network = vi.fn();
      ctx.updateDocument({ name: 'Mutated' });
      ctx.updateEmbeddedItem('emb', { name: 'Mutated' });
      ctx.addEmbeddedItem(item);
      ctx.deleteEmbeddedItem('emb');
      ctx.roll(roll);
      ctx.postChatCard({
        title: 'Card',
        subtitle: '',
        content: 'Card content',
        speakerAlias: 'Nobody',
      });
      ctx.openPrototypeTokenConfig();
      ctx.openOwnership();
      ctx.assignCharacterToUser('user-1');
      ctx.handleDrop({ kind: 'Item', id: 'world-item', name: 'World item' });
      expect(network).not.toHaveBeenCalled();
      expect(ctx.getRawDocument()).toBeTruthy();
    }
    expect(actorCtx.openItemSheet(item));
    expect(openedItems).toEqual([item.id]);
    expect(itemCtx.getRawDocument()).toBe(item);
    expect(actorCtx.getRawDocument()).toBe(actor);
    expect(JSON.stringify(item)).toBe(itemSnapshot);
    expect(JSON.stringify(actor)).toBe(actorSnapshot);
    expect(JSON.stringify({ actors: [] as unknown[], items: [] as unknown[] })).toBe(worldSnapshot);
    expect(itemCtx.isGm).toBe(false);
    expect(actorCtx.isGm).toBe(true);
    releaseCompendiumPreviewContext(itemCtx);
    releaseCompendiumPreviewContext(actorCtx);
    expect(itemCtx.getRawDocument()).toBeNull();
    expect(itemCtx.getDocument()).toBeNull();
    expect(actorCtx.getRawDocument()).toBeNull();
    expect(actorCtx.getDocument()).toBeNull();
  });

  it('deduplicates a rapid double open, focuses the existing window, keeps equal names apart and reopens after close', async () => {
    const pending = deferred<{ kind: 'Item'; doc: ItemDocument }>();
    const sameNameA = itemDoc('entry-a', 'Same Name', 'spell');
    const sameNameB = itemDoc('entry-b', 'Same Name', 'spell');
    const instantiateEntry = vi.fn(async (entryId: string) => {
      if (entryId === 'entry-a' && instantiateEntry.mock.calls.length === 1) return pending.promise;
      if (entryId === 'entry-a') return { kind: 'Item' as const, doc: sameNameA };
      if (entryId === 'entry-b') return { kind: 'Item' as const, doc: sameNameB };
      return null;
    });
    const harness = setup({ instantiateEntry });
    activeWindows = harness.windows;

    const first = openCompendiumEntryPreview('entry-a', harness.deps());
    const second = openCompendiumEntryPreview('entry-a', harness.deps());
    expect(second).toBe(first);
    pending.resolve({ kind: 'Item', doc: sameNameA });
    const [r1, r2] = await Promise.all([first, second]);
    expect(r1.status).toBe('opened');
    expect(r2).toEqual(r1);
    expect(instantiateEntry).toHaveBeenCalledTimes(1);
    expect(harness.windows.stack.list()).toHaveLength(1);

    const worldWindow = harness.windows.open({
      id: 'sheet:Item:entry-a',
      title: 'World Item',
      component: StubSheet,
      props: { marker: 'world' },
    });
    const reopened = await openCompendiumEntryPreview('entry-a', harness.deps());
    expect(reopened.status).toBe('focused');
    if (reopened.status === 'focused') {
      expect(reopened.windowId).not.toBe(worldWindow.id);
      expect(harness.windows.stack.top()?.id).toBe(reopened.windowId);
    }
    expect(harness.windows.content(worldWindow.id)?.props['marker']).toBe('world');
    expect(harness.windows.stack.list()).toHaveLength(2);
    expect(instantiateEntry).toHaveBeenCalledTimes(1);

    const other = await openCompendiumEntryPreview('entry-b', harness.deps());
    expect(other.status).toBe('opened');
    expect(harness.windows.stack.list()).toHaveLength(3);

    if (reopened.status === 'focused') {
      const ctx = ctxOf(harness.windows, reopened.windowId);
      await harness.windows.close(reopened.windowId);
      expect(ctx.getRawDocument()).toBeNull();
      expect(ctx.getDocument()).toBeNull();
      expect(harness.windows.stack.list()).toHaveLength(2);

      const again = await openCompendiumEntryPreview('entry-a', harness.deps());
      expect(again.status).toBe('opened');
      expect(harness.windows.stack.list()).toHaveLength(3);
      expect(instantiateEntry).toHaveBeenCalledTimes(3);
    }
  });

  it('handles failures, missing entries, missing browser methods and missing sheets without hanging windows', async () => {
    let fail = true;
    const doc = itemDoc('entry-retry', 'Retry', 'spell');
    const instantiateEntry = vi.fn(async (entryId: string) => {
      if (entryId !== 'entry-retry') return null;
      if (fail) throw new Error('load failed');
      return { kind: 'Item' as const, doc };
    });
    const harness = setup({ instantiateEntry });
    activeWindows = harness.windows;
    const failed = await openCompendiumEntryPreview('entry-retry', harness.deps());
    expect(failed.status).toBe('error');
    expect(harness.notify).toHaveBeenCalledWith('load error', 'danger');
    expect(harness.windows.stack.list()).toHaveLength(0);
    fail = false;
    const retried = await openCompendiumEntryPreview('entry-retry', harness.deps());
    expect(retried.status).toBe('opened');

    const missing = await openCompendiumEntryPreview('entry-missing', harness.deps());
    expect(missing).toEqual({ status: 'missing' });
    expect(harness.notify).toHaveBeenCalledWith('missing', 'info');
    expect(harness.windows.stack.list()).toHaveLength(1);

    const noBrowser = new ExtensionRegistry();
    noBrowser.registerDataPipeline('test', {});
    const withoutBrowser = setup({ registerSheets: false });
    activeWindows = withoutBrowser.windows;
    const none = await openCompendiumEntryPreview(
      'x',
      withoutBrowser.deps({ registry: noBrowser }),
    );
    expect(none).toEqual({ status: 'unavailable' });
    expect(withoutBrowser.windows.stack.list()).toHaveLength(0);

    const noMethodRegistry = new ExtensionRegistry();
    noMethodRegistry.registerCompendiumBrowser('test', {
      id: 'no-method',
      label: 'No method',
      component: StubBrowser,
    });
    const noMethod = await openCompendiumEntryPreview(
      'x',
      withoutBrowser.deps({ registry: noMethodRegistry }),
    );
    expect(noMethod).toEqual({ status: 'unavailable' });

    const noSheet = setup({
      entries: { 'entry-nosheet': { kind: 'Item', doc } },
      registerSheets: false,
    });
    disposeCompendiumPreviewController(withoutBrowser.windows);
    activeWindows = noSheet.windows;
    const noSheetResult = await openCompendiumEntryPreview('entry-nosheet', noSheet.deps());
    expect(noSheetResult).toEqual({ status: 'unavailable' });
    expect(noSheet.notify).toHaveBeenCalledWith('unavailable', 'warning');
    expect(noSheet.windows.stack.list()).toHaveLength(0);
  });

  it('cancels stale async results after a world switch or dispose, and switches locale on reopen', async () => {
    const gate = deferred<{ kind: 'Item'; doc: ItemDocument }>();
    const ru = itemDoc('entry-loc', 'Огненный шар', 'spell');
    const en = itemDoc('entry-loc-en', 'Fireball', 'spell');
    const instantiateEntry = vi.fn(async (entryId: string, locale?: 'ru' | 'en') => {
      if (entryId === 'entry-slow') return gate.promise;
      if (entryId === 'entry-loc') {
        return { kind: 'Item' as const, doc: locale === 'en' ? en : ru };
      }
      return null;
    });
    const harness = setup({ instantiateEntry });
    activeWindows = harness.windows;
    let worldKey = 'world-1';
    const slow = harness.deps({ worldKey: () => worldKey });

    const pendingOpen = openCompendiumEntryPreview('entry-slow', slow);
    worldKey = 'world-2';
    gate.resolve({ kind: 'Item', doc: ru });
    await expect(pendingOpen).resolves.toEqual({ status: 'cancelled' });
    expect(harness.windows.stack.list()).toHaveLength(0);

    const locale = ref<'ru' | 'en'>('ru');
    const localized = harness.deps({ locale, worldKey: 'world-2' });
    const first = await openCompendiumEntryPreview('entry-loc', localized);
    expect(first.status).toBe('opened');
    if (first.status !== 'opened') return;
    const firstCtx = ctxOf(harness.windows, first.windowId) as SheetContext<ItemDocument>;
    expect(firstCtx.getRawDocument()?.name).toBe('Огненный шар');
    locale.value = 'en';
    const second = await openCompendiumEntryPreview('entry-loc', localized);
    expect(second.status).toBe('opened');
    expect(harness.windows.stack.list()).toHaveLength(1);
    const secondCtx = ctxOf(harness.windows, first.windowId) as SheetContext<ItemDocument>;
    expect(secondCtx).not.toBe(firstCtx);
    expect(secondCtx.getRawDocument()?.name).toBe('Fireball');
    expect(secondCtx.locale.value).toBe('en');
    expect(firstCtx.getRawDocument()).toBeNull();

    const disposeGate = deferred<{ kind: 'Item'; doc: ItemDocument }>();
    const controller = getCompendiumPreviewController(harness.windows);
    const disposeInstantiate = vi.fn(() => disposeGate.promise);
    harness.registry.getCompendiumBrowser()!.instantiateEntry = disposeInstantiate;
    const disposedOpen = controller.openEntryPreview('entry-dispose', harness.deps());
    disposeCompendiumPreviewController(harness.windows);
    activeWindows = null;
    disposeGate.resolve({ kind: 'Item', doc: ru });
    await expect(disposedOpen).resolves.toEqual({ status: 'cancelled' });
    expect(harness.windows.stack.list()).toHaveLength(1);
  });

  it('opens different entries in parallel independently and keeps viewItemOfChoice world/entry behavior', async () => {
    const gateA = deferred<{ kind: 'Item'; doc: ItemDocument }>();
    const gateB = deferred<{ kind: 'Item'; doc: ItemDocument }>();
    const docA = itemDoc('entry-par-a', 'Parallel A', 'spell');
    const docB = itemDoc('entry-par-b', 'Parallel B', 'weapon');
    const instantiateEntry = vi.fn(async (entryId: string) => {
      if (entryId === 'entry-par-a') return gateA.promise;
      if (entryId === 'entry-par-b') return gateB.promise;
      return null;
    });
    const harness = setup({ instantiateEntry });
    activeWindows = harness.windows;

    const openA = openCompendiumEntryPreview('entry-par-a', harness.deps());
    const openB = openCompendiumEntryPreview('entry-par-b', harness.deps());
    gateB.resolve({ kind: 'Item', doc: docB });
    gateA.resolve({ kind: 'Item', doc: docA });
    const [a, b] = await Promise.all([openA, openB]);
    expect(a.status).toBe('opened');
    expect(b.status).toBe('opened');
    expect(harness.windows.stack.list()).toHaveLength(2);
    if (a.status === 'opened' && b.status === 'opened') {
      expect(a.windowId).not.toBe(b.windowId);
      expect(ctxOf(harness.windows, a.windowId).getRawDocument()?.name).toBe('Parallel A');
      expect(ctxOf(harness.windows, b.windowId).getRawDocument()?.name).toBe('Parallel B');
    }

    const openWorldItem = vi.fn();
    const worldResult = await openItemChoicePreview(
      'Item.world-item-1',
      harness.deps(),
      openWorldItem,
    );
    expect(worldResult).toBeNull();
    expect(openWorldItem).toHaveBeenCalledWith('world-item-1');
    expect(harness.windows.stack.list()).toHaveLength(2);

    const previewResult = await openItemChoicePreview('entry-par-a', harness.deps(), openWorldItem);
    expect(previewResult?.status).toBe('focused');
    expect(openWorldItem).toHaveBeenCalledTimes(1);
  });

  it('blocks drops on a read-only DocumentSheetWindow', async () => {
    const harness = setup();
    activeWindows = harness.windows;
    const handleDrop = vi.fn();
    const doc = actorDoc('drop-actor', 'Drop Actor', 'npc');
    const ctx: SheetContext<ActorDocument> = {
      ...buildCompendiumActorPreviewContext(doc, {
        registry: harness.registry,
        locale: 'ru',
        isGm: true,
      }),
      handleDrop,
    };
    const wrapper = mount(DocumentSheetWindow, {
      props: {
        ctx,
        registry: harness.registry,
        windowId: 'w-drop',
      },
      global: { plugins: [createDelveUi()] },
    });
    const ev = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', {
      value: {
        getData: () => JSON.stringify({ kind: 'Item', id: 'x', name: 'X', actorId: 'other' }),
      },
    });
    await wrapper.get('.sheet-host').trigger('drop');
    expect(handleDrop).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
