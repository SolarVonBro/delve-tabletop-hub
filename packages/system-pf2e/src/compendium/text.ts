import { pf2eActionLink } from '../hud/actionLinks.js';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  times: '×',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (full, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : full;
    }
    return ENTITIES[code.toLowerCase()] ?? full;
  });
}

/** `2d6[fire]` / `(1d4+2)[persistent,bleed]` -> `2d6 fire` / `(1d4+2) persistent bleed`. */
function damageText(formula: string): string {
  return formula
    .replace(/\[([^\]]*)\]/g, (_m, kinds: string) => ` ${kinds.replace(/,/g, ' ')}`)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Turns a Foundry-style rules description (HTML with `@UUID[…]{Label}`, `@Check[…]`, `@Damage[…]`
 * and `[[/r …]]` enrichers) into readable plain text with paragraph breaks.
 * The result is shown as text, never as HTML, so it cannot inject markup.
 */
export function compendiumHtmlToText(html: string): string {
  if (!html) return '';
  let s = html;
  // Enrichers with an explicit label keep the label.
  s = s.replace(/@[A-Za-z]+\[(?:[^\][]|\[[^\]]*\])*\]\{([^}]*)\}/g, '$1');
  s = s.replace(/@UUID\[[^\]]*?\.([^.\]]+)\]/g, (_m, tail: string) => tail);
  s = s.replace(/@Damage\[((?:[^\][]|\[[^\]]*\])*)\]/g, (_m, f: string) => damageText(f));
  s = s.replace(/@Check\[([^\]|]*)(?:\|([^\]]*))?\]/g, (_m, type: string, opts?: string) => {
    const dc = /(?:^|\|)dc:(\d+)/.exec(opts ?? '')?.[1];
    const name = type.replace(/^type:/, '');
    return dc ? `${name} DC ${dc}` : name;
  });
  s = s.replace(/@Template\[[^\]]*\]/g, '');
  s = s.replace(
    /\[\[\/act ([a-z0-9-]+)[^\]]*\]\](?:\{([^}]*)\})?/gi,
    (_m, slug: string, label?: string) =>
      label ??
      pf2eActionLink(slug, {}, /[а-яё]/i.test(html) ? 'ru' : 'en', false)?.label ??
      slug.replace(/-/g, ' '),
  );
  s = s.replace(
    /\[\[\/[a-z]+ ([^\]]*?)(?: #[^\]]*)?\]\](?:\{([^}]*)\})?/gi,
    (_m, f: string, label?: string) => label ?? damageText(f),
  );
  s = s
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*hr\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<\/\s*(p|div|li|h[1-6]|tr|ul|ol|section|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return decodeEntities(s)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
