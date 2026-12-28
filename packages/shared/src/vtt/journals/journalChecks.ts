import { sha256HexSync } from '../../storage/hash.js';

/**
 * A stable host-side revision of the content a journal check belongs to. `updatedAt` of a page is not
 * touched by every edit, so the revision is the digest of the exact text the check was read from.
 */
export function journalPageSourceRevision(content: string): string {
  return `sha256:${sha256HexSync(new TextEncoder().encode(content ?? ''))}`;
}
