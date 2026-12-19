import { escapeHtml, sanitizeDelveHtml } from '../delve/html.js';
import type { LinkResolver } from './links.js';

/**
 * Converts article HTML between the Delve editor and VTT journals. The TipTap HTML stays 1-in-1; only
 * mentions change shape:
 *   Delve: `<a class="mention" data-entity-id="X">Имя</a>`
 *   VTT:   `@UUID[JournalEntry.<id>]{Имя}` (Actor / Scene for characters and maps)
 * Gallery images keep `<img data-image-id>`: the VTT resolves them from its asset cache at render time
 * (`resolveDelveImages`), so caching an image never changes the synced text.
 */
const MENTION_ANCHOR =
  /<a\b([^>]*?)\bdata-entity-id\s*=\s*["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
const UUID_LINK = /@UUID\[(JournalEntry|Actor|Scene)\.([^\]\s.]+)\]\{([^}]*)\}/g;

const stripTags = (html: string): string => html.replace(/<[^>]*>/g, '');

function decodeBasic(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function delveHtmlToVtt(html: string, resolver: LinkResolver): string {
  if (!html) return '';
  return sanitizeDelveHtml(html).replace(
    MENTION_ANCHOR,
    (full, _pre: string, entityId: string, _post: string, inner: string) => {
      const ref = resolver.localRefForDelve(entityId);
      if (!ref || ref.collection === 'World') return full;
      const label = decodeBasic(stripTags(inner)).replace(/[{}]/g, '').trim() || entityId;
      return `@UUID[${ref.collection}.${ref.id}]{${label}}`;
    },
  );
}

export function vttHtmlToDelve(html: string, resolver: LinkResolver): string {
  if (!html) return '';
  return html.replace(UUID_LINK, (full, collection: string, localId: string, label: string) => {
    const delveId = resolver.delveIdForLocal(collection, localId);
    if (!delveId) return full;
    return `<a class="mention" data-entity-id="${escapeHtml(delveId)}">${escapeHtml(label)}</a>`;
  });
}

/**
 * Render-time helper for the client: gives `<img data-image-id>` a `src` from the local asset cache
 * (object URL / `asset://` path). Unknown images keep their placeholder.
 */
export function resolveDelveImages(
  html: string,
  srcForImage: (imageId: string) => string | null,
): string {
  if (!html || !html.includes('data-image-id')) return html;
  return html.replace(
    /<img\b([^>]*?)\bdata-image-id\s*=\s*["']([^"']+)["']([^>]*)>/gi,
    (full, pre: string, id: string, post: string) => {
      const src = srcForImage(id);
      if (!src) return full;
      const rest = `${pre} ${post}`
        .replace(/\ssrc\s*=\s*["'][^"']*["']/gi, '')
        .replace(/\s*\/\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
      return `<img${rest ? ` ${rest}` : ''} data-image-id="${escapeHtml(id)}" src="${escapeHtml(src)}">`;
    },
  );
}
