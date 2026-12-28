import type { AclUser, JournalCheckSource, TextLinkRef } from '@delve/shared';
import type { HostedCheckResolution } from '@delve/networking';

/** The host-side lookup of a journal check reference. */
export interface JournalCheckSourceResolver {
  resolveJournalCheckSource(user: AclUser, source: JournalCheckSource): HostedCheckResolution;
}

/** A journal-page check whose reference is stale, foreign or no longer readable. */
export class HostedCheckUnavailableError extends Error {
  constructor() {
    super('CHECK_UNAVAILABLE');
    this.name = 'HostedCheckUnavailableError';
  }
}

/**
 * Resolves a player's journal-page link on the host. The peer's parameters are discarded in favour of
 * the host's current original `@Check`; the internal reference is not copied into the recorded roll.
 */
export function resolveJournalCheckLink(
  link: TextLinkRef,
  user: Pick<AclUser, 'id' | 'role'>,
  resolver: JournalCheckSourceResolver | null | undefined,
): TextLinkRef {
  const source = link.checkSource;
  if (!source) return link;
  if (!resolver) throw new HostedCheckUnavailableError();
  const resolved = resolver.resolveJournalCheckSource({ id: user.id, role: user.role }, source);
  if (!resolved.ok) throw new HostedCheckUnavailableError();
  return { ...link, params: resolved.params };
}
