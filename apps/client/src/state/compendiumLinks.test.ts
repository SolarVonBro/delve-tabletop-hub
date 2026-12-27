// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import { ExtensionRegistry, type CompendiumUuidCandidate, type CompendiumUuidResolution } from '@delve/sdk';
import {
  DuiEnrichedText,
  createDelveI18n,
  createWindowManager,
  provideEnricherHandlers,
  type WindowManager,
} from '@delve/ui';
import {
  CompendiumLinkController,
  classifyUuidReference,
  compendiumSearchQuery,
  routeUuidLink,
  type CompendiumLinkDeps,
  type WorldUuidHandlers,
} from './compendiumLinks';
import {
  disposeCompendiumPreviewController,
  openCompendiumEntryPreview,
  type CompendiumPreviewDeps,
} from './compendiumPreview';

/* eslint-disable vue/one-component-per-file -- test sheets, browser and host doubles */
const StubSheet = defineComponent({ name: 'StubSheet', setup: () => () => h('div') });
const StubBrowser = defineComponent({ name: 'StubBrowser', setup: () => () => h('div') });

const MESSAGES = {
  missing: 'Missing entry',
  unsupported: 'Unsupported link',
  invalid: 'Invalid link',
  unavailable: 'Unavailable',
  searchCompendium: 'Search compendium',
  retry: 'Retry',
  ambiguousEmpty: 'Ambiguous empty',
  loadError: 'Preview load error',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function candidate(entryId: string, name: string, extra: Partial<CompendiumUuidCandidate> = {}): CompendiumUuidCandidate {
  return { entryId, documentType: 'Item', name, ...extra };
}

function okItem(entryId: string, extra: Partial<Extract<CompendiumUuidResolution, { status: 'ok' }>> = {}) {
  return {
    status: 'ok' as const,
    entryId,
    documentType: 'Item' as const,
    matchedBy: 'name' as const,
    packVerified: true,
    ...extra,
  };
}

function worldHandlers(overrides: Partial<WorldUuidHandlers> = {}) {
  return {
    openActor: vi.fn(() => true),
    openItem: vi.fn(() => true),
    openEmbeddedItem: vi.fn(() => true),
    openJournal: vi.fn(() => true),
    openScene: vi.fn(() => true),
    openMacro: vi.fn(() => true),
    openLegacyShortLink: vi.fn(() => true),
    ...overrides,
  };
}

function setupLinkHarness(overrides: {
  resolve?: (uuid: string) => Promise<CompendiumUuidResolution>;
  resolverPresent?: boolean;
  openEntryPreview?: (entryId: string) => Promise<unknown> | void;
} = {}) {
  let worldKey = 'world-1';
  const resolve = vi.fn(
    overrides.resolve ?? (async (_uuid: string) => okItem('entry-item')),
  );
  const preview = vi.fn(
    overrides.openEntryPreview ?? (async (_entryId: string) => ({ status: 'opened' })),
  );
  const search = vi.fn();
  const notify = vi.fn();
  let present = overrides.resolverPresent !== false;
  const controller = new CompendiumLinkController();
  const deps = (extra: Partial<CompendiumLinkDeps> = {}): CompendiumLinkDeps => ({
    browser: () => (present ? { resolveUuid: resolve } : { id: 'legacy-browser' }),
    openEntryPreview: preview,
    openCompendium: search,
    notify,
    messages: MESSAGES,
    worldKey: () => worldKey,
    ...extra,
  });
  return {
    controller,
    resolve,
    preview,
    search,
    notify,
    deps,
    setWorld: (key: string) => {
      worldKey = key;
    },
    setResolverPresent: (value: boolean) => {
      present = value;
    },
  };
}

let activeWindows: WindowManager[] = [];
let activeControllers: CompendiumLinkController[] = [];
afterEach(() => {
  for (const controller of activeControllers) controller.dispose();
  activeControllers = [];
  for (const windows of activeWindows) disposeCompendiumPreviewController(windows);
  activeWindows = [];
});

describe('compendium UUID link routing', () => {
  it('routes every Compendium UUID to the resolver branch without touching world handlers', () => {
    const handlers = worldHandlers();
    for (const uuid of [
      'Compendium.pf2e.feats-srd.Item.Shield Block',
      'Compendium.pf2e.bestiary.Actor.Goblin',
      'Compendium.pf2e.spells-srd.Item.abcdefghijklmnop',
      'slug:feat:shield-block',
      'abcdefghijklmnop',
    ]) {
      expect(routeUuidLink(uuid, handlers)).toBe('compendium');
      expect(classifyUuidReference(uuid)).toEqual({ kind: 'compendium' });
    }
    for (const handler of Object.values(handlers)) expect(handler).not.toHaveBeenCalled();
  });

  it('keeps a compendium UUID out of matching world Actor, Item and Journal ids', () => {
    const handlers = worldHandlers();
    const uuid = 'Compendium.pf2e.feats-srd.Item.sharedId';
    expect(routeUuidLink(uuid, handlers)).toBe('compendium');
    expect(handlers.openActor).not.toHaveBeenCalled();
    expect(handlers.openItem).not.toHaveBeenCalled();
    expect(handlers.openJournal).not.toHaveBeenCalled();
  });

  it('an explicit world type never opens a different type whose id matches', () => {
    const handlers = worldHandlers({ openItem: vi.fn(() => false) });
    expect(routeUuidLink('Item.actorId', handlers)).toBe('unresolved');
    expect(handlers.openItem).toHaveBeenCalledWith('actorId');
    expect(handlers.openActor).not.toHaveBeenCalled();
    expect(handlers.openJournal).not.toHaveBeenCalled();

    const journalHandlers = worldHandlers({ openJournal: vi.fn(() => false) });
    expect(routeUuidLink('JournalEntry.itemId', journalHandlers)).toBe('unresolved');
    expect(journalHandlers.openJournal).toHaveBeenCalledWith('itemId');
    expect(journalHandlers.openItem).not.toHaveBeenCalled();
    expect(journalHandlers.openActor).not.toHaveBeenCalled();

    const pageHandlers = worldHandlers();
    expect(routeUuidLink('JournalEntryPage.page1', pageHandlers)).toBe('unresolved');
    for (const handler of Object.values(pageHandlers)) expect(handler).not.toHaveBeenCalled();
  });

  it('preserves all world document UUID forms and local short links', () => {
    const actor = worldHandlers();
    expect(routeUuidLink('Actor.hero1', actor)).toBe('opened');
    expect(actor.openActor).toHaveBeenCalledWith('hero1');
    expect(actor.openItem).not.toHaveBeenCalled();

    const item = worldHandlers();
    expect(routeUuidLink('Item.sword1', item)).toBe('opened');
    expect(item.openItem).toHaveBeenCalledWith('sword1');
    expect(item.openActor).not.toHaveBeenCalled();

    const embeddedActor = worldHandlers();
    expect(routeUuidLink('Actor.hero1.Item.sword1', embeddedActor)).toBe('opened');
    expect(embeddedActor.openEmbeddedItem).toHaveBeenCalledWith('Actor', 'hero1', 'sword1');

    const embeddedToken = worldHandlers();
    expect(routeUuidLink('Token.token1.Item.sword1', embeddedToken)).toBe('opened');
    expect(embeddedToken.openEmbeddedItem).toHaveBeenCalledWith('Token', 'token1', 'sword1');

    const journal = worldHandlers();
    expect(routeUuidLink('JournalEntry.journal1', journal)).toBe('opened');
    expect(journal.openJournal).toHaveBeenCalledWith('journal1');

    const scene = worldHandlers();
    expect(routeUuidLink('Scene.scene1', scene)).toBe('opened');
    expect(scene.openScene).toHaveBeenCalledWith('scene1');

    const macro = worldHandlers();
    expect(routeUuidLink('Macro.macro1', macro)).toBe('opened');
    expect(macro.openMacro).toHaveBeenCalledWith('macro1');

    const legacy = worldHandlers();
    expect(routeUuidLink('fireball', legacy)).toBe('opened');
    expect(legacy.openLegacyShortLink).toHaveBeenCalledWith('fireball');
    expect(legacy.openActor).not.toHaveBeenCalled();
  });

  it('builds readable manual-search text and never falls back to a technical id', () => {
    expect(compendiumSearchQuery('Compendium.pf2e.spells-srd.Item.Missing Spell', '')).toBe(
      'Missing Spell',
    );
    expect(
      compendiumSearchQuery('Compendium.pf2e.spells-srd.Item.abcdefghijklmnop', 'Огненный шар'),
    ).toBe('Огненный шар');
    expect(compendiumSearchQuery('Compendium.pf2e.spells-srd.Item.abcdefghijklmnop', '')).toBe('');
    expect(compendiumSearchQuery('slug:feat:shield-block', '')).toBe('shield block');
    expect(compendiumSearchQuery('Compendium.pf2e.spells-srd.Item.Prestidigitation', '')).toBe(
      'Prestidigitation',
    );
  });
});

describe('compendium link resolution outcomes', () => {
  it('opens an Item and an Actor preview from ok without search, import or warnings', async () => {
    const item = setupLinkHarness({ resolve: vi.fn(async () => okItem('fireball')) });
    await item.controller.handle('Compendium.pf2e.spells-srd.Item.Fireball', 'Огненный шар', item.deps());
    expect(item.resolve).toHaveBeenCalledWith('Compendium.pf2e.spells-srd.Item.Fireball');
    expect(item.preview).toHaveBeenCalledWith('fireball');
    expect(item.search).not.toHaveBeenCalled();
    expect(item.notify).not.toHaveBeenCalled();
    expect(item.controller.choices.value).toEqual([]);

    const actor = setupLinkHarness({
      resolve: async () => ({
        status: 'ok',
        entryId: 'goblin',
        documentType: 'Actor',
        matchedBy: 'pack-id',
        packVerified: false,
      }),
    });
    await actor.controller.handle('Compendium.pf2e.bestiary.Actor.goblin', '', actor.deps());
    expect(actor.preview).toHaveBeenCalledWith('goblin');
    expect(actor.notify).not.toHaveBeenCalled();
    expect(actor.search).not.toHaveBeenCalled();
  });

  it('keeps custom labels out of resolution and uses them for manual search', async () => {
    const resolve = vi.fn(async (): Promise<CompendiumUuidResolution> => ({ status: 'missing' }));
    const harness = setupLinkHarness({ resolve });
    await harness.controller.handle(
      'Compendium.pf2e.spells-srd.Item.abcdefghijklmnop',
      'Огненный шар',
      harness.deps(),
    );
    expect(harness.resolve).toHaveBeenCalledWith('Compendium.pf2e.spells-srd.Item.abcdefghijklmnop');
    expect(harness.notify).toHaveBeenCalledWith(MESSAGES.missing, 'info', {
      label: MESSAGES.searchCompendium,
      onSelect: expect.any(Function),
    });
    expect(harness.search).not.toHaveBeenCalled();
    const action = harness.notify.mock.calls[0]![2] as { onSelect: () => void };
    action.onSelect();
    expect(harness.search).toHaveBeenCalledWith({ text: 'Огненный шар' });
  });

  it('shows a choice for ambiguous candidates without opening or searching automatically', async () => {
    const candidates = [
      candidate('feat-1', 'Shield Block', { altName: 'Блок щитом', source: 'Player Core', level: 1 }),
      candidate('feat-2', 'Shield Block', { altName: 'Блок щитом', source: 'Player Core', level: 1 }),
    ];
    const harness = setupLinkHarness({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    await harness.controller.handle(
      'Compendium.pf2e.feats-srd.Item.Shield Block',
      'Блок щитом',
      harness.deps(),
    );
    expect(harness.preview).not.toHaveBeenCalled();
    expect(harness.search).not.toHaveBeenCalled();
    expect(harness.controller.choices.value).toHaveLength(1);
    expect(harness.controller.choices.value[0]?.candidates).toEqual(candidates);

    const choice = harness.controller.choices.value[0]!;
    await harness.controller.choose(choice.id, candidates[1]!, harness.deps());
    expect(harness.preview).toHaveBeenCalledWith('feat-2');
    expect(harness.controller.choices.value).toEqual([]);
  });

  it('offers explicit confirmation for an ambiguous result with one candidate', async () => {
    const only = candidate('only', 'Unique Entry');
    const harness = setupLinkHarness({
      resolve: async () => ({ status: 'ambiguous', candidates: [only] }),
    });
    await harness.controller.handle('Compendium.pf2e.spells-srd.Item.unique', '', harness.deps());
    expect(harness.preview).not.toHaveBeenCalled();
    expect(harness.controller.choices.value).toHaveLength(1);
    expect(harness.controller.choices.value[0]?.candidates).toEqual([only]);
    const choice = harness.controller.choices.value[0]!;
    await harness.controller.choose(choice.id, only, harness.deps());
    expect(harness.preview).toHaveBeenCalledWith('only');
  });

  it('does not show an empty dialog and offers manual search for empty ambiguous candidates', async () => {
    const harness = setupLinkHarness({
      resolve: async () => ({ status: 'ambiguous', candidates: [] }),
    });
    await harness.controller.handle(
      'Compendium.pf2e.spells-srd.Item.Missing Spell',
      '',
      harness.deps(),
    );
    expect(harness.controller.choices.value).toEqual([]);
    expect(harness.preview).not.toHaveBeenCalled();
    expect(harness.notify).toHaveBeenCalledWith(MESSAGES.ambiguousEmpty, 'warning', {
      label: MESSAGES.searchCompendium,
      onSelect: expect.any(Function),
    });
    expect(harness.search).not.toHaveBeenCalled();
    const action = harness.notify.mock.calls[0]![2] as { onSelect: () => void };
    action.onSelect();
    expect(harness.search).toHaveBeenCalledWith({ text: 'Missing Spell' });
  });

  it('keeps missing, unsupported, invalid and unavailable outcomes separate', async () => {
    const missing = setupLinkHarness({ resolve: async () => ({ status: 'missing' }) });
    await missing.controller.handle('Compendium.pf2e.spells-srd.Item.Gone', '', missing.deps());
    expect(missing.notify).toHaveBeenCalledWith(MESSAGES.missing, 'info', expect.anything());
    expect(missing.search).not.toHaveBeenCalled();
    expect(missing.preview).not.toHaveBeenCalled();

    for (const [status, message] of [
      ['unsupported', MESSAGES.unsupported],
      ['invalid', MESSAGES.invalid],
    ] as const) {
      const harness = setupLinkHarness({ resolve: async () => ({ status }) });
      await harness.controller.handle('Compendium.pf2e.pack.JournalEntryPage.p1', '', harness.deps());
      expect(harness.notify).toHaveBeenCalledWith(message, 'warning');
      expect(harness.search).not.toHaveBeenCalled();
      expect(harness.preview).not.toHaveBeenCalled();
    }

    const unavailable = setupLinkHarness({
      resolve: async () => ({ status: 'unavailable' }),
    });
    await unavailable.controller.handle(
      'Compendium.pf2e.spells-srd.Item.Retry',
      '',
      unavailable.deps(),
    );
    expect(unavailable.notify).toHaveBeenCalledWith(MESSAGES.unavailable, 'danger', {
      label: MESSAGES.retry,
      onSelect: expect.any(Function),
    });
    expect(unavailable.preview).not.toHaveBeenCalled();
  });

  it('retries once from the unavailable notice and clears pending state after an error', async () => {
    const harness = setupLinkHarness({
      resolve: vi.fn(async () => ({ status: 'unavailable' as const })),
    });
    await harness.controller.handle('Compendium.pf2e.spells-srd.Item.Retry', '', harness.deps());
    expect(harness.resolve).toHaveBeenCalledTimes(1);
    harness.resolve.mockResolvedValueOnce(okItem('retried'));
    const action = harness.notify.mock.calls[0]![2] as { onSelect: () => void };
    action.onSelect();
    await vi.waitFor(() => expect(harness.preview).toHaveBeenCalledWith('retried'));
    expect(harness.resolve).toHaveBeenCalledTimes(2);
  });

  it('keeps the legacy search behavior when resolveUuid is not implemented', async () => {
    const harness = setupLinkHarness({ resolverPresent: false });
    await harness.controller.handle(
      'Compendium.pf2e.spells-srd.Item.Огненный шар',
      'Огненный шар',
      harness.deps(),
    );
    expect(harness.preview).not.toHaveBeenCalled();
    expect(harness.notify).not.toHaveBeenCalled();
    expect(harness.search).toHaveBeenCalledWith({ text: 'Огненный шар' });

    const rejected = setupLinkHarness({
      resolverPresent: false,
      resolve: async () => ({ status: 'missing' }),
    });
    rejected.setResolverPresent(true);
    rejected.resolve.mockRejectedValueOnce(new Error('network'));
    await expect(
      rejected.controller.handle('Compendium.pf2e.spells-srd.Item.X', '', rejected.deps()),
    ).resolves.toBeUndefined();
    expect(rejected.notify).toHaveBeenCalledWith(MESSAGES.unavailable, 'danger', expect.anything());
    expect(rejected.search).not.toHaveBeenCalled();
  });

  it('handles preview load errors separately without double notifications or unhandled rejections', async () => {
    const notify = vi.fn();
    const openEntryPreview = vi.fn(async () => {
      notify('preview load error', 'danger');
      return { status: 'error' };
    });
    const harness = setupLinkHarness({ openEntryPreview });
    harness.notify.mockImplementation(notify);
    await harness.controller.handle('Compendium.pf2e.spells-srd.Item.Broken', '', harness.deps());
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('preview load error', 'danger');

    const rejecting = setupLinkHarness({
      openEntryPreview: () => Promise.reject(new Error('open failed')),
    });
    await expect(
      rejecting.controller.handle('Compendium.pf2e.spells-srd.Item.Broken', '', rejecting.deps()),
    ).resolves.toBeUndefined();
    expect(rejecting.notify).toHaveBeenCalledTimes(1);
    expect(rejecting.notify).toHaveBeenCalledWith('Preview load error', 'danger');
  });
});

describe('compendium link concurrency and cancellation', () => {
  it('deduplicates repeated clicks on one UUID and opens once', async () => {
    const gate = deferred<CompendiumUuidResolution>();
    const resolve = vi.fn(() => gate.promise);
    const harness = setupLinkHarness({ resolve });
    const first = harness.controller.handle(
      'Compendium.pf2e.spells-srd.Item.Fireball',
      'Огненный шар',
      harness.deps(),
    );
    const second = harness.controller.handle(
      'Compendium.pf2e.spells-srd.Item.Fireball',
      'Огненный шар',
      harness.deps(),
    );
    expect(second).toBe(first);
    expect(resolve).toHaveBeenCalledTimes(1);
    gate.resolve(okItem('fireball'));
    await Promise.all([first, second]);
    expect(harness.preview).toHaveBeenCalledTimes(1);
    expect(harness.preview).toHaveBeenCalledWith('fireball');
  });

  it('does not duplicate the choice dialog for a repeated ambiguous click', async () => {
    const candidates = [candidate('a', 'Same'), candidate('b', 'Same')];
    const harness = setupLinkHarness({
      resolve: vi.fn(async () => ({ status: 'ambiguous' as const, candidates })),
    });
    await harness.controller.handle('Compendium.pf2e.pack.Item.Same', '', harness.deps());
    await harness.controller.handle('Compendium.pf2e.pack.Item.Same', '', harness.deps());
    expect(harness.resolve).toHaveBeenCalledTimes(1);
    expect(harness.controller.choices.value).toHaveLength(1);
  });

  it('opens different UUIDs in parallel independently', async () => {
    const pending = new Map<string, (value: CompendiumUuidResolution) => void>();
    const resolve = vi.fn(
      (uuid: string) => new Promise<CompendiumUuidResolution>((res) => pending.set(uuid, res)),
    );
    const harness = setupLinkHarness({ resolve });
    const uuidA = 'Compendium.pf2e.pack.Item.A';
    const uuidB = 'Compendium.pf2e.pack.Item.B';
    const first = harness.controller.handle(uuidA, 'A', harness.deps());
    const second = harness.controller.handle(uuidB, 'B', harness.deps());
    expect(harness.resolve).toHaveBeenCalledTimes(2);
    pending.get(uuidB)!(okItem('entry-b'));
    await second;
    expect(harness.preview).toHaveBeenCalledWith('entry-b');
    pending.get(uuidA)!(okItem('entry-a'));
    await first;
    expect(harness.preview).toHaveBeenCalledWith('entry-a');
    expect(harness.preview.mock.calls.map(([id]) => id)).toEqual(['entry-b', 'entry-a']);
  });

  it('ignores stale answers after a world switch and lets the new world resolve the same UUID', async () => {
    const gate = deferred<CompendiumUuidResolution>();
    const resolve = vi.fn(async (): Promise<CompendiumUuidResolution> => gate.promise);
    const harness = setupLinkHarness({ resolve });
    const stale = harness.controller.handle(
      'Compendium.pf2e.pack.Item.Fireball',
      'Огненный шар',
      harness.deps(),
    );
    harness.setWorld('world-2');
    gate.resolve(okItem('old-world-entry'));
    await stale;
    expect(harness.preview).not.toHaveBeenCalled();
    expect(harness.controller.choices.value).toEqual([]);
    expect(harness.notify).not.toHaveBeenCalled();

    harness.resolve.mockResolvedValueOnce(okItem('new-world-entry'));
    await harness.controller.handle(
      'Compendium.pf2e.pack.Item.Fireball',
      'Огненный шар',
      harness.deps(),
    );
    expect(harness.preview).toHaveBeenCalledWith('new-world-entry');
  });

  it('drops stale choices and pending operations on world change and dispose', async () => {
    const candidates = [candidate('a', 'Same')];
    const harness = setupLinkHarness({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    await harness.controller.handle('Compendium.pf2e.pack.Item.Same', '', harness.deps());
    const choice = harness.controller.choices.value[0]!;
    harness.setWorld('world-2');
    await harness.controller.choose(choice.id, candidates[0]!, harness.deps());
    expect(harness.preview).not.toHaveBeenCalled();

    harness.setWorld('world-1');
    const gate = deferred<CompendiumUuidResolution>();
    const resolve = vi.fn(() => gate.promise);
    const next = setupLinkHarness({ resolve });
    const pending = next.controller.handle('Compendium.pf2e.pack.Item.X', '', next.deps());
    next.controller.dispose();
    gate.resolve(okItem('entry-x'));
    await pending;
    expect(next.preview).not.toHaveBeenCalled();
    expect(next.controller.choices.value).toEqual([]);
  });

  it('supports canceling a choice without opening anything', async () => {
    const candidates = [candidate('a', 'Same'), candidate('b', 'Same')];
    const harness = setupLinkHarness({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    await harness.controller.handle('Compendium.pf2e.pack.Item.Same', '', harness.deps());
    const choice = harness.controller.choices.value[0]!;
    harness.controller.dismiss(choice.id);
    expect(harness.controller.choices.value).toEqual([]);
    expect(harness.preview).not.toHaveBeenCalled();
    await harness.controller.choose(choice.id, candidates[0]!, harness.deps());
    expect(harness.preview).not.toHaveBeenCalled();
  });
});

describe('compendium link text integration', () => {
  it('resolves only on click, once per click, and leaves other links untouched', async () => {
    const harness = setupLinkHarness({
      resolve: async () => okItem('fireball'),
    });
    activeControllers.push(harness.controller);
    const onUuidListener = vi.fn();
    const Host = defineComponent({
      setup() {
        provideEnricherHandlers({
          onUuid: (uuid, label) => {
            void harness.controller.handle(uuid, label, harness.deps());
          },
        });
        return () =>
          h(DuiEnrichedText, {
            content:
              '@UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Огненный шар} ' +
              '@UUID[Compendium.pf2e.conditions.Item.Prone]{Распластанность}',
            onUuid: onUuidListener,
          });
      },
    });
    const wrapper = mount(Host);
    expect(harness.resolve).not.toHaveBeenCalled();
    expect(wrapper.findAll('.delve-uuid-link')).toHaveLength(2);
    await wrapper.findAll('.delve-uuid-link')[0]!.trigger('click');
    await vi.waitFor(() => expect(harness.preview).toHaveBeenCalledWith('fireball'));
    expect(harness.resolve).toHaveBeenCalledTimes(1);
    expect(onUuidListener).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('nested and cyclic preview links open read-only windows without importing documents', async () => {
    const entries = new Map<string, { kind: 'Item'; doc: ItemDocument }>();
    for (const [entryId, name] of [
      ['entry-a', 'A'],
      ['entry-b', 'B'],
    ] as const) {
      entries.set(entryId, {
        kind: 'Item',
        doc: createDocument('Item', {
          id: `tmp-${entryId}`,
          name,
          type: 'spell',
          system: { slug: entryId },
        }),
      });
    }
    const registry = new ExtensionRegistry();
    registry.registerDataPipeline('test', {
      prepareItemData: (item: ItemDocument) => item,
      prepareActorData: (actor: ActorDocument) => actor,
    });
    registry.registerSheet('test', {
      id: 'test-item-sheet',
      documentType: 'Item',
      label: 'Item',
      isDefault: true,
      component: StubSheet,
    });
    const resolveUuid = vi.fn(async (uuid: string): Promise<CompendiumUuidResolution> => {
      if (uuid.endsWith('.A')) return okItem('entry-a');
      if (uuid.endsWith('.B')) return okItem('entry-b');
      return { status: 'missing' };
    });
    const instantiateEntry = vi.fn(async (entryId: string) => entries.get(entryId) ?? null);
    registry.registerCompendiumBrowser('test', {
      id: 'pf2e',
      label: 'PF2e',
      component: StubBrowser,
      resolveUuid,
      instantiateEntry,
    });
    const windows = createWindowManager({
      workArea: { x: 0, y: 0, width: 1366, height: 768 },
      storage: null,
    });
    activeWindows.push(windows);
    const i18n = createDelveI18n({ locale: 'ru' });
    i18n.registerMessages('ru', { sheets: { title: 'Лист: {name}' } });
    const previewNotify = vi.fn();
    const previewDeps = (overrides: Partial<CompendiumPreviewDeps> = {}): CompendiumPreviewDeps => ({
      registry,
      windows,
      locale: 'ru',
      isGm: false,
      i18n,
      systemId: 'pf2e',
      worldKey: () => 'world-1',
      notify: previewNotify,
      messages: { unavailable: 'unavailable', missing: 'missing', loadError: 'load error' },
      ...overrides,
    });
    const world = { actors: [] as string[], items: [] as string[], mutations: 0 };
    const search = vi.fn();
    const notify = vi.fn();
    const controller = new CompendiumLinkController();
    activeControllers.push(controller);
    const deps = (): CompendiumLinkDeps => ({
      browser: () => registry.getCompendiumBrowser(),
      openEntryPreview: (entryId) => openCompendiumEntryPreview(entryId, previewDeps()),
      openCompendium: search,
      notify,
      messages: MESSAGES,
      worldKey: () => 'world-1',
    });

    await controller.handle('Compendium.pf2e.pack.Item.A', 'A', deps());
    await controller.handle('Compendium.pf2e.pack.Item.B', 'B', deps());
    expect(windows.stack.list()).toHaveLength(2);
    expect(search).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(previewNotify).not.toHaveBeenCalled();

    // Opening A again from B focuses the existing read-only window.
    await controller.handle('Compendium.pf2e.pack.Item.A', 'A', deps());
    expect(windows.stack.list()).toHaveLength(2);
    expect(windows.stack.top()?.id).toContain('compendium:pf2e:Item:entry-a');
    expect(instantiateEntry).toHaveBeenCalledTimes(2);
    expect(resolveUuid).toHaveBeenCalledTimes(3);
    expect(world).toEqual({ actors: [], items: [], mutations: 0 });
    for (const { doc } of entries.values()) {
      expect(doc.id).toMatch(/^tmp-entry-/);
    }
  });
});
