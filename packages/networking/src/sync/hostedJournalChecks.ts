import {
  JOURNAL_CHECK_ID_PATTERN,
  generateId,
  type JournalCheckSource,
  type LinkParams,
} from '@delve/shared';

/** A check link of a world journal page that only this user and this host session know. */
export interface HostedJournalCheck {
  readonly referenceId: string;
  readonly userId: string;
  readonly journalEntryId: string;
  readonly pageId: string;
  readonly checkIndex: number;
  readonly variantIndex: number;
  readonly sourceRevision: string;
}

export type HostedCheckResolution =
  | { readonly ok: true; readonly params: LinkParams }
  | {
      readonly ok: false;
      readonly reason:
        | 'unavailable'
        | 'forbidden'
        | 'stale'
        | 'invalid';
    };

export interface HostedJournalCheckInput {
  readonly userId: string;
  readonly journalEntryId: string;
  readonly pageId: string;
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

/**
 * One grant covers every check of a page revision for one user. The check coordinates travel in the
 * reference itself, so a page with hundreds of checks costs one bounded entry instead of hundreds.
 */
interface HostedJournalPageGrant {
  readonly token: string;
  readonly userId: string;
  readonly journalEntryId: string;
  readonly pageId: string;
  readonly sourceRevision: string;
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

const pageKeyOf = (grant: Omit<HostedJournalPageGrant, 'token'>): string =>
  [
    grant.userId,
    grant.journalEntryId,
    grant.pageId,
    grant.sourceRevision,
  ].join('\u0000');

/**
 * Host-side, per-session registry of journal check references. It never leaves the host, is not saved
 * anywhere, and is bounded by pages (not individual checks): resending the same page reuses the same
 * page token and references, and the oldest page grants are evicted when a user or the whole session
 * has too many. Evicted references can be reissued by the targeted page refresh.
 */
export class HostedJournalCheckRegistry {
  private readonly maxEntries: number;
  private readonly maxPerUser: number;
  private readonly maxStale: number;
  private readonly newReferenceId: () => string;
  private readonly entries = new Map<string, HostedJournalPageGrant>();
  private readonly byKey = new Map<string, string>();
  /** Removed on page edit/delete: resolving them says "stale" instead of "unknown". */
  private readonly stale = new Map<string, string>();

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

  issue(input: HostedJournalCheckInput): HostedJournalCheck {
    const fields: Omit<HostedJournalPageGrant, 'token'> = {
      userId: input.userId,
      journalEntryId: input.journalEntryId,
      pageId: input.pageId,
      sourceRevision: input.sourceRevision,
    };
    const key = pageKeyOf(fields);
    const existingToken = this.byKey.get(key);
    if (existingToken !== undefined) {
      const existing = this.entries.get(existingToken);
      if (existing) {
        // Touch for LRU order without changing the page token or any reference.
        this.entries.delete(existingToken);
        this.entries.set(existingToken, existing);
        return this.referenceOf(existing, input.checkIndex, input.variantIndex);
      }
      this.byKey.delete(key);
    }

    let token = '';
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const candidate = this.newReferenceId();
      if (!candidate || !JOURNAL_CHECK_ID_PATTERN.test(candidate)) continue;
      if (this.entries.has(candidate) || this.stale.has(candidate)) continue;
      const probe = formatReferenceId(candidate, input.checkIndex, input.variantIndex);
      if (!JOURNAL_CHECK_ID_PATTERN.test(probe)) continue;
      token = candidate;
      break;
    }
    if (!token) {
      // The generator is expected to be unique; never reuse a stale or active token.
      throw new Error('Could not allocate a journal check reference.');
    }
    const grant: HostedJournalPageGrant = { token, ...fields };
    this.entries.set(token, grant);
    this.byKey.set(key, token);
    this.evict();
    return this.referenceOf(grant, input.checkIndex, input.variantIndex);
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

  /** Whether the reference was invalidated by a page edit/delete for this user. */
  isStale(referenceId: string, userId: string): boolean {
    const parsed = parseReferenceId(referenceId);
    const token = parsed?.token ?? referenceId;
    return this.stale.get(token) === userId;
  }

  invalidatePage(journalEntryId: string, pageId: string): void {
    for (const grant of [...this.entries.values()]) {
      if (grant.journalEntryId === journalEntryId && grant.pageId === pageId) {
        this.removeToStale(grant);
      }
    }
  }

  invalidateEntry(journalEntryId: string): void {
    for (const grant of [...this.entries.values()]) {
      if (grant.journalEntryId === journalEntryId) this.removeToStale(grant);
    }
  }

  clearUser(userId: string): void {
    for (const grant of [...this.entries.values()]) {
      if (grant.userId === userId) {
        this.entries.delete(grant.token);
        this.byKey.delete(pageKeyOf(grant));
      }
    }
    for (const [token, owner] of [...this.stale]) {
      if (owner === userId) this.stale.delete(token);
    }
  }

  clear(): void {
    this.entries.clear();
    this.byKey.clear();
    this.stale.clear();
  }

  private referenceOf(
    grant: HostedJournalPageGrant,
    checkIndex: number,
    variantIndex: number,
  ): HostedJournalCheck {
    return {
      referenceId: formatReferenceId(grant.token, checkIndex, variantIndex),
      userId: grant.userId,
      journalEntryId: grant.journalEntryId,
      pageId: grant.pageId,
      checkIndex,
      variantIndex,
      sourceRevision: grant.sourceRevision,
    };
  }

  private removeToStale(grant: HostedJournalPageGrant): void {
    this.entries.delete(grant.token);
    this.byKey.delete(pageKeyOf(grant));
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
        if (grant.userId !== userId) continue;
        this.entries.delete(grant.token);
        this.byKey.delete(pageKeyOf(grant));
        excess -= 1;
      }
    }
    while (this.entries.size > this.maxEntries) {
      const oldestToken = this.entries.keys().next().value;
      if (oldestToken === undefined) break;
      const grant = this.entries.get(oldestToken);
      this.entries.delete(oldestToken);
      if (grant) this.byKey.delete(pageKeyOf(grant));
    }
  }
}

const SAFE_ID = JOURNAL_CHECK_ID_PATTERN;

/** Validates an incoming `checkSource`; unsupported or malformed values are rejected, not ignored. */
export function sanitizeJournalCheckSource(value: unknown): {
  readonly source?: JournalCheckSource;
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
