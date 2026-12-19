import { stripSecretHtml } from '@delve/shared';

/**
 * DOM-free helpers for Delve article HTML (TipTap). Conventions of the Delve editor:
 * - secret block:  `<div data-secret="" class="secret-block">…</div>` (master-only);
 * - mention:       `<a class="mention" data-entity-id="…">Имя</a>`;
 * - gallery image: `<img data-image-id="…" alt="…">` (no `src`: the site resolves it at render time).
 */

/** Readable copy of the article for `bodies/{eid}` (secret blocks removed). */
export function stripDelveSecrets(html: string): string {
  if (!html || !html.includes('data-secret')) return html;
  return stripSecretHtml(html);
}

export function hasDelveSecretBlocks(html: string): boolean {
  return Boolean(html) && html.includes('data-secret');
}

/** Ids of articles mentioned in the HTML (the site stores them in `entities.mentions` for backlinks). */
export function delveMentionIds(html: string): string[] {
  const out = new Set<string>();
  if (!html) return [];
  for (const m of html.matchAll(/data-entity-id\s*=\s*["']([^"']+)["']/g)) out.add(m[1]!);
  return [...out];
}

/** Gallery image ids referenced by `<img data-image-id>` in the HTML. */
export function delveImageIds(html: string): string[] {
  const out = new Set<string>();
  if (!html) return [];
  for (const m of html.matchAll(/data-image-id\s*=\s*["']([^"']+)["']/g)) out.add(m[1]!);
  return [...out];
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+|#39);/gi, (full, name: string) => {
    const lower = name.toLowerCase();
    if (ENTITY_MAP[lower] !== undefined) return ENTITY_MAP[lower]!;
    const code = lower.startsWith('#x')
      ? parseInt(lower.slice(2), 16)
      : lower.startsWith('#')
        ? parseInt(lower.slice(1), 10)
        : NaN;
    // Out-of-range code points would make fromCodePoint throw (and abort a whole sync pass).
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : full;
  });
}

/** Plain text of an HTML fragment (same rules as the site's `htmlToText`: block tags become spaces). */
export function delveHtmlToText(html: string): string {
  if (!html) return '';
  const withoutCode = html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const spaced = withoutCode.replace(
    /<\/(p|div|li|h[1-6]|tr|td|th|dt|dd|blockquote|section|article)>|<br\s*\/?>/gi,
    (m) => `${m} `,
  );
  return decodeEntities(spaced.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Excerpt for tooltips/search (`entities.excerpt`), ≤ 280 chars cut at a word boundary. */
export function delveExcerpt(html: string, max = 280): string {
  const t = delveHtmlToText(html);
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t;
}

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

const DANGEROUS_ELEMENTS =
  /<(script|style|iframe|frame|frameset|object|embed|applet|noscript|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi;
const DANGEROUS_VOID =
  /<\/?(script|style|iframe|frame|frameset|object|embed|applet|noscript|template|svg|math|link|meta|base|form|input|button|textarea|select)\b[^>]*>/gi;
const URL_ATTRS = new Set([
  'href',
  'src',
  'xlink:href',
  'action',
  'formaction',
  'poster',
  'background',
  'cite',
  'srcset',
]);

/**
 * URL attributes keep only http(s), mailto, tel, relative URLs and (for `src`) inline raster images.
 * Entity-encoded / whitespace-obfuscated schemes (`jav&#x09;ascript:`, `javascript&colon;`) are rejected.
 */
function isUnsafeUrl(value: string, attr: string): boolean {
  // Browsers ignore whitespace and ASCII control characters inside a URL scheme.
  const v = [...decodeEntities(value)]
    .filter((ch) => ch.charCodeAt(0) > 0x20)
    .join('')
    .toLowerCase();
  const head = v.split(/[/?#]/, 1)[0] ?? '';
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(head)?.[1];
  if (!scheme) return /&[a-z0-9#]+;?/.test(head) || head.includes(':');
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto' || scheme === 'tel')
    return false;
  if (scheme === 'data')
    return !(attr === 'src' && /^data:image\/(png|jpe?g|gif|webp|avif)[;,]/.test(v));
  return true;
}

/**
 * Defensive sanitizer for article HTML coming from Delve. Articles are written by other world members
 * (and could be written straight to Firestore), so before they reach a VTT journal rendered with
 * `v-html` every executable construct is removed: script-like elements, event handler attributes,
 * `style` attributes with `expression`/`url(javascript:)`, `srcdoc`, and dangerous URLs.
 * TipTap's own markup (paragraphs, headings, lists, tables, marks, mentions, images, secret blocks)
 * passes through unchanged.
 */
export function sanitizeDelveHtml(html: string): string {
  if (!html) return '';
  let out = html.replace(/<!--[\s\S]*?-->/g, '');
  let prev: string;
  do {
    prev = out;
    out = out.replace(DANGEROUS_ELEMENTS, '').replace(DANGEROUS_VOID, '');
  } while (out !== prev);
  // A tag name ends at whitespace, `/` or `>` (`<img/onerror=…>` is an <img> for browsers).
  return out.replace(
    /<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])([^<>]*)>/g,
    (_full, tag: string, rawAttrs: string) => {
      const selfClose = /\/\s*$/.test(rawAttrs) ? '/' : '';
      const attrs = selfClose ? rawAttrs.replace(/\/\s*$/, '') : rawAttrs;
      if (!attrs.trim()) return `<${tag}${selfClose}>`;
      const kept: string[] = [];
      const attrRe = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let m: RegExpExecArray | null;
      while ((m = attrRe.exec(attrs))) {
        const name = m[1]!.toLowerCase();
        const value = m[2] ?? m[3] ?? m[4];
        if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') continue;
        if (value !== undefined && URL_ATTRS.has(name) && isUnsafeUrl(value, name)) continue;
        if (
          name === 'style' &&
          value !== undefined &&
          /expression\s*\(|javascript:|url\s*\(\s*['"]?\s*(javascript|vbscript|data):/i.test(
            decodeEntities(value),
          )
        )
          continue;
        kept.push(value === undefined ? m[1]! : `${m[1]!}="${value.replace(/"/g, '&quot;')}"`);
      }
      return `<${tag}${kept.length ? ` ${kept.join(' ')}` : ''}${selfClose}>`;
    },
  );
}
