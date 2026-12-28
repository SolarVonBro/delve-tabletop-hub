// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import {
  createDocument,
  type ActorDocument,
  type ItemDocument,
  type TokenDocument,
} from '@delve/shared';
import type { CompendiumUuidCandidate, CompendiumUuidResolution } from '@delve/sdk';
import { buildEmbedItemOnTokenMutation } from './tokenActorSync';
import { createDelveUi } from '@delve/ui';
import CompendiumUuidChoiceDialog from '../components/game/CompendiumUuidChoiceDialog.vue';
import { compendiumLinkMessagesEn, compendiumLinkMessagesRu } from '../i18n/compendiumLinkMessages';
import type { DelveDragPayload } from './dragDrop';
import { CompendiumLinkController, type CompendiumLinkDeps } from './compendiumLinks';
import {
  buildResolvedCompendiumDragPayload,
  captureCanvasDropPoint,
  resolveCompendiumUuidItemDrop,
  runCompendiumUuidDrop,
  sameCompendiumDropTarget,
  sourceOfCompendiumUuidDrag,
  withCompendiumConditionValue,
  type CompendiumDropTargetSnapshot,
  type CompendiumResolvedEntry,
} from './compendiumDrop';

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

function okItem(entryId = 'entry-fireball'): CompendiumUuidResolution {
  return {
    status: 'ok',
    entryId,
    documentType: 'Item',
    matchedBy: 'name',
    packVerified: false,
  };
}

function candidate(
  entryId: string,
  name: string,
  documentType: 'Item' | 'Actor' = 'Item',
): CompendiumUuidCandidate {
  return { entryId, documentType, name };
}

function uuidPayload(
  uuid = 'Compendium.pf2e.spells-srd.Item.Fireball',
  extra: Partial<DelveDragPayload> = {},
): DelveDragPayload {
  return {
    kind: 'CompendiumUuid',
    id: uuid,
    uuid,
    name: 'Fireball',
    ...extra,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const controllers: CompendiumLinkController[] = [];
afterEach(() => {
  for (const controller of controllers) controller.dispose();
  controllers.length = 0;
});

function setup(
  overrides: {
    resolve?: (uuid: string) => Promise<CompendiumUuidResolution>;
    resolverPresent?: boolean;
  } = {},
) {
  let worldKey = 'world-1';
  const resolve = vi.fn(overrides.resolve ?? (async (_uuid: string) => okItem()));
  const preview = vi.fn(async (_entryId: string) => ({ status: 'opened' }));
  const search = vi.fn();
  const notify = vi.fn();
  let present = overrides.resolverPresent !== false;
  const controller = new CompendiumLinkController();
  controllers.push(controller);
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

function targetSnapshot(overrides: Partial<CompendiumDropTargetSnapshot> = {}) {
  return {
    worldKey: 'world-1',
    sceneId: 'scene-1',
    targetId: 'actor:hero-1',
    open: true,
    exists: true,
    canEdit: true,
    ...overrides,
  };
}

function dropHarness(
  h: ReturnType<typeof setup>,
  options: {
    payload?: DelveDragPayload;
    initial?: CompendiumDropTargetSnapshot;
    current?: () => CompendiumDropTargetSnapshot;
    accepts?: (entry: CompendiumResolvedEntry) => boolean;
  } = {},
) {
  const world = { actors: [] as string[], items: [] as string[], mutations: 0 };
  let initial = options.initial ?? targetSnapshot();
  let current = options.current ?? (() => initial);
  const apply = vi.fn((entry: CompendiumResolvedEntry) => {
    world.mutations += 1;
    world.items.push(`${entry.entryId}:${entry.documentType}`);
  });
  const onUnsupportedTarget = vi.fn();
  const payload = options.payload ?? uuidPayload();
  const run = () =>
    runCompendiumUuidDrop(h.controller, h.deps(), {
      payload,
      target: 'actor:hero-1',
      accepts: options.accepts,
      validate: (_target, entry) =>
        sameCompendiumDropTarget(initial, current()) &&
        (entry.documentType === 'Item' || entry.documentType === 'Actor'),
      apply,
      onUnsupportedTarget,
    });
  return {
    world,
    apply,
    onUnsupportedTarget,
    run,
    setInitial: (next: CompendiumDropTargetSnapshot) => {
      initial = next;
    },
    setCurrent: (next: () => CompendiumDropTargetSnapshot) => {
      current = next;
    },
  };
}

describe('compendium UUID drop resolution', () => {
  it('resolves the untouched full UUID once and hands the internal entry to the existing drop handler', async () => {
    const h = setup({ resolve: async () => okItem('fvtt-feat-shield-block') });
    const harness = dropHarness(h, {
      payload: uuidPayload('Compendium.pf2e.feats-srd.Item.Shield Block', {
        name: 'Блок щитом',
        // Untrusted id/documentType/slug/name/source must not be used as proof.
        id: 'feats-srd',
        documentType: 'Actor',
        slug: 'forged-slug',
      }),
    });
    await expect(harness.run()).resolves.toBe('applied');
    expect(h.resolve).toHaveBeenCalledTimes(1);
    expect(h.resolve).toHaveBeenCalledWith('Compendium.pf2e.feats-srd.Item.Shield Block');
    expect(harness.apply).toHaveBeenCalledTimes(1);
    expect(harness.apply).toHaveBeenCalledWith(
      { entryId: 'fvtt-feat-shield-block', documentType: 'Item' },
      {
        uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
        name: 'Блок щитом',
        conditionValue: null,
      },
      'actor:hero-1',
    );
    expect(harness.world).toEqual({
      actors: [],
      items: ['fvtt-feat-shield-block:Item'],
      mutations: 1,
    });
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.preview).not.toHaveBeenCalled();
    expect(h.search).not.toHaveBeenCalled();
  });

  it('returns failed for each unsuccessful resolver status with exactly one notice and no mutation', async () => {
    const cases: Array<{
      name: string;
      resolve?: (uuid: string) => Promise<CompendiumUuidResolution>;
      resolverPresent?: boolean;
      message: string;
      tone: string;
    }> = [
      {
        name: 'missing',
        resolve: async () => ({ status: 'missing' }),
        message: MESSAGES.missing,
        tone: 'info',
      },
      {
        name: 'unsupported',
        resolve: async () => ({ status: 'unsupported' }),
        message: MESSAGES.unsupported,
        tone: 'warning',
      },
      {
        name: 'invalid',
        resolve: async () => ({ status: 'invalid' }),
        message: MESSAGES.invalid,
        tone: 'warning',
      },
      {
        name: 'unavailable',
        resolve: async () => ({ status: 'unavailable' }),
        message: MESSAGES.unavailable,
        tone: 'danger',
      },
      {
        name: 'unavailable rejection',
        resolve: async () => {
          throw new Error('network');
        },
        message: MESSAGES.unavailable,
        tone: 'danger',
      },
      {
        name: 'unavailable without resolver',
        resolverPresent: false,
        message: MESSAGES.unavailable,
        tone: 'danger',
      },
      {
        name: 'ambiguous empty',
        resolve: async () => ({ status: 'ambiguous', candidates: [] }),
        message: MESSAGES.ambiguousEmpty,
        tone: 'warning',
      },
    ];
    for (const testCase of cases) {
      const h = setup({
        ...(testCase.resolve ? { resolve: testCase.resolve } : {}),
        resolverPresent: testCase.resolverPresent ?? true,
      });
      const harness = dropHarness(h);
      await expect(harness.run(), testCase.name).resolves.toBe('failed');
      expect(harness.apply, testCase.name).not.toHaveBeenCalled();
      expect(harness.world.mutations, testCase.name).toBe(0);
      expect(h.notify, testCase.name).toHaveBeenCalledTimes(1);
      expect(h.notify, testCase.name).toHaveBeenCalledWith(testCase.message, testCase.tone);
      expect(h.search, testCase.name).not.toHaveBeenCalled();
      expect(h.preview, testCase.name).not.toHaveBeenCalled();
      expect(h.controller.choices.value, testCase.name).toEqual([]);
    }
  });

  it('rejects a non-compendium or empty UUID as invalid without calling the resolver or touching world documents', async () => {
    for (const uuid of ['', '   ', 'Item.world-sword', 'Actor.hero-1', 'JournalEntry.log-1']) {
      const h = setup();
      const harness = dropHarness(h, { payload: uuidPayload(uuid) });
      await expect(harness.run()).resolves.toBe('failed');
      expect(h.resolve).not.toHaveBeenCalled();
      expect(h.notify).toHaveBeenCalledTimes(1);
      expect(h.notify).toHaveBeenCalledWith(MESSAGES.invalid, 'warning');
      expect(harness.apply).not.toHaveBeenCalled();
      expect(harness.world.mutations).toBe(0);
    }
  });

  it('does not resolve a direct CompendiumEntry again', async () => {
    const h = setup();
    const payload: DelveDragPayload = {
      kind: 'CompendiumEntry',
      id: 'fvtt-feat-shield-block',
      name: 'Shield Block',
      documentType: 'Item',
      itemType: 'feat',
    };
    const result = await runCompendiumUuidDrop(h.controller, h.deps(), {
      payload,
      target: 'target',
      validate: () => true,
      apply: vi.fn(),
    });
    expect(result).toBe('not-uuid');
    expect(h.resolve).not.toHaveBeenCalled();
  });

  it('cancels a drop whose target no longer accepts this document type and notifies once', async () => {
    const h = setup({
      resolve: async () => ({
        status: 'ok',
        entryId: 'goblin',
        documentType: 'Actor',
        matchedBy: 'name',
        packVerified: false,
      }),
    });
    const harness = dropHarness(h, {
      accepts: (entry) => entry.documentType === 'Item',
    });
    await expect(harness.run()).resolves.toBe('failed');
    expect(harness.onUnsupportedTarget).toHaveBeenCalledTimes(1);
    expect(harness.apply).not.toHaveBeenCalled();
    expect(harness.world.mutations).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
  });
});

describe('compendium UUID drop target context', () => {
  it('revalidates target identity, world, scene, existence and rights after waiting', () => {
    const base = targetSnapshot();
    expect(sameCompendiumDropTarget(base, { ...base })).toBe(true);
    for (const [name, current] of [
      ['missing target', { ...base, exists: false }],
      ['closed sheet', { ...base, open: false }],
      ['world changed', { ...base, worldKey: 'world-2' }],
      ['scene changed', { ...base, sceneId: 'scene-2' }],
      ['ownership revoked', { ...base, canEdit: false }],
      ['different actor due to selection change', { ...base, targetId: 'actor:hero-2' }],
    ] as const) {
      expect(sameCompendiumDropTarget(base, current), name).toBe(false);
    }
  });

  it('never applies a drop after its target was closed, deleted, switched or lost rights', async () => {
    const changes: Array<
      [string, (initial: CompendiumDropTargetSnapshot) => CompendiumDropTargetSnapshot]
    > = [
      ['closed sheet', (s) => ({ ...s, open: false })],
      ['deleted actor/token', (s) => ({ ...s, exists: false })],
      ['world changed', (s) => ({ ...s, worldKey: 'world-2' })],
      ['scene changed', (s) => ({ ...s, sceneId: 'scene-2' })],
      ['ownership revoked', (s) => ({ ...s, canEdit: false })],
      ['selection moved to another actor', (s) => ({ ...s, targetId: 'actor:hero-2' })],
    ];
    for (const [name, mutate] of changes) {
      const gate = deferred<CompendiumUuidResolution>();
      const h = setup({ resolve: () => gate.promise });
      const initial = targetSnapshot();
      const harness = dropHarness(h, {
        initial,
        current: () => mutate(initial),
      });
      const pending = harness.run();
      gate.resolve(okItem());
      await expect(pending, name).resolves.toBe('cancelled');
      expect(harness.apply, name).not.toHaveBeenCalled();
      expect(harness.world.mutations, name).toBe(0);
      expect(h.notify, name).not.toHaveBeenCalled();
    }
  });

  it('cancels on a world switch while the resolver is pending or the chooser is open', async () => {
    const gate = deferred<CompendiumUuidResolution>();
    const pendingHarness = setup({ resolve: () => gate.promise });
    const harness = dropHarness(pendingHarness);
    const pending = harness.run();
    pendingHarness.setWorld('world-2');
    gate.resolve(okItem());
    await expect(pending).resolves.toBe('cancelled');
    expect(harness.apply).not.toHaveBeenCalled();
    expect(pendingHarness.notify).not.toHaveBeenCalled();

    const candidates = [candidate('entry-a', 'Same'), candidate('entry-b', 'Same')];
    const choiceHarness = setup({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    const drop = dropHarness(choiceHarness);
    const choicePending = drop.run();
    await vi.waitFor(() => expect(choiceHarness.controller.choices.value).toHaveLength(1));
    const choice = choiceHarness.controller.choices.value[0]!;
    choiceHarness.setWorld('world-2');
    await choiceHarness.controller.choose(choice.id, candidates[1]!, choiceHarness.deps());
    await expect(choicePending).resolves.toBe('cancelled');
    expect(drop.apply).not.toHaveBeenCalled();
    expect(choiceHarness.preview).not.toHaveBeenCalled();
  });

  it('resolves the same UUID independently for parallel drops and keeps each target context', async () => {
    const gates: Array<ReturnType<typeof deferred<CompendiumUuidResolution>>> = [];
    const h = setup({
      resolve: () => {
        const gate = deferred<CompendiumUuidResolution>();
        gates.push(gate);
        return gate.promise;
      },
    });
    const world = [] as string[];
    const first = runCompendiumUuidDrop(h.controller, h.deps(), {
      payload: uuidPayload('Compendium.pf2e.spells-srd.Item.Fireball', { name: 'First' }),
      target: { targetId: 'actor:one' },
      validate: () => true,
      apply: (entry, source, target) => {
        world.push(`${source.name}:${entry.entryId}:${target.targetId}`);
      },
    });
    const second = runCompendiumUuidDrop(h.controller, h.deps(), {
      payload: uuidPayload('Compendium.pf2e.spells-srd.Item.Fireball', { name: 'Second' }),
      target: { targetId: 'actor:two' },
      validate: () => true,
      apply: (entry, source, target) => {
        world.push(`${source.name}:${entry.entryId}:${target.targetId}`);
      },
    });
    expect(h.resolve).toHaveBeenCalledTimes(2);
    expect(gates).toHaveLength(2);
    // Resolve in reverse order: each operation keeps its own target context.
    gates[1]!.resolve(okItem('entry-second'));
    await expect(second).resolves.toBe('applied');
    expect(world).toEqual(['Second:entry-second:actor:two']);
    gates[0]!.resolve(okItem('entry-first'));
    await expect(first).resolves.toBe('applied');
    expect(world).toEqual(['Second:entry-second:actor:two', 'First:entry-first:actor:one']);
  });

  it('cancels pending drops when the link controller is disposed', async () => {
    const candidates = [candidate('a', 'Same'), candidate('b', 'Same')];
    const h = setup({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    const harness = dropHarness(h);
    const pending = harness.run();
    await vi.waitFor(() => expect(h.controller.choices.value).toHaveLength(1));
    h.controller.dispose();
    await expect(pending).resolves.toBe('cancelled');
    expect(h.controller.choices.value).toEqual([]);
    expect(harness.apply).not.toHaveBeenCalled();
    expect(harness.world.mutations).toBe(0);
  });
});

describe('canvas compendium drop coordinates', () => {
  it('captures an independent world point at drop time without converting again later', () => {
    const mutable = { x: 0, y: 0 };
    const screenToWorld = vi.fn((x: number, y: number) => {
      mutable.x = x / 2 + 10;
      mutable.y = y / 2 + 20;
      return mutable;
    });
    const engine = { camera: { screenToWorld } };
    const point = captureCanvasDropPoint(engine, 100, 60);
    expect(screenToWorld).toHaveBeenCalledTimes(1);
    expect(screenToWorld).toHaveBeenCalledWith(100, 60);
    expect(point).toEqual({ x: 60, y: 50 });

    // Camera movement/zoom after the drop cannot change the captured point value.
    screenToWorld.mockImplementation(() => ({ x: 999, y: -999 }));
    mutable.x = 500;
    mutable.y = 500;
    expect(point).toEqual({ x: 60, y: 50 });
    expect(screenToWorld).toHaveBeenCalledTimes(1);
  });
});

describe('compendium UUID item drop for item sheets', () => {
  const fullUuid = 'Compendium.pf2e.equipment-srd.Item.elixirAAAAAAAAAA';
  const potion = (): ItemDocument =>
    createDocument('Item', {
      name: 'Elixir of Life',
      type: 'consumable',
      flags: { core: { sourceId: 'Compendium.pf2e.other-pack.Item.old' } },
    });

  it('returns a transient item that keeps the exact original UUID and pack', async () => {
    const h = setup({ resolve: async () => okItem('fvtt-elixirAAAAAAAAAA') });
    const source = potion();
    const instantiate = vi.fn(async () => source);
    const onUnsupportedTarget = vi.fn();
    const item = await resolveCompendiumUuidItemDrop(h.controller, h.deps(), {
      payload: uuidPayload(fullUuid, { name: 'Elixir of Life' }),
      validate: () => true,
      instantiate,
      onUnsupportedTarget,
    });
    expect(instantiate).toHaveBeenCalledWith('fvtt-elixirAAAAAAAAAA');
    expect(item?.name).toBe('Elixir of Life');
    expect(item?.flags).toMatchObject({ core: { sourceId: fullUuid } });
    // The resolved document is separate and the transient source is not mutated.
    expect(item).not.toBe(source);
    expect(source.flags).toMatchObject({
      core: { sourceId: 'Compendium.pf2e.other-pack.Item.old' },
    });
    expect(h.notify).not.toHaveBeenCalled();
    expect(onUnsupportedTarget).not.toHaveBeenCalled();
  });

  it('applies the existing condition label value to a resolved condition', async () => {
    const h = setup({ resolve: async () => okItem('fvtt-frightened') });
    const condition = createDocument('Item', {
      name: 'Frightened',
      type: 'condition',
      system: { value: { isValued: false, value: null } },
    });
    const item = await resolveCompendiumUuidItemDrop(h.controller, h.deps(), {
      payload: uuidPayload('Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL', {
        name: 'Frightened 2',
        conditionValue: 2,
      }),
      validate: () => true,
      instantiate: async () => condition,
    });
    expect(item?.system).toMatchObject({ value: { isValued: true, value: 2 } });
    expect(item?.flags).toMatchObject({
      core: { sourceId: 'Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL' },
    });
  });

  it('uses the standard notices for missing, unsupported and unsupported target documents', async () => {
    for (const [status, message, tone] of [
      ['missing', MESSAGES.missing, 'info'],
      ['unsupported', MESSAGES.unsupported, 'warning'],
      ['invalid', MESSAGES.invalid, 'warning'],
    ] as const) {
      const h = setup({ resolve: async () => ({ status }) });
      const instantiate = vi.fn(async () => potion());
      const item = await resolveCompendiumUuidItemDrop(h.controller, h.deps(), {
        payload: uuidPayload(fullUuid),
        validate: () => true,
        instantiate,
      });
      expect(item).toBeNull();
      expect(instantiate).not.toHaveBeenCalled();
      expect(h.notify).toHaveBeenCalledWith(message, tone);
    }

    const h = setup({
      resolve: async () => ({
        status: 'ok',
        entryId: 'goblin',
        documentType: 'Actor',
        matchedBy: 'name',
        packVerified: false,
      }),
    });
    const onUnsupportedTarget = vi.fn();
    const item = await resolveCompendiumUuidItemDrop(h.controller, h.deps(), {
      payload: uuidPayload(fullUuid),
      validate: () => true,
      instantiate: async () => potion(),
      onUnsupportedTarget,
    });
    expect(item).toBeNull();
    expect(onUnsupportedTarget).toHaveBeenCalledTimes(1);
  });

  it('lets the ambiguous chooser pick an item, preview without applying, and cancel without changes', async () => {
    const candidates = [
      candidate('elixir-a', 'Elixir of Life'),
      candidate('elixir-b', 'Elixir of Life'),
    ];
    const h = setup({ resolve: async () => ({ status: 'ambiguous', candidates }) });
    const instantiate = vi.fn(async (entryId: string) =>
      createDocument('Item', { name: `Made ${entryId}`, type: 'consumable' }),
    );
    const pending = resolveCompendiumUuidItemDrop(h.controller, h.deps(), {
      payload: uuidPayload(fullUuid),
      validate: () => true,
      instantiate,
    });
    await vi.waitFor(() => expect(h.controller.choices.value).toHaveLength(1));
    const choice = h.controller.choices.value[0]!;
    expect(choice.intent).toBe('drop');
    await h.controller.preview(choice.id, candidates[0]!, h.deps());
    expect(h.preview).toHaveBeenCalledWith('elixir-a');
    expect(instantiate).not.toHaveBeenCalled();
    await h.controller.choose(choice.id, candidates[1]!, h.deps());
    const item = await pending;
    expect(instantiate).toHaveBeenCalledWith('elixir-b');
    expect(item?.name).toBe('Made elixir-b');

    const cancelSetup = setup({ resolve: async () => ({ status: 'ambiguous', candidates }) });
    const cancelInstantiate = vi.fn(async () => potion());
    const cancelled = resolveCompendiumUuidItemDrop(cancelSetup.controller, cancelSetup.deps(), {
      payload: uuidPayload(fullUuid),
      validate: () => true,
      instantiate: cancelInstantiate,
    });
    await vi.waitFor(() => expect(cancelSetup.controller.choices.value).toHaveLength(1));
    const cancelChoice = cancelSetup.controller.choices.value[0]!;
    cancelSetup.controller.dismiss(cancelChoice.id);
    expect(await cancelled).toBeNull();
    expect(cancelInstantiate).not.toHaveBeenCalled();
  });

  it('rechecks the target sheet after the entry was instantiated', async () => {
    const h = setup({ resolve: async () => okItem('fvtt-elixirAAAAAAAAAA') });
    let valid = true;
    const instantiate = vi.fn(async () => {
      valid = false;
      return potion();
    });
    const item = await resolveCompendiumUuidItemDrop(h.controller, h.deps(), {
      payload: uuidPayload(fullUuid),
      validate: () => valid,
      instantiate,
    });
    expect(instantiate).toHaveBeenCalledTimes(1);
    expect(item).toBeNull();

    const invalidH = setup({ resolve: async () => okItem('fvtt-elixirAAAAAAAAAA') });
    const never = vi.fn(async () => potion());
    const rejected = await resolveCompendiumUuidItemDrop(invalidH.controller, invalidH.deps(), {
      payload: uuidPayload(fullUuid),
      validate: () => false,
      instantiate: never,
    });
    expect(rejected).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });
});

describe('ambiguous compendium UUID drops', () => {
  it('picks the second candidate for the drop, keeps preview passive and applies only once', async () => {
    const candidates = [candidate('feat-1', 'Shield Block'), candidate('feat-2', 'Shield Block')];
    const h = setup({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    const harness = dropHarness(h, {
      payload: uuidPayload('Compendium.pf2e.feats-srd.Item.Shield Block', {
        name: 'Блок щитом',
      }),
    });
    const pending = harness.run();
    await vi.waitFor(() => expect(h.controller.choices.value).toHaveLength(1));
    const choice = h.controller.choices.value[0]!;
    expect(choice.intent).toBe('drop');
    expect(choice.candidates).toEqual(candidates);
    expect(h.preview).not.toHaveBeenCalled();
    expect(h.search).not.toHaveBeenCalled();
    expect(harness.apply).not.toHaveBeenCalled();

    // Preview opens the read-only preview and does not confirm the drop.
    await h.controller.preview(choice.id, candidates[0]!, h.deps());
    expect(h.preview).toHaveBeenCalledWith('feat-1');
    expect(h.controller.choices.value).toHaveLength(1);
    expect(harness.apply).not.toHaveBeenCalled();
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    // Picking the second candidate continues the original drop with its entry id.
    await h.controller.choose(choice.id, candidates[1]!, h.deps());
    await expect(pending).resolves.toBe('applied');
    expect(harness.apply).toHaveBeenCalledTimes(1);
    expect(harness.apply.mock.calls[0]![0]).toEqual({
      entryId: 'feat-2',
      documentType: 'Item',
    });
    expect(h.preview).toHaveBeenCalledTimes(1);
    expect(h.search).not.toHaveBeenCalled();
    expect(h.controller.choices.value).toEqual([]);

    // A repeated pick or preview after the choice is gone does nothing.
    await h.controller.choose(choice.id, candidates[0]!, h.deps());
    await h.controller.preview(choice.id, candidates[0]!, h.deps());
    expect(harness.apply).toHaveBeenCalledTimes(1);
    expect(h.preview).toHaveBeenCalledTimes(1);
  });

  it('cancels on dismiss without preview, search, import or mutation', async () => {
    const candidates = [candidate('feat-1', 'Shield Block'), candidate('feat-2', 'Shield Block')];
    const h = setup({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    const harness = dropHarness(h);
    const pending = harness.run();
    await vi.waitFor(() => expect(h.controller.choices.value).toHaveLength(1));
    const choice = h.controller.choices.value[0]!;
    h.controller.dismiss(choice.id);
    await expect(pending).resolves.toBe('cancelled');
    expect(harness.apply).not.toHaveBeenCalled();
    expect(harness.world.mutations).toBe(0);
    expect(h.preview).not.toHaveBeenCalled();
    expect(h.search).not.toHaveBeenCalled();
    expect(h.controller.choices.value).toEqual([]);
  });

  it('only applies an ambiguous choice when the candidate is still offered and valid', async () => {
    const candidates = [candidate('feat-1', 'Shield Block'), candidate('feat-2', 'Shield Block')];
    const h = setup({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    const harness = dropHarness(h);
    const pending = harness.run();
    await vi.waitFor(() => expect(h.controller.choices.value).toHaveLength(1));
    const choice = h.controller.choices.value[0]!;
    await h.controller.choose(choice.id, candidate('unknown', 'Other'), h.deps());
    // Invalid candidate does not close the choice.
    expect(h.controller.choices.value).toHaveLength(1);
    await h.controller.choose(
      choice.id,
      { ...candidates[1]!, documentType: 'Scene' as 'Item' },
      h.deps(),
    );
    await expect(pending).resolves.toBe('failed');
    expect(harness.apply).not.toHaveBeenCalled();
    expect(h.controller.choices.value).toEqual([]);
  });
});

describe('resolved compendium payload shape', () => {
  it('closes an ambiguous drop choice from Escape and pick through the real dialog', async () => {
    const ui = createDelveUi();
    ui.i18n.registerMessages('ru', compendiumLinkMessagesRu);
    ui.i18n.registerMessages('en', compendiumLinkMessagesEn);
    ui.i18n.setLocale('en');
    const candidates = [candidate('feat-1', 'Shield Block'), candidate('feat-2', 'Shield Block')];
    const h = setup({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    const harness = dropHarness(h);
    const pending = harness.run();
    await vi.waitFor(() => expect(h.controller.choices.value).toHaveLength(1));
    const choice = h.controller.choices.value[0]!;
    const wrapper = mount(CompendiumUuidChoiceDialog, {
      props: { candidates: choice.candidates },
      global: { plugins: [ui], stubs: { Teleport: true } },
      attrs: {
        onPick: (picked: CompendiumUuidCandidate) => {
          void h.controller.choose(choice.id, picked, h.deps());
        },
        onPreview: (picked: CompendiumUuidCandidate) => {
          void h.controller.preview(choice.id, picked, h.deps());
        },
        onClose: () => h.controller.dismiss(choice.id),
      },
    });

    // The preview button opens the read-only preview and leaves the drop pending.
    await wrapper.get('[data-testid="compendium-uuid-preview"]').trigger('click');
    expect(h.preview).toHaveBeenCalledWith('feat-1');
    expect(harness.apply).not.toHaveBeenCalled();
    expect(h.controller.choices.value).toHaveLength(1);

    // Escape cancels without importing, changing data or searching.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextTick();
    await expect(pending).resolves.toBe('cancelled');
    expect(harness.apply).not.toHaveBeenCalled();
    expect(harness.world.mutations).toBe(0);
    expect(h.search).not.toHaveBeenCalled();
    expect(h.controller.choices.value).toEqual([]);
    wrapper.unmount();
  });

  it('picks the second candidate from the real dialog and continues the original drop', async () => {
    const ui = createDelveUi();
    ui.i18n.registerMessages('ru', compendiumLinkMessagesRu);
    ui.i18n.registerMessages('en', compendiumLinkMessagesEn);
    ui.i18n.setLocale('en');
    const candidates = [candidate('feat-1', 'Shield Block'), candidate('feat-2', 'Shield Block')];
    const h = setup({
      resolve: async () => ({ status: 'ambiguous', candidates }),
    });
    const harness = dropHarness(h);
    const pending = harness.run();
    await vi.waitFor(() => expect(h.controller.choices.value).toHaveLength(1));
    const choice = h.controller.choices.value[0]!;
    const wrapper = mount(CompendiumUuidChoiceDialog, {
      props: { candidates: choice.candidates },
      global: { plugins: [ui], stubs: { Teleport: true } },
      attrs: {
        onPick: (picked: CompendiumUuidCandidate) => {
          void h.controller.choose(choice.id, picked, h.deps());
        },
        onPreview: (picked: CompendiumUuidCandidate) => {
          void h.controller.preview(choice.id, picked, h.deps());
        },
        onClose: () => h.controller.dismiss(choice.id),
      },
    });
    const rows = wrapper.findAll('[data-testid="compendium-uuid-candidate"]');
    await rows[1]!.trigger('click');
    await expect(pending).resolves.toBe('applied');
    expect(harness.apply).toHaveBeenCalledTimes(1);
    expect(harness.apply.mock.calls[0]![0]).toEqual({
      entryId: 'feat-2',
      documentType: 'Item',
    });
    expect(h.preview).not.toHaveBeenCalled();
    expect(harness.world.mutations).toBe(1);
    wrapper.unmount();
  });

  it('builds a clean internal CompendiumEntry payload and keeps only the existing numeric condition value', () => {
    const source = sourceOfCompendiumUuidDrag(
      uuidPayload('Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL', {
        name: 'Frightened 2',
        conditionValue: 2,
        actorId: 'forged-actor',
        tokenId: 'forged-token',
        itemId: 'forged-item',
        slug: 'forged-slug',
        packId: 'forged-pack',
      }),
    );
    expect(source).toEqual({
      uuid: 'Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL',
      name: 'Frightened 2',
      conditionValue: 2,
    });
    expect(
      buildResolvedCompendiumDragPayload(
        { entryId: 'fvtt-TBSHQspnbcqxsmjL', documentType: 'Item' },
        source,
      ),
    ).toEqual({
      kind: 'CompendiumEntry',
      id: 'fvtt-TBSHQspnbcqxsmjL',
      name: 'Frightened 2',
      documentType: 'Item',
      fromCompendium: true,
      conditionValue: 2,
    });
  });

  it('applies a condition number only to a resolved condition document and keeps its own slug', () => {
    const frightened = {
      id: 'fvtt-TBSHQspnbcqxsmjL',
      name: 'Frightened',
      type: 'condition',
      system: { slug: 'frightened', value: { isValued: true, value: 1 }, active: true },
    } as unknown as ItemDocument;
    const valued = withCompendiumConditionValue(frightened, 3);
    expect(valued.system).toMatchObject({
      slug: 'frightened',
      value: { isValued: true, value: 3 },
    });
    expect(withCompendiumConditionValue(frightened, null).system).toMatchObject({
      slug: 'frightened',
      value: { isValued: true, value: 1 },
    });
    const prone = {
      id: 'fvtt-j91X7x0XSomq8d60',
      name: 'Prone',
      type: 'condition',
      system: { slug: 'prone', value: { isValued: false, value: null }, active: true },
    } as unknown as ItemDocument;
    expect(withCompendiumConditionValue(prone, null).system).toMatchObject({
      slug: 'prone',
      value: { isValued: false, value: null },
    });
    const sword = {
      id: 'sword',
      name: 'Longsword',
      type: 'weapon',
      system: { slug: 'longsword' },
    } as unknown as ItemDocument;
    expect(withCompendiumConditionValue(sword, 2)).toBe(sword);

    // The existing token condition path uses the resolved document slug and numeric value.
    const token = {
      id: 'token-1',
      actorId: 'actor-1',
      actorLink: true,
      statusEffects: [],
      delta: {},
      name: 'Hero',
    } as unknown as TokenDocument;
    const actor = {
      id: 'actor-1',
      name: 'Hero',
      items: [],
      system: { conditions: {} },
    } as unknown as ActorDocument;
    const mutation = buildEmbedItemOnTokenMutation(token, actor, valued);
    expect(mutation.target).toBe('actor');
    if (mutation.target === 'actor') {
      expect(mutation.systemPatch.conditions).toEqual({ frightened: 3 });
      expect(mutation.statusEffects).toEqual(['frightened:3']);
      expect(mutation.itemsPatch).toEqual([]);
    }
    // Applying the same condition again updates the value rather than duplicating an item.
    const repeated = buildEmbedItemOnTokenMutation(token, actor, valued);
    expect(repeated.target).toBe('actor');
    if (repeated.target === 'actor') {
      expect(repeated.itemsPatch).toEqual([]);
      expect(repeated.statusEffects).toEqual(['frightened:3']);
    }
  });

  it('ignores a non-positive condition number and keeps a direct resolved CompendiumEntry free of UUID fields', () => {
    const payload = uuidPayload('Compendium.pf2e.spells-srd.Item.Fireball', {
      conditionValue: -1,
    });
    const source = sourceOfCompendiumUuidDrag(payload);
    expect(source.conditionValue).toBeNull();
    const internal = buildResolvedCompendiumDragPayload(
      { entryId: 'fvtt-fireball', documentType: 'Item' },
      source,
    );
    expect(internal).toEqual({
      kind: 'CompendiumEntry',
      id: 'fvtt-fireball',
      name: 'Fireball',
      documentType: 'Item',
      fromCompendium: true,
    });
    expect('uuid' in internal).toBe(false);
    expect('slug' in internal).toBe(false);
    expect('actorId' in internal).toBe(false);
  });
});
