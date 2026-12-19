/**
 * Normalized error codes of the Delve sync stack. Network failures always surface as `offline` so the
 * sync engine can switch to the local-only mode and retry later instead of failing the session.
 */
export type DelveSyncErrorCode =
  | 'offline'
  | 'unauthenticated'
  | 'permission-denied'
  | 'not-found'
  | 'conflict'
  | 'quota'
  | 'invalid'
  | 'unavailable'
  | 'not-configured'
  | 'unknown';

export class DelveSyncError extends Error {
  readonly code: DelveSyncErrorCode;
  readonly status: number | null;

  constructor(code: DelveSyncErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = 'DelveSyncError';
    this.code = code;
    this.status = status;
  }

  /** Errors worth retrying later (connection, server hiccups, temporary quota exhaustion). */
  get retryable(): boolean {
    return this.code === 'offline' || this.code === 'unavailable' || this.code === 'quota';
  }
}

export function isDelveSyncError(err: unknown, code?: DelveSyncErrorCode): err is DelveSyncError {
  return err instanceof DelveSyncError && (code === undefined || err.code === code);
}

/** Maps an HTTP status + Google API error status string to a sync error code. */
export function classifyHttpError(
  status: number,
  apiStatus: string,
  message: string,
): DelveSyncErrorCode {
  const s = apiStatus.toUpperCase();
  const m = message.toUpperCase();
  if (status === 401 || s === 'UNAUTHENTICATED') return 'unauthenticated';
  if (s === 'PERMISSION_DENIED' || m.includes('PERMISSION_DENIED')) return 'permission-denied';
  if (status === 403) return 'permission-denied';
  if (status === 404 || s === 'NOT_FOUND') return 'not-found';
  // "The query requires an index" is also FAILED_PRECONDITION, but it is not a write conflict.
  if (s === 'FAILED_PRECONDITION' && m.includes('INDEX')) return 'invalid';
  if (s === 'FAILED_PRECONDITION' || s === 'ABORTED' || s === 'ALREADY_EXISTS' || status === 409) {
    return 'conflict';
  }
  if (status === 429 || s === 'RESOURCE_EXHAUSTED') return 'quota';
  if (s === 'INVALID_ARGUMENT' || status === 400) return 'invalid';
  if (status >= 500 || s === 'UNAVAILABLE' || s === 'DEADLINE_EXCEEDED') return 'unavailable';
  return 'unknown';
}
