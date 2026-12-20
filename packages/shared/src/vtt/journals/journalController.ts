import {
  filterDocumentForUser,
  isGamemaster,
  stripSecretHtml,
  type AclUser,
} from '../../acl/index.js';
import {
  createDocument,
  type JournalEntryDocument,
  type JournalPageDocument,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

export interface JournalTocItem {
  pageId: string;
  name: string;
  type: JournalPageDocument['type'];
  level: number;
  showTitle: boolean;
}

export interface EnrichedTokenMatch {
  kind: 'inlineRoll' | 'uuid' | 'check' | 'damage' | 'mention';
  raw: string;
  label: string;
  payload: Record<string, string>;
}

export interface EnrichHtmlResult {
  html: string;
  tokens: EnrichedTokenMatch[];
}

export interface JournalShowEvent {
  entryId: string;
  pageId: string | null;
  entryName: string;
  pageName: string;
  targetUserIds: 'all' | string[];
  shownByUserId: string;
  timestamp: number;
}

const INLINE_ROLL_TAG = /\[\[(\/(?:r|roll|gmr|gmroll|br|broll|blindroll)\s+)?([^\]]+)\]\]/gi;
const UUID_TAG = /@UUID\[([^\]]+)\](?:\{([^}]+)\})?/g;
const CHECK_TAG = /@Check\[([^\]]+)\](?:\{([^}]+)\})?/g;
const DAMAGE_TAG = /@Damage\[([^\]]+)\](?:\{([^}]+)\})?/g;
const DELVE_MENTION_TAG = /(^|[\s(>])@([\p{L}\p{N}_-]{2,40})/gu;

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parsePipeParams(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split('|')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon > 0) {
      out[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim();
    } else if (!out['value']) {
      out['value'] = trimmed;
    }
  }
  return out;
}

/**
 * Enriches TipTap / Delve HTML with interactive Foundry-parity tokens:
 * - Inline rolls `[[/r 2d6+4]]`
 * - `@UUID[Collection.id]{Label}` links
 * - `@Check[type:perception|dc:20]{Label}` interactive check buttons
 * - `@Damage[4d6[fire]]{Label}` damage buttons
 * - `@Упоминание` Delve wiki mentions
 *
 * Automatically strips GM secret blocks for non-GM viewers via `stripSecretHtml`.
 */
export function enrichJournalHtml(
  rawHtml: string,
  options?: { viewer?: AclUser },
): EnrichHtmlResult {
  const isGm = options?.viewer ? isGamemaster(options.viewer) : false;
  let html = isGm ? rawHtml : stripSecretHtml(rawHtml);
  const tokens: EnrichedTokenMatch[] = [];

  html = html.replace(INLINE_ROLL_TAG, (full, prefix: string | undefined, expr: string) => {
    const formula = expr.trim();
    const mode = (prefix ?? '/r').trim();
    tokens.push({ kind: 'inlineRoll', raw: full, label: formula, payload: { formula, mode } });
    return `<button type="button" class="delve-inline-roll" data-formula="${escapeAttr(formula)}" data-mode="${escapeAttr(mode)}">${escapeAttr(formula)}</button>`;
  });

  html = html.replace(UUID_TAG, (full, uuid: string, label: string | undefined) => {
    const display = (label ?? uuid.split('.').pop() ?? uuid).trim();
    tokens.push({ kind: 'uuid', raw: full, label: display, payload: { uuid } });
    return `<a class="delve-uuid-link" data-uuid="${escapeAttr(uuid)}">${escapeAttr(display)}</a>`;
  });

  html = html.replace(CHECK_TAG, (full, rawParams: string, label: string | undefined) => {
    const params = parsePipeParams(rawParams);
    const checkType = params['type'] ?? params['value'] ?? 'check';
    const dc = params['dc'] ? ` КС ${params['dc']}` : '';
    const display = (label ?? `${checkType}${dc}`).trim();
    tokens.push({ kind: 'check', raw: full, label: display, payload: params });
    return `<button type="button" class="delve-check-btn" data-check="${escapeAttr(rawParams)}">${escapeAttr(display)}</button>`;
  });

  html = html.replace(DAMAGE_TAG, (full, expr: string, label: string | undefined) => {
    const display = (label ?? expr).trim();
    tokens.push({ kind: 'damage', raw: full, label: display, payload: { formula: expr.trim() } });
    return `<button type="button" class="delve-damage-btn" data-damage="${escapeAttr(expr.trim())}">${escapeAttr(display)}</button>`;
  });

  html = html.replace(DELVE_MENTION_TAG, (full, lead: string, name: string) => {
    // Do not double-match already consumed Foundry tags if someone wrote @UUID without brackets
    if (name === 'UUID' || name === 'Check' || name === 'Damage') return full;
    tokens.push({ kind: 'mention', raw: `@${name}`, label: `@${name}`, payload: { name } });
    return `${lead}<span class="delve-mention" data-mention="${escapeAttr(name)}">@${escapeAttr(name)}</span>`;
  });

  return { html, tokens };
}

export function buildJournalToc(entry: JournalEntryDocument): JournalTocItem[] {
  return [...entry.pages]
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'))
    .map((p) => ({
      pageId: p.id,
      name: p.name,
      type: p.type,
      level: p.title.level,
      showTitle: p.title.show,
    }));
}

/**
 * Multi-Page Journal controller (TipTap HTML, images, PDF, video, TOC, secret isolation, «Показать игрокам»).
 */
export class JournalController {
  private readonly entries = new Map<string, JournalEntryDocument>();
  private readonly showListeners = new Set<(ev: JournalShowEvent) => void>();

  onShowToPlayers(handler: (ev: JournalShowEvent) => void): () => void {
    this.showListeners.add(handler);
    return () => this.showListeners.delete(handler);
  }

  loadEntry(doc: JournalEntryDocument): void {
    this.entries.set(doc.id, cloneDefault(doc));
  }

  createEntry(input: {
    id?: string;
    name: string;
    folder?: string | null;
    img?: string | null;
    pages?: JournalPageDocument[];
    ownership?: JournalEntryDocument['ownership'];
  }): JournalEntryDocument {
    const entry = createDocument(
      'JournalEntry',
      {
        name: input.name,
        folder: input.folder ?? null,
        img: input.img ?? null,
        pages: input.pages ?? [
          createDocument('JournalPage', {
            type: 'text',
            name: 'Основная страница',
            content: '',
          }),
        ],
        ...(input.ownership ? { ownership: input.ownership } : {}),
      },
      input.id ? { id: input.id } : undefined,
    );
    this.entries.set(entry.id, entry);
    return cloneDefault(entry);
  }

  deleteEntry(entryId: string): boolean {
    return this.entries.delete(entryId);
  }

  updateEntry(
    entryId: string,
    patch: Partial<Pick<JournalEntryDocument, 'name' | 'folder' | 'img' | 'ownership' | 'sort'>>,
  ): JournalEntryDocument | null {
    const entry = this.entries.get(entryId);
    if (!entry) return null;
    if (patch.name !== undefined) entry.name = patch.name;
    if (patch.folder !== undefined) entry.folder = patch.folder;
    if (patch.img !== undefined) entry.img = patch.img;
    if (patch.ownership !== undefined) entry.ownership = cloneDefault(patch.ownership);
    if (patch.sort !== undefined) entry.sort = patch.sort;
    entry.updatedAt = Date.now();
    return cloneDefault(entry);
  }

  getEntry(entryId: string, viewer?: AclUser): JournalEntryDocument | null {
    const doc = this.entries.get(entryId);
    if (!doc) return null;
    return viewer ? filterDocumentForUser('JournalEntry', doc, viewer) : cloneDefault(doc);
  }

  listEntries(viewer?: AclUser): JournalEntryDocument[] {
    const out: JournalEntryDocument[] = [];
    for (const doc of this.entries.values()) {
      const visible = viewer
        ? filterDocumentForUser('JournalEntry', doc, viewer)
        : cloneDefault(doc);
      if (visible) out.push(visible);
    }
    return out.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'));
  }

  addPage(
    entryId: string,
    pageInput:
      | { type: 'text'; name: string; content?: string; secretHtml?: string; level?: number }
      | { type: 'image'; name: string; src: string; caption?: string; level?: number }
      | { type: 'pdf'; name: string; src: string; pageNumber?: number; level?: number }
      | { type: 'video'; name: string; src: string; loop?: boolean; level?: number },
  ): JournalPageDocument {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const sort = entry.pages.length * 10;
    const title = { show: true, level: pageInput.level ?? 1 };

    let page: JournalPageDocument;
    if (pageInput.type === 'text') {
      page = createDocument('JournalPage', {
        type: 'text',
        name: pageInput.name,
        content: pageInput.content ?? '',
        secretHtml: pageInput.secretHtml ?? '',
        sort,
        title,
      });
    } else if (pageInput.type === 'image') {
      page = createDocument('JournalPage', {
        type: 'image',
        name: pageInput.name,
        src: pageInput.src,
        caption: pageInput.caption ?? '',
        sort,
        title,
      });
    } else if (pageInput.type === 'pdf') {
      page = createDocument('JournalPage', {
        type: 'pdf',
        name: pageInput.name,
        src: pageInput.src,
        pageNumber: pageInput.pageNumber ?? 1,
        sort,
        title,
      });
    } else {
      page = createDocument('JournalPage', {
        type: 'video',
        name: pageInput.name,
        src: pageInput.src,
        loop: pageInput.loop ?? false,
        sort,
        title,
      });
    }

    entry.pages.push(page);
    entry.updatedAt = Date.now();
    return cloneDefault(page);
  }

  updateTextPage(
    entryId: string,
    pageId: string,
    patch: { name?: string; content?: string; secretHtml?: string; level?: number },
  ): JournalPageDocument {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const page = entry.pages.find((p) => p.id === pageId);
    if (!page || page.type !== 'text') {
      throw new Error(`Text page ${pageId} not found in journal ${entryId}`);
    }
    if (patch.name !== undefined) page.name = patch.name;
    if (patch.content !== undefined) page.content = patch.content;
    if (patch.secretHtml !== undefined) page.secretHtml = patch.secretHtml;
    if (patch.level !== undefined) {
      page.title = { ...page.title, level: Math.max(1, Math.min(4, patch.level)) };
    }
    entry.updatedAt = Date.now();
    return cloneDefault(page);
  }

  updateMediaPage(
    entryId: string,
    pageId: string,
    patch: {
      name?: string;
      src?: string;
      caption?: string;
      pageNumber?: number;
      loop?: boolean;
      level?: number;
    },
  ): JournalPageDocument {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const page = entry.pages.find((p) => p.id === pageId);
    if (!page || page.type === 'text') {
      throw new Error(`Media page ${pageId} not found in journal ${entryId}`);
    }
    if (patch.name !== undefined) page.name = patch.name;
    if (patch.src !== undefined) page.src = patch.src;
    if (patch.level !== undefined) {
      page.title = { ...page.title, level: Math.max(1, Math.min(4, patch.level)) };
    }
    if (page.type === 'image' && patch.caption !== undefined) page.caption = patch.caption;
    if (page.type === 'pdf' && patch.pageNumber !== undefined) page.pageNumber = patch.pageNumber;
    if (page.type === 'video' && patch.loop !== undefined) page.loop = patch.loop;
    entry.updatedAt = Date.now();
    return cloneDefault(page);
  }

  removePage(entryId: string, pageId: string): boolean {
    const entry = this.entries.get(entryId);
    if (!entry) return false;
    const before = entry.pages.length;
    entry.pages = entry.pages.filter((p) => p.id !== pageId);
    if (entry.pages.length !== before) {
      entry.updatedAt = Date.now();
      return true;
    }
    return false;
  }

  reorderPage(entryId: string, pageId: string, toIndex: number): JournalTocItem[] {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    entry.pages.sort((a, b) => a.sort - b.sort);
    const fromIdx = entry.pages.findIndex((p) => p.id === pageId);
    if (fromIdx < 0) throw new Error(`Page ${pageId} not found`);
    const clamped = Math.max(0, Math.min(entry.pages.length - 1, toIndex));
    const [moved] = entry.pages.splice(fromIdx, 1);
    entry.pages.splice(clamped, 0, moved!);
    entry.pages.forEach((p, idx) => {
      p.sort = idx * 10;
    });
    entry.updatedAt = Date.now();
    return buildJournalToc(entry);
  }

  showToPlayers(
    entryId: string,
    options: { pageId?: string | null; targetUserIds?: 'all' | string[]; shownByUserId: string },
  ): JournalShowEvent {
    const entry = this.entries.get(entryId);
    if (!entry) throw new Error(`JournalEntry ${entryId} not found`);
    const page =
      options.pageId != null
        ? (entry.pages.find((p) => p.id === options.pageId) ?? entry.pages[0] ?? null)
        : (entry.pages[0] ?? null);

    const ev: JournalShowEvent = {
      entryId: entry.id,
      pageId: page?.id ?? null,
      entryName: entry.name,
      pageName: page?.name ?? entry.name,
      targetUserIds: options.targetUserIds ?? 'all',
      shownByUserId: options.shownByUserId,
      timestamp: Date.now(),
    };
    for (const cb of this.showListeners) cb(ev);
    return ev;
  }
}
