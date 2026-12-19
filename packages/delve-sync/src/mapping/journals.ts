import {
  createDocument,
  type DelveSyncMetadata,
  type JournalEntryDocument,
  type JournalPageDocument,
  type OwnershipConfig,
} from '@delve/shared';
import { delveArticleUrl } from '../config.js';
import type { ArticleText } from '../delve/repository.js';
import type { DelveEntity } from '../delve/types.js';
import { delveHtmlToVtt } from './htmlBridge.js';
import type { LinkResolver } from './links.js';

/**
 * Delve article (entities + bodies + secrets) ↔ VTT JournalEntry. The article text is the journal's
 * primary text page (id `delve-body`); extra VTT pages stay local. Secret blocks are kept inline for the
 * GM host — the host ACL filter strips them before anything reaches a player.
 */
export interface ArticlePayload {
  name: string;
  /** Full HTML in VTT form (mentions as `@UUID[…]`). */
  html: string;
  gmNotes: string;
}

export const ARTICLE_HTML_FIELDS = ['html'] as const;
export const JOURNAL_PRIMARY_PAGE_ID = 'delve-body';

const clampName = (name: string): string => (name.trim() || 'Без названия').slice(0, 160);

/** Full article HTML visible to this user: masters get the secrets copy, everybody else the body. */
export function fullArticleHtml(text: ArticleText | undefined, master: boolean): string {
  if (master && text?.secrets?.html) return text.secrets.html;
  return text?.body?.html ?? '';
}

export function articlePayloadFromDelve(
  entity: DelveEntity,
  text: ArticleText | undefined,
  master: boolean,
  resolver: LinkResolver,
): ArticlePayload {
  return {
    name: clampName(entity.name),
    html: delveHtmlToVtt(fullArticleHtml(text, master), resolver),
    gmNotes: master ? (text?.secrets?.gmNotes ?? '') : '',
  };
}

export function primaryJournalPage(doc: JournalEntryDocument): JournalPageDocument | null {
  return (
    doc.pages.find((p) => p.id === JOURNAL_PRIMARY_PAGE_ID) ??
    doc.pages.find((p) => p.type === 'text') ??
    null
  );
}

export function projectJournal(doc: JournalEntryDocument): ArticlePayload {
  const page = primaryJournalPage(doc);
  return {
    name: clampName(doc.name),
    html: page && page.type === 'text' ? page.content : '',
    gmNotes: doc.gmNotes,
  };
}

export interface JournalApplyMeta {
  readonly localId: string;
  readonly entity: DelveEntity;
  readonly delveWorldId: string;
  readonly siteUrl: string;
  readonly ownership: OwnershipConfig;
  readonly folderId: string | null;
  readonly img: string | null;
  readonly sync: DelveSyncMetadata;
  readonly now: number;
}

export function delveFlags(
  entity: DelveEntity,
  delveWorldId: string,
  siteUrl: string,
): Record<string, unknown> {
  return {
    entityId: entity.id,
    worldId: delveWorldId,
    type: entity.type,
    kind: entity.kind,
    tagIds: [...entity.tagIds],
    excerpt: entity.excerpt,
    url: delveArticleUrl(siteUrl, delveWorldId, entity.id),
  };
}

/** Writes the payload into an existing journal (keeping local pages, folder, sort) or creates one. */
export function applyArticleToJournal(
  existing: JournalEntryDocument | null,
  payload: ArticlePayload,
  meta: JournalApplyMeta,
): JournalEntryDocument {
  const base =
    existing ??
    createDocument(
      'JournalEntry',
      { name: payload.name, folder: meta.folderId },
      { id: meta.localId, now: meta.now },
    );
  const pages = base.pages.map((p) => ({ ...p }));
  const primary = existing ? primaryJournalPage(existing) : null;
  const idx = primary ? pages.findIndex((p) => p.id === primary.id) : -1;
  if (idx >= 0 && pages[idx]!.type === 'text') {
    pages[idx] = {
      ...(pages[idx] as Extract<JournalPageDocument, { type: 'text' }>),
      name: payload.name,
      content: payload.html,
    };
  } else {
    const page = createDocument('JournalPage', {
      type: 'text',
      name: payload.name,
      content: payload.html,
      format: 'html',
      sort: 0,
      flags: { delve: { primary: true } },
    } as never) as JournalPageDocument;
    pages.unshift({ ...page, id: JOURNAL_PRIMARY_PAGE_ID });
  }
  return {
    ...base,
    name: payload.name,
    img: meta.img ?? base.img,
    pages,
    gmNotes: payload.gmNotes,
    ownership: meta.ownership,
    folder: base.folder ?? meta.folderId,
    flags: { ...base.flags, delve: delveFlags(meta.entity, meta.delveWorldId, meta.siteUrl) },
    delveSync: meta.sync,
    updatedAt: meta.now,
  };
}
