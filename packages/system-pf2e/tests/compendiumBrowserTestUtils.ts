import { vi } from 'vitest';
import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import type { CompendiumBrowserContext, CompendiumBrowserFilter } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { PF2E_I18N_EN, PF2E_I18N_RU } from '../src/constants/index.js';
import {
  CORE_TRAIT_LABELS_RU,
  type CompendiumCategory,
  type CompendiumFacetCatalog,
  type CompendiumSearchQuery,
  type Pf2eCompendiumEntry,
} from '../src/compendium/index.js';
import { makeCompendiumEntry } from './compendiumTestFixtures.js';
import type { LazyPf2eCompendiumStore } from '../src/ui/lazyCompendiumStore.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../src/ui/i18n/pf2eUiMessages.js';
import Pf2eCompendiumBrowser from '../src/ui/Pf2eCompendiumBrowser.vue';

export function makeBrowserUi(locale: 'ru' | 'en' = 'ru') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', PF2E_I18N_RU);
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

export function makeBrowserCtx(
  locale: 'ru' | 'en' = 'ru',
  overrides: Partial<CompendiumBrowserContext> = {},
) {
  const calls = {
    importActor: vi.fn(),
    importItem: vi.fn(),
    spawnActorOnScene: vi.fn(),
    postChatCard: vi.fn(),
    openActorSheet: vi.fn(),
    openItemSheet: vi.fn(),
    close: vi.fn(),
    openEntryPreview: vi.fn<(entryId: string) => void>(),
  };
  const filterRequest = ref<CompendiumBrowserFilter | null>(null);
  const localeRef = ref<'ru' | 'en'>(locale);
  const ctx: CompendiumBrowserContext = {
    locale: localeRef,
    isGm: true,
    initialTab: 'spells',
    filterRequest,
    importActor: calls.importActor,
    importItem: calls.importItem,
    spawnActorOnScene: calls.spawnActorOnScene,
    postChatCard: calls.postChatCard,
    openActorSheet: calls.openActorSheet,
    openItemSheet: calls.openItemSheet,
    close: calls.close,
    openEntryPreview: calls.openEntryPreview,
    ...overrides,
  };
  return { ctx, calls, filterRequest, localeRef };
}

export function makeFacetCatalog(
  overrides: Partial<CompendiumFacetCatalog> = {},
): CompendiumFacetCatalog {
  return {
    totalCount: 4,
    translatedCount: 3,
    categoryCounts: { spell: 4, feat: 4, npc: 4, affliction: 0 },
    sources: ['Test Source'],
    traits: ['fire', 'cold', 'attack', 'water'],
    traitLabels: {
      ...CORE_TRAIT_LABELS_RU,
      fire: 'Огонь',
      cold: 'Холод',
      attack: 'Атака',
      water: 'Вода',
    },
    ...overrides,
  };
}

export function makeDefaultBrowserEntries(): Pf2eCompendiumEntry[] {
  return [
    makeCompendiumEntry(0, {
      id: 'spell-fire',
      category: 'spell',
      nameRu: 'Огненный шар',
      nameEn: 'Fireball',
      traits: ['fire'],
      level: 3,
    }),
    makeCompendiumEntry(1, {
      id: 'spell-cold',
      category: 'spell',
      nameRu: 'Ледяной луч',
      nameEn: 'Ray of Frost',
      traits: ['cold'],
      level: 1,
    }),
    makeCompendiumEntry(2, {
      id: 'spell-water',
      category: 'spell',
      nameRu: 'Волна воды',
      nameEn: 'Water Wave',
      traits: ['water'],
      level: 5,
    }),
  ];
}

export interface BrowserStoreOptions {
  entries?: readonly Pf2eCompendiumEntry[];
  totalMatches?: number;
  backend?: 'sqlite-fts5' | 'memory';
  runtimeMode?: 'worker' | 'inline';
  ensureLoaded?: () => Promise<{
    count: number;
    backend: 'sqlite-fts5' | 'memory';
    content: 'full' | 'core';
    runtime: 'worker' | 'inline';
  }>;
  searchEntries?: (query: CompendiumSearchQuery) => Promise<{
    entries: Pf2eCompendiumEntry[];
    totalMatches: number;
    backend: 'sqlite-fts5' | 'memory';
    elapsedMs: number;
  }>;
  getFacetCatalog?: (categories?: readonly CompendiumCategory[]) => Promise<CompendiumFacetCatalog>;
  getEntry?: (id: string) => Promise<Pf2eCompendiumEntry | null>;
}

export function makeBrowserStore(options: BrowserStoreOptions = {}) {
  const entries = [...(options.entries ?? makeDefaultBrowserEntries())];
  const totalMatches = options.totalMatches ?? entries.length;
  const backend = options.backend ?? 'memory';
  const runtimeMode = options.runtimeMode ?? 'inline';
  const searchCalls: CompendiumSearchQuery[] = [];
  const catalogCalls: Array<readonly CompendiumCategory[] | undefined> = [];
  const entryCalls: string[] = [];

  const ensureLoaded = vi.fn(
    options.ensureLoaded ??
      (async () => ({
        count: totalMatches,
        backend,
        content: 'core' as const,
        runtime: runtimeMode,
      })),
  );
  const searchEntries = vi.fn(async (query: CompendiumSearchQuery) => {
    searchCalls.push({ ...query });
    if (options.searchEntries) return options.searchEntries(query);
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 50;
    return {
      entries: entries.slice(offset, offset + limit),
      totalMatches,
      backend,
      elapsedMs: 1.5,
    };
  });
  const getFacetCatalog = vi.fn(async (categories?: readonly CompendiumCategory[]) => {
    catalogCalls.push(categories ? [...categories] : undefined);
    if (options.getFacetCatalog) return options.getFacetCatalog(categories);
    return makeFacetCatalog();
  });
  const getEntry = vi.fn(async (id: string) => {
    entryCalls.push(id);
    if (options.getEntry) return options.getEntry(id);
    return entries.find((entry) => entry.id === id) ?? null;
  });

  const store = {
    backendKind: backend,
    runtimeMode,
    ensureLoaded,
    searchEntries,
    getFacetCatalog,
    getEntry,
    instantiateEntry: vi.fn(async () => null),
    resolveUuid: vi.fn(async () => ({ status: 'missing' as const })),
  } as unknown as LazyPf2eCompendiumStore;

  return {
    store,
    ensureLoaded,
    searchEntries,
    getFacetCatalog,
    getEntry,
    searchCalls,
    catalogCalls,
    entryCalls,
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export async function settle(): Promise<void> {
  await flushPromises();
  await flushPromises();
}

export async function mountCompendiumBrowser(
  options: {
    store?: BrowserStoreOptions;
    ctx?: Partial<CompendiumBrowserContext>;
    locale?: 'ru' | 'en';
  } = {},
) {
  const locale = options.locale ?? 'ru';
  const { ctx, calls, filterRequest, localeRef } = makeBrowserCtx(locale, {
    initialTab: 'spells',
    ...options.ctx,
  });
  const storeKit = makeBrowserStore(options.store);
  const wrapper = mount(Pf2eCompendiumBrowser, {
    props: { ctx, store: storeKit.store },
    global: { plugins: [makeBrowserUi(locale)], stubs: { teleport: true } },
  });
  await settle();
  return { wrapper, ctx, calls, filterRequest, localeRef, ...storeKit };
}
