import {
  OWNERSHIP_LEVELS,
  PIN_PICTURE_FLAG,
  resolveOwnership,
  type AclUser,
  type JournalEntryDocument,
  type NoteDocument,
  type PinPicture,
} from '@delve/shared';

/** Fonts of the texts on the map: those that come with the program. */
export const NOTE_FONTS = [
  { family: '', label: '' },
  { family: 'Cormorant Garamond', label: 'Cormorant Garamond' },
  { family: 'Literata Variable', label: 'Literata' },
] as const;

/** What a double click on a pin shows. */
export type PinTarget =
  | { readonly kind: 'entry'; readonly entryId: string; readonly pageId: string | null }
  | { readonly kind: 'picture'; readonly picture: PinPicture };

/**
 * What a pin opens for a person (`Note#_canView` and `#_onClickLeft2` of Foundry): its page, or its entry,
 * if they may read it; a picture even when they only know of it. `null`: nothing.
 */
export function pinTarget(
  note: NoteDocument,
  viewer: AclUser,
  entry: JournalEntryDocument | null | undefined,
): PinTarget | null {
  const sent = note.flags[PIN_PICTURE_FLAG] as PinPicture | undefined;
  if (sent?.src) return { kind: 'picture', picture: sent };
  if (!entry) return null;
  const page = entry.pages.find(({ id }) => id === note.pageId);
  const mayRead =
    resolveOwnership(page?.ownership ?? entry.ownership, viewer, entry.ownership) >=
    OWNERSHIP_LEVELS.OBSERVER;
  if (!mayRead) return null;
  if (page?.type === 'image' && page.src) {
    return { kind: 'picture', picture: { src: page.src, title: page.caption || page.name } };
  }
  return { kind: 'entry', entryId: entry.id, pageId: page?.id ?? null };
}

export const ownsEntry = (entry: JournalEntryDocument, viewer: AclUser): boolean =>
  resolveOwnership(entry.ownership, viewer) >= OWNERSHIP_LEVELS.OWNER;

/** The pin of an entry on a scene; that of one of its pages is asked for with `pageId`. */
export function findPin(
  notes: readonly NoteDocument[],
  entryId: string,
  pageId?: string,
): NoteDocument | undefined {
  return notes.find(
    (note) => note.entryId === entryId && (pageId === undefined || note.pageId === pageId),
  );
}
