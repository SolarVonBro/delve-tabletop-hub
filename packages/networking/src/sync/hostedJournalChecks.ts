import {
  JOURNAL_CHECK_ID_PATTERN,
  documentCheckReferencePrefix,
  generateId,
  referenceHasKind,
  type DocumentCheckSource,
  type ItemChainStep,
  type LinkParams,
} from '@delve/shared';

/** A check link of a world journal page, item, actor or token that only this user and host know. */
export interface HostedJournalCheck {
  readonly referenceId: string;
  readonly userId: string;
  readonly kind: DocumentCheckSource['kind'];
  readonly checkIndex: number;
  readonly variantIndex: number;
  readonly sourceRevision: string;
  /** Journal page grants. */
  readonly journalEntryId?: string;
  readonly pageId?: string;
  /** Document grants. */
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly messageId?: string;
  /** Host-only chain of a nested item (never sent to the client). */
  readonly chain?: readonly ItemChainStep[];
  /** Host-only exact field path inside the source document. */
  readonly fieldPath?: string;
}

export type HostedCheckResolution =
  | { readonly ok: true; readonly params: LinkParams }
  | {
      readonly ok: false;
      readonly reason: 'unavailable' | 'forbidden' | 'stale' | 'invalid';
    };

export interface HostedJournalCheckInput {
  readonly userId: string;
  readonly journalEntryId: string;
  readonly pageId: string;
  readonly checkIndex: number;
  readonly variantIndex: number;
  readonly sourceRevision: string;
}

export type HostedDocumentSourceKind = Exclude<DocumentCheckSource['kind'], 'journal-page'>;

export interface HostedDocumentCheckInput {
  readonly userId: string;
  readonly kind: HostedDocumentSourceKind;
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly messageId?: string;
  readonly chain?: readonly ItemChainStep[];
  readonly fieldPath: string;
  readonly checkIndex: number;
  readonly variantIndex: number;
  readonly sourceRevision: string;
}

export interface HostedJournalCheckRegistryOptions {
  readonly maxEntries?: number;
  readonly maxPerUser?: number;
  readonly maxStale?: number;
  /** Tests may make references deterministic; production uses the project's safe id generator. */
  readonly newReferenceId?: () => string;
}

const DEFAULT_MAX_ENTRIES = 2048;
const DEFAULT_MAX_PER_USER = 512;
const DEFAULT_MAX_STALE = 4096;

interface HostedJournalGrant {
  readonly kind: 'journal-page';
  readonly token: string;
  readonly userId: string;
  readonly journalEntryId: string;
  readonly pageId: string;
  readonly sourceRevision: string;
}

interface HostedDocumentGrant {
  readonly kind: HostedDocumentSourceKind;
  readonly token: string;
  readonly userId: string;
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly messageId?: string;
  readonly chain?: readonly ItemChainStep[];
  readonly fieldPath: string;
  readonly sourceRevision: string;
}

type HostedGrant = HostedJournalGrant | HostedDocumentGrant;
type HostedGrantFields = Omit<HostedJournalGrant, 'token'> | Omit<HostedDocumentGrant, 'token'>;

interface PinnedDocumentSource {
  readonly kind: HostedDocumentSourceKind;
  readonly userId: string;
  readonly actorId?: string;
  readonly itemId?: string;
  readonly sceneId?: string;
  readonly tokenId?: string;
  readonly messageId?: string;
}

const REFERENCE_ID_PATTERN = /^(.+)\.(\d{1,7})\.(\d{1,4})$/;

const formatReferenceId = (token: string, checkIndex: number, variantIndex: number): string =>
  `${token}.${checkIndex}.${variantIndex}`;

const parseReferenceId = (
  referenceId: string,
): { token: string; checkIndex: number; variantIndex: number } | null => {
  const match = REFERENCE_ID_PATTERN.exec(referenceId);
  if (!match) return null;
  const token = match[1]!;
  if (!JOURNAL_CHECK_ID_PATTERN.test(token)) return null;
  const checkIndex = Number(match[2]);
  const variantIndex = Number(match[3]);
  if (
    !Number.isSafeInteger(checkIndex) ||
    !Number.isSafeInteger(variantIndex) ||
    checkIndex < 0 ||
    variantIndex < 0
  ) {
    return null;
  }
  return { token, checkIndex, variantIndex };
};

const keyOfGrant = (grant: HostedGrantFields | HostedGrant): string => {
  if (grant.kind === 'journal-page') {
    const journal = grant as Omit<HostedJournalGrant, 'token'> | HostedJournalGrant;
    return [
      'journal-page',
      journal.userId,
      journal.journalEntryId,
      journal.pageId,
      journal.sourceRevision,
    ].join('\u0000');
  }
  const document = grant as Omit<HostedDocumentGrant, 'token'> | HostedDocumentGrant;
  return [
    document.kind,
    document.userId,
    document.actorId ?? '',
    document.itemId ?? '',
    document.sceneId ?? '',
    document.tokenId ?? '',
    document.messageId ?? '',
    document.fieldPath,
    JSON.stringify(document.chain ?? []),
    document.sourceRevision,
  ].join('\u0000');
};

const sameSourceId = (
  actual: string | undefined,
  expected: string | undefined,
  prefixMatch = false,
): boolean => {
  const a = actual ?? '';
  const e = expected ?? '';
  if (a === e) return true;
  // A spell variant sheet carries `spellId~variantId` while the grant is for the spell item.
  return prefixMatch && a.length > 0 && (e === a || e.startsWith(`${a}~`));
};

const sourceKeyOf = (source: PinnedDocumentSource): string =>
  [
    source.kind,
    source.userId,
    source.actorId ?? '',
    source.itemId ?? '',
    source.sceneId ?? '',
    source.tokenId ?? '',
    source.messageId ?? '',
  ].join('\u0000');

const matchesPinnedSource = (grant: HostedGrant, source: PinnedDocumentSource): boolean =>
  grant.kind === source.kind &&
  grant.userId === source.userId &&
  sameSourceId(grant.actorId, source.actorId) &&
  sameSourceId(grant.itemId, source.itemId, true) &&
  sameSourceId(grant.sceneId, source.sceneId) &&
  sameSourceId(grant.tokenId, source.tokenId) &&
  sameSourceId(grant.messageId, source.messageId);

/**
 * Host-side, per-session registry of check references. It never leaves the host, is not saved
 * anywhere, and is bounded by text source (journal page / rich-text field revision), not by check:
 * resending the same text reuses the same token and references, and the oldest grants are evicted
 * when a user or the whole session has too many. Evicted references can be reissued by the
 * targeted journal page/document refresh.
 */
export class HostedJournalCheckRegistry {
  private readonly maxEntries: number;
  private readonly maxPerUser: number;
  private readonly maxStale: number;
  private readonly newReferenceId: () => string;
  private readonly entries = new Map<string, HostedGrant>();
  private readonly byKey = new Map<string, string>();
  /** Removed on edit/delete: resolving them says "stale" instead of "unknown". */
  private readonly stale = new Map<string, string>();
  /**
   * Recently evicted grants, bounded like stale tombstones. An opaque reference that was evicted
   * still identifies its host-side source (never a path sent by the client) so a targeted refresh
   * can keep that exact source alive instead of evicting it again while filtering a large document.
   */
  private readonly evicted = new Map<string, HostedGrantFields>();
  /** Grant keys protected from eviction while their targeted refresh is being filtered (synchronous). */
  private readonly pinnedKeys = new Map<string, number>();
  /** Whole sources protected during a refresh when the old evicted record is no longer available. */
  private readonly pinnedSources = new Map<
    string,
    { source: PinnedDocumentSource; count: number }
  >();

  constructor(options: HostedJournalCheckRegistryOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.maxPerUser = Math.max(1, options.maxPerUser ?? DEFAULT_MAX_PER_USER);
    this.maxStale = Math.max(1, options.maxStale ?? Math.max(this.maxEntries, DEFAULT_MAX_STALE));
    this.newReferenceId = options.newReferenceId ?? (() => generateId());
  }

  get size(): number {
    return this.entries.size;
  }

  get staleSize(): number {
    return this.stale.size;
  }

  get evictedSize(): number {
    return this.evicted.size;
  }

  issue(input: HostedJournalCheckInput): HostedJournalCheck {
    const fields: Omit<HostedJournalGrant, 'token'> = {
      kind: 'journal-page',
      userId: input.userId,
      journalEntryId: input.journalEntryId,
      pageId: input.pageId,
      sourceRevision: input.sourceRevision,
    };
    const grant = this.issueGrant(fields, input.checkIndex, input.variantIndex, '');
    return this.referenceOf(grant, input.checkIndex, input.variantIndex);
  }

  issueDocument(input: HostedDocumentCheckInput): HostedJournalCheck {
    const fields: Omit<HostedDocumentGrant, 'token'> = {
      kind: input.kind,
      userId: input.userId,
      ...(input.actorId ? { actorId: input.actorId } : {}),
      ...(input.itemId ? { itemId: input.itemId } : {}),
      ...(input.sceneId ? { sceneId: input.sceneId } : {}),
      ...(input.tokenId ? { tokenId: input.tokenId } : {}),
      ...(input.messageId ? { messageId: input.messageId } : {}),
      ...(input.chain && input.chain.length > 0 ? { chain: input.chain } : {}),
      fieldPath: input.fieldPath,
      sourceRevision: input.sourceRevision,
    };
    const prefix = documentCheckReferencePrefix(input.kind);
    const grant = this.issueGrant(fields, input.checkIndex, input.variantIndex, prefix);
    return this.referenceOf(grant, input.checkIndex, input.variantIndex);
  }

  private issueGrant(
    fields: HostedGrantFields,
    checkIndex: number,
    variantIndex: number,
    prefix: string,
  ): HostedGrant {
    const key = keyOfGrant(fields);
    const existingToken = this.byKey.get(key);
    if (existingToken !== undefined) {
      const existing = this.entries.get(existingToken);
      if (existing) {
        // Touch for LRU order without changing the token or any reference.
        this.entries.delete(existingToken);
        this.entries.set(existingToken, existing);
        return existing;
      }
      this.byKey.delete(key);
    }

    let token = '';
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const raw = this.newReferenceId();
      if (!raw) continue;
      const candidate = `${prefix}${raw}`;
      if (!JOURNAL_CHECK_ID_PATTERN.test(candidate)) continue;
      if (this.entries.has(candidate) || this.stale.has(candidate)) continue;
      const probe = formatReferenceId(candidate, checkIndex, variantIndex);
      if (!JOURNAL_CHECK_ID_PATTERN.test(probe)) continue;
      token = candidate;
      break;
    }
    if (!token) {
      // The generator is expected to be unique; never reuse a stale or active token.
      throw new Error('Could not allocate a check reference.');
    }
    const grant = { ...fields, token } as HostedGrant;
    this.entries.set(token, grant);
    this.byKey.set(key, token);
    this.evict();
    return grant;
  }

  /** Whether a host-only token still names an active grant (used by per-pass deduplication). */
  hasActiveToken(token: string): boolean {
    return this.entries.has(token);
  }

  get(referenceId: string): HostedJournalCheck | null {
    const parsed = parseReferenceId(referenceId);
    if (!parsed) return null;
    const grant = this.entries.get(parsed.token);
    if (!grant) return null;
    this.entries.delete(parsed.token);
    this.entries.set(parsed.token, grant);
    return this.referenceOf(grant, parsed.checkIndex, parsed.variantIndex);
  }

  /** Whether the reference was invalidated by an edit/delete for this user. */
  isStale(referenceId: string, userId: string): boolean {
    const parsed = parseReferenceId(referenceId);
    const token = parsed?.token ?? referenceId;
    return this.stale.get(token) === userId;
  }

  /**
   * Protects the source named by an opaque evicted reference while a targeted refresh filters its
   * document. The source identity comes from the host's own evicted record (never from the client);
   * only a user/kind/id match is accepted. The returned callback releases the pin and moves the
   * refreshed grant to the newest LRU position so it is not the first one evicted afterwards.
   */
  beginPriorityRestore(input: {
    readonly userId: string;
    readonly referenceId: string;
    readonly kind: HostedDocumentSourceKind;
    readonly actorId?: string;
    readonly itemId?: string;
    readonly sceneId?: string;
    readonly tokenId?: string;
    readonly messageId?: string;
  }): (() => void) | null {
    const parsed = parseReferenceId(input.referenceId);
    if (!parsed || !referenceHasKind(input.referenceId, input.kind)) return null;
    const fields = this.evicted.get(parsed.token);
    if (fields) {
      if (fields.kind === 'journal-page') return null;
      if (fields.userId !== input.userId || fields.kind !== input.kind) return null;
      if (!sameSourceId(fields.actorId, input.actorId)) return null;
      if (!sameSourceId(fields.itemId, input.itemId, true)) return null;
      if (!sameSourceId(fields.sceneId, input.sceneId)) return null;
      if (!sameSourceId(fields.tokenId, input.tokenId)) return null;
      if (!sameSourceId(fields.messageId, input.messageId)) return null;
      const key = keyOfGrant(fields);
      this.pinnedKeys.set(key, (this.pinnedKeys.get(key) ?? 0) + 1);
      return this.releasePin(() => {
        const count = (this.pinnedKeys.get(key) ?? 1) - 1;
        if (count <= 0) this.pinnedKeys.delete(key);
        else this.pinnedKeys.set(key, count);
        const token = this.byKey.get(key);
        if (token !== undefined) this.touchGrant(token);
      });
    }
    // The old grant has been evicted from both the active cache and the bounded evicted cache
    // (or the user reconnected). Pin the host-verified source identity (kind and document ids
    // come from the validated refresh request, never a field path) while the document is filtered
    // so the freshly issued reference for this source survives the pass.
    const source: PinnedDocumentSource = {
      kind: input.kind,
      userId: input.userId,
      ...(input.actorId ? { actorId: input.actorId } : {}),
      ...(input.itemId ? { itemId: input.itemId } : {}),
      ...(input.sceneId ? { sceneId: input.sceneId } : {}),
      ...(input.tokenId ? { tokenId: input.tokenId } : {}),
      ...(input.messageId ? { messageId: input.messageId } : {}),
    };
    const sourceKey = sourceKeyOf(source);
    const pinned = this.pinnedSources.get(sourceKey);
    if (pinned) pinned.count += 1;
    else this.pinnedSources.set(sourceKey, { source, count: 1 });
    return this.releasePin(() => {
      const current = this.pinnedSources.get(sourceKey);
      if (!current) return;
      if (current.count <= 1) this.pinnedSources.delete(sourceKey);
      else current.count -= 1;
      for (const [token, grant] of [...this.entries]) {
        if (matchesPinnedSource(grant, source)) this.touchGrant(token);
      }
    });
  }

  private releasePin(release: () => void): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      release();
    };
  }

  private touchGrant(token: string): void {
    const grant = this.entries.get(token);
    if (!grant) return;
    this.entries.delete(token);
    this.entries.set(token, grant);
  }

  private isPinned(grant: HostedGrant): boolean {
    if (this.pinnedKeys.size > 0 && this.pinnedKeys.has(keyOfGrant(grant))) return true;
    if (this.pinnedSources.size === 0) return false;
    for (const { source } of this.pinnedSources.values()) {
      if (matchesPinnedSource(grant, source)) return true;
    }
    return false;
  }

  private rememberEvicted(grant: HostedGrant): void {
    if (grant.kind === 'journal-page') return;
    const { token: _token, ...fields } = grant;
    this.evicted.delete(grant.token);
    this.evicted.set(grant.token, fields);
    while (this.evicted.size > this.maxStale) {
      const oldest = this.evicted.keys().next().value;
      if (oldest === undefined) break;
      this.evicted.delete(oldest);
    }
  }

  /** Moves one active grant to the bounded stale tombstones. */
  invalidateReference(referenceId: string): void {
    const parsed = parseReferenceId(referenceId);
    const token = parsed?.token ?? referenceId;
    const grant = this.entries.get(token);
    if (grant) this.removeToStale(grant);
  }

  invalidatePage(journalEntryId: string, pageId: string): void {
    for (const grant of [...this.entries.values()]) {
      if (
        grant.kind === 'journal-page' &&
        grant.journalEntryId === journalEntryId &&
        grant.pageId === pageId
      ) {
        this.removeToStale(grant);
      }
    }
  }

  invalidateEntry(journalEntryId: string): void {
    for (const grant of [...this.entries.values()]) {
      if (grant.kind === 'journal-page' && grant.journalEntryId === journalEntryId) {
        this.removeToStale(grant);
      }
    }
  }

  /** Invalidates all chat-message grants of one message, optionally only one text field. */
  invalidateChatMessage(messageId: string, fieldPath?: string): void {
    for (const grant of [...this.entries.values()]) {
      if (
        grant.kind === 'chat-message' &&
        grant.messageId === messageId &&
        (fieldPath === undefined || grant.fieldPath === fieldPath)
      ) {
        this.removeToStale(grant);
      }
    }
  }

  invalidateWhere(predicate: (record: HostedJournalCheck) => boolean): void {
    for (const grant of [...this.entries.values()]) {
      if (predicate(this.referenceOf(grant, 0, 0))) this.removeToStale(grant);
    }
  }

  clearUser(userId: string): void {
    for (const grant of [...this.entries.values()]) {
      if (grant.userId === userId) {
        this.entries.delete(grant.token);
        this.byKey.delete(keyOfGrant(grant));
      }
    }
    for (const [token, owner] of [...this.stale]) {
      if (owner === userId) this.stale.delete(token);
    }
    for (const [token, fields] of [...this.evicted]) {
      if (fields.userId === userId) this.evicted.delete(token);
    }
  }

  clear(): void {
    this.entries.clear();
    this.byKey.clear();
    this.stale.clear();
    this.evicted.clear();
    this.pinnedKeys.clear();
    this.pinnedSources.clear();
  }

  private referenceOf(
    grant: HostedGrant,
    checkIndex: number,
    variantIndex: number,
  ): HostedJournalCheck {
    const base = {
      referenceId: formatReferenceId(grant.token, checkIndex, variantIndex),
      userId: grant.userId,
      kind: grant.kind,
      checkIndex,
      variantIndex,
      sourceRevision: grant.sourceRevision,
    };
    if (grant.kind === 'journal-page') {
      return { ...base, journalEntryId: grant.journalEntryId, pageId: grant.pageId };
    }
    return {
      ...base,
      ...(grant.actorId ? { actorId: grant.actorId } : {}),
      ...(grant.itemId ? { itemId: grant.itemId } : {}),
      ...(grant.sceneId ? { sceneId: grant.sceneId } : {}),
      ...(grant.tokenId ? { tokenId: grant.tokenId } : {}),
      ...(grant.messageId ? { messageId: grant.messageId } : {}),
      ...(grant.chain ? { chain: grant.chain } : {}),
      fieldPath: grant.fieldPath,
    };
  }

  private removeToStale(grant: HostedGrant): void {
    this.entries.delete(grant.token);
    this.byKey.delete(keyOfGrant(grant));
    this.evicted.delete(grant.token);
    this.stale.delete(grant.token);
    this.stale.set(grant.token, grant.userId);
    while (this.stale.size > this.maxStale) {
      const oldest = this.stale.keys().next().value;
      if (oldest === undefined) break;
      this.stale.delete(oldest);
    }
  }

  private evict(): void {
    const counts = new Map<string, number>();
    for (const grant of this.entries.values()) {
      counts.set(grant.userId, (counts.get(grant.userId) ?? 0) + 1);
    }
    for (const [userId, count] of counts) {
      let excess = count - this.maxPerUser;
      if (excess <= 0) continue;
      for (const grant of [...this.entries.values()]) {
        if (excess <= 0) break;
        if (grant.userId !== userId || this.isPinned(grant)) continue;
        this.rememberEvicted(grant);
        this.entries.delete(grant.token);
        this.byKey.delete(keyOfGrant(grant));
        excess -= 1;
      }
    }
    while (this.entries.size > this.maxEntries) {
      let oldestToken: string | undefined;
      let oldestGrant: HostedGrant | undefined;
      for (const [token, grant] of this.entries) {
        if (this.isPinned(grant)) continue;
        oldestToken = token;
        oldestGrant = grant;
        break;
      }
      if (oldestToken === undefined) break;
      if (oldestGrant) this.rememberEvicted(oldestGrant);
      this.entries.delete(oldestToken);
      if (oldestGrant) this.byKey.delete(keyOfGrant(oldestGrant));
    }
  }
}

const SAFE_ID = JOURNAL_CHECK_ID_PATTERN;

/** Validates an incoming journal-only `checkSource` (kept for journal callers and tests). */
export function sanitizeJournalCheckSource(value: unknown): {
  readonly source?: DocumentCheckSource & { readonly kind: 'journal-page' };
  readonly invalid: boolean;
} {
  if (value === undefined) return { invalid: false };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { invalid: true };
  const raw = value as Record<string, unknown>;
  if (raw['kind'] !== 'journal-page') return { invalid: true };
  const journalEntryId = raw['journalEntryId'];
  const pageId = raw['pageId'];
  const referenceId = raw['referenceId'];
  if (
    typeof journalEntryId !== 'string' ||
    typeof pageId !== 'string' ||
    typeof referenceId !== 'string' ||
    !SAFE_ID.test(journalEntryId) ||
    !SAFE_ID.test(pageId) ||
    !SAFE_ID.test(referenceId)
  ) {
    return { invalid: true };
  }
  return {
    invalid: false,
    source: { kind: 'journal-page', journalEntryId, pageId, referenceId },
  };
}

const fieldsOfSource = (
  raw: Record<string, unknown>,
  keys: readonly string[],
): Record<string, string> | null => {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const value = raw[key];
    if (typeof value !== 'string' || !SAFE_ID.test(value)) return null;
    out[key] = value;
  }
  return out;
};

/** Validates any incoming `checkSource`; unsupported or malformed values are rejected, not ignored. */
export function sanitizeDocumentCheckSource(value: unknown): {
  readonly source?: DocumentCheckSource;
  readonly invalid: boolean;
} {
  if (value === undefined) return { invalid: false };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { invalid: true };
  const raw = value as Record<string, unknown>;
  const kind = raw['kind'];
  if (kind === 'journal-page') {
    const checked = sanitizeJournalCheckSource(value);
    return { invalid: checked.invalid, ...(checked.source ? { source: checked.source } : {}) };
  }
  if (kind === 'actor') {
    const fields = fieldsOfSource(raw, ['actorId', 'referenceId']);
    if (!fields) return { invalid: true };
    return {
      invalid: false,
      source: {
        kind: 'actor',
        actorId: fields['actorId']!,
        referenceId: fields['referenceId']!,
      },
    };
  }
  if (kind === 'item') {
    const fields = fieldsOfSource(raw, ['itemId', 'referenceId']);
    if (!fields) return { invalid: true };
    return {
      invalid: false,
      source: {
        kind: 'item',
        itemId: fields['itemId']!,
        referenceId: fields['referenceId']!,
      },
    };
  }
  if (kind === 'embedded-item') {
    const fields = fieldsOfSource(raw, ['actorId', 'itemId', 'referenceId']);
    if (!fields) return { invalid: true };
    return {
      invalid: false,
      source: {
        kind: 'embedded-item',
        actorId: fields['actorId']!,
        itemId: fields['itemId']!,
        referenceId: fields['referenceId']!,
      },
    };
  }
  if (kind === 'token') {
    const fields = fieldsOfSource(raw, ['sceneId', 'tokenId', 'referenceId']);
    if (!fields) return { invalid: true };
    return {
      invalid: false,
      source: {
        kind: 'token',
        sceneId: fields['sceneId']!,
        tokenId: fields['tokenId']!,
        referenceId: fields['referenceId']!,
      },
    };
  }
  if (kind === 'token-item') {
    const fields = fieldsOfSource(raw, ['sceneId', 'tokenId', 'itemId', 'referenceId']);
    if (!fields) return { invalid: true };
    return {
      invalid: false,
      source: {
        kind: 'token-item',
        sceneId: fields['sceneId']!,
        tokenId: fields['tokenId']!,
        itemId: fields['itemId']!,
        referenceId: fields['referenceId']!,
      },
    };
  }
  if (kind === 'chat-message') {
    const fields = fieldsOfSource(raw, ['messageId', 'referenceId']);
    if (!fields) return { invalid: true };
    return {
      invalid: false,
      source: {
        kind: 'chat-message',
        messageId: fields['messageId']!,
        referenceId: fields['referenceId']!,
      },
    };
  }
  return { invalid: true };
}
