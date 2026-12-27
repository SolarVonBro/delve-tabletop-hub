import { shallowRef, type ShallowRef } from 'vue';
import { classifyUuidReference, type UuidReference } from '@delve/shared';
import type {
  CompendiumBrowserFilter,
  CompendiumUuidCandidate,
  CompendiumUuidResolution,
  SystemCompendiumBrowserRegistration,
} from '@delve/sdk';

export { classifyUuidReference, type UuidReference };

/**
 * System-independent routing of `@UUID[...]` links and handling of compendium UUID resolutions.
 * It knows Foundry document namespaces, never a concrete game system, and delegates opening the
 * read-only preview to the existing compendium preview controller.
 */

export type CompendiumLinkWorldKey = string | (() => string);

/** Open compendium entry that may match a UUID reference (the resolver stays optional). */
export type CompendiumLinkBrowser =
  | Pick<SystemCompendiumBrowserRegistration, 'resolveUuid'>
  | null
  | undefined;

export interface CompendiumLinkNoticeAction {
  readonly label: string;
  readonly onSelect: () => void;
}

export interface CompendiumLinkDeps {
  readonly browser: () => CompendiumLinkBrowser;
  readonly openEntryPreview: (entryId: string) => Promise<unknown> | void;
  readonly openCompendium: (filter?: CompendiumBrowserFilter) => void;
  readonly notify: (
    title: string,
    tone?: 'info' | 'success' | 'warning' | 'danger',
    action?: CompendiumLinkNoticeAction,
  ) => void;
  readonly messages: {
    readonly missing: string;
    readonly unsupported: string;
    readonly invalid: string;
    readonly unavailable: string;
    readonly searchCompendium: string;
    readonly retry: string;
    readonly ambiguousEmpty: string;
    readonly loadError?: string;
  };
  readonly worldKey?: CompendiumLinkWorldKey;
}

export interface WorldUuidHandlers {
  openActor(actorId: string): boolean | void;
  openItem(itemId: string): boolean | void;
  openEmbeddedItem(
    ownerKind: 'Actor' | 'Token',
    ownerId: string,
    itemId: string,
  ): boolean | void;
  openJournal(entryId: string): boolean | void;
  openScene(sceneId: string): boolean | void;
  openMacro(macroId: string): boolean | void;
  /** Existing short local references (`Item.<id>` handled above; a bare `<id>` checked separately). */
  openLegacyShortLink?(id: string): boolean | void;
}

export type UuidRouteResult = 'compendium' | 'opened' | 'unresolved';

/**
 * Routes one UUID reference. A compendium UUID is returned to the caller before any world
 * handler is invoked; an explicit world document type only reaches its own handler.
 */
export function routeUuidLink(uuid: string, handlers: WorldUuidHandlers): UuidRouteResult {
  const ref = classifyUuidReference(uuid);
  switch (ref.kind) {
    case 'compendium':
      return 'compendium';
    case 'embedded-item':
      handlers.openEmbeddedItem(ref.ownerKind, ref.ownerId, ref.itemId);
      return 'opened';
    case 'actor':
      return handlers.openActor(ref.id) === false ? 'unresolved' : 'opened';
    case 'item':
      return handlers.openItem(ref.id) === false ? 'unresolved' : 'opened';
    case 'journal':
      return handlers.openJournal(ref.id) === false ? 'unresolved' : 'opened';
    case 'scene':
      return handlers.openScene(ref.id) === false ? 'unresolved' : 'opened';
    case 'macro':
      return handlers.openMacro(ref.id) === false ? 'unresolved' : 'opened';
    case 'legacy-short':
      return handlers.openLegacyShortLink?.(ref.id) === true ? 'opened' : 'unresolved';
    default:
      return 'unresolved';
  }
}

function isTechnicalId(value: string): boolean {
  if (/^fvtt-/i.test(value)) return true;
  if (/^[A-Za-z0-9]{26}$/.test(value) && /[0-9]/.test(value)) return true;
  if (!/^[A-Za-z0-9]{16}$/.test(value)) return false;
  // A capitalized word such as Prestidigitation is a document name, not a random id.
  return !/^[A-Z][a-z]+$/.test(value);
}

function readableSearchText(raw: string, replaceSeparators: boolean): string {
  const text = raw.trim();
  if (!text || isTechnicalId(text)) return '';
  if (!replaceSeparators) return text;
  return text.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Readable manual-search text from a link label or its UUID key; never a bare technical id. */
export function compendiumSearchQuery(uuid: string, label = ''): string {
  const raw = typeof uuid === 'string' ? uuid.trim() : '';
  const cleanLabel = label.trim();
  if (cleanLabel && cleanLabel !== raw) {
    const readable = readableSearchText(cleanLabel, false);
    if (readable) return readable;
  }
  const key = raw.startsWith('slug:')
    ? raw.slice(raw.lastIndexOf(':') + 1)
    : (raw.split('.').pop() ?? raw);
  return readableSearchText(key, true);
}

export interface CompendiumLinkChoice {
  readonly id: number;
  readonly uuid: string;
  readonly label: string;
  readonly worldKey: string;
  readonly candidates: readonly CompendiumUuidCandidate[];
  /** Set for a choice that continues a drag-and-drop instead of opening a preview. */
  readonly intent?: 'drop';
}

/** Outcome of resolving one UUID drop: only `ok` may reach the target drop handler. */
export type CompendiumDropResolution =
  | {
      readonly status: 'ok';
      readonly entryId: string;
      readonly documentType: 'Item' | 'Actor';
    }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed' };

interface PendingResolution {
  promise: Promise<void>;
  readonly worldKey: string;
}

interface PendingDropChoice {
  readonly resolve: (candidate: CompendiumUuidCandidate | null) => void;
  readonly worldKey: string;
}

export function resolveCompendiumWorldKey(
  worldKey: CompendiumLinkWorldKey | undefined,
): string {
  if (typeof worldKey === 'function') return worldKey();
  return worldKey ?? '';
}

/**
 * Handles user clicks on compendium UUID links. Resolutions are deduplicated per UUID, tied to
 * the current world and never cached beyond the unfinished operation.
 */
export class CompendiumLinkController {
  readonly choices: ShallowRef<readonly CompendiumLinkChoice[]>;
  private readonly pending = new Map<string, PendingResolution>();
  private readonly dropChoices = new Map<number, PendingDropChoice>();
  private disposed = false;
  private nextChoiceId = 1;

  constructor() {
    this.choices = shallowRef<readonly CompendiumLinkChoice[]>([]);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Resolves one compendium UUID for a drop. Unlike a click this is never deduplicated: every
   * drop owns its target context, and an ambiguous reference asks through the shared chooser.
   */
  async resolveForDrop(
    uuid: string,
    label: string,
    deps: CompendiumLinkDeps,
  ): Promise<CompendiumDropResolution> {
    if (this.disposed) return { status: 'cancelled' };
    const raw = typeof uuid === 'string' ? uuid.trim() : '';
    if (!raw || classifyUuidReference(raw).kind !== 'compendium') {
      this.notifySafely(deps, deps.messages.invalid, 'warning');
      return { status: 'failed' };
    }
    const worldKey = resolveCompendiumWorldKey(deps.worldKey);
    let resolver: ((value: string) => Promise<CompendiumUuidResolution>) | null = null;
    try {
      const candidate = deps.browser()?.resolveUuid;
      if (typeof candidate === 'function') resolver = candidate;
    } catch {
      resolver = null;
    }
    if (!resolver) {
      this.notifySafely(deps, deps.messages.unavailable, 'danger');
      return { status: 'failed' };
    }
    let result: CompendiumUuidResolution;
    try {
      result = await resolver(raw);
    } catch {
      result = { status: 'unavailable' };
    }
    if (this.disposed || resolveCompendiumWorldKey(deps.worldKey) !== worldKey) {
      return { status: 'cancelled' };
    }
    try {
      return await this.applyDropResolution(result, raw, label, worldKey, deps);
    } catch {
      return { status: 'failed' };
    }
  }

  handle(uuid: string, label: string, deps: CompendiumLinkDeps): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const worldKey = resolveCompendiumWorldKey(deps.worldKey);
    if (this.choices.value.some((choice) => choice.uuid === uuid && choice.worldKey === worldKey)) {
      return Promise.resolve();
    }
    const existing = this.pending.get(uuid);
    if (existing && existing.worldKey === worldKey) return existing.promise;

    const pending: PendingResolution = { promise: Promise.resolve(), worldKey };
    const promise = (async () => {
      let result: CompendiumUuidResolution | null = null;
      let resolver: ((value: string) => Promise<CompendiumUuidResolution>) | null = null;
      try {
        const candidate = deps.browser()?.resolveUuid;
        if (typeof candidate === 'function') resolver = candidate;
      } catch {
        resolver = null;
      }

      if (resolver) {
        try {
          result = await resolver(uuid);
        } catch {
          result = { status: 'unavailable' };
        }
      }

      if (this.pending.get(uuid) === pending) this.pending.delete(uuid);
      if (this.disposed || resolveCompendiumWorldKey(deps.worldKey) !== worldKey) return;

      try {
        if (!resolver) {
          this.openSearchFallback(uuid, label, deps);
          return;
        }
        await this.applyResolution(result ?? { status: 'unavailable' }, uuid, label, worldKey, deps);
      } catch {
        // A notification or dialog failure must not leave an unhandled rejection behind.
      }
    })();

    pending.promise = promise;
    this.pending.set(uuid, pending);
    void promise.finally(() => {
      if (this.pending.get(uuid) === pending) this.pending.delete(uuid);
    });
    return promise;
  }

  choose(
    choiceId: number,
    candidate: CompendiumUuidCandidate,
    deps: CompendiumLinkDeps,
  ): Promise<void> {
    if (this.disposed) {
      this.settleDropChoice(choiceId, null);
      return Promise.resolve();
    }
    const choice = this.choices.value.find((item) => item.id === choiceId);
    if (!choice) return Promise.resolve();
    const valid = choice.candidates.some((item) => item.entryId === candidate.entryId);
    if (!valid) return Promise.resolve();
    if (choice.intent === 'drop') {
      this.choices.value = this.choices.value.filter((item) => item.id !== choiceId);
      const worldOk = resolveCompendiumWorldKey(deps.worldKey) === choice.worldKey;
      this.settleDropChoice(choiceId, worldOk ? candidate : null);
      return Promise.resolve();
    }
    this.dismiss(choiceId);
    if (resolveCompendiumWorldKey(deps.worldKey) !== choice.worldKey) return Promise.resolve();
    return this.openTarget(candidate.entryId, deps);
  }

  preview(choiceId: number, candidate: CompendiumUuidCandidate, deps: CompendiumLinkDeps): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const choice = this.choices.value.find((item) => item.id === choiceId);
    if (!choice || resolveCompendiumWorldKey(deps.worldKey) !== choice.worldKey) {
      return Promise.resolve();
    }
    if (!choice.candidates.some((item) => item.entryId === candidate.entryId)) {
      return Promise.resolve();
    }
    return this.openTarget(candidate.entryId, deps);
  }

  dismiss(choiceId: number): void {
    const hadChoice = this.choices.value.some((choice) => choice.id === choiceId);
    if (hadChoice) {
      this.choices.value = this.choices.value.filter((choice) => choice.id !== choiceId);
    }
    this.settleDropChoice(choiceId, null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pending.clear();
    for (const choiceId of [...this.dropChoices.keys()]) {
      this.settleDropChoice(choiceId, null);
    }
    this.dropChoices.clear();
    this.choices.value = [];
  }

  private settleDropChoice(choiceId: number, candidate: CompendiumUuidCandidate | null): void {
    const pending = this.dropChoices.get(choiceId);
    if (!pending) return;
    this.dropChoices.delete(choiceId);
    pending.resolve(candidate);
  }

  private showDropChoice(
    uuid: string,
    label: string,
    candidates: readonly CompendiumUuidCandidate[],
    worldKey: string,
  ): Promise<CompendiumDropResolution> {
    const choiceId = this.nextChoiceId++;
    const picked = new Promise<CompendiumUuidCandidate | null>((resolve) => {
      this.dropChoices.set(choiceId, { resolve, worldKey });
    });
    const choice: CompendiumLinkChoice = {
      id: choiceId,
      uuid,
      label,
      worldKey,
      candidates,
      intent: 'drop',
    };
    this.choices.value = [...this.choices.value, choice];
    return picked.then((candidate) => {
      if (this.disposed || !candidate) return { status: 'cancelled' };
      if (!candidates.some((item) => item.entryId === candidate.entryId)) {
        return { status: 'cancelled' };
      }
      if (candidate.documentType !== 'Item' && candidate.documentType !== 'Actor') {
        return { status: 'failed' };
      }
      if (!candidate.entryId) return { status: 'failed' };
      return {
        status: 'ok',
        entryId: candidate.entryId,
        documentType: candidate.documentType,
      };
    });
  }

  private notifySafely(
    deps: CompendiumLinkDeps,
    title: string,
    tone: 'info' | 'warning' | 'danger',
  ): void {
    try {
      deps.notify(title, tone);
    } catch {
      // A notification failure must not leave a drop promise hanging.
    }
  }

  private async applyDropResolution(
    result: CompendiumUuidResolution,
    uuid: string,
    label: string,
    worldKey: string,
    deps: CompendiumLinkDeps,
  ): Promise<CompendiumDropResolution> {
    switch (result.status) {
      case 'ok': {
        if (!result.entryId || (result.documentType !== 'Item' && result.documentType !== 'Actor')) {
          this.notifySafely(deps, deps.messages.invalid, 'warning');
          return { status: 'failed' };
        }
        return {
          status: 'ok',
          entryId: result.entryId,
          documentType: result.documentType,
        };
      }
      case 'ambiguous': {
        const candidates = (result.candidates ?? []).filter((candidate) => Boolean(candidate?.entryId));
        if (candidates.length === 0) {
          this.notifySafely(deps, deps.messages.ambiguousEmpty, 'warning');
          return { status: 'failed' };
        }
        return this.showDropChoice(uuid, label, candidates, worldKey);
      }
      case 'missing':
        this.notifySafely(deps, deps.messages.missing, 'info');
        return { status: 'failed' };
      case 'unsupported':
        this.notifySafely(deps, deps.messages.unsupported, 'warning');
        return { status: 'failed' };
      case 'invalid':
        this.notifySafely(deps, deps.messages.invalid, 'warning');
        return { status: 'failed' };
      case 'unavailable':
        this.notifySafely(deps, deps.messages.unavailable, 'danger');
        return { status: 'failed' };
      default:
        this.notifySafely(deps, deps.messages.invalid, 'warning');
        return { status: 'failed' };
    }
  }

  private async applyResolution(
    result: CompendiumUuidResolution,
    uuid: string,
    label: string,
    worldKey: string,
    deps: CompendiumLinkDeps,
  ): Promise<void> {
    switch (result.status) {
      case 'ok':
        await this.openTarget(result.entryId, deps);
        return;
      case 'ambiguous': {
        const candidates = (result.candidates ?? []).filter((candidate) => Boolean(candidate?.entryId));
        if (candidates.length === 0) {
          deps.notify(deps.messages.ambiguousEmpty, 'warning', {
            label: deps.messages.searchCompendium,
            onSelect: () => this.searchFromNotice(uuid, label, worldKey, deps),
          });
          return;
        }
        this.showChoice(uuid, label, candidates, worldKey);
        return;
      }
      case 'missing':
        deps.notify(deps.messages.missing, 'info', {
          label: deps.messages.searchCompendium,
          onSelect: () => this.searchFromNotice(uuid, label, worldKey, deps),
        });
        return;
      case 'unsupported':
        deps.notify(deps.messages.unsupported, 'warning');
        return;
      case 'invalid':
        deps.notify(deps.messages.invalid, 'warning');
        return;
      case 'unavailable':
        deps.notify(deps.messages.unavailable, 'danger', {
          label: deps.messages.retry,
          onSelect: () => this.retryFromNotice(uuid, label, worldKey, deps),
        });
        return;
      default:
        deps.notify(deps.messages.invalid, 'warning');
    }
  }

  private showChoice(
    uuid: string,
    label: string,
    candidates: readonly CompendiumUuidCandidate[],
    worldKey: string,
  ): void {
    if (this.choices.value.some((choice) => choice.uuid === uuid && choice.worldKey === worldKey)) {
      return;
    }
    const choice: CompendiumLinkChoice = {
      id: this.nextChoiceId++,
      uuid,
      label,
      worldKey,
      candidates,
    };
    this.choices.value = [...this.choices.value, choice];
  }

  private searchFromNotice(
    uuid: string,
    label: string,
    worldKey: string,
    deps: CompendiumLinkDeps,
  ): void {
    if (this.disposed || resolveCompendiumWorldKey(deps.worldKey) !== worldKey) return;
    this.openManualSearch(uuid, label, deps);
  }

  private retryFromNotice(
    uuid: string,
    label: string,
    worldKey: string,
    deps: CompendiumLinkDeps,
  ): void {
    if (this.disposed || resolveCompendiumWorldKey(deps.worldKey) !== worldKey) return;
    void this.handle(uuid, label, deps);
  }

  private openManualSearch(uuid: string, label: string, deps: CompendiumLinkDeps): void {
    const text = compendiumSearchQuery(uuid, label);
    deps.openCompendium(text ? { text } : undefined);
  }

  private openSearchFallback(uuid: string, label: string, deps: CompendiumLinkDeps): void {
    this.openManualSearch(uuid, label, deps);
  }

  private async openTarget(entryId: string, deps: CompendiumLinkDeps): Promise<void> {
    try {
      await deps.openEntryPreview(entryId);
    } catch {
      // A rejected preview call that did not report itself still gets one load-error notice.
      try {
        deps.notify(deps.messages.loadError ?? deps.messages.unavailable, 'danger');
      } catch {
        // Keep the user action free of unhandled rejections.
      }
    }
  }
}

