import type { DocumentFlags, TokenDocument } from '../documents/index.js';

/** A picture on a token that tells more than a stored condition: the game system derives it from the actor. */
export interface ShownTokenIcon {
  readonly slug: string;
  readonly img: string;
  readonly label: string;
  readonly badge?: string;
  /** Stored condition that the picture stands for, when its slug is another one. */
  readonly status?: string;
}

/**
 * Icons that the game system derives from what the actor carries or has. Players who do not receive the
 * insides of the actor cannot derive them, so the GM's side keeps them on the token for everybody. The
 * host takes them off together with the conditions when the world hides those.
 */
const NAMESPACE = 'core';
const KEY = 'shownIcons';

export function shownIconsOf(token: Pick<TokenDocument, 'flags'>): readonly ShownTokenIcon[] {
  const icons = token.flags[NAMESPACE]?.[KEY];
  return Array.isArray(icons) ? (icons as ShownTokenIcon[]) : [];
}

/** Flags with these icons and no others. Flags without any change are returned as they are. */
export function withShownIcons(
  flags: DocumentFlags,
  icons: readonly ShownTokenIcon[],
): DocumentFlags {
  const core = flags[NAMESPACE];
  if (icons.length > 0) return { ...flags, [NAMESPACE]: { ...core, [KEY]: icons } };
  if (!core || typeof core !== 'object' || !(KEY in core)) return flags;
  const { [KEY]: _icons, ...rest } = core;
  const { [NAMESPACE]: _core, ...others } = flags;
  return Object.keys(rest).length > 0 ? { ...others, [NAMESPACE]: rest } : others;
}
