import type { DocumentFlags } from './base.js';
import type { TokenDocument } from './embedded.js';

/**
 * Shared identity for a multi-token creature (Foundry PF2e troops: up to 4 contiguous 2×2 segment
 * tokens sharing HP, adjustment, and a single combatant). Kept in `flags.core.tokenGroup` so core,
 * engine, ACL, and multiplayer stay system-agnostic.
 */
export interface TokenGroupRef {
  readonly id: string;
  /** True when spawned from a linked actor: segments stay unlinked, world actor HP stays synced. */
  readonly linked: boolean;
}

const rec = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function parseGroup(raw: unknown): TokenGroupRef | null {
  const obj = rec(raw);
  if (!obj || typeof obj.id !== 'string' || !obj.id.trim()) return null;
  return { id: obj.id, linked: obj.linked === true };
}

/** Reads the token's multi-token group, falling back to Foundry PF2e's `flags.pf2e.troop`. */
export function tokenGroupOf(
  token: Pick<TokenDocument, 'flags'> | null | undefined,
): TokenGroupRef | null {
  const flags = token?.flags;
  if (!flags) return null;
  return parseGroup(rec(flags.core)?.tokenGroup) ?? parseGroup(rec(flags.pf2e)?.troop);
}

/** Writes or clears `flags.core.tokenGroup` without mutating the input flags object. */
export function withTokenGroup(
  flags: DocumentFlags | undefined,
  group: TokenGroupRef | null,
): DocumentFlags {
  const next: DocumentFlags = { ...(flags ?? {}) };
  const core = { ...(rec(next.core) ?? {}) };
  if (group) {
    core.tokenGroup = { id: group.id, linked: group.linked };
    next.core = core;
  } else {
    delete core.tokenGroup;
    if (Object.keys(core).length > 0) next.core = core;
    else delete next.core;
  }
  return next;
}

/** Strips runtime group/troop flags so they never leak onto a prototype token (`ActorPF2e#_preUpdate`). */
export function stripTokenGroupFlags(flags: DocumentFlags | undefined): DocumentFlags {
  if (!flags) return {};
  const next: DocumentFlags = { ...flags };
  const core = rec(next.core);
  if (core && 'tokenGroup' in core) {
    const rest = { ...core };
    delete rest.tokenGroup;
    if (Object.keys(rest).length > 0) next.core = rest;
    else delete next.core;
  }
  const pf2e = rec(next.pf2e);
  if (pf2e && 'troop' in pf2e) {
    const rest = { ...pf2e };
    delete rest.troop;
    if (Object.keys(rest).length > 0) next.pf2e = rest;
    else delete next.pf2e;
  }
  return next;
}

/** All tokens in `tokens` belonging to `groupId`. */
export function tokenGroupMembers<T extends Pick<TokenDocument, 'id' | 'flags'>>(
  groupId: string,
  tokens: readonly T[],
): T[] {
  if (!groupId) return [];
  return tokens.filter((tok) => tokenGroupOf(tok)?.id === groupId);
}

/** Every OTHER token in `tokens` sharing `token`'s group (`TokenDocumentPF2e#segments`). */
export function tokenGroupSiblings<T extends Pick<TokenDocument, 'id' | 'flags'>>(
  token: Pick<TokenDocument, 'id' | 'flags'>,
  tokens: readonly T[],
): T[] {
  const group = tokenGroupOf(token);
  if (!group) return [];
  return tokens.filter((tok) => tok.id !== token.id && tokenGroupOf(tok)?.id === group.id);
}
