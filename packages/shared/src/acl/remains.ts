import type { ActorDocument, DocumentFlags, TokenDocument } from '../documents/index.js';

/** Things on a dead creature, and as much of the creature as its loot sheet shows. */
export type TokenRemains = Pick<ActorDocument, 'type' | 'img' | 'system' | 'items'>;

/**
 * What can be taken from a dead creature. Anybody may look into it, also those who know nothing of the
 * creature itself, so the host puts the things onto the copy of the token that such a player receives.
 * It is never stored and never accepted from a player.
 */
const NAMESPACE = 'core';
const KEY = 'remains';

export function remainsOf(token: Pick<TokenDocument, 'flags'>): TokenRemains | null {
  const remains = token.flags[NAMESPACE]?.[KEY] as TokenRemains | undefined;
  return remains && Array.isArray(remains.items) ? remains : null;
}

/** Flags with these things and no others. Flags without any change are returned as they are. */
export function withRemains(flags: DocumentFlags, remains: TokenRemains | null): DocumentFlags {
  const core = flags[NAMESPACE];
  if (remains) return { ...flags, [NAMESPACE]: { ...core, [KEY]: remains } };
  if (!core || typeof core !== 'object' || !(KEY in core)) return flags;
  const { [KEY]: _remains, ...rest } = core;
  const { [NAMESPACE]: _core, ...others } = flags;
  return Object.keys(rest).length > 0 ? { ...others, [NAMESPACE]: rest } : others;
}
