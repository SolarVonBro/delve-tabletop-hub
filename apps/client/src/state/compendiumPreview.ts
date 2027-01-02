import { OWNERSHIP_LEVELS } from '@delve/shared';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  CompendiumBrowserFilter,
  ExtensionRegistry,
  SheetContext,
  SystemCompendiumBrowserRegistration,
} from '@delve/sdk';
import { createDelveI18n } from '@delve/ui';
import type { DelveI18n, WindowManager } from '@delve/ui';
import { openDocumentSheetWindow } from '../components/windows';

export type CompendiumPreviewLocale = 'ru' | 'en' | { readonly value: 'ru' | 'en' };
export type CompendiumPreviewFlag = boolean | (() => boolean);

export interface CompendiumPreviewMessages {
  readonly unavailable: string;
  readonly missing: string;
  readonly loadError: string;
}

export interface CompendiumPreviewDeps {
  readonly registry: ExtensionRegistry;
  readonly windows: WindowManager;
  readonly locale: CompendiumPreviewLocale;
  readonly isGm: CompendiumPreviewFlag;
  readonly i18n?: Pick<DelveI18n, 't'>;
  /** System id used in the stable window identity (`pf2e`). */
  readonly systemId?: string | (() => string);
  /** Changes when the active world changes: older asynchronous requests must not open. */
  readonly worldKey?: string | (() => string);
  readonly notify?: (message: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  readonly messages?: Partial<CompendiumPreviewMessages>;
  readonly imageUrl?: (src: string) => string;
  readonly showImage?: (image: { src: string; title: string }) => void;
  readonly getWorldTime?: () => number;
  readonly getSystemSetting?: <T = unknown>(key: string) => T | undefined;
  readonly openCompendium?: (filter?: CompendiumBrowserFilter) => void;
}

export type CompendiumPreviewResult =
  | {
      readonly status: 'opened';
      readonly windowId: string;
      readonly entryId: string;
      readonly documentType: 'Actor' | 'Item';
    }
  | {
      readonly status: 'focused';
      readonly windowId: string;
      readonly entryId: string;
      readonly documentType: 'Actor' | 'Item';
    }
  | { readonly status: 'missing' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'cancelled' }
  | { readonly status: 'error'; readonly error: unknown };

export interface CompendiumPreviewContextOptions {
  readonly registry: ExtensionRegistry;
  readonly locale: CompendiumPreviewLocale;
  readonly isGm: boolean;
  /** Temporary parent actor for an embedded item; never an actor of the world. */
  readonly parentActor?: ActorDocument | null;
  readonly imageUrl?: (src: string) => string;
  readonly showImage?: (image: { src: string; title: string }) => void;
  readonly getWorldTime?: () => number;
  readonly getSystemSetting?: <T = unknown>(key: string) => T | undefined;
  readonly openCompendium?: (filter?: CompendiumBrowserFilter) => void;
  readonly openEmbeddedItem?: (item: ItemDocument, parentActor: ActorDocument) => void;
}

const releases = new WeakMap<SheetContext, () => void>();

function resolveLocale(locale: CompendiumPreviewLocale): 'ru' | 'en' {
  const value = typeof locale === 'string' ? locale : locale.value;
  return value === 'en' ? 'en' : 'ru';
}

function resolveFlag(flag: CompendiumPreviewFlag): boolean {
  return typeof flag === 'function' ? flag() : flag;
}

function resolveText(value: string | (() => string) | undefined): string | undefined {
  return typeof value === 'function' ? value() : value;
}

let fallbackI18n: Pick<DelveI18n, 't'> | null = null;
function i18nOf(deps: CompendiumPreviewDeps): Pick<DelveI18n, 't'> {
  return deps.i18n ?? (fallbackI18n ??= createDelveI18n());
}

function noop(..._args: unknown[]): void {
  // A required SheetContext method that the preview does not grant.
}

function itemInPreviewActor(
  registry: ExtensionRegistry,
  actor: ActorDocument,
  itemId: string,
): ItemDocument | null {
  const own = actor.items.find((it) => it.id === itemId);
  if (own) return own;
  return registry.getActorItems()?.findNested?.(actor.items, itemId) ?? null;
}

function previewLocaleView(options: CompendiumPreviewContextOptions): {
  readonly value: 'ru' | 'en';
} {
  return {
    get value(): 'ru' | 'en' {
      return resolveLocale(options.locale);
    },
  };
}

function previewRevision(): { readonly value: number } {
  return { value: 0 };
}

/** Sheet context of a temporary compendium Item: read-only, no world collection or side effect. */
export function buildCompendiumItemPreviewContext(
  initial: ItemDocument,
  options: CompendiumPreviewContextOptions,
): SheetContext<ItemDocument> {
  let raw: ItemDocument | null = initial;
  const owner: ActorDocument | null = options.parentActor ?? null;
  let parent: ActorDocument | null = owner;
  let parentContext: SheetContext<ActorDocument> | null = null;
  const parentSheet = (): SheetContext<ActorDocument> => {
    parentContext ??= buildCompendiumActorPreviewContext(owner!, options);
    return parentContext;
  };
  const ctx: SheetContext<ItemDocument> = {
    documentType: 'Item',
    parentActorId: parent?.id ?? null,
    getDocument: () => {
      if (!raw) return null;
      return options.registry.runPrepareItemData(raw, parent);
    },
    getRawDocument: () => raw,
    revision: previewRevision(),
    isGm: options.isGm,
    permission: OWNERSHIP_LEVELS.OBSERVER,
    editable: false,
    isLimited: false,
    isCompendiumPreview: true,
    locale: previewLocaleView(options),
    updateDocument: noop,
    addEmbeddedItem: noop,
    updateEmbeddedItem: noop,
    deleteEmbeddedItem: noop,
    roll: noop,
    postChatCard: noop,
    openItemSheet: (item) => {
      if (!parent || !raw) return;
      const temp = itemInPreviewActor(options.registry, parent, item.id);
      if (temp) options.openEmbeddedItem?.(temp, parent);
    },
    openPrototypeTokenConfig: noop,
    openOwnership: noop,
    openCompendium: (filter) => options.openCompendium?.(filter),
    getWorldActors: () => [],
    getWorldItems: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: noop,
    handleDrop: noop,
    getExtraTabs: () => options.registry.getSheetTabs('Item'),
    ...(owner ? { ownerSheet: parentSheet } : {}),
    ...(options.imageUrl ? { imageUrl: options.imageUrl } : {}),
    ...(options.showImage ? { showImage: options.showImage } : {}),
    ...(options.getWorldTime ? { getWorldTime: options.getWorldTime } : {}),
    ...(options.getSystemSetting ? { getSystemSetting: options.getSystemSetting } : {}),
  };
  releases.set(ctx, () => {
    raw = null;
    parent = null;
    if (parentContext) releaseCompendiumPreviewContext(parentContext);
    parentContext = null;
  });
  return ctx;
}

/** Sheet context of a temporary compendium Actor: read-only, no world collection or side effect. */
export function buildCompendiumActorPreviewContext(
  initial: ActorDocument,
  options: CompendiumPreviewContextOptions,
): SheetContext<ActorDocument> {
  let raw: ActorDocument | null = initial;
  const ctx: SheetContext<ActorDocument> = {
    documentType: 'Actor',
    getDocument: () => {
      if (!raw) return null;
      return options.registry.runPrepareActorData(raw);
    },
    getRawDocument: () => raw,
    revision: previewRevision(),
    isGm: options.isGm,
    permission: OWNERSHIP_LEVELS.OBSERVER,
    editable: false,
    isLimited: false,
    isCompendiumPreview: true,
    locale: previewLocaleView(options),
    updateDocument: noop,
    addEmbeddedItem: noop,
    updateEmbeddedItem: noop,
    deleteEmbeddedItem: noop,
    roll: noop,
    postChatCard: noop,
    openItemSheet: (item) => {
      if (!raw) return;
      const temp = itemInPreviewActor(options.registry, raw, item.id);
      if (temp) options.openEmbeddedItem?.(temp, raw);
    },
    openPrototypeTokenConfig: noop,
    openOwnership: noop,
    openCompendium: (filter) => options.openCompendium?.(filter),
    getWorldActors: () => [],
    getWorldItems: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: noop,
    handleDrop: noop,
    getExtraTabs: () => options.registry.getSheetTabs('Actor'),
    ...(options.imageUrl ? { imageUrl: options.imageUrl } : {}),
    ...(options.showImage ? { showImage: options.showImage } : {}),
    ...(options.getWorldTime ? { getWorldTime: options.getWorldTime } : {}),
    ...(options.getSystemSetting ? { getSystemSetting: options.getSystemSetting } : {}),
  };
  releases.set(ctx, () => {
    raw = null;
  });
  return ctx;
}

/** Drops the references held by a preview context once its window is closed. */
export function releaseCompendiumPreviewContext(ctx: SheetContext | null | undefined): void {
  if (!ctx) return;
  const release = releases.get(ctx);
  if (!release) return;
  releases.delete(ctx);
  release();
}

/** Stable identity of a compendium document, independent of the generated temporary ULID. */
export function compendiumPreviewDocumentId(
  systemId: string,
  documentType: 'Actor' | 'Item',
  entryId: string,
): string {
  return `compendium:${systemId}:${documentType}:${entryId}`;
}

/** Stable identity of an embedded Item that belongs to a temporary compendium Actor. */
export function compendiumEmbeddedItemDocumentId(
  systemId: string,
  parentEntryId: string,
  itemId: string,
): string {
  return `compendium:${systemId}:Actor:${parentEntryId}:Item:${itemId}`;
}

export function compendiumSheetWindowId(
  documentType: 'Actor' | 'Item',
  documentId: string,
): string {
  return `sheet:${documentType}:${documentId}`;
}

interface PreviewSession {
  readonly windowId: string;
  readonly entryKey: string;
  readonly documentType: 'Actor' | 'Item';
  readonly locale: 'ru' | 'en';
  readonly worldKey: string;
  readonly release: () => void;
  released: boolean;
}

interface PendingOpen {
  readonly promise: Promise<CompendiumPreviewResult>;
  readonly locale: 'ru' | 'en';
  readonly worldKey: string;
  readonly sequence: number;
}

function notifyOf(
  deps: CompendiumPreviewDeps,
  kind: keyof CompendiumPreviewMessages,
  tone: 'info' | 'warning' | 'danger',
): void {
  const message = deps.messages?.[kind];
  if (message) deps.notify?.(message, tone);
}

function releaseSessionValue(session: PreviewSession): void {
  if (session.released) return;
  session.released = true;
  session.release();
}

/**
 * Client-side read-only preview controller. It instantiates a temporary document through the
 * registered system browser, builds an isolated SheetContext and reuses the existing windows.
 */
export class CompendiumPreviewController {
  private readonly sessions = new Map<string, PreviewSession>();
  private readonly sessionsByEntry = new Map<string, PreviewSession>();
  private readonly pending = new Map<string, PendingOpen>();
  private readonly sequences = new Map<string, number>();
  private readonly offStackChange: () => void;
  private disposed = false;

  constructor(private readonly windows: WindowManager) {
    this.offStackChange = windows.stack.onChange(() => this.releaseClosedSessions());
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  openEntryPreview(entryId: string, deps: CompendiumPreviewDeps): Promise<CompendiumPreviewResult> {
    if (this.disposed) return Promise.resolve({ status: 'cancelled' });
    const browser = deps.registry.getCompendiumBrowser();
    if (!browser || typeof browser.instantiateEntry !== 'function') {
      notifyOf(deps, 'unavailable', 'warning');
      return Promise.resolve({ status: 'unavailable' });
    }
    if (!entryId) {
      notifyOf(deps, 'missing', 'info');
      return Promise.resolve({ status: 'missing' });
    }
    const locale = resolveLocale(deps.locale);
    const worldKey = resolveText(deps.worldKey) ?? '';
    const systemId = resolveText(deps.systemId) ?? browser.id;
    const entryKey = `${systemId}:${entryId}`;

    const existing = this.sessionsByEntry.get(entryKey);
    if (
      existing &&
      existing.locale === locale &&
      existing.worldKey === worldKey &&
      this.windows.stack.get(existing.windowId)
    ) {
      this.windows.stack.focus(existing.windowId);
      return Promise.resolve({
        status: 'focused',
        windowId: existing.windowId,
        entryId,
        documentType: existing.documentType,
      });
    }

    const inFlight = this.pending.get(entryKey);
    if (inFlight && inFlight.locale === locale && inFlight.worldKey === worldKey) {
      return inFlight.promise;
    }

    const sequence = (this.sequences.get(entryKey) ?? 0) + 1;
    this.sequences.set(entryKey, sequence);
    const promise = this.loadAndOpen(entryId, deps, browser, {
      locale,
      worldKey,
      systemId,
      entryKey,
      sequence,
    });
    const pending: PendingOpen = { promise, locale, worldKey, sequence };
    this.pending.set(entryKey, pending);
    const clear = (): void => {
      if (this.pending.get(entryKey)?.sequence === sequence) this.pending.delete(entryKey);
    };
    void promise.then(clear, clear);
    return promise;
  }

  private async loadAndOpen(
    entryId: string,
    deps: CompendiumPreviewDeps,
    browser: SystemCompendiumBrowserRegistration,
    context: {
      locale: 'ru' | 'en';
      worldKey: string;
      systemId: string;
      entryKey: string;
      sequence: number;
    },
  ): Promise<CompendiumPreviewResult> {
    try {
      const found = await browser.instantiateEntry?.(entryId, context.locale);
      const isStale =
        this.disposed ||
        this.sequences.get(context.entryKey) !== context.sequence ||
        (resolveText(deps.worldKey) ?? '') !== context.worldKey;
      if (isStale) return { status: 'cancelled' };
      if (!found) {
        notifyOf(deps, 'missing', 'info');
        return { status: 'missing' };
      }
      if (!found.doc) {
        notifyOf(deps, 'unavailable', 'warning');
        return { status: 'unavailable' };
      }
      const subtype = found.doc.type;
      const registration = deps.registry.resolveSheet(found.kind, subtype);
      if (!registration?.component) {
        notifyOf(deps, 'unavailable', 'warning');
        return { status: 'unavailable' };
      }

      const documentId = compendiumPreviewDocumentId(context.systemId, found.kind, entryId);
      const windowId = compendiumSheetWindowId(found.kind, documentId);
      const env = this.contextOptions(deps, context.systemId, entryId, context.worldKey);
      const ctx: SheetContext<ActorDocument | ItemDocument> =
        found.kind === 'Actor'
          ? buildCompendiumActorPreviewContext(found.doc, env)
          : buildCompendiumItemPreviewContext(found.doc, env);
      return this.openWindow({
        deps,
        ctx,
        documentType: found.kind,
        subtype,
        documentName: found.doc.name,
        documentId,
        windowId,
        entryKey: context.entryKey,
        entryId,
        locale: context.locale,
        worldKey: context.worldKey,
      });
    } catch (error) {
      if (
        this.disposed ||
        this.sequences.get(context.entryKey) !== context.sequence ||
        (resolveText(deps.worldKey) ?? '') !== context.worldKey
      ) {
        return { status: 'cancelled' };
      }
      notifyOf(deps, 'loadError', 'danger');
      return { status: 'error', error };
    }
  }

  private openEmbeddedItem(
    parent: {
      readonly systemId: string;
      readonly parentEntryId: string;
      readonly worldKey: string;
      readonly deps: CompendiumPreviewDeps;
      readonly locale: 'ru' | 'en';
    },
    item: ItemDocument,
    parentActor: ActorDocument,
  ): void {
    if (this.disposed) return;
    const deps = parent.deps;
    if ((resolveText(deps.worldKey) ?? '') !== parent.worldKey) return;
    const documentId = compendiumEmbeddedItemDocumentId(
      parent.systemId,
      parent.parentEntryId,
      item.id,
    );
    const windowId = compendiumSheetWindowId('Item', documentId);
    if (!deps.registry.resolveSheet('Item', item.type)?.component) return;
    const ctx = buildCompendiumItemPreviewContext(item, {
      ...this.contextOptions(deps, parent.systemId, parent.parentEntryId, parent.worldKey),
      parentActor,
    });
    const entryKey = `${parent.systemId}:Actor:${parent.parentEntryId}:Item:${item.id}`;
    this.openWindow({
      deps,
      ctx,
      documentType: 'Item',
      subtype: item.type,
      documentName: item.name,
      documentId,
      windowId,
      entryKey,
      entryId: parent.parentEntryId,
      locale: parent.locale,
      worldKey: parent.worldKey,
    });
  }

  private contextOptions(
    deps: CompendiumPreviewDeps,
    systemId: string,
    parentEntryId: string,
    worldKey: string,
  ): CompendiumPreviewContextOptions {
    return {
      registry: deps.registry,
      locale: deps.locale,
      isGm: resolveFlag(deps.isGm),
      ...(deps.imageUrl ? { imageUrl: deps.imageUrl } : {}),
      ...(deps.showImage ? { showImage: deps.showImage } : {}),
      ...(deps.getWorldTime ? { getWorldTime: deps.getWorldTime } : {}),
      ...(deps.getSystemSetting ? { getSystemSetting: deps.getSystemSetting } : {}),
      ...(deps.openCompendium ? { openCompendium: deps.openCompendium } : {}),
      openEmbeddedItem: (item, parentActor) =>
        this.openEmbeddedItem(
          {
            systemId,
            parentEntryId,
            worldKey,
            deps,
            locale: resolveLocale(deps.locale),
          },
          item,
          parentActor,
        ),
    };
  }

  private openWindow(params: {
    readonly deps: CompendiumPreviewDeps;
    readonly ctx: SheetContext<ActorDocument | ItemDocument>;
    readonly documentType: 'Actor' | 'Item';
    readonly subtype: string;
    readonly documentName: string;
    readonly documentId: string;
    readonly windowId: string;
    readonly entryKey: string;
    readonly entryId: string;
    readonly locale: 'ru' | 'en';
    readonly worldKey: string;
  }): CompendiumPreviewResult {
    const old = this.sessions.get(params.windowId);
    const previousByEntry = this.sessionsByEntry.get(params.entryKey);
    if (previousByEntry && previousByEntry !== old) this.releaseSession(previousByEntry);
    if (old) this.releaseSession(old);
    const session: PreviewSession = {
      windowId: params.windowId,
      entryKey: params.entryKey,
      documentType: params.documentType,
      locale: params.locale,
      worldKey: params.worldKey,
      release: () => releaseCompendiumPreviewContext(params.ctx),
      released: false,
    };
    this.sessions.set(params.windowId, session);
    this.sessionsByEntry.set(params.entryKey, session);
    try {
      openDocumentSheetWindow(
        this.windows,
        {
          ctx: params.ctx,
          registry: params.deps.registry,
          documentId: params.documentId,
          documentName: params.documentName,
          documentType: params.documentType,
          subtype: params.subtype,
        },
        i18nOf(params.deps),
      );
      return {
        status: 'opened',
        windowId: params.windowId,
        entryId: params.entryId,
        documentType: params.documentType,
      };
    } catch (error) {
      this.releaseSession(session);
      notifyOf(params.deps, 'loadError', 'danger');
      return { status: 'error', error };
    }
  }

  private releaseSession(session: PreviewSession): void {
    if (this.sessions.get(session.windowId) === session) this.sessions.delete(session.windowId);
    if (this.sessionsByEntry.get(session.entryKey) === session)
      this.sessionsByEntry.delete(session.entryKey);
    releaseSessionValue(session);
  }

  private releaseClosedSessions(): void {
    for (const session of [...this.sessions.values()]) {
      if (!this.windows.stack.get(session.windowId)) this.releaseSession(session);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offStackChange();
    for (const session of [...this.sessions.values()]) this.releaseSession(session);
    this.pending.clear();
    this.sessions.clear();
    this.sessionsByEntry.clear();
    this.sequences.clear();
  }
}

const controllers = new WeakMap<WindowManager, CompendiumPreviewController>();

export function getCompendiumPreviewController(
  windows: WindowManager,
): CompendiumPreviewController {
  let controller = controllers.get(windows);
  if (!controller || controller.isDisposed) {
    controller = new CompendiumPreviewController(windows);
    controllers.set(windows, controller);
  }
  return controller;
}

export function disposeCompendiumPreviewController(windows: WindowManager): void {
  const controller = controllers.get(windows);
  controllers.delete(windows);
  controller?.dispose();
}

/** Opens the existing read-only sheet of a compendium entry without importing it into the world. */
export function openCompendiumEntryPreview(
  entryId: string,
  deps: CompendiumPreviewDeps,
): Promise<CompendiumPreviewResult> {
  return getCompendiumPreviewController(deps.windows).openEntryPreview(entryId, deps);
}

/**
 * `Item.<id>` of the world keeps opening the world item sheet; any other reference is an internal
 * compendium entry id shown by the isolated preview. Full UUIDs and slugs stay out of this path.
 */
export function openItemChoicePreview(
  ref: string,
  deps: CompendiumPreviewDeps,
  openWorldItem: (itemId: string) => void,
): Promise<CompendiumPreviewResult | null> {
  if (ref.startsWith('Item.')) {
    openWorldItem(ref.slice('Item.'.length));
    return Promise.resolve(null);
  }
  return openCompendiumEntryPreview(ref, deps);
}
